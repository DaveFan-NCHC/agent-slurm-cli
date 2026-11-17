import { stripVTControlCharacters } from "node:util";
import { posix } from "node:path";
import { AgentError, ExitCode } from "../errors/errors.js";
import { supportedMpiMode } from "../policy/types.js";
import { parseClusterInfo } from "../slurm/parser.js";
import type { PartitionInfo } from "../slurm/types.js";
import type { RemoteExecutor, RemoteResult, TrustedRemoteExecutablePath } from "../transport/types.js";
import type {
  AssociationDiscovery, ClusterDiscovery, DiscoveryNodeInfo,
  DiscoveryPartitionSummary, DiscoveryResourceProfile, DiscoverySearchRoots, ImageDiscovery,
  ReservationDiscovery, RuntimeDiscovery, VirtualenvDiscovery,
} from "./types.js";

const MAX_DISCOVERY_OUTPUT_BYTES = 1048576;
const MAX_SEARCH_DEPTH = 4;
const MAX_INVENTORY_ENTRIES = 1000;
const safeInventoryPath = /^\/[A-Za-z0-9_./+-]+$/;
const managedRuntimePrefix = ".slurm-agent-runtime-";

function isInternalRuntimePath(path: string): boolean {
  return path.split("/").some((part) => part.startsWith(managedRuntimePrefix));
}
const moduleNamePattern = /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}(?:\/[A-Za-z0-9][A-Za-z0-9_.+-]{0,127})*$/;

function failed(result: RemoteResult, message: string): never {
  throw new AgentError("DISCOVERY_FAILED", message, ExitCode.General, { remote_exit_code: result.exitCode });
}

function trustedExecutable(path: string, label: string): TrustedRemoteExecutablePath {
  if (!/^\/[A-Za-z0-9_./+-]+$/.test(path) || path.split("/").includes("..")) {
    throw new AgentError("DISCOVERY_FAILED", `${label} resolved to an unsafe path.`, ExitCode.General);
  }
  return path as TrustedRemoteExecutablePath;
}

export function parseModuleCatalog(output: string): string[] {
  const modules = new Set<string>();
  const sanitized = stripVTControlCharacters(output).replace(/\r/g, "");
  for (const rawLine of sanitized.split("\n")) {
    let line = rawLine.trim();
    if (!line || line.endsWith(":") || /^-+$/.test(line)) continue;
    line = line.replace(/(?:\s+<[^>]+>)+\s*$/, "").trim();
    line = line.replace(/\s*\((?:D|L|S|default)\)\s*$/i, "").trim();
    const alias = /^([A-Za-z0-9][A-Za-z0-9_.+-]*(?:\/[A-Za-z0-9][A-Za-z0-9_.+-]*)*)\(@/.exec(line);
    if (alias) line = alias[1]!;
    if (line.endsWith("/")) continue;
    if (moduleNamePattern.test(line)) modules.add(line);
  }
  return [...modules].sort((left, right) => left.localeCompare(right));
}

export function parseMpiModes(output: string): string[] {
  const modes = new Set<string>();
  let inCatalog = false;
  for (const rawLine of stripVTControlCharacters(output).split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^srun:\s*/, "");
    if (/^MPI (?:plugin )?types are[.:]*$/i.test(line)) {
      inCatalog = true;
      continue;
    }
    const versions = /^specific pmix plugin versions available:\s*(.*)$/i.exec(line);
    if (versions) {
      for (const mode of versions[1]!.split(/[\s,]+/)) {
        if (/^pmix_v[1-9]\d*$/.test(mode)) modes.add(mode);
      }
    } else if (inCatalog && line) {
      // Catalog entries are one name per line; never interpret diagnostic prose as modes.
      if (/^[A-Za-z0-9_]{1,64}$/.test(line)) modes.add(line);
      else inCatalog = false;
    }
  }
  return [...modes].sort();
}

export function parseAssociations(output: string): AssociationDiscovery[] {
  const seen = new Set<string>();
  const associations: AssociationDiscovery[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [account = "", partitionText = "", qosText = "", defaultQos = ""] = line.split("|");
    if (!/^[A-Za-z0-9_.-]+$/.test(account)) continue;
    const partitions = partitionText.split(",").filter((entry) => /^[A-Za-z0-9_.-]+$/.test(entry));
    const qos = qosText.split(",").filter((entry) => /^[A-Za-z0-9_.-]+$/.test(entry));
    const key = JSON.stringify([account, partitions, qos, defaultQos]);
    if (seen.has(key)) continue;
    seen.add(key);
    associations.push({
      account,
      partitions,
      qos,
      ...(/^[A-Za-z0-9_.-]+$/.test(defaultQos) ? { default_qos: defaultQos } : {}),
    });
  }
  return associations;
}

export function parseReservations(output: string): ReservationDiscovery[] {
  const reservations: ReservationDiscovery[] = [];
  for (const line of output.split(/\r?\n/)) {
    const fields = new Map<string, string>();
    for (const match of line.matchAll(/(?:^|\s)([A-Za-z][A-Za-z0-9]*)=([^\s]*)/g)) {
      fields.set(match[1]!, match[2]!);
    }
    const name = fields.get("ReservationName");
    if (!name || !/^[A-Za-z0-9_.-]+$/.test(name)) continue;
    const list = (key: string): string[] => (fields.get(key) ?? "")
      .split(",")
      .filter((entry) => entry && /^[A-Za-z0-9_.@+*-]+$/.test(entry));
    reservations.push({
      name,
      partitions: list("PartitionName"),
      accounts: list("Accounts"),
      users: list("Users"),
      ...(fields.get("State") ? { state: fields.get("State") } : {}),
      ...(fields.get("StartTime") ? { start_time: fields.get("StartTime") } : {}),
      ...(fields.get("EndTime") ? { end_time: fields.get("EndTime") } : {}),
      flags: list("Flags"),
    });
  }
  return reservations;
}

function parseNonNegativeInteger(value: string, context: string): number {
  if (!/^\d+$/.test(value)) {
    throw new AgentError("DISCOVERY_FAILED", `Unexpected ${context} output.`, ExitCode.General);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new AgentError("DISCOVERY_FAILED", `Unexpected ${context} output.`, ExitCode.General);
  }
  return parsed;
}

function splitSlurmList(value: string): string[] {
  if (!value || ["N/A", "(null)", "None", "Unknown"].includes(value)) return [];
  const entries: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    else if (value[index] === ")" && depth > 0) depth -= 1;
    else if (value[index] === "," && depth === 0) {
      entries.push(value.slice(start, index));
      start = index + 1;
    }
  }
  entries.push(value.slice(start));
  return entries.filter(Boolean);
}

export function parseDiscoveryNodes(output: string): DiscoveryNodeInfo[] {
  return output.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const fields = line.split("|").map((field) => field.trim());
    const nodeName = fields[0] ?? "";
    const partition = (fields[1] ?? "").replace(/\*$/, "");
    if (fields.length !== 7 || !/^[A-Za-z0-9_.-]+$/.test(nodeName) ||
        !/^[A-Za-z0-9_.-]+$/.test(partition)) {
      throw new AgentError("DISCOVERY_FAILED", "Unexpected sinfo node discovery output.", ExitCode.General);
    }
    return {
      node_name: nodeName,
      partition,
      state: fields[2]!,
      cpus: { total: parseNonNegativeInteger(fields[3]!, "sinfo CPU count") },
      memory: { total_mib: parseNonNegativeInteger(fields[4]!, "sinfo memory") },
      gres: splitSlurmList(fields[5]!),
      features: splitSlurmList(fields[6]!),
    };
  });
}

function summarizeCluster(partitions: PartitionInfo[], nodes: DiscoveryNodeInfo[]): DiscoveryPartitionSummary[] {
  const summaries = new Map<string, DiscoveryPartitionSummary>();
  const profiles = new Map<string, Map<string, DiscoveryResourceProfile>>();
  for (const partition of partitions) {
    const existing = summaries.get(partition.partition);
    if (existing && existing.time_limit !== partition.time_limit) {
      throw new AgentError("DISCOVERY_FAILED", "Conflicting partition time limits in cluster discovery; retry the query.", ExitCode.General);
    }
    if (!existing) {
      summaries.set(partition.partition, {
        partition: partition.partition, time_limit: partition.time_limit, resource_profiles: [],
      });
      profiles.set(partition.partition, new Map());
    }
  }
  const seenNodes = new Map<string, string>();
  for (const node of nodes) {
    const partitionProfiles = profiles.get(node.partition);
    if (!partitionProfiles) {
      throw new AgentError("DISCOVERY_FAILED", "Node discovery returned an unknown partition; retry the query.", ExitCode.General);
    }
    const gres = [...new Set(node.gres)].sort();
    const features = [...new Set(node.features)].sort();
    const key = JSON.stringify([node.cpus.total, node.memory.total_mib, gres, features]);
    const nodeKey = JSON.stringify([node.partition, node.node_name]);
    const existingKey = seenNodes.get(nodeKey);
    if (existingKey !== undefined) {
      if (existingKey !== key) {
        throw new AgentError("DISCOVERY_FAILED", "Conflicting node resources in cluster discovery; retry the query.", ExitCode.General);
      }
      continue;
    }
    seenNodes.set(nodeKey, key);
    const profile = partitionProfiles.get(key);
    if (profile) profile.node_count += 1;
    else partitionProfiles.set(key, {
      node_count: 1, cpus_per_node: node.cpus.total, memory_mib_per_node: node.memory.total_mib,
      gres, features,
    });
  }
  return [...summaries.values()].sort((left, right) => left.partition.localeCompare(right.partition))
    .map((summary) => ({
      ...summary,
      resource_profiles: [...profiles.get(summary.partition)!.entries()]
        .sort(([left], [right]) => left.localeCompare(right)).map(([, profile]) => profile),
    }));
}

export class DiscoveryClient {
  constructor(
    private readonly executor: RemoteExecutor,
    private readonly user: string,
    private readonly remoteApptainerPath: string,
    private readonly remoteSrunPath: string,
    private readonly remoteModulecmdPath: string,
    private readonly searchRoots: DiscoverySearchRoots = {},
  ) {}

  private async runtime(path: string): Promise<RuntimeDiscovery> {
    const resolved = await this.executor.run({ executable: "realpath", args: ["-e", "--", path] });
    const resolvedPath = resolved.exitCode === 0 ? resolved.stdout.trim() : undefined;
    if (!resolvedPath) return { configured_path: path, available: false, executable: false };
    trustedExecutable(resolvedPath, "Runtime executable");
    const executable = await this.executor.run({ executable: "test", args: ["-x", resolvedPath] });
    return {
      configured_path: path,
      resolved_path: resolvedPath,
      available: true,
      executable: executable.exitCode === 0,
    };
  }

  async cluster(): Promise<ClusterDiscovery> {
    const partitions = await this.executor.run({
      executable: "sinfo",
      args: ["--noheader", "--format=%P|%a|%l|%D|%t|%C|%G"],
      maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    if (partitions.exitCode !== 0) failed(partitions, "Unable to discover Slurm partitions.");
    if (partitions.stdoutTruncated) failed(partitions, "Slurm partition discovery exceeded the safe output limit.");
    const nodes = await this.executor.run({
      executable: "sinfo",
      args: [
        "--noheader", "--Node",
        "--format=%N|%P|%T|%c|%m|%G|%f",
      ],
      maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    if (nodes.exitCode !== 0) failed(nodes, "Unable to discover Slurm nodes.");
    if (nodes.stdoutTruncated) failed(nodes, "Slurm node discovery exceeded the safe output limit.");
    const nodeDetails = parseDiscoveryNodes(nodes.stdout);
    return {
      partitions: summarizeCluster(parseClusterInfo(partitions.stdout), nodeDetails),
    };
  }

  async modules(): Promise<{ modules: string[] }> {
    const runtime = await this.runtime(this.remoteModulecmdPath);
    if (!runtime.executable || !runtime.resolved_path) {
      throw new AgentError("DISCOVERY_FAILED", "Configured modulecmd executable is unavailable.", ExitCode.General);
    }
    const result = await this.executor.run({
      executable: trustedExecutable(runtime.resolved_path, "modulecmd executable"),
      args: ["bash", "--no_redirect", "-t", "avail"],
      maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    if (result.exitCode !== 0) failed(result, "Unable to discover environment modules.");
    if (result.stdoutTruncated || result.stderrTruncated) {
      failed(result, "Environment module discovery exceeded the safe output limit.");
    }
    return { modules: parseModuleCatalog(result.stderr || result.stdout) };
  }

  async associations(): Promise<Record<string, unknown>> {
    const warnings: string[] = [];
    const associationResult = await this.executor.run({
      executable: "sacctmgr",
      args: [
        "--noheader", "--parsable2", "show", "associations", "where", `user=${this.user}`,
        "format=Account,Partition,QOS,DefaultQOS",
      ],
      maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    let associations: AssociationDiscovery[] = [];
    if (associationResult.exitCode === 0 && !associationResult.stdoutTruncated) {
      associations = parseAssociations(associationResult.stdout);
    } else {
      warnings.push("Slurm associations are unavailable to the configured SSH user.");
    }
    const reservationResult = await this.executor.run({
      executable: "scontrol", args: ["--oneliner", "show", "reservation"],
      maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    let reservations: ReservationDiscovery[] = [];
    if (reservationResult.exitCode === 0 && !reservationResult.stdoutTruncated) {
      reservations = parseReservations(reservationResult.stdout);
    } else {
      warnings.push("Slurm reservations are unavailable to the configured SSH user.");
    }
    return {
      user: this.user,
      associations,
      accounts: [...new Set(associations.map((entry) => entry.account))].sort(),
      qos: [...new Set(associations.flatMap((entry) => entry.qos))].sort(),
      reservations,
      ...(warnings.length ? { warnings } : {}),
    };
  }

  async runtimes(): Promise<Record<string, RuntimeDiscovery>> {
    const apptainer = await this.runtime(this.remoteApptainerPath);
    const srun = await this.runtime(this.remoteSrunPath);
    const modulecmd = await this.runtime(this.remoteModulecmdPath);
    return { apptainer, srun, modulecmd };
  }

  async mpi(): Promise<Record<string, unknown>> {
    const srun = await this.runtime(this.remoteSrunPath);
    if (!srun.executable || !srun.resolved_path) {
      throw new AgentError("DISCOVERY_FAILED", "Configured srun executable is unavailable.", ExitCode.General);
    }
    const result = await this.executor.run({
      executable: trustedExecutable(srun.resolved_path, "srun executable"),
      args: ["--mpi=list"], maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    if (result.exitCode !== 0 || result.stdoutTruncated || result.stderrTruncated) {
      failed(result, "Unable to discover a complete Slurm MPI plugin list.");
    }
    const modes = parseMpiModes(`${result.stdout}\n${result.stderr}`);
    if (!modes.length) failed(result, "Unrecognized or empty srun MPI plugin list.");
    const warnings = ["MPI library/image ABI compatibility and compute-node availability are not verified."];
    const config = await this.executor.run({
      executable: "scontrol", args: ["show", "config"], maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
    });
    let defaultMode: string | null = null;
    const match = /^\s*MpiDefault\s*=\s*([A-Za-z0-9_]{1,64}|\(null\))\s*$/m.exec(config.stdout);
    if (config.exitCode === 0 && !config.stdoutTruncated && !config.stderrTruncated && match) {
      defaultMode = match[1] === "(null)" ? null : match[1]!;
    } else {
      warnings.push("Slurm MpiDefault is unavailable; the default MPI mode is unknown.");
    }
    return {
      scope: "login_node", srun, modes,
      policy_compatible_modes: modes.filter((mode) => supportedMpiMode.test(mode)),
      configured_default_mode: defaultMode, warnings,
    };
  }

  private async isManagedVirtualenv(candidate: string, linkTarget: string): Promise<boolean> {
    const target = posix.resolve(posix.dirname(candidate), linkTarget);
    const storage = posix.dirname(target);
    // Only the sibling layout published by `venv create` may be dereferenced.
    // Resolve it before probing markers so redirected storage directories cannot escape the root.
    if (!safeInventoryPath.test(target) || posix.basename(target) !== "env" ||
        !/^\.slurm-agent-runtime-[A-Za-z0-9_-]+$/.test(posix.basename(storage)) ||
        posix.dirname(storage) !== posix.dirname(candidate)) return false;
    const resolved = await this.executor.run({
      executable: "realpath", args: ["-e", "--", candidate], maxOutputBytes: 4096,
    });
    if (resolved.exitCode !== 0 || resolved.stdoutTruncated || resolved.stderrTruncated ||
        resolved.stdout.trim() !== target) return false;
    const checked = await this.executor.run({
      executable: "find",
      args: ["-P", target, "-maxdepth", "0", "-type", "d",
        "-exec", "test", "-f", "{}/pyvenv.cfg", ";",
        "-exec", "test", "-f", "{}/bin/python", ";",
        "-exec", "test", "-x", "{}/bin/python", ";", "-print0"],
      maxOutputBytes: 4096,
    });
    return checked.exitCode === 0 && !checked.stdoutTruncated && !checked.stderrTruncated &&
      checked.stdout === `${target}\0`;
  }

  private async inventory(kind: "images" | "virtualenvs"): Promise<Record<string, unknown>> {
    const roots = this.searchRoots[kind] ?? [];
    const warnings: string[] = [];
    const searchedRoots = new Set<string>();
    const entries = new Map<string, ImageDiscovery | VirtualenvDiscovery>();
    let skippedUnsafe = false;
    let skippedManaged = false;
    let complete = true;
    let rowCount = 0;
    if (!roots.length) {
      warnings.push(`No ${kind} discovery search roots are configured.`);
      complete = false;
    }
    for (const root of roots) {
      trustedExecutable(root, "Discovery search root");
      const resolved = await this.executor.run({ executable: "realpath", args: ["-e", "--", root] });
      const path = resolved.stdout.trim();
      if (resolved.exitCode !== 0 || !path || resolved.stdoutTruncated || resolved.stderrTruncated) {
        warnings.push(`Search root ${root} is unavailable.`);
        complete = false;
        continue;
      }
      trustedExecutable(path, "Discovery search root");
      if (posix.normalize(path) === "/") {
        throw new AgentError("DISCOVERY_FAILED", "Discovery cannot search the filesystem root.", ExitCode.General);
      }
      if (searchedRoots.has(path)) continue;
      const directory = await this.executor.run({ executable: "test", args: ["-d", path] });
      if (directory.exitCode !== 0) {
        warnings.push(`Search root ${root} is not an accessible directory.`);
        complete = false;
        continue;
      }
      searchedRoots.add(path);
      const predicates = kind === "images"
        ? ["-type", "f", "(", "-iname", "*.sif", "-o", "-iname", "*.simg", "-o", "-iname", "*.img", ")",
          "-readable", "-printf", "%p\\0%s\\0"]
        : ["(", "-type", "l", "(", "-lname", `*/${managedRuntimePrefix}*/env`,
          "-o", "-lname", `${managedRuntimePrefix}*/env`, ")", "-printf", "%p\\0%l\\0", ")", "-o",
          "(", "-type", "d", "(", "-exec", "test", "-f", "{}/pyvenv.cfg", ";",
          "-o", "-exec", "test", "-d", "{}/conda-meta", ";", ")",
          "-exec", "test", "-f", "{}/bin/python", ";", "-exec", "test", "-x", "{}/bin/python", ";",
          "-printf", "%p\\0\\0", "-prune", ")"];
      const result = await this.executor.run({
        executable: "find", args: ["-P", path, "-maxdepth", String(MAX_SEARCH_DEPTH),
          "-name", `${managedRuntimePrefix}*`, "-prune", "-o", "(", ...predicates, ")"],
        maxOutputBytes: MAX_DISCOVERY_OUTPUT_BYTES,
      });
      if (result.stdoutTruncated || result.stderrTruncated) {
        failed(result, "Runtime inventory exceeded the safe output limit; configure narrower search roots.");
      }
      if (result.exitCode !== 0) {
        warnings.push(`Search under ${root} was incomplete; some directories may be inaccessible.`);
        complete = false;
      }
      const fields = result.stdout.split("\0");
      if (fields.pop() !== "" || fields.length % 2 !== 0) {
        failed(result, "Unexpected runtime inventory output.");
      }
      for (let index = 0; index < fields.length; index += 2) {
        rowCount += 1;
        if (rowCount > MAX_INVENTORY_ENTRIES) {
          failed(result, "Runtime inventory exceeded 1000 candidates; configure narrower search roots.");
        }
        const candidate = fields[index]!;
        if (!safeInventoryPath.test(candidate) || posix.normalize(candidate) !== candidate ||
            (candidate !== path && !candidate.startsWith(`${path}/`))) {
          skippedUnsafe = true;
          complete = false;
          continue;
        }
        // An explicitly configured alias root is canonicalized before scanning. Keep its public path.
        const displayPath = kind === "virtualenvs" && candidate === path && isInternalRuntimePath(candidate)
          ? posix.normalize(root) : candidate;
        if (isInternalRuntimePath(displayPath)) continue;
        if (kind === "virtualenvs" && fields[index + 1] &&
            !await this.isManagedVirtualenv(candidate, fields[index + 1]!)) {
          skippedManaged = true;
          complete = false;
          continue;
        }
        const entry = kind === "images"
          ? { path: candidate, size_bytes: parseNonNegativeInteger(fields[index + 1]!, "image size") }
          : { path: displayPath, python_path: `${displayPath}/bin/python` };
        entries.set(displayPath, entry);
      }
    }
    if (skippedUnsafe) warnings.push("Candidates with paths unsupported by policy or outside the search root were omitted.");
    if (skippedManaged) warnings.push("Managed virtualenv links with unavailable, redirected or invalid targets were omitted.");
    warnings.push(kind === "images"
      ? "Images are filename candidates only; image format, contents, compatibility and compute-node visibility are not verified."
      : "Environments are identified by pyvenv.cfg or conda-meta and an executable bin/python; Python is not executed and compute-node visibility is not verified.");
    return {
      scope: "login_node", search_roots: roots, searched_roots: [...searchedRoots],
      max_depth: MAX_SEARCH_DEPTH, complete,
      [kind]: [...entries.values()].sort((a, b) => a.path.localeCompare(b.path)), warnings,
    };
  }

  async images(): Promise<Record<string, unknown>> {
    return this.inventory("images");
  }

  async virtualenvs(): Promise<Record<string, unknown>> {
    return this.inventory("virtualenvs");
  }
}
