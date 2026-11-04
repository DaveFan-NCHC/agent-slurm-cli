import { randomBytes } from "node:crypto";
import { chmodSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { loadConfig } from "../config/loader.js";
import { AgentError, ExitCode } from "../errors/errors.js";
import { SshExecutor, type SshAuthChallenge, type SshAuthChallengeHandler } from "../transport/ssh.js";
import type {
  ArtifactDownload, RemoteExecutor, RemoteResult, SafeArtifactBundleTransfer,
  SafeArtifactTransfer, SafeCommand, SafeSubmissionUpload,
} from "../transport/types.js";
import {
  ensureSessionDirectory, readSessionMetadata, removeSessionFiles, sessionPaths, type SessionMetadata,
} from "./paths.js";

const MAX_HEADER_BYTES = 64 * 1024;
const MAX_BODY_BYTES = 1024 * 1024 * 1024;

interface WorkerRequest {
  token?: string;
  method?: string;
  bodyLength?: number;
  command?: SafeCommand;
  transfer?: SafeArtifactTransfer | SafeArtifactBundleTransfer;
  upload?: Omit<SafeSubmissionUpload, "content">;
  challengeId?: string;
  answers?: string[];
}

export interface SessionWorkerExecutor extends RemoteExecutor {
  connectionStatus(): { command: boolean; transfer: boolean | "shared" };
  isConnected(): boolean;
  open(): Promise<void>;
  preventReconnect(): void;
  run(command: SafeCommand): Promise<RemoteResult>;
  downloadArtifact(transfer: SafeArtifactTransfer): Promise<ArtifactDownload>;
  downloadArtifactBundle(transfer: SafeArtifactBundleTransfer): Promise<ArtifactDownload>;
  uploadSubmission(upload: SafeSubmissionUpload): Promise<{ bytes: number }>;
}

export interface SessionWorkerDependencies {
  createExecutor?: (
    config: ReturnType<typeof loadConfig>["ssh"],
    onAuthChallenge: SshAuthChallengeHandler,
  ) => SessionWorkerExecutor;
}

function serializeError(cause: unknown): Record<string, unknown> {
  const error = cause instanceof AgentError
    ? cause
    : new AgentError("SESSION_PROTOCOL_ERROR", "Persistent session worker failed.", ExitCode.SshFailure);
  return {
    code: error.code,
    message: error.message,
    exitCode: error.exitCode,
    details: error.details,
  };
}

function writeResponse(socket: Socket, response: Record<string, unknown>): void {
  socket.end(`${JSON.stringify(response)}\n`);
}

export async function runSessionWorker(dependencies: SessionWorkerDependencies = {}): Promise<void> {
  const config = loadConfig(process.env);
  const paths = sessionPaths(config.ssh);
  ensureSessionDirectory(paths.directory);
  const token = randomBytes(32).toString("hex");
  const createdAtMs = Date.now();
  let lastActivityAtMs = createdAtMs;
  let state: "connecting" | "auth_required" | "ready" | "disconnected" = "connecting";
  let shuttingDown = false;
  let expiryTimer: NodeJS.Timeout | undefined;
  let operationQueue: Promise<void> = Promise.resolve();
  let opening: Promise<void> | undefined;
  let connectionFailure: AgentError | undefined;
  let pendingChallenge: {
    id: string;
    challenge: SshAuthChallenge;
    resolve: (answers: string[]) => void;
    reject: (error: AgentError) => void;
  } | undefined;
  const stateWaiters = new Set<() => void>();
  const changed = (): void => {
    for (const waiter of stateWaiters) waiter();
    stateWaiters.clear();
  };
  const waitForChange = (milliseconds: number): Promise<void> => new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      stateWaiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    stateWaiters.add(finish);
  });
  const onAuthChallenge: SshAuthChallengeHandler = (challenge) => new Promise((resolve, reject) => {
    if (shuttingDown || connectionFailure) {
      reject(new AgentError("SESSION_LOST", "SSH session closed during authentication.", ExitCode.SshFailure));
      return;
    }
    if (pendingChallenge) {
      reject(new AgentError("SESSION_PROTOCOL_ERROR", "Another SSH authentication challenge is already pending.", ExitCode.SshFailure));
      return;
    }
    pendingChallenge = { id: randomBytes(16).toString("hex"), challenge, resolve, reject };
    state = "auth_required";
    lastActivityAtMs = Date.now();
    changed();
  });
  const executor = dependencies.createExecutor?.(config.ssh, onAuthChallenge)
    ?? new SshExecutor(config.ssh, onAuthChallenge);
  const beginOpen = (): void => {
    if (opening) return;
    state = "connecting";
    opening = Promise.resolve().then(() => executor.open()).then(() => {
      executor.preventReconnect();
      if (shuttingDown) return;
      state = "ready";
      lastActivityAtMs = Date.now();
      scheduleExpiry();
      changed();
    }).catch((cause: unknown) => {
      connectionFailure = cause instanceof AgentError ? cause : new AgentError(
        "SSH_CONNECTION_FAILED", "Persistent SSH connection failed.", ExitCode.SshFailure,
      );
      state = "disconnected";
      pendingChallenge?.reject(connectionFailure);
      pendingChallenge = undefined;
      changed();
    });
  };

  const status = (): Record<string, unknown> => {
    const connections = executor.connectionStatus();
    if (state === "ready" && !executor.isConnected()) state = "disconnected";
    return {
      state,
      ...(pendingChallenge ? { challenge: { id: pendingChallenge.id, ...pendingChallenge.challenge } } : {}),
      ...(state === "disconnected" && connectionFailure ? {
        error: { code: connectionFailure.code, message: connectionFailure.message },
      } : {}),
      created_at: new Date(createdAtMs).toISOString(),
      last_activity_at: new Date(lastActivityAtMs).toISOString(),
      idle_expires_at: new Date(lastActivityAtMs + config.ssh.sessionIdleTimeoutMs).toISOString(),
      max_expires_at: new Date(createdAtMs + config.ssh.sessionMaxLifetimeMs).toISOString(),
      command_connection: connections.command ? "ready" : "disconnected",
      transfer_connection: connections.transfer === "shared"
        ? "shared"
        : connections.transfer ? "ready" : "disconnected",
    };
  };

  const server = createServer((socket) => {
    let buffered = Buffer.alloc(0);
    let parsed: WorkerRequest | undefined;
    let bodyLength = 0;
    let handling = false;

    const failProtocol = (message: string): void => writeResponse(socket, {
      ok: false,
      error: serializeError(new AgentError("SESSION_PROTOCOL_ERROR", message, ExitCode.SshFailure)),
    });

    const handle = async (request: WorkerRequest, body: Buffer): Promise<void> => {
      if (request.token !== token) {
        failProtocol("Persistent session authentication failed.");
        return;
      }
      try {
        let result: unknown;
        switch (request.method) {
          case "ping":
            result = status();
            break;
          case "open":
            if (state !== "ready" && state !== "auth_required") beginOpen();
            if (state === "connecting") await waitForChange(
              config.ssh.authentication.type === "keyboard-interactive-manual" ? 1000 : config.ssh.readyTimeoutMs,
            );
            if (state === "disconnected") throw connectionFailure ?? new AgentError(
              "SESSION_LOST", "The persistent SSH session disconnected.", ExitCode.SshFailure,
            );
            result = status();
            break;
          case "answer": {
            const pending = pendingChallenge;
            if (state !== "auth_required" || !pending || request.challengeId !== pending.id) {
              throw new AgentError("SESSION_PROTOCOL_ERROR", "SSH authentication challenge is not current.", ExitCode.SshFailure);
            }
            if (!Array.isArray(request.answers) || request.answers.length !== pending.challenge.prompts.length
                || request.answers.some((answer) => typeof answer !== "string" || Buffer.byteLength(answer) > 16384)) {
              throw new AgentError("SESSION_PROTOCOL_ERROR", "SSH authentication answers do not match the current prompts.", ExitCode.SshFailure);
            }
            pendingChallenge = undefined;
            state = "connecting";
            pending.resolve(request.answers);
            await waitForChange(500);
            const current = status();
            if (current.state === "disconnected") throw connectionFailure ?? new AgentError(
              "SESSION_LOST", "The persistent SSH session disconnected.", ExitCode.SshFailure,
            );
            result = current;
            break;
          }
          case "run":
            if (state !== "ready" || !request.command) throw new AgentError(
              "SESSION_LOST", "The persistent SSH session is not ready.", ExitCode.SshFailure,
            );
            result = await executor.run(request.command);
            lastActivityAtMs = Date.now();
            scheduleExpiry();
            break;
          case "downloadArtifact":
            if (state !== "ready" || !request.transfer) throw new AgentError(
              "SESSION_LOST", "The persistent SSH session is not ready.", ExitCode.SshFailure,
            );
            result = await executor.downloadArtifact(request.transfer as SafeArtifactTransfer);
            lastActivityAtMs = Date.now();
            scheduleExpiry();
            break;
          case "downloadArtifactBundle":
            if (state !== "ready" || !request.transfer) throw new AgentError(
              "SESSION_LOST", "The persistent SSH session is not ready.", ExitCode.SshFailure,
            );
            result = await executor.downloadArtifactBundle(request.transfer as SafeArtifactBundleTransfer);
            lastActivityAtMs = Date.now();
            scheduleExpiry();
            break;
          case "uploadSubmission":
            if (state !== "ready" || !request.upload) throw new AgentError(
              "SESSION_LOST", "The persistent SSH session is not ready.", ExitCode.SshFailure,
            );
            result = await executor.uploadSubmission({ ...request.upload, content: body });
            lastActivityAtMs = Date.now();
            scheduleExpiry();
            break;
          case "close":
            result = { closed: true };
            writeResponse(socket, { ok: true, result });
            setImmediate(() => { void shutdown(); });
            return;
          default:
            throw new AgentError(
              "SESSION_PROTOCOL_ERROR", "Unknown persistent session request.", ExitCode.SshFailure,
            );
        }
        writeResponse(socket, { ok: true, result });
      } catch (cause) {
        if (state === "ready" && !executor.isConnected()) state = "disconnected";
        writeResponse(socket, { ok: false, error: serializeError(cause) });
        if (request.method === "open" && state === "disconnected") setImmediate(() => { void shutdown(); });
      }
    };

    socket.on("data", (chunk: Buffer) => {
      if (handling) return;
      buffered = Buffer.concat([buffered, chunk]);
      if (!parsed) {
        const newline = buffered.indexOf(0x0a);
        if ((newline < 0 && buffered.length > MAX_HEADER_BYTES) || newline > MAX_HEADER_BYTES) {
          failProtocol("Persistent session request header exceeded its size limit.");
          handling = true;
          return;
        }
        if (newline < 0) return;
        try {
          parsed = JSON.parse(buffered.subarray(0, newline).toString("utf8")) as WorkerRequest;
        } catch {
          failProtocol("Persistent session request was invalid.");
          handling = true;
          return;
        }
        bodyLength = parsed.bodyLength ?? 0;
        if (!Number.isInteger(bodyLength) || bodyLength < 0 || bodyLength > MAX_BODY_BYTES) {
          failProtocol("Persistent session request body length was invalid.");
          handling = true;
          return;
        }
        buffered = buffered.subarray(newline + 1);
      }
      if (buffered.length < bodyLength) return;
      if (buffered.length > bodyLength) {
        failProtocol("Persistent session request contained trailing data.");
        handling = true;
        return;
      }
      handling = true;
      if (parsed.method === "ping" || parsed.method === "answer") {
        void handle(parsed, buffered);
      } else {
        operationQueue = operationQueue.then(() => handle(parsed!, buffered)).catch(() => undefined);
      }
    });
    socket.once("error", () => socket.destroy());
  });

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    pendingChallenge?.reject(new AgentError("SESSION_LOST", "SSH session closed during authentication.", ExitCode.SshFailure));
    pendingChallenge = undefined;
    if (expiryTimer) clearTimeout(expiryTimer);
    server.close();
    await executor.close().catch(() => undefined);
    try {
      const current = readSessionMetadata(paths.metadata);
      if (current?.token === token) removeSessionFiles(paths);
    } catch { /* best-effort cleanup */ }
  };

  const scheduleExpiry = (): void => {
    if (expiryTimer) clearTimeout(expiryTimer);
    const expiresAt = Math.min(
      lastActivityAtMs + config.ssh.sessionIdleTimeoutMs,
      createdAtMs + config.ssh.sessionMaxLifetimeMs,
    );
    expiryTimer = setTimeout(() => { void shutdown(); }, Math.max(1, expiresAt - Date.now()));
    expiryTimer.unref();
  };

  const metadata: SessionMetadata = {
    version: 1,
    pid: process.pid,
    token,
    createdAt: new Date(createdAtMs).toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(paths.socket, () => {
      try {
        chmodSync(paths.socket, 0o600);
        writeFileSync(paths.metadata, JSON.stringify(metadata), { flag: "wx", mode: 0o600 });
        resolve();
      } catch (cause) {
        server.close();
        reject(cause);
      }
    });
  });
  scheduleExpiry();
  process.once("SIGTERM", () => { void shutdown(); });
  process.once("SIGINT", () => { void shutdown(); });
}
