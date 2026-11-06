import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { parse } from "yaml";
import { AgentError, ExitCode } from "../errors/errors.js";
import { supportedMpiMode, type Policy } from "./types.js";
import { imageSources, virtualenvPackages } from "./runtime.js";

const keys = [
  "allowed_partitions", "max_nodes", "max_ntasks", "max_ntasks_per_node", "max_cpus_per_task",
  "max_memory_gb", "max_gpus", "max_gpus_per_node", "max_gpus_per_task", "allow_exclusive",
  "max_time_minutes", "max_wait_seconds", "max_log_lines", "max_log_bytes",
  "max_history_days", "max_history_jobs", "max_list_jobs",
  "max_input_files", "max_input_file_bytes", "max_input_total_bytes",
  "max_array_tasks", "max_array_concurrency", "max_dependency_jobs", "allowed_dependency_types",
  "allowed_launchers", "allowed_mpi_modes", "allowed_distributions",
  "max_artifact_bytes", "max_artifact_files", "allowed_signals",
  "allowed_apptainer_images", "allowed_virtualenvs", "allowed_modules", "allowed_gres",
  "allowed_accounts", "allowed_qos", "allowed_constraints", "allowed_nodelists",
  "allowed_exclude_nodelists", "allowed_reservations",
  "max_script_bytes", "max_script_args", "max_script_arg_length",
  "require_apptainer_for_generated_scripts",
  "allowed_image_sources", "allowed_virtualenv_packages", "max_runtime_bytes", "max_runtime_files",
] as const;

const aliasPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const fixedPathPattern = /^\/[A-Za-z0-9_./+-]+$/;
const supportedDependencyTypes = new Set([
  "after", "afterany", "aftercorr", "afternotok", "afterok", "singleton",
]);
const supportedSignals = new Set(["HUP", "INT", "QUIT", "TERM", "USR1", "USR2", "CONT"]);
const supportedLaunchers = new Set(["single", "srun"]);
const supportedDistributions = new Set(["block", "cyclic"]);

function positive(value: unknown, key: string, defaultValue?: number): number {
  const resolved = value ?? defaultValue;
  if (!Number.isSafeInteger(resolved) || (resolved as number) <= 0) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a positive integer.`, ExitCode.General);
  }
  return resolved as number;
}

function nonNegative(value: unknown, key: string, defaultValue: number): number {
  const resolved = value ?? defaultValue;
  if (!Number.isSafeInteger(resolved) || (resolved as number) < 0) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a non-negative integer.`, ExitCode.General);
  }
  return resolved as number;
}

function fixedPathMap(value: unknown, key: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a mapping of aliases to absolute paths.`, ExitCode.General);
  }
  const result: Record<string, string> = {};
  for (const [alias, path] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} contains an invalid alias.`, ExitCode.General);
    }
    if (typeof path !== "string" || !posix.isAbsolute(path) || !fixedPathPattern.test(path) || path.split("/").includes("..")) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} must be a safe absolute POSIX path.`, ExitCode.General);
    }
    result[alias] = path;
  }
  return result;
}

function gresMap(value: unknown, key: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a mapping of aliases to GRES requests.`, ExitCode.General);
  }
  const result: Record<string, string> = {};
  for (const [alias, request] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} contains an invalid alias.`, ExitCode.General);
    }
    const entries = typeof request === "string" ? request.split(",") : [];
    if (entries.length === 0 || entries.some((entry) => !/^[A-Za-z0-9_.-]+:(?:[A-Za-z0-9_.-]+:)?[1-9]\d*$/.test(entry))) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} must be a safe GRES request.`, ExitCode.General);
    }
    result[alias] = request as string;
  }
  return result;
}

function identifierMap(value: unknown, key: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a mapping of aliases to Slurm names.`, ExitCode.General);
  }
  const result: Record<string, string> = {};
  for (const [alias, name] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} contains an invalid alias.`, ExitCode.General);
    }
    if (typeof name !== "string" || !aliasPattern.test(name)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} must be a safe Slurm name.`, ExitCode.General);
    }
    result[alias] = name;
  }
  return result;
}

function moduleMap(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError(
      "CONFIGURATION_ERROR", "allowed_modules must be a mapping of aliases to module names.", ExitCode.General,
    );
  }
  const result: Record<string, string> = {};
  const modulePattern = /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,127}(?:\/[A-Za-z0-9][A-Za-z0-9_.+-]{0,127})*$/;
  for (const [alias, name] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", "allowed_modules contains an invalid alias.", ExitCode.General);
    }
    if (typeof name !== "string" || name.length > 256 || !modulePattern.test(name)) {
      throw new AgentError(
        "CONFIGURATION_ERROR", `allowed_modules.${alias} must be a safe module name.`, ExitCode.General,
      );
    }
    result[alias] = name;
  }
  return result;
}

function constraintMap(value: unknown, key: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a mapping of aliases to Slurm constraints.`, ExitCode.General);
  }
  const result: Record<string, string> = {};
  for (const [alias, constraint] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} contains an invalid alias.`, ExitCode.General);
    }
    if (typeof constraint !== "string" || constraint.length > 256 || !/^[A-Za-z0-9_.&|*()[\]-]+$/.test(constraint)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} must be a safe Slurm constraint expression.`, ExitCode.General);
    }
    result[alias] = constraint;
  }
  return result;
}

function nodelistMap(value: unknown, key: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be a mapping of aliases to Slurm node lists.`, ExitCode.General);
  }
  const result: Record<string, string> = {};
  for (const [alias, nodelist] of Object.entries(value as Record<string, unknown>)) {
    if (!aliasPattern.test(alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} contains an invalid alias.`, ExitCode.General);
    }
    if (typeof nodelist !== "string" || nodelist.length > 256 ||
        !/^[A-Za-z0-9][A-Za-z0-9_.[\],-]*$/.test(nodelist)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} must be a safe Slurm node list.`, ExitCode.General);
    }
    result[alias] = nodelist;
  }
  return result;
}

function booleanValue(value: unknown, key: string, defaultValue: boolean): boolean {
  const resolved = value ?? defaultValue;
  if (typeof resolved !== "boolean") {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be true or false.`, ExitCode.General);
  }
  return resolved;
}

function dependencyTypes(value: unknown): string[] {
  const resolved = value ?? [];
  if (!Array.isArray(resolved) ||
      resolved.some((entry) => typeof entry !== "string" || !supportedDependencyTypes.has(entry)) ||
      new Set(resolved).size !== resolved.length) {
    throw new AgentError(
      "CONFIGURATION_ERROR",
      "allowed_dependency_types must contain unique supported dependency types.",
      ExitCode.General,
    );
  }
  return resolved as string[];
}

function signalNames(value: unknown): string[] {
  const resolved = value ?? [];
  if (!Array.isArray(resolved)) {
    throw new AgentError("CONFIGURATION_ERROR", "allowed_signals must be a list of signal names.", ExitCode.General);
  }
  const normalized = resolved.map((entry) => typeof entry === "string" ? entry.toUpperCase() : entry);
  if (normalized.some((entry) => typeof entry !== "string" || !supportedSignals.has(entry)) ||
      new Set(normalized).size !== normalized.length) {
    throw new AgentError(
      "CONFIGURATION_ERROR",
      "allowed_signals must contain unique supported signal names.",
      ExitCode.General,
    );
  }
  return normalized as string[];
}

function supportedNames(
  value: unknown,
  key: string,
  supported: ReadonlySet<string>,
  defaultValue: string[] = [],
): string[] {
  const resolved = value ?? defaultValue;
  if (!Array.isArray(resolved) ||
      resolved.some((entry) => typeof entry !== "string" || !supported.has(entry)) ||
      new Set(resolved).size !== resolved.length) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must contain unique supported values.`, ExitCode.General);
  }
  return resolved as string[];
}

function mpiModes(value: unknown): string[] {
  const resolved = value ?? [];
  if (!Array.isArray(resolved) ||
      resolved.some((entry) => typeof entry !== "string" || !supportedMpiMode.test(entry)) ||
      new Set(resolved).size !== resolved.length) {
    throw new AgentError(
      "CONFIGURATION_ERROR",
      "allowed_mpi_modes must contain unique supported values: none, pmi2, pmix, or pmix_vN.",
      ExitCode.General,
    );
  }
  return resolved as string[];
}

export function loadPolicy(path: string): Policy {
  let raw: unknown;
  try {
    raw = parse(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new AgentError("CONFIGURATION_ERROR", `Unable to load policy: ${(cause as Error).message}`, ExitCode.General);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AgentError("CONFIGURATION_ERROR", "Policy must be a YAML mapping.", ExitCode.General);
  }
  const data = raw as Record<string, unknown>;
  const unknown = Object.keys(data).filter((key) => !keys.includes(key as (typeof keys)[number]));
  if (unknown.length) {
    throw new AgentError("CONFIGURATION_ERROR", `Unknown policy key(s): ${unknown.join(", ")}.`, ExitCode.General);
  }
  if (!Array.isArray(data.allowed_partitions) || data.allowed_partitions.length === 0 ||
      data.allowed_partitions.some((v) => typeof v !== "string" || !/^[A-Za-z0-9_.-]+$/.test(v))) {
    throw new AgentError("CONFIGURATION_ERROR", "allowed_partitions must contain safe partition names.", ExitCode.General);
  }
  const allowedApptainerImages = fixedPathMap(data.allowed_apptainer_images, "allowed_apptainer_images");
  const allowedVirtualenvs = fixedPathMap(data.allowed_virtualenvs, "allowed_virtualenvs");
  return {
    allowedPartitions: data.allowed_partitions as string[],
    maxNodes: positive(data.max_nodes, "max_nodes"),
    maxNtasks: positive(data.max_ntasks, "max_ntasks"),
    maxNtasksPerNode: nonNegative(data.max_ntasks_per_node, "max_ntasks_per_node", 0),
    maxCpusPerTask: positive(data.max_cpus_per_task, "max_cpus_per_task"),
    maxMemoryGb: positive(data.max_memory_gb, "max_memory_gb"),
    maxGpus: nonNegative(data.max_gpus, "max_gpus", 0),
    maxGpusPerNode: nonNegative(data.max_gpus_per_node, "max_gpus_per_node", 0),
    maxGpusPerTask: nonNegative(data.max_gpus_per_task, "max_gpus_per_task", 0),
    allowExclusive: booleanValue(data.allow_exclusive, "allow_exclusive", false),
    maxTimeMinutes: positive(data.max_time_minutes, "max_time_minutes"),
    maxWaitSeconds: positive(data.max_wait_seconds, "max_wait_seconds", 86400),
    maxHistoryDays: positive(data.max_history_days, "max_history_days", 30),
    maxHistoryJobs: positive(data.max_history_jobs, "max_history_jobs", 200),
    maxListJobs: positive(data.max_list_jobs, "max_list_jobs", 200),
    maxInputFiles: nonNegative(data.max_input_files, "max_input_files", 0),
    maxInputFileBytes: nonNegative(data.max_input_file_bytes, "max_input_file_bytes", 0),
    maxInputTotalBytes: nonNegative(data.max_input_total_bytes, "max_input_total_bytes", 0),
    maxArrayTasks: nonNegative(data.max_array_tasks, "max_array_tasks", 0),
    maxArrayConcurrency: nonNegative(data.max_array_concurrency, "max_array_concurrency", 0),
    maxDependencyJobs: nonNegative(data.max_dependency_jobs, "max_dependency_jobs", 0),
    allowedDependencyTypes: dependencyTypes(data.allowed_dependency_types),
    allowedLaunchers: supportedNames(data.allowed_launchers, "allowed_launchers", supportedLaunchers, ["single"]),
    allowedMpiModes: mpiModes(data.allowed_mpi_modes),
    allowedDistributions: supportedNames(
      data.allowed_distributions, "allowed_distributions", supportedDistributions,
    ),
    maxLogLines: positive(data.max_log_lines, "max_log_lines", 1000),
    maxLogBytes: positive(data.max_log_bytes, "max_log_bytes", 1048576),
    maxArtifactBytes: positive(data.max_artifact_bytes, "max_artifact_bytes", 104857600),
    maxArtifactFiles: positive(data.max_artifact_files, "max_artifact_files", 1000),
    allowedSignals: signalNames(data.allowed_signals),
    allowedApptainerImages,
    allowedVirtualenvs,
    allowedImageSources: imageSources(data.allowed_image_sources, allowedApptainerImages),
    allowedVirtualenvPackages: virtualenvPackages(data.allowed_virtualenv_packages, allowedVirtualenvs),
    maxRuntimeBytes: nonNegative(data.max_runtime_bytes, "max_runtime_bytes", 0),
    maxRuntimeFiles: nonNegative(data.max_runtime_files, "max_runtime_files", 0),
    allowedModules: moduleMap(data.allowed_modules),
    allowedGres: gresMap(data.allowed_gres, "allowed_gres"),
    allowedAccounts: identifierMap(data.allowed_accounts, "allowed_accounts"),
    allowedQos: identifierMap(data.allowed_qos, "allowed_qos"),
    allowedConstraints: constraintMap(data.allowed_constraints, "allowed_constraints"),
    allowedNodelists: nodelistMap(data.allowed_nodelists, "allowed_nodelists"),
    allowedExcludeNodelists: nodelistMap(data.allowed_exclude_nodelists, "allowed_exclude_nodelists"),
    allowedReservations: identifierMap(data.allowed_reservations, "allowed_reservations"),
    maxScriptBytes: positive(data.max_script_bytes, "max_script_bytes", 65536),
    maxScriptArgs: positive(data.max_script_args, "max_script_args", 32),
    maxScriptArgLength: positive(data.max_script_arg_length, "max_script_arg_length", 1024),
    requireApptainerForGeneratedScripts: booleanValue(
      data.require_apptainer_for_generated_scripts,
      "require_apptainer_for_generated_scripts",
      true,
    ),
  };
}
