# Runtime Preparation

Prepare a new runtime using an existing, approved policy recipe. Read [policy configuration](policy-configuration.md) when recipes or destinations still need to be proposed.

## Prerequisites

- A matching destination and recipe alias: `allowed_apptainer_images` plus `allowed_image_sources`, or `allowed_virtualenvs` plus `allowed_virtualenv_packages`.
- Positive `max_runtime_bytes` and `max_runtime_files`.
- Remote Python 3.8+ at `SLURM_REMOTE_PYTHON_PATH`; venv creation also needs `venv` and `ensurepip`.
- For images, a usable Apptainer executable and any required registry authentication already configured for the remote account.
- Login-node network access and enough disk space for both preparation and the completed runtime.

Preparation uses `SLURM_COMMAND_TIMEOUT_MS`, which an operator may raise to at most 600000 ms. Package recipes require available wheels; source builds, caller-provided URLs, credentials and custom installer flags are unavailable. Dependencies may resolve to newer versions unless also pinned.

## Prepare and use the runtime

1. Inspect `slurm-agent policy` when the approved aliases and recipes are unknown.
2. Run the command requested by the user:

```bash
slurm-agent image pull python
slurm-agent venv create analysis
```

3. Read the `runtime` object in the successful response:

| Field | Meaning |
|---|---|
| `kind`, `alias` | Prepared image or virtualenv and its approved alias |
| `configured_path` | Destination selected by policy |
| `bytes`, `files` | Completed size and entry count |
| `source`, `sha256` | Image source and checksum, for images |
| `requested_packages` | Requested package pins, for virtualenvs |
| `scope` | `login_node`; compute-node readiness still needs verification |

4. Use the alias in a submission:

```bash
slurm-agent submit -p dev --apptainer-image python jobs/example.sh
slurm-agent submit -p dev --venv analysis jobs/example.sh
```

The virtualenv example requires policy to permit non-Apptainer execution. An existing HPC environment needs only an `allowed_virtualenvs` alias; submission reuses it. Recreating an environment means creating one from package pins at a new destination.

## Existing destinations and failures

Existing destinations are never overwritten, and there is no `--force`. For `RUNTIME_ALREADY_EXISTS`, use the existing runtime or an operator-configured new alias/path. Do not repeat preparation automatically after a lost response; the first operation may have completed.

Limits apply to the completed runtime, so preparation may need more temporary disk space. Success confirms the login-node result; compute-node visibility, MPI compatibility and application behavior remain to be checked.

These commands use the existing policy and environment. A clear user request to execute an existing recipe authorizes that operation without an extra confirmation.
