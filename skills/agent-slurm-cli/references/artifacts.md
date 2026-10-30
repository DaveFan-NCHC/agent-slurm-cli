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

Do not add an output-path flag. The CLI verifies job ownership, remote and local containment, regular-file type, transfer timeout, `max_artifact_bytes`, and remote/local SHA-256 agreement. It refuses to overwrite an existing local file by default. Use `--force` only when the user explicitly requests replacement or retry of that destination; it atomically replaces only an existing regular file after the new download passes checksum verification. It never replaces a directory, symlink, or special file.

`artifacts --download` creates a size-capped temporary archive in the controlled remote workspace, transfers it through the configured SFTP connection, removes the remote temporary file in a `finally` cleanup, and writes a CLI-derived name below `SLURM_LOCAL_ARTIFACTS/<job-id>`. A whole-job bundle uses `artifacts.tar.gz`; a prefix bundle uses a collision-resistant name reported in `bundle.local_path` and preserves the prefix inside the archive. A dedicated SFTP endpoint is used when configured and must expose the same remote workspace path. The command packages only safe regular-file paths, does not cross filesystems or follow symlinks, and applies checksum, `max_artifact_bytes`, timeout, containment, and explicit-overwrite controls. Neither download mode is a general filesystem browser.
