import type { AuditLogger } from "../audit/logger.js";
import type { RuntimeClient, RuntimeKind } from "../runtime/client.js";

export async function runPrepareRuntime(
  client: RuntimeClient, audit: AuditLogger, sshUser: string, kind: RuntimeKind, alias: string,
): Promise<Record<string, unknown>> {
  const runtime = await client.prepare(kind, alias);
  audit.write({
    action: kind === "image" ? "image.pull" : "venv.create", ssh_user: sshUser,
    resources: runtime, policy_decision: "allowed", result: "success", remote_exit_code: 0,
  });
  return { ok: true, runtime };
}
