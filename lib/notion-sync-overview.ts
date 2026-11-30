/**
 * Read-only evidence from existing Notion ↔ Psipedia D1 mappings.
 * Counts and dates never establish live Notion availability or content parity.
 */
export const NOTION_SYNC_OVERVIEW_AREAS = [
  { key: "articles", label: "Články", table: "article_notion_sync", evidence: "MAPPINGS" },
  { key: "service-catalog", label: "Katalóg služieb V3", table: "service_catalog_notion_auto_attempts", evidence: "VERIFIED_ATTEMPTS" },
  { key: "facebook-images", label: "Facebook obrázky", table: "facebook_image_posts", evidence: "LINKED_POSTS" },
] as const;

export type NotionOverviewArea = (typeof NOTION_SYNC_OVERVIEW_AREAS)[number]["key"];
export type NotionOverviewStatus = "RECORDED" | "EMPTY" | "SCHEMA_UNAVAILABLE" | "UNKNOWN";
export type NotionOverviewEvidence = "MAPPINGS" | "VERIFIED_ATTEMPTS" | "LINKED_POSTS";

export type NotionOverviewRow = {
  area: NotionOverviewArea;
  label: string;
  status: NotionOverviewStatus;
  evidence: NotionOverviewEvidence;
  count: number | null;
  lastMappingAt: string | null;
  /** Queued article editorial writebacks. */
  pendingCount: number | null;
  pendingBasis: "EDITORIAL_OUTBOX" | "NOT_RECORDED";
};

// Names come only from our static allowlist; none can come from a request.
const KNOWN_TABLES = new Set<string>([
  ...NOTION_SYNC_OVERVIEW_AREAS.map((area) => area.table),
  "article_notion_editorial_outbox",
]);

function finiteCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function validTimestamp(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

async function summarizeArea(
  db: D1Database,
  table: string,
): Promise<{ count: number | null; lastMappingAt: string | null }> {
  // All table names and SQL shapes are hardcoded, never interpolated from HTTP.
  let sql: string;
  if (table === "article_notion_sync") {
    sql = "SELECT COUNT(*) AS count, MAX(last_synced_at) AS last_at FROM article_notion_sync";
  } else if (table === "service_catalog_notion_auto_attempts") {
    sql = "SELECT COUNT(*) AS count, MAX(finished_at) AS last_at " +
      "FROM service_catalog_notion_auto_attempts WHERE outcome='VERIFIED'";
  } else {
    // updated_at belongs to a Facebook post; it is NOT a Notion sync receipt.
    sql = "SELECT COUNT(*) AS count, NULL AS last_at FROM facebook_image_posts " +
      "WHERE notion_page_id IS NOT NULL AND TRIM(notion_page_id) <> ''";
  }
  const raw = await db.prepare(sql).first<{ count: unknown; last_at: unknown }>();
  return { count: finiteCount(raw?.count), lastMappingAt: validTimestamp(raw?.last_at) };
}

type PendingEvidence = Pick<NotionOverviewRow, "pendingCount" | "pendingBasis">;

/** Optional, pre-existing evidence only. Failures must never look like zero backlog. */
async function pendingEvidence(db: D1Database, area: NotionOverviewArea,
  existing: ReadonlySet<string>): Promise<PendingEvidence> {
  if (area === "articles" && existing.has("article_notion_editorial_outbox")) {
    // Durable queued editorial writebacks. Not every Article edit uses this outbox.
    try {
      const row = await db.prepare("SELECT COUNT(*) AS count FROM article_notion_editorial_outbox").first<{count:unknown}>();
      return {pendingCount: finiteCount(row?.count), pendingBasis: "EDITORIAL_OUTBOX"};
    } catch { return {pendingCount: null, pendingBasis: "NOT_RECORDED"}; }
  } else {
    return {pendingCount: null, pendingBasis: "NOT_RECORDED"};
  }

}

/** Bounded read-only aggregates with no Notion API calls and no full record fetch. */
export async function readNotionSyncOverview(db: D1Database): Promise<NotionOverviewRow[]> {
  const rows = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND " +
    "name IN ('article_notion_sync','service_catalog_notion_auto_attempts','facebook_image_posts','article_notion_editorial_outbox')",
  ).all<{ name: string }>();

  const existing = new Set(
    (rows.results ?? []).map((row) => row.name).filter((name) => KNOWN_TABLES.has(name)),
  );

  const result: NotionOverviewRow[] = [];
  for (const area of NOTION_SYNC_OVERVIEW_AREAS) {
    if (!existing.has(area.table)) {
      result.push({
        area: area.key,
        label: area.label,
        evidence: area.evidence,
        status: "SCHEMA_UNAVAILABLE",
        count: null,
        lastMappingAt: null,
        pendingCount: null,
        pendingBasis: "NOT_RECORDED",
      });
      continue;
    }
    try {
      const summary = await summarizeArea(db, area.table);
      const pending = await pendingEvidence(db, area.key, existing);
      result.push({
        area: area.key,
        label: area.label,
        evidence: area.evidence,
        status: summary.count === null ? "UNKNOWN" : summary.count === 0 ? "EMPTY" : "RECORDED",
        ...summary,
        ...pending,
      });
    } catch {
      result.push({
        area: area.key,
        label: area.label,
        evidence: area.evidence,
        status: "UNKNOWN",
        count: null,
        lastMappingAt: null,
        pendingCount: null,
        pendingBasis: "NOT_RECORDED",
      });
    }
  }
  return result;
}
