import { discoveryTargets } from "./discovery/types.js";
import { invalid } from "./errors/errors.js";

const SUBMIT_OPTIONS = `  -p, --partition NAME  required; policy allowlist
  -N, --nodes N         default: 1
  -n, --ntasks N        default: 1
  --ntasks-per-node N   policy-bounded MPI ranks per node
  -c, --cpus-per-task N default: 1
  --mem, --memory SIZE  per-node memory; default: 1G; integer K/M/G/T/P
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
  -t, --time TIME       HH:MM:SS or DD-HH:MM:SS; default: 01:00:00
  -J, --job-name NAME   1-128 safe characters
  --apptainer-image ALIAS approved Apptainer image
  --venv ALIAS           approved Python environment
  --module ALIAS         repeatable policy-defined environment module
  --input PATH          repeatable workspace-relative staged input
  --input-dir PATH      repeatable workspace-relative input directory
  --artifact-input REF  repeatable JOB_ID:SOURCE_PATH[:DESTINATION_PATH]
  --launcher single|srun default: single
  --mpi MODE            approved MPI mode; requires --launcher srun
  --distribution block|cyclic requires --launcher srun`;

export const VERSION = "0.12.1";
export const HELP = `slurm-agent ${VERSION}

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

Help options:
  -h, --help           show help for the selected command or subcommand
  -V, --version        show version (top level only)

Use slurm-agent COMMAND --help or slurm-agent COMMAND SUBCOMMAND --help for details.

Submit options:
${SUBMIT_OPTIONS}

Output is JSON by default. Configuration is read from SLURM_* environment variables.
Generic SSH or remote command execution is intentionally unavailable.`;

interface CommandHelp {
  description: string;
  usage: string;
  arguments?: string;
  options?: string;
  notes?: string;
  subcommands?: Record<string, CommandHelp>;
}

const JOB_ARGUMENT = "  JOB_ID  owned decimal job ID or array task ID, e.g. 12345 or 12345_7";
const ARRAY_SCOPE = "An array parent ID affects the whole array; select a task ID for one task.";
const QUERY_OPTIONS = `  --state STATES        one to eight comma-separated job states (case-insensitive)
  --partition NAME      policy-allowed partition
  --name NAME           exact job name
  --account ALIAS       policy-defined Slurm account`;
const RUNTIME_ARGUMENT = "  ALIAS  approved policy alias; 1-64 letters, digits, underscores, dots or hyphens; starts with a letter or digit";
const RUNTIME_NOTES = "Uses an approved policy recipe. Existing destinations are never overwritten.\nSuccess confirms login-node preparation; compute-node readiness remains unverified.";

function jobHelp(command: string, description: string, options?: string, notes?: string): CommandHelp {
  return {
    description,
    usage: `${command} JOB_ID${options ? " [options]" : ""}`,
    arguments: JOB_ARGUMENT,
    ...(options === undefined ? {} : { options }),
    ...(notes === undefined ? {} : { notes }),
  };
}

const discoveryDescriptions: Record<typeof discoveryTargets[number], string> = {
  cluster: "Inspect partition time limits and grouped node resource profiles.",
  modules: "Inventory available environment modules for policy planning.",
  associations: "Inspect account, partition, QOS and reservation choices.",
  runtimes: "Check configured Apptainer, srun and modulecmd executables.",
  images: "Find candidate Apptainer image paths in configured search roots.",
  mpi: "Inspect srun MPI modes and policy-compatible candidates.",
  virtualenvs: "Find candidate Python and Conda environments in configured search roots.",
};

const commandHelp: Record<string, CommandHelp> = {
  session: {
    description: "Manage a persistent SSH connection and authentication challenges.",
    usage: "session open|status|close\n  slurm-agent session answer CHALLENGE_ID --response TEXT [--response TEXT ...]",
    subcommands: {
      open: {
        description: "Open a persistent connection or reuse an existing session.",
        usage: "session open",
        notes: "Inspect session.state; complete challenges if auth_required and continue only after ready.",
      },
      status: {
        description: "Inspect connection state, expiration and pending authentication challenges.",
        usage: "session status",
      },
      close: {
        description: "Close the persistent connection.",
        usage: "session close",
      },
      answer: {
        description: "Answer the current authentication challenge using user-supplied responses.",
        usage: "session answer CHALLENGE_ID --response TEXT [--response TEXT ...]",
        arguments: "  CHALLENGE_ID  current challenge ID returned by session open or status",
        options: "  --response TEXT  required; repeat once per prompt, in prompt order",
        notes: "Use --response=VALUE for text beginning with --, or --response= for an empty answer.\nDo not automatically retry when the answer's outcome is uncertain.",
      },
    },
  },
  discover: {
    description: "Inventory login-node resources for setup and policy planning.",
    usage: `discover ${discoveryTargets.join("|")}`,
    notes: "No operational policy is required. Visible resources are not automatically approved.\nDiscovery does not verify compute-node visibility or runtime compatibility.",
    subcommands: Object.fromEntries(discoveryTargets.map((target) => [target, {
      description: discoveryDescriptions[target],
      usage: `discover ${target}`,
      notes: target === "cluster"
        ? "Returns partitions with time_limit and resource_profiles grouped by CPU, memory, GRES and features.\nProfiles describe configured capacity, not current availability. No operational policy is required.\nAfter choosing a partition and configuring policy, use nodes --partition NAME for node details.\nEach remote query is capped at 1 MiB; truncated inventory fails rather than returning a partial summary."
        : target === "images" || target === "virtualenvs"
        ? `Search roots: SLURM_DISCOVERY_${target === "images" ? "IMAGE" : "VIRTUALENV"}_ROOTS; default: SLURM_REMOTE_WORKSPACE.
Searches cover four levels and up to 1000 candidates; inspect complete and warnings.
Results describe the login node; no operational policy is required.`
        : "No operational policy is required. Results describe the login node; inspect any warnings.",
    }])),
  },
  image: {
    description: "Prepare an approved Apptainer image.",
    usage: "image pull ALIAS",
    subcommands: {
      pull: {
        description: "Pull an image from its approved policy source to its approved destination.",
        usage: "image pull ALIAS",
        arguments: RUNTIME_ARGUMENT,
        notes: RUNTIME_NOTES,
      },
    },
  },
  venv: {
    description: "Prepare an approved Python environment.",
    usage: "venv create ALIAS",
    subcommands: {
      create: {
        description: "Create a virtualenv from approved package pins at its approved destination.",
        usage: "venv create ALIAS",
        arguments: RUNTIME_ARGUMENT,
        notes: RUNTIME_NOTES,
      },
    },
  },
  submit: {
    description: "Submit a workspace-relative script with policy-bounded resources.",
    usage: "submit [options] SCRIPT [SCRIPT_ARGS...]",
    arguments: `  SCRIPT          local script relative to SLURM_LOCAL_JOB_WORKSPACE
  SCRIPT_ARGS...  arguments passed unchanged to the script, subject to policy limits`,
    options: SUBMIT_OPTIONS,
    notes: `Put CLI options before SCRIPT; everything after SCRIPT is a script argument.
Use submit --help to read this help. submit SCRIPT --help submits a job with --help as a script argument.
-- marks the end of CLI options.
--gpus, --gpus-per-node, --gpus-per-task and --gres are mutually exclusive.
--apptainer-image cannot be combined with --venv or --module.
--exclusive cannot be combined with --mem-per-cpu.
Resource requests, aliases, dependencies and staged inputs must satisfy policy.`,
  },
  policy: {
    description: "Inspect effective policy limits, allowlists and aliases.",
    usage: "policy",
  },
  "cluster-info": {
    description: "Inspect availability and resource summaries for policy-allowed partitions.",
    usage: "cluster-info",
  },
  modules: {
    description: "List approved environment module aliases.",
    usage: "modules",
  },
  nodes: {
    description: "Inspect node resources and availability within policy-allowed partitions.",
    usage: "nodes [--partition NAME] [--state STATE] [--feature ALIAS]",
    options: `  --partition NAME  policy-allowed partition
  --state STATE     one supported Slurm node state (case-insensitive)
  --feature ALIAS   approved constraint alias resolving to one concrete node feature`,
  },
  list: {
    description: "List active jobs for the configured user.",
    usage: "list [options]",
    options: `${QUERY_OPTIONS}
  --limit N             positive result limit; default: min(50, max_list_jobs)
  --sort SORT           submit_time_desc (default), start_time_desc, priority_desc, job_id_asc
  --array-view VIEW     expanded (default) or summary`,
  },
  history: {
    description: "Query retained job accounting records for the configured user.",
    usage: "history [--days N | --since TIME --until TIME] [options]",
    options: `  --days N              positive lookback days; default: min(7, max_history_days)
  --since TIME          window start in cluster-local YYYY-MM-DDTHH:MM:SS
  --until TIME          window end in cluster-local YYYY-MM-DDTHH:MM:SS
${QUERY_OPTIONS}
  --limit N             positive result limit; default: min(50, max_history_jobs)
  --sort SORT           start_time_desc (default), end_time_desc, job_id_asc
  --array-view VIEW     expanded or summary (default)`,
    notes: "--since and --until must be supplied together, without timezone suffixes.\n--days cannot be combined with --since or --until. The window must fit max_history_days.",
  },
  fairshare: {
    description: "Inspect account and fair-share entries for the configured user.",
    usage: "fairshare",
    notes: "Availability depends on the cluster's accounting configuration.",
  },
  status: jobHelp("status", "Get an owned job's state, elapsed time and available exit information."),
  diagnose: jobHelp("diagnose", "Inspect an owned job's scheduling reasons, requested resources and priority findings."),
  usage: jobHelp("usage", "Inspect an owned job's accounting, efficiency and available live measurements."),
  cancel: jobHelp("cancel", "Request cancellation of an owned job or array scope.", undefined, ARRAY_SCOPE),
  hold: jobHelp("hold", "Apply a user hold to prevent an owned job from starting.", undefined, ARRAY_SCOPE),
  release: jobHelp("release", "Release a user hold on an owned job; administrator holds cannot be removed.", undefined, ARRAY_SCOPE),
  requeue: jobHelp("requeue", "Restart an owned batch job from the beginning with the same job ID.", undefined, ARRAY_SCOPE),
  update: jobHelp("update", "Change an owned job's time limit, dependencies or array concurrency.",
    `  --time TIME            HH:MM:SS or DD-HH:MM:SS; bounded by policy
  --dependency SPEC      policy-approved dependency expression; aftercorr is unavailable
  --array-concurrency N  positive concurrency limit; bounded by max_array_concurrency`,
    `At least one option is required. Dependency jobs must be owned.
--array-concurrency requires an array parent ID. ${ARRAY_SCOPE}`),
  signal: {
    ...jobHelp("signal", "Send a policy-approved signal to an owned job or array scope."),
    usage: "signal JOB_ID --signal NAME [--scope steps|batch|full]",
    options: `  --signal NAME  required; policy-approved signal name; optional SIG prefix
  --scope SCOPE  steps (default): job steps, excluding the batch shell
                 batch: batch shell only
                 full: batch shell and its children, plus job steps`,
    notes: ARRAY_SCOPE,
  },
  logs: jobHelp("logs", "Read bounded stdout or stderr from an owned job.",
    `  --stream STREAM  stdout (default) or stderr
  --tail LINES     positive line count; default: 200; bounded by max_log_lines`,
    "Use an explicit task ID for one array task. Output is also bounded by max_log_bytes; inspect truncated."),
  artifact: {
    ...jobHelp("artifact", "Download one regular file from an owned job's artifact directory."),
    usage: "artifact JOB_ID --path RELATIVE_PATH [--force]",
    options: `  --path RELATIVE_PATH  required; contained path relative to the job's artifact directory
  --force               replace an existing regular destination file`,
    notes: "Absolute paths, traversal and linked paths are unavailable. Use a task ID for one array task.\nSaved under SLURM_LOCAL_ARTIFACTS/<job-id>/<relative-path>; existing files are preserved by default.",
  },
  artifacts: jobHelp("artifacts", "List an owned job's artifacts or download a tar.gz bundle.",
    `  --download                  download a bundle instead of listing
  --prefix RELATIVE_DIRECTORY  bundle one contained directory; requires --download
  --force                     replace an existing regular destination file; requires --download`,
    "Use a task ID for one array task. Existing files are preserved by default.\nDownloads are bounded by max_artifact_bytes; read bundle.local_path for the saved destination."),
  wait: jobHelp("wait", "Wait for an owned job to reach a terminal state within a timeout.",
    `  --timeout SECONDS        positive timeout; default: min(3600, max_wait_seconds)
  --poll-interval SECONDS  1-300; default: 10`,
    "A timeout returns ok: true and timed_out: true without cancelling the job.\nCommand success does not establish job success; inspect job.state and job.exit_code."),
};

export function getCommandHelp(command: string, positionals: string[]): string {
  if (!Object.hasOwn(commandHelp, command)) throw invalid(`Unknown command: ${command}.`);
  let help = commandHelp[command]!;
  const subcommand = positionals[0];
  if (help.subcommands && subcommand !== undefined) {
    if (!Object.hasOwn(help.subcommands, subcommand)) {
      throw invalid(`Unknown ${command} subcommand: ${subcommand}.`);
    }
    help = help.subcommands[subcommand]!;
  }
  const sections = [help.description, `Usage:\n  slurm-agent ${help.usage}`];
  if (help.arguments) sections.push(`Arguments:\n${help.arguments}`);
  if (help.subcommands) {
    sections.push(`Subcommands:\n${Object.entries(help.subcommands)
      .map(([name, child]) => `  ${name.padEnd(14)}${child.description}`).join("\n")}`);
  }
  sections.push(`Options:\n${help.options ? `${help.options}\n` : ""}  -h, --help  show this help without loading configuration or connecting`);
  if (help.notes) sections.push(help.notes);
  sections.push("Operational commands return JSON. Help returns plain text.");
  return sections.join("\n\n");
}

