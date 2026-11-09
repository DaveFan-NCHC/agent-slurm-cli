# Goals and Roadmap

Documentation baseline: package and CLI version `0.12.1`, reviewed on 2026-11-09. This page consolidates the project goals and roadmap previously kept in the root `GOAL.md`; current mechanisms are documented in the other [implementation pages](README.md).

## Project goals

Provide an independent CLI through which an agent can operate the Slurm batch lifecycle with stable JSON results, operator-controlled capabilities and an audit trail.

The supported workflow covers setup and inventory, policy inspection, runtime preparation, bounded job submission, monitoring and diagnosis, lifecycle controls, logs and artifact retrieval. Inputs and outputs remain within explicit job/workspace boundaries.

Operators control partitions, resources, runtimes, launchers, scheduler selectors and data limits. New features should expose a specific semantic operation with validated inputs and bounded output.

## Implemented capabilities

The original five-priority milestone has implementations and repository tests:

| Capability | Scope |
|---|---|
| Submission inputs | Individual files, recursive directory inputs, counts/bytes/manifest reporting |
| Parallel launcher | Default single execution and explicit policy-approved srun, MPI and placement |
| Job diagnosis | Scheduling reason, requested resources, eligibility/dependency and available priority factors |
| Queue/history filters | User-scoped state, partition, name, account, time, sort, limit and array views |
| Node availability | CPU, total/allocated/free memory, configured/used GRES, features and unavailable reasons |

The current interface also includes persistent/manual-authentication sessions, separate transfer endpoints, environment modules, runtime preparation, upstream artifact inputs, and artifact bundles with prefix and explicit overwrite support. The [root command list](../README.md) and operation references describe the current public interface.

This implemented milestone is no longer a list of pending features. Local fixtures and tests do not establish that a particular production cluster is configured correctly.

## Deployment validation

Deployment validation should cover the enabled capabilities:

- Authentication and host verification for both command and transfer endpoints, including any manual or push flow.
- Workspace and runtime visibility on eligible compute nodes.
- A representative submission with inputs, logs, artifacts and accounting.
- Single/multi-task execution, rank outputs, signals, cancellation and failure propagation where enabled.
- MPI/image ABI compatibility and GPU placement on the target cluster.
- Discovery and accounting behavior when optional cluster services or plugins are unavailable.

Record real-cluster evidence separately from local test results. A live-cluster validation result is not implied by this documentation update.

## Candidate future work

These items remain proposals:

- Scheduled/checkpointable submission: begin time, deadline, pre-time-limit signals and requeue preference.
- Additional resources: per-GPU memory/CPU/task controls, threads/core, placement hints, local scratch and license aliases.
- Bounded log follow and array log aggregation.
- Account/project allocation and TRES usage reports.
- Submission manifests, provenance and controlled clone/resubmit.
- Operator-defined short debug-job templates without an interactive shell.

Evaluate each item against demand, bounded arguments, policy representation and deployment constraints before adding public commands.

## Scope boundaries

Generic SSH/shell access, arbitrary executables or file paths, interactive allocations/terminals, port forwarding, generic file browsing/transfer, sudo, cluster administration, accounting mutations and unbounded cluster-wide queries remain outside the public interface.

## Completion criteria for new features

A feature is complete when its public behavior and policy are defined; commands, parser, types, client and transport remain appropriately separated; ownership/path/argument/output boundaries have meaningful tests; result/error semantics are stable; operation and implementation documents are updated; and required lint, typecheck, build and relevant tests pass.

Whole-array effects, runtime differences, optional-data degradation and uncertain mutation outcomes must be explicit. Audit must not include credentials, raw stderr or file contents.
