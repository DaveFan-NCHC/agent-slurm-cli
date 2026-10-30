# Connection and Discovery

For first-time `.env`, policy, and runtime configuration, read [initial-setup.md](initial-setup.md) before using this reference. Do not read or print credential files during ordinary operation. If configuration is missing, report the named missing setting without inventing a value.

## Persistent connection

Ordinary commands work without a persistent session and retain their one-shot SSH behavior. When the user requests a persistent connection, or repeated push approvals would interrupt a multi-step workflow, open the configured connection explicitly:

```bash
slurm-agent session open
slurm-agent session status
```

`session open` is idempotent. A response with `state: ready` and `reused: true` means the existing connection was retained. Subsequent ordinary commands automatically prefer that session; do not pass or invent a session identifier. If the session is absent or expires before dispatch, the CLI safely uses its normal one-shot connection.

Close it when the user requests closure. Otherwise allow the configured idle or maximum lifetime to expire it:

```bash
slurm-agent session close
```

Do not retry a command automatically after `SESSION_LOST`; the remote operation may already have started. Dynamic OTP entry remains unsupported until the CLI reports a dedicated interactive authentication state.

## Bootstrap discovery

Before a policy exists, or when the user asks for help revising it, inspect the SSH-visible HPC environment through:

```bash
slurm-agent discover cluster
slurm-agent discover modules
slurm-agent discover associations
slurm-agent discover runtimes
```

These commands do not load or apply operational policy. Use their structured inventory together with the user's intended workload to propose policy YAML. Do not claim that discovery grants permission to use a resource, and do not write or replace the protected policy file unless the user separately authorizes that local administrative change. `associations` may return warnings when accounting or reservation data is unavailable; preserve those uncertainties rather than inventing values. The CLI intentionally has no automatic policy-draft command.

## Remote path visibility

`SLURM_REMOTE_WORKSPACE` must be a shared filesystem mounted at the same absolute path on the login node and all eligible compute nodes. Its `.slurm-agent/submissions`, logs, and artifacts are consumed on both sides.

Policy-mapped Apptainer images and virtual environments must also be available with the same content at the same absolute path on the login and compute nodes. Shared storage is preferred, although identical per-node copies work. `SLURM_REMOTE_APPTAINER_PATH`, `SLURM_REMOTE_SRUN_PATH`, and `SLURM_REMOTE_MODULECMD_PATH` may be node-local, but each enabled executable must exist at that same path on every relevant node; approved modulefiles must also be visible there.

The CLI validates these paths only on the login node. If submission succeeds but the runner, image, virtual environment, log, or artifact path is missing when the job starts, report a likely compute-node mount/path mismatch to the operator; do not bypass the policy with another raw path.

Local CLI paths—including `SLURM_LOCAL_JOB_WORKSPACE`, `SLURM_LOCAL_ARTIFACTS`, SSH key/known-hosts files, policy, and audit log—do not need to be mounted on Slurm nodes.
