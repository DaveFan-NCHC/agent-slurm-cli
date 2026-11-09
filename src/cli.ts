#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AuditLogger } from "./audit/logger.js";
import { runArtifact } from "./commands/artifact.js";
import { runArtifacts, runArtifactsDownload } from "./commands/artifacts.js";
import { runCancel } from "./commands/cancel.js";
import { runClusterInfo } from "./commands/cluster-info.js";
import { runDiagnose } from "./commands/diagnose.js";
import { runDiscover } from "./commands/discover.js";
import { runPrepareRuntime } from "./commands/runtime.js";
import { RuntimeClient } from "./runtime/client.js";
import { runFairshare } from "./commands/fairshare.js";
import { runHistory } from "./commands/history.js";
import { runHold } from "./commands/hold.js";
import { runList } from "./commands/list.js";
import { runLogs } from "./commands/logs.js";
import { runModules } from "./commands/modules.js";
import { runNodes } from "./commands/nodes.js";
import { runPolicy } from "./commands/policy.js";
import { runRelease } from "./commands/release.js";
import { runRequeue } from "./commands/requeue.js";
import { runSignal } from "./commands/signal.js";
import { runStatus } from "./commands/status.js";
import { runSubmit } from "./commands/submit.js";
import { runUsage } from "./commands/usage.js";
import { runUpdate } from "./commands/update.js";
import { runWait } from "./commands/wait.js";
import { loadConfig } from "./config/loader.js";
import { DiscoveryClient } from "./discovery/client.js";
import { discoveryTargets, type DiscoveryTarget } from "./discovery/types.js";
import { AgentError, errorCategoryForExitCode, ExitCode, invalid } from "./errors/errors.js";
import { loadPolicy } from "./policy/loader.js";
import { prepareInputBundle } from "./policy/input.js";
import { prepareLocalScript } from "./policy/script.js";
import {
  parsePositiveInteger, validateArrayView, validateHistorySort, validateHistoryWindow, validateJobId,
  validateJobSort, validateJobStates, validateNodeFeature, validateNodeState, validateQueryAccount,
  validateQueryName, validateQueryPartition, validateSignal, validateSubmit, validateUpdate,
  type SubmitOptions, type UpdateOptions,
} from "./policy/validator.js";
import { SlurmClient } from "./slurm/client.js";
import { PreferredRemoteExecutor } from "./session/client.js";
import { answerSession, closeSession, inspectSession, openSession } from "./session/manager.js";
import { runSessionWorker } from "./session/worker.js";
import type { RemoteExecutor } from "./transport/types.js";

const VERSION = "0.12.1";
const HELP = `slurm-agent ${VERSION}

Usage:
  slurm-agent session open|status|close
  slurm-agent session answer CHALLENGE_ID --response TEXT [--response TEXT ...]
  slurm-agent submit [options] SCRIPT [SCRIPT_ARGS...]
  slurm-agent policy
  slurm-agent cluster-info
  slurm-agent discover ${discoveryTargets.join("|")}
  slurm-agent image pull ALIAS
  slurm-agent venv create ALIAS
  slurm-agent modules
  slurm-agent nodes [--partition NAME] [--state STATE] [--feature ALIAS]
  slurm-agent list [--state STATES] [--partition NAME] [--name NAME] [--account ALIAS]
                   [--limit N] [--sort SORT] [--array-view expanded|summary]
  slurm-agent history [--days N | --since TIME --until TIME] [--state STATES]
                      [--partition NAME] [--name NAME] [--account ALIAS]
                      [--limit N] [--sort SORT] [--array-view expanded|summary]
  slurm-agent fairshare
  slurm-agent status JOB_ID
  slurm-agent diagnose JOB_ID
  slurm-agent usage JOB_ID
  slurm-agent cancel JOB_ID
  slurm-agent hold JOB_ID
  slurm-agent release JOB_ID
  slurm-agent requeue JOB_ID
  slurm-agent update JOB_ID [--time TIME] [--dependency SPEC] [--array-concurrency N]
  slurm-agent signal JOB_ID --signal NAME [--scope steps|batch|full]
  slurm-agent logs JOB_ID [--stream stdout|stderr] [--tail LINES]
  slurm-agent artifact JOB_ID --path RELATIVE_PATH [--force]
  slurm-agent artifacts JOB_ID [--download [--prefix RELATIVE_DIRECTORY] [--force]]
  slurm-agent wait JOB_ID [--timeout SECONDS] [--poll-interval SECONDS]

Submit options:
  -p, --partition NAME  required; policy allowlist
  -N, --nodes N         default: 1
  -n, --ntasks N        default: 1
  --ntasks-per-node N   policy-bounded MPI ranks per node
  -c, --cpus-per-task N default: 1
  --mem SIZE            default: 1G
  --mem-per-cpu SIZE    mutually exclusive with --mem
  --gpus N              policy-bounded total GPU count
  --gpus-per-node N     policy-bounded GPU count per node
  --gpus-per-task N     policy-bounded GPU count per task
  --gres ALIAS          policy-defined GRES request
  -A, --account ALIAS   policy-defined Slurm account
  -q, --qos ALIAS       policy-defined quality of service
  -C, --constraint ALIAS policy-defined node constraint
  -w, --nodelist ALIAS  policy-defined node list
  -x, --exclude ALIAS   policy-defined excluded node list
  --reservation ALIAS   policy-defined reservation
  --exclusive           request policy-approved exclusive nodes
  --array SPEC          array indexes/ranges with optional % concurrency
  --dependency SPEC     policy-approved Slurm job dependencies
  -t, --time HH:MM:SS   default: 01:00:00
  -J, --job-name NAME
  --apptainer-image ALIAS
  --venv ALIAS
  --module ALIAS         repeatable policy-defined environment module
  --input PATH          repeatable workspace-relative staged input
  --input-dir PATH      repeatable workspace-relative input directory
  --artifact-input REF  repeatable JOB_ID:SOURCE_PATH[:DESTINATION_PATH]
  --launcher single|srun
  --mpi MODE            policy-approved srun MPI mode
  --distribution block|cyclic

Output is JSON by default. Configuration is read from SLURM_* environment variables.
Generic SSH or remote command execution is intentionally unavailable.`;

type Writer = Pick<NodeJS.WritableStream, "write">;
type ExecutorFactory = (config: ReturnType<typeof loadConfig>["ssh"]) => RemoteExecutor;

interface Parsed {
  command: string;
  positionals: string[];
  options: Map<string, string>;
  repeatedOptions: Map<string, string[]>;
}

function parseArgs(argv: string[]): Parsed {
  if (argv.length === 0) throw invalid("A command is required. Use --help for usage.");
  const command = argv[0]!;
  const positionals: string[] = [];
  const options = new Map<string, string>();
  const repeatedOptions = new Map<string, string[]>();
  let positionalMode = false;
  const shortOptions: Record<string, string> = {
    "-p": "partition", "-N": "nodes", "-n": "ntasks", "-c": "cpus-per-task", "-t": "time", "-J": "job-name",
    "-A": "account", "-q": "qos", "-C": "constraint", "-w": "nodelist", "-x": "exclude",
  };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (positionalMode) { positionals.push(token); continue; }
    if (token === "--") { positionalMode = true; continue; }
    if (token === "--exclusive" || token === "--download" || token === "--force") {
      const key = token.slice(2);
      if (options.has(key)) throw invalid(`Option --${key} may only be specified once.`);
      options.set(key, "true");
      continue;
    }
    if (shortOptions[token]) {
      const value = argv[++index];
      if (value === undefined || value.startsWith("-")) throw invalid(`Option ${token} requires a value.`);
      const key = shortOptions[token]!;
      if (options.has(key)) throw invalid(`Option --${key} may only be specified once.`);
      options.set(key, value);
      continue;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      if (command === "submit") positionalMode = true;
      continue;
    }
    const equals = token.indexOf("=");
    const rawKey = equals >= 0 ? token.slice(2, equals) : token.slice(2);
    const key = rawKey === "memory" ? "mem" : rawKey;
    const value = equals >= 0 ? token.slice(equals + 1) : argv[++index];
    if (!key || value === undefined || (equals < 0 && value.startsWith("--"))) throw invalid(`Option --${key} requires a value.`);
    if (key === "input" || key === "input-dir" || key === "artifact-input" || key === "module" || key === "response") {
      repeatedOptions.set(key, [...(repeatedOptions.get(key) ?? []), value]);
      continue;
    }
    if (options.has(key)) throw invalid(`Option --${key} may only be specified once.`);
    options.set(key, value);
  }
  return { command, positionals, options, repeatedOptions };
}

const submitOptions = [
  "partition", "nodes", "ntasks", "ntasks-per-node", "cpus-per-task", "mem", "mem-per-cpu",
  "gpus", "gpus-per-node", "gpus-per-task", "gres", "exclusive", "array", "dependency",
  "account", "qos", "constraint", "nodelist", "exclude", "reservation", "time", "job-name", "apptainer-image", "venv",
  "module", "artifact-input", "launcher", "mpi", "distribution",
];

function enforceSubmitShape(parsed: Parsed): void {
  const unknown = [...parsed.options.keys()].filter((key) => !submitOptions.includes(key));
  const unknownRepeated = [...parsed.repeatedOptions.keys()]
    .filter((key) => key !== "input" && key !== "input-dir" && key !== "artifact-input" && key !== "module");
  if (unknown.length || unknownRepeated.length) {
    throw invalid(`Unknown option(s): ${[...unknown, ...unknownRepeated].map((key) => `--${key}`).join(", ")}.`);
  }
  if (parsed.positionals.length < 1) throw invalid("Command submit requires a local SCRIPT path.");
  if (parsed.options.has("exclusive") && parsed.options.get("exclusive") !== "true") {
    throw invalid("--exclusive does not take a value.");
  }
}

function enforceShape(parsed: Parsed, allowedOptions: string[], positionalCount: number): void {
  const unknown = [...parsed.options.keys()].filter((key) => !allowedOptions.includes(key));
  const unknownRepeated = [...parsed.repeatedOptions.keys()].filter((key) => !allowedOptions.includes(key));
  if (unknown.length || unknownRepeated.length) {
    throw invalid(`Unknown option(s): ${[...unknown, ...unknownRepeated].map((key) => `--${key}`).join(", ")}.`);
  }
  if (parsed.positionals.length !== positionalCount) throw invalid(`Command ${parsed.command} expects ${positionalCount} positional argument(s).`);
}

function prevalidateShape(parsed: Parsed): void {
  switch (parsed.command) {
    case "image":
    case "venv":
      enforceShape(parsed, [], 2);
      if (parsed.positionals[0] !== (parsed.command === "image" ? "pull" : "create") ||
          !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(parsed.positionals[1]!)) {
        throw invalid("Use image pull ALIAS or venv create ALIAS with a safe policy alias.");
      }
      break;
    case "submit":
      enforceSubmitShape(parsed);
      break;
    case "policy":
    case "cluster-info":
    case "modules":
    case "fairshare":
      enforceShape(parsed, [], 0);
      break;
    case "session":
      if (parsed.positionals[0] === "answer") {
        enforceShape(parsed, ["response"], 2);
        if (!parsed.repeatedOptions.has("response")) throw invalid("session answer requires --response.");
      } else {
        enforceShape(parsed, [], 1);
      }
      if (!["open", "status", "close", "answer"].includes(parsed.positionals[0]!)) {
        throw invalid("session action must be open, status, close, or answer.");
      }
      break;
    case "discover":
      enforceShape(parsed, [], 1);
      if (!discoveryTargets.some((target) => target === parsed.positionals[0])) {
        throw invalid(`discover target must be one of: ${discoveryTargets.join(", ")}.`);
      }
      break;
    case "list":
      enforceShape(parsed, ["state", "partition", "name", "account", "limit", "sort", "array-view"], 0);
      if (parsed.options.has("state")) validateJobStates(parsed.options.get("state")!);
      if (parsed.options.has("limit")) parsePositiveInteger(parsed.options.get("limit")!, "--limit");
      if (parsed.options.has("sort")) validateJobSort(parsed.options.get("sort")!);
      if (parsed.options.has("array-view")) validateArrayView(parsed.options.get("array-view")!);
      break;
    case "nodes":
      enforceShape(parsed, ["partition", "state", "feature"], 0);
      if (parsed.options.has("state")) validateNodeState(parsed.options.get("state")!);
      break;
    case "history":
      enforceShape(parsed, [
        "days", "since", "until", "state", "partition", "name", "account", "limit", "sort", "array-view",
      ], 0);
      if (parsed.options.has("days")) parsePositiveInteger(parsed.options.get("days")!, "--days");
      if (parsed.options.has("limit")) parsePositiveInteger(parsed.options.get("limit")!, "--limit");
      if (parsed.options.has("state")) validateJobStates(parsed.options.get("state")!);
      if (parsed.options.has("sort")) validateHistorySort(parsed.options.get("sort")!);
      if (parsed.options.has("array-view")) validateArrayView(parsed.options.get("array-view")!);
      break;
    case "status":
    case "diagnose":
    case "cancel":
    case "hold":
    case "release":
    case "requeue":
    case "usage":
      enforceShape(parsed, [], 1);
      validateJobId(parsed.positionals[0]!);
      break;
    case "artifacts":
      enforceShape(parsed, ["download", "prefix", "force"], 1);
      validateJobId(parsed.positionals[0]!);
      if (parsed.options.has("download") && parsed.options.get("download") !== "true") {
        throw invalid("--download does not take a value.");
      }
      if (parsed.options.has("force") && parsed.options.get("force") !== "true") {
        throw invalid("--force does not take a value.");
      }
      if (parsed.options.has("prefix")) requiredOption(parsed.options, "prefix");
      if ((parsed.options.has("prefix") || parsed.options.has("force")) && !parsed.options.has("download")) {
        throw invalid("--prefix and --force require --download with artifacts.");
      }
      break;
    case "update":
      enforceShape(parsed, ["time", "dependency", "array-concurrency"], 1);
      validateJobId(parsed.positionals[0]!);
      if (!["time", "dependency", "array-concurrency"].some((option) => parsed.options.has(option))) {
        throw invalid("update requires at least one of --time, --dependency, or --array-concurrency.");
      }
      if (parsed.options.has("array-concurrency")) {
        parsePositiveInteger(parsed.options.get("array-concurrency")!, "--array-concurrency");
      }
      break;
    case "signal":
      enforceShape(parsed, ["signal", "scope"], 1);
      validateJobId(parsed.positionals[0]!);
      requiredOption(parsed.options, "signal");
      if (parsed.options.has("scope") && !["steps", "batch", "full"].includes(parsed.options.get("scope")!)) {
        throw invalid("--scope must be steps, batch, or full.");
      }
      break;
    case "logs": {
      enforceShape(parsed, ["stream", "tail"], 1);
      validateJobId(parsed.positionals[0]!);
      const stream = parsed.options.get("stream");
      if (stream !== undefined && stream !== "stdout" && stream !== "stderr") throw invalid("--stream must be stdout or stderr.");
      if (parsed.options.has("tail")) parsePositiveInteger(parsed.options.get("tail")!, "--tail");
      break;
    }
    case "artifact":
      enforceShape(parsed, ["path", "force"], 1);
      validateJobId(parsed.positionals[0]!);
      requiredOption(parsed.options, "path");
      if (parsed.options.has("force") && parsed.options.get("force") !== "true") {
        throw invalid("--force does not take a value.");
      }
      break;
    case "wait":
      enforceShape(parsed, ["timeout", "poll-interval"], 1);
      validateJobId(parsed.positionals[0]!);
      if (parsed.options.has("timeout")) parsePositiveInteger(parsed.options.get("timeout")!, "--timeout");
      if (parsed.options.has("poll-interval")) parsePositiveInteger(parsed.options.get("poll-interval")!, "--poll-interval");
      break;
  }
}

function requiredOption(options: Map<string, string>, name: string): string {
  const value = options.get(name);
  if (!value) throw invalid(`--${name} is required.`);
  return value;
}

function parseSubmit(parsed: Parsed, policy: ReturnType<typeof loadPolicy>): ReturnType<typeof validateSubmit> {
  enforceSubmitShape(parsed);
  const options: SubmitOptions = {
    script: parsed.positionals[0]!,
    partition: requiredOption(parsed.options, "partition"),
    nodes: parsePositiveInteger(parsed.options.get("nodes") ?? "1", "--nodes"),
    ntasks: parsePositiveInteger(parsed.options.get("ntasks") ?? "1", "--ntasks"),
    ntasksPerNode: parsed.options.has("ntasks-per-node")
      ? parsePositiveInteger(parsed.options.get("ntasks-per-node")!, "--ntasks-per-node") : undefined,
    cpusPerTask: parsePositiveInteger(parsed.options.get("cpus-per-task") ?? "1", "--cpus-per-task"),
    memory: parsed.options.has("mem") || !parsed.options.has("mem-per-cpu") ? parsed.options.get("mem") ?? "1G" : undefined,
    memoryPerCpu: parsed.options.get("mem-per-cpu"),
    gpus: parsed.options.has("gpus") ? parsePositiveInteger(parsed.options.get("gpus")!, "--gpus") : undefined,
    gpusPerNode: parsed.options.has("gpus-per-node")
      ? parsePositiveInteger(parsed.options.get("gpus-per-node")!, "--gpus-per-node") : undefined,
    gpusPerTask: parsed.options.has("gpus-per-task")
      ? parsePositiveInteger(parsed.options.get("gpus-per-task")!, "--gpus-per-task") : undefined,
    gres: parsed.options.get("gres"),
    exclusive: parsed.options.get("exclusive") === "true" || undefined,
    account: parsed.options.get("account"),
    qos: parsed.options.get("qos"),
    constraint: parsed.options.get("constraint"),
    nodelist: parsed.options.get("nodelist"),
    exclude: parsed.options.get("exclude"),
    reservation: parsed.options.get("reservation"),
    array: parsed.options.get("array"),
    dependency: parsed.options.get("dependency"),
    time: parsed.options.get("time") ?? "01:00:00",
    jobName: parsed.options.get("job-name"),
    apptainerImage: parsed.options.get("apptainer-image"),
    venv: parsed.options.get("venv"),
    modules: parsed.repeatedOptions.get("module"),
    artifactInputs: parsed.repeatedOptions.get("artifact-input"),
    launcher: parsed.options.get("launcher"),
    mpi: parsed.options.get("mpi"),
    distribution: parsed.options.get("distribution"),
    scriptArgs: parsed.positionals.slice(1),
  };
  return validateSubmit(options, policy);
}

function parseUpdate(parsed: Parsed, policy: ReturnType<typeof loadPolicy>): ReturnType<typeof validateUpdate> {
  const options: UpdateOptions = {
    time: parsed.options.get("time"),
    dependency: parsed.options.get("dependency"),
    arrayConcurrency: parsed.options.has("array-concurrency")
      ? parsePositiveInteger(parsed.options.get("array-concurrency")!, "--array-concurrency") : undefined,
  };
  return validateUpdate(options, policy);
}

function parseListQuery(parsed: Parsed, policy: ReturnType<typeof loadPolicy>) {
  const limit = parsePositiveInteger(
    parsed.options.get("limit") ?? String(Math.min(50, policy.maxListJobs)), "--limit",
  );
  if (limit > policy.maxListJobs) {
    throw new AgentError(
      "RESOURCE_LIMIT_EXCEEDED", `--limit exceeds policy maximum ${policy.maxListJobs}.`, ExitCode.PolicyDenied,
    );
  }
  return {
    states: parsed.options.has("state") ? validateJobStates(parsed.options.get("state")!) : undefined,
    partition: validateQueryPartition(parsed.options.get("partition"), policy),
    name: validateQueryName(parsed.options.get("name")),
    account: validateQueryAccount(parsed.options.get("account"), policy),
    limit,
    sort: validateJobSort(parsed.options.get("sort") ?? "submit_time_desc"),
    array_view: validateArrayView(parsed.options.get("array-view") ?? "expanded"),
  };
}

function parseHistoryQuery(parsed: Parsed, policy: ReturnType<typeof loadPolicy>) {
  if (parsed.options.has("days") && (parsed.options.has("since") || parsed.options.has("until"))) {
    throw invalid("--days cannot be combined with --since or --until.");
  }
  const window = validateHistoryWindow(parsed.options.get("since"), parsed.options.get("until"), policy);
  const days = window.since === undefined
    ? parsePositiveInteger(parsed.options.get("days") ?? String(Math.min(7, policy.maxHistoryDays)), "--days")
    : undefined;
  if (days !== undefined && days > policy.maxHistoryDays) {
    throw new AgentError(
      "RESOURCE_LIMIT_EXCEEDED", `--days exceeds policy maximum ${policy.maxHistoryDays}.`, ExitCode.PolicyDenied,
    );
  }
  const limit = parsePositiveInteger(
    parsed.options.get("limit") ?? String(Math.min(50, policy.maxHistoryJobs)), "--limit",
  );
  if (limit > policy.maxHistoryJobs) {
    throw new AgentError(
      "RESOURCE_LIMIT_EXCEEDED", `--limit exceeds policy maximum ${policy.maxHistoryJobs}.`, ExitCode.PolicyDenied,
    );
  }
  return {
    ...(days === undefined ? {} : { days }),
    ...window,
    states: parsed.options.has("state") ? validateJobStates(parsed.options.get("state")!) : undefined,
    partition: validateQueryPartition(parsed.options.get("partition"), policy),
    name: validateQueryName(parsed.options.get("name")),
    account: validateQueryAccount(parsed.options.get("account"), policy),
    limit,
    sort: validateHistorySort(parsed.options.get("sort") ?? "start_time_desc"),
    array_view: validateArrayView(parsed.options.get("array-view") ?? "summary"),
  };
}

function writeJson(output: Writer, value: unknown): void { output.write(`${JSON.stringify(value)}\n`); }

export async function main(
  argv = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
  stdout: Writer = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
  executorFactory?: ExecutorFactory,
): Promise<number> {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) { stdout.write(`${HELP}\n`); return 0; }
  if (argv.length === 1 && (argv[0] === "--version" || argv[0] === "-V")) { stdout.write(`${VERSION}\n`); return 0; }

  let executor: RemoteExecutor | undefined;
  let audit: AuditLogger | undefined;
  let action = argv[0] ?? "unknown";
  let sshUser: string | undefined;
  let jobId: string | undefined;
  let auditResources: Record<string, unknown> | undefined;
  try {
    const parsed = parseArgs(argv);
    action = ["discover", "session", "image", "venv"].includes(parsed.command) && parsed.positionals[0]
      ? `${parsed.command}.${parsed.positionals[0]}`
      : parsed.command;
    if (!["session", "submit", "policy", "discover", "image", "venv", "cluster-info", "modules", "nodes", "list", "history", "fairshare", "status", "diagnose", "usage", "cancel", "hold", "release", "requeue", "update", "signal", "logs", "artifact", "artifacts", "wait"].includes(parsed.command)) {
      throw invalid(`Unknown command: ${parsed.command}.`);
    }
    prevalidateShape(parsed);
    const config = loadConfig(env);
    sshUser = config.ssh.user;
    audit = new AuditLogger(config.auditLogPath, stderr);
    if (parsed.command === "session") {
      const operation = parsed.positionals[0]!;
      const session = operation === "open"
        ? await openSession(config.ssh, fileURLToPath(import.meta.url), env)
        : operation === "status"
          ? await inspectSession(config.ssh)
          : operation === "answer"
            ? await answerSession(config.ssh, parsed.positionals[1]!, parsed.repeatedOptions.get("response")!)
            : await closeSession(config.ssh);
      audit.write({
        action: `session.${operation}`,
        ssh_user: config.ssh.user,
        policy_decision: "allowed",
        result: "success",
      });
      writeJson(stdout, { ok: true, session });
      return ExitCode.Success;
    }
    executor = executorFactory
      ? executorFactory(config.ssh)
      : new PreferredRemoteExecutor(config.ssh);
    if (parsed.command === "discover") {
      const discoveryClient = new DiscoveryClient(
        executor, config.ssh.user,
        config.remoteApptainerPath, config.remoteSrunPath, config.remoteModulecmdPath,
        { images: config.discoveryImageRoots, virtualenvs: config.discoveryVirtualenvRoots },
      );
      const response = await runDiscover(
        discoveryClient, audit, config.ssh.user, parsed.positionals[0] as DiscoveryTarget,
      );
      writeJson(stdout, response);
      return ExitCode.Success;
    }
    const policy = loadPolicy(config.policyPath);
    if (parsed.command === "image" || parsed.command === "venv") {
      const alias = parsed.positionals[1]!;
      auditResources = { alias };
      const response = await runPrepareRuntime(
        new RuntimeClient(executor, policy, config), audit, config.ssh.user,
        parsed.command === "image" ? "image" : "virtualenv", alias,
      );
      writeJson(stdout, response);
      return ExitCode.Success;
    }
    const client = new SlurmClient(
      executor, config.ssh.user, config.ssh.workspace, policy,
      config.localArtifactsPath, config.remoteApptainerPath, config.remoteSrunPath, config.remoteModulecmdPath,
    );
    const context = { client, audit, sshUser: config.ssh.user };
    let response: Record<string, unknown>;
    switch (parsed.command) {
      case "policy":
        response = runPolicy(context, policy);
        break;
      case "modules":
        response = runModules(context, policy);
        break;
      case "list": {
        const query = parseListQuery(parsed, policy);
        auditResources = query;
        response = await runList(context, query);
        break;
      }
      case "cluster-info":
        enforceShape(parsed, [], 0);
        response = await runClusterInfo(context);
        break;
      case "nodes": {
        const query = {
          partition: validateQueryPartition(parsed.options.get("partition"), policy),
          state: validateNodeState(parsed.options.get("state")),
          feature: validateNodeFeature(parsed.options.get("feature"), policy),
        };
        auditResources = query;
        response = await runNodes(context, query);
        break;
      }
      case "fairshare":
        enforceShape(parsed, [], 0);
        response = await runFairshare(context);
        break;
      case "history": {
        const query = parseHistoryQuery(parsed, policy);
        auditResources = query;
        response = await runHistory(context, query);
        break;
      }
      case "status":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runStatus(context, jobId);
        break;
      case "diagnose":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runDiagnose(context, jobId);
        break;
      case "usage":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runUsage(context, jobId);
        break;
      case "cancel":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runCancel(context, jobId);
        break;
      case "hold":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runHold(context, jobId);
        break;
      case "release":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runRelease(context, jobId);
        break;
      case "requeue":
        enforceShape(parsed, [], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        response = await runRequeue(context, jobId);
        break;
      case "update": {
        jobId = validateJobId(parsed.positionals[0]!);
        const update = parseUpdate(parsed, policy);
        auditResources = {
          time: update.time, dependency: update.dependency, array_concurrency: update.arrayConcurrency,
        };
        response = await runUpdate(context, jobId, update);
        break;
      }
      case "signal": {
        jobId = validateJobId(parsed.positionals[0]!);
        const selected = validateSignal(
          requiredOption(parsed.options, "signal"), parsed.options.get("scope") ?? "steps", policy,
        );
        auditResources = selected;
        response = await runSignal(context, jobId, selected.signal, selected.scope);
        break;
      }
      case "logs": { 
        enforceShape(parsed, ["stream", "tail"], 1);
        jobId = validateJobId(parsed.positionals[0]!);
        const stream = parsed.options.get("stream") ?? "stdout";
        if (stream !== "stdout" && stream !== "stderr") throw invalid("--stream must be stdout or stderr.");
        const lines = parsePositiveInteger(parsed.options.get("tail") ?? "200", "--tail");
        auditResources = { stream, lines };
        if (lines > policy.maxLogLines) throw new AgentError("RESOURCE_LIMIT_EXCEEDED", `--tail exceeds policy maximum ${policy.maxLogLines}.`, ExitCode.PolicyDenied);
        response = await runLogs(context, jobId, stream, lines);
        break;
      }
      case "submit": {
        auditResources = {
          partition: parsed.options.get("partition"), nodes: parsed.options.get("nodes") ?? "1",
          ntasks: parsed.options.get("ntasks") ?? "1", cpus_per_task: parsed.options.get("cpus-per-task") ?? "1",
          ntasks_per_node: parsed.options.get("ntasks-per-node"),
          memory: parsed.options.get("mem") ?? (parsed.options.has("mem-per-cpu") ? undefined : "1G"),
          memory_per_cpu: parsed.options.get("mem-per-cpu"), time: parsed.options.get("time") ?? "01:00:00",
          gpus: parsed.options.get("gpus"), gpus_per_node: parsed.options.get("gpus-per-node"),
          gpus_per_task: parsed.options.get("gpus-per-task"), gres: parsed.options.get("gres"),
          exclusive: parsed.options.has("exclusive") || undefined,
          account: parsed.options.get("account"), qos: parsed.options.get("qos"),
          constraint: parsed.options.get("constraint"), nodelist: parsed.options.get("nodelist"),
          exclude: parsed.options.get("exclude"),
          reservation: parsed.options.get("reservation"),
          array: parsed.options.get("array"), dependency: parsed.options.get("dependency"),
          apptainer_image: parsed.options.get("apptainer-image"), venv: parsed.options.get("venv"),
          modules: parsed.repeatedOptions.get("module"),
          artifact_inputs: parsed.repeatedOptions.get("artifact-input")?.length,
          launcher: parsed.options.get("launcher") ?? "single",
          mpi: parsed.options.get("mpi"), distribution: parsed.options.get("distribution"),
        };
        const submitOptions = parseSubmit(parsed, policy);
        const preparedScript = prepareLocalScript(config.localJobWorkspace, submitOptions.script, policy);
        const preparedInputs = prepareInputBundle(
          config.localJobWorkspace, parsed.repeatedOptions.get("input") ?? [], policy,
          parsed.repeatedOptions.get("input-dir") ?? [],
        );
        if (preparedInputs.files.length > 0) {
          auditResources.inputs = {
            files: preparedInputs.files.length,
            bytes: preparedInputs.totalBytes,
            manifest_sha256: preparedInputs.manifestSha256,
          };
        }
        response = await runSubmit(context, submitOptions, preparedScript, preparedInputs);
        break;
      }
      case "artifact": {
        jobId = validateJobId(parsed.positionals[0]!);
        const path = requiredOption(parsed.options, "path");
        const force = parsed.options.has("force");
        auditResources = { path, force };
        response = await runArtifact(context, jobId, path, force);
        break;
      }
      case "artifacts": {
        jobId = validateJobId(parsed.positionals[0]!);
        const download = parsed.options.has("download");
        const prefix = parsed.options.get("prefix");
        const force = parsed.options.has("force");
        auditResources = download ? { mode: "download", prefix, force } : undefined;
        response = download
          ? await runArtifactsDownload(context, jobId, { prefix, force })
          : await runArtifacts(context, jobId);
        break;
      }
      case "wait": {
        jobId = validateJobId(parsed.positionals[0]!);
        const timeoutSeconds = parsePositiveInteger(
          parsed.options.get("timeout") ?? String(Math.min(3600, policy.maxWaitSeconds)),
          "--timeout",
        );
        const pollIntervalSeconds = parsePositiveInteger(parsed.options.get("poll-interval") ?? "10", "--poll-interval");
        if (timeoutSeconds > policy.maxWaitSeconds) {
          throw new AgentError("RESOURCE_LIMIT_EXCEEDED", `--timeout exceeds policy maximum ${policy.maxWaitSeconds}.`, ExitCode.PolicyDenied);
        }
        if (pollIntervalSeconds > 300) {
          throw invalid("--poll-interval may not exceed 300 seconds.");
        }
        auditResources = { timeout_seconds: timeoutSeconds, poll_interval_seconds: pollIntervalSeconds };
        response = await runWait(context, jobId, timeoutSeconds, pollIntervalSeconds);
        break;
      }
      default:
        throw invalid("Unsupported command.");
    }
    writeJson(stdout, response);
    return ExitCode.Success;
  } catch (cause) {
    const error = cause instanceof AgentError
      ? cause
      : new AgentError("SLURM_QUERY_FAILED", "Unexpected internal failure.", ExitCode.General);
    try {
      audit?.write({
        action, ssh_user: sshUser, job_id: jobId, resources: auditResources,
        policy_decision: error.exitCode === ExitCode.PolicyDenied || error.exitCode === ExitCode.PermissionDenied ? "denied" : "allowed",
        result: "failure", error_code: error.code,
        remote_exit_code: typeof error.details?.remote_exit_code === "number" ? error.details.remote_exit_code : undefined,
      });
    } catch {
      // Preserve the original error and stdout contract if audit storage is unavailable.
    }
    const responseError: Record<string, unknown> = {
      category: errorCategoryForExitCode(error.exitCode),
      code: error.code,
      message: error.message,
    };
    if (typeof error.details?.slurm_message === "string") {
      responseError.slurm_message = error.details.slurm_message;
      if (error.details.slurm_message_truncated === true) responseError.slurm_message_truncated = true;
    }
    writeJson(stdout, { ok: false, error: responseError });
    return error.exitCode;
  } finally {
    await executor?.close().catch(() => undefined);
  }
}

const invokedPath = process.argv[1];
if (invokedPath && realpathSync(invokedPath) === realpathSync(fileURLToPath(import.meta.url))) {
  if (process.argv[2] === "__session-worker" && process.env.SLURM_AGENT_INTERNAL_SESSION_WORKER === "1") {
    try {
      await runSessionWorker();
    } catch {
      process.exitCode = ExitCode.SshFailure;
    }
  } else {
    process.exitCode = await main();
  }
}
