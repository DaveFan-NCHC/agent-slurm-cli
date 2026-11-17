# Connection and Discovery

For first-time environment and policy configuration, read [initial setup](initial-setup.md). Report missing setting names without reading or printing credential files.

## Open and manage a connection

Automatic authentication works without a persistent session. Open one when the user requests persistence or repeated authentication would interrupt a multi-step workflow. Manual keyboard-interactive authentication requires an open, ready session for remote operations.

```bash
slurm-agent session open
slurm-agent session status
```

Read the `session` object:

| Field | Meaning / next step |
|---|---|
| `state: ready` | Connection is ready for remote operations |
| `state: auth_required` | Relay the challenge and collect user answers |
| `state: connecting` | Authentication is in progress; poll `session status` |
| `state: disconnected` | Connection ended; inspect the reported error |
| `state: not_open` | No session is currently open |
| `reused: true` on open | Existing session was retained |
| `command_connection` | `ready` or `disconnected` |
| `transfer_connection` | `shared`, `ready` or `disconnected` |
| `idle_expires_at`, `max_expires_at` | Session expiration deadlines |

Subsequent commands use a ready session automatically; no session identifier is needed. When a separate SFTP endpoint is configured, both connections must be ready.

### Answer manual challenges

1. Read `session.challenge`, including `id`, `endpoint`, `host`, `banners`, `name`, `instructions` and ordered `prompts` with their `echo` flags.
2. Relay the server-supplied prompts to the user. Ask for one answer per prompt, in order; do not choose an authentication option on the user's behalf.
3. Send exactly those answers with the current challenge ID:

```bash
slurm-agent session answer CHALLENGE_ID --response 'answer from user'
slurm-agent session answer CHALLENGE_ID --response 'first answer' --response 'second answer'
```

4. Repeat for a new `auth_required` challenge. Poll `session status` while `connecting`, and continue remote work only after `ready`.

Use `--response=VALUE` when an answer begins with `--`, and `--response=` for an empty answer. Old challenge IDs and wrong answer counts are rejected. A challenge identifies the `ssh` or `sftp` endpoint. Answers supplied through conversation and CLI arguments can appear in those records. Do not retry an uncertain answer automatically.

### Close or let the session expire

```bash
slurm-agent session close
```

Close when requested; otherwise allow the configured timeout to expire the session. Defaults are 30 idle minutes and 8 hours total. Operators can set `SLURM_SSH_SESSION_IDLE_TIMEOUT_MS` and `SLURM_SSH_SESSION_MAX_LIFETIME_MS` between 1000 and 604800000 ms; maximum lifetime must be at least the idle timeout.

A successful remote operation extends the idle deadline. A disconnect or process restart may end the connection. After `SESSION_LOST`, check the operation's outcome before retrying, especially for submissions and mutations.

## Discover resources for policy planning

Run only the inventories relevant to the user's workload:

| Command | Main response fields and use |
|---|---|
| `discover cluster` | `partitions`: time limits and grouped configured resource profiles for partition selection and policy planning |
| `discover modules` | `modules`: available module names for alias planning |
| `discover associations` | `associations`, `reservations`, `warnings`: account, partition and QOS choices |
| `discover runtimes` | `apptainer`, `srun`, `modulecmd`: configured paths, availability and executable status |
| `discover images` | `images`: candidate paths and `size_bytes` |
| `discover mpi` | `modes`, `policy_compatible_modes`, `configured_default_mode`, `warnings` |
| `discover virtualenvs` | `virtualenvs`: candidate paths and `python_path` |

Prefix each command with `slurm-agent`. Results include `ok: true` and `discovery` naming the inventory.

Discovery works before a policy exists and is not restricted by operational allowlists. Use its results and the user's workload requirements to propose [policy](policy-configuration.md); visible resources are not automatically authorized.

For MPI policy candidates, use `policy_compatible_modes`. `configured_default_mode` may be `null`. Preserve accounting, reservation and MPI warnings.

Image and virtualenv inventories search `SLURM_REMOTE_WORKSPACE` by default. Operators can set `SLURM_DISCOVERY_IMAGE_ROOTS` and `SLURM_DISCOVERY_VIRTUALENV_ROOTS` to colon-separated absolute directories, up to 16 each. Searches cover four levels below these directories and up to 1000 candidates.

Image candidates use `.sif`, `.simg` or `.img`. Virtualenv results include Python/Conda environments. Report the search scope, `complete` and `warnings`. An empty result means no candidates in that scope; `complete: true` applies only to the bounded search. Request more specific roots for deeper or partial inventories.

## Path visibility and limitations

Discovery describes the login node. It does not establish compute-node access, image contents, installed packages or MPI/application compatibility.

`SLURM_REMOTE_WORKSPACE` must be shared at the same absolute path across login, transfer and eligible compute nodes. Runtime aliases must provide the same image or Python environment at the same absolute path on login and compute nodes. Enabled Apptainer, srun and modulecmd executables must be usable at their configured paths on those nodes; approved modulefiles must also be available.

If submission succeeds but the job cannot find scripts, inputs or runtimes, ask the operator to check compute-node mounts and paths. Local CLI workspaces, artifact destinations, credentials, host-verification files, policy and audit log do not need to be shared with Slurm nodes.
