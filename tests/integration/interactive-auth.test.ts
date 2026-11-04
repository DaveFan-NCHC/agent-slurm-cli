import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { waitFor } from "../support/session.js";
import { SshTestCluster } from "./support/ssh-test-cluster.js";

interface SessionResponse {
  ok: boolean;
  session?: {
    state: string;
    challenge?: {
      id: string;
      endpoint: string;
      host: string;
      instructions: string;
      prompts: Array<{ prompt: string; echo: boolean }>;
    };
    error?: { code: string; message: string };
  };
}

describe("manual keyboard-interactive SSH authentication", () => {
  let cluster: SshTestCluster;

  beforeAll(async () => { cluster = await SshTestCluster.start({ authMode: "interactive" }); });
  afterAll(() => cluster?.stop());

  it("passes each server challenge through the persistent CLI session", async () => {
    const before = cluster.run(["list"]);
    expect(before.status).toBe(4);
    expect(before.json).toMatchObject({ error: { code: "SESSION_AUTH_REQUIRED" } });

    const opened = cluster.run(["session", "open"]);
    expect(opened.status, opened.stderr).toBe(0);
    const first = opened.json as unknown as SessionResponse;
    expect(first.session).toMatchObject({
      state: "auth_required",
      challenge: {
        endpoint: "ssh", host: "127.0.0.1",
        instructions: "1. Mobile APP OTP\n2. Mobile APP PUSH\n3. Email OTP",
        prompts: [{ prompt: "Login method: ", echo: true }],
      },
    });
    expect(first.session?.challenge?.banners?.[0]).toContain("Welcome to the test cluster");
    const firstId = first.session?.challenge?.id;
    expect(firstId).toMatch(/^[a-f0-9]{32}$/);

    const wrong = cluster.run(["session", "answer", "stale", "--response", "2"]);
    expect(wrong.status).toBe(4);
    expect(wrong.json).toMatchObject({ error: { code: "SESSION_PROTOCOL_ERROR" } });

    const wrongCount = cluster.run([
      "session", "answer", firstId!, "--response", "2", "--response", "extra",
    ]);
    expect(wrongCount.status).toBe(4);
    expect(wrongCount.json).toMatchObject({ error: { code: "SESSION_PROTOCOL_ERROR" } });

    const selected = cluster.run(["session", "answer", firstId!, "--response", "2"]);
    expect(selected.status, selected.stderr).toBe(0);
    const second = selected.json as unknown as SessionResponse;
    expect(second.session).toMatchObject({
      state: "auth_required", challenge: { prompts: [{ prompt: "Password: ", echo: false }] },
    });
    expect(second.session?.challenge?.id).not.toBe(firstId);

    const answered = cluster.run([
      "session", "answer", second.session!.challenge!.id, "--response", "test password",
    ]);
    expect(answered.status, answered.stderr).toBe(0);
    expect(answered.json).toMatchObject({ ok: true, session: { state: "connecting" } });

    await waitFor(() => {
      const observed = cluster.run(["session", "status"]);
      return observed.json.session && (observed.json.session as { state?: string }).state === "ready";
    }, 5000);
    expect(cluster.run(["list"]).json).toMatchObject({ ok: true, jobs: [{ job_id: "12345" }] });
    expect(cluster.run(["session", "close"]).json).toMatchObject({ session: { state: "closed" } });
  });

  it("preserves prompt order when one challenge contains multiple answers", async () => {
    const multi = await SshTestCluster.start({ authMode: "interactive-multi" });
    try {
      const opened = multi.run(["session", "open"]);
      expect(opened.status, opened.stderr).toBe(0);
      const challenge = (opened.json as unknown as SessionResponse).session?.challenge;
      expect(challenge?.prompts).toEqual([
        { prompt: "Login method: ", echo: true },
        { prompt: "Password: ", echo: false },
      ]);
      const answered = multi.run([
        "session", "answer", challenge!.id,
        "--response", "2", "--response", "test password",
      ]);
      expect(answered.status, answered.stderr).toBe(0);
      expect(answered.json).toMatchObject({ session: { state: "ready" } });
      expect(multi.run(["session", "close"]).status).toBe(0);
    } finally {
      multi.stop();
    }
  });

  it("identifies a separate transfer authentication challenge", async () => {
    const transfer = await SshTestCluster.start({ authMode: "interactive" });
    const overrides = { SLURM_SFTP_HOST: "127.0.0.1" };
    try {
      const opened = transfer.run(["session", "open"], overrides);
      expect(opened.status, opened.stderr).toBe(0);
      const firstId = (opened.json as unknown as SessionResponse).session?.challenge?.id;
      expect(firstId).toBeDefined();
      const selected = transfer.run(["session", "answer", firstId!, "--response", "2"], overrides);
      const passwordId = (selected.json as unknown as SessionResponse).session?.challenge?.id;
      expect(passwordId).toBeDefined();
      expect(transfer.run([
        "session", "answer", passwordId!, "--response", "test password",
      ], overrides).status).toBe(0);

      let transferChallenge: NonNullable<SessionResponse["session"]>["challenge"];
      await waitFor(() => {
        const observed = transfer.run(["session", "status"], overrides).json as unknown as SessionResponse;
        transferChallenge = observed.session?.challenge;
        return observed.session?.state === "auth_required" && transferChallenge?.endpoint === "sftp";
      }, 5000);
      expect(transferChallenge).toMatchObject({ endpoint: "sftp", prompts: [{ prompt: "Login method: " }] });
      const transferSelected = transfer.run([
        "session", "answer", transferChallenge!.id, "--response", "2",
      ], overrides);
      const transferPasswordId = (transferSelected.json as unknown as SessionResponse).session?.challenge?.id;
      expect(transferPasswordId).toBeDefined();
      expect(transfer.run([
        "session", "answer", transferPasswordId!, "--response", "test password",
      ], overrides).status).toBe(0);
      await waitFor(() => {
        const observed = transfer.run(["session", "status"], overrides).json as unknown as SessionResponse;
        return observed.session?.state === "ready";
      }, 5000);
      expect(transfer.run(["session", "close"], overrides).status).toBe(0);
    } finally {
      transfer.stop();
    }
  });

  it("expires an unanswered challenge without accepting a late reply", async () => {
    const expiring = await SshTestCluster.start({ authMode: "interactive" });
    const overrides = { SLURM_SSH_AUTH_TIMEOUT_MS: "1000" };
    try {
      const opened = expiring.run(["session", "open"], overrides);
      expect(opened.status, opened.stderr).toBe(0);
      const challengeId = (opened.json as unknown as SessionResponse).session?.challenge?.id;
      expect(challengeId).toBeDefined();
      let expired: SessionResponse["session"];
      await waitFor(() => {
        const observed = expiring.run(["session", "status"], overrides).json as unknown as SessionResponse;
        expired = observed.session;
        return expired?.state === "disconnected";
      }, 5000);
      expect(expired?.error?.code).toBe("SSH_AUTH_FAILED");
      const late = expiring.run(["session", "answer", challengeId!, "--response", "2"], overrides);
      expect(late.status).toBe(4);
      expect(late.json).toMatchObject({ error: { code: "SESSION_PROTOCOL_ERROR" } });
    } finally {
      expiring.stop();
    }
  });
});
