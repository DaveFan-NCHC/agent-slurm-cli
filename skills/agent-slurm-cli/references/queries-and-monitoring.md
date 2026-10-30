# Queries and Monitoring

```bash
slurm-agent policy
slurm-agent cluster-info
slurm-agent nodes --partition slurm-test --state idle
slurm-agent nodes --feature zen4-only
slurm-agent list --state PENDING,RUNNING --partition slurm-test --limit 50
slurm-agent history --days 7 --state COMPLETED,FAILED --limit 50
slurm-agent history --since 2026-10-01T00:00:00 --until 2026-10-08T00:00:00
slurm-agent fairshare
slurm-agent status 12345
slurm-agent diagnose 12345
slurm-agent usage 12345
slurm-agent wait 12345 --timeout 3600 --poll-interval 10
```

Use `policy` to inspect the validated effective limits, allowlists, and aliases before planning a submission. The command is read-only; do not look for or propose a policy mutation interface. `cluster-info` returns only policy-allowed partition summaries. `nodes` reports node CPU, total/allocated/free memory, configured/used GRES, features, temporary disk, and unavailable reasons. Treat `memory.free_mib` as informational rather than scheduler-available memory. Partition filters must remain in `allowed_partitions`; `--feature` accepts only a policy constraint alias that resolves to one concrete feature.

`list` returns only active jobs belonging to the configured SSH user. Use its bounded state, partition, exact name, account-alias, sort, limit, and array-view filters instead of fetching unrelated jobs. `history` returns bounded accounting records for that fixed user and accepts the same selectors. Use either `--days` or a paired `--since`/`--until`, never both; explicit timestamps are cluster-local `YYYY-MM-DDTHH:MM:SS` values. Keep result and time windows within policy.

`status` checks active jobs through `squeue` and completed jobs through `sacct`. `diagnose` additionally returns requested resources, dependency/eligibility fields, stable finding codes, and available multifactor priority components for an explicit owned job. When `priority.available` is false, report that priority factors were unavailable rather than inventing them. Treat any expected start time as an estimate.

`fairshare` returns `sshare` values only for the configured user; unavailable data may indicate cluster accounting/fair-share configuration rather than an empty queue. `usage` verifies ownership and returns accounting efficiency plus live `sstat` steps when available. Missing efficiency fields mean Slurm did not report enough inputs; do not invent values. `wait` applies the same ownership check on every poll and is bounded by the policy maximum timeout. A wait timeout is a successful observation with `terminal: false` and `timed_out: true`. When `terminal` is true, inspect `job.state` and `job.exit_code`; terminal does not imply success. Never substitute another user, an unapproved partition, or a wildcard for an explicit job ID.
