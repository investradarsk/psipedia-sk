import { runtime, type V4Bindings } from "@/lib/notion-profile-v4-runtime";
import { roots } from "@/lib/notion-profile-v4-d1.mjs";
import { v4InboundDiagnosticCause } from "@/lib/notion-profile-v4-sync.mjs";
import type {
  AdminCreateReceipt,
  AdminProfilePush,
  NotionWebhookInboxResult,
} from "@/lib/notion-webhook-inbox";
export async function processV4AdminPush(
  bindings: V4Bindings,
  job: AdminProfilePush,
  receipt: AdminCreateReceipt,
): Promise<NotionWebhookInboxResult> {
  const db = bindings.DB;
  if (!db || bindings.NOTION_PROFILE_V4_ENABLED !== "true") return "disabled";
  const table = (roots as Record<string, string>)[job.agenda];
  if (!Object.hasOwn(roots, job.agenda) || !Number.isSafeInteger(job.id) || job.id < 1)
    return "review-required";
  const kind = job.agenda === "other-help" ? "help" : job.agenda;
  if (
    await db
      .prepare("SELECT 1 FROM admin_record_tombstones WHERE kind=? AND record_id=?")
      .bind(kind, job.id)
      .first()
  )
    return "ignored";
  if (
    !(await db
      .prepare("SELECT 1 FROM " + table + " WHERE id=?")
      .bind(job.id)
      .first())
  )
    return "ignored";
  try {
    await runtime(bindings).pushAdmin(
      job.agenda,
      job.id,
      job.create && !receipt.started,
      receipt.mark,
    );
    return "processed";
  } catch (error) {
    console.error("V4_ADMIN_PUSH_RETRY", {
      agenda: job.agenda,
      id: job.id,
      cause: v4InboundDiagnosticCause(error),
    });
    throw Error("V4_ADMIN_PUSH_RETRY");
  }
}
