# Artifacts

Use an owned job ID or an explicit array task ID such as `12345_7`. Read [submission](submission.md) when an artifact will become an input to a later job.

## Produce downloadable files

Write job outputs beneath `SLURM_AGENT_ARTIFACT_DIR`:

```bash
artifact_dir="$SLURM_AGENT_ARTIFACT_DIR"
mkdir -p "$artifact_dir/results"
cp model.bin "$artifact_dir/results/model.bin"
```

Each srun rank receives its own artifact directory. Listing the job shows rank prefixes such as `ranks/0/results/model.bin`.

## Choose a download

1. List files to obtain their safe relative paths:

```bash
slurm-agent artifacts 12345
```

Read `artifacts[].path` and `artifacts[].bytes` from the response. The listing contains regular files and is bounded by `max_artifact_files`.

2. Choose the requested scope:

| Command | Result |
|---|---|
| `artifact 12345 --path results/model.bin` | Download one file |
| `artifacts 12345 --download` | Download all eligible files as a `tar.gz` |
| `artifacts 12345 --download --prefix results` | Download one subdirectory as a `tar.gz`, preserving the prefix |

Prefix each command with `slurm-agent`. Paths must be relative to the job's artifact directory; absolute paths, traversal and linked paths are unavailable. `--prefix` requires `--download` and must identify a contained directory.

3. Read the destination from stdout JSON:

| Response object | Fields |
|---|---|
| `artifact` | `job_id`, `local_path`, `bytes`, `sha256`, `overwritten` |
| `bundle` | `job_id`, `local_path`, `format`, optional `prefix`, `bytes`, `sha256`, `overwritten` |

Single files are saved under `SLURM_LOCAL_ARTIFACTS/<job-id>/<relative-path>`. Whole-job bundles use `artifacts.tar.gz` below the job directory. Read a prefix bundle's filename from `bundle.local_path`. There is no output-path option.

## Limits and replacement

Downloads are bounded by `max_artifact_bytes` and the transfer timeout. Bundles include eligible regular files on the artifact directory's filesystem and may contain more files than the listing limit.

Existing files are preserved unless the user requests replacement:

```bash
slurm-agent artifact 12345 --path results/model.bin --force
slurm-agent artifacts 12345 --download --prefix results --force
```

Only regular files can be replaced. A failed checksum verification returns `ARTIFACT_CHECKSUM_MISMATCH` and preserves the previous destination. For `ARTIFACT_ALREADY_EXISTS`, obtain replacement intent before retrying with `--force`.

A separate SFTP endpoint must expose the same remote workspace path. Report the returned local destination, size and checksum; do not guess remote paths or use another transfer mechanism. See [responses and errors](responses-and-errors.md) for failures.
