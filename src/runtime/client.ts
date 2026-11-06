import type { AppConfig } from "../config/loader.js";
import { AgentError, ExitCode, invalid, policyDenied } from "../errors/errors.js";
import type { Policy } from "../policy/types.js";
import type { RemoteExecutor, TrustedRemoteExecutablePath } from "../transport/types.js";
import { RUNTIME_PREPARATION_RUNNER } from "./runner.js";

export type RuntimeKind = "image" | "virtualenv";

export class RuntimeClient {
  constructor(
    private readonly executor: RemoteExecutor,
    private readonly policy: Policy,
    private readonly config: Pick<AppConfig, "remotePythonPath" | "remoteApptainerPath" | "ssh">,
  ) {}

  async prepare(kind: RuntimeKind, alias: string): Promise<Record<string, unknown>> {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(alias)) throw invalid("Runtime alias must be a safe policy alias.");
    const recipes = kind === "image" ? this.policy.allowedImageSources : this.policy.allowedVirtualenvPackages;
    const destinations = kind === "image" ? this.policy.allowedApptainerImages : this.policy.allowedVirtualenvs;
    if (!Object.hasOwn(recipes, alias) || !Object.hasOwn(destinations, alias) ||
        this.policy.maxRuntimeBytes <= 0 || this.policy.maxRuntimeFiles <= 0) {
      throw policyDenied("RUNTIME_PREPARATION_NOT_ALLOWED", "Runtime preparation requires an approved recipe, destination and nonzero runtime limits.");
    }
    const spec = {
      kind, destination: destinations[alias],
      ...(kind === "image" ? { source: recipes[alias], apptainer: this.config.remoteApptainerPath } : { packages: recipes[alias] }),
      max_bytes: this.policy.maxRuntimeBytes, max_files: this.policy.maxRuntimeFiles,
      timeout_seconds: Math.max(0.1, this.config.ssh.timeoutMs / 1000 - 2),
    };
    const result = await this.executor.run({
      executable: this.config.remotePythonPath as TrustedRemoteExecutablePath,
      args: ["-I", "-c", RUNTIME_PREPARATION_RUNNER, JSON.stringify(spec)], maxOutputBytes: 16384,
    });
    if (result.exitCode !== 0 || result.stdoutTruncated || result.stderrTruncated) {
      throw new AgentError("RUNTIME_PREPARATION_FAILED", "Runtime helper failed or returned incomplete output; check SLURM_REMOTE_PYTHON_PATH and remote tool availability.", ExitCode.General,
        { remote_exit_code: result.exitCode });
    }
    let response: Record<string, unknown>;
    try { response = JSON.parse(result.stdout) as Record<string, unknown>; }
    catch { throw new AgentError("RUNTIME_PREPARATION_FAILED", "Unexpected runtime helper output.", ExitCode.General); }
    if (!response || typeof response !== "object") {
      throw new AgentError("RUNTIME_PREPARATION_FAILED", "Unexpected runtime helper output.", ExitCode.General);
    }
    if (response.ok !== true) {
      const message = typeof response.message === "string" ? response.message : "Runtime preparation failed.";
      switch (response.code) {
        case "RUNTIME_ALREADY_EXISTS": throw new AgentError("RUNTIME_ALREADY_EXISTS", message, ExitCode.General);
        case "RUNTIME_NOT_FOUND": throw new AgentError("RUNTIME_NOT_FOUND", message, ExitCode.NotFound);
        case "REMOTE_COMMAND_TIMEOUT": throw new AgentError("REMOTE_COMMAND_TIMEOUT", message, ExitCode.SshFailure);
        case "RESOURCE_LIMIT_EXCEEDED": throw policyDenied("RESOURCE_LIMIT_EXCEEDED", message);
        default: throw new AgentError("RUNTIME_PREPARATION_FAILED", message, ExitCode.General);
      }
    }
    const runtime = response.runtime as Record<string, unknown> | undefined;
    if (!runtime || typeof runtime !== "object" || typeof runtime.path !== "string" ||
        typeof runtime.resolved_path !== "string" || !Number.isSafeInteger(runtime.bytes) ||
        !Number.isSafeInteger(runtime.files) || (runtime.bytes as number) < 0 || (runtime.files as number) < 1 ||
        (runtime.bytes as number) > this.policy.maxRuntimeBytes || (runtime.files as number) > this.policy.maxRuntimeFiles ||
        (kind === "image" && (typeof runtime.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(runtime.sha256)))) {
      throw new AgentError("RUNTIME_PREPARATION_FAILED", "Invalid runtime preparation result.", ExitCode.General);
    }
    return {
      kind, alias, configured_path: destinations[alias], ...runtime,
      ...(kind === "image" ? { source: recipes[alias] } : { requested_packages: recipes[alias] }),
      scope: "login_node",
    };
  }
}
