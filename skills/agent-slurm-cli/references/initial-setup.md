# Initial Setup and Readiness

Use this workflow when the user is configuring Slurm Agent for the first time or when operational commands report incomplete configuration. Keep setup interactive: ask only for missing information, explain why it is needed, and distinguish values supplied by the user from facts returned by discovery.

## 1. Collect configuration inputs

Collect these non-secret values from the user or operator:

- SSH login hostname, port, and account name.
- The operator-approved pinned `slurm-agent` version, when version compliance must be verified rather than merely reported.
- Authentication method: private key, SSH password, PAM keyboard-interactive password, or manual keyboard-interactive. For a private key, ask only for its absolute local path. For stored password authentication, ask the user to place the password in the trusted runtime or secret manager.
- Host verification method: an absolute local `known_hosts` path or an operator-verified `SHA256:...` host-key fingerprint. Never invent or accept an unverified fingerprint merely to make connection setup pass.
- A remote workspace absolute path shared at the same path by the login node and every eligible compute node.
- Optional dedicated SFTP hostname, port, user, and verification information when transfers use a different endpoint. It must expose the same remote workspace path.
- Absolute local paths for generated job scripts, downloaded artifacts, policy, and optional audit log.
- Remote executable paths for Apptainer, `srun`, and `modulecmd` when cluster defaults are not correct.
- Optional image and virtualenv discovery directories when these are outside the remote workspace.
- The intended workload: partitions, accounts or QOS, CPU/memory/time bounds, GPU types and counts, arrays, dependencies, launchers, MPI modes, modules, runtime images or virtualenvs, signals, inputs, logs, and artifact limits.

During setup, do not request private-key content, password values, OTPs, recovery codes, or other credentials. Manual session challenges are handled later through the connection workflow. Do not inspect an existing credential-bearing `.env` merely to summarize it. If secrets are already managed outside the Agent, record only that the required variable is supplied.

## 2. Prepare the trusted `.env`

`slurm-agent` reads environment variables; it does not locate or load a `.env` file itself. The user, service manager, container runtime, or other trusted launcher must load the file before invoking the installed executable. Production job operations use the pinned, installed `slurm-agent` executable.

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
# SLURM_SSH_AUTH_MODE=keyboard-interactive-manual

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
# Required for optional image/venv preparation; venv creation needs venv/ensurepip.
# SLURM_REMOTE_PYTHON_PATH=/usr/bin/python3
# Optional colon-separated discovery roots; each defaults to SLURM_REMOTE_WORKSPACE.
# SLURM_DISCOVERY_IMAGE_ROOTS=<image-directory>:<another-image-directory>
# SLURM_DISCOVERY_VIRTUALENV_ROOTS=<venv-directory>:<conda-envs-directory>

# Configure these only for a distinct transfer endpoint.
# SLURM_SFTP_HOST=<transfer-host>
# SLURM_SFTP_PORT=22
# SLURM_SFTP_USER=<transfer-account>
# SLURM_SFTP_KNOWN_HOSTS=<absolute-local-known-hosts-path>
# SLURM_SFTP_HOST_FINGERPRINT=SHA256:<operator-verified-fingerprint>
```

`SLURM_SSH_PORT` defaults to `22`. The three remote executable paths also have conventional defaults, but state them explicitly when the cluster differs. `SLURM_POLICY_PATH` defaults to `./slurm-agent-policy.yaml`; prefer an explicit protected absolute path for a managed installation. `SLURM_LOCAL_JOB_WORKSPACE` is needed for generated scripts and staged inputs, and `SLURM_LOCAL_ARTIFACTS` is needed for downloads.

Choose one authentication mode. Automatic modes use exactly one of `SLURM_SSH_KEY_PATH` and `SLURM_SSH_PASSWORD`. Password authentication defaults to the SSH `password` method; use `SLURM_SSH_PASSWORD_AUTH_METHOD=keyboard-interactive` for the supported single hidden PAM password prompt. For manual prompts, use `SLURM_SSH_AUTH_MODE=keyboard-interactive-manual` without key, password, password-method, or push-auth settings, then follow [connection-and-discovery.md](connection-and-discovery.md). When automatic out-of-band push approval is required, configure `SLURM_SSH_PUSH_AUTH=true` and a bounded `SLURM_SSH_AUTH_TIMEOUT_MS` in the trusted environment.

| Login scenario | Configuration |
|---|---|
| Private key | `SLURM_SSH_KEY_PATH` |
| Standard password | `SLURM_SSH_PASSWORD` |
| Single hidden PAM password prompt | Password plus `SLURM_SSH_PASSWORD_AUTH_METHOD=keyboard-interactive` |
| Key or standard password followed by automatic push | Selected method plus `SLURM_SSH_PUSH_AUTH=true` |
| PAM password followed by automatic push | PAM settings plus `SLURM_SSH_PUSH_AUTH=true` |
| Menus, OTP or a sequence of prompts | `SLURM_SSH_AUTH_MODE=keyboard-interactive-manual`, then the session challenge flow |

Automatic push requires the server to initiate approval without another prompt. Use manual mode when the server asks the user to choose a method or supply an OTP. WebAuthn/FIDO interaction, SSH certificates and encrypted keys requiring an interactive passphrase are unsupported.

Authentication timeout is 600000 ms in manual mode, 120000 ms with automatic push, otherwise the command timeout. `SLURM_SSH_AUTH_TIMEOUT_MS` accepts 1000–600000 ms. `SLURM_COMMAND_TIMEOUT_MS` defaults to 30000 ms and accepts the same range.

Host verification is mandatory. A known-hosts file needs a plain hostname entry, or `[host]:port` for a non-default port; hashed and wildcard entries are unsupported. Obtain fingerprints through a trusted operator channel. A separate SFTP endpoint inherits the SSH authentication method; host, port and user default individually to SSH settings. Its host key must be covered by `SLURM_SFTP_KNOWN_HOSTS` (defaulting to the SSH file) or its own fingerprint. The SSH fingerprint is inherited only for the same host and port.

Before continuing, confirm that local paths are absolute, required directories exist and are writable by the CLI account, credential and host-verification files are readable by that account, and the `.env` loader actually exports the variables into the `slurm-agent` process. Report missing variable names, never their secret values.

## 3. Discover resources and prepare policy

Once the pre-policy environment is loaded, inspect the installed binary and the core SSH-visible inventory:

```bash
slurm-agent --version
slurm-agent discover cluster
slurm-agent discover associations
slurm-agent discover runtimes
```

Run module discovery only when the user intends to allow environment modules and the configured `modulecmd` executable is available:

```bash
slurm-agent discover modules
```

When preparing MPI, image or Python environment aliases, run the corresponding inventory commands:

```bash
slurm-agent discover mpi
slurm-agent discover images
slurm-agent discover virtualenvs
```

Image and virtualenv searches default to the remote workspace; use operator-supplied `SLURM_DISCOVERY_IMAGE_ROOTS` and `SLURM_DISCOVERY_VIRTUALENV_ROOTS` for other directories. Preserve the search scope, completeness and warnings. Use only `policy_compatible_modes` as MPI policy candidates, not every reported plugin.

Discovery does not load `SLURM_POLICY_PATH`, so the policy file may still be absent. It does require complete SSH authentication, host verification, remote workspace, and configured runtime executable paths. Preserve warnings from unavailable accounting or reservation data.

Use [policy configuration](policy-configuration.md) to prepare YAML from these results and the user's workload requirements. It covers required fields, optional limits, aliases, runtime recipes and file-change authorization. Do not assume every visible resource may be allowlisted.

## 4. Prepare and verify runtimes

Runtime environments may be prepared by the operator, or through user-requested `image pull ALIAS` / `venv create ALIAS` using preconfigured policy recipes. Read [runtime-preparation.md](runtime-preparation.md) for those operations. Add recipe and destination aliases before preparation; confirm the resulting paths before submitting jobs:

- `SLURM_REMOTE_APPTAINER_PATH`, `SLURM_REMOTE_SRUN_PATH`, and `SLURM_REMOTE_MODULECMD_PATH` must be executable at the same absolute path on every relevant node when enabled.
- Each `allowed_apptainer_images` path must be a regular image file with the same content at the same absolute path on the login and eligible compute nodes.
- Each `allowed_virtualenvs` path must be a directory available at the same absolute path on those nodes and contain an executable `bin/python`.
- Approved modulefiles must be visible through the configured `modulecmd` environment on the relevant nodes.
- `SLURM_REMOTE_WORKSPACE` must be shared at the same absolute path so jobs can access their scripts, inputs, logs and artifacts.

`discover runtimes` checks the configured executables, `discover modules` lists available modules, and `discover images` / `discover virtualenvs` list runtime candidates in the configured directories. `discover mpi` reports available MPI modes and the configured Slurm default. These results describe the login node; compute-node access and application compatibility remain operator-confirmed or unverified. Do not bypass the CLI with raw SSH commands.

## 5. Check configuration completeness

There is no single `validate-config` command. Check readiness in layers and stop at the first failed prerequisite:

1. Run `slurm-agent --version` and report the installed version. Mark version compliance as directly validated only when it exactly matches an operator-approved expected version; otherwise mark the pin as unverified rather than claiming it is correct.
2. Run `slurm-agent discover runtimes` to validate environment loading, SSH authentication, host verification, connectivity, and configured runtime executable visibility.
3. Run the remaining discovery commands needed for policy planning and resolve unexpected warnings or missing inventory. Run `discover modules` only when modules are intended and `modulecmd` is available.
4. After the reviewed policy exists, run `slurm-agent policy` to load the policy and inspect its validated effective limits, defaults, allowlists, and aliases.
5. Run `slurm-agent cluster-info` to confirm policy-allowed partitions are visible. If modules are configured, run `slurm-agent modules` to inspect the approved aliases.
6. If a distinct SFTP endpoint is configured and the user authorizes the connection check, run `slurm-agent session open` and require `transfer_connection: ready`; this opens both command and transfer connections. If the session was newly created only for this check, close it afterward. Do not close a reused session unless the user requests closure.
7. Confirm locally that job and artifact directories are ready. Record discovery evidence for login-node image/environment candidates separately from operator confirmation of workspace writability, intended runtime contents and compute-node visibility. An authorized submission validates selected login-node paths again and is the CLI workflow that can exercise them on a compute node.

Do not submit a test job unless the user explicitly requests that state-changing check and supplies an approved workload. A successful login-node check cannot establish compute-node runtime visibility.

Finish with a per-prerequisite readiness report using four evidence states:

- `validated`: directly checked by a successful bounded CLI operation;
- `operator-confirmed`: attested by the user or HPC operator but not directly established by the CLI;
- `blocked`: a named setting, file, connection, policy field, or runtime prerequisite is missing or invalid;
- `unverified`: neither a direct check nor operator confirmation is available.

Report the overall setup as ready only when every required prerequisite is `validated` or `operator-confirmed` and none is `blocked` or `unverified`. Preserve the evidence label so operator-confirmed paths are never presented as CLI-validated.

List concrete missing setting names and next actions without printing credentials, trusted environment values, or secret-bearing file contents.
