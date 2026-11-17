import { describe, expect, it } from "vitest";
import { DiscoveryClient } from "../../src/discovery/client.js";
import { MockRemoteExecutor, ok } from "../support/slurm.js";

const partition = "gpu*|up|1-00:00:00|1|idle|0/64/0/64|gpu:h200:8\n";

function client(partitions: string, nodes: string) {
  return new DiscoveryClient(new MockRemoteExecutor([ok(partitions), ok(nodes)]),
    "alice", "/usr/bin/apptainer", "/usr/bin/srun", "/usr/bin/modulecmd");
}

describe("cluster discovery summaries", () => {
  it("collapses thousands of identical nodes into one profile without exposing names or state", async () => {
    const nodes = Array.from({ length: 5000 }, (_, index) =>
      `gpu${index}|gpu|${index % 2 ? "mixed" : "idle"}|64|515000|gpu:h200:8|zen4,h200`).join("\n");
    const result = await client(partition, nodes).cluster();
    expect(result).toEqual({ partitions: [{
      partition: "gpu", time_limit: "1-00:00:00", resource_profiles: [{
        node_count: 5000, cpus_per_node: 64, memory_mib_per_node: 515000,
        gres: ["gpu:h200:8"], features: ["h200", "zen4"],
      }],
    }] });
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(500);
  });

  it("keeps each actual CPU, memory, GRES and feature combination separate", async () => {
    const result = await client(partition, [
      "gpu01|gpu|idle|64|515000|gpu:h200:8|zen4,h200",
      "gpu02|gpu|down|64|515000|gpu:h200:8|h200,zen4",
      "gpu03|gpu|mixed|128|515000|gpu:h200:8|h200,zen4",
      "gpu04|gpu|mixed|64|256000|gpu:h200:8|h200,zen4",
      "gpu05|gpu|mixed|64|515000|gpu:a100:4|h200,zen4",
      "gpu06|gpu|mixed|64|515000|gpu:h200:8|h200,zen3",
    ].join("\n")).cluster();
    expect(result.partitions[0]!.resource_profiles).toHaveLength(5);
    expect(result.partitions[0]!.resource_profiles).toEqual(expect.arrayContaining([
      { node_count: 2, cpus_per_node: 64, memory_mib_per_node: 515000, gres: ["gpu:h200:8"], features: ["h200", "zen4"] },
      { node_count: 1, cpus_per_node: 128, memory_mib_per_node: 515000, gres: ["gpu:h200:8"], features: ["h200", "zen4"] },
      { node_count: 1, cpus_per_node: 64, memory_mib_per_node: 256000, gres: ["gpu:h200:8"], features: ["h200", "zen4"] },
      { node_count: 1, cpus_per_node: 64, memory_mib_per_node: 515000, gres: ["gpu:a100:4"], features: ["h200", "zen4"] },
      { node_count: 1, cpus_per_node: 64, memory_mib_per_node: 515000, gres: ["gpu:h200:8"], features: ["h200", "zen3"] },
    ]));
  });

  it("deduplicates partition state groups and nodes within each partition", async () => {
    const partitions = partition + "gpu|up|1-00:00:00|1|mixed|32/32/0/64|gpu:h200:8\n"
      + "debug|up|00:30:00|1|idle|0/64/0/64|gpu:h200:8\n";
    const nodes = "gpu01|gpu|idle|64|515000|gpu:h200:8|h200\n"
      + "gpu01|gpu|mixed|64|515000|gpu:h200:8|h200\n"
      + "gpu01|debug|idle|64|515000|gpu:h200:8|h200\n";
    const result = await client(partitions, nodes).cluster();
    expect(result.partitions.map((entry) => [entry.partition, entry.resource_profiles[0]!.node_count]))
      .toEqual([["debug", 1], ["gpu", 1]]);
  });

  it("produces the same summary regardless of row and resource-token order", async () => {
    const rows = [
      "gpu02|gpu|idle|64|515000|nvme:1,gpu:h200:8|zen4,h200",
      "gpu01|gpu|down|64|515000|gpu:h200:8,nvme:1|h200,zen4",
      "gpu03|gpu|idle|32|256000|gpu:a100:4|zen3",
    ];
    expect(await client(partition, rows.join("\n")).cluster())
      .toEqual(await client(partition, rows.reverse().join("\n")).cluster());
  });

  it("preserves GRES details containing commas in the resource summary", async () => {
    const node = "gpu01|gpu|mixed|64|515000|gpu:a100:2(IDX:0,1),nvme:1|zen4,a100\n";
    const summary = await client(partition, node).cluster();
    expect(summary).not.toHaveProperty("nodes");
    expect(summary.partitions[0]!.resource_profiles).toEqual([{
      node_count: 1, cpus_per_node: 64, memory_mib_per_node: 515000,
      gres: ["gpu:a100:2(IDX:0,1)", "nvme:1"], features: ["a100", "zen4"],
    }]);
  });

  it("preserves empty partitions and empty inventories", async () => {
    expect(await client(partition, "").cluster()).toEqual({ partitions: [{
      partition: "gpu", time_limit: "1-00:00:00", resource_profiles: [],
    }] });
    expect(await client("", "").cluster()).toEqual({ partitions: [] });
  });

  it.each([
    [partition, "gpu01|other|idle|64|515000|gpu:h200:8|h200\n"],
    [partition + "gpu|up|00:30:00|1|idle|0/64/0/64|gpu:h200:8\n", ""],
    [partition, "gpu01|gpu|idle|64|515000|gpu:h200:8|h200\ngpu01|gpu|idle|128|515000|gpu:h200:8|h200\n"],
  ])("rejects inconsistent inventory rather than publishing misleading profiles", async (partitions, nodes) => {
    await expect(client(partitions, nodes).cluster()).rejects.toMatchObject({ code: "DISCOVERY_FAILED" });
  });

  it.each([0, 1])("rejects truncated query %s instead of returning a partial summary", async (index) => {
    const results = [ok(partition), ok("gpu01|gpu|idle|64|515000|gpu:h200:8|h200\n")];
    results[index] = { ...results[index]!, stdoutTruncated: true };
    const discovery = new DiscoveryClient(new MockRemoteExecutor(results),
      "alice", "/usr/bin/apptainer", "/usr/bin/srun", "/usr/bin/modulecmd");
    await expect(discovery.cluster()).rejects.toMatchObject({ code: "DISCOVERY_FAILED" });
  });
});
