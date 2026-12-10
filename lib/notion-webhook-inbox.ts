import { ADMIN_PUSH_PREFIX, type AdminProfilePush, type AdminCreateReceipt } from "./notion-admin-profile-queue.ts";
export { enqueueAdminProfilePush, type AdminProfilePush, type AdminCreateReceipt } from "./notion-admin-profile-queue.ts";
import { articleEventAuthors, notionWebhookBotAuthors, UUID, type NotionWebhookEvent } from "./notion-webhook-contract.ts";

const MAX_ATTEMPTS = 12;
const CLAIM_SECONDS = 600;
const PAUSED_ARTICLE_RECHECK_SECONDS = 15 * 60;
const DEFAULT_SWEEP_LIMIT = 8;
const V4_SWEEP_LIMIT = 16;
const V4_NEW_ADMIN_SLOT_INTERVAL = 4;
const V4_SWEEP_CLAIM_BUDGET_MS = 40_000;
const COMPLETED_RETENTION_SECONDS = 7 * 24 * 3600;
function retryCode(outcome: NotionWebhookInboxResult | "failed") {
  if (outcome === "remote-deleted") return "NOTION_REMOTE_DELETED";
  if (outcome === "failed") return "DISPATCH_FAILED";
  if (outcome === "disabled") return "NOTION_SYNC_DISABLED";
  if (outcome === "not-configured") return "NOTION_SYNC_NOT_CONFIGURED";
  if (outcome === "deferred") return "RECONCILIATION_DEFERRED";
  return "NEEDS_REVIEW";
}
export type NotionWebhookInboxResult =
  | "processed" | "ignored" | "metadata-only" | "out-of-scope"
  | "review-required" | "remote-deleted" | "deferred" | "disabled" | "not-configured" | "article-paused";

type InboxRow = {
  event_key: string; page_id: string; event_type: string;
  changed_properties_json: string; attempts: number;
};

/** Counts only, with a sentinel count for oversized lists. Never store raw
 * author objects, IDs or values in this independent ingress diagnostic. */
function choiceAuthorDiagnostic(authors: unknown) {
  const shapeOnly = (shape: "absent" | "malformed" | "empty" | "overflow", count = 0) =>
    ({ version: 1, shape, count, bots: 0, people: 0, invalidId: 0, invalidEntry: 0 });
  if (authors === undefined) return shapeOnly("absent");
  if (!Array.isArray(authors)) return shapeOnly("malformed");
  if (!authors.length) return shapeOnly("empty");
  if (authors.length > 32) return shapeOnly("overflow", 33);
  let bots = 0, people = 0, invalidId = 0, invalidEntry = 0;
  for (const author of authors) {
    if (!author || typeof author !== "object" || Array.isArray(author) ||
        (author.type !== "bot" && author.type !== "person")) {
      invalidEntry++;
    } else if (typeof author.id !== "string" || !UUID.test(author.id)) {
      invalidId++;
    } else if (author.type === "bot") {
      bots++;
    } else {
      people++;
    }
  }
  const shape = invalidEntry || invalidId ? "malformed" : bots && people ? "mixed" : bots ? "bot-only" : "person-only";
  return { version: 1, shape, count: authors.length, bots, people, invalidId, invalidEntry };
}

export async function enqueueNotionWebhook(
  database: D1Database, event: NotionWebhookEvent, rawBody: string, collectChoiceAuthorShape = false,
): Promise<void> {
  const pageId = event.entity?.id;
  if (!pageId || !UUID.test(pageId)) throw new Error("NOTION_WEBHOOK_ENTITY_INVALID");
  // Notion supplies a stable event ID. The hash is a deterministic retry-safe fallback.
  const key = event.id && UUID.test(event.id) ? event.id.toLowerCase()
    : "sha256-" + [...new Uint8Array(await crypto.subtle.digest("SHA-256",
      new TextEncoder().encode(rawBody)))].map(n => n.toString(16).padStart(2, "0")).join("");
  const supplied = event.data?.updated_properties;
  const changed = Array.isArray(supplied)
    ? supplied.filter((id): id is string =>
        typeof id === "string" && id.length <= 128).slice(0, 100)
    : [];
  // Versioned envelope retains signed event provenance without a new schema.
  // Old queued arrays remain readable; never attach this time to a later GET value.
  const envelope = { version: 2, properties: changed,
    completeProperties: event.type === "page.properties_updated" && Array.isArray(supplied) && supplied.length > 0 &&
      supplied.length === changed.length && changed.every(id => id.length > 0) ? true : undefined,
    authors: notionWebhookBotAuthors(event.type, event.authors, event.data?.updated_properties),
    articleAuthors: articleEventAuthors(event.authors),
    choiceAuthorDiagnostic: collectChoiceAuthorShape && event.type === "page.properties_updated"
      ? choiceAuthorDiagnostic(event.authors) : undefined,
    id: event.id && UUID.test(event.id) ? event.id : undefined,
    timestamp: typeof event.timestamp === "string" && event.timestamp.length <= 64 &&
      Number.isFinite(Date.parse(event.timestamp)) ? event.timestamp : undefined,
    subscriptionId: event.subscription_id && UUID.test(event.subscription_id) ? event.subscription_id : undefined,
  };
  // D1 COMMIT must succeed BEFORE returning HTTP 200. No property values are stored.
  const saved=await database.prepare(
    "INSERT INTO notion_webhook_inbox " +
    "(event_key,page_id,event_type,changed_properties_json) VALUES (?,?,?,?) ON CONFLICT(event_key) DO NOTHING",
  ).bind(key, pageId.toLowerCase(), event.type, JSON.stringify(envelope)).run();
  if((saved as {success?:boolean}).success===false)throw Error("NOTION_WEBHOOK_INBOX_WRITE_FAILED");
}

export async function runNotionWebhookInboxSweep(input: {
  database: D1Database;
  process: (event: NotionWebhookEvent) => Promise<NotionWebhookInboxResult>;
  processAdminPush?: (job:AdminProfilePush,receipt:AdminCreateReceipt)=>Promise<NotionWebhookInboxResult>;
  processPublication?: (job:import("./notion-profile-v4-publication").PublicationJob)=>Promise<NotionWebhookInboxResult>;
  now?: number;
  limit?: number;
  fairV4Batch?: boolean;
}) {
  // Refresh the clock per claim and per completion, not once for the batch.
  // A slow preceding remote request must not shorten the next event's lease
  // or make its retry eligible earlier than the intended backoff.
  const clock = () => input.now ?? Date.now();
  const fairV4Batch = input.fairV4Batch === true && Boolean(input.processAdminPush);
  const ceiling = fairV4Batch ? V4_SWEEP_LIMIT : DEFAULT_SWEEP_LIMIT;
  const limit = Math.min(ceiling, Math.max(1, input.limit ?? (fairV4Batch ? ceiling : 5)));
  const startedAt = clock();
  const totals = { claimed: 0, done: 0, review: 0, retried: 0 };
  for (let i = 0; i < limit; i += 1) {
    const claimAt = clock();
    // Stop taking new work before the next tick. A leased item still finishes
    // normally, with the same per-profile exclusion and retry policy.
    if (fairV4Batch && claimAt - startedAt >= V4_SWEEP_CLAIM_BUDGET_MS) break;
    const now = Math.floor(claimAt / 1000);
    // Interleave up to four preferred starts with the normal FIFO order.
    // If no fresh Admin change is ready, the slot falls back to FIFO.
    const preferFreshAdmin = fairV4Batch && i % V4_NEW_ADMIN_SLOT_INTERVAL === 0;
    const priority = preferFreshAdmin
      ? "CASE WHEN status='PENDING' AND attempts=0 AND event_key LIKE 'v4-admin:%' " +
        "AND NOT EXISTS (SELECT 1 FROM notion_webhook_inbox older " +
        "WHERE older.page_id=notion_webhook_inbox.page_id AND " +
        "((older.status='PENDING' AND older.next_attempt_at<=?) " +
        "OR (older.status='PROCESSING' AND older.lease_until<=?)) AND " +
        "(older.received_at,older.event_key)<(notion_webhook_inbox.received_at,notion_webhook_inbox.event_key)) " +
        "THEN 0 ELSE 1 END,"
      : "";
    // One atomic claim; a concurrent cron cannot claim the same row.
    const row = await input.database.prepare(
      "UPDATE notion_webhook_inbox SET status='PROCESSING', attempts=attempts+1, " +
      "lease_until=?, updated_at=? WHERE event_key=(" +
      "SELECT event_key FROM notion_webhook_inbox " +
      "WHERE ((status='PENDING' AND next_attempt_at<=?) " +
      "OR (status='PROCESSING' AND lease_until<=?)) " +
      (input.processAdminPush?"":"AND event_key NOT LIKE 'v4-admin:%' ") +
      (input.processPublication?"":"AND event_key NOT LIKE 'v4-publication-scheduled:%' ") +
      "AND NOT EXISTS (SELECT 1 FROM notion_webhook_inbox busy " +
      "WHERE busy.page_id=notion_webhook_inbox.page_id AND busy.status='PROCESSING' " +
      "AND busy.lease_until>?) " +
      "ORDER BY " + priority + "received_at,event_key LIMIT 1) " +
      "RETURNING event_key,page_id,event_type,changed_properties_json,attempts",
    )
      .bind(now + CLAIM_SECONDS, now, now, now, now, ...(preferFreshAdmin ? [now, now] : []))
      .first<InboxRow>();
    if (!row) break;
    totals.claimed += 1;
    let outcome: NotionWebhookInboxResult | "failed" = "failed";
    try {
      const stored = JSON.parse(row.changed_properties_json) as unknown;
      if(row.event_key.startsWith("v4-publication-scheduled:")){
        const job=stored as import("./notion-profile-v4-publication").PublicationJob;
        if(!input.processPublication||row.event_key!=="v4-publication-scheduled:"+job.pageId||row.page_id!=="v4-publication:"+job.pageId)throw Error("V4_PUBLICATION_RECEIPT_INVALID");
        outcome=await input.processPublication(job);
      }else if(row.event_key.startsWith(ADMIN_PUSH_PREFIX)){
        const job=stored as {version?:number;agenda?:string;id?:number;create?:boolean;createStarted?:boolean};
        if(!input.processAdminPush||job?.version!==4||typeof job.agenda!=="string"||!Number.isSafeInteger(job.id)||row.page_id!==ADMIN_PUSH_PREFIX+job.agenda+":"+job.id||typeof job.create!=="boolean")throw Error("V4_OUTBOUND_RECEIPT_INVALID");
        outcome=await input.processAdminPush({agenda:job.agenda,id:job.id!,create:job.create},{
          started:job.createStarted===true,
          mark:async started=>{
            const saved=await input.database.prepare("UPDATE notion_webhook_inbox SET changed_properties_json=json_set(changed_properties_json,'$.createStarted',json(?)) WHERE event_key=? AND status='PROCESSING' AND attempts=?").bind(started?"true":"false",row.event_key,row.attempts).run();
            if(!saved.meta.changes)throw Error("V4_OUTBOUND_LEASE_LOST");
          }
        });
      }else{
      const envelope = stored && typeof stored === "object" && !Array.isArray(stored)
        ? stored as { version?: number; properties?: unknown; completeProperties?: true; authors?: unknown; articleAuthors?:unknown; id?: string; timestamp?: string; subscriptionId?: string } : null;
      const changed = Array.isArray(stored) ? stored : envelope?.version === 2 ? envelope.properties : [];
      const event: NotionWebhookEvent = {
        id: envelope?.version === 2 ? envelope.id : UUID.test(row.event_key) ? row.event_key : undefined,
        timestamp: envelope?.version === 2 ? envelope.timestamp : undefined,
        subscription_id: envelope?.version === 2 ? envelope.subscriptionId : undefined,
        type: row.event_type,
        authors: envelope?.version === 2 ? notionWebhookBotAuthors(row.event_type, envelope.authors, changed) : undefined,
        articleAuthors: envelope?.version === 2 ? articleEventAuthors(envelope.articleAuthors) : undefined,
        completeProperties: envelope?.version === 2 && envelope.completeProperties === true ? true : undefined,
        entity: { id: row.page_id, type: "page" },
        data: { updated_properties: Array.isArray(changed) ? changed : [] },
      };
      outcome = await input.process(event);
      }
    } catch {
      // Do not log provider bodies or Notion field values.
      outcome = "failed";
    }
    const finishedAt = Math.floor(clock() / 1000);
    if (["processed", "ignored", "metadata-only", "out-of-scope"].includes(outcome)) {
      await input.database.prepare(
        "UPDATE notion_webhook_inbox SET status='DONE', outcome=?, " +
        "last_error_code=NULL, lease_until=NULL, updated_at=? " +
        "WHERE event_key=? AND status='PROCESSING' AND attempts=?",
      ).bind(outcome, finishedAt, row.event_key, row.attempts).run();
      totals.done += 1;
    } else if (outcome === "article-paused") {
      // A paused lane is not a failed delivery; undo the attempt increment
      // made by this lease and keep the original receipt intact.
      await input.database.prepare(
        "UPDATE notion_webhook_inbox SET status='PENDING', outcome=NULL, attempts=attempts-1, " +
        "last_error_code='NOTION_ARTICLE_SYNC_PAUSED', next_attempt_at=?, lease_until=NULL, updated_at=? " +
        "WHERE event_key=? AND status='PROCESSING' AND attempts=?",
      ).bind(finishedAt + PAUSED_ARTICLE_RECHECK_SECONDS, finishedAt, row.event_key, row.attempts).run();
      totals.retried += 1;
    } else if (outcome === "review-required" || outcome === "remote-deleted" || row.attempts >= MAX_ATTEMPTS) {
      await input.database.prepare(
        "UPDATE notion_webhook_inbox SET status='REVIEW', outcome=?, " +
        "last_error_code=?, lease_until=NULL, updated_at=? " +
        "WHERE event_key=? AND status='PROCESSING' AND attempts=?",
      ).bind(outcome, retryCode(outcome),
        finishedAt, row.event_key, row.attempts).run();
      totals.review += 1;
    } else {
      const delay = Math.min(3600, 30 * 2 ** Math.min(row.attempts, 7));
      await input.database.prepare(
        "UPDATE notion_webhook_inbox SET status='PENDING', outcome=NULL, " +
        "last_error_code=?, next_attempt_at=?, lease_until=NULL, updated_at=? " +
        "WHERE event_key=? AND status='PROCESSING' AND attempts=?",
      ).bind(retryCode(outcome),
        finishedAt + delay, finishedAt, row.event_key, row.attempts).run();
      totals.retried += 1;
    }
  }
  // Never remove pending, processing or manual-review events.
  await input.database.prepare(
    "DELETE FROM notion_webhook_inbox WHERE status='DONE' AND event_key NOT LIKE 'v4-publication-request:%' AND updated_at<?",
  ).bind(Math.floor(clock() / 1000) - COMPLETED_RETENTION_SECONDS).run();
  return totals;
}
