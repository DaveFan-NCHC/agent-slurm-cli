# Job Control and Logs

## Hold, release, and requeue

```bash
slurm-agent hold 12345
slurm-agent release 12345
slurm-agent requeue 12345
```

These operations change external state. Run them only when the user requests the operation for that explicit job or array task ID. A parent array ID affects every task in the array, so use it only when the user explicitly requests whole-array hold, release, or requeue; otherwise require an explicit task ID such as `12345_7`. `release` only removes a user hold, and `requeue` restarts the batch script from the beginning with the same job ID. Do not retry an ambiguous control failure automatically.

## Update and signal

```bash
slurm-agent update 12345 --time 02:00:00
slurm-agent update 12345 --dependency afterok:12344 --array-concurrency 8
slurm-agent signal 12345 --signal USR1 --scope batch
```

Both commands change external state. Run them only for the explicit owned job or array task requested by the user. A parent array ID applies the update or signal to the whole array, so use it only when the user explicitly requests that scope; otherwise require an explicit task ID such as `12345_7`. `update` exposes only time, dependency, and array-concurrency fields; do not propose generic `scontrol` fields. Treat an array-concurrency change as a whole-array update and require explicit whole-array intent. All dependency references must be owned and policy-approved. `signal` accepts only policy-allowed names and the scopes `steps`, `batch`, or `full`; default to `steps` unless the user needs the batch script or its full process tree. Do not retry an ambiguous result automatically.

## Logs

```bash
slurm-agent logs 12345
slurm-agent logs 12345 --stream stderr --tail 200
```

Only `stdout` and `stderr` are valid streams. Respect the configured line and byte limits. The CLI reads only its fixed per-job log files; do not request a filesystem path.

## Cancel

```bash
slurm-agent cancel 12345
```

Cancellation changes external state. Run it only when the user has requested cancellation of that explicit job or array task ID. A parent array ID cancels every task in that owned array, so use it only when the user explicitly requests whole-array cancellation. The CLI verifies existence and ownership before calling `scancel`; never broaden cancellation to a user, partition, or unrelated collection of jobs.
