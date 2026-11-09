import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { SshTestCluster } from "./support/ssh-test-cluster.js";

describe("runtime preparation over SSH", () => {
  let cluster: SshTestCluster;
  let settings: NodeJS.ProcessEnv;
  beforeAll(async () => {
    cluster = await SshTestCluster.start();
    const policy = parse(readFileSync(cluster.policyPath, "utf8"));
    const policyPath = join(cluster.root, "runtime-policy.yaml");
    writeFileSync(policyPath, stringify({
      ...policy,
      allowed_apptainer_images: { python: join(cluster.workspace, "images/python.sif") },
      allowed_image_sources: { python: "docker://python:3.12-slim" },
      allowed_virtualenvs: { analysis: join(cluster.workspace, "venvs/analysis") },
      allowed_virtualenv_packages: { analysis: [] },
      max_runtime_bytes: 268435456, max_runtime_files: 100000,
    }));
    const apptainer = join(cluster.root, "apptainer");
    writeFileSync(apptainer, '#!/bin/sh\n[ "$1" = pull ] && [ "$2" = --disable-cache ] || exit 99\nprintf "image fixture" > "$3"\n', { mode: 0o700 });
    settings = {
      SLURM_POLICY_PATH: policyPath, SLURM_REMOTE_APPTAINER_PATH: apptainer,
      SLURM_REMOTE_PYTHON_PATH: spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim(),
      SLURM_COMMAND_TIMEOUT_MS: "30000",
    };
  });
  afterAll(() => cluster?.stop());

  it("prepares an image through a persistent session, audits it, and refuses overwrites", () => {
    const session = cluster.run(["session", "open"], settings);
    expect(session.status, session.stderr).toBe(0);
    const result = cluster.run(["image", "pull", "python"], settings);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({ ok: true, runtime: { alias: "python", kind: "image", bytes: 13, scope: "login_node" } });
    const again = cluster.run(["image", "pull", "python"], settings);
    expect(again.json).toMatchObject({ ok: false, error: { code: "RUNTIME_ALREADY_EXISTS" } });
    expect(readFileSync(join(cluster.workspace, "images/python.sif"), "utf8")).toBe("image fixture");
    const events = readFileSync(cluster.auditLog, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(events).toContainEqual(expect.objectContaining({ action: "image.pull", result: "success" }));
    expect(events).toContainEqual(expect.objectContaining({ action: "image.pull", result: "failure", error_code: "RUNTIME_ALREADY_EXISTS" }));
  });

  it("creates a real venv that can subsequently be selected by a submitted job", () => {
    const result = cluster.run(["venv", "create", "analysis"], settings);
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({ ok: true, runtime: { alias: "analysis", kind: "virtualenv", requested_packages: [] } });
    expect(existsSync(join(cluster.workspace, "venvs/analysis/bin/python"))).toBe(true);
    const discovered = cluster.run(["discover", "virtualenvs"], {
      ...settings, SLURM_POLICY_PATH: join(cluster.root, "missing-policy.yaml"),
      SLURM_DISCOVERY_VIRTUALENV_ROOTS: join(cluster.workspace, "venvs"),
    });
    expect(discovered.status, discovered.stderr).toBe(0);
    expect(discovered.json).toMatchObject({
      ok: true, complete: true,
      virtualenvs: [{ path: join(cluster.workspace, "venvs/analysis"), python_path: join(cluster.workspace, "venvs/analysis/bin/python") }],
    });
    expect(JSON.stringify(discovered.json.virtualenvs)).not.toContain(".slurm-agent-runtime-");
    const submitted = cluster.run(["submit", "-p", "test", "--venv", "analysis", "jobs/integration.sh"], settings);
    expect(submitted.status, submitted.stderr).toBe(0);
    expect(submitted.json).toMatchObject({ ok: true, job_id: "12345" });
  });

  it("denies recipes absent from policy", () => {
    const result = cluster.run(["venv", "create", "unknown"], settings);
    expect(result.status).toBe(3);
    expect(result.json).toMatchObject({ ok: false, error: { code: "RUNTIME_PREPARATION_NOT_ALLOWED" } });
    const closed = cluster.run(["session", "close"], settings);
    expect(closed.status, closed.stderr).toBe(0);
  });
});
