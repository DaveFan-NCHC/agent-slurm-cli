import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DiscoveryClient, parseMpiModes } from "../../src/discovery/client.js";
import type { RemoteResult, SafeCommand } from "../../src/transport/types.js";
import { MockRemoteExecutor, ok } from "../support/slurm.js";

const pluginList = "MPI plugin types are...\n  cray_shasta\n  none\n  pmi2\n  pmix\nspecific pmix plugin versions available: pmix_v3,pmix_v4\n";
const unavailable: RemoteResult = { stdout: "", stderr: "permission denied", exitCode: 1 };
const client = (remote: MockRemoteExecutor, roots = ["/work"]) => new DiscoveryClient(
  remote, "alice", "/usr/bin/apptainer", "/opt/slurm/bin/srun", "/usr/bin/modulecmd",
  { images: roots, virtualenvs: roots },
);

describe("MPI discovery", () => {
  it("parses Slurm catalogs with versioned PMIx modes and legacy srun prefixes", () => {
    expect(parseMpiModes(pluginList)).toEqual(["cray_shasta", "none", "pmi2", "pmix", "pmix_v3", "pmix_v4"]);
    expect(parseMpiModes("srun: MPI types are...\nsrun: none\nsrun: pmix\nsrun: error: ignored pmix_v99\n"))
      .toEqual(["none", "pmix"]);
    expect(parseMpiModes("warning: pmix unavailable\nnone\n")).toEqual([]);
  });

  it.each(["stdout", "stderr"] as const)("reads the catalog on %s and reports only CLI-supported modes as policy candidates", async (stream) => {
    const remote = new MockRemoteExecutor([
      ok("/opt/slurm/bin/srun\n"), ok(), { ...ok(), [stream]: pluginList },
      ok("ClusterName = secret-cluster\nMpiDefault = pmix\nOtherConfig = do-not-return\n"),
    ]);
    const result = await client(remote).mpi();
    expect(result).toMatchObject({
      scope: "login_node", modes: ["cray_shasta", "none", "pmi2", "pmix", "pmix_v3", "pmix_v4"],
      policy_compatible_modes: ["none", "pmi2", "pmix", "pmix_v3", "pmix_v4"], configured_default_mode: "pmix",
    });
    expect(JSON.stringify(result)).not.toContain("do-not-return");
    expect(remote.commands[2]).toEqual({ executable: "/opt/slurm/bin/srun", args: ["--mpi=list"], maxOutputBytes: 1048576 });
  });

  it.each([unavailable, ok("no default field\n"), { ...ok("MpiDefault = pmix\n"), stdoutTruncated: true }])(
    "preserves plugin inventory when default configuration is unavailable", async (config) => {
      const remote = new MockRemoteExecutor([ok("/opt/slurm/bin/srun\n"), ok(), ok(pluginList), config]);
      const result = await client(remote).mpi();
      expect(result.configured_default_mode).toBeNull();
      expect(result.modes).toContain("pmix");
      expect(result.warnings).toContain("Slurm MpiDefault is unavailable; the default MPI mode is unknown.");
    },
  );

  it("reports an unset default without guessing a mode", async () => {
    const remote = new MockRemoteExecutor([ok("/opt/slurm/bin/srun\n"), ok(), ok(pluginList), ok("MpiDefault = (null)\n")]);
    const result = await client(remote).mpi();
    expect(result.configured_default_mode).toBeNull();
    expect(result.warnings).toHaveLength(1);
  });

  it.each([unavailable, ok("unexpected output"), { ...ok(pluginList), stdoutTruncated: true }, { ...ok(pluginList), stderrTruncated: true }])(
    "rejects failed, malformed or truncated catalogs", async (result) => {
      const remote = new MockRemoteExecutor([ok("/opt/slurm/bin/srun\n"), ok(), result]);
      await expect(client(remote).mpi()).rejects.toMatchObject({ code: "DISCOVERY_FAILED" });
      expect(remote.commands).toHaveLength(3);
    },
  );

  it("does not invoke an unavailable srun executable", async () => {
    const remote = new MockRemoteExecutor([unavailable]);
    await expect(client(remote).mpi()).rejects.toThrow(/srun executable is unavailable/);
    expect(remote.commands).toHaveLength(1);
  });
});

describe("bounded runtime inventory", () => {
  it("deduplicates overlapping image inventories and preserves byte sizes", async () => {
    const remote = new MockRemoteExecutor([
      ok("/work\n"), ok(), ok("/work/images/a.sif\0" + "42\0"),
      ok("/work/images\n"), ok(), ok("/work/images/a.sif\0" + "42\0"),
    ]);
    await expect(client(remote, ["/work", "/work/images"]).images()).resolves.toMatchObject({
      images: [{ path: "/work/images/a.sif", size_bytes: 42 }], complete: true, max_depth: 4,
    });
  });

  it("preserves partial results with explicit warnings for inaccessible roots and directories", async () => {
    const remote = new MockRemoteExecutor([
      unavailable, ok("/work\n"), ok(), { stdout: "/work/a.sif\0" + "42\0", stderr: "denied", exitCode: 1 },
    ]);
    const result = await client(remote, ["/missing", "/work"]).images();
    expect(result).toMatchObject({ images: [{ path: "/work/a.sif", size_bytes: 42 }], complete: false });
    expect(result.warnings).toEqual(expect.arrayContaining([
      "Search root /missing is unavailable.", "Search under /work was incomplete; some directories may be inaccessible.",
    ]));
  });

  it("rejects search roots resolving to the filesystem root", async () => {
    const remote = new MockRemoteExecutor([ok("/\n")]);
    await expect(client(remote).images()).rejects.toThrow();
    expect(remote.commands).toHaveLength(1);
  });

  it.each([
    { ...ok(), stdoutTruncated: true }, { ...ok(), stderrTruncated: true },
    ok("/work/a.sif\0"), ok("/work/a.sif\0invalid\0"), ok("/work/a.sif\0" + "42"),
    ok(Array.from({ length: 1001 }, (_, index) => `/work/${index}.sif\0${index}\0`).join("")),
  ])("rejects malformed or oversized inventory without presenting it as complete", async (result) => {
    const remote = new MockRemoteExecutor([ok("/work\n"), ok(), result]);
    await expect(client(remote).images()).rejects.toMatchObject({ code: "DISCOVERY_FAILED" });
  });

  it("omits paths outside the root, traversal paths and policy-incompatible filenames", async () => {
    const remote = new MockRemoteExecutor([
      ok("/work\n"), ok(), ok("/outside/a.sif\0" + "1\0/work/../etc/a.sif\0" + "1\0/work/a b.sif\0" + "1\0/work/a.sif\0" + "1\0"),
    ]);
    await expect(client(remote).images()).resolves.toMatchObject({
      images: [{ path: "/work/a.sif", size_bytes: 1 }], complete: false,
    });
  });

  it.each(["/work/env\0", "/work/env\0target", Array(1001).fill("/work/env\0\0").join("")])(
    "rejects malformed or excessive virtualenv rows", async (output) => {
      const remote = new MockRemoteExecutor([ok("/work\n"), ok(), ok(output)]);
      await expect(client(remote).virtualenvs()).rejects.toMatchObject({ code: "DISCOVERY_FAILED" });
    },
  );

  it("does not probe managed-looking links targeting a different parent directory", async () => {
    const remote = new MockRemoteExecutor([
      ok("/work\n"), ok(), ok("/work/analysis\0/outside/.slurm-agent-runtime-abc/env\0"),
    ]);
    await expect(client(remote).virtualenvs()).resolves.toMatchObject({ virtualenvs: [], complete: false });
    expect(remote.commands).toHaveLength(3);
  });

  it.each([
    { ...ok("/work/.slurm-agent-runtime-abc/env\n"), stdoutTruncated: true },
    ok("/outside/env\n"), unavailable,
  ])("omits an alias when its canonical target cannot be verified", async (resolved) => {
    const remote = new MockRemoteExecutor([
      ok("/work\n"), ok(), ok("/work/analysis\0/work/.slurm-agent-runtime-abc/env\0"), resolved,
    ]);
    await expect(client(remote).virtualenvs()).resolves.toMatchObject({ virtualenvs: [], complete: false });
    expect(remote.commands).toHaveLength(4);
  });
});

class LocalInventoryExecutor extends MockRemoteExecutor {
  constructor() { super([]); }
  override async run(command: SafeCommand): Promise<RemoteResult> {
    this.commands.push(command);
    const result = spawnSync(command.executable, command.args, { encoding: "utf8", maxBuffer: command.maxOutputBytes });
    if (result.error) throw result.error;
    return { stdout: result.stdout, stderr: result.stderr, exitCode: result.status ?? 1 };
  }
}

describe("runtime inventory against real filesystem fixtures", () => {
  const roots: string[] = [];
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
  function workspace(): string {
    const root = mkdtempSync(join(tmpdir(), "slurm-discovery-"));
    roots.push(root);
    return root;
  }
  function environment(root: string, name: string, kind: "venv" | "conda", executable = true): string {
    const path = join(root, name);
    mkdirSync(join(path, "bin"), { recursive: true });
    if (kind === "venv") writeFileSync(join(path, "pyvenv.cfg"), "home = /usr/bin\n");
    else mkdirSync(join(path, "conda-meta"));
    writeFileSync(join(path, "bin/python"), `#!/bin/sh\ntouch '${root}/executed'\n`);
    if (executable) chmodSync(join(path, "bin/python"), 0o700);
    return path;
  }

  it("finds image candidates with depth limits and skips symlinks and unsafe names", async () => {
    const root = workspace();
    const outside = workspace();
    writeFileSync(join(root, "model.sif"), "sif candidate");
    writeFileSync(join(root, "legacy.simg"), "legacy");
    writeFileSync(join(root, "disk.img"), "disk");
    writeFileSync(join(root, "unsafe name.sif"), "skip");
    writeFileSync(join(outside, "outside.sif"), "skip");
    symlinkSync(outside, join(root, "linked-directory"));
    symlinkSync(join(outside, "outside.sif"), join(root, "linked.sif"));
    mkdirSync(join(root, "a/b/c/d"), { recursive: true });
    writeFileSync(join(root, "a/b/c/d/too-deep.sif"), "skip");
    const result = await client(new LocalInventoryExecutor(), [root]).images();
    expect(result.images).toEqual([
      { path: join(root, "disk.img"), size_bytes: 4 },
      { path: join(root, "legacy.simg"), size_bytes: 6 },
      { path: join(root, "model.sif"), size_bytes: 13 },
    ]);
    expect(result.complete).toBe(false);
  });

  it("finds venv and Conda environments without executing Python or traversing linked directories", async () => {
    const root = workspace();
    const outside = workspace();
    const conda = environment(root, "conda", "conda");
    const venv = environment(root, "venv", "venv");
    environment(root, "broken", "venv", false);
    const external = environment(outside, "external", "venv");
    symlinkSync(external, join(root, "linked-env"));
    environment(venv, "nested-env", "venv");
    const linkedPython = join(root, "linked-python");
    mkdirSync(join(linkedPython, "bin"), { recursive: true });
    writeFileSync(join(linkedPython, "pyvenv.cfg"), "");
    symlinkSync(join(venv, "bin/python"), join(linkedPython, "bin/python"));
    const result = await client(new LocalInventoryExecutor(), [root]).virtualenvs();
    expect(result.virtualenvs).toEqual([conda, linkedPython, venv].map((path) => ({ path, python_path: `${path}/bin/python` })));
    expect(result.complete).toBe(true);
    expect(existsSync(join(root, "executed"))).toBe(false);
  });

  it("lists published environment paths while hiding their backing directories and unfinished runtimes", async () => {
    const root = workspace();
    const actual = environment(root, ".slurm-agent-runtime-published/env", "venv");
    const relativeActual = environment(root, ".slurm-agent-runtime-relative/env", "venv");
    const alias = join(root, "analysis");
    const relativeAlias = join(root, "project");
    symlinkSync(actual, alias);
    symlinkSync(".slurm-agent-runtime-relative/env", relativeAlias);
    environment(root, ".slurm-agent-runtime-unpublished/env", "venv");
    writeFileSync(join(root, ".slurm-agent-runtime-unpublished/image.sif"), "partial");
    const ordinary = environment(root, "ordinary", "conda");
    const result = await client(new LocalInventoryExecutor(), [root]).virtualenvs();
    expect(result.virtualenvs).toEqual([alias, ordinary, relativeAlias].map((path) => ({ path, python_path: `${path}/bin/python` })));
    expect(result.complete).toBe(true);
    expect(JSON.stringify(result.virtualenvs)).not.toContain(".slurm-agent-runtime-");
    expect(existsSync(relativeActual)).toBe(true);
    expect(existsSync(join(root, "executed"))).toBe(false);
    await expect(client(new LocalInventoryExecutor(), [root]).images()).resolves.toMatchObject({ images: [], complete: true });
  });

  it("uses the published path when that alias itself is an explicit search root", async () => {
    const root = workspace();
    const actual = environment(root, ".slurm-agent-runtime-published/env", "venv");
    const alias = join(root, "analysis");
    symlinkSync(actual, alias);
    await expect(client(new LocalInventoryExecutor(), [alias, root]).virtualenvs()).resolves.toMatchObject({
      virtualenvs: [{ path: alias, python_path: `${alias}/bin/python` }], complete: true,
    });
  });

  it("hides broken, invalid and redirected managed-looking links while preserving valid environments", async () => {
    const root = workspace();
    const outside = workspace();
    const external = environment(outside, ".slurm-agent-runtime-external/env", "venv");
    const valid = environment(root, ".slurm-agent-runtime-valid/env", "venv");
    symlinkSync(valid, join(root, "analysis"));
    symlinkSync(external, join(root, "outside"));
    symlinkSync(join(outside, ".slurm-agent-runtime-external"), join(root, ".slurm-agent-runtime-redirected"));
    symlinkSync(join(root, ".slurm-agent-runtime-redirected/env"), join(root, "redirected"));
    symlinkSync(join(root, ".slurm-agent-runtime-missing/env"), join(root, "broken"));
    const invalid = environment(root, ".slurm-agent-runtime-invalid/env", "venv", false);
    symlinkSync(invalid, join(root, "invalid"));
    const result = await client(new LocalInventoryExecutor(), [root]).virtualenvs();
    expect(result).toMatchObject({
      virtualenvs: [{ path: join(root, "analysis"), python_path: join(root, "analysis/bin/python") }], complete: false,
    });
    expect(result.warnings).toContain("Managed virtualenv links with unavailable, redirected or invalid targets were omitted.");
  });

  it("finds a published alias at the search depth limit without exposing its deeper backing directory", async () => {
    const root = workspace();
    const parent = join(root, "a/b/c");
    mkdirSync(parent, { recursive: true });
    const actual = environment(parent, ".slurm-agent-runtime-published/env", "venv");
    const alias = join(parent, "analysis");
    symlinkSync(actual, alias);
    await expect(client(new LocalInventoryExecutor(), [root]).virtualenvs()).resolves.toMatchObject({
      virtualenvs: [{ path: alias, python_path: `${alias}/bin/python` }], complete: true,
    });
  });
});
