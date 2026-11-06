# Runtime preparation

Use these commands when the user requests a runtime to be prepared on the HPC login node:

```bash
slurm-agent image pull IMAGE_ALIAS
slurm-agent venv create VENV_ALIAS
```

Inspect `slurm-agent policy` first when aliases and recipes are not already known. `allowed_image_sources` maps image aliases to tagged or digest-pinned `docker://`/`oras://` references, with destination paths from `allowed_apptainer_images`. `allowed_virtualenv_packages` maps virtualenv aliases to explicit `name==version` pins, with destinations from `allowed_virtualenvs`. An empty package list creates Python and pip only. Both `max_runtime_bytes` and `max_runtime_files` must be nonzero. Missing recipes or zero limits deny the operation before any remote command.

The trusted `SLURM_REMOTE_PYTHON_PATH` (default `/usr/bin/python3`, Python 3.8+) runs preparation; venv creation needs `venv` and `ensurepip`. Pulling images also needs the configured Apptainer executable. Registry authentication must already be configured remotely. Downloads use login-node network access and the configured command timeout, which operators can raise to at most 600000 ms. Do not supply registry credentials, raw URIs, package lists, paths, custom pip flags or shell commands through the CLI.

Virtualenv restoration means recreating the environment from policy pins, not downloading or relocating an existing directory/archive. Installation uses isolated pip with PyPI and wheels only; system pip configuration can still apply. Dependency versions are resolved unless also pinned. Package installation is a host operation, not a container sandbox.

Existing runtime destinations are never overwritten, including dangling symlinks. `RUNTIME_ALREADY_EXISTS` requires inspecting the existing result or using an operator-configured new alias/path; there is no `--force`. Failed preparation removes its new staging area where possible. Do not automatically retry after a lost SSH response, since publication may already have completed.

Successful results include paths, byte/entry counts, the requested recipe and login-node scope; images also include SHA-256. A venv's configured path is a symlink to a permanent private sibling environment. Keep the symlink and its `resolved_path` in place: installed scripts refer to that physical path. Completion limits describe installed contents and exclude the shared base Python; they are not temporary-disk quotas. Compute-node visibility, MPI ABI and application compatibility remain unverified.

These commands do not modify policy or trusted environment files. A user request to execute an existing recipe authorizes that operation; do not require another confirmation when the target and recipe are already clear.
