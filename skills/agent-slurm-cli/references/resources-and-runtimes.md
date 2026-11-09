# Resources and Runtimes

Use these options with the [submission workflow](submission.md). Inspect `slurm-agent policy` for effective limits and aliases before choosing unknown values.

## Basic resources

| Option | Default / input |
|---|---|
| `-p`, `--partition` | Required name in `allowed_partitions` |
| `-N`, `--nodes` | `1` |
| `-n`, `--ntasks` | `1` |
| `--ntasks-per-node` | Optional, policy-bounded task count per node |
| `-c`, `--cpus-per-task` | `1` |
| `--mem` (also `--memory`) | `1G`; memory per node |
| `--mem-per-cpu` | Optional memory per allocated CPU; excludes `--mem` |
| `-t`, `--time` | `01:00:00`, in `HH:MM:SS` |
| `-J`, `--job-name` | Optional job name |
| `--exclusive` | Optional; requires policy permission and per-node `--mem` |

Memory values use a positive integer followed by `K`, `M`, `G`, `T` or `P`, for example `512M` or `8G`. Resource counts must be positive integers within policy.

## GPUs and placement

Request GPUs with at most one of these policy-controlled forms:

```bash
slurm-agent submit ... --gpus 1
slurm-agent submit ... --gpus-per-node 2
slurm-agent submit ... --gpus-per-task 1
slurm-agent submit ... --gres a100x1
```

The GPU forms are mutually exclusive. Per-node and per-task requests are bounded by their corresponding policy limits and by total `max_gpus`. `--gres` is an agent-visible alias resolved through `allowed_gres`; never pass a raw GRES expression.

For MPI placement, use `--ntasks-per-node` only when requested and keep `ntasks <= nodes × ntasks-per-node`. Choose only one memory form:

```bash
slurm-agent submit ... -N 2 -n 8 --ntasks-per-node 4 -c 2 --mem-per-cpu 2G \
  --launcher srun --mpi pmix --distribution block
```

`--mem-per-cpu` is checked using the requested usable CPU count and cannot be combined with `--mem`. Use `--exclusive` only when the user needs exclusive nodes and policy permits it; combine exclusive allocation with bounded per-node `--mem`, since Slurm may allocate memory for every usable CPU on the node.

## Launcher

The default `--launcher single` executes the script once even with `--ntasks > 1`. Select `srun` when the user wants one script execution per task and policy permits it. `--mpi` and `--distribution block|cyclic` require `srun` and policy-approved values; arbitrary launcher flags are unavailable. Confirm Apptainer MPI compatibility with the operator. Each srun rank receives a distinct `SLURM_AGENT_ARTIFACT_DIR`, listed below `ranks/$SLURM_PROCID` in job artifacts; rank logs may interleave.

## Runtime

Optionally select one policy-defined runtime alias:

```bash
slurm-agent submit ... --apptainer-image pytorch
slurm-agent submit ... --venv project-a
```

The options are mutually exclusive and accept policy aliases only. By default an Apptainer alias is required; host or virtualenv execution needs `require_apptainer_for_generated_scripts: false`. The CLI starts the script in the selected runtime, so scripts can call `python` directly without separate activation or container-launch commands. An existing venv is reused across submissions. In Apptainer, the workspace and inputs are read-only; save downloadable outputs through `SLURM_AGENT_ARTIFACT_DIR`.

To prepare a missing runtime from an existing recipe, read [runtime preparation](runtime-preparation.md).

## Modules

List and select only operator-approved environment module aliases:

```bash
slurm-agent modules
slurm-agent submit ... --module gcc --module cuda jobs/build.sh
```

The `modules` response contains `modules[].alias` and `modules[].name`. Use the alias with `--module`; repeat it in dependency/load order without duplicates. Modules can be combined with host or virtualenv execution, but not with `--apptainer-image`. The operator must make approved modules available on the nodes where the job runs.
