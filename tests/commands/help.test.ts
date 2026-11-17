import { describe, expect, it, vi } from "vitest";
import { main } from "../../src/cli.js";
import { Sink } from "../support/cli.js";

const commands = [
  "session", "submit", "policy", "discover", "image", "venv", "cluster-info", "modules",
  "nodes", "list", "history", "fairshare", "status", "diagnose", "usage", "cancel",
  "hold", "release", "requeue", "update", "signal", "logs", "artifact", "artifacts", "wait",
  "session open", "session status", "session close", "session answer",
  "discover cluster", "discover modules", "discover associations", "discover runtimes",
  "discover images", "discover mpi", "discover virtualenvs", "image pull", "venv create",
];

describe("command help", () => {
  describe.each(["--help", "-h"])("%s", (flag) => {
    it.each(commands)("shows %s help without configuration or a remote executor", async (command) => {
      const stdout = new Sink();
      const stderr = new Sink();
      const executorFactory = vi.fn(() => { throw new Error("Help must not create an executor."); });
      expect(await main(command.split(" ").concat(flag), {}, stdout, stderr as never, executorFactory)).toBe(0);
      expect(stdout.value).toContain(`Usage:\n  slurm-agent ${command}`);
      expect(stdout.value).toContain("-h, --help");
      expect(stderr.value).toBe("");
      expect(executorFactory).not.toHaveBeenCalled();
      if (command !== "submit") expect(stdout.value).not.toContain("--cpus-per-task");
    });

    it("preserves top-level help", async () => {
      const stdout = new Sink();
      expect(await main([flag], {}, stdout)).toBe(0);
      for (const command of commands) {
        // The overview combines actions and discovery targets on shared usage lines.
        if (!command.includes(" ")) expect(stdout.value).toContain(`slurm-agent ${command}`);
      }
    });
  });

  it.each([
    ["status", "12345", "--help"],
    ["cancel", "12345_7", "-h"],
    ["submit", "-p", "dev", "--help"],
    ["history", "--days=7", "--help"],
    ["session", "--help", "answer"],
    ["session", "answer", "challenge-id", "--help"],
    ["image", "pull", "python", "--help"],
    ["venv", "create", "analysis", "-h"],
  ])("handles help alongside supplied arguments: %j", async (...argv) => {
    const stdout = new Sink();
    expect(await main(argv, {}, stdout)).toBe(0);
    expect(stdout.value).toContain("Usage:");
  });

  it.each([
    ["unknown", "--help"],
    ["exec", "--help"],
    ["__session-worker", "--help"],
    ["session", "restart", "--help"],
    ["discover", "unknown", "-h"],
    ["image", "build", "--help"],
    ["venv", "exec", "--help"],
    ["session", "constructor", "--help"],
    ["discover", "__proto__", "--help"],
    ["list", "--help=true"],
    ["list", "--", "--help"],
    ["list", "--state", "--help"],
  ])("keeps invalid commands, help values and argument boundaries invalid: %j", async (...argv) => {
    const stdout = new Sink();
    expect(await main(argv, {}, stdout)).toBe(2);
    expect(JSON.parse(stdout.value)).toMatchObject({ ok: false, error: { code: "INVALID_ARGUMENT" } });
  });

  it.each([
    ["session", "answer", "challenge-id", "--response=--help"],
    ["session", "answer", "challenge-id", "--response", "-h"],
  ])("preserves help-like option values: %j", async (...argv) => {
    const stdout = new Sink();
    // A valid operation reaches configuration loading rather than displaying help.
    expect(await main(argv, {}, stdout)).toBe(1);
    expect(JSON.parse(stdout.value)).toMatchObject({ ok: false, error: { code: "CONFIGURATION_ERROR" } });
  });
});
