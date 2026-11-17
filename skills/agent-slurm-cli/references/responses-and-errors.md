# Responses and Errors

Operational commands write one JSON object to stdout. Parse it separately from audit records on stderr. `--help` and `--version` return plain text.

## Command help

Use `slurm-agent --help` for the overview, `slurm-agent COMMAND --help` for a command, or `slurm-agent COMMAND SUBCOMMAND --help` for a nested command. All commands and subcommands also accept `-h`. Successful help requests exit with code 0 and require no credentials, policy or remote connection. Unknown commands or subcommands still return an invalid-argument JSON error with exit code 2.

For `submit`, place the help flag before `SCRIPT`: `slurm-agent submit --help`. Arguments after `SCRIPT`, including `--help` and `-h`, are passed to the script and can result in a real submission. A help flag after `--` is a positional argument rather than a help request. Use `--response=--help` when an authentication answer is literally `--help`.

## Read the result

A successful submission may return:

```json
{"ok":true,"job_id":"12345","launcher":{"mode":"single"}}
```

A rejected request may return:

```json
{"ok":false,"error":{"category":"POLICY_DENIED","code":"PARTITION_NOT_ALLOWED","message":"Partition gpu is not permitted."}}
```

Use `ok` first, then the result fields described in the command's reference. On failure, preserve `error.category`, `error.code`, `error.message` and the process exit code. If present, `error.slurm_message` provides additional scheduler feedback; `slurm_message_truncated: true` indicates incomplete feedback.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Command succeeded; inspect the result to determine job success or timeout |
| 1 | Configuration or general failure |
| 2 | Invalid arguments |
| 3 | Policy or path denied |
| 4 | SSH, host verification, transfer or timeout failure |
| 5 | Slurm operation failure |
| 6 | Job, log, artifact or runtime not found |
| 7 | Ownership denied |

## Choose the next action

| Failure or result | Action |
|---|---|
| `CONFIGURATION_ERROR` | Report the missing or invalid setting; use [initial setup](initial-setup.md) |
| `SESSION_AUTH_REQUIRED` | Complete the [session challenge flow](connection-and-discovery.md) |
| `POLICY_DENIED` category | Stop and report the rejected request; do not bypass it by changing paths, resources or command forms |
| `JOB_NOT_OWNED_BY_USER` | Stop; do not substitute another identity |
| `ARTIFACT_ALREADY_EXISTS` | Preserve the file unless the user authorizes replacement with `--force` |
| `ARTIFACT_CHECKSUM_MISMATCH` | Report the failed download; do not use it as a valid artifact |
| `RUNTIME_ALREADY_EXISTS` | Use the existing runtime or an operator-configured new alias/path; runtime preparation has no `--force` |
| `SESSION_LOST` or a lost mutation response | Inspect the outcome before any retry |
| Transient read-only query failure | A bounded retry is reasonable |
| `wait` with `timed_out: true` | Report that the job has not reached a terminal state within the observation window |

Policy/path failures include `PATH_NOT_ALLOWED`, `PARTITION_NOT_ALLOWED`, `RUNTIME_ALIAS_NOT_ALLOWED`, `GRES_ALIAS_NOT_ALLOWED`, `RESOURCE_LIMIT_EXCEEDED`, `TIME_LIMIT_EXCEEDED`, `SIGNAL_NOT_ALLOWED`, `ARTIFACT_TOO_LARGE` and `ARTIFACT_LIST_TOO_LARGE`. Continue only with an authorized alternative that satisfies policy.

Do not automatically repeat a submission, runtime preparation, session answer or job mutation when its outcome is uncertain. For an ambiguous submission, inspect `list` once and request direction if the job cannot be identified. Report observable results without exposing credentials, input contents or trusted environment values.
