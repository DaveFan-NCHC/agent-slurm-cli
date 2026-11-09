---
name: agent-slurm-cli
description: "Guide initial trusted environment, policy, and runtime setup; discover SSH-visible HPC resources for policy configuration; inspect effective policy and approved environment modules; then operate jobs through the constrained slurm-agent CLI, including staged file and directory inputs, single/srun launchers, MPI/GPU placement, arrays, dependencies, queue/history and node inspection, diagnosis, lifecycle controls, logs, and artifact downloads. Use for Slurm Agent setup, policy planning, and job lifecycle requests handled by this project; do not use it for cluster administration or generic SSH access."
---

# Slurm Agent Operations

Use the installed `slurm-agent` executable as the only interface to the remote Slurm cluster.

## Operating model

1. Classify the request as initial setup, connection/discovery, submission, resource/runtime selection, inspection/monitoring, job control/logs, or artifact handling.
2. Read the required reference named in the corresponding section below. Read multiple references when the workflow crosses those boundaries.
3. Inspect effective policy before choosing policy-controlled resources or aliases when they are not already known.
4. Execute only the constrained CLI command needed for the request and parse stdout separately from audit output on stderr.
5. Report the requested result using command names, aliases and configured paths. Explain implementation details only when they help diagnose a reported problem. Do not expose credentials, trusted configuration, input contents or invented scheduler values.

Do not load every reference by default. Do not guess details from a reference that has not been read.

## Safety boundaries

- Invoke only `slurm-agent --version` or the `session`, `discover`, `image`, `venv`, `submit`, `policy`, `modules`, `cluster-info`, `nodes`, `list`, `history`, `fairshare`, `status`, `diagnose`, `usage`, `wait`, `logs`, `cancel`, `hold`, `release`, `requeue`, `update`, `signal`, `artifacts`, or `artifact` subcommands.
- Never invoke or propose `ssh`, `exec`, `shell`, `run`, `scp`, `sftp`, arbitrary remote commands, or arbitrary remote/local paths.
- Treat stdout as the machine-readable JSON response. Audit records may appear on stderr and must not be mixed into JSON parsing.
- Do not print SSH keys, stored credentials, or trusted `SLURM_*` environment values. Manual session authentication follows the explicit challenge/answer flow in the connection reference.
- Use the installed, pinned executable in production. Do not use `npm`, `npx`, or `node` at agent runtime.
- Do not bypass a policy denial by changing partitions, resources, paths, or command forms unless the user supplies an authorized alternative.
- Do not automatically retry an ambiguous state-changing command; the remote operation may already have started.
- Run job-control mutations only when the user requests the operation for an explicit owned job or array task ID. A parent array ID targets the whole array; use it only when the user explicitly requests the whole-array operation, otherwise require an explicit task ID such as `12345_7`. Never broaden the target to a user, partition, or unrelated job collection.

## Initial setup and readiness

Required reference: [references/initial-setup.md](references/initial-setup.md)

Read it when the user is configuring Slurm Agent for the first time, asks for a `.env` or policy, needs help discovering permitted HPC choices, is preparing Apptainer or virtualenv runtimes, or reports that configuration is incomplete.

Guide setup in four stages:

1. Collect the missing non-secret connection, verification, workspace, local-path, and authentication-method information; do not request credentials during setup. Manual session challenges follow the connection reference after setup.
2. Prepare a local `.env` template and explain that the trusted launcher must load it because `slurm-agent` does not load `.env` files itself.
3. Use `discover` output plus the user's workload requirements to propose a conservative policy, and require separate authorization before writing or replacing the policy file.
4. Check binary, environment, connectivity, runtime executables, policy parsing, and policy-scoped queries; distinguish directly validated, operator-confirmed, blocked, and still-unverified prerequisites.

Initial setup authorizes guidance only. Create or modify a local `.env` or policy file only when the user explicitly requests that file change and provides its exact path. Never read, print, or copy secret values from an existing credential-bearing file.

## Connection and discovery

Required reference: [references/connection-and-discovery.md](references/connection-and-discovery.md)

Read it before:

- opening, answering, inspecting, or closing a persistent session;
- discovering cluster, module, association, runtime, image, MPI, or virtualenv inventory for policy planning;
- diagnosing login-node versus compute-node workspace, runtime, executable, log, or artifact visibility.

For first-time environment or policy configuration, or when required settings are missing, read [references/initial-setup.md](references/initial-setup.md) first.

Discovery describes SSH-visible resources but does not grant permission to use them. A request to inspect or propose policy does not authorize replacing the protected policy file.

## Runtime preparation

For a user-requested runtime pull or environment recreation, read [references/runtime-preparation.md](references/runtime-preparation.md) before `image pull ALIAS` or `venv create ALIAS`. These commands require existing policy recipes and limits. Discovery alone does not authorize runtime preparation.

## Job submission

Required reference: [references/submission.md](references/submission.md)

Read it before every `submit` operation. It defines safe script paths, `--input` files, recursive `--input-dir` directories, arrays, dependencies, upstream artifact inputs, scheduler aliases, returned job identifiers, and the stopping rule for ambiguous submissions.

Also read the following references when applicable:

- [references/resources-and-runtimes.md](references/resources-and-runtimes.md) when selecting GPU or MPI placement, memory form, launcher, exclusive allocation, Apptainer, virtualenv, or modules.
- [references/queries-and-monitoring.md](references/queries-and-monitoring.md) when effective limits, allowlists, aliases, node capacity, or an upstream job's state must be inspected first.
- [references/artifacts.md](references/artifacts.md) when listing an upstream job's artifact paths or arranging output for later download.
- [references/responses-and-errors.md](references/responses-and-errors.md) before executing the command or interpreting its result.

Do not construct a submission from raw scheduler values or remote workspace paths. Keep every requested resource and alias within validated policy.

## Resource, launcher, runtime, and module selection

Required reference: [references/resources-and-runtimes.md](references/resources-and-runtimes.md)

Read it before running `modules` or choosing GPU forms, MPI placement, `single` versus `srun`, memory semantics, exclusive nodes, Apptainer images, virtual environments, or environment modules. These choices are policy-controlled and several forms are mutually exclusive.

For an actual submission, read [references/submission.md](references/submission.md) as well. For policy and alias inspection, read [references/queries-and-monitoring.md](references/queries-and-monitoring.md).

## Cluster and job inspection

Required reference: [references/queries-and-monitoring.md](references/queries-and-monitoring.md)

Read it before using `policy`, `cluster-info`, `nodes`, `list`, `history`, `fairshare`, `status`, `diagnose`, `usage`, or `wait`. It defines allowed filters and time windows, ownership constraints, the meaning of unavailable accounting fields, wait timeout semantics, and how to interpret terminal jobs.

Read [references/responses-and-errors.md](references/responses-and-errors.md) before executing or interpreting any query. A read-only inspection request does not authorize a later job mutation.

## Job control and logs

Required reference: [references/job-control-and-logs.md](references/job-control-and-logs.md)

Read it before `hold`, `release`, `requeue`, `update`, `signal`, `cancel`, or `logs`. It defines the supported mutation fields, signal scopes, log streams, array-parent effects, and operation-specific authorization boundaries.

For dependencies or array-concurrency updates, also read [references/submission.md](references/submission.md). Always read [references/responses-and-errors.md](references/responses-and-errors.md) before execution. Do not retry an ambiguous mutation automatically.

## Artifact production and download

Required reference: [references/artifacts.md](references/artifacts.md)

Read it before placing files in the job artifact directory, listing artifacts, downloading one file, downloading an archive, selecting a prefix, or using `--force`. It defines safe relative paths, ownership and containment checks, size limits, checksums, local destinations, and overwrite behavior.

For artifact inputs to a new job, also read [references/submission.md](references/submission.md). Read [references/responses-and-errors.md](references/responses-and-errors.md) before interpreting list or download results.

## Responses and failures

Required reference: [references/responses-and-errors.md](references/responses-and-errors.md)

Read it before every operational command and whenever the user provides CLI output to diagnose. It defines the JSON success and failure shapes, exit-code meanings, policy and ownership failures that require stopping, artifact collision behavior, and the narrow conditions for bounded retries of read-only queries.
