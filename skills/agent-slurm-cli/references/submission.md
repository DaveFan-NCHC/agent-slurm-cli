# Job Submission

The Agent may create a script below `SLURM_LOCAL_JOB_WORKSPACE`; pass its safe relative POSIX path as the first positional argument. The CLI validates and hashes it, then uploads it to a generated remote staging path. Do not use `..`, an absolute path, a symlink, or unexpected Slurm flags. Scripts must begin with a shebang and may not contain `#SBATCH` directives.

```bash
slurm-agent submit \
  -p <allowed-partition> \
  -N 1 \
  -n 4 \
  -c 2 \
  --mem 8G \
  -t 01:00:00 \
  -J example \
  --apptainer-image pytorch \
  jobs/example.sh --epochs 20
```

Defaults are one node, one task, one CPU per task, `1G`, and `01:00:00`. Resource values and the partition must remain within the configured policy. Record the returned `job_id`; use that ID, or an explicit array task ID such as `12345_7`, in later commands.

Stage bounded regular files with repeatable `--input` options before the script path:

```bash
slurm-agent submit ... --input config/run.yaml --input src/model.py jobs/train.sh
```

Stage a directory recursively with repeatable `--input-dir` options, which can be combined with `--input`:

```bash
slurm-agent submit ... --input-dir data --input config/run.yaml jobs/train.sh
```

Place `--input-dir` before the script path. The files retain their workspace-relative paths, such as `$SLURM_AGENT_INPUT_DIR/data/nested/sample.bin`. Empty directories are not staged, and a directory with no regular files is rejected. Every expanded file shares the `max_input_files`, `max_input_file_bytes`, and `max_input_total_bytes` limits with single-file and artifact inputs. Overlapping paths, symlinks, hard links, special files, and unsafe path names are rejected. Directory traversal is bounded.

Inputs must be safe relative paths below `SLURM_LOCAL_JOB_WORKSPACE`; never use absolute paths, traversal, symlinks, hard links, or special files. The payload reads `SLURM_AGENT_INPUT_DIR`. Apptainer receives `/inputs` read-only, while host/venv inputs are not protected from modification by the payload. Arrays share one bundle. Use the returned count/bytes/manifest hash for reporting; do not print input contents. If staging fails, do not retry `sbatch` manually or use another transfer mechanism.

Submit an array only with bounded indexes and explicit concurrency when policy requires it:

```bash
slurm-agent submit ... --array '0-99%10'
```

The task count and concurrency must fit `max_array_tasks` and `max_array_concurrency`. Each task receives `SLURM_ARRAY_TASK_ID`. Use `12345_7` for per-task status, usage, wait, logs, artifact, or cancellation. Cancelling the parent ID cancels the entire owned array, so do that only when the user explicitly requests the whole array.

Submit dependencies only with policy-approved AND conditions on owned jobs:

```bash
slurm-agent submit ... --dependency afterok:12345
slurm-agent submit ... --dependency afterok:12345:12346,afternotok:12347
```

Do not invent or broaden dependency references. OR conditions, offsets, cross-user jobs, disallowed types, and reference counts above policy are unavailable. Use `aftercorr` only for a new array submission, and use `singleton` only with an explicit `--job-name`.

Reuse an owned upstream artifact as a downstream input without guessing remote workspace paths:

```bash
slurm-agent submit ... \
  --dependency afterok:12345 \
  --artifact-input 12345:results/model.bin:models/model.bin \
  jobs/evaluate.sh
```

The repeatable format is `JOB_ID:SOURCE_PATH[:DESTINATION_PATH]`; an omitted destination defaults to the source path. If the source path is unknown, use `artifacts JOB_ID` to list the owned job's safe relative paths first. The downstream script reads the result below `SLURM_AGENT_INPUT_DIR`, such as `$SLURM_AGENT_INPUT_DIR/models/model.bin`. Never use or construct `/workspace/.slurm-agent` paths. Artifact inputs do not add dependencies implicitly, so pair a running producer with an explicit `afterok` dependency unless the user requires different failure semantics. Use an explicit array task ID such as `12345_7` for one task's artifact. The CLI verifies ownership and safe paths at submission, then the trusted runner copies a regular non-symlink source at job start and enforces the shared `max_input_*` limits before starting the payload. Report the returned artifact-input file and job counts; do not claim that content was staged successfully until the downstream job starts.

Use only policy-defined aliases for scheduler-specific account, QOS, node constraint, included/excluded node-list, and reservation selection:

```bash
slurm-agent submit ... --account research --qos standard --constraint modern-cpu --nodelist gpu-a --exclude maintenance --reservation workshop
```

Never pass raw scheduler values; the CLI resolves aliases through `allowed_accounts`, `allowed_qos`, `allowed_constraints`, `allowed_nodelists`, `allowed_exclude_nodelists`, and `allowed_reservations`.

Do not automatically retry an ambiguous failed submission, because the first submission might have reached Slurm. Inspect `list` once and ask for direction if the outcome cannot be established.
