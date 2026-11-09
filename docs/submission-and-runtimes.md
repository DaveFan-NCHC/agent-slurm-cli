# Submission and Runtime Internals

Source: `src/policy/script.ts`, `src/policy/input.ts`, `src/slurm/client.ts`, `src/slurm/runner.ts` and `src/runtime/`.

For commands, options and results, read [submission](../skills/agent-slurm-cli/references/submission.md), [resource selection](../skills/agent-slurm-cli/references/resources-and-runtimes.md) and [runtime preparation](../skills/agent-slurm-cli/references/runtime-preparation.md).

## Local preparation

The CLI validates resources and resolves aliases before reading the script. `prepareLocalScript` resolves the configured workspace, checks the candidate path and opens the target without following a final symlink. It checks the opened file through `/proc/self/fd` to confirm containment, requires a regular file, and enforces the byte limit before and after reading.

The script must be valid UTF-8, have a shebang, contain no NUL and contain no `#SBATCH` directives. Its contents and SHA-256 become a `PreparedScript`; resource directives come from validated options.

`prepareInputBundle` expands repeated file and directory inputs into a bounded set of regular files. It preserves workspace-relative paths, rejects symlinks, hard links, special files and destination collisions, and enforces per-file, count and total-byte limits. The prepared bundle includes content, a manifest and a manifest hash. Directory scans are bounded independently of returned file counts.

## Remote staging and submission

`SlurmClient.submit` performs ownership checks for referenced dependency and upstream-artifact jobs. It then resolves the remote workspace, selected runtime and enabled executables, checking their types, executability and safe export-path forms.

Remote layout:

```text
<workspace>/.slurm-agent/
  submissions/<uuid>/
    payload
    runner
    inputs/<workspace-relative-path>
    input-manifest.json          # when local inputs exist
    artifact-input-manifest      # when upstream artifacts are requested
  logs/<job-id>.out
  logs/<job-id>.err
  artifacts/<job-id>/
  bundles/                       # temporary artifact archives
```

The client creates and canonicalizes managed directories. It uploads payload, prepared inputs, manifests and the fixed runner before invoking `sbatch`. An upload failure prevents submission. The transport publishes uploads through temporary files and rename.

`sbatch` receives validated resource/scheduler arguments, managed log destinations, the runner path and script arguments. Its explicit export list contains controlled `SLURM_AGENT_*` settings rather than the entire login environment. The returned job identifier is parsed before producing the public response.

Job files remain in storage after submission. A lost response after `sbatch` is ambiguous: the CLI cannot infer that no job was created, and the agent workflow must inspect the queue before considering a retry.

## Upstream artifact inputs

Artifact references specify a source job, relative source and optional relative destination. Ownership is checked at submission, while file copying is deferred until the downstream runner starts. This allows a dependency chain to be submitted while its producer is still running.

The runner reads a fixed manifest, revalidates safe path forms and source regular-file identity, verifies destination containment, and applies input byte limits including previously staged local inputs. It copies through temporary files and compares byte counts before rename. Missing or oversized inputs fail before the payload runs.

Dependencies are a separate request field; artifact references do not add them implicitly. Array tasks share the submission input bundle. Apptainer mounts it read-only; host/virtualenv payloads have the same Unix identity as the staged files and can modify them.

## Task launchers

The trusted runner computes a job or explicit array-task artifact ID. In `single` mode it executes the payload once, even if the allocation requests multiple tasks.

In `srun` mode the outer runner constructs a fixed set of arguments from validated nodes, tasks, CPUs, optional tasks-per-node, GPUs-per-task, MPI and distribution settings. It invokes the operator-configured host srun executable with `exec`, preserving aggregate status and normal signal/cancellation propagation.

Each rank re-enters the runner in task mode and receives an artifact directory under `ranks/<SLURM_PROCID>`. Runtime entry happens per rank. All ranks share the job's Slurm stdout/stderr, so output may interleave. PMI/PMIx ABI and image integration remain operator validation responsibilities.

## Runtime entry and modules

For modules, the runner invokes the configured modulecmd with approved names in request order, then evaluates its generated shell initialization. Modulefiles and modulecmd are trusted operator code. Modules are supported for host and virtualenv execution.

Apptainer execution uses fixed `--nv`, `--containall` and `--cleanenv` settings. It binds the submission, inputs and workspace read-only at fixed container paths, and the task's artifact directory read/write at `/artifacts`. The payload receives `SLURM_AGENT_INPUT_DIR=/inputs` and `SLURM_AGENT_ARTIFACT_DIR=/artifacts`.

Virtualenv execution sets `VIRTUAL_ENV`, prepends its `bin` directory to PATH and executes the payload. Without modules, PATH is restricted to the environment plus `/usr/bin:/bin`; with modules, the initialized PATH is retained after the environment prefix. Host execution directly executes the prepared payload.

These host/virtualenv modes require policy to disable the default Apptainer requirement. They do not isolate the payload from the configured Unix account's permissions.

## Preparing an image or virtualenv

`RuntimeClient.prepare` requires an approved recipe, matching destination alias and nonzero limits. It invokes the trusted remote Python executable with a fixed program and a separate JSON specification. Caller strings are never inserted into Python source.

The helper creates a private staging directory beside the destination and runs bounded child processes with no interactive stdin. It uses dedicated temporary/cache paths and an overall deadline; remaining processes are killed on timeout.

Image preparation calls Apptainer pull, validates the resulting regular SIF, inventories it and computes SHA-256. It publishes the destination using a hard link that fails if the destination exists, then removes staging.

Virtualenv preparation creates the environment at its permanent backing location. Pip runs in isolated mode, requires a virtualenv, uses PyPI HTTPS and wheels only, disables source builds, and receives policy pins. Trusted system pip configuration can still apply; dependency versions may vary unless pinned.

After inventory verifies byte and entry limits, the helper publishes the virtualenv through a symlink to its original creation path. This preserves absolute interpreter/shebang paths. Successful virtualenv backing storage remains; discovery recognizes only the managed sibling-link layout after verifying its target. Failed preparation removes staging where possible.

Runtime results are validated again by the client. Limits cover the completed runtime, not peak temporary disk usage. Preparation is a login-node host operation, so success does not establish compute-node visibility or application compatibility.
