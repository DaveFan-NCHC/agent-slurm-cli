import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { loadPolicy } from "../../src/policy/loader.js";
import { imageSources, virtualenvPackages } from "../../src/policy/runtime.js";

describe("runtime preparation policy", () => {
  const destinations = { test: "/shared/images/test.sif" };
  it.each(["docker://ubuntu:24.04", "oras://ghcr.io/org/model:1.0", "docker://registry.example:5000/org/model:gpu", `docker://org/model@sha256:${"a".repeat(64)}`])(
    "accepts a tagged or digest-pinned registry source %s", (source) => {
      expect(imageSources({ test: source }, destinations)).toEqual({ test: source });
    },
  );
  it.each(["docker://ubuntu", "https://example.com/a.sif", "docker://user:pass@registry/image:1", "docker://x:1;id", "docker://x:1\n", "file:///etc/passwd", "docker://../x:1", "docker://x@sha256:abc"])(
    "rejects unapproved image source syntax %j", (source) => {
      expect(() => imageSources({ test: source }, destinations)).toThrow();
    },
  );
  it("requires a destination mapped to each recipe and refuses ambiguous destinations", () => {
    expect(() => imageSources({ missing: "docker://ubuntu:24.04" }, destinations)).toThrow();
    expect(() => imageSources({ test: "docker://ubuntu:24.04" }, { test: "/shared/image" })).toThrow();
    expect(() => virtualenvPackages({ test: [] }, { test: "/shared/venv/" })).toThrow();
    expect(() => virtualenvPackages({ constructor: [] }, {})).toThrow();
  });
  it("accepts empty environments and explicit package pins with extras and local versions", () => {
    expect(virtualenvPackages({ test: [] }, { test: "/shared/venv" })).toEqual({ test: [] });
    const packages = ["numpy==2.1.3", "torch==2.5.1+cu124", "requests[socks]==2.32.3"];
    expect(virtualenvPackages({ test: packages }, { test: "/shared/venv" })).toEqual({ test: packages });
  });
  it.each(["numpy", "numpy>=2", "numpy==2.*", "--target=/tmp", "./wheel.whl", "https://example/a.whl", "a @ https://x", "a==1;id", "a==1\n--index-url=x"])(
    "rejects unconstrained or executable package input %j", (entry) => {
      expect(() => virtualenvPackages({ test: [entry] }, { test: "/shared/venv" })).toThrow();
    },
  );
  it("bounds package counts and rejects malformed mappings", () => {
    expect(() => virtualenvPackages({ test: Array(129).fill("a==1") }, { test: "/shared/venv" })).toThrow();
    expect(() => virtualenvPackages({ test: ["a==1", "a==1"] }, { test: "/shared/venv" })).toThrow();
    expect(() => virtualenvPackages({ test: "a==1" }, { test: "/shared/venv" })).toThrow();
    expect(() => imageSources([], destinations)).toThrow();
  });

  const roots: string[] = [];
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
  function policy(extra: Record<string, unknown> = {}) {
    const root = mkdtempSync(join(tmpdir(), "runtime-policy-"));
    roots.push(root);
    const path = join(root, "policy.yaml");
    writeFileSync(path, stringify({
      allowed_partitions: ["cpu"], max_nodes: 1, max_ntasks: 1, max_cpus_per_task: 1, max_memory_gb: 1,
      max_time_minutes: 10, ...extra,
    }));
    return loadPolicy(path);
  }
  it("keeps preparation disabled for existing policy files", () => {
    expect(policy()).toMatchObject({ allowedImageSources: {}, allowedVirtualenvPackages: {}, maxRuntimeBytes: 0, maxRuntimeFiles: 0 });
  });
  it("loads opt-in recipes and limits", () => {
    expect(policy({
      allowed_apptainer_images: destinations, allowed_image_sources: { test: "docker://ubuntu:24.04" },
      allowed_virtualenvs: { env: "/shared/env" }, allowed_virtualenv_packages: { env: ["numpy==2.1.3"] },
      max_runtime_bytes: 10737418240, max_runtime_files: 100000,
    })).toMatchObject({
      allowedImageSources: { test: "docker://ubuntu:24.04" }, allowedVirtualenvPackages: { env: ["numpy==2.1.3"] },
      maxRuntimeBytes: 10737418240, maxRuntimeFiles: 100000,
    });
  });
  it.each(["max_runtime_bytes", "max_runtime_files"])("rejects invalid %s", (key) => {
    expect(() => policy({ [key]: -1 })).toThrow();
    expect(() => policy({ [key]: 1.5 })).toThrow();
  });
});
