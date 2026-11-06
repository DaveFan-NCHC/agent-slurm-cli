import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SshTestCluster } from "./support/ssh-test-cluster.js";

describe("runtime discovery over SSH", () => {
  let cluster: SshTestCluster;
  beforeAll(async () => { cluster = await SshTestCluster.start(); });
  afterAll(() => cluster?.stop());

  it("transports NUL-delimited image and environment inventories without operational policy", () => {
    const imagePath = join(cluster.workspace, "model.sif");
    writeFileSync(imagePath, "candidate");
    const venv = join(cluster.workspace, "venv");
    mkdirSync(join(venv, "bin"), { recursive: true });
    writeFileSync(join(venv, "pyvenv.cfg"), "home = /usr/bin\n");
    writeFileSync(join(venv, "bin/python"), "#!/bin/sh\nexit 99\n", { mode: 0o700 });
    const settings = {
      SLURM_POLICY_PATH: join(cluster.root, "missing-policy.yaml"),
      SLURM_DISCOVERY_IMAGE_ROOTS: cluster.workspace, SLURM_DISCOVERY_VIRTUALENV_ROOTS: cluster.workspace,
    };
    const images = cluster.run(["discover", "images"], settings);
    expect(images.status, images.stderr).toBe(0);
    expect(images.json).toMatchObject({
      ok: true, discovery: "images", scope: "login_node", complete: true,
      images: [{ path: imagePath, size_bytes: 9 }],
    });
    const environments = cluster.run(["discover", "virtualenvs"], settings);
    expect(environments.status, environments.stderr).toBe(0);
    expect(environments.json).toMatchObject({
      ok: true, discovery: "virtualenvs", complete: true,
      virtualenvs: [{ path: venv, python_path: join(venv, "bin/python") }],
    });
  });

  it("discovers MPI through the trusted executable and reads the configured Slurm default", () => {
    const srun = join(cluster.root, "fake-slurm", "bin", "srun");
    writeFileSync(srun, [
      "#!/bin/sh",
      'if [ "$#" -ne 1 ] || [ "$1" != "--mpi=list" ]; then exit 99; fi',
      "printf 'MPI plugin types are...\\nnone\\npmix\\nspecific pmix plugin versions available: pmix_v4\\n' >&2",
      "",
    ].join("\n"), { mode: 0o700 });
    const result = cluster.run(["discover", "mpi"], {
      SLURM_REMOTE_SRUN_PATH: srun, SLURM_POLICY_PATH: join(cluster.root, "missing-policy.yaml"),
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.json).toMatchObject({
      ok: true, discovery: "mpi", modes: ["none", "pmix", "pmix_v4"],
      policy_compatible_modes: ["none", "pmix", "pmix_v4"], configured_default_mode: "pmix",
    });
    expect(cluster.calls()).toContain("scontrol\tshow\tconfig");
    expect(cluster.calls().some((call) => call.startsWith("sbatch\t"))).toBe(false);
  });
});
