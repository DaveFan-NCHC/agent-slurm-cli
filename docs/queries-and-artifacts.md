# Queries, Controls, Logs and Artifacts

Source: `src/discovery/client.ts`, `src/discovery/types.ts`, `src/slurm/client.ts`, `src/slurm/parser.ts`, `src/slurm/types.ts` and `src/transport/ssh.ts`.

Public workflows live in [queries and monitoring](../skills/agent-slurm-cli/references/queries-and-monitoring.md), [job control and logs](../skills/agent-slurm-cli/references/job-control-and-logs.md) and [artifacts](../skills/agent-slurm-cli/references/artifacts.md).

## Discovery sources

Discovery dispatch occurs before policy loading. It exposes bounded inventory visible to the configured SSH identity and does not apply operational allowlists.

| Inventory | Internal sources |
|---|---|
| Cluster | Fixed `sinfo` partition and node formats |
| Modules | Configured modulecmd in terse availability mode |
| Associations | Read-only account/association and reservation queries |
| Runtimes | Canonical path and executable checks |
| MPI | Configured `srun --mpi=list` and `scontrol show config` for MpiDefault |
| Images and virtualenvs | Bounded `find` queries beneath configured roots and marker/type checks |

Cluster discovery still reads the fixed partition and per-node `sinfo` formats, with a 1 MiB raw stdout cap per query; truncated queries fail. `summarizeCluster` in `src/discovery/client.ts` reduces partition rows to unique names and time limits, then groups nodes within each partition by the complete CPU-count, configured-memory, GRES and feature tuple. GRES and feature arrays are deduplicated and sorted before grouping. Node identity is deduplicated within each partition; shared nodes count separately in different partitions. Partitions and profiles are sorted for stable output. Unknown node partitions, conflicting time limits and conflicting resources for the same node/partition fail with `DISCOVERY_FAILED` rather than publishing misleading counts.

The cluster response includes only partition names, time limits and `resource_profiles`. It omits node names, partition availability, node state and allocation counters. Parsed node records are used internally for aggregation and are not exposed by discovery. Individual node details come from the separate policy-scoped `nodes` operation after partition selection and policy setup. See [cluster discovery](../skills/agent-slurm-cli/references/connection-and-discovery.md#cluster-resource-summary) for public fields and scope.

Aggregation bounds response growth for repeated hardware profiles; it does not reduce the raw remote query size or guarantee a small response when every node has a distinct profile. Optional accounting/reservation data can degrade to warnings.

Runtime inventories deduplicate safe paths, bound depth to four and candidate count to 1000, and preserve completeness/warnings. They do not execute candidate Python interpreters or inspect image contents. Virtualenvs are identified through environment markers and executable `bin/python`, with a restricted exception for verified managed runtime links.

## Slurm data sources

| Operation | Source and processing |
|---|---|
| `list` | `squeue` for the configured user with a fixed field format |
| `history` | `sacct` allocation records for the configured user and bounded window |
| `status` | Active `squeue` lookup, then `sacct` allocation fallback |
| `diagnose` | Owned job lookup, `scontrol show job`, and pending-job `sprio` factors |
| `cluster-info` / `nodes` | `sinfo` restricted to allowed partitions |
| `fairshare` | `sshare` restricted to the configured user |
| `usage` | Accounting records/steps and optional live `sstat` steps |
| `wait` | Repeated owned-job lookup until terminal state or deadline |

Parsers convert fixed delimited fields into typed records, normalize Slurm states and treat unavailable optional values explicitly. They do not expose whole unparsed command output.

Queue/history filters are passed in fixed arguments, and results are ownership-checked, sorted locally using supported enums and limited before response. Their output cap is 1 MiB; truncated results fail instead of appearing complete. Nodes also use a 1 MiB cap. Node feature filtering is local after parsing, and unexpected partitions fail the query.

Explicit history windows remain cluster-local strings. Array expanded/summary selection is expressed through the supported Slurm query options; per-task operations retain exact task IDs.

## Ownership and diagnostic behavior

`getOwnedJob` identifies the requested job and checks the configured user before returning sensitive details. Parent-array reference checks accept the intended array scope while single-record lookups must not silently choose one task. List/history reject unexpected records for another user.

Diagnosis keeps observed job state and reason, adds requested resources and dependency/eligibility fields, and classifies findings from those data. For active jobs, required detail-query failures remain errors. A terminal job may retain its accounting result when live control details are gone.

Priority defaults to `available: false`. A nonzero or truncated `sprio` result, absent factors, or a non-pending job leaves that fallback; available factors are parsed into the public result. Parsing failures remain distinct from missing optional output. Expected start times are Slurm estimates.

Usage calculates efficiency only when required accounting inputs are available. Live metrics depend on job accounting support; unavailable live data does not erase retained accounting data. Wait checks ownership on each poll, has a bounded deadline, and treats observation timeout separately from workload failure.

Node memory exposes total, allocated and informational OS-free values separately. GRES configured/use tokens remain distinct instead of subtracting arbitrary strings. Optional unavailable reasons and timestamps come from Slurm.

## Controls

Cancel and signal use fixed `scancel` arguments. Hold, release and requeue use fixed `scontrol` operations. Update emits only validated TimeLimit, Dependency and ArrayTaskThrottle fields; dependencies receive ownership checks before the update.

Every mutation verifies the target reference first. The CLI does not replay a failed mutation automatically. Signal scope maps to default step behavior, `--batch` or `--full`.

## Logs and artifact paths

Logs use managed paths beneath `.slurm-agent/logs`, selected from validated job ID and stream. The client canonicalizes and checks containment before bounded tail output. Logs expose a truncation indicator.

Artifacts are rooted at `.slurm-agent/artifacts/<job-id>`. Listing uses fixed traversal and parsing, exposes safe relative regular-file paths and sizes, and enforces the listing count cap. Single downloads validate job ownership, source type, remote containment and a local destination beneath the configured artifact root.

The transfer layer computes the remote SHA-256, downloads into a local temporary file with a byte limit, computes the local digest and publishes only after a match. A normal download refuses an existing destination; `--force` permits replacement of a regular file after verification. Symlink destinations and paths escaping the local root are rejected.

## Bundle downloads

The client selects an optional contained prefix and a temporary archive path beneath `.slurm-agent/bundles`. A fixed Bash pipeline enumerates safe regular files with `find -xdev`, sends NUL-separated names to tar and caps compressed output. It does not follow linked paths or cross filesystems.

Tar options prevent file names from becoming options and preserve an explicitly selected prefix. The transfer reuses digest verification and local overwrite rules. Temporary remote archives are cleaned up after the attempt.

The compressed archive is bounded by `max_artifact_bytes` and timeout; the listing count limit does not cap archive membership. Prefix archive names are derived by the client, and the public response supplies their local path.
