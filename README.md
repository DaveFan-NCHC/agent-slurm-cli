# Slurm Agent CLI

`slurm-agent` lets agents operate remote Slurm jobs over verified SSH with operator-defined policy limits and structured JSON results.

- Discover cluster resources and inspect approved policy, modules and runtimes.
- Submit scripts and inputs with CPU/GPU resources, arrays, dependencies and single or MPI task launchers.
- Monitor and control jobs, inspect logs and usage, and download artifacts.
- Prepare approved Apptainer images and Python environments.

## Install

Requires Node.js 20 or newer.

```bash
npm install -g @ckghost-8569/slurm-agent@0.12.1
slurm-agent --version
slurm-agent --help
```

To install from this checkout:

```bash
npm ci
npm run build
npm install -g .
```

For agent integration, install the [agent-slurm-cli skill](skills/agent-slurm-cli/SKILL.md) from `skills/agent-slurm-cli`, including its `references/` and `agents/` directories, into your agent's skill directory.

Configure the environment and an operator-approved policy using the [initial setup guide](skills/agent-slurm-cli/references/initial-setup.md) and [example policy](examples/slurm-agent-policy.example.yaml). The trusted launcher must load environment variables; the CLI does not load `.env` files. Production agents should use the pinned, installed executable.

## Environment variables

Set these in the trusted CLI environment. Authentication choices and setup steps are in [initial setup](skills/agent-slurm-cli/references/initial-setup.md).

### Connection and authentication

| Variable | Required / default | Purpose |
|---|---|---|
| `SLURM_SSH_HOST` | Required | Login hostname |
| `SLURM_SSH_PORT` | `22` | Login port |
| `SLURM_SSH_USER` | Required | Cluster account |
| `SLURM_SSH_KEY_PATH` | Key authentication | Local private-key path |
| `SLURM_SSH_PASSWORD` | Password authentication | Password supplied by trusted secret management |
| `SLURM_SSH_PASSWORD_AUTH_METHOD` | `password` | `password` or `keyboard-interactive` |
| `SLURM_SSH_AUTH_MODE` | Unset | Set `keyboard-interactive-manual` for interactive challenges |
| `SLURM_SSH_PUSH_AUTH` | `false` | Enable automatic push approval |
| `SLURM_SSH_KNOWN_HOSTS` | This or fingerprint required | Local known-hosts file |
| `SLURM_SSH_HOST_FINGERPRINT` | This or known-hosts required | Verified `SHA256:...` host fingerprint |
| `SLURM_SSH_AUTH_TIMEOUT_MS` | Command timeout; push: `120000`; manual: `600000` | Authentication timeout, `1000–600000` ms |
| `SLURM_COMMAND_TIMEOUT_MS` | `30000` | Remote operation timeout, `1000–600000` ms |
| `SLURM_SSH_SESSION_IDLE_TIMEOUT_MS` | `1800000` | Persistent session idle timeout |
| `SLURM_SSH_SESSION_MAX_LIFETIME_MS` | `28800000` | Persistent session maximum lifetime |
| `SLURM_SSH_SESSION_DIR` | OS temporary directory + `slurm-agent-<uid>` | Absolute, owner-only local session directory |

Choose one authentication method: key, password, or manual mode. See [connection and discovery](skills/agent-slurm-cli/references/connection-and-discovery.md) for session usage.

### Optional transfer endpoint

By default, transfers use the login endpoint. Set these only when a separate SFTP connection is needed.

| Variable | Default | Purpose |
|---|---|---|
| `SLURM_SFTP_HOST` | `SLURM_SSH_HOST` | Transfer hostname |
| `SLURM_SFTP_PORT` | `SLURM_SSH_PORT` | Transfer port |
| `SLURM_SFTP_USER` | `SLURM_SSH_USER` | Transfer account; authentication method is inherited |
| `SLURM_SFTP_KNOWN_HOSTS` | `SLURM_SSH_KNOWN_HOSTS` | Transfer host verification file |
| `SLURM_SFTP_HOST_FINGERPRINT` | SSH fingerprint only for the same host and port | Verified transfer host fingerprint |

### Workspaces, policy and runtimes

| Variable | Required / default | Purpose |
|---|---|---|
| `SLURM_REMOTE_WORKSPACE` | Required | Shared absolute workspace on login, transfer and compute nodes |
| `SLURM_LOCAL_JOB_WORKSPACE` | Required for submission | Local scripts and input files |
| `SLURM_LOCAL_ARTIFACTS` | Required for downloads | Local artifact destination directory |
| `SLURM_POLICY_PATH` | `./slurm-agent-policy.yaml` | Operator-controlled policy file |
| `SLURM_AUDIT_LOG` | stderr | Local audit JSONL destination |
| `SLURM_REMOTE_APPTAINER_PATH` | `/usr/bin/apptainer` | Remote Apptainer executable |
| `SLURM_REMOTE_SRUN_PATH` | `/usr/bin/srun` | Remote task launcher |
| `SLURM_REMOTE_MODULECMD_PATH` | `/usr/bin/modulecmd` | Remote Environment Modules/Lmod executable |
| `SLURM_REMOTE_PYTHON_PATH` | `/usr/bin/python3` | Python 3.8+ for runtime preparation |
| `SLURM_DISCOVERY_IMAGE_ROOTS` | Remote workspace | Colon-separated absolute image search directories |
| `SLURM_DISCOVERY_VIRTUALENV_ROOTS` | Remote workspace | Colon-separated absolute Python environment search directories |

Job scripts receive `SLURM_AGENT_INPUT_DIR` and `SLURM_AGENT_ARTIFACT_DIR` for inputs and outputs. Their usage is covered in [submission](skills/agent-slurm-cli/references/submission.md) and [artifacts](skills/agent-slurm-cli/references/artifacts.md).

## Commands

Run `slurm-agent --help` for an overview, `slurm-agent COMMAND --help` for command details, or `slurm-agent COMMAND SUBCOMMAND --help` for a nested command (for example, `session answer --help`). Every command supports `-h` as well. Help needs no configuration or connection. For submission help, put the flag before the script: `slurm-agent submit --help`. Operational commands return one JSON object on stdout; audit output is separate. See [responses and errors](skills/agent-slurm-cli/references/responses-and-errors.md) for result and exit-code handling.

| Command | Purpose |
|---|---|
| `--help` / `-h`, `COMMAND [SUBCOMMAND] --help` | Show an overview or help for a selected command |
| `--version` / `-V` | Show installed version |
| `session open` / `status` / `close` / `answer` | Manage a persistent connection and authentication challenges |
| `discover cluster` | Summarize partition resource profiles for policy planning |
| `discover modules` / `associations` / `runtimes` / `images` / `mpi` / `virtualenvs` | Inventory resources for initial setup and policy planning |
| `policy` | Inspect effective policy |
| `image pull ALIAS` | Prepare an approved Apptainer image |
| `venv create ALIAS` | Create an approved Python environment |
| `submit [OPTIONS] SCRIPT [ARGS...]` | Submit a workspace-relative script |
| `cluster-info` | Inspect allowed partitions |
| `modules` | List approved module aliases |
| `nodes` | Inspect node resources and availability |
| `list` | List active jobs |
| `history` | Query job history |
| `fairshare` | Inspect the configured user's fair-share data |
| `status JOB_ID` | Get job state |
| `diagnose JOB_ID` | Inspect scheduling reasons |
| `usage JOB_ID` | Get resource usage and efficiency |
| `wait JOB_ID` | Wait for a terminal state within a timeout |
| `cancel JOB_ID` | Cancel a job |
| `hold JOB_ID` / `release JOB_ID` | Apply or release a user hold |
| `requeue JOB_ID` | Restart a job through requeue |
| `update JOB_ID` | Change time, dependency or array concurrency |
| `signal JOB_ID --signal NAME` | Send an approved signal |
| `logs JOB_ID` | Read bounded stdout or stderr |
| `artifacts JOB_ID` | List artifacts or download a bundle |
| `artifact JOB_ID --path PATH` | Download one artifact |

## Documentation

- [Skill and operation guides](skills/agent-slurm-cli/SKILL.md): setup, command inputs, steps, outputs and error handling.
- [Nano4 setup example](examples/nano4/nano4-setup.md) and [environment template](examples/nano4/nano4.env.example).
- [Implementation and development](docs/README.md): architecture, internal workflows, tests and roadmap.
