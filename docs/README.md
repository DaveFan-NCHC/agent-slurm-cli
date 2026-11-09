# Implementation and Development

These documents explain how Slurm Agent CLI is built. Command procedures, accepted inputs and result interpretation live in the [skill references](../skills/agent-slurm-cli/SKILL.md).

| Document | Contents |
|---|---|
| [Architecture and security](architecture.md) | Module responsibilities, command flow, trust boundaries, output and audit |
| [Configuration and policy](configuration-and-policy.md) | Environment loading, validation, policy normalization and capability checks |
| [SSH and sessions](ssh-and-sessions.md) | Host verification, authentication, session worker and transport |
| [Submission and runtimes](submission-and-runtimes.md) | Input staging, batch runner, task launchers and runtime preparation |
| [Queries and artifacts](queries-and-artifacts.md) | Slurm data sources, parsing, ownership, logs and artifact transfer |
| [Development](development.md) | Build, tests, coverage, packaging, CI and Pages |
| [Goals and roadmap](roadmap.md) | Project goals, implemented milestone, deployment validation and future work |

Source paths in these documents refer to a repository checkout. The npm package includes the compiled CLI, operation guides, examples and these documents.

For future documentation changes, keep installation and public variable/command lists in the root README, operation details in skill references, and internal mechanisms here. Give each detailed explanation one primary home and link to it from related workflows.
