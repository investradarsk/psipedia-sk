import { upsertCanonicalPossibleDuplicateFlag, type CanonicalDraftEntityType } from "./canonical-draft-flags.ts";
import { profileDuplicateReason } from "./profile-duplicate-review.ts";
import { ensureFirstProfileNotionCopy, acknowledgeInboundProfileIdentity, PROFILE_INBOUND_ID_PENDING } from "./notion-profile-first-create.ts";
import { adoptionGalleryNotionProperty } from "./notion-profile-owned-media.ts";
import { recoverHelpV2Field } from "./notion-help-v2-field-transport.ts";
import { recoverOrganizationV2Field } from "./notion-organization-field-v2.ts";
import { HELP_CASE_V2_PROTECTED, helpCaseV2Kind } from "./notion-help-case-v2-contract.ts";
import { updateHelpCaseV2NotionField } from "./help-store.ts";
import { LOST_FOUND_V2_PROTECTED, lostFoundV2Kind } from "./notion-lost-found-v2-contract.ts";
import { updateLostFoundV2NotionField } from "./lost-found-dog-store.ts";
import { syncHelpV2Fields } from "./notion-help-v2-field-transport.ts";
import { isAdoptionV2Field } from "./notion-adoption-v2-contract.ts";
import { updateAdoptionV2NotionField } from "./adoption-admin-write.ts";
import { syncOrganizationV2Fields } from "./notion-organization-field-v2.ts";
import { assertManualRemoteIdentity } from "./notion-manual-transfer-mapping";
import { mirrorAdminReviewFlagToNotion } from "./notion-admin-review-field";
import { isAdminNotionSyncLocked, isActiveAdminPartnerOwner, partnerReviewOwnerSql, reviewTypeForAgenda } from "./admin-notion-review-lock";
import { runUnifiedReviewTransition } from "./notion-unified-manual-fence.ts";
import { isHelpFieldEventAgenda, changedNotionHelpFields, helpFieldSnapshot, sameHelpFieldValue } from "./notion-help-field-events.ts";
import { notionPageMustSkipInboundSync } from "./admin-record-lifecycle";
import { recordNotionTransfer } from "@/lib/notion-transfer-audit";
import { acquireGeminiNotionLock } from "./gemini-notion-review-lock.ts";
import { prepareGeminiDraftFields } from "./gemini-draft-import-fields.ts";
import { recordGeminiImportReviewNotes } from "./gemini-import-review-notes.ts";
import { notionPageBelongsToDataSource } from "./notion-sync-page-ownership.ts";
import { geminiImportAgenda } from "./gemini-notion-provenance.ts";
import { resolveInboundDraftSlug, resolveGeminiPublicSlug, type GeminiSlugAgenda } from "./gemini-public-slug.ts";
import { notionCategoryValue } from "../scripts/gemini-notion-category.mjs";
import {
  loadNotionBulkEvents,
  loadNotionBulkOrganizations,
  loadNotionBulkAdoptions,
  loadNotionV2Adoptions,
  loadNotionBulkHelpCases,
  loadNotionV2HelpCases,
  loadNotionBulkLostFound,
} from "./notion-bulk-sources.ts";
import type {
  CanonicalSourceRecord,
  ReconciliationValue,
} from "./notion-bulk-reconciliation.ts";
import {
  decideBidirectionalChange,
  differingAgendaSnapshotFields,
  matchCanonicalIdentity,
  stableAgendaSnapshotJson,
  type IdentityPage,
} from "./notion-bidirectional-reconciliation.ts";
import {
  agendaEditableFields,
  NOTION_MAIN_IMAGE_FIELDS,
  needsAdminMainImageBackfill,
  applyNotionToCanonical,
  canonicalUpdatedAt,
  hasCurrentGooglePlace,
  hasCurrentOrganizationGooglePlace,
  createCanonicalFromNotion,
  preflightAdoptionDraft,
  GEMINI_HELP_REVIEW_PROPERTY,
  helpCaseMayEnterCanonicalSync,
  readyForCreate,
  trustedGeminiSourceIsPrivateDraft,
  type BidirectionalAgendaKey,
} from "./notion-events-help-adapters.ts";
import {
  resolveNotionCanonicalTarget,
  type NotionCanonicalTargetDefinition,
} from "./notion-canonical-target.ts";
import { notionGeoMirrorChanges, notionGeoMirrorFields } from "./notion-geo-mirror.ts";
import { selectiveNotionProperties, sameNotionProperty } from "./notion-selective-property-patch.ts";
import {
  EVENT_NOTION_CONTACT_FIELDS,
  withoutEventContactFields,
  extendEventContactBaseline,
  ignoreUnverifiedEmptyNotionEventContacts,
} from "./notion-event-contact-fields.ts";
import {
  EVENT_NOTION_FOCUS_KEYWORD,
  withoutEventFocusKeyword,
  extendEventFocusKeywordBaseline,
  ignoreUnverifiedEmptyNotionEventKeyword,
} from "./notion-event-focus-keyword.ts";
import {
  LOST_FOUND_SHORT_DESCRIPTION_FIELD,
  withoutLostFoundShortDescription,
  extendLostFoundShortDescriptionBaseline,
  verifiedLostFoundShortDescriptionDeletes,
} from "./notion-lost-found-short-description.ts";
import { auditHelpSyncMappings, isHelpSyncCategoryOutOfDomain, type HelpSyncDomainReason } from "./notion-help-domain-boundary.ts";
import { mergeNotionEventPriority, notionEventPriorityAEnabled } from "./notion-event-priority.ts";
import { gemini22PriorityEnabled, mergeGeminiHelpPriority } from "./notion-gemini-22-priority.ts";
import { readNotionFieldAuthorities, fixedNotionAgendaFields } from "./notion-field-authority.ts";
import { NOTION_AUTHORITY_GROUPS } from "./notion-field-authority.ts";
import { planOwnerDirectedFields, type ManualFieldDirection } from "./notion-manual-transfer-plan.ts";
import { readProfileFieldBaseline, recordProfileFieldBaseline } from "./notion-profile-field-baseline.ts";
import { reconcileProfileFields, trustedProfileBaselineFromHashes } from "./notion-profile-field-reconciliation.ts";
import {
  appendNotionReview,
  canClearResolvedNotionConflict,
  emptyNotionReviewQueue,
  notionConflictMetadataNeedsWrite,
  type NotionReviewQueue,
} from "./notion-data-quality-recovery.ts";
import {
  notionSeoSchemaExtensionFields,
  notionSeoSchemaExtensionIsDefault,
} from "./notion-seo-contract.ts";
import { requireNotionWritebackEvidence } from "./notion-sync-writeback-evidence.ts";
import {
  notionRequest,
  sha256Text,
  type NotionPage,
  type NotionSyncBindings,
} from "./notion-sync-shared.ts";

export type NotionEventsHelpSyncBindings = NotionSyncBindings & {
  NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED?: string;
  NOTION_UNIFIED_FIELD_SYNC_ENABLED?: string;
  NOTION_EVENTS_DATA_SOURCE_ID?: string;
  NOTION_EVENTS_NOTION_PRIORITY_A_ENABLED?: string;
  NOTION_GEMINI_22_PRIORITY_A_ENABLED?: string;
};

export type NotionEventsHelpMode = "dry-run" | "bootstrap" | "sync";

type DataSourceProperty = { type?: string; [key: string]: unknown };
type DataSourceResponse = { id: string; properties?: Record<string, DataSourceProperty> };
type QueryResponse = { results?: NotionPage[]; has_more?: boolean; next_cursor?: string | null };

type MappingRow = {
  notion_page_id: string;
  entity_id: number;
  content_hash: string;
  notion_last_edited_time: string | null;
  psipedia_updated_at: string | null;
  last_synced_at: string;
};

type AgendaDefinition = {
  key: BidirectionalAgendaKey;
  label: string;
  targetTitle: string;
  titleProperty: string;
  load: (database: D1Database, targetId?: number) => Promise<CanonicalSourceRecord[]>;
  configuredId?: (bindings: NotionEventsHelpSyncBindings) => string;
};

export type NotionAgendaSyncSummary = {
  agenda: BidirectionalAgendaKey;
  label: string;
  enabled: boolean;
  schemaReady: boolean;
  targetMissing: boolean;
  dataSourceId: string | null;
  duplicateTargetDataSourceIds: string[];
  scanned: number;
  bootstrapped: number;
  createdFromNotion: number;
  createdInNotion: number;
  pulledFromNotion: number;
  pushedToNotion: number;
  geoMirrorUpdates: number;
  unchanged: number;
  conflicts: number;
  failed: number;
  errors: Array<{
    entityId: number | null;
    notionPageId: string | null;
    operation: string;
    message: string;
  }>;
  conflictDetails: Array<{
    entityId: number | null;
    notionPageId: string | null;
    reason: string;
    fields: string[];
  }>;
  /** Value-free list of the first 100 conflicts for human review; no automatic winner. */
  reviewQueue: NotionReviewQueue;
  /** Read-only canonical boundary diagnostics. Never deletes or remaps legacy pages. */
  domainBoundary: {
    outOfDomain: number;
    missingCanonical: number;
    unmappedOutOfDomain: number;
    mappedNotionOutOfDomain: number;
    samples: Array<{ entityId: number; reason: HelpSyncDomainReason }>;
  };
  /** Number of obsolete conflict flags safely cleared after identical snapshots. */
  resolvedConflictFlags: number;
  staleConflictCandidates: number;
};

export type NotionEventsHelpSyncSummary = {
  enabled: boolean;
  mode: NotionEventsHelpMode;
  schemaReady: boolean;
  agendas: NotionAgendaSyncSummary[];
  totals: {
    scanned: number;
    bootstrapped: number;
    createdFromNotion: number;
    createdInNotion: number;
    pulledFromNotion: number;
    pushedToNotion: number;
    geoMirrorUpdates: number;
    unchanged: number;
    conflicts: number;
    failed: number;
    resolvedConflictFlags: number;
    staleConflictCandidates: number;
    reviewRequired: number;
  };
};

const definitions: AgendaDefinition[] = [
  {
    key: "events",
    label: "Podujatia",
    targetTitle: "Podujatia",
    titleProperty: "Názov",
    configuredId: (bindings) => clean(bindings.NOTION_EVENTS_DATA_SOURCE_ID),
    load: loadNotionBulkEvents,
  },
  {
    key: "organizations",
    label: "Organizácie",
    targetTitle: "Organizácie",
    titleProperty: "Názov",
    load: loadNotionBulkOrganizations,
  },
  {
    key: "adoptions",
    label: "Adopcie",
    targetTitle: "Adopcie",
    titleProperty: "Meno",
    load: loadNotionBulkAdoptions,
  },
  {
    key: "help-cases",
    label: "Pomoc psom — prípady",
    targetTitle: "Pomoc psom",
    titleProperty: "Názov",
    load: loadNotionBulkHelpCases,
  },
  {
    key: "lost-found",
    label: "Stratené / nájdené",
    targetTitle: "Stratené a nájdené",
    titleProperty: "Názov",
    load: loadNotionBulkLostFound,
  },
];

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function enabled(bindings: NotionEventsHelpSyncBindings) {
  const value = clean(bindings.NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED).toLowerCase();
  return (value === "1" || value === "true") && Boolean(clean(bindings.NOTION_API_TOKEN));
}

function plainText(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value.map((item) => (
    item && typeof item === "object" && typeof (item as Record<string, unknown>).plain_text === "string"
      ? String((item as Record<string, unknown>).plain_text)
      : ""
  )).join("").trim();
}

export function pageProperty(page: NotionPage, name: string): ReconciliationValue {
  const property = page.properties?.[name];
  if (!property || typeof property !== "object") return "";
  const record = property as Record<string, unknown>;
  if (Array.isArray(record.title)) return plainText(record.title);
  if (Array.isArray(record.rich_text)) return plainText(record.rich_text);
  if (typeof record.url === "string") return record.url;
  if (typeof record.email === "string") return record.email;
  if (typeof record.phone_number === "string") return record.phone_number;
  if (typeof record.checkbox === "boolean") return record.checkbox;
  if (typeof record.number === "number") return record.number;
  if (record.select && typeof record.select === "object") return clean((record.select as Record<string, unknown>).name);
  if (record.status && typeof record.status === "object") return clean((record.status as Record<string, unknown>).name);
  if (record.date && typeof record.date === "object") return clean((record.date as Record<string, unknown>).start);
  return "";
}

function propertyType(schema: DataSourceProperty) {
  const explicit = clean(schema.type);
  if (explicit) return explicit;
  return Object.keys(schema).find((key) => !["id", "name", "description"].includes(key)) ?? "";
}

function chunks(value: string) {
  if (!value) return [];
  const result: Array<{ type: "text"; text: { content: string } }> = [];
  for (let index = 0; index < value.length; index += 1800) {
    result.push({ type: "text", text: { content: value.slice(index, index + 1800) } });
  }
  return result;
}

function encodeProperty(value: ReconciliationValue, schema: DataSourceProperty) {
  const type = propertyType(schema);
  if (type === "title") return { title: chunks(clean(value) || "Bez názvu") };
  if (type === "rich_text") return { rich_text: chunks(clean(value)) };
  if (type === "url") return { url: clean(value) || null };
  if (type === "email") return { email: clean(value) || null };
  if (type === "phone_number") return { phone_number: clean(value) || null };
  if (type === "checkbox") return { checkbox: Boolean(value) };
  if (type === "number") return { number: typeof value === "number" && Number.isFinite(value) ? value : null };
  if (type === "date") return { date: clean(value) ? { start: clean(value) } : null };
  if (type === "select") return { select: clean(value) ? { name: clean(value).slice(0, 100) } : null };
  return null;
}

function encodeProperties(
  values: Record<string, ReconciliationValue>,
  schema: Record<string, DataSourceProperty>,
) {
  const result: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    const propertySchema = schema[name];
    if (!propertySchema) continue;
    const encoded = encodeProperty(value, propertySchema);
    if (encoded) result[name] = encoded;
  }
  return result;
}

async function listAllPages(bindings: NotionEventsHelpSyncBindings, dataSourceId: string) {
  const pages: NotionPage[] = [];
  let cursor: string | null = null;
  do {
    const response = await notionRequest<QueryResponse>(
      bindings,
      `/data_sources/${encodeURIComponent(dataSourceId)}/query`,
      {
        method: "POST",
        body: JSON.stringify({
          page_size: 100,
          ...(cursor ? { start_cursor: cursor } : {}),
        }),
      },
    );
    pages.push(...(response.results ?? []));
    cursor = response.has_more && response.next_cursor ? response.next_cursor : null;
  } while (cursor);
  return pages;
}

async function fetchDataSource(bindings: NotionEventsHelpSyncBindings, dataSourceId: string) {
  return notionRequest<DataSourceResponse>(
    bindings,
    `/data_sources/${encodeURIComponent(dataSourceId)}`,
  );
}

async function createPage(
  bindings: NotionEventsHelpSyncBindings,
  dataSourceId: string,
  properties: Record<string, unknown>,
) {
  return notionRequest<NotionPage>(bindings, "/pages", {
    method: "POST",
    body: JSON.stringify({
      parent: { type: "data_source_id", data_source_id: dataSourceId },
      properties,
    }),
  });
}

async function patchPage(
  bindings: NotionEventsHelpSyncBindings,
  pageId: string,
  properties: Record<string, unknown>,
) {
  return notionRequest<NotionPage>(bindings, `/pages/${encodeURIComponent(pageId)}`, {
    method: "PATCH",
    body: JSON.stringify({ properties }),
  });
}

function editableSnapshot(
  agenda: BidirectionalAgendaKey,
  values: Record<string, ReconciliationValue>,
  schema: Record<string, DataSourceProperty>,
) {
  return Object.fromEntries(
    agendaEditableFields[agenda]
      .filter((name) => Boolean(schema[name]))
      .map((name) => [name, values[name] ?? null]),
  ) as Record<string, ReconciliationValue>;
}

function pageSnapshot(
  agenda: BidirectionalAgendaKey,
  page: NotionPage,
  schema: Record<string, DataSourceProperty>,
) {
  return Object.fromEntries(
    agendaEditableFields[agenda]
      .filter((name) => Boolean(schema[name]))
      .map((name) => [name, pageProperty(page, name)]),
  ) as Record<string, ReconciliationValue>;
}

async function requireVerifiedMappedNotionWriteback(input: {
  written: NotionPage;
  expectedPageId: string;
  agenda: BidirectionalAgendaKey;
  schema: Record<string, DataSourceProperty>;
  expectedHash: string;
}) {
  await requireNotionWritebackEvidence(
    input.written, input.expectedPageId, input.expectedHash,
    (page) => snapshotHash(input.agenda, pageSnapshot(input.agenda, page, input.schema)),
  );
}

async function snapshotHash(
  agenda: BidirectionalAgendaKey,
  values: Record<string, ReconciliationValue>,
) {
  return sha256Text(stableAgendaSnapshotJson(agenda, values));
}

function identityPage(page: NotionPage): IdentityPage {
  return {
    id: page.id,
    psipediaId: clean(pageProperty(page, "Psipedia ID")),
    url: clean(pageProperty(page, "URL Psipedia")),
  };
}

function canonicalTargetDefinition(
  definition: AgendaDefinition,
): NotionCanonicalTargetDefinition {
  return {
    key: definition.key,
    label: definition.label,
    targetTitle: definition.targetTitle,
    titleProperty: definition.titleProperty,
    configuredId: definition.configuredId
      ? (bindings) => definition.configuredId!(bindings as NotionEventsHelpSyncBindings)
      : undefined,
  };
}

async function schemaReady(database: D1Database) {
  const required = ["event_notion_sync", "notion_agenda_sync", "notion_agenda_targets"];
  const result = await database.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${required.map(() => "?").join(",")})`,
  ).bind(...required).all<{ name: string }>();
  if ((result.results ?? []).length !== required.length) return false;
  const eventColumns = await database.prepare("PRAGMA table_info(event_notion_sync)").all<{ name: string }>();
  return (eventColumns.results ?? []).some((row) => row.name === "psipedia_updated_at");
}

async function loadMappings(database: D1Database, agenda: BidirectionalAgendaKey, targetPageId?: string) {
  // Targeted saves/webhooks read only one mapped page, not all agenda mappings.
  // Full historical mapping checks remain unchanged for the scheduled sweep.
  if (agenda === "events") {
    const query = database.prepare(`
      SELECT notion_page_id,event_id AS entity_id,content_hash,notion_last_edited_time,
        psipedia_updated_at,last_synced_at
      FROM event_notion_sync
    ` + (targetPageId ? " WHERE notion_page_id=?" : ""));
    const result = targetPageId
      ? await query.bind(targetPageId).all<MappingRow>()
      : await query.all<MappingRow>();
    return result.results ?? [];
  }
  const query = database.prepare(`
    SELECT notion_page_id,entity_id,content_hash,notion_last_edited_time,
      psipedia_updated_at,last_synced_at
    FROM notion_agenda_sync WHERE agenda=?
  ` + (targetPageId ? " AND notion_page_id=?" : ""));
  const result = await query.bind(...(targetPageId ? [agenda, targetPageId] : [agenda])).all<MappingRow>();
  return result.results ?? [];
}

async function saveMapping(input: {
  database: D1Database;
  agenda: BidirectionalAgendaKey;
  pageId: string;
  entityId: number;
  hash: string;
  notionLastEditedTime: string | null;
  psipediaUpdatedAt: string | null;
  syncedAt: string;
  snapshot?: Record<string, ReconciliationValue>;
}) {
  // Never assert a common baseline if its hash does not match the snapshot.
  if (input.snapshot && await snapshotHash(input.agenda, input.snapshot) !== input.hash) {
    throw new Error("BASELINE_HASH_MISMATCH");
  }
  if (input.agenda === "events") {
    const receipt=await input.database.prepare(`
      INSERT INTO event_notion_sync (
        notion_page_id,event_id,content_hash,notion_last_edited_time,
        psipedia_updated_at,last_synced_at,created_at,updated_at
      ) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(event_id) DO UPDATE SET
        notion_page_id=excluded.notion_page_id,
        content_hash=excluded.content_hash,
        notion_last_edited_time=excluded.notion_last_edited_time,
        psipedia_updated_at=excluded.psipedia_updated_at,
        last_synced_at=excluded.last_synced_at,
        updated_at=excluded.updated_at
      WHERE event_notion_sync.notion_page_id=excluded.notion_page_id
        AND (event_notion_sync.content_hash<>'INBOUND_ID_PENDING' OR excluded.content_hash='INBOUND_ID_PENDING')
      RETURNING notion_page_id,event_id AS entity_id,content_hash
    `).bind(
      input.pageId,
      input.entityId,
      input.hash,
      input.notionLastEditedTime,
      input.psipediaUpdatedAt,
      input.syncedAt,
      input.syncedAt,
      input.syncedAt,
    ).first<{notion_page_id:string;entity_id:number;content_hash:string}>();
    // Verify the guarded UPSERT directly, rather than relying on a driver change counter.
    if(!receipt||receipt.notion_page_id!==input.pageId||receipt.entity_id!==input.entityId||receipt.content_hash!==input.hash)
      throw Error("EVENT_MAPPING_REASSIGNMENT_BLOCKED");
    if (input.snapshot) await recordProfileFieldBaseline({
      database: input.database, agenda: input.agenda, entityId: input.entityId,
      pageId: input.pageId, hash: input.hash, snapshot: input.snapshot, syncedAt: input.syncedAt,
    });
    return;
  }
  const receipt=await input.database.prepare(`
    INSERT INTO notion_agenda_sync (
      agenda,notion_page_id,entity_id,content_hash,notion_last_edited_time,
      psipedia_updated_at,last_synced_at,created_at,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(agenda,entity_id) DO UPDATE SET
      notion_page_id=excluded.notion_page_id,
      content_hash=excluded.content_hash,
      notion_last_edited_time=excluded.notion_last_edited_time,
      psipedia_updated_at=excluded.psipedia_updated_at,
      last_synced_at=excluded.last_synced_at,
      updated_at=excluded.updated_at
    WHERE notion_agenda_sync.notion_page_id=excluded.notion_page_id
      AND (notion_agenda_sync.content_hash<>'INBOUND_ID_PENDING' OR excluded.content_hash='INBOUND_ID_PENDING')
    RETURNING notion_page_id,entity_id,content_hash
  `).bind(
    input.agenda,
    input.pageId,
    input.entityId,
    input.hash,
    input.notionLastEditedTime,
    input.psipediaUpdatedAt,
    input.syncedAt,
    input.syncedAt,
    input.syncedAt,
  ).first<{notion_page_id:string;entity_id:number;content_hash:string}>();
  // Verify the guarded UPSERT directly, rather than relying on a driver change counter.
  if(!receipt||receipt.notion_page_id!==input.pageId||receipt.entity_id!==input.entityId||receipt.content_hash!==input.hash)
    throw Error("HELP_MAPPING_REASSIGNMENT_BLOCKED");
  if (input.snapshot) await recordProfileFieldBaseline({
    database: input.database, agenda: input.agenda, entityId: input.entityId,
    pageId: input.pageId, hash: input.hash, snapshot: input.snapshot, syncedAt: input.syncedAt,
  });
}

function sourceId(source: CanonicalSourceRecord) {
  // parseInt("123-unrelated") would silently alias canonical profile #123.
  if (!/^[1-9]\d*$/.test(source.id)) return null;
  const id = Number(source.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function sourceById(sources: CanonicalSourceRecord[]) {
  return new Map(
    sources.flatMap((source) => {
      const id = sourceId(source);
      return id === null ? [] : [[id, source] as const];
    }),
  );
}

function sourceDuplicateCandidate(
  page: NotionPage,
  definition: AgendaDefinition,
  sources: CanonicalSourceRecord[],
  staged = false,
) {
  const slug = clean(pageProperty(page, "Slug"));
  const url = clean(pageProperty(page, "URL Psipedia"));
  const candidates = sources.filter((source) => {
    const sourceSlug = clean(source.properties["Slug"]);

    if ((slug && sourceSlug === slug) || (url && source.url === url)) return true;
    if(!staged)return false;
    // Same identity policy as Admin, partners and the existing-record audit.
    const project=(read:(key:string)=>unknown)=>({
      name:read(definition.key==="adoptions"?"Meno":definition.key==="lost-found"?"Meno psa":"Názov"),
      city:read("Mesto"),kind:read(definition.key==="help-cases"?"Kategória":"Typ"),
      date:read(definition.key==="events"?"Začiatok":definition.key==="adoptions"?"Dátum narodenia":definition.key==="lost-found"?"Dátum udalosti":"Dátum hlásenia"),
      organization:read(definition.key==="events"?"Organizátor":"Organizácia"),venue:read("Miesto"),
      website:read("Web"),source:read(definition.key==="lost-found"?"Zdroj URL":definition.key==="help-cases"?"CTA URL":"Zdroj dát"),
      registration:read("IČO / registračné číslo"),sex:read("Pohlavie"),breed:read("Plemeno"),
    });
    return profileDuplicateReason(definition.key,project(key=>pageProperty(page,key)),project(key=>source.properties[key]))!==null;
  });
  if (candidates.length === 0) return null;
  return candidates.map((source) => source.id).join(",");
}

function systemProperties(
  source: CanonicalSourceRecord,
  syncedAt: string,
  error = "",
) {
  return {
    "Psipedia ID": source.id,
    "URL Psipedia": source.url,
    "Sync stav": error ? "Chyba" : "Synchronizované",
    "Sync chyba": error,
    "Posledný sync": syncedAt,
  } satisfies Record<string, ReconciliationValue>;
}

async function acknowledgeStagedEventsHelpDraft(database:D1Database,bindings:NotionEventsHelpSyncBindings,agenda:BidirectionalAgendaKey,source:CanonicalSourceRecord,sourceId:string,pageId:string,schema:Record<string,DataSourceProperty>){
  const id=Number(source.id),revision=await canonicalUpdatedAt(agenda,id,database);
  if(!revision)throw Error("PROFILE_INBOUND_DRAFT_MISSING");
  const desired=encodeProperties({"Psipedia ID":source.id,"Slug":source.properties["Slug"],"URL Psipedia":source.url},schema);
  if(Object.keys(desired).length!==3)throw Error("PROFILE_INBOUND_IDENTITY_SCHEMA");
  await acknowledgeInboundProfileIdentity({database,bindings,agenda,id,pageId,sourceId,revision,desired});
}
async function writeSourceToNotion(input: {
  bindings: NotionEventsHelpSyncBindings;
  dataSourceId: string;
  source: CanonicalSourceRecord;
  schema: Record<string, DataSourceProperty>;
  pageId?: string | null;
  existingPage?: NotionPage;
}) {
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")throw Error("PROFILE_AUTHORITY_LEGACY_TRANSFER_DISABLED");
  const syncedAt = new Date().toISOString();
  const properties = encodeProperties(
    {
      ...input.source.properties,
      ...systemProperties(input.source, syncedAt),
    },
    input.schema,
  );
  if (!input.pageId) return createPage(input.bindings, input.dataSourceId, properties);
  // A known mapped page needs only actual changed properties, never an
  // indiscriminate rewrite of unrelated content on each Admin save.
  const changes = input.existingPage?.properties
    ? selectiveNotionProperties(input.existingPage.properties, properties)
    : properties;
  return changes
    ? patchPage(input.bindings, input.pageId, changes)
    : input.existingPage!;
}

async function markConflict(input: {
  bindings: NotionEventsHelpSyncBindings;
  pageId: string;
  schema: Record<string, DataSourceProperty>;
  message: string;
  page?: NotionPage;
}) {
  if (input.page?.id === input.pageId && !notionConflictMetadataNeedsWrite({
    syncStatus: clean(pageProperty(input.page, "Sync stav")),
    syncError: clean(pageProperty(input.page, "Sync chyba")),
    message: input.message,
  })) return;
  const properties = encodeProperties({
    "Sync stav": "Chyba",
    "Sync chyba": `CONFLICT: ${input.message}`.slice(0, 1800),
    "Posledný sync": new Date().toISOString(),
  }, input.schema);
  if (Object.keys(properties).length) {
    await patchPage(input.bindings, input.pageId, properties);
  }
}

function emptyAgenda(definition: AgendaDefinition, isEnabled: boolean, ready: boolean): NotionAgendaSyncSummary {
  return {
    agenda: definition.key,
    label: definition.label,
    enabled: isEnabled,
    schemaReady: ready,
    targetMissing: false,
    dataSourceId: null,
    duplicateTargetDataSourceIds: [],
    scanned: 0,
    bootstrapped: 0,
    createdFromNotion: 0,
    createdInNotion: 0,
    pulledFromNotion: 0,
    pushedToNotion: 0,
    geoMirrorUpdates: 0,
    unchanged: 0,
    conflicts: 0,
    failed: 0,
    errors: [],
    conflictDetails: [],
    reviewQueue: emptyNotionReviewQueue(),
    domainBoundary: { outOfDomain: 0, missingCanonical: 0, unmappedOutOfDomain: 0, mappedNotionOutOfDomain: 0, samples: [] },
    resolvedConflictFlags: 0,
    staleConflictCandidates: 0,
  };
}

function logFailure(
  summary: NotionAgendaSyncSummary,
  input: {
    entityId?: number | null;
    notionPageId?: string | null;
    operation: string;
    error: unknown;
  },
) {
  const message = input.error instanceof Error ? input.error.message : String(input.error);
  summary.failed += 1;
  summary.errors.push({
    entityId: input.entityId ?? null,
    notionPageId: input.notionPageId ?? null,
    operation: input.operation,
    message,
  });
  console.error(JSON.stringify({
    event: "notion_events_help_sync_error",
    agenda: summary.agenda,
    psipediaId: input.entityId ?? null,
    notionPageId: input.notionPageId ?? null,
    operation: input.operation,
    error: message,
  }));
}

async function syncAgenda(input: {
  database: D1Database;
  bindings: NotionEventsHelpSyncBindings;
  definition: AgendaDefinition;
  mode: NotionEventsHelpMode;
  isEnabled: boolean;
  ready: boolean;
  targetPageId?: string;
  /** Signed webhook: target one verified Notion page and skip full Notion scans. */
  webhookMappedOnly?: boolean;
  /** Permit an unmapped target page to enter the EXISTING gated Notion create flow. */
  webhookImportUnmapped?: boolean;
  expectedNotionRevision?: string;
  reviewedLegacy?: boolean;
  manualDirection?: ManualFieldDirection;
  /** Signed webhook property IDs; undefined means a legacy/manual invocation. */
  changedPropertyIds?: readonly string[];
  /** Explicit Admin before/after delta; never compare the entire Notion page. */
  adminChangedFields?: readonly string[];
}) {
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true")throw Error("PROFILE_AUTHORITY_REQUIRES_V2");
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&input.manualDirection)throw Error("PROFILE_AUTHORITY_LEGACY_TRANSFER_DISABLED");
  const summary = emptyAgenda(input.definition, input.isEnabled, input.ready);
  if (!input.isEnabled || !input.ready) return summary;

  const target = await resolveNotionCanonicalTarget({
    database: input.database,
    bindings: input.bindings as NotionEventsHelpSyncBindings & Record<string, unknown>,
    definition: canonicalTargetDefinition(input.definition),
    allowCreate: false,
    persist: input.mode !== "dry-run",
  });
  summary.dataSourceId = target.dataSourceId;
  summary.targetMissing = target.targetMissing;
  summary.duplicateTargetDataSourceIds = target.duplicateDataSourceIds;
  if (!target.dataSourceId) return summary;

  // The selected per-field modes supersede legacy all-or-nothing agenda priority.
  // With no saved settings, preserve the previous sync behavior unchanged.
  const fieldAuthorities = await readNotionFieldAuthorities(input.database,input.definition.key);
  const hasExplicitAuthority = Object.keys(fieldAuthorities).length > 0;
  const dataSource = await fetchDataSource(input.bindings, target.dataSourceId);
  const schema = dataSource.properties ?? {};
  const required = [input.definition.titleProperty, "Psipedia ID", "URL Psipedia"];
  const missing = required.filter((name) => !schema[name]);
  if (missing.length) {
    logFailure(summary, {
      operation: "schema",
      error: new Error(`Chýbajú required properties: ${missing.join(", ")}`),
    });
    return summary;
  }

  // Webhook fast path: resolve an existing one-to-one mapping in D1 first.
  // This makes the canonical loader query only ONE row rather than the entire
  // event/help category; unlinked pages stay with the hourly sweep.
  let targetEntityId: number | undefined;
  if (input.webhookMappedOnly && input.targetPageId) {
    const mapping = input.definition.key === "events"
      ? await input.database.prepare("SELECT event_id AS entity_id FROM event_notion_sync WHERE notion_page_id=? LIMIT 1")
        .bind(input.targetPageId).first<{ entity_id: number }>()
      : await input.database.prepare("SELECT entity_id FROM notion_agenda_sync WHERE agenda=? AND notion_page_id=? LIMIT 1")
        .bind(input.definition.key, input.targetPageId).first<{ entity_id: number }>();
    if (!mapping && !input.webhookImportUnmapped) return summary;
    if (mapping) {
      // An existing link always takes the original one-record reconciliation.
      targetEntityId = Number(mapping.entity_id);
      if (!Number.isSafeInteger(targetEntityId) || targetEntityId <= 0)
        throw new Error("NOTION_WEBHOOK_CANONICAL_ID_INVALID");
    }
  }
  const webhookNewPage = input.webhookMappedOnly && input.webhookImportUnmapped
    && targetEntityId === undefined && input.targetPageId !== undefined;
  // The authenticated owner explicitly selected ONE legacy Gemini page.
  // Do not scan an entire Notion data source for each click: a full query
  // was exhausting the Notion request budget (429) before import could begin.
  const ownerTargetedImport = Boolean(input.reviewedLegacy && input.targetPageId &&
    input.expectedNotionRevision && input.mode === "sync");
  let pages: NotionPage[];
  if ((input.webhookMappedOnly || ownerTargetedImport) && input.targetPageId) {
    const page = await notionRequest<NotionPage>(input.bindings, "/pages/" + encodeURIComponent(input.targetPageId));
    if (page.id !== input.targetPageId || !notionPageBelongsToDataSource(page, target.dataSourceId))
      throw new Error("NOTION_WEBHOOK_TARGET_UNSAFE");
    pages = [page];
  } else {
    pages = await listAllPages(input.bindings, target.dataSourceId);
  }
  if (webhookNewPage) {
    // A new webhook often arrives while the user/Gemini is still filling out
    // the record. Do not enumerate the entire D1 agenda until it is eligible.
    const page = pages[0];
    if (clean(pageProperty(page, "Psipedia ID"))) return summary;
    const preview = pageSnapshot(input.definition.key, page, schema);
    // V3 accepts ordinary private drafts; the fast path must use the same
    // gate as the canonical importer below, not the legacy Ready-only gate.
    const stagedPrivateDraft=input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&
      trustedGeminiSourceIsPrivateDraft(input.definition.key,preview);
    if (!readyForCreate(input.definition.key, preview) && !stagedPrivateDraft) {
      const origin = await input.database.prepare(
        "SELECT 1 AS ok FROM gemini_notion_created_pages WHERE notion_page_id=? AND import_agenda=? LIMIT 1"
      ).bind(page.id, input.definition.key).first<{ok:number}>();
      if (!origin) return summary;
    }
  }
  let sources = await input.definition.load(input.database, targetEntityId);
  summary.scanned = pages.length;
  // Never infer authority from a Notion query result alone. Cross-check the
  // actual parent and trash/archive metadata before identity matching,
  // canonical imports, or ANY PATCH (including Sync chyba metadata).
  const tombstonedPageIds = new Set<string>();
  for (const page of pages) {
    if (await notionPageMustSkipInboundSync(input.database,page.id)) tombstonedPageIds.add(page.id);
  }
  const writablePages = pages.filter((page) =>
    !tombstonedPageIds.has(page.id) && notionPageBelongsToDataSource(page, target.dataSourceId!));
  for (const page of pages) {
    if (tombstonedPageIds.has(page.id)) continue;
    if (notionPageBelongsToDataSource(page, target.dataSourceId)) continue;
    summary.conflicts += 1;
    appendNotionReview(summary.reviewQueue, {
      entityId: null, notionPageId: page.id, reason: "IDENTITY_CONFLICT",
      fields: ["Notion data source"], baselineAvailable: false,
      notionChanged: null, psipediaChanged: null,
    });
  }
  const identities = writablePages.map(identityPage);
  const pagesById = new Map(writablePages.map((page) => [page.id, page]));
  // Targeted admin save still reads full source for identity conflicts, but
  // must never mutate a different Notion page or canonical profile.
  if (input.targetPageId && !pagesById.has(input.targetPageId))
    throw new Error("GEMINI_TARGETED_NOTION_PAGE_MISSING");
  if (input.targetPageId && input.expectedNotionRevision &&
      pagesById.get(input.targetPageId)?.last_edited_time !== input.expectedNotionRevision)
    throw new Error("GEMINI_SAVED_REVISION_CHANGED");
  let mappings = await loadMappings(input.database, input.definition.key,
    input.webhookMappedOnly ? input.targetPageId : undefined);
  if (input.definition.key === "help-cases" && !input.webhookMappedOnly) {
    // All historical mappings remain reserved, including excluded categories
    // and orphan IDs. The loader now returns only domain-valid canonical rows,
    // so an orphan/dedicated mapping is NEVER pulled, patched, or recreated.
    const audit = await auditHelpSyncMappings(input.database);
    summary.domainBoundary.outOfDomain = audit.outOfDomain;
    summary.domainBoundary.missingCanonical = audit.missingCanonical;
    summary.domainBoundary.samples = audit.issues.slice(0, 25).map(
      ({ entityId, reason }) => ({ entityId, reason }),
    );
    summary.conflicts += audit.missingCanonical;
    for (const issue of audit.issues) {
      if (issue.reason !== "MISSING_CANONICAL") continue;
      appendNotionReview(summary.reviewQueue, {
        entityId: issue.entityId,
        notionPageId: issue.notionPageId,
        reason: "MISSING_CANONICAL",
        fields: ["Psipedia ID"],
        baselineAvailable: false,
        notionChanged: null,
        psipediaChanged: null,
      });
    }
  }
  const mappingByEntity = new Map(mappings.map((mapping) => [Number(mapping.entity_id), mapping]));
  const mappingByPage = new Map(mappings.map((mapping) => [mapping.notion_page_id, mapping]));
  let sourcesById = sourceById(sources);

  for (const source of sources) {
    // For a new webhook page, only the inbound page may be imported.
    // Never bootstrap, attach or PATCH unrelated canonical D1 profiles.
    if (webhookNewPage) break;
    if (ownerTargetedImport) break;
    const entityId = sourceId(source);
    if (entityId === null) continue;
    let mapping = mappingByEntity.get(entityId) ?? null;
    // The isolated Odkontrolované checkbox remains mirrorable even when
    // editorial fields are locked. Only exact existing mappings are eligible.
    if (mapping && input.mode === "sync") {
      const mappedPage = pagesById.get(mapping.notion_page_id);
      if (mappedPage) {
        try {
          await mirrorAdminReviewFlagToNotion({
            database: input.database, bindings: input.bindings,
            agenda: input.definition.key, entityId,
            dataSourceId: target.dataSourceId, page: mappedPage,
          });
        } catch (error) {
          logFailure(summary, { entityId, operation: "mirror_review_checkbox", error });
        }
      }
    }
    if(!mapping&&input.mode==="sync"&&!input.targetPageId&&input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      try{
        const agenda=input.definition.key;
        const created=await ensureFirstProfileNotionCopy({database:input.database,bindings:input.bindings,agenda,id:entityId,sourceId:target.dataSourceId!,
          async snapshot(){
            const current=(await input.definition.load(input.database,entityId)).find(row=>sourceId(row)===entityId);
            if(!current)throw Error("PROFILE_FIRST_CREATE_CANONICAL_MISSING");
            const revision=await canonicalUpdatedAt(agenda,entityId,input.database);
            if(!revision)throw Error("PROFILE_FIRST_CREATE_REVISION_MISSING");
            const values={...current.properties,...systemProperties(current,revision)};
            const properties=encodeProperties(values,schema);
            if(agenda==="adoptions"){
              if(propertyType(schema["Galéria"])!=="files")throw Error("ADOPTION_GALLERY_SCHEMA_MISSING");
              const row=await input.database.prepare("SELECT gallery_json FROM adoption_dogs WHERE id=? AND updated_at=?").bind(entityId,revision).first<{gallery_json:string}>();
              properties["Galéria"]=adoptionGalleryNotionProperty(row?.gallery_json);
            }
            if(agendaEditableFields[agenda].some(name=>!Object.hasOwn(values,name)||!Object.hasOwn(properties,name)))throw Error("PROFILE_FIRST_CREATE_SCHEMA_INCOMPLETE");
            return {revision,hash:await snapshotHash(agenda,editableSnapshot(agenda,current.properties,schema)),properties,
              reviewed:await isAdminNotionSyncLocked(input.database,agenda,entityId)};
          }});
        if(created.created)summary.createdInNotion++;else summary.bootstrapped++;
      }catch(error){logFailure(summary,{entityId,operation:"create_in_notion",error});}
      continue;
    }
    // Review is an Admin/D1-owned hard lock. It blocks both Notion pull
    // and push, including targeted imports, hashes and automatic backfills.
    if (await isAdminNotionSyncLocked(input.database, input.definition.key, entityId)) {
      summary.unchanged += 1;
      continue;
    }
    if(mapping&&mapping.content_hash===PROFILE_INBOUND_ID_PENDING&&input.mode==="sync"&&input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      try{await acknowledgeStagedEventsHelpDraft(input.database,input.bindings,input.definition.key,source,target.dataSourceId,mapping.notion_page_id,schema);summary.unchanged++;}catch(error){logFailure(summary,{entityId,operation:"acknowledge_inbound_identity",error});}
      continue;
    }
    // Existing mapped Events now use targeted field events on Admin saves and
    // signed Notion webhooks. Do not run an hourly whole-profile replay over
    // their pending/invalid individual fields. Keep new drafts/bootstrap.
    if((input.definition.key==="events" || isHelpFieldEventAgenda(input.definition.key)) && input.mode==="sync" &&
       !input.targetPageId && mapping){
      summary.unchanged+=1;
      continue;
    }
    if (input.targetPageId && mapping?.notion_page_id !== input.targetPageId) continue;
    const sourceSnapshot = editableSnapshot(input.definition.key, source.properties, schema);
    const canonicalHash = await snapshotHash(input.definition.key, sourceSnapshot);

    if (!mapping) {
      const identity = matchCanonicalIdentity(source.id, source.url, identities);
      if (identity.kind === "CONFLICT") {
        summary.conflicts += 1;
        appendNotionReview(summary.reviewQueue, {
          entityId, notionPageId: identity.pageIds[0] ?? null, reason: "IDENTITY_CONFLICT",
          fields: ["Psipedia ID", "URL Psipedia"], baselineAvailable: false,
          notionChanged: null, psipediaChanged: null,
        });
        if (input.mode === "sync") {
          for (const pageId of identity.pageIds) {
            await markConflict({
              bindings: input.bindings,
              pageId,
              schema,
              page: pagesById.get(pageId),
              message: identity.reason,
            }).catch(() => undefined);
          }
        }
        continue;
      }

      if (identity.kind === "MATCH") {
        const existingPageMapping = mappingByPage.get(identity.page.id);
        if (existingPageMapping && Number(existingPageMapping.entity_id) !== entityId) {
          summary.conflicts += 1;
          appendNotionReview(summary.reviewQueue, {
            entityId, notionPageId: identity.page.id, reason: "MAPPING_CONFLICT",
            fields: ["Psipedia ID"], baselineAvailable: false,
            notionChanged: null, psipediaChanged: null,
          });
          if (input.mode === "sync") {
            await markConflict({
              bindings: input.bindings,
              pageId: identity.page.id,
              schema,
              page: pagesById.get(identity.page.id),
              message: "Notion stránka je už namapovaná na iný Psipedia záznam.",
            }).catch(() => undefined);
          }
          continue;
        }

        const page = pagesById.get(identity.page.id);
        if (!page) continue;
        const notionSnapshot = pageSnapshot(input.definition.key, page, schema);
        const notionHash = await snapshotHash(input.definition.key, notionSnapshot);
        if (notionHash !== canonicalHash) {
          const fields = differingAgendaSnapshotFields(
            input.definition.key,
            sourceSnapshot,
            notionSnapshot,
          );
          summary.conflicts += 1;
          if (summary.conflictDetails.length < 100) {
            summary.conflictDetails.push({
              entityId,
              notionPageId: page.id,
              reason: "BACKFILL_BASELINE_MISMATCH",
              fields,
            });
          }
          appendNotionReview(summary.reviewQueue, {
            entityId, notionPageId: page.id, reason: "BACKFILL_BASELINE_MISMATCH",
            fields, baselineAvailable: false, notionChanged: null, psipediaChanged: null,
          });
          if (input.mode === "sync") {
            await markConflict({
              bindings: input.bindings,
              pageId: page.id,
              schema,
              page,
              message: `Existujúci backfill záznam sa obsahovo líši od canonical Psipedia a nemá bezpečný baseline. Rozdielne polia: ${fields.join(", ") || "neznáme"}.`,
            }).catch(() => undefined);
          }
          continue;
        }

        summary.bootstrapped += 1;
        if (input.mode !== "dry-run") {
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: page.last_edited_time ?? null,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
          mapping = {
            notion_page_id: page.id,
            entity_id: entityId,
            content_hash: canonicalHash,
            notion_last_edited_time: page.last_edited_time ?? null,
            psipedia_updated_at: updatedAt,
            last_synced_at: syncedAt,
          };
          mappingByEntity.set(entityId, mapping);
          mappingByPage.set(page.id, mapping);
        }
        continue;
      }

      if (input.mode === "sync") {
        try {
          const page = await writeSourceToNotion({
            bindings: input.bindings,
            dataSourceId: target.dataSourceId,
            source,
            schema,
          });
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: page.last_edited_time ?? syncedAt,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
          summary.createdInNotion += 1;
        } catch (error) {
          logFailure(summary, { entityId, operation: "create_in_notion", error });
        }
      } else {
        summary.createdInNotion += 1;
      }
      continue;
    }

    const page = pagesById.get(mapping.notion_page_id);
    if (!page) {
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId, notionPageId: mapping.notion_page_id, reason: "MAPPING_CONFLICT",
        fields: [], baselineAvailable: false, notionChanged: null, psipediaChanged: null,
      });
      continue;
    }

    if (input.definition.key === "help-cases"
      && isHelpSyncCategoryOutOfDomain(clean(pageProperty(page, "Kategória")))) {
      // Canonical is still generic, but the mapped Notion page changed to a
      // dedicated category. Never pull that reassignment or PATCH the page.
      summary.domainBoundary.mappedNotionOutOfDomain += 1;
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId, notionPageId: page.id, reason: "OUT_OF_DOMAIN",
        fields: ["Kategória"], baselineAvailable: false,
        notionChanged: null, psipediaChanged: null,
      });
      continue;
    }

    try {
      const pageIdentity = identityPage(page);
      if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&!input.webhookMappedOnly){summary.unchanged++;continue;}
      if (pageIdentity.psipediaId && pageIdentity.psipediaId !== source.id) {
        summary.conflicts += 1;
        appendNotionReview(summary.reviewQueue, {
          entityId, notionPageId: page.id, reason: "IDENTITY_CONFLICT",
          fields: ["Psipedia ID"], baselineAvailable: false, notionChanged: null, psipediaChanged: null,
        });
        if (input.mode === "sync") {
          await markConflict({
            bindings: input.bindings,
            pageId: page.id,
            schema,
            page,
            message: "Namapovaná stránka má iné Psipedia ID.",
          });
        }
        continue;
      }
      if (pageIdentity.url && pageIdentity.url !== source.url
          && !(isHelpFieldEventAgenda(input.definition.key) &&
            input.adminChangedFields?.some(field => field === "Slug" || field === "Typ"))) {
        summary.conflicts += 1;
        appendNotionReview(summary.reviewQueue, {
          entityId, notionPageId: page.id, reason: "IDENTITY_CONFLICT",
          fields: ["URL Psipedia"], baselineAvailable: false, notionChanged: null, psipediaChanged: null,
        });
        if (input.mode === "sync") {
          await markConflict({
            bindings: input.bindings,
            pageId: page.id,
            schema,
            page,
            message: "Namapovaná stránka má inú URL Psipedia.",
          });
        }
        continue;
      }

      const notionSnapshot = pageSnapshot(input.definition.key, page, schema);
      const notionHash = await snapshotHash(input.definition.key, notionSnapshot);
      if(input.manualDirection){
        if(!input.webhookMappedOnly||!input.targetPageId||input.mode!=="sync")
          throw Error("TRANSFER_EVENTS_HELP_SCOPE_INVALID");
        const agenda=input.definition.key;
        const group=NOTION_AUTHORITY_GROUPS.find(g=>g.scope===agenda);
        if(!group)throw Error("TRANSFER_EVENTS_HELP_FIELD_CATALOG_MISSING");
        const protectedFields=fixedNotionAgendaFields(agenda);
        const confirmedPlace=agenda==="events"
          ? await hasCurrentGooglePlace(input.database,"MANAGED_EVENT",entityId)
          : agenda==="organizations"
            ? await hasCurrentOrganizationGooglePlace(input.database,entityId)
            : false;
        if(confirmedPlace)for(const field of ["Adresa","Miesto","Mesto","Okres","Kraj"])
          protectedFields.add(field);
        // Explicit import must not turn a missing Notion image into deletion
        // of a locally uploaded Admin image. Backfill Notion instead.
        const missingNotionImage = input.manualDirection === "NOTION_TO_ADMIN" &&
          needsAdminMainImageBackfill(
            agenda,
            notionSnapshot as Record<string, unknown>,
            sourceSnapshot as Record<string, unknown>,
          );
        if (missingNotionImage) protectedFields.add(NOTION_MAIN_IMAGE_FIELDS[agenda]);
        const plan=planOwnerDirectedFields({
          notion:notionSnapshot as Record<string,unknown>,
          admin:sourceSnapshot as Record<string,unknown>,
          direction:input.manualDirection,
          editablePaths:group.fields.filter(f=>!f.locked).map(f=>f.id),
          protectedPaths:protectedFields,
        });
        if(!plan.changes.length && !missingNotionImage){summary.unchanged+=1;continue}
        // Recheck the page snapshot before mutating canonical D1. A scheduled
        // webhook may have changed the source since we planned the one-shot.
        const latest=await notionRequest<NotionPage>(
          input.bindings,"/pages/"+encodeURIComponent(page.id));
        if(latest.id!==page.id||!notionPageBelongsToDataSource(latest,target.dataSourceId)
          ||await snapshotHash(agenda,pageSnapshot(agenda,latest,schema))!==notionHash)
          throw Error("TRANSFER_EVENTS_HELP_SOURCE_CHANGED");
        let resolvedSource=source;
        if(input.manualDirection==="NOTION_TO_ADMIN"){
          await applyNotionToCanonical(
            agenda,entityId,plan.desired as Record<string,ReconciliationValue>,input.database,
          );
          sources=await input.definition.load(input.database,targetEntityId);
          sourcesById=sourceById(sources);
          const reloaded=sourcesById.get(entityId);
          if(!reloaded)throw Error("TRANSFER_EVENTS_HELP_RELOAD_MISSING");
          resolvedSource=reloaded;
        }
        const verifiedSnapshot=editableSnapshot(agenda,resolvedSource.properties,schema);
        const verifiedHash=await snapshotHash(agenda,verifiedSnapshot);
        const written=await writeSourceToNotion({
          bindings:input.bindings,dataSourceId:target.dataSourceId,
          source:resolvedSource,schema,pageId:page.id,
        });
        await requireVerifiedMappedNotionWriteback({
          written,expectedPageId:page.id,agenda,schema,expectedHash:verifiedHash,
        });
        const syncedAt=new Date().toISOString();
        await saveMapping({
          database:input.database,agenda,pageId:page.id,entityId,
          hash:verifiedHash,snapshot:verifiedSnapshot,
          notionLastEditedTime:written.last_edited_time??syncedAt,
          psipediaUpdatedAt:await canonicalUpdatedAt(agenda,entityId,input.database),
          syncedAt,
        });
        if(input.manualDirection==="NOTION_TO_ADMIN")summary.pulledFromNotion++;
        else summary.pushedToNotion++;
        continue;
      }
      // Mapped Help agendas use the same explicit field-event semantics as Directory.
      // Only an owner-authenticated Admin delta or a signed Notion property ID may
      // change editorial content. No whole-profile hashes or legacy conflicts.
      if (isHelpFieldEventAgenda(input.definition.key) && input.mode === "sync"
          && input.webhookMappedOnly && !input.manualDirection
          && (input.changedPropertyIds !== undefined || input.adminChangedFields !== undefined)) {
        const agenda = input.definition.key;
        // Mapped identity is immutable in both directions. A missing ID is
        // not proof that the current Notion page still belongs to this entity.
        if (pageIdentity.psipediaId !== source.id)
          throw new Error("HELP_FIELD_EVENT_IDENTITY_MISMATCH");
        const permitted = new Set(agendaEditableFields[agenda]);
        if (agenda === "help-cases" && input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED === "true") {
          const inbound=input.changedPropertyIds!==undefined;
          const fields=inbound
            ? changedNotionHelpFields(agenda,page.properties,input.changedPropertyIds??[]).filter(field=>!HELP_CASE_V2_PROTECTED.has(field))
            : [...new Set(input.adminChangedFields??[])].filter(name=>permitted.has(name));
          const result=await syncHelpV2Fields({
            database:input.database,bindings:input.bindings,agenda,entityId,pageId:page.id,
            dataSourceId:target.dataSourceId,load:loadNotionV2HelpCases,fields,
            direction:inbound?"pull":"push",protectedFields:HELP_CASE_V2_PROTECTED,
            kind:helpCaseV2Kind,
            pull:(field,value,revision,reservation,media)=>updateHelpCaseV2NotionField({
              database:input.database,id:entityId,pageId:page.id,field,value,revision,reservation,media,
            }),
            encode:values=>encodeProperties(values,schema),
          });
          if(result.failed.length)throw Error("HELP_CASE_V2_FIELDS_PENDING: "+result.failed.join(","));
          if(result.pulled)summary.pulledFromNotion++;
          else if(result.pushed)summary.pushedToNotion++;
          else summary.unchanged++;
          continue;
        }
        if (agenda === "lost-found" && input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED === "true") {
          const inbound=input.changedPropertyIds!==undefined;
          const fields=inbound
            ? changedNotionHelpFields(agenda,page.properties,input.changedPropertyIds??[]).filter(field=>!LOST_FOUND_V2_PROTECTED.has(field))
            : [...new Set(input.adminChangedFields??[])].filter(name=>permitted.has(name));
          const result=await syncHelpV2Fields({
            database:input.database,bindings:input.bindings,agenda,entityId,pageId:page.id,
            dataSourceId:target.dataSourceId,load:loadNotionBulkLostFound,fields,
            direction:inbound?"pull":"push",protectedFields:LOST_FOUND_V2_PROTECTED,
            kind:lostFoundV2Kind,
            pull:(field,value,revision,reservation,media)=>updateLostFoundV2NotionField({
              database:input.database,id:entityId,pageId:page.id,field,value,revision,reservation,media,
            }),
            encode:values=>encodeProperties(values,schema),
          });
          if(result.failed.length)throw Error("LOST_FOUND_V2_FIELDS_PENDING: "+result.failed.join(","));
          if(result.pulled)summary.pulledFromNotion++;
          else if(result.pushed)summary.pushedToNotion++;
          else summary.unchanged++;
          continue;
        }
        if (agenda === "adoptions" && input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED === "true") {
          const inbound=input.changedPropertyIds!==undefined;
          const fields=inbound
            ? changedNotionHelpFields(agenda,page.properties,input.changedPropertyIds??[])
            : [...new Set(input.adminChangedFields??[])].filter(name=>permitted.has(name));
          const gallery=page.properties?.["Galéria"] as {id?:string}|undefined;
          if(inbound&&input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&(input.changedPropertyIds??[]).some(id=>id==="Galéria"||id===gallery?.id))fields.push("Galéria");
          const result=await syncHelpV2Fields({
            database:input.database,bindings:input.bindings,agenda,entityId,pageId:page.id,
            dataSourceId:target.dataSourceId,load:loadNotionV2Adoptions,fields,
            direction:inbound?"pull":"push",protectedFields:new Set(["Slug","Stav"]),
            kind:field=>field==="Galéria"?"gallery":field==="Vek mesiace"||field==="Hmotnosť"?"number":
              field==="Kríženec"?"checkbox":field==="Dátum narodenia"?"date":
              isAdoptionV2Field(field)||field==="Slug"||field==="Stav"?"text":undefined,
            pull:(field,value,revision,reservation,media)=>updateAdoptionV2NotionField({
              database:input.database,id:entityId,pageId:page.id,field,value,revision,reservation,media,
            }),
            encode:values=>encodeProperties(values,schema),
          });
          if(result.failed.length)throw Error("ADOPTION_V2_FIELDS_PENDING: "+result.failed.join(","));
          if(result.pulled)summary.pulledFromNotion++;
          else if(result.pushed)summary.pushedToNotion++;
          else summary.unchanged++;
          continue;
        }
        if (agenda === "organizations" && input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED === "true") {
          const inbound = input.changedPropertyIds !== undefined;
          const fields = inbound
            ? changedNotionHelpFields(agenda, page.properties, input.changedPropertyIds ?? [])
            : [...new Set(input.adminChangedFields ?? [])].filter(name => permitted.has(name));
          const result = await syncOrganizationV2Fields({
            database: input.database, bindings: input.bindings, entityId,
            pageId: page.id, dataSourceId: target.dataSourceId,
            fields, direction: inbound ? "pull" : "push",
            encode: values => encodeProperties(values, schema),
          });
          if (result.failed.length) throw Error("ORGANIZATION_V2_FIELDS_PENDING: " + result.failed.join(","));
          if (result.pulled) summary.pulledFromNotion++;
          else if (result.pushed) summary.pushedToNotion++;
          else summary.unchanged++;
          continue;
        }
        if (input.changedPropertyIds !== undefined) {
          const fields = changedNotionHelpFields(agenda, page.properties, input.changedPropertyIds);
          let live = sourceSnapshot;
          let applied = 0;
          const failed: string[] = [];
          for (const field of fields) {
            try {
              // Re-read the latest canonical profile BEFORE each field commit.
              // Another Admin save must not be reverted by an older webhook.
              const latestRows = await input.definition.load(input.database, entityId);
              const latestSource = latestRows.find(item => sourceId(item) === entityId);
              if (!latestSource) throw new Error("HELP_EVENT_CANONICAL_MISSING");
              live = editableSnapshot(agenda, latestSource.properties, schema);
              if (sameHelpFieldValue(agenda, field, live[field], notionSnapshot[field]))
                continue;
              await applyNotionToCanonical(
                agenda, entityId, helpFieldSnapshot(live, notionSnapshot, field), input.database,
              );
              const rows = await input.definition.load(input.database, entityId);
              const reloaded = rows.find(item => sourceId(item) === entityId);
              if (!reloaded) throw new Error("HELP_EVENT_RELOAD_MISSING");
              const updated = editableSnapshot(agenda, reloaded.properties, schema);
              if (!sameHelpFieldValue(agenda, field, updated[field], notionSnapshot[field]))
                throw new Error("HELP_EVENT_FIELD_VERIFY_FAILED");
              live = updated;
              applied++;
            } catch (error) {
              console.error("HELP_NOTION_FIELD_EVENT_FAILED", agenda, entityId, field, error);
              failed.push(field);
            }
          }
          if (failed.length) throw new Error("HELP_FIELD_EVENTS_PENDING: " + failed.join(","));
          if (fields.length) {
            // A field receipt is NOT a record-wide common baseline.
            await patchPage(input.bindings, page.id, encodeProperties({
              "Sync stav": "Synchronizované",
              "Sync chyba": "",
              "Posledný sync": new Date().toISOString(),
            }, schema));
          }
          if (applied) summary.pulledFromNotion++;
          else summary.unchanged++;
          continue;
        }
        const fields = [...new Set(input.adminChangedFields ?? [])].filter(name => permitted.has(name));
        // A changed Admin field absent from Notion is PENDING, never "synced".
        const missing = fields.filter(name => !schema[name] ||
          !Object.hasOwn(page.properties ?? {}, name));
        if (missing.length) throw new Error("HELP_ADMIN_FIELD_SCHEMA_MISSING: " + missing.join(","));
        if (!fields.length) {
          summary.unchanged++;
          continue;
        }
        const values: Record<string, ReconciliationValue> = Object.fromEntries(
          fields.map(name => [name, sourceSnapshot[name] ?? null]),
        );
        const patch = encodeProperties({
          ...values,
          // A successful targeted Admin write must refresh the Notion receipt
          // in the same PATCH, not leave a stale green status/timestamp.
          "Sync stav": "Synchronizované",
          "Sync chyba": "",
          "Posledný sync": new Date().toISOString(),
        }, schema);
        if (fields.includes("Slug") || (agenda === "lost-found" && fields.includes("Typ"))) {
          if (!schema["URL Psipedia"]) throw new Error("HELP_ADMIN_URL_SCHEMA_MISSING");
          Object.assign(patch, encodeProperties({ "URL Psipedia": source.url }, schema));
        }
        const changed = selectiveNotionProperties(page.properties ?? {}, patch);
        if (!changed) {
          summary.unchanged++;
          continue;
        }
        const written = await patchPage(input.bindings, page.id, changed);
        const verified = written.properties ? written : await notionRequest<NotionPage>(
          input.bindings, "/pages/" + encodeURIComponent(page.id));
        if (verified.id !== page.id || !notionPageBelongsToDataSource(verified, target.dataSourceId)
          || fields.some(field =>
            agenda === "lost-found" && field === "Naposledy videný"
              ? stableAgendaSnapshotJson(agenda, { [field]: pageProperty(verified, field) ?? "" }) !==
                stableAgendaSnapshotJson(agenda, { [field]: sourceSnapshot[field] ?? "" })
              : JSON.stringify(pageProperty(verified, field) ?? null) !==
                JSON.stringify(sourceSnapshot[field] ?? null))
          || ((fields.includes("Slug") || (agenda === "lost-found" && fields.includes("Typ")))
            && pageProperty(verified, "URL Psipedia") !== source.url)) {
          throw new Error("HELP_ADMIN_FIELD_ECHO_MISMATCH");
        }
        summary.pushedToNotion++;
        continue;
      }
      // In authority mode no mapped profile may fall through to a legacy record-wide merge.
      if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){summary.unchanged++;continue;}
      const extensionFields = notionSeoSchemaExtensionFields(input.definition.key);

      if (
        extensionFields.length
        && notionHash !== canonicalHash
        && notionSeoSchemaExtensionIsDefault(input.definition.key, notionSnapshot)
      ) {
        const extensionFieldSet = new Set<string>(extensionFields);
        const legacySourceSnapshot = Object.fromEntries(
          Object.entries(sourceSnapshot).filter(([name]) => !extensionFieldSet.has(name)),
        ) as Record<string, ReconciliationValue>;
        const legacyNotionSnapshot = Object.fromEntries(
          Object.entries(notionSnapshot).filter(([name]) => !extensionFieldSet.has(name)),
        ) as Record<string, ReconciliationValue>;
        const legacyCanonicalHash = await snapshotHash(input.definition.key, legacySourceSnapshot);
        const legacyNotionHash = await snapshotHash(input.definition.key, legacyNotionSnapshot);

        if (
          mapping.content_hash === legacyCanonicalHash
          && mapping.content_hash === legacyNotionHash
        ) {
          if (input.mode !== "sync") {
            summary.pushedToNotion += 1;
            continue;
          }
          const written = await writeSourceToNotion({
            bindings: input.bindings,
            dataSourceId: target.dataSourceId,
            source,
            schema,
            pageId: page.id,
          });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: input.definition.key,
  schema, expectedHash: canonicalHash,
});
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: written.last_edited_time ?? syncedAt,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
          summary.pushedToNotion += 1;
          continue;
        }
      }

      // Legacy event mappings predate psipedia_updated_at and are not a safe
      // bidirectional baseline. Adopt them only when both snapshots agree.
      if (!mapping.psipedia_updated_at) {
        if (notionHash !== canonicalHash) {
          summary.conflicts += 1;
          appendNotionReview(summary.reviewQueue, {
            entityId, notionPageId: page.id, reason: "LEGACY_BASELINE_MISMATCH",
            fields: differingAgendaSnapshotFields(input.definition.key, sourceSnapshot, notionSnapshot),
            baselineAvailable: false, notionChanged: null, psipediaChanged: null,
          });
          if (input.mode === "sync") {
            await markConflict({
              bindings: input.bindings,
              pageId: page.id,
              schema,
              page,
              message: "Legacy mapping nemá bidirectional baseline a obe strany sa obsahovo líšia.",
            });
          }
          continue;
        }
        summary.bootstrapped += 1;
        if (input.mode !== "dry-run") {
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: page.last_edited_time ?? null,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
        }
        continue;
      }

      const decision = decideBidirectionalChange({
        baselineHash: mapping.content_hash,
        notionHash,
        psipediaHash: canonicalHash,
      });

      // Fail-closed three-way reconciliation. Legacy hashes have no per-field
      // provenance; with no verified baseline we refuse even one-sided edits.
      // Keep the existing separately owner-approved priority modes usable;
      // the default path uses fail-closed per-field reconciliation instead.
      const legacyPriorityEnabled = input.definition.key === "events"
        ? notionEventPriorityAEnabled(input.bindings.NOTION_EVENTS_NOTION_PRIORITY_A_ENABLED) && !hasExplicitAuthority
        : gemini22PriorityEnabled(input.bindings.NOTION_GEMINI_22_PRIORITY_A_ENABLED) && !hasExplicitAuthority;
      if (decision.decision !== "UNCHANGED" && !legacyPriorityEnabled) {
        const agenda = input.definition.key;
        const storedBaseline = await readProfileFieldBaseline({
          database: input.database, agenda, entityId, pageId: page.id,
          expectedHash: mapping.content_hash,
        });
        // An unchanged canonical or Notion snapshot authenticates the
        // last common field values, even before the optional baseline D1
        // schema exists. Two divergent sides with no persisted proof
        // remain an explicit review conflict.
        let baseline = trustedProfileBaselineFromHashes({
          recorded: storedBaseline, notion: notionSnapshot, psipedia: sourceSnapshot,
          mappingHash: mapping.content_hash, notionHash, psipediaHash: canonicalHash,
        });
        // Migration 0160 expanded the Notion editable snapshot without
        // changing existing mapping hashes. Reconstruct a previous baseline
        // only if an OLD-schema snapshot still matches the verified hash.
        // New Notion fields start empty; no unrelated fields are guessed.
        if (agenda === "events" && EVENT_NOTION_CONTACT_FIELDS.every((field) => Boolean(schema[field]))) {
          if (baseline) {
            baseline = extendEventContactBaseline(baseline);
          } else {
            const oldNotion = withoutEventContactFields(notionSnapshot);
            const oldAdmin = withoutEventContactFields(sourceSnapshot);
            if (await snapshotHash("events", oldNotion) === mapping.content_hash) {
              baseline = extendEventContactBaseline(oldNotion);
            } else if (await snapshotHash("events", oldAdmin) === mapping.content_hash) {
              baseline = extendEventContactBaseline(oldAdmin);
            }
          }
        }
        // Podujatia: the newly created SEO keyword does not exist in legacy
        // per-profile hashes. Authenticate the previous baseline using the
        // exact old hash; never guess other fields or adopt two-sided edits.
        if (agenda === "events" && schema[EVENT_NOTION_FOCUS_KEYWORD]) {
          if (baseline) {
            baseline = extendEventFocusKeywordBaseline(baseline);
          } else {
            const previousNotion = withoutEventFocusKeyword(notionSnapshot);
            const previousAdmin = withoutEventFocusKeyword(sourceSnapshot);
            const olderNotion = withoutEventContactFields(previousNotion);
            const olderAdmin = withoutEventContactFields(previousAdmin);
            for (const candidate of [previousNotion, previousAdmin, olderNotion, olderAdmin]) {
              if (await snapshotHash("events", candidate) !== mapping.content_hash) continue;
              baseline = extendEventFocusKeywordBaseline(
                extendEventContactBaseline(candidate),
              );
              break;
            }
          }
        }
        // Migration 0162 introduced Krátky popis after existing Lost/Found
        // page hashes were persisted. Trust an old baseline ONLY when the
        // exact previous hash matches without the newly added property.
        // The new field starts empty; never overwrite a real later edit.
        if (agenda === "lost-found" && schema[LOST_FOUND_SHORT_DESCRIPTION_FIELD]) {
          if (baseline) {
            baseline = extendLostFoundShortDescriptionBaseline(baseline);
          } else {
            for (const candidate of [
              withoutLostFoundShortDescription(notionSnapshot),
              withoutLostFoundShortDescription(sourceSnapshot),
            ]) {
              if (await snapshotHash("lost-found", candidate) !== mapping.content_hash) continue;
              baseline = extendLostFoundShortDescriptionBaseline(candidate);
              break;
            }
          }
        }
        // One shared field contract for UI and reconciliation. Safe Notion
        // edits may control event classification and unconfirmed addresses,
        // but never bypass canonical publication, identity or privacy locks.
        const protectedFields = fixedNotionAgendaFields(agenda);
        const currentGooglePlace = agenda === "events"
          ? await hasCurrentGooglePlace(input.database, "MANAGED_EVENT", entityId)
          : agenda === "organizations"
            ? await hasCurrentOrganizationGooglePlace(input.database, entityId)
            : false;
        if (currentGooglePlace) {
          for (const field of ["Adresa", "Miesto", "Mesto", "Okres", "Kraj"]) protectedFields.add(field);
        }
        const resolution = reconcileProfileFields({
          baseline,
          notion: agenda === "events" && baseline
            ? ignoreUnverifiedEmptyNotionEventKeyword(
                ignoreUnverifiedEmptyNotionEventContacts(notionSnapshot, baseline),
                baseline,
              )
            : notionSnapshot,
          psipedia: sourceSnapshot, protectedFields,
          canonicalFieldsWin: true, authorities: fieldAuthorities,
          // Match Directory: a verified actual change outranks stale source preference.
          changedSideWins: true,
          verifiedDeletes: agenda === "lost-found"
            ? verifiedLostFoundShortDescriptionDeletes(baseline, notionSnapshot, sourceSnapshot)
            : undefined,
          // Existing Events/Help hash comparison already trims strings and
          // normalizes timezone-aware lost/found instants. Apply the same
          // semantics to field-level change detection, not just record hashes.
          equalField: (path, left, right) =>
            stableAgendaSnapshotJson(agenda, { [path]: left })
            === stableAgendaSnapshotJson(agenda, { [path]: right }),
        });
        if (resolution.kind === "CONFLICT") {
          summary.conflicts += 1;
          appendNotionReview(summary.reviewQueue, {
            entityId, notionPageId: page.id, reason: "BIDIRECTIONAL_CONFLICT",
            fields: resolution.conflicts.map((c) => c.field),
            baselineAvailable: Boolean(baseline),
            notionChanged: decision.notionChanged, psipediaChanged: decision.psipediaChanged,
          });
          if (input.mode === "sync") {
            await markConflict({
              bindings: input.bindings, pageId: page.id, schema, page,
              message: "LOSSLESS_FIELD_REVIEW_REQUIRED: " +
                resolution.conflicts.map((c) => c.field + ":" + c.reason).join(", ").slice(0, 1300),
            });
          }
          continue;
        }
        const merged = resolution.merged as Record<string, ReconciliationValue>;
        const changed = differingAgendaSnapshotFields(agenda, sourceSnapshot, merged);
        if (input.mode !== "sync") {
          if (changed.length) summary.pulledFromNotion += 1;
          else summary.pushedToNotion += 1;
          continue;
        }
        let resolvedSource = source;
        if (changed.length) {
          await applyNotionToCanonical(agenda, entityId, merged, input.database);
          sources = await input.definition.load(input.database, input.webhookMappedOnly ? targetEntityId : undefined);
          sourcesById = sourceById(sources);
          const reloaded = sourcesById.get(entityId);
          if (!reloaded) throw new Error("CANONICAL_MISSING_AFTER_FIELD_RECONCILIATION");
          resolvedSource = reloaded;
        }
        const verifiedSnapshot = editableSnapshot(agenda, resolvedSource.properties, schema);
        const verifiedHash = await snapshotHash(agenda, verifiedSnapshot);
        const written = await writeSourceToNotion({
          bindings: input.bindings, dataSourceId: target.dataSourceId,
          source: resolvedSource, schema, pageId: page.id, existingPage: page,
        });
        // A returned Notion page may be stale or partial. Never advance the
        // common mapping hash unless its editorial payload matches canonical.
        // Otherwise the next run could mistake an unacknowledged write for
        // a successful synchronization.
        if (written.id !== page.id) throw new Error("NOTION_EDITORIAL_WRITEBACK_ECHO_MISMATCH");
        if (!written.properties ||
            await snapshotHash(agenda, pageSnapshot(agenda, written, schema)) !== verifiedHash) {
          throw new Error("NOTION_EDITORIAL_WRITEBACK_ECHO_MISMATCH");
        }
        const syncedAt = new Date().toISOString();
        await saveMapping({
          database: input.database, agenda, pageId: page.id, entityId,
          hash: verifiedHash,
          snapshot: verifiedSnapshot,
          notionLastEditedTime: written.last_edited_time ?? syncedAt,
          psipediaUpdatedAt: await canonicalUpdatedAt(agenda, entityId, input.database),
          syncedAt,
        });
        if (changed.length) summary.pulledFromNotion += 1;
        else summary.pushedToNotion += 1;
        continue;
      }

      // Approved Events-only precedence (NOT applied to Help/Organizations).
      // This reconciles actual two-sided changes and also prevents a later
      // canonical-only edit from silently overwriting filled Notion editorial data.
      // Retain identity/publication authority and the current Google Places lock.
      if (input.definition.key === "events"
        && decision.decision !== "UNCHANGED"
        && !hasExplicitAuthority
        && notionEventPriorityAEnabled(input.bindings.NOTION_EVENTS_NOTION_PRIORITY_A_ENABLED)) {
        const confirmedGooglePlace = await hasCurrentGooglePlace(
          input.database, "MANAGED_EVENT", entityId,
        );
        const desired = mergeNotionEventPriority({
          canonical: sourceSnapshot,
          notion: notionSnapshot,
          confirmedGooglePlace,
        });
        const changedFields = differingAgendaSnapshotFields(
          "events", sourceSnapshot, desired,
        );

        if (input.mode !== "sync") {
          // Dry-run is strictly non-mutating. Preserve visible conflict
          // diagnostics instead of incorrectly reporting an applied repair.
          if (decision.decision === "CONFLICT") {
            summary.conflicts += 1;
            appendNotionReview(summary.reviewQueue, {
              entityId, notionPageId: page.id, reason: "BIDIRECTIONAL_CONFLICT",
              fields: differingAgendaSnapshotFields("events", sourceSnapshot, notionSnapshot),
              baselineAvailable: true, notionChanged: decision.notionChanged,
              psipediaChanged: decision.psipediaChanged,
            });
          }
          if (changedFields.length) summary.pulledFromNotion += 1;
          else summary.pushedToNotion += 1;
          continue;
        }

        let resolvedSource = source;
        if (changedFields.length) {
          await applyNotionToCanonical("events", entityId, desired, input.database);
          sources = await input.definition.load(input.database, input.webhookMappedOnly ? targetEntityId : undefined);
          sourcesById = sourceById(sources);
          const reloaded = sourcesById.get(entityId);
          if (!reloaded) throw new Error("Canonical event missing after approved Notion merge.");
          resolvedSource = reloaded;
        }

        // Export the actual canonical snapshot back to Notion, including
        // preserved values and protected Google coordinates/Place identity.
        // Refresh the baseline only AFTER this PATCH succeeds.
        const written = await writeSourceToNotion({
          bindings: input.bindings,
          dataSourceId: target.dataSourceId,
          source: resolvedSource,
          schema,
          pageId: page.id,
        });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: "events",
  schema, expectedHash: await snapshotHash("events", editableSnapshot("events", resolvedSource.properties, schema)),
});
        const syncedAt = new Date().toISOString();
        await saveMapping({
          database: input.database,
          agenda: "events",
          pageId: page.id,
          entityId,
          hash: await snapshotHash("events", editableSnapshot("events", resolvedSource.properties, schema)),
          notionLastEditedTime: written.last_edited_time ?? syncedAt,
          psipediaUpdatedAt: await canonicalUpdatedAt("events", entityId, input.database),
          syncedAt,
        });
        if (changedFields.length) summary.pulledFromNotion += 1;
        else summary.pushedToNotion += 1;
        continue;
      }

      // 10 Directory categories use the separate Directory synchronizer.
      // Four Help adapters cover all six Gemini Help category routes.
      if (input.definition.key !== "events"
        && decision.decision !== "UNCHANGED"
        && !hasExplicitAuthority
        && gemini22PriorityEnabled(input.bindings.NOTION_GEMINI_22_PRIORITY_A_ENABLED)) {
        const agenda = input.definition.key;
        const confirmedGooglePlace = agenda === "organizations"
          ? await hasCurrentOrganizationGooglePlace(input.database, entityId)
          : false;
        const desired = mergeGeminiHelpPriority({
          agenda,
          canonical: sourceSnapshot,
          notion: notionSnapshot,
          confirmedGooglePlace,
        });
        // The legacy Notion-filled-values priority path normally ignores
        // empty properties. Preserve that rule for every existing field, but
        // let an independently verified one-sided deletion of the optional
        // new short description reach both D1 and Notion.
        if (agenda === "lost-found" && schema[LOST_FOUND_SHORT_DESCRIPTION_FIELD]) {
          const recorded = await readProfileFieldBaseline({
            database: input.database, agenda, entityId, pageId: page.id,
            expectedHash: mapping.content_hash,
          });
          let verified = trustedProfileBaselineFromHashes({
            recorded, notion: notionSnapshot, psipedia: sourceSnapshot,
            mappingHash: mapping.content_hash, notionHash, psipediaHash: canonicalHash,
          });
          if (!verified) {
            for (const candidate of [
              withoutLostFoundShortDescription(notionSnapshot),
              withoutLostFoundShortDescription(sourceSnapshot),
            ]) {
              if (await snapshotHash("lost-found", candidate) !== mapping.content_hash) continue;
              verified = extendLostFoundShortDescriptionBaseline(candidate);
              break;
            }
          }
          const deletes = verifiedLostFoundShortDescriptionDeletes(
            verified, notionSnapshot, sourceSnapshot,
          );
          if (deletes.has("notion:" + LOST_FOUND_SHORT_DESCRIPTION_FIELD)
            || deletes.has("psipedia:" + LOST_FOUND_SHORT_DESCRIPTION_FIELD)) {
            desired[LOST_FOUND_SHORT_DESCRIPTION_FIELD] = "";
          }
        }
        const changedFields = differingAgendaSnapshotFields(agenda, sourceSnapshot, desired);

        if (input.mode !== "sync") {
          if (decision.decision === "CONFLICT") {
            summary.conflicts += 1;
            appendNotionReview(summary.reviewQueue, {
              entityId, notionPageId: page.id, reason: "BIDIRECTIONAL_CONFLICT",
              fields: differingAgendaSnapshotFields(agenda, sourceSnapshot, notionSnapshot),
              baselineAvailable: true, notionChanged: decision.notionChanged,
              psipediaChanged: decision.psipediaChanged,
            });
          }
          if (changedFields.length) summary.pulledFromNotion += 1;
          else summary.pushedToNotion += 1;
          continue;
        }

        let resolvedSource = source;
        if (changedFields.length) {
          // Existing canonical adapters enforce review, private contacts,
          // publication and moderation lifecycle independently.
          await applyNotionToCanonical(agenda, entityId, desired, input.database);
          sources = await input.definition.load(input.database, input.webhookMappedOnly ? targetEntityId : undefined);
          sourcesById = sourceById(sources);
          const reloaded = sourcesById.get(entityId);
          if (!reloaded) throw new Error("Canonical Help item missing after Notion priority merge.");
          resolvedSource = reloaded;
        }
        const written = await writeSourceToNotion({
          bindings: input.bindings,
          dataSourceId: target.dataSourceId,
          source: resolvedSource,
          schema,
          pageId: page.id,
        });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: agenda,
  schema, expectedHash: await snapshotHash(agenda, editableSnapshot(agenda, resolvedSource.properties, schema)),
});
        const syncedAt = new Date().toISOString();
        await saveMapping({
          database: input.database,
          agenda,
          pageId: page.id,
          entityId,
          hash: await snapshotHash(agenda, editableSnapshot(agenda, resolvedSource.properties, schema)),
          notionLastEditedTime: written.last_edited_time ?? syncedAt,
          psipediaUpdatedAt: await canonicalUpdatedAt(agenda, entityId, input.database),
          syncedAt,
        });
        if (changedFields.length) summary.pulledFromNotion += 1;
        else summary.pushedToNotion += 1;
        continue;
      }

      if (decision.decision === "CONFLICT") {
        summary.conflicts += 1;
        const fields = differingAgendaSnapshotFields(
          input.definition.key, sourceSnapshot, notionSnapshot,
        );
        appendNotionReview(summary.reviewQueue, {
          entityId, notionPageId: page.id, reason: "BIDIRECTIONAL_CONFLICT",
          fields, baselineAvailable: true,
          notionChanged: decision.notionChanged, psipediaChanged: decision.psipediaChanged,
        });
        const conflictMessage = "CONFLICT: Od posledného úspešného syncu sa zmenil Notion aj canonical Psipedia.";
        if (input.mode === "sync" && (
          clean(pageProperty(page, "Sync chyba")) !== conflictMessage
          || clean(pageProperty(page, "Sync stav")) !== "Chyba"
        )) {
          await markConflict({
            bindings: input.bindings,
            pageId: page.id,
            schema,
            page,
            message: conflictMessage.slice("CONFLICT: ".length),
          });
        }
        continue;
      }

      if (decision.decision === "UNCHANGED") {
        summary.unchanged += 1;
        // Equal snapshots prove their common field values, including for
        // legacy mappings; never adopt when the sides differ.
        if (notionHash === canonicalHash && input.mode === "sync"
          && mapping.content_hash === canonicalHash) {
          await recordProfileFieldBaseline({
            database: input.database, agenda: input.definition.key,
            entityId, pageId: page.id, hash: canonicalHash,
            snapshot: sourceSnapshot,
            syncedAt: new Date().toISOString(),
          });
        }
        // A prior conflict must not remain sticky once BOTH current editorial
        // snapshots are equal. Never clear another kind of validation failure.
        if (canClearResolvedNotionConflict({
          canonicalHash, notionHash,
          syncStatus: clean(pageProperty(page, "Sync stav")),
          syncError: clean(pageProperty(page, "Sync chyba")),
        })) {
          summary.staleConflictCandidates += 1;
          if (input.mode === "sync") {
            const syncedAt = new Date().toISOString();
            const written = await patchPage(input.bindings, page.id, encodeProperties({
              "Sync stav": "Synchronizované",
              "Sync chyba": "",
              "Posledný sync": syncedAt,
            }, schema));
            await saveMapping({
              database: input.database,
              agenda: input.definition.key,
              pageId: page.id,
              entityId,
              hash: canonicalHash,
              notionLastEditedTime: written.last_edited_time ?? syncedAt,
              psipediaUpdatedAt: await canonicalUpdatedAt(input.definition.key, entityId, input.database),
              syncedAt,
            });
            summary.resolvedConflictFlags += 1;
          }
          continue;
        }
        if (input.mode !== "dry-run" && pageIdentity.psipediaId !== source.id) {
          const written = await writeSourceToNotion({
            bindings: input.bindings,
            dataSourceId: target.dataSourceId,
            source,
            schema,
            pageId: page.id,
          });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: input.definition.key,
  schema, expectedHash: canonicalHash,
});
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: written.last_edited_time ?? syncedAt,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
        } else if (input.mode !== "dry-run" && mapping.content_hash !== canonicalHash) {
          // Schema-only expansion can change both snapshot hashes while leaving
          // both canonical sides equal. Adopt that equal state as the new
          // baseline instead of manufacturing a conflict.
          const syncedAt = new Date().toISOString();
          const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
          await saveMapping({
            database: input.database,
            agenda: input.definition.key,
            pageId: page.id,
            entityId,
            hash: canonicalHash,
            notionLastEditedTime: page.last_edited_time ?? syncedAt,
            psipediaUpdatedAt: updatedAt,
            syncedAt,
          });
        }
        continue;
      }

      if (input.mode !== "sync") {
        if (decision.decision === "PULL_NOTION") summary.pulledFromNotion += 1;
        else summary.pushedToNotion += 1;
        continue;
      }

      if (decision.decision === "PULL_NOTION") {
        await applyNotionToCanonical(
          input.definition.key,
          entityId,
          pageSnapshot(input.definition.key, page, schema),
          input.database,
        );
        sources = await input.definition.load(input.database, input.webhookMappedOnly ? targetEntityId : undefined);
        sourcesById = sourceById(sources);
        const updatedSource = sourcesById.get(entityId);
        if (!updatedSource) throw new Error("Canonical záznam po Notion update zmizol.");
        const updatedHash = await snapshotHash(input.definition.key, editableSnapshot(input.definition.key, updatedSource.properties, schema));
        const written = await writeSourceToNotion({
          bindings: input.bindings,
          dataSourceId: target.dataSourceId,
          source: updatedSource,
          schema,
          pageId: page.id,
        });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: input.definition.key,
  schema, expectedHash: updatedHash,
});
        const syncedAt = new Date().toISOString();
        const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
        await saveMapping({
          database: input.database,
          agenda: input.definition.key,
          pageId: page.id,
          entityId,
          hash: updatedHash,
          snapshot: editableSnapshot(input.definition.key, updatedSource.properties, schema),
          notionLastEditedTime: written.last_edited_time ?? syncedAt,
          psipediaUpdatedAt: updatedAt,
          syncedAt,
        });
        summary.pulledFromNotion += 1;
        continue;
      }

      const written = await writeSourceToNotion({
        bindings: input.bindings,
        dataSourceId: target.dataSourceId,
        source,
        schema,
        pageId: page.id,
      });
await requireVerifiedMappedNotionWriteback({
  written, expectedPageId: page.id, agenda: input.definition.key,
  schema, expectedHash: canonicalHash,
});
      const syncedAt = new Date().toISOString();
      const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
      await saveMapping({
        database: input.database,
        agenda: input.definition.key,
        pageId: page.id,
        entityId,
        hash: canonicalHash,
        notionLastEditedTime: written.last_edited_time ?? syncedAt,
        psipediaUpdatedAt: updatedAt,
        syncedAt,
      });
      summary.pushedToNotion += 1;
    } catch (error) {
      logFailure(summary, {
        entityId,
        notionPageId: mapping.notion_page_id,
        operation: "sync_mapped",
        error,
      });
    }
  }

  // Import new Notion rows after all existing canonical identities have been
  // adopted. Title is never used as identity.
  mappings = input.mode === "dry-run" ? mappings : await loadMappings(input.database, input.definition.key,
    input.webhookMappedOnly ? input.targetPageId : undefined);
  const mappedPageIds = new Set(mappings.map((mapping) => mapping.notion_page_id));

  for (const page of writablePages) {
    if (input.targetPageId && page.id !== input.targetPageId) continue;
    if (mappedPageIds.has(page.id)) continue;
    // The generic Help editor does not own these categories, even when an
    // unlinked Notion page is Ready or has trusted Gemini provenance.
    if (input.definition.key === "help-cases"
      && isHelpSyncCategoryOutOfDomain(clean(pageProperty(page, "Kategória")))) {
      summary.domainBoundary.unmappedOutOfDomain += 1;
      continue;
    }
    const psipediaId = clean(pageProperty(page, "Psipedia ID"));
    if (psipediaId) continue;
    const values = pageSnapshot(input.definition.key, page, schema);
    // Immutable signed-worker provenance, never a user-editable description tag.
    const provenance = await input.database.prepare(
      "SELECT stable_key,import_agenda,notion_data_source_id,canonical_entity_id " +
      "FROM gemini_notion_created_pages WHERE notion_page_id=?"
    ).bind(page.id).first<{
      stable_key: string; import_agenda: string; notion_data_source_id: string;
      canonical_entity_id: number | null;
    }>();
    if (provenance && (
      provenance.import_agenda !== input.definition.key ||
      provenance.notion_data_source_id.replaceAll("-", "").toLowerCase() !==
        target.dataSourceId.replaceAll("-", "").toLowerCase() ||
      geminiImportAgenda(provenance.stable_key) !== input.definition.key ||
      provenance.canonical_entity_id !== null
    )) {
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId: null, notionPageId: page.id, reason: "GEMINI_PROVENANCE_MISMATCH",
        fields: ["Psipedia ID"], baselineAvailable: false,
        notionChanged: null, psipediaChanged: null,
      });
      continue;
    }
    const trustedGemini = Boolean(provenance);
    const operatorLegacy = Boolean(!trustedGemini && input.reviewedLegacy &&
      input.targetPageId === page.id);
    const privateImport = trustedGemini || operatorLegacy;
    const staged=input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text";
    if (privateImport && !trustedGeminiSourceIsPrivateDraft(input.definition.key, values)) {
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId: null, notionPageId: page.id, reason: "GEMINI_PRIVATE_DRAFT_REQUIRED",
        fields: ["Stav", "Psipedia stav"], baselineAvailable: false,
        notionChanged: null, psipediaChanged: null,
      });
      continue;
    }
    if (!trustedGemini && !input.reviewedLegacy &&
        clean(pageProperty(page, "Vytvoril")) === "Gemini automatizácia") {
      // A Notion text property does not establish signed worker provenance.
      summary.unchanged += 1;
      continue;
    }
    if (trustedGemini) {
      const [section, subcategory] = provenance!.stable_key.split(".");
      const expected = notionCategoryValue(section, subcategory);
      const actual = input.definition.key === "events" ? clean(values["Typ podujatia"])
        : input.definition.key === "help-cases" ? clean(values["Kategória"])
        : input.definition.key === "organizations" ? clean(values["Typ"]) : "";
      const categoryInvalid = (
        (input.definition.key === "events" || input.definition.key === "help-cases") &&
          (!expected || actual !== expected)
      ) || (input.definition.key === "organizations" && actual !== "SHELTER");
      if (categoryInvalid) {
        summary.conflicts += 1;
        appendNotionReview(summary.reviewQueue, {
          entityId: null, notionPageId: page.id, reason: "GEMINI_CATEGORY_MISMATCH",
          fields: ["Typ podujatia", "Kategória", "Typ"],
          baselineAvailable: false, notionChanged: null, psipediaChanged: null,
        });
        continue;
      }
    }
    if (!privateImport && input.reviewedLegacy && input.definition.key === "lost-found" && (
      values["Latitude"] != null && values["Latitude"] !== "" ||
      values["Longitude"] != null && values["Longitude"] !== "" ||
      clean(values["Verejný kontakt"]) ||
      clean(values["Miesto"]) !== clean(values["Mesto"])
    )) {
      // Never discard protected Notion evidence by overwriting it from a
      // sanitized public canonical snapshot. Require explicit private review.
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId: null, notionPageId: page.id,
        reason: "GEMINI_LOST_FOUND_PRIVACY_REVIEW_REQUIRED",
        fields: ["Latitude", "Longitude", "Miesto", "Verejný kontakt"],
        baselineAvailable: false, notionChanged: null, psipediaChanged: null,
      });
      continue;
    }
    // Internal Gemini moderation is separate from public draft/published.
    // Never auto-import an unapproved/rejected source-evidenced Help concept.
    // Keep unmarked, pre-existing manual Notion imports compatible.
    if (!privateImport && input.definition.key === "help-cases" &&
        !helpCaseMayEnterCanonicalSync(
          pageProperty(page, GEMINI_HELP_REVIEW_PROPERTY), values["Popis"])) {
      summary.unchanged += 1;
      continue;
    }
    if (!privateImport && !readyForCreate(input.definition.key, values) && !(staged&&trustedGeminiSourceIsPrivateDraft(input.definition.key,values))) {
      summary.unchanged += 1;
      continue;
    }

    let duplicate = sourceDuplicateCandidate(page, input.definition, sources,staged);
    if (duplicate && !staged) {
      summary.conflicts += 1;
      appendNotionReview(summary.reviewQueue, {
        entityId: null, notionPageId: page.id, reason: "DUPLICATE_CONFLICT",
        fields: staged?["Identita záznamu"]:["Slug", "URL Psipedia"], baselineAvailable: false,
        notionChanged: null, psipediaChanged: null,
      });
      if (input.mode === "sync") {
        await markConflict({
          bindings: input.bindings,
          pageId: page.id,
          schema,
          page,
          message: `Možná duplicita existujúceho záznamu (Psipedia ID: ${duplicate}).`,
        }).catch(() => undefined);
      }
      continue;
    }

    if (input.mode !== "sync") {
      summary.createdFromNotion += 1;
      continue;
    }

    let releaseImport: (() => Promise<void>) | null = null;
    let releasePage: (() => Promise<void>) | null = null;
    let importWriteStarted = false;
    try {
      // The scheduled sweep can race with a webhook on the same new page.
      // Give ALL canonical imports the same locks, including manual Ready rows,
      // not just Gemini provenance. No second D1 identity may be created.
      if (trustedGemini || input.reviewedLegacy || input.webhookImportUnmapped || input.mode === "sync") {
        // Preserve Gemini's original lock contract and serialize all scheduled
        // creates, including manual Ready rows, with webhook deliveries.
        // V3 isolates uncertain creates to the actual Notion page. A legacy
        // agenda-wide lock must not stop unrelated records from importing.
        if (!staged) {
          releaseImport = await acquireGeminiNotionLock(input.database, "gemini-canonical-import-" + input.definition.key);
          if (!releaseImport) {
            summary.conflicts += 1;
            continue;
          }
        }
        releasePage = await acquireGeminiNotionLock(input.database, page.id);
        if (!releasePage) {
          summary.conflicts += 1;
          continue;
        }
        // The sweep snapshot predates the lock. A preceding worker may have
        // imported this page or another page for the same profile meanwhile.
        const liveMappings = await loadMappings(input.database, input.definition.key);
        if (liveMappings.some(mapping => mapping.notion_page_id === page.id)) {
          summary.unchanged += 1;
          continue;
        }
        const latest = await notionRequest<NotionPage>(input.bindings, "/pages/" + encodeURIComponent(page.id));
        if (latest.last_edited_time !== page.last_edited_time)
          throw new Error("GEMINI_SAVED_REVISION_CHANGED");
        const liveSources = await input.definition.load(input.database);
        duplicate = sourceDuplicateCandidate(latest, input.definition, liveSources,staged);
        if (duplicate && !staged) {
          summary.conflicts += 1;
          continue;
        }
      }
      const preparedFields = privateImport
        ? prepareGeminiDraftFields(input.definition.key, values)
        : { values, warnings: [] as string[] };
      let draftValues = privateImport
        ? { ...preparedFields.values, "Slug": await resolveGeminiPublicSlug(input.database, input.definition.key as GeminiSlugAgenda, {
          requestedSlug: clean(values["Slug"]),
          name: clean(values[input.definition.key === "adoptions" ? "Meno" : "Názov"]),
          city: clean(values["Mesto"]), notionPageId: page.id,
        }) } : values;
      if (staged) draftValues = { ...draftValues, "Slug": await resolveInboundDraftSlug(input.database, input.definition.key as GeminiSlugAgenda, {
        requestedSlug: clean(draftValues["Slug"]), name: clean(values[input.definition.key === "adoptions" ? "Meno" : "Názov"]), notionPageId: page.id,
      }) };
      // Pure validation happens BEFORE the uncertain D1 INSERT window.
      // If it fails, finally releases both the page and category locks.
      if (privateImport && input.definition.key === "adoptions") {
        preflightAdoptionDraft(draftValues);
      }
      importWriteStarted = true;
      const created = await createCanonicalFromNotion(input.definition.key, draftValues, input.database, privateImport,staged) as { id?: number } | null;
      const entityId = Number(created?.id ?? 0);
      if (!Number.isSafeInteger(entityId) || entityId <= 0) {
        throw new Error("Canonical create nevrátil platné ID.");
      }
      sources = await input.definition.load(input.database, entityId);
      sourcesById = sourceById(sources);
      const source = sourcesById.get(entityId);
      if (!source) throw new Error("Nový canonical záznam sa po create nenašiel.");
      const hash = await snapshotHash(input.definition.key, editableSnapshot(input.definition.key, source.properties, schema));
      // Persist the canonical one-to-one mapping BEFORE uncertain remote Notion
      // PATCH. A timeout after canonical INSERT must not create a second profile
      // on the next sweep, even when the provider never returned a response.
      const preWriteAt = new Date().toISOString();
      await saveMapping({
        database: input.database,
        agenda: input.definition.key,
        pageId: page.id,
        entityId,
        hash:staged?PROFILE_INBOUND_ID_PENDING:hash,
        notionLastEditedTime: page.last_edited_time ?? null,
        psipediaUpdatedAt: await canonicalUpdatedAt(input.definition.key, entityId, input.database),
        syncedAt: preWriteAt,
      });
      // The canonical INSERT and its one-to-one D1 mapping are now committed.
      // An identity acknowledgement or optional mirror can safely retry this
      // mapping; it no longer needs to retain the page lock in V3.
      if (staged) {
        importWriteStarted = false;
        if (duplicate) {
          const types: Partial<Record<string, CanonicalDraftEntityType>> = { events:"EVENT", organizations:"ORGANIZATION", adoptions:"ADOPTION", "lost-found":"LOST_FOUND", "help-cases":"HELP_ITEM" };
          const entityType = types[input.definition.key];
          const candidateIds = String(duplicate).split(/[, ]+/).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0);
          if (entityType && candidateIds.length) await upsertCanonicalPossibleDuplicateFlag({entityType,canonicalEntityId:entityId,candidateIds,createdAt:preWriteAt},input.database).catch(()=>undefined);
        }
      }
      // Signed Gemini provenance and review notes must be durable before any
      // optional Notion writeback, otherwise a 429 would leave a usable D1 draft
      // incorrectly labelled "waiting" and a retry could create duplicates.
      if (trustedGemini) {
        const marked = await input.database.prepare(
          "UPDATE gemini_notion_created_pages SET canonical_entity_id=?,imported_at=? " +
          "WHERE notion_page_id=? AND import_agenda=? AND canonical_entity_id IS NULL"
        ).bind(entityId, preWriteAt, page.id, input.definition.key).run();
        if (marked.meta.changes !== 1) throw Error("GEMINI_PROVENANCE_IMPORT_CONFLICT");
        await recordGeminiImportReviewNotes(input.database, input.definition.key,
          entityId, page.id, preparedFields.warnings).catch(() => undefined);
      }
      if (operatorLegacy) {
        // The editor owns publication. Never overwrite legacy evidence,
        // private contacts, or precise dog locations back into Notion.
        await recordGeminiImportReviewNotes(input.database, input.definition.key,
          entityId, page.id, [...preparedFields.warnings,
            "Starší Gemini koncept prevzatý ako neverejný koncept. Údaje v Notione ostali nezmenené."
          ]).catch(() => undefined);
        summary.createdFromNotion += 1;
        importWriteStarted = false;
        continue;
      }
      if(staged){
        await acknowledgeStagedEventsHelpDraft(input.database,input.bindings,input.definition.key,source,target.dataSourceId,page.id,schema);
        summary.createdFromNotion++;importWriteStarted=false;continue;
      }
      try {
        const written = await writeSourceToNotion({
          bindings: input.bindings,
          dataSourceId: target.dataSourceId,
          source,
          schema,
          pageId: page.id,
        });
        await requireVerifiedMappedNotionWriteback({
          written, expectedPageId: page.id, agenda: input.definition.key,
          schema, expectedHash: hash,
        });
        const syncedAt = new Date().toISOString();
        const updatedAt = await canonicalUpdatedAt(input.definition.key, entityId, input.database);
        await saveMapping({
          database: input.database,
          agenda: input.definition.key,
          pageId: page.id,
          entityId,
          hash,
          notionLastEditedTime: written.last_edited_time ?? syncedAt,
          psipediaUpdatedAt: updatedAt,
          syncedAt,
        });
      } catch (error) {
        if (!trustedGemini) throw error;
        // Recover Notion mirror later; canonical D1 draft remains editable.
        // Never retry the INSERT or pretend the remote PATCH was successful.
        logFailure(summary, { notionPageId: page.id, entityId,
          operation: "gemini_post_import_notion_mirror", error });
        await patchPage(input.bindings, page.id, encodeProperties({
          "Sync stav": "Chyba",
          "Sync chyba": "Koncept je v administrácii. Notion sync: " +
            (error instanceof Error ? error.message : String(error)).slice(0, 1500),
        }, schema)).catch(() => undefined);
      }
      summary.createdFromNotion += 1;
      importWriteStarted = false;
    } catch (error) {
      logFailure(summary, {
        notionPageId: page.id,
        operation: "create_from_notion",
        error,
      });
      await patchPage(input.bindings, page.id, encodeProperties({
        "Sync stav": "Chyba",
        "Sync chyba": error instanceof Error ? error.message.slice(0, 1800) : String(error).slice(0, 1800),
        "Posledný sync": new Date().toISOString(),
      }, schema)).catch(() => undefined);
    } finally {
      // Preserve the lock after an uncertain canonical insert/mapping/writeback.
      // Retrying must not create a second identity after a lost acknowledgement.
      if (!importWriteStarted) {
        if (releasePage) await releasePage();
        if (releaseImport) await releaseImport();
      }
    }
  }

  // Canonical GEO is a read-only Notion mirror, deliberately excluded from
  // bidirectional editableSnapshot/content_hash so a new Google match cannot
  // manufacture a Notion-vs-Psipedia conflict. Mapped rows are matched by
  // canonical Psipedia ID, never title or slug.
  if (input.definition.key === "events" || input.definition.key === "organizations") {
    const liveMappings = input.mode === "sync" ? await loadMappings(input.database, input.definition.key) : mappings;
    for (const mapping of liveMappings) {
      if (input.targetPageId && mapping.notion_page_id !== input.targetPageId) continue;
      const source = sourcesById.get(Number(mapping.entity_id));
      const page = pagesById.get(mapping.notion_page_id);
      if (!source || !page) continue;
      const fields = [
        ...notionGeoMirrorFields,
        ...(input.definition.key === "organizations" ? ["Adresa"] : []),
      ].filter((name) => Boolean(schema[name]) && Object.hasOwn(source.properties, name));
      if (!fields.length) continue;
      const desired = Object.fromEntries(fields.map((name) => [name, source.properties[name]])) as Record<string, ReconciliationValue>;
      const current = Object.fromEntries(fields.map((name) => [name, pageProperty(page, name)])) as Record<string, ReconciliationValue>;
      const changes = notionGeoMirrorChanges(desired, current, input.definition.key);
      if (!Object.keys(changes).length) continue;
      summary.geoMirrorUpdates += 1;
      if (input.mode !== "sync") continue;
      try {
        await patchPage(input.bindings, mapping.notion_page_id, encodeProperties(changes, schema));
      } catch (error) {
        logFailure(summary, {
          entityId: Number(mapping.entity_id),
          notionPageId: mapping.notion_page_id,
          operation: "geo_mirror",
          error,
        });
      }
    }
  }

  if (input.definition.key === "help-cases" && (
    summary.domainBoundary.outOfDomain
    || summary.domainBoundary.missingCanonical
    || summary.domainBoundary.unmappedOutOfDomain
    || summary.domainBoundary.mappedNotionOutOfDomain
  )) {
    // One value-free aggregate per sweep, instead of one error per legacy row.
    // MISSING_CANONICAL remains visible as a review conflict; OUT_OF_DOMAIN
    // is expected legacy data, not a missing record or provider failure.
    console.info(JSON.stringify({
      event: "notion_help_domain_boundary",
      agenda: "help-cases",
      outOfDomain: summary.domainBoundary.outOfDomain,
      missingCanonical: summary.domainBoundary.missingCanonical,
      unmappedOutOfDomain: summary.domainBoundary.unmappedOutOfDomain,
      mappedNotionOutOfDomain: summary.domainBoundary.mappedNotionOutOfDomain,
    }));
  }
  return summary;
}

function totals(agendas: NotionAgendaSyncSummary[]) {
  return agendas.reduce((acc, agenda) => {
    acc.scanned += agenda.scanned;
    acc.bootstrapped += agenda.bootstrapped;
    acc.createdFromNotion += agenda.createdFromNotion;
    acc.createdInNotion += agenda.createdInNotion;
    acc.pulledFromNotion += agenda.pulledFromNotion;
    acc.pushedToNotion += agenda.pushedToNotion;
    acc.geoMirrorUpdates += agenda.geoMirrorUpdates;
    acc.unchanged += agenda.unchanged;
    acc.conflicts += agenda.conflicts;
    acc.failed += agenda.failed;
    acc.resolvedConflictFlags += agenda.resolvedConflictFlags;
    acc.staleConflictCandidates += agenda.staleConflictCandidates;
    acc.reviewRequired += agenda.reviewQueue.total;
    return acc;
  }, {
    scanned: 0,
    bootstrapped: 0,
    createdFromNotion: 0,
    createdInNotion: 0,
    pulledFromNotion: 0,
    pushedToNotion: 0,
    geoMirrorUpdates: 0,
    unchanged: 0,
    conflicts: 0,
    failed: 0,
    resolvedConflictFlags: 0,
    staleConflictCandidates: 0,
    reviewRequired: 0,
  });
}

export async function runNotionEventsHelpSyncSweep(input: {
  database: D1Database;
  bindings: NotionEventsHelpSyncBindings;
  mode?: NotionEventsHelpMode;
  force?: boolean;
  agendas?: BidirectionalAgendaKey[];
  targetPageId?: string;
  webhookMappedOnly?: boolean;
  /** Only the signed one-page webhook may enable new-record imports. */
  webhookImportUnmapped?: boolean;
  expectedNotionRevision?: string;
  reviewedLegacy?: boolean;
  /** Owner-confirmed, mapped one-page repair only. Not used by regular sweeps. */
  manualDirection?: ManualFieldDirection;
  changedPropertyIds?: readonly string[];
  adminChangedFields?: readonly string[];
}): Promise<NotionEventsHelpSyncSummary> {
  if (input.webhookImportUnmapped && (!input.webhookMappedOnly || !input.targetPageId ||
      input.agendas?.length !== 1 || input.mode !== "sync" || input.reviewedLegacy))
    throw new Error("NOTION_WEBHOOK_NEW_PAGE_SCOPE_INVALID");
  if (input.targetPageId !== undefined && (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.targetPageId) ||
    input.agendas?.length !== 1
  )) throw new Error("GEMINI_TARGETED_NOTION_SCOPE_INVALID");
  if (input.webhookMappedOnly && (!input.targetPageId || input.agendas?.length !== 1))
    throw new Error("NOTION_WEBHOOK_TARGET_SCOPE_REQUIRED");
  if(input.manualDirection && (!input.webhookMappedOnly || !input.targetPageId
    || input.agendas?.length!==1 || input.mode!=="sync" || input.reviewedLegacy
    || input.webhookImportUnmapped))throw Error("TRANSFER_EVENTS_HELP_SCOPE_INVALID");
  // Legacy review is limited to one explicit admin-confirmed Notion revision;
  // never an unattended full sweep or an unapproved source page.
  if (input.reviewedLegacy && (!input.targetPageId || !input.expectedNotionRevision ||
      input.agendas?.length !== 1 || input.mode !== "sync"))
    throw new Error("GEMINI_LEGACY_REVIEW_SCOPE_INVALID");
  const mode = input.mode ?? "sync";
  const isEnabled = input.force === true || enabled(input.bindings);
  const ready = await schemaReady(input.database);
  const selected = new Set(input.agendas ?? definitions.map((definition) => definition.key));
  const agendas: NotionAgendaSyncSummary[] = [];

  for (const definition of definitions) {
    if (!selected.has(definition.key)) continue;
    try {
      agendas.push(await syncAgenda({
        database: input.database,
        bindings: input.bindings,
        definition,
        mode,
        isEnabled,
        ready,
        targetPageId: input.targetPageId,
        webhookMappedOnly: input.webhookMappedOnly,
        webhookImportUnmapped: input.webhookImportUnmapped,
        expectedNotionRevision: input.expectedNotionRevision,
        reviewedLegacy: input.reviewedLegacy,
        manualDirection: input.manualDirection,
        changedPropertyIds: input.changedPropertyIds,
        adminChangedFields: input.adminChangedFields,
      }));
    } catch (error) {
      const summary = emptyAgenda(definition, isEnabled, ready);
      logFailure(summary, { operation: "agenda", error });
      agendas.push(summary);
    }
  }

  if(mode==="sync" && isEnabled && ready){
    for(const agenda of agendas){
      await recordNotionTransfer(input.database,agenda.agenda,"NOTION_TO_ADMIN",agenda.createdFromNotion+agenda.pulledFromNotion);
      await recordNotionTransfer(input.database,agenda.agenda,"ADMIN_TO_NOTION",agenda.createdInNotion+agenda.pushedToNotion);
    }
  }
  return {
    enabled: isEnabled,
    mode,
    schemaReady: ready,
    agendas,
    totals: totals(agendas),
  };
}

export async function runNotionEventsHelpBootstrapSweep(input: {
  database: D1Database;
  bindings: NotionEventsHelpSyncBindings;
  force?: boolean;
  agendas?: BidirectionalAgendaKey[];
}) {
  return runNotionEventsHelpSyncSweep({
    ...input,
    mode: "bootstrap",
  });
}

/** Targeted Gemini Event ensure. Reuses the same Event source serialization, target,
 * schema, Notion transport, reconciliation hash and event_notion_sync mapping as the sweep.
 * On uncertain POST recovery allowCreate=false NEVER sends a second create request.
 */
export async function ensureManagedEventInNotion(input: {
  database:D1Database;bindings:NotionEventsHelpSyncBindings;eventId:number;allowCreate:boolean;
}):Promise<{notionPageId:string}> {
  if(!Number.isSafeInteger(input.eventId) || input.eventId<1) throw new Error("GEMINI_EVENT_INVALID_ID");
  const definition=definitions.find(d=>d.key==="events")!;
  const sources=await loadNotionBulkEvents(input.database);
  const source=sources.find(s=>Number(s.id)===input.eventId);
  if(!source) throw new Error("GEMINI_EVENT_CANONICAL_MISSING");
  const target=await resolveNotionCanonicalTarget({
    database:input.database,bindings:input.bindings as NotionEventsHelpSyncBindings & Record<string,unknown>,
    definition:canonicalTargetDefinition(definition),allowCreate:false,persist:true,
  });
  if(!target.dataSourceId)throw new Error("GEMINI_EVENT_NOTION_TARGET_MISSING");
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
    const result=await ensureFirstProfileNotionCopy({database:input.database,bindings:input.bindings,agenda:"events",id:input.eventId,sourceId:target.dataSourceId,allowCreate:input.allowCreate,
      async snapshot(schema){
        const current=(await loadNotionBulkEvents(input.database)).find(row=>Number(row.id)===input.eventId);
        const revision=await canonicalUpdatedAt("events",input.eventId,input.database);
        if(!current||!revision)throw Error("PROFILE_FIRST_CREATE_CANONICAL_MISSING");
        const values={...current.properties,...systemProperties(current,revision)};
        const properties=encodeProperties(values,schema);
        if(agendaEditableFields.events.some(name=>!Object.hasOwn(values,name)||!Object.hasOwn(properties,name)))throw Error("PROFILE_FIRST_CREATE_SCHEMA_INCOMPLETE");
        return {revision,hash:await snapshotHash("events",editableSnapshot("events",current.properties,schema)),properties,reviewed:await isAdminNotionSyncLocked(input.database,"events",input.eventId)};
      }});
    return {notionPageId:result.pageId};
  }
  const dataSource=await fetchDataSource(input.bindings,target.dataSourceId);
  const schema=dataSource.properties ?? {};
  if(!["Názov","Psipedia ID","URL Psipedia"].every(name=>Boolean(schema[name])))
    throw new Error("GEMINI_EVENT_NOTION_SCHEMA_INVALID");
  const pages=(await listAllPages(input.bindings,target.dataSourceId))
    .filter(page => notionPageBelongsToDataSource(page,target.dataSourceId!));
  const mappings=await loadMappings(input.database,"events");
  const existing=mappings.find(m=>Number(m.entity_id)===input.eventId);
  const canonicalHash=await snapshotHash("events",editableSnapshot("events",source.properties,schema));
  let page:NotionPage|undefined;
  if(existing) {
    page=pages.find(p=>p.id===existing.notion_page_id);
    if(!page)throw new Error("GEMINI_EVENT_NOTION_MAPPING_STALE");
  } else {
    const matches=pages.filter(p=> {
      const identity=identityPage(p);
      return identity.psipediaId===source.id || identity.url===source.url;
    });
    if(matches.length>1)throw new Error("GEMINI_EVENT_NOTION_AMBIGUOUS");
    page=matches[0];
    if(page) {
      const owner=mappings.find(m=>m.notion_page_id===page!.id);
      if(owner && Number(owner.entity_id)!==input.eventId)
        throw new Error("GEMINI_EVENT_NOTION_OWNERSHIP_CONFLICT");
      const remoteHash=await snapshotHash("events",pageSnapshot("events",page,schema));
      if(remoteHash!==canonicalHash)throw new Error("GEMINI_EVENT_NOTION_BASELINE_CONFLICT");
    }
  }
  if(!page) {
    if(!input.allowCreate)throw new Error("GEMINI_EVENT_NOTION_UNCERTAIN_NOT_RECOVERED");
    page=await writeSourceToNotion({bindings:input.bindings,dataSourceId:target.dataSourceId,
      source,schema});
  }
  const now=new Date().toISOString();
  await saveMapping({database:input.database,agenda:"events",pageId:page.id,
    entityId:input.eventId,hash:canonicalHash,notionLastEditedTime:page.last_edited_time??now,
    psipediaUpdatedAt:await canonicalUpdatedAt("events",input.eventId,input.database),syncedAt:now});
  return {notionPageId:page.id};
}


/** One linked agenda record, current Notion + canonical values, no provider writes. */
export async function inspectManualEventsHelpProfile(input:{
  database:D1Database;bindings:NotionEventsHelpSyncBindings;
  profileId:number;pageId:string;agenda:BidirectionalAgendaKey;
}):Promise<{notion:Record<string,unknown>;admin:Record<string,unknown>;excluded:string[]}>{
  const definition=definitions.find(item=>item.key===input.agenda);
  if(!definition)throw Error("TRANSFER_AGENDA_INVALID");
  const mapping=input.agenda==="events"
    ? await input.database.prepare(
      "SELECT notion_page_id FROM event_notion_sync WHERE event_id=?"
    ).bind(input.profileId).first<{notion_page_id:string}>()
    : await input.database.prepare(
      "SELECT notion_page_id FROM notion_agenda_sync WHERE agenda=? AND entity_id=?"
    ).bind(input.agenda,input.profileId).first<{notion_page_id:string}>();
  if(mapping?.notion_page_id!==input.pageId)
    throw Error("TRANSFER_EVENTS_HELP_IDENTITY_MISMATCH");
  const target=await resolveNotionCanonicalTarget({
    database:input.database,
    bindings:input.bindings as NotionEventsHelpSyncBindings & Record<string,unknown>,
    definition:canonicalTargetDefinition(definition),
    allowCreate:false,persist:false,
  });
  if(!target.dataSourceId)throw Error("TRANSFER_EVENTS_HELP_TARGET_MISSING");
  const page=await notionRequest<NotionPage>(
    input.bindings,"/pages/"+encodeURIComponent(input.pageId));
  const sources=await definition.load(input.database,input.profileId);
  const source=sources.find(candidate=>sourceId(candidate)===input.profileId);
  const claimed=identityPage(page);
  assertManualRemoteIdentity({
    page, pageId: input.pageId, profileId: input.profileId,
    belongsToSource: notionPageBelongsToDataSource(page,target.dataSourceId),
    claimedId: claimed.psipediaId,
  });
  if(!source||page.id!==input.pageId||(claimed.url&&claimed.url!==source.url))
    throw Error("TRANSFER_EVENTS_HELP_IDENTITY_MISMATCH");
  const dataSource=await fetchDataSource(input.bindings,target.dataSourceId);
  const schema=dataSource.properties??{};
  const confirmed=input.agenda==="events"
    ? await hasCurrentGooglePlace(input.database,"MANAGED_EVENT",input.profileId)
    : input.agenda==="organizations"
      ? await hasCurrentOrganizationGooglePlace(input.database,input.profileId)
      : false;
  return {notion:pageSnapshot(input.agenda,page,schema),
    admin:editableSnapshot(input.agenda,source.properties,schema),
    excluded:[...fixedNotionAgendaFields(input.agenda),
      ...(confirmed?["Adresa","Miesto","Mesto","Okres","Kraj"]:[])],
  };
}

/** Use the canonical target resolver without provisioning or persisting a
 * replacement target. A missing/moved mapping is a recovery error. */
export async function recoverEventsHelpV2Field(database:D1Database,bindings:NotionEventsHelpSyncBindings,
  agenda:Exclude<BidirectionalAgendaKey,"events">,id:number,pageId:string,field:string,direction:"observe"|"pull"="observe"){
  if(bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true"||!enabled(bindings))throw Error("HELP_V2_RECOVERY_DISABLED");
  const definition=definitions.find(item=>item.key===agenda);
  if(!definition)throw Error("HELP_V2_RECOVERY_SCOPE");
  const target=await resolveNotionCanonicalTarget({database,
    bindings:bindings as NotionEventsHelpSyncBindings & Record<string,unknown>,
    definition:canonicalTargetDefinition(definition),allowCreate:false,persist:false});
  if(!target.dataSourceId)throw Error("HELP_V2_RECOVERY_TARGET_MISSING");
  const scope={database,bindings,entityId:id,pageId,dataSourceId:target.dataSourceId};
  if(direction==="pull"){
    // The explicitly scoped recovery path is not a simulated signed webhook.
    // Reuse field-only mutation adapters with the same baseline and readback.
    const unavailable=()=>{throw Error("HELP_V2_RECOVERY_ENCODE_NOT_ALLOWED");};
    const fields=[field];
    if(agenda==="organizations"){
      const result=await syncOrganizationV2Fields({...scope,fields,direction,encode:unavailable});
      if(result.failed.length)throw Error("HELP_V2_RECOVERY_PENDING");
      return;
    }
    if(agenda==="adoptions"){
      const result=await syncHelpV2Fields({...scope,agenda,load:loadNotionV2Adoptions,fields,direction,protectedFields:new Set(["Slug","Stav"]),kind:key=>key==="Galéria"?"gallery":key==="Vek mesiace"||key==="Hmotnosť"?"number":key==="Kríženec"?"checkbox":key==="Dátum narodenia"?"date":isAdoptionV2Field(key)?"text":undefined,pull:(key,value,revision,reservation,media)=>updateAdoptionV2NotionField({database,id,pageId,field:key,value,revision,reservation,media}),encode:unavailable});
      if(result.failed.length)throw Error("HELP_V2_RECOVERY_PENDING");
      return;
    }
    const result=await syncHelpV2Fields({...scope,agenda,load:agenda==="lost-found"?loadNotionBulkLostFound:loadNotionV2HelpCases,fields,direction,protectedFields:agenda==="lost-found"?LOST_FOUND_V2_PROTECTED:HELP_CASE_V2_PROTECTED,kind:agenda==="lost-found"?lostFoundV2Kind:helpCaseV2Kind,pull:(key,value,revision,reservation,media)=>agenda==="lost-found"?updateLostFoundV2NotionField({database,id,pageId,field:key,value,revision,reservation,media}):updateHelpCaseV2NotionField({database,id,pageId,field:key,value,revision,reservation,media}),encode:unavailable});
    if(result.failed.length)throw Error("HELP_V2_RECOVERY_PENDING");
    return;
  }
  if(agenda==="organizations"){await recoverOrganizationV2Field(scope,field);return;}
  if(agenda==="adoptions"){
    if(!isAdoptionV2Field(field)&&!(field==="Galéria"&&bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"))throw Error("HELP_V2_RECOVERY_SCOPE");
    const kind=field==="Galéria"?"gallery":field==="Vek mesiace"||field==="Hmotnosť"?"number":field==="Kríženec"?"checkbox":field==="Dátum narodenia"?"date":"text";
    await recoverHelpV2Field({...scope,agenda,load:loadNotionV2Adoptions},field,kind);return;
  }
  const protectedFields=agenda==="lost-found"?LOST_FOUND_V2_PROTECTED:HELP_CASE_V2_PROTECTED;
  const kind=agenda==="lost-found"?lostFoundV2Kind(field):helpCaseV2Kind(field);
  if(!kind||protectedFields.has(field))throw Error("HELP_V2_RECOVERY_SCOPE");
  await recoverHelpV2Field({...scope,agenda,load:agenda==="lost-found"?loadNotionBulkLostFound:loadNotionV2HelpCases},field,kind);
}


/** Targeted checkbox-only write after an explicit Admin review decision. */
export async function mirrorEventsHelpReviewById(input:{
  database:D1Database;bindings:NotionEventsHelpSyncBindings;agenda:BidirectionalAgendaKey;entityId:number;
}){
  const {database,bindings,agenda,entityId}=input;
  if(!enabled(bindings))return "disabled";
  const definition=definitions.find(item=>item.key===agenda);
  if(!definition)throw Error("REVIEW_MIRROR_SCOPE_INVALID");
  const mapping=agenda==="events"
    ? await database.prepare("SELECT notion_page_id FROM event_notion_sync WHERE event_id=?").bind(entityId).first<{notion_page_id:string}>()
    : await database.prepare("SELECT notion_page_id FROM notion_agenda_sync WHERE agenda=? AND entity_id=?").bind(agenda,entityId).first<{notion_page_id:string}>();
  if(!mapping)return "unmapped";
  const target=await resolveNotionCanonicalTarget({database,bindings:bindings as NotionEventsHelpSyncBindings & Record<string,unknown>,
    definition:canonicalTargetDefinition(definition),allowCreate:false,persist:false});
  if(!target.dataSourceId)throw Error("REVIEW_MIRROR_TARGET_MISSING");
  const page=await notionRequest<NotionPage>(bindings,"/pages/"+encodeURIComponent(mapping.notion_page_id));
  if(page.id!==mapping.notion_page_id)throw Error("REVIEW_MIRROR_MAPPING_CHANGED");
  return mirrorAdminReviewFlagToNotion({database,bindings,agenda,entityId,dataSourceId:target.dataSourceId,page});
}

/** One explicit reviewed-profile export, not an ordinary outbound sync.
 * Keep the canonical review and persistent fence throughout provider I/O.
 * The existing source loaders only export the agenda's approved projection. */
export async function unlockReviewedEventsHelpProfile(input:{
  database:D1Database;bindings:NotionEventsHelpSyncBindings;
  agenda:BidirectionalAgendaKey;entityId:number;
}):Promise<void>{
  const {database:db,bindings,agenda,entityId:id}=input;
  if(!enabled(bindings)||bindings.NOTION_PROFILE_AUTHORITY_MODE!=="validated-text")
    throw Error("REVIEW_UNLOCK_DISABLED");
  const type=reviewTypeForAgenda(agenda);
  const definition=definitions.find(item=>item.key===agenda);
  if(!definition||!Number.isSafeInteger(id)||id<1)throw Error("REVIEW_UNLOCK_SCOPE_INVALID");
  const table=({events:"managed_events",organizations:"help_organizations",adoptions:"adoption_dogs",
    "lost-found":"lost_found_dog_reports","help-cases":"help_cases"} as const)[agenda];
  const kind=agenda==="help-cases"?"help":agenda;
  const mapTable=agenda==="events"?"event_notion_sync":"notion_agenda_sync";
  const mapId=agenda==="events"?"event_id":"entity_id";
  const mapScope=agenda==="events"?"":" AND agenda=?";
  const mapArgs=agenda==="events"?[]:[agenda];
  const readMapping=()=>db.prepare("SELECT notion_page_id FROM "+mapTable+" WHERE "+mapId+"=?"+mapScope)
    .bind(id,...mapArgs).first<{notion_page_id:string}>();
  async function snapshot(){
    if(await isActiveAdminPartnerOwner(db,type,id))throw Error("REVIEW_UNLOCK_PARTNER_OWNED");
    const local=await db.prepare("SELECT p.updated_at,p.status,(SELECT reviewed_at FROM admin_entity_reviews r WHERE r.entity_type=? AND r.entity_id=p.id) AS reviewed_at FROM "+table+" p WHERE p.id=? "+
      "AND EXISTS(SELECT 1 FROM admin_entity_reviews r WHERE r.entity_type=? AND r.entity_id=p.id) "+
      "AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones t WHERE t.kind=? AND t.record_id=p.id)")
      .bind(type,id,type,kind).first<{updated_at:string;status:string;reviewed_at:string}>();
    if(!local||String(local.status).toLowerCase()==="archived")throw Error("REVIEW_UNLOCK_CANONICAL_LOCK_REQUIRED");
    const mapping=await readMapping();
    if(!mapping)throw Error("REVIEW_UNLOCK_MAPPING_MISSING");
    const target=await resolveNotionCanonicalTarget({database:db,
      bindings:bindings as NotionEventsHelpSyncBindings & Record<string,unknown>,
      definition:canonicalTargetDefinition(definition!),allowCreate:false,persist:false});
    if(!target.dataSourceId)throw Error("REVIEW_UNLOCK_TARGET_MISSING");
    const schema=(await fetchDataSource(bindings,target.dataSourceId)).properties??{};
    const source=(await definition!.load(db,id)).find(item=>sourceId(item)===id);
    if(!source||await canonicalUpdatedAt(agenda,id,db)!==local.updated_at||
      (await readMapping())?.notion_page_id!==mapping.notion_page_id)
      throw Error("REVIEW_UNLOCK_REVISION_CHANGED");
    // Never manufacture a clear from a missing canonical property or schema.
    const required=[...agendaEditableFields[agenda],"Psipedia ID","URL Psipedia","Odkontrolované"];
    const values:Record<string,ReconciliationValue>={...source.properties,
      "Psipedia ID":source.id,"URL Psipedia":source.url,"Odkontrolované":true};
    if(required.some(name=>!schema[name]||!Object.hasOwn(values,name)||values[name]===undefined))
      throw Error("REVIEW_UNLOCK_SCHEMA_INCOMPLETE");
    const desired=encodeProperties(values,schema);
    if(agenda==="adoptions"){
      if(propertyType(schema["Galéria"])!=="files")throw Error("ADOPTION_GALLERY_SCHEMA_MISSING");
      const row=await db.prepare("SELECT gallery_json FROM adoption_dogs WHERE id=? AND updated_at=?").bind(id,local.updated_at).first<{gallery_json:string}>();
      desired["Galéria"]=adoptionGalleryNotionProperty(row?.gallery_json);
    }
    if(required.some(name=>!Object.hasOwn(desired,name))||propertyType(schema["Odkontrolované"])!=="checkbox")
      throw Error("REVIEW_UNLOCK_ENCODING_INCOMPLETE");
    const hash=await snapshotHash(agenda,editableSnapshot(agenda,source.properties,schema));
    return {revision:local.updated_at,content:{pageId:mapping.notion_page_id,
      dataSourceId:target.dataSourceId,desired,hash,reviewedAt:local.reviewed_at}};
  }
  // Reject obvious missing mapping/invalid schema before acquiring a durable
  // fence. Re-read inside it before any mutation.
  await snapshot();
  let verifiedEditedAt:string|null=null;
  await runUnifiedReviewTransition(db,{scope:agenda,profile_id:id},{
    kind:"unlock",
    retryWhileReviewed:true,
    readLockedSnapshot:snapshot,
    async transferAndVerify(_fence,expected){
      const current=await snapshot();
      if(JSON.stringify(current)!==JSON.stringify(expected))return false;
      const {pageId,dataSourceId,desired}=expected.content;
      const read=async()=>{
        const page=await notionRequest<NotionPage>(bindings,"/pages/"+encodeURIComponent(pageId));
        if(page.id!==pageId||!notionPageBelongsToDataSource(page,dataSourceId)||
          identityPage(page).psipediaId!==String(id))throw Error("REVIEW_UNLOCK_REMOTE_IDENTITY");
        for(const [key,wanted] of Object.entries(desired)){
          const raw=page.properties?.[key] as Record<string,unknown>|undefined;
          const property=Object.keys(wanted as Record<string,unknown>)[0];
          if(!raw||raw.type!==property||!Object.hasOwn(raw,property)||raw.has_more===true||
            (Array.isArray(raw[property])&&(raw[property] as unknown[]).length>=25))
            throw Error("REVIEW_UNLOCK_REMOTE_PROPERTY_INCOMPLETE");
        }
        return page;
      };
      const page=await read();
      const patch=selectiveNotionProperties(page.properties??{},desired);
      // The lock's technical mirror stays true during the entire transfer.
      if(patch)await patchPage(bindings,pageId,patch);
      const confirmed=await read();
      if(Object.entries(desired).some(([key,wanted])=>!sameNotionProperty(confirmed.properties?.[key],wanted)))
        return false;
      if(JSON.stringify(await snapshot())!==JSON.stringify(expected))return false;
      verifiedEditedAt=confirmed.last_edited_time??null;
      return true;
    },
    async unlockIfCurrent(fence,expected){
      if(!verifiedEditedAt)return false;
      const current=await snapshot();
      if(JSON.stringify(current)!==JSON.stringify(expected))return false;
      const remote=await notionRequest<NotionPage>(bindings,"/pages/"+encodeURIComponent(expected.content.pageId));
      if(remote.id!==expected.content.pageId||!notionPageBelongsToDataSource(remote,expected.content.dataSourceId)||identityPage(remote).psipediaId!==String(id)||remote.last_edited_time!==verifiedEditedAt||Object.entries(expected.content.desired).some(([name,value])=>!sameNotionProperty(remote.properties?.[name],value)))return false;
      const guard="EXISTS(SELECT 1 FROM "+table+" p WHERE p.id=? AND p.updated_at=? AND lower(p.status)<>'archived')"+
        " AND EXISTS(SELECT 1 FROM "+mapTable+" WHERE "+mapId+"=? AND notion_page_id=?"+mapScope+")"+
        " AND EXISTS(SELECT 1 FROM notion_unified_manual_fence WHERE agenda=? AND entity_id=? AND owner_token=?)"+
        " AND EXISTS(SELECT 1 FROM admin_entity_reviews WHERE entity_type=? AND entity_id=? AND reviewed_at=?)"+
        " AND NOT "+partnerReviewOwnerSql(type,String(id))+
        " AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind=? AND record_id=?)";
      const args=[id,expected.revision,id,expected.content.pageId,...mapArgs,agenda,String(id),fence.token,type,id,expected.content.reviewedAt,kind,id];
      const now=new Date().toISOString();
      const requireOne=()=>db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('REVIEW_UNLOCK_CAS_CONFLICT','$') END");
      const result=await db.batch([
        db.prepare("UPDATE "+mapTable+" SET content_hash=?,notion_last_edited_time=?,psipedia_updated_at=?,last_synced_at=?,updated_at=?"+
          (agenda==="events"?",inbound_locked_at=NULL,inbound_lock_reason=NULL":"")+
          " WHERE "+mapId+"=?"+mapScope+" AND notion_page_id=? AND "+guard)
          .bind(expected.content.hash,verifiedEditedAt,expected.revision,now,now,id,...mapArgs,expected.content.pageId,...args),
        requireOne(),
        db.prepare("DELETE FROM admin_entity_reviews WHERE entity_type=? AND entity_id=? AND "+guard)
          .bind(type,id,...args),
        requireOne(),
      ]);
      return result.every(row=>row.success)&&result[2]?.meta.changes===1;
    },
  });
  // The verified D1 commit is complete; retry metadata independently.
  await mirrorEventsHelpReviewById({database:db,bindings,agenda,entityId:id}).catch(error=>
    console.warn("PROFILE_REVIEW_FLAG_PENDING",agenda,id,error instanceof Error?error.message:"UNKNOWN"));
}
