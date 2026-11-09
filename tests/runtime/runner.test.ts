import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RUNTIME_PREPARATION_RUNNER } from "../../src/runtime/runner.js";

const python = execFileSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "runtime-runner-"));
  roots.push(root);
  const executable = (name: string, program: string) => {
    const path = join(root, name);
    writeFileSync(path, `#!${python}\n${program}\n`, { mode: 0o700 });
    return path;
  };
  const apptainer = executable("apptainer", [
    "import pathlib, sys",
    'assert sys.argv[1:3] == ["pull", "--disable-cache"]',
    'assert sys.argv[4] == "docker://org/image:1"',
    'pathlib.Path(sys.argv[3]).write_bytes(b"test-image")',
  ].join("\n"));
  const spec = {
    kind: "image", destination: join(root, "image.sif"), apptainer, source: "docker://org/image:1",
    max_bytes: 256 * 1024 * 1024, max_files: 100000, timeout_seconds: 20,
  };
  return { root, executable, spec };
}
function prepare(spec: Record<string, unknown>, basePython?: string) {
  const prefix = basePython ? `import sys; sys.executable = ${JSON.stringify(basePython)}; ` : "";
  const result = spawnSync(python, ["-I", "-c", prefix + RUNTIME_PREPARATION_RUNNER, JSON.stringify(spec)], {
    encoding: "utf8", timeout: 25000,
  });
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}
function expectNoStaging(root: string) {
  expect(readdirSync(root).filter((name) => name.startsWith(".slurm-agent-runtime-"))).toEqual([]);
}

describe("trusted runtime preparation helper", () => {
  it("pulls an image with fixed flags, publishes it without overwrite and records its checksum", () => {
    const { root, spec } = fixture();
    const result = prepare(spec);
    expect(result).toMatchObject({ ok: true, runtime: { path: spec.destination, bytes: 10, files: 1 } });
    expect(result.runtime.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(readFileSync(spec.destination, "utf8")).toBe("test-image");
    expectNoStaging(root);
  });
  it.each(["file", "symlink"])("refuses an existing %s without modifying it", (type) => {
    const { root, spec } = fixture();
    if (type === "file") writeFileSync(spec.destination, "original");
    else symlinkSync(join(root, "missing"), spec.destination);
    expect(prepare(spec)).toMatchObject({ ok: false, code: "RUNTIME_ALREADY_EXISTS" });
    if (type === "file") expect(readFileSync(spec.destination, "utf8")).toBe("original");
    else expect(lstatSync(spec.destination).isSymbolicLink()).toBe(true);
    expectNoStaging(root);
  });
  it("preserves a destination that appears during a pull", () => {
    const { root, spec, executable } = fixture();
    const apptainer = executable("concurrent-pull", `import pathlib, sys\npathlib.Path(sys.argv[3]).write_bytes(b"new")\npathlib.Path(${JSON.stringify(spec.destination)}).write_text("concurrent")`);
    expect(prepare({ ...spec, apptainer })).toMatchObject({ ok: false, code: "RUNTIME_ALREADY_EXISTS" });
    expect(readFileSync(spec.destination, "utf8")).toBe("concurrent");
    expectNoStaging(root);
  });
  it("cleans incomplete images on tool failure, timeout and size-limit failure", () => {
    const { root, spec, executable } = fixture();
    const failing = executable("failing", 'import pathlib, sys\npathlib.Path(sys.argv[3]).write_text("partial")\nsys.exit(7)');
    expect(prepare({ ...spec, apptainer: failing })).toMatchObject({ ok: false, code: "RUNTIME_PREPARATION_FAILED" });
    const slow = executable("slow", "import time\ntime.sleep(10)");
    expect(prepare({ ...spec, apptainer: slow, timeout_seconds: 0.1 })).toMatchObject({ ok: false, code: "REMOTE_COMMAND_TIMEOUT" });
    expect(prepare({ ...spec, max_bytes: 1 })).toMatchObject({ ok: false, code: "RESOURCE_LIMIT_EXCEEDED" });
    expect(existsSync(spec.destination)).toBe(false);
    expectNoStaging(root);
  });
  it("creates a real venv at a stable path so pip shebangs remain usable after publishing", () => {
    const { root, spec } = fixture();
    const destination = join(root, "venv");
    const result = prepare({ ...spec, kind: "virtualenv", destination, packages: [] });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(lstatSync(destination).isSymbolicLink()).toBe(true);
    expect(result.runtime.resolved_path).not.toBe(destination);
    const pip = spawnSync(join(destination, "bin/pip"), ["--version"], { encoding: "utf8" });
    expect(pip.status, pip.stderr).toBe(0);
    expect(readFileSync(join(destination, "bin/pip"), "utf8")).toContain(result.runtime.resolved_path);
    const again = prepare({ ...spec, kind: "virtualenv", destination, packages: [] });
    expect(again).toMatchObject({ ok: false, code: "RUNTIME_ALREADY_EXISTS" });
    expect(existsSync(result.runtime.resolved_path)).toBe(true);
  }, 25000);
  it("installs pinned packages with fixed pip options and does not publish failed or over-limit environments", () => {
    const { root, spec, executable } = fixture();
    const pipLog = join(root, "pip-args.json");
    const pipProgram = `#!${python}\nimport json, pathlib, sys\npathlib.Path(${JSON.stringify(pipLog)}).write_text(json.dumps(sys.argv[1:]))\nsys.exit(0 if "good==1" in sys.argv else 7)\n`;
    const fakePython = executable("fake-python", [
      "import pathlib, sys",
      'assert sys.argv[1:4] == ["-I", "-m", "venv"]',
      "root = pathlib.Path(sys.argv[4])",
      '(root / "bin").mkdir(parents=True)',
      '(root / "pyvenv.cfg").write_text("fixture")',
      `(root / "bin/python").write_text(${JSON.stringify(pipProgram)})`,
      '(root / "bin/python").chmod(0o700)',
    ].join("\n"));
    const good = prepare({ ...spec, kind: "virtualenv", destination: join(root, "good"), packages: ["good==1"] }, fakePython);
    expect(good).toMatchObject({ ok: true });
    expect(JSON.parse(readFileSync(pipLog, "utf8"))).toEqual([
      "-I", "-m", "pip", "--isolated", "--require-virtualenv", "install", "--no-input", "--disable-pip-version-check",
      "--no-cache-dir", "--no-compile", "--only-binary=:all:", "--index-url", "https://pypi.org/simple", "good==1",
    ]);
    const before = readdirSync(root).filter((name) => name.startsWith(".slurm-agent-runtime-"));
    const failed = prepare({ ...spec, kind: "virtualenv", destination: join(root, "bad"), packages: ["bad==1"] }, fakePython);
    expect(failed).toMatchObject({ ok: false, code: "RUNTIME_PREPARATION_FAILED" });
    const tooMany = prepare({ ...spec, kind: "virtualenv", destination: join(root, "large"), packages: [], max_files: 1 }, fakePython);
    expect(tooMany).toMatchObject({ ok: false, code: "RESOURCE_LIMIT_EXCEEDED" });
    expect(existsSync(join(root, "bad"))).toBe(false);
    expect(existsSync(join(root, "large"))).toBe(false);
    expect(readdirSync(root).filter((name) => name.startsWith(".slurm-agent-runtime-"))).toEqual(before);
  });
});
