# Configuration and Policy Internals

Source: `src/config/loader.ts`, `src/policy/loader.ts`, `src/policy/validator.ts`, `src/policy/runtime.ts` and `src/commands/policy.ts`.

Public settings and defaults are listed in the [README](../README.md) and [policy configuration reference](../skills/agent-slurm-cli/references/policy-configuration.md). This document describes how those inputs become validated configuration.

## Environment loading

`loadConfig` reads the supplied process environment. It requires host, user and remote workspace, chooses exactly one authentication mode, requires host verification and checks configured credential/known-hosts files for readability.

Ports are integers from 1 to 65535. Command and authentication timeouts are bounded to 1000–600000 ms. Session timeouts allow up to seven days, with maximum lifetime at least the idle timeout. Session paths must be absolute; ownership, permissions and Unix socket path length are checked by the session layer.

Remote workspace and executable paths use a restricted absolute POSIX path grammar and reject traversal. Discovery roots are colon-separated, validated, deduplicated and limited to 16 per inventory; omitted roots use the remote workspace.

A nonempty SFTP setting creates a separate transfer configuration. Host, port and user fall back individually to their SSH counterparts. The authentication object and timeout are shared. Known-hosts configuration may be inherited; a pinned SSH fingerprint is inherited only when host and port are identical.

Local job and artifact paths are optional in configuration loading because queries do not require them. Submission and download validate their presence and suitability when those operations are requested. Policy path defaults to a relative file; managed deployments should supply an explicit protected path.

## Policy loading

`loadPolicy` parses YAML and rejects unknown top-level keys. It requires a nonempty partition list and positive core resource limits. Optional numeric limits, booleans, alias maps and allowlists are validated and normalized into the internal `Policy` type.

New capabilities default to disabled where appropriate: input limits, arrays, dependency limits, advanced GPU placement and runtime preparation limits start at zero; optional allowlists/maps start empty. The launcher default is `single`, and generated scripts require Apptainer by default.

Aliases use a bounded logical-name grammar. Separate map validators check runtime paths, module names, GRES, scheduler identifiers, constraint expressions and included/excluded hostlists. These distinctions allow approved scheduler expressions without exposing raw expressions in public command arguments.

Runtime recipe validation in `src/policy/runtime.ts` checks image source syntax and matching destination aliases, or explicit package pins and matching virtualenv aliases. The runtime client additionally requires positive preparation limits before invoking a helper.

`runPolicy` converts the internal camelCase fields back into public YAML-style names and includes loader defaults. It has no write path.

## Argument validation and normalization

The CLI parser recognizes a fixed option set per command. It rejects unknown flags, duplicate non-repeatable flags and unexpected positional counts. For submission, the first positional script argument switches parsing into script-argument mode. Repeatable input, module and session-response options are collected separately.

Validation resolves aliases and constructs normalized requests. Relevant checks include:

- Node, task, CPU, time and memory bounds; memory-per-CPU calculations use requested task and CPU counts.
- Mutually exclusive memory/GPU forms, per-node/per-task GPU limits and total GPU limits.
- Exclusive-node permission and bounded per-node memory.
- Task placement, launcher, MPI and distribution compatibility.
- Array grammar, task expansion and implied or explicit concurrency.
- Approved dependency types, AND-only expressions, owned job references and special `aftercorr`/`singleton` conditions.
- Safe job IDs, job names, relative paths and script argument count/length.
- Query state/sort enums, partition allowlists, account aliases and node feature aliases.

Validation happens before constructing Slurm commands. Ownership and actual remote path checks then occur in the client because they require cluster state.

## Query time and result bounds

History accepts either relative days or a paired explicit window. Explicit timestamps use cluster-local `YYYY-MM-DDTHH:MM:SS` without a timezone suffix. The validator uses a UTC parse/round trip to check the calendar fields and interval length, then passes the original timezone-free strings to Slurm. It does not convert them into the CLI host's timezone.

Result limits are separate from transport byte caps. Queue/history results are parsed and sorted before the requested count is selected, while remote output itself is bounded. The implementation details are in [queries and artifacts](queries-and-artifacts.md).

## Adding a capability

Add policy fields to the internal type, key allowlist, loader/defaults and effective-policy response together. Define the CLI shape and normalized request before adding remote execution. Update the example YAML and relevant operation reference so newly introduced limits and opt-in behavior are visible to operators.
