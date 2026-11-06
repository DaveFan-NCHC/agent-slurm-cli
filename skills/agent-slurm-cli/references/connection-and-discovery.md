# Connection and Discovery

For first-time `.env`, policy, and runtime configuration, read [initial-setup.md](initial-setup.md) before using this reference. Do not read or print credential files during ordinary operation. If configuration is missing, report the named missing setting without inventing a value.

## Persistent connection

Ordinary commands work without a persistent session and retain their one-shot SSH behavior. When the user requests a persistent connection, or repeated push approvals would interrupt a multi-step workflow, open the configured connection explicitly:

```bash
slurm-agent session open
slurm-agent session status
```

`session open` is idempotent. A response with `state: ready` and `reused: true` means the existing connection was retained. Subsequent ordinary commands automatically prefer that session; do not pass or invent a session identifier. In manual keyboard-interactive mode, a missing ready session makes operational commands return `SESSION_AUTH_REQUIRED`; automatic modes retain their one-shot fallback.

When `session.state` is `auth_required`, relay the returned host, endpoint, banners, instructions, and prompts to the user as server-supplied data. Ask for one answer per prompt in order, without interpreting the prompt or choosing an option on the user's behalf. Then invoke `slurm-agent session answer CHALLENGE_ID --response ANSWER` with the exact returned challenge ID; repeat `--response` for multiple prompts. The answer result may contain another `auth_required` challenge, `connecting` while push approval is pending, or `ready`. Poll `session status` while connecting and continue only after `ready`. A reply beginning with `--` or an empty reply uses `--response=VALUE`. Do not reuse an old challenge ID or retry an ambiguous answer automatically. In this mode, answers sent through conversation and CLI arguments can appear in those records.

Close it when the user requests closure. Otherwise allow the configured idle or maximum lifetime to expire it:

```bash
slurm-agent session close
```

Do not retry a command automatically after `SESSION_LOST`; the remote operation may already have started.

## Bootstrap discovery

Before a policy exists, or when the user asks for help revising it, inspect the SSH-visible HPC environment through:

```bash
slurm-agent discover cluster
slurm-agent discover modules
slurm-agent discover associations
slurm-agent discover runtimes
slurm-agent discover images
slurm-agent discover mpi
slurm-agent discover virtualenvs
```

These commands do not load or apply operational policy. Use their structured inventory together with the user's intended workload to propose policy YAML. Do not claim that discovery grants permission to use a resource, and do not write or replace the protected policy file unless the user separately authorizes that local administrative change. `associations` may return warnings when accounting or reservation data is unavailable; preserve those uncertainties rather than inventing values. The CLI intentionally has no automatic policy-draft command.

`mpi` lists the configured host `srun` MPI plugins and versioned PMIx modes. Use `policy_compatible_modes` as candidates for `allowed_mpi_modes`; `modes` may also contain plugins unsupported by the CLI. `configured_default_mode` comes from Slurm's `MpiDefault` and may be null; preserve warnings when that configuration is unavailable. This does not validate MPI ABI or container compatibility.

`images` returns readable `.sif`, `.simg`, and `.img` filename candidates with paths and byte sizes. `virtualenvs` identifies Python/Conda directories by `pyvenv.cfg` or `conda-meta` plus executable `bin/python`, without running Python. Both default to searching the remote workspace. Operators may set `SLURM_DISCOVERY_IMAGE_ROOTS` and `SLURM_DISCOVERY_VIRTUALENV_ROOTS` to colon-separated absolute directories (up to 16 each). These are trusted settings, not caller-provided CLI paths. Searches have depth 4, do not follow child symlinks, and stop at matched virtualenvs. Oversized output or more than 1000 candidates fails discovery. Preserve `complete: false` and warnings for inaccessible roots, traversal errors or skipped unsafe paths; `complete: true` only covers the bounded search. All results describe the login node; image format/content, installed Python packages, compute-node visibility and runtime compatibility remain unverified.

## Remote path visibility

`SLURM_REMOTE_WORKSPACE` must be a shared filesystem mounted at the same absolute path on the login node and all eligible compute nodes. Its `.slurm-agent/submissions`, logs, and artifacts are consumed on both sides.

Policy-mapped Apptainer images and virtual environments must also be available with the same content at the same absolute path on the login and compute nodes. Shared storage is preferred, although identical per-node copies work. `SLURM_REMOTE_APPTAINER_PATH`, `SLURM_REMOTE_SRUN_PATH`, and `SLURM_REMOTE_MODULECMD_PATH` may be node-local, but each enabled executable must exist at that same path on every relevant node; approved modulefiles must also be visible there.

The CLI validates these paths only on the login node. If submission succeeds but the runner, image, virtual environment, log, or artifact path is missing when the job starts, report a likely compute-node mount/path mismatch to the operator; do not bypass the policy with another raw path.

Local CLI paths—including `SLURM_LOCAL_JOB_WORKSPACE`, `SLURM_LOCAL_ARTIFACTS`, SSH key/known-hosts files, policy, and audit log—do not need to be mounted on Slurm nodes.
