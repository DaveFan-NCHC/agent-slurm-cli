# Resources and Runtimes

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

The default `--launcher single` executes the payload once and preserves previous behavior even with `--ntasks > 1`. Select `srun` only when the user wants one payload execution per task and policy permits it. Never invent or pass raw `srun` flags; `--mpi` and `--distribution` accept only policy-approved values. Host `srun` starts each task before it enters host, venv, or Apptainer runtime. Treat Apptainer MPI compatibility as operator-validated cluster/image configuration. Each srun rank writes artifacts below `ranks/$SLURM_PROCID`; rank logs may interleave.

Optionally select one policy-defined runtime alias:

```bash
slurm-agent submit ... --apptainer-image pytorch
slurm-agent submit ... --venv project-a
```

The options are mutually exclusive. Never pass a raw path, image URI, bind mount, environment override, or runtime command. Policy maps the alias to a fixed path. By default an Apptainer alias is required, and a trusted CLI-generated runner forces the uploaded payload to execute inside that image with a clean environment, read-only workspace, and only that job's artifact directory writable. Do not add Apptainer commands to the payload merely to recreate this wrapper.

List and select only operator-approved environment module aliases:

```bash
slurm-agent modules
slurm-agent submit ... --module gcc --module cuda jobs/build.sh
```

Repeat `--module` in dependency/load order. Never pass a raw module name. Modules can be combined with host or virtualenv execution, but not with `--apptainer-image`. Modulefiles and the configured `modulecmd` executable are operator-trusted cluster configuration.
