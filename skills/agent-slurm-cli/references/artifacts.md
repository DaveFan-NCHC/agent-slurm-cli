# Artifacts

Submission exports the job-specific `SLURM_AGENT_ARTIFACT_DIR` into the payload. Under the srun launcher, it is rank-specific. A job script must place downloadable files beneath this directory:

```bash
artifact_dir="$SLURM_AGENT_ARTIFACT_DIR"
mkdir -p "$artifact_dir/results"
cp model.bin "$artifact_dir/results/model.bin"
```

Download one artifact with a safe path relative to that job directory:

```bash
slurm-agent artifacts 12345
slurm-agent artifact 12345 --path results/model.bin
slurm-agent artifacts 12345 --download
slurm-agent artifacts 12345 --download --prefix airfoil_unsteady/VTK
```

Use `artifacts` to discover downloadable regular files for that explicit owned job. It returns only safe relative paths and byte sizes, bounded by policy; it does not list symlinks or arbitrary remote directories. Use `artifact --path` when the user requests one file, `artifacts --download` when the user requests all artifacts as a `tar.gz`, or add `--prefix RELATIVE_DIRECTORY` to bundle one real contained subdirectory.

On success, read `artifact.local_path` from stdout JSON. The destination is derived as:

```text
SLURM_LOCAL_ARTIFACTS/<job-id>/<relative-artifact-path>
```

Do not add an output-path flag. Downloads are limited by policy and verified with SHA-256. Existing local files are preserved unless the user requests replacement with `--force`. Only regular files can be replaced, and the old file remains intact until the new download passes verification.

`artifacts --download` saves a `tar.gz` below `SLURM_LOCAL_ARTIFACTS/<job-id>`; read its destination from `bundle.local_path`. Whole-job bundles use `artifacts.tar.gz`. A prefix bundle preserves the selected prefix inside the archive. Bundles contain regular files only, exclude linked paths and other filesystems, and are bounded by `max_artifact_bytes` and the transfer timeout. If a separate SFTP endpoint is configured, it must expose the same remote workspace path.
