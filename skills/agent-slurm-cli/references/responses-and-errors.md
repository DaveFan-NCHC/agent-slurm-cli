# Responses and Errors

Success has `ok: true`; failure has `ok: false` and an `error.category`, `error.code`, and `error.message`. Treat `error.category: "POLICY_DENIED"` as an explicit policy/path rejection and stop rather than trying to bypass it. Preserve both the JSON error and process exit code when reporting failures.

```text
0 success
1 configuration/general failure
2 invalid arguments
3 policy or path denied
4 SSH, host verification, transfer, or timeout failure
5 Slurm operation failure
6 job, log, or artifact not found
7 ownership denied
```

For `JOB_NOT_OWNED_BY_USER`, `PATH_NOT_ALLOWED`, `PARTITION_NOT_ALLOWED`, `RUNTIME_ALIAS_NOT_ALLOWED`, `GRES_ALIAS_NOT_ALLOWED`, `RESOURCE_LIMIT_EXCEEDED`, `TIME_LIMIT_EXCEEDED`, `SIGNAL_NOT_ALLOWED`, `ARTIFACT_TOO_LARGE`, `ARTIFACT_LIST_TOO_LARGE`, or `ARTIFACT_CHECKSUM_MISMATCH`, stop rather than attempting a workaround. For `ARTIFACT_ALREADY_EXISTS`, preserve the existing file unless the user explicitly directs a retry with `--force`. For transient query failures, a bounded retry is reasonable; do not blindly retry state-changing commands.
