# SSH, Sessions and Transfer

Source: `src/transport/ssh.ts`, `src/transport/types.ts` and `src/session/`.

User setup and challenge handling are documented in [initial setup](../skills/agent-slurm-cli/references/initial-setup.md) and [connection and discovery](../skills/agent-slurm-cli/references/connection-and-discovery.md).

## SSH verification and authentication

The transport uses the `ssh2` library. A host verifier compares the presented key against a pinned SHA-256 fingerprint or matching plain known-hosts entries. A configured fingerprint takes precedence. Matching uses the host name and port; hashed, wildcard and certificate entries are not supported by this parser.

Automatic authentication supports private key, standard password, and a single hidden keyboard-interactive password prompt. Key/standard-password plus push requires partial authentication success followed by a zero-prompt keyboard-interactive exchange. PAM password plus push can complete in the same keyboard-interactive exchange, but must not request another answer.

Manual mode forwards the server's challenge text, prompt ordering and echo flags to the session layer. Authentication answers are delivered to the pending SSH challenge callback. Old challenge IDs and mismatched response counts are rejected. No OTP or method-choice interpretation occurs in the CLI.

The authentication timer covers the pending exchange. A separately configured transfer endpoint receives its own verified SSH connection using the inherited authentication settings.

## Persistent session process

`session/manager.ts` starts a detached CLI child with the private `__session-worker` entrypoint and `SLURM_AGENT_INTERNAL_SESSION_WORKER=1`. That entrypoint is not a public command. The worker owns SSH connections while ordinary CLI invocations communicate over a local Unix socket.

`session/paths.ts` hashes connection identity to derive socket and metadata names. Identity includes endpoint, user, authentication type, relevant key path and host-verification settings for command and transfer connections; password values are excluded. Metadata contains protocol version, process ID, a random token and creation time.

The session directory must be a real, owner-only directory. Metadata and socket permissions restrict access to that user. Requests carry the token and a JSON header; upload content follows with an explicit length. The worker checks the token, method, connection state and bounded message framing. Authentication answers also receive type, count and size checks. Operation objects use the internal executor contract; the socket is not an independent policy enforcement layer. This protocol assumes the local Unix account is trusted.

## Lifecycle and executor selection

`session open` reuses a ready or pending-authentication worker when found. Stale metadata is removed before starting a replacement. The worker reports `connecting`, `auth_required`, `ready` or `disconnected`; status reports `not_open` when no worker is available.

When a dedicated transfer connection is configured, the worker authenticates both endpoints before reporting readiness. Challenges identify the endpoint. Successful remote operations refresh the idle clock; the absolute lifetime remains fixed.

`PreferredRemoteExecutor` lazily selects a ready session. Automatic authentication falls back to a one-shot `SshExecutor` when no ready session is available. Manual mode reports `SESSION_AUTH_REQUIRED` for remote operations instead. Local configuration reads such as `policy` do not need to establish a connection.

Once selected, a failed session operation returns an error rather than replaying the request on a new connection. A mutation may have reached the remote host before the response was lost.

## Remote commands and transfers

`RemoteExecutor` exposes `run`, `uploadSubmission`, `downloadArtifact`, `downloadArtifactBundle` and `close`. These are internal typed operations, not public generic transfer commands.

`run` renders separately escaped arguments, applies a timeout and bounds stdout/stderr independently. Its default output cap is 4 MiB per stream; clients select smaller caps for specific queries. Results include exit status and truncation indicators.

Submission uploads use SFTP into caller-independent submission destinations, with bounded content and temporary-file publication. Artifact downloads use SFTP, a local temporary destination and SHA-256 verification before publication. A dedicated SFTP connection changes the transfer endpoint while command queries remain on the login endpoint.

The session executor uses the same operation interface and returns results through the socket. Its `close` leaves the worker alive; explicit session close, expiration or disconnect manages the persistent lifecycle. Details of artifact path and overwrite checks are in [queries and artifacts](queries-and-artifacts.md).
