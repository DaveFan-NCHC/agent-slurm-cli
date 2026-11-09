# Job Control and Logs

Run mutations only for the operation and owned job or array task requested by the user. A parent array ID affects the whole array; use it only for an explicit whole-array request. Otherwise use a task ID such as `12345_7`. Keep the target scope unchanged.

## Hold, release, requeue and cancel

```bash
slurm-agent hold 12345
slurm-agent release 12345
slurm-agent requeue 12345
slurm-agent cancel 12345
```

| Command | Effect | Successful response fields |
|---|---|---|
| `hold` | Prevent the job from starting | `job_id`, `held: true` |
| `release` | Remove a user hold; cannot remove an administrator hold | `job_id`, `released: true` |
| `requeue` | Restart the batch script from the beginning with the same ID | `job_id`, `requeued: true` |
| `cancel` | Request cancellation of the selected job or array scope | `job_id`, `cancelled: true` |

These responses also contain `ok: true`. If a subsequent state matters, inspect it with `status JOB_ID`. Never broaden cancellation to a user, partition or unrelated jobs.

## Update and signal

```bash
slurm-agent update 12345 --time 02:00:00
slurm-agent update 12345 --dependency afterok:12344 --array-concurrency 8
slurm-agent signal 12345 --signal USR1 --scope batch
```

`update` requires at least one of `--time HH:MM:SS`, `--dependency SPEC` or `--array-concurrency N`. Values must fit the same policy limits as submission. Dependency jobs must be owned and permitted; see [submission](submission.md). For an array-concurrency update, select the array parent ID and confirm that the user's request covers the whole array.

Successful updates return `job_id` and `updated`, containing the changed `time`, `dependency` and/or `array_concurrency` fields.

`signal` requires a name in `allowed_signals` and accepts these scopes:

| Scope | Target |
|---|---|
| `steps` (default) | Job steps, excluding the batch shell |
| `batch` | Batch shell only |
| `full` | Batch shell and its children, plus job steps |

Successful signals return `job_id`, `signalled: true`, `signal` and `scope`.

## Read logs

```bash
slurm-agent logs 12345
slurm-agent logs 12345 --stream stderr --tail 200
```

`--stream` accepts `stdout` (default) or `stderr`. `--tail` defaults to 200 lines and must fit `max_log_lines`; output is also bounded by `max_log_bytes`. Select logs by job ID, without a filesystem path. Use an explicit task ID for one array task.

Read `content`, `stream`, `job_id` and `truncated` from stdout JSON. If `truncated: true`, report that the output is incomplete.

## Failed or uncertain operations

Preserve the error and job scope. Do not automatically retry a mutation after an uncertain failure or lost connection, since it may already have taken effect. Inspect the job when possible and request direction if the outcome remains unclear. Follow [responses and errors](responses-and-errors.md) for policy denials and other failures.
