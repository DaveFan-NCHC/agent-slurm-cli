# Queries and Monitoring

Inspect effective policy before selecting unknown limits or aliases. Queries return data for the configured account; an inspection request does not authorize a subsequent job mutation. Read [responses and errors](responses-and-errors.md) when interpreting results.

## Policy and cluster resources

```bash
slurm-agent policy
slurm-agent cluster-info
slurm-agent nodes --partition dev --state idle
slurm-agent nodes --feature zen4-only
slurm-agent fairshare
```

| Command | Inputs | Output to use |
|---|---|---|
| `policy` | None | `policy`: effective limits, allowlists, aliases and defaults |
| `cluster-info` | None | `partitions`: availability, time limits, CPU/node counts and configured GRES |
| `nodes` | Optional `--partition`, `--state`, `--feature` | `query`, `nodes`: node state, CPU, memory, GRES, features and unavailable reasons |
| `fairshare` | None | `fairshare`: account and fair-share entries for the configured user |

`policy` is read-only. Use [policy configuration](policy-configuration.md) for proposed YAML changes. `cluster-info` and `nodes` cover only policy-allowed partitions. `--feature` accepts an approved constraint alias that represents one concrete feature.

Node states accept case-insensitive values: `ALLOCATED`, `BLOCKED`, `COMPLETING`, `DOWN`, `DRAINED`, `DRAINING`, `FAIL`, `FAILING`, `FUTURE`, `IDLE`, `MAINT`, `MIXED`, `PLANNED`, `POWER_DOWN`, `POWERING_DOWN`, `POWERED_DOWN`, `POWERING_UP`, `RESERVED`, `UNKNOWN`.

Treat `memory.free_mib` as informational; it is not scheduler-available memory. Keep `gres_configured` and `gres_used` separate, and report missing values as unavailable. Fair-share availability depends on the cluster's accounting configuration.

## Queue and history

```bash
slurm-agent list --state PENDING,RUNNING --partition dev --limit 50
slurm-agent list --name train --account research --sort priority_desc --array-view expanded
slurm-agent history --days 7 --state COMPLETED,FAILED --limit 50
slurm-agent history --since 2026-10-01T00:00:00 --until 2026-10-08T00:00:00
```

Both commands return `{ "ok": true, "query": { ... }, "jobs": [ ... ] }`. Inspect `query` for the applied filters and limits. `list` covers active jobs; `history` covers retained accounting records.

| Option | Accepted input / default |
|---|---|
| `--state` | Comma-separated job states |
| `--partition` | A name in `allowed_partitions` |
| `--name` | Exact job name |
| `--account` | Approved account alias |
| `--limit` | Positive integer; default is the smaller of 50 and the corresponding policy limit |
| `--sort` for `list` | `submit_time_desc` (default), `start_time_desc`, `priority_desc`, `job_id_asc` |
| `--sort` for `history` | `start_time_desc` (default), `end_time_desc`, `job_id_asc` |
| `--array-view` | `expanded` or `summary`; defaults: list `expanded`, history `summary` |
| `history --days` | Positive days; default is the smaller of 7 and `max_history_days` |
| `history --since` / `--until` | Supply both in cluster-local `YYYY-MM-DDTHH:MM:SS`, without a timezone suffix |

Job-state filters support `BOOT_FAIL`, `CANCELLED`, `COMPLETED`, `DEADLINE`, `FAILED`, `NODE_FAIL`, `OUT_OF_MEMORY`, `PENDING`, `PREEMPTED`, `RUNNING`, `REQUEUED`, `RESIZING`, `REVOKED`, `SUSPENDED`, `TIMEOUT`.

Use either `--days` or the explicit time pair. The window and result count must fit policy. Do not substitute another user or an unapproved partition.

## Inspect one job

```bash
slurm-agent status 12345
slurm-agent diagnose 12345
slurm-agent usage 12345
```

Use the returned positive numeric submission ID, or an explicit array task ID such as `12345_7`. Wildcards and federation IDs are unavailable. These commands require an owned job.

| Command | Output to use |
|---|---|
| `status` | `job`: state, elapsed time, exit code and available scheduling fields |
| `diagnose` | `job`, `requested_resources`, `priority`, `findings` |
| `usage` | `usage`: accounting data, efficiency and available live measurements |

A pending job's start time is an estimate. `priority.available: false` means factors are unavailable. Missing efficiency fields or `live_available: false` do not mean zero usage. Completed-job visibility depends on accounting retention and permissions.

Diagnosis findings include `DEPENDENCY_BLOCKED`, `BEGIN_TIME_NOT_REACHED`, `WAITING_FOR_PRIORITY`, `WAITING_FOR_RESOURCES`, `UNSATISFIABLE_CONSTRAINT`, `ACCOUNT_OR_QOS_LIMIT`, `JOB_RUNNING`, `JOB_COMPLETED`, `JOB_FAILED` and `UNKNOWN_PENDING_REASON`. Report the accompanying message and observed job state without inventing a start time.

## Wait for completion

```bash
slurm-agent wait 12345 --timeout 3600 --poll-interval 10
```

`--timeout` defaults to the smaller of 3600 seconds and `max_wait_seconds`. `--poll-interval` defaults to 10 seconds and accepts 1–300 seconds.

The response contains `job`, `terminal` and `timed_out`. A timeout returns `ok: true`, `terminal: false`, `timed_out: true`; it does not cancel the job. When `terminal: true`, inspect `job.state` and `job.exit_code` to determine whether the workload succeeded.
