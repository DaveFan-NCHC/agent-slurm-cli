---
name: agent-slurm-cli
description: Configure and operate Slurm jobs through the installed slurm-agent CLI. Use for initial environment and policy setup, resource discovery, runtime preparation, submission, monitoring, job control, logs and artifacts. Excludes cluster administration and generic SSH access.
---

# Slurm Agent Operations

Use the installed `slurm-agent` executable for cluster operations. Read the reference for the requested task and [responses and errors](references/responses-and-errors.md) before execution. Load additional references only when the task needs them.

## Task index

| Task | Reference |
|---|---|
| First installation, environment setup, missing configuration or readiness checks | [Initial setup](references/initial-setup.md) |
| Propose policy, choose limits or configure aliases and runtime recipes | [Policy configuration](references/policy-configuration.md) |
| Open/answer/check/close a session or discover cluster resources | [Connection and discovery](references/connection-and-discovery.md) |
| Pull an approved image or create a Python environment | [Runtime preparation](references/runtime-preparation.md) |
| Submit a script, stage inputs, create arrays or use dependencies | [Submission](references/submission.md) |
| Choose CPU/GPU resources, memory, launchers, MPI, runtimes or modules | [Resources and runtimes](references/resources-and-runtimes.md) |
| Inspect policy, cluster, nodes, queues, history, diagnosis or usage; wait for jobs | [Queries and monitoring](references/queries-and-monitoring.md) |
| Cancel, hold, release, requeue, update, signal or read logs | [Job control and logs](references/job-control-and-logs.md) |
| Produce, list or download artifacts | [Artifacts](references/artifacts.md) |
| Interpret JSON, exit codes, errors or an uncertain result | [Responses and errors](references/responses-and-errors.md) |

## Essential boundaries

- Inspect effective policy when required limits or aliases are unknown. Use approved aliases and workspace-relative file paths.
- Keep cluster operations within this CLI; generic SSH, shell and file-transfer access are unavailable. Production operations use the installed executable.
- Protect credentials and trusted configuration values. Follow the connection reference for user-supplied authentication answers.
- Keep mutations within the user's requested job or array scope. Follow the relevant reference for policy edits, overwrites and uncertain outcomes.
