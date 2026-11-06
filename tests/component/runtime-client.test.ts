import { describe, expect, it } from "vitest";
import { RuntimeClient } from "../../src/runtime/client.js";
import type { RuntimeKind } from "../../src/runtime/client.js";
import { renderCommand } from "../../src/transport/types.js";
import { loadConfig } from "../../src/config/loader.js";
import { MockRemoteExecutor, ok, testPolicy } from "../support/slurm.js";

const config = loadConfig({
  SLURM_SSH_HOST: "host", SLURM_SSH_USER: "test", SLURM_SSH_PASSWORD: "test",
  SLURM_SSH_HOST_FINGERPRINT: "SHA256:test", SLURM_REMOTE_WORKSPACE: "/work", SLURM_COMMAND_TIMEOUT_MS: "60000",
});
const policy = {
  ...testPolicy, maxRuntimeBytes: 10737418240, maxRuntimeFiles: 100000,
  allowedImageSources: { pytorch: "docker://org/image:1" }, allowedVirtualenvPackages: { "project-a": ["numpy==2.1.3"] },
};
const prepared = { path: "/opt/apptainer/pytorch.sif", resolved_path: "/opt/apptainer/pytorch.sif", bytes: 100, files: 1, sha256: "a".repeat(64) };

describe("runtime preparation client", () => {
  it.each(["image", "virtualenv"] as RuntimeKind[])("passes only policy-controlled %s recipes to the fixed helper", async (kind) => {
    const remote = new MockRemoteExecutor([ok(JSON.stringify({ ok: true, runtime: prepared }))]);
    const alias = kind === "image" ? "pytorch" : "project-a";
    const result = await new RuntimeClient(remote, policy, config).prepare(kind, alias);
    expect(result).toMatchObject({ kind, alias, scope: "login_node" });
    const command = remote.commands[0]!;
    expect(command.executable).toBe("/usr/bin/python3");
    expect(command.args.slice(0, 2)).toEqual(["-I", "-c"]);
    expect(JSON.parse(command.args[3]!)).toMatchObject({ kind, timeout_seconds: 58 });
    expect(() => renderCommand(command)).not.toThrow();
    expect(command.args[2]).not.toContain("\n");
  });

  it.each(["missing", "constructor", "../x", "pytorch;id"])("rejects alias %s before any remote command", async (alias) => {
    const remote = new MockRemoteExecutor([]);
    await expect(new RuntimeClient(remote, policy, config).prepare("image", alias)).rejects.toThrow();
    expect(remote.commands).toHaveLength(0);
  });
  it("requires explicit opt-in limits even when a recipe exists", async () => {
    const remote = new MockRemoteExecutor([]);
    await expect(new RuntimeClient(remote, { ...policy, maxRuntimeBytes: 0 }, config).prepare("image", "pytorch"))
      .rejects.toMatchObject({ code: "RUNTIME_PREPARATION_NOT_ALLOWED" });
    expect(remote.commands).toHaveLength(0);
  });
  it.each(["RUNTIME_ALREADY_EXISTS", "RUNTIME_NOT_FOUND", "RESOURCE_LIMIT_EXCEEDED", "REMOTE_COMMAND_TIMEOUT", "RUNTIME_PREPARATION_FAILED"])(
    "propagates structured %s failures", async (code) => {
      const remote = new MockRemoteExecutor([ok(JSON.stringify({ ok: false, code, message: "failure" }))]);
      await expect(new RuntimeClient(remote, policy, config).prepare("image", "pytorch")).rejects.toMatchObject({ code });
    },
  );
  it.each([
    ok("invalid"), ok("null"), ok(JSON.stringify({ ok: true, runtime: {} })),
    { ...ok(), stdoutTruncated: true }, { ...ok(), exitCode: 127 },
    ok(JSON.stringify({ ok: true, runtime: { ...prepared, bytes: policy.maxRuntimeBytes + 1 } })),
  ])("rejects malformed, oversized or failed helper output", async (result) => {
    const remote = new MockRemoteExecutor([result]);
    await expect(new RuntimeClient(remote, policy, config).prepare("image", "pytorch"))
      .rejects.toMatchObject({ code: "RUNTIME_PREPARATION_FAILED" });
  });
});
