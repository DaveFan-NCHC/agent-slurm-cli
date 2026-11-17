# Architecture and Security

Slurm Agent CLI is a capability boundary for an agent that can invoke the installed `slurm-agent` executable. It translates validated semantic operations into controlled SSH/SFTP requests.

## Module responsibilities

| Source | Responsibility |
|---|---|
| `src/cli.ts` | Help/version dispatch, argument parsing, command shape checks, dispatch and JSON response |
| `src/help.ts` | Global and per-command help text, nested command selection and formatting |
| `src/config/loader.ts` | Trusted environment configuration and authentication selection |
| `src/policy/` | YAML policy, resource validation, alias resolution, scripts and input paths |
| `src/commands/` | Operation handlers, response objects and audit events |
| `src/discovery/` | Inventory used before operational policy is available |
| `src/slurm/client.ts` | Slurm queries, ownership, submission, controls, logs and artifact paths |
| `src/slurm/parser.ts`, `src/slurm/types.ts` | Structured Slurm parsing and data contracts |
| `src/slurm/runner.ts` | Fixed batch runner for inputs, launchers and runtime execution |
| `src/runtime/` | Policy-defined image and virtualenv preparation |
| `src/session/` | Persistent connection manager, worker and local protocol |
| `src/transport/` | Typed remote requests, SSH authentication and bounded transfer |
| `src/errors/errors.ts`, `src/audit/logger.ts` | Stable errors, exit codes and audit serialization |

## Request flow

```text
Agent → CLI parsing → trusted configuration → policy / input validation
      → command handler → Slurm or runtime client
      → preferred executor → verified SSH/SFTP → login node
                                               → Slurm → compute nodes
```

Help and version return before configuration is loaded. Global help/version are handled directly; command help is selected after parsing and command-name validation, before operational shape checks. `src/help.ts` validates a supplied subcommand and formats its help. The parser recognizes `--help` and `-h` only outside positional mode; `--` and the first `submit` positional argument preserve subsequent tokens as positional arguments. Help creates neither an executor nor an audit logger. Operational arguments are parsed and checked for supported shapes before loading environment configuration. Session and discovery dispatch also occur before policy loading, allowing setup before a policy exists.

Other commands load policy before execution. `policy` and `modules` return local effective configuration without a remote query. Remote commands use the shared executor interface; it selects a persistent connection when ready, or an automatic one-shot connection when permitted. See [SSH and sessions](ssh-and-sessions.md).

Handlers return data rather than writing remote output directly. The CLI emits one JSON object and maps errors to stable categories and exit codes. `finally` closes the selected executor; a session executor's close does not end the worker-owned connection.

## Trust boundary

The deployment operator controls the installed executable, process environment, policy, credential files, host keys, runtime paths and modulefiles. The caller selects supported commands, resource requests, aliases and contained files.

The boundary relies on the deployment restricting alternative execution paths. An agent that can replace policy or run unrestricted SSH has capabilities beyond this CLI. Slurm account/QOS limits, Unix permissions and filesystem isolation remain deployment controls.

`SafeCommand` in `src/transport/types.ts` represents an executable and individual arguments. Internal code selects a fixed Slurm/utility executable or an operator-configured absolute executable path. `renderCommand` quotes each element independently; `shellEscape` rejects NUL, carriage return and newline characters. The public interface accepts no remote command string or arbitrary executable selector.

The submission and artifact helpers contain fixed shell/Python programs. Caller data is supplied through validated arguments or manifests, not inserted as executable code. Environment modules are an explicit trusted exception: the runner evaluates shell initialization produced by the configured modulecmd and approved modulefiles.

## Files, jobs and execution

Scripts and staged local inputs are restricted to the configured local job workspace. Remote submissions, logs and artifacts use CLI-managed paths. Canonicalization, file-type checks and containment checks are implemented in policy, client and transport layers; [submission and runtimes](submission-and-runtimes.md) and [queries and artifacts](queries-and-artifacts.md) describe the operation-specific checks.

Sensitive job reads and mutations verify the configured user's ownership. Dependency and artifact-input references receive ownership checks as well. Array parent operations have whole-array semantics; operations requiring one task's data must not silently select an arbitrary task.

Apptainer execution uses fixed read-only workspace/input mounts and a writable artifact mount. Host and virtualenv execution run as the configured Unix account and do not provide a sandbox. Even Apptainer deployments need operator-reviewed images, mounts and cluster integration.

Login-node path validation cannot prove that compute nodes expose the same paths. Shared workspace/runtime visibility and MPI ABI compatibility require deployment validation.

## Responses, errors and audit

`AgentError` carries a stable code, exit code and optional details. The public contract is documented in [responses and errors](../skills/agent-slurm-cli/references/responses-and-errors.md). Slurm failures may expose sanitized stderr as `slurm_message`, capped at 4096 UTF-8 bytes with a truncation flag. Raw stderr is not copied into audit events.

Handlers log selected fields: timestamp, action, configured SSH user, job ID where relevant, resource summary, policy decision, result and remote exit code. They do not log credential material, input contents or the complete process environment.

`AuditLogger` writes JSONL to stderr by default. With an audit path it appends to that file, using mode `0600` when creating it; file ownership, existing permissions and retention remain operator responsibilities. An append failure emits a minimal `audit_log_failure` record to stderr.

Uploaded job files remain after submission. Storage cleanup and retention require operator policy.

## Remote platform dependencies

The login/compute environment needs Bash and GNU-compatible filesystem utilities used by the fixed helpers: `realpath`, `test`, `mkdir`, `rm`, `cp`, `mv`, `head`, `wc`, `tail`, `find`, `tar` and `sha256sum`. Some runner operations use fixed `/bin/` utility paths.

Slurm commands must be available in the non-interactive login PATH: `sbatch`, `squeue`, `sacct`, `scancel`, `scontrol`, `sinfo`, `sprio`, `sshare` and `sstat`. Discovery also attempts read-only `sacctmgr` queries. Optional accounting, live statistics and priority support may degrade as described in [queries and artifacts](queries-and-artifacts.md).

Enabled srun, Apptainer and modulecmd use their configured executable paths. Runtime preparation additionally needs Python 3.8+ and, for virtualenvs, `venv`/`ensurepip`. Login, transfer and eligible compute nodes must expose the configured shared workspace consistently.
