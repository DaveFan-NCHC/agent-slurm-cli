# Initial Setup and Readiness

Use this workflow when the user is configuring Slurm Agent for the first time or when operational commands report incomplete configuration. Keep setup interactive: ask only for missing information, explain why it is needed, and distinguish values supplied by the user from facts returned by discovery.

## 1. Collect configuration inputs

Collect these non-secret values from the user or operator:

- SSH login hostname, port, and account name.
- Authentication method: private key, SSH password, or PAM keyboard-interactive password. For a private key, ask only for its absolute local path. For password authentication, ask the user to place the password in the trusted runtime or secret manager; never ask them to paste it into the conversation.
- Host verification method: an absolute local `known_hosts` path or an operator-verified `SHA256:...` host-key fingerprint. Never invent or accept an unverified fingerprint merely to make connection setup pass.
- A remote workspace absolute path shared at the same path by the login node and every eligible compute node.
- Optional dedicated SFTP hostname, port, user, and verification information when transfers use a different endpoint. It must expose the same remote workspace path.
- Absolute local paths for generated job scripts, downloaded artifacts, policy, and optional audit log.
- Remote executable paths for Apptainer, `srun`, and `modulecmd` when cluster defaults are not correct.
- The intended workload: partitions, accounts or QOS, CPU/memory/time bounds, GPU types and counts, arrays, dependencies, launchers, MPI modes, modules, runtime images or virtualenvs, signals, inputs, logs, and artifact limits.

Do not request private-key content, password values, OTPs, recovery codes, or other credentials. Do not inspect an existing credential-bearing `.env` merely to summarize it. If secrets are already managed outside the Agent, record only that the required variable is supplied.

## 2. Prepare the trusted `.env`

`slurm-agent` reads `process.env`; it does not locate or load a `.env` file itself. The user, service manager, container runtime, or other trusted launcher must load the file before invoking the installed executable. Do not use `npm`, `npx`, or `node` as the production launcher.

When the user asks for a new `.env`, prepare a template at the exact local path they authorize. Do not overwrite an existing file or insert real secrets without explicit authorization. Keep it outside version control, restrict it to the owning user, and do not print its contents after secrets are present.

Use the following as a template, replacing every placeholder and omitting unused optional settings:

```dotenv
SLURM_SSH_HOST=<login-host>
SLURM_SSH_PORT=22
SLURM_SSH_USER=<cluster-account>

# Choose exactly one authentication method.
SLURM_SSH_KEY_PATH=<absolute-local-private-key-path>
# SLURM_SSH_PASSWORD=<inject-through-trusted-secret-management>
# SLURM_SSH_PASSWORD_AUTH_METHOD=password
# SLURM_SSH_PUSH_AUTH=false

# Choose at least one host-verification method.
SLURM_SSH_KNOWN_HOSTS=<absolute-local-known-hosts-path>
# SLURM_SSH_HOST_FINGERPRINT=SHA256:<operator-verified-fingerprint>

SLURM_REMOTE_WORKSPACE=<shared-remote-absolute-path>
SLURM_LOCAL_JOB_WORKSPACE=<absolute-local-job-workspace>
SLURM_LOCAL_ARTIFACTS=<absolute-local-artifact-directory>
SLURM_POLICY_PATH=<absolute-local-policy-yaml>
# SLURM_AUDIT_LOG=<absolute-local-audit-jsonl>

SLURM_REMOTE_APPTAINER_PATH=/usr/bin/apptainer
SLURM_REMOTE_SRUN_PATH=/usr/bin/srun
SLURM_REMOTE_MODULECMD_PATH=/usr/bin/modulecmd

# Configure these only for a distinct transfer endpoint.
# SLURM_SFTP_HOST=<transfer-host>
# SLURM_SFTP_PORT=22
# SLURM_SFTP_USER=<transfer-account>
# SLURM_SFTP_KNOWN_HOSTS=<absolute-local-known-hosts-path>
# SLURM_SFTP_HOST_FINGERPRINT=SHA256:<operator-verified-fingerprint>
```

`SLURM_SSH_PORT` defaults to `22`. The three remote executable paths also have conventional defaults, but state them explicitly when the cluster differs. `SLURM_POLICY_PATH` defaults to `./slurm-agent-policy.yaml`; prefer an explicit protected absolute path for a managed installation. `SLURM_LOCAL_JOB_WORKSPACE` is needed for generated scripts and staged inputs, and `SLURM_LOCAL_ARTIFACTS` is needed for downloads.

Choose exactly one of `SLURM_SSH_KEY_PATH` and `SLURM_SSH_PASSWORD`. Password authentication defaults to the SSH `password` method; use `SLURM_SSH_PASSWORD_AUTH_METHOD=keyboard-interactive` only for the supported single hidden PAM password prompt. Dynamic OTP entry is unsupported. When automatic out-of-band push approval is required, configure `SLURM_SSH_PUSH_AUTH=true` and a bounded `SLURM_SSH_AUTH_TIMEOUT_MS` in the trusted environment.

Before continuing, confirm that local paths are absolute, required directories exist and are writable by the CLI account, credential and host-verification files are readable by that account, and the `.env` loader actually exports the variables into the `slurm-agent` process. Report missing variable names, never their secret values.

## 3. Discover resources and prepare policy

Once the pre-policy environment is loaded, inspect the installed binary and SSH-visible inventory:

```bash
slurm-agent --version
slurm-agent discover cluster
slurm-agent discover associations
slurm-agent discover modules
slurm-agent discover runtimes
```

Discovery does not load `SLURM_POLICY_PATH`, so the policy file may still be absent. It does require complete SSH authentication, host verification, remote workspace, and configured runtime executable paths. Preserve warnings from unavailable accounting or reservation data.

Use the structured results together with the user's workload requirements to propose conservative policy YAML:

- Map only intended partitions and scheduler aliases returned by discovery and confirmed by the user.
- Bound nodes, tasks, CPUs, memory, time, GPUs, arrays, dependencies, waiting, history, logs, inputs, scripts, and artifacts to the requested operational need.
- Enable `srun`, MPI modes, distributions, exclusive nodes, signals, GRES, modules, accounts, QOS, constraints, node lists, and reservations only when required and supported.
- Map agent-visible aliases to operator-controlled Apptainer images, virtualenvs, modules, GRES, and scheduler values; never expose arbitrary raw values to callers.
- Decide whether `require_apptainer_for_generated_scripts` remains enabled. Host or virtualenv execution is not a security sandbox.

Discovery inventory is evidence, not authorization. Do not assume every visible resource may be allowlisted. The CLI has no policy-draft or policy-mutation command: present the draft for review, and write or replace `SLURM_POLICY_PATH` only when the user separately authorizes that exact local administrative change. Unknown policy keys fail closed.

## 4. Prepare and verify runtimes

The user or HPC operator must install and prepare runtime environments before their aliases are added to policy:

- `SLURM_REMOTE_APPTAINER_PATH`, `SLURM_REMOTE_SRUN_PATH`, and `SLURM_REMOTE_MODULECMD_PATH` must be executable at the same absolute path on every relevant node when enabled.
- Each `allowed_apptainer_images` path must be a regular image file with the same content at the same absolute path on the login and eligible compute nodes.
- Each `allowed_virtualenvs` path must be a directory available at the same absolute path on those nodes and contain an executable `bin/python`.
- Approved modulefiles must be visible through the configured `modulecmd` environment on the relevant nodes.
- `SLURM_REMOTE_WORKSPACE` must be shared at the same absolute path because the login node and compute nodes both use staged submissions, logs, and artifacts.

`slurm-agent discover runtimes` checks the configured Apptainer, `srun`, and `modulecmd` executables as seen from the login node. `discover modules` lists the live login-node module catalog. Neither command discovers arbitrary image or virtualenv paths, and the CLI cannot prove compute-node mount visibility before a job runs. Keep those items marked as operator-confirmed or unverified; do not bypass the boundary with raw SSH commands.

## 5. Check configuration completeness

There is no single `validate-config` command. Check readiness in layers and stop at the first failed prerequisite:

1. Run `slurm-agent --version` to confirm the pinned executable is installed.
2. Run `slurm-agent discover runtimes` to validate environment loading, SSH authentication, host verification, connectivity, and configured runtime executable visibility.
3. Run the remaining discovery commands needed for policy planning and resolve unexpected warnings or missing inventory.
4. After the reviewed policy exists, run `slurm-agent policy` to load the policy and inspect its validated effective limits, defaults, allowlists, and aliases.
5. Run `slurm-agent cluster-info` to confirm policy-allowed partitions are visible. If modules are configured, run `slurm-agent modules` to inspect the approved aliases.
6. Confirm locally that job and artifact directories are ready, and obtain operator confirmation that the remote workspace, images, virtualenvs, executables, and modulefiles are visible from eligible compute nodes.

Do not submit a test job unless the user explicitly requests that state-changing check and supplies an approved workload. A successful login-node check cannot establish compute-node runtime visibility.

Finish with a readiness report using three states:

- `ready`: directly validated by a successful bounded CLI check;
- `blocked`: a named setting, file, connection, policy field, or runtime prerequisite is missing or invalid;
- `unverified`: the CLI cannot establish it without operator confirmation or an authorized compute job.

List concrete missing setting names and next actions without printing credentials, trusted environment values, or secret-bearing file contents.
