# Policy Configuration

Use this guide to propose or revise the operator's YAML policy. A discovery result identifies visible resources; the operator decides which may be used. A request to inspect or propose policy does not authorize replacing the protected policy file. Write or replace it only when that file change and destination are authorized.

## Prepare a policy

1. Complete [initial setup](initial-setup.md) and use [discovery](connection-and-discovery.md) to identify relevant partitions, accounts, runtimes and modules.
2. Confirm the workload's resource needs and intended capabilities with the user.
3. Prepare YAML containing the required fields below. Enable optional capabilities only as needed, using bounded limits and approved aliases.
4. Present the proposed values for review. After an authorized installation at `SLURM_POLICY_PATH`, run `slurm-agent policy` and inspect `policy` in the JSON response.
5. Use `slurm-agent cluster-info` to check the allowed partitions. Follow the readiness checks in [initial setup](initial-setup.md).

A small example for an existing image:

```yaml
allowed_partitions: [dev]
max_nodes: 1
max_ntasks: 4
max_cpus_per_task: 4
max_memory_gb: 16
max_time_minutes: 60
allowed_apptainer_images:
  python: /shared/images/python.sif
```

Replace the partition and image path with approved values. Unknown keys and invalid values cause configuration errors. Omitted optional fields receive the defaults below.

## Limits and defaults

| Fields | Required / default | User-visible effect |
|---|---|---|
| `allowed_partitions` | Required, nonempty list | Allowed partition names |
| `max_nodes`, `max_ntasks`, `max_cpus_per_task`, `max_memory_gb`, `max_time_minutes` | Required, positive integers | Submission resource limits |
| `max_ntasks_per_node` | `0` | Enables a bounded per-node task request when positive |
| `max_gpus`, `max_gpus_per_node`, `max_gpus_per_task` | `0` | GPU count limits |
| `allow_exclusive` | `false` | Allows exclusive node requests |
| `max_wait_seconds` | `86400` | Maximum wait timeout |
| `max_history_days` | `30` | Maximum history time window |
| `max_history_jobs`, `max_list_jobs` | `200` each | Maximum query result counts |
| `max_input_files`, `max_input_file_bytes`, `max_input_total_bytes` | `0` | Shared limits for file, directory and upstream artifact inputs |
| `max_array_tasks`, `max_array_concurrency` | `0` | Array size and concurrency limits |
| `max_dependency_jobs` | `0` | Maximum referenced dependency jobs |
| `max_log_lines`, `max_log_bytes` | `1000`, `1048576` | Log output limits |
| `max_artifact_files`, `max_artifact_bytes` | `1000`, `104857600` | Artifact listing count and download size limits |
| `max_script_bytes`, `max_script_args`, `max_script_arg_length` | `65536`, `32`, `1024` | Script and argument limits |
| `max_runtime_bytes`, `max_runtime_files` | `0` | Completed runtime size and file/directory entry limits |
| `require_apptainer_for_generated_scripts` | `true` | Requires an approved Apptainer image for submissions |

Input, array and runtime preparation limits must be enabled explicitly. GPU forms, memory forms and placement rules are explained in [resources and runtimes](resources-and-runtimes.md).

| Allowlist | Default | Supported values |
|---|---|---|
| `allowed_dependency_types` | `[]` | `after`, `afterany`, `aftercorr`, `afternotok`, `afterok`, `singleton` |
| `allowed_launchers` | `[single]` | `single`, `srun` |
| `allowed_mpi_modes` | `[]` | `none`, `pmi2`, `pmix`, versioned `pmix_vN`; select available modes from discovery |
| `allowed_distributions` | `[]` | `block`, `cyclic` |
| `allowed_signals` | `[]` | `HUP`, `INT`, `QUIT`, `TERM`, `USR1`, `USR2`, `CONT` |

## Aliases

All alias maps default to `{}`. Submit the alias on the left; the operator configures the value on the right.

| Policy map | Example entry | Used by |
|---|---|---|
| `allowed_apptainer_images` | `pytorch: /shared/images/pytorch.sif` | `--apptainer-image pytorch` |
| `allowed_virtualenvs` | `analysis: /shared/venvs/analysis` | `--venv analysis` |
| `allowed_modules` | `gcc: gcc/12.2.0` | `--module gcc` |
| `allowed_gres` | `a100x1: gpu:a100:1` | `--gres a100x1` |
| `allowed_accounts` | `research: project-a` | `--account research` |
| `allowed_qos` | `standard: normal` | `--qos standard` |
| `allowed_constraints` | `zen4-only: zen4` | `--constraint zen4-only`, `nodes --feature zen4-only` |
| `allowed_nodelists` | `gpu-a: 'gpu[01-02]'` | `--nodelist gpu-a` |
| `allowed_exclude_nodelists` | `maintenance: 'gpu[03,07-09]'` | `--exclude maintenance` |
| `allowed_reservations` | `workshop: workshop2026` | `--reservation workshop` |

`allowed_partitions` is a list of partition names, not an alias map. A node `--feature` alias must represent one concrete feature; a submission `--constraint` alias may represent an approved constraint expression.

Runtime paths must be available with the same content and absolute path on login and eligible compute nodes. Setting `require_apptainer_for_generated_scripts: false` permits host or virtualenv execution, which does not provide a container sandbox.

## Optional runtime recipes

Add recipes only when the user needs the CLI to prepare a new runtime:

```yaml
allowed_apptainer_images:
  python: /shared/images/python.sif
allowed_image_sources:
  python: docker://python:3.12-slim
allowed_virtualenvs:
  analysis: /shared/venvs/analysis
allowed_virtualenv_packages:
  analysis: [numpy==2.1.3]
max_runtime_bytes: 10737418240
max_runtime_files: 100000
```

`allowed_image_sources` and `allowed_virtualenv_packages` default to `{}`. Each recipe needs a matching destination alias. Image destinations end in `.sif`; sources use tagged or digest-pinned `docker://` or `oras://` references without credentials. Prefer digests when the image must be immutable.

Virtualenv recipes accept up to 128 explicit `name==version` package pins, including extras and local versions. An empty list creates Python and pip only. URLs, local packages, requirements-file paths and custom tool flags are unavailable. Pin transitive dependencies when reproducibility requires fixed versions.

Read [runtime preparation](runtime-preparation.md) for execution, prerequisites and results.
