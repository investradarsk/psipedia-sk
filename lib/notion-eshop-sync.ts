import { normalizeProfileIdentity, profileIdentityWebsite } from "./directory-duplicate-audit.ts";
import { rotateNotionDiscovery, mergeNotionDiscovery } from "./notion-discovery-cursor.ts";
import { prepareProfileMedia, profileMediaSourceAlias, type VerifiedProfileMedia } from "./notion-profile-owned-media.ts";
import { ensureFirstProfileNotionCopy, acknowledgeInboundProfileIdentity, PROFILE_INBOUND_ID_PENDING } from "./notion-profile-first-create.ts";
import { readStandaloneReviewLock, mirrorStandaloneReviewFlag, unlockStandaloneReviewedProfile } from "./notion-reviewed-profile-export.ts";
import { ESHOP_V2_FIELDS, observeEshopV2Property } from "./notion-eshop-v2-contract.ts";
import { reserveUnifiedField, confirmUnifiedField, assertUnifiedReservationCurrent } from "./notion-unified-field-transfer.ts";
import { readUnifiedAdminEdit } from "./notion-unified-admin-edits.ts";
import { notionPageIsTombstoned, notionPageMustSkipInboundSync } from "./admin-record-lifecycle";
import { updateEshopV2NotionField } from "./eshop-ratings.ts";
import { assertManualRemoteIdentity } from "./notion-manual-transfer-mapping";
import { sameNotionProperty } from "./notion-selective-property-patch.ts";
import { recordNotionTransfer } from "@/lib/notion-transfer-audit";
import { selectiveNotionProperties } from "./notion-selective-property-patch.ts";
import { SITE_URL } from "@/config/public-site";
import {
  createManagedEshop,
  getManagedEshopById,
  updateManagedEshop,
  type ManagedEshop,
  type ManagedEshopUpdateInput,
} from "@/lib/eshop-ratings";
import {
  cleanupNotionImageKeys,
  notionFlagEnabled,
  notionPropertyRecord,
  notionRequest,
  notionRichTextProperty,
  notionSelectProperty,
  notionTextValue,
  notionTitleProperty,
  notionUrlProperty,
  prepareNotionMainImage,
  sha256Text,
  type NotionSyncBindings,
} from "@/lib/notion-sync-shared";
import { readProfileFieldBaseline, recordProfileFieldBaseline } from "./notion-profile-field-baseline.ts";
import { notionPageBelongsToDataSource } from "./notion-sync-page-ownership.ts";
import { acquireGeminiNotionLock } from "./gemini-notion-review-lock.ts";
import { readNotionFieldAuthorities, NOTION_AUTHORITY_GROUPS } from "./notion-field-authority.ts";
import { planOwnerDirectedFields, type ManualFieldDirection } from "./notion-manual-transfer-plan.ts";
import { reconcileProfileFields, trustedProfileBaselineFromHashes } from "./notion-profile-field-reconciliation.ts";

export type NotionEshopSyncBindings = NotionSyncBindings & {
  NOTION_ESHOP_SYNC_ENABLED?: string;
  NOTION_UNIFIED_FIELD_SYNC_ENABLED?: string;
  NOTION_ESHOPS_DATA_SOURCE_ID?: string;
};

type NotionPage = {
  id: string;
  last_edited_time?: string;
  properties?: Record<string, unknown>;
  parent?: { type?: string; data_source_id?: string };
  archived?: boolean;
  in_trash?: boolean;
};

type NotionQueryResponse = {
  results?: NotionPage[];
  has_more?: boolean;
};

type EshopNotionMapping = {
  notion_page_id: string;
  eshop_id: number;
  content_hash: string;
  notion_last_edited_time: string | null;
  psipedia_updated_at: string | null;
  last_synced_at: string;
};

type EditableSnapshot = {
  slug: string;
  name: string;
  status: "draft" | "published" | "archived";
  websiteUrl: string;
  description: string;
  sourceUrl: string;
  focusTags: string[];
  logoUrl: string;
};

export type NotionEshopSyncSummary = {
  enabled: boolean;
  schemaReady: boolean;
  notionScanned: number;
  bootstrapped: number;
  createdFromNotion: number;
  pulledFromNotion: number;
  pushedToNotion: number;
  unchanged: number;
  reviewRequired?: number;
  failed: number;
};

export type NotionEshopBootstrapSummary = {
  enabled: boolean;
  schemaReady: boolean;
  selected: number;
  bootstrapped: number;
  failed: number;
  hasMore: boolean;
};

const SYSTEM_ACTOR = "notion-eshop-sync@psipedia.sk";
const BOOTSTRAP_BATCH = 20;
const CHANGED_BATCH = 20;
const NOTION_SCAN_BATCH = 40;

function clean(value: unknown) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

function absoluteAsset(value: string | null | undefined) {
  const source = clean(value);
  if (!source) return "";
  return source.startsWith("/") ? SITE_URL + source : source;
}

function localizeOwnAsset(value: string) {
  const source = clean(value);
  if (!source) return null;
  if (source.startsWith(SITE_URL + "/media/") || source.startsWith(SITE_URL + "/images/")) {
    return source.slice(SITE_URL.length);
  }
  if (source.startsWith("/media/") || source.startsWith("/images/")) return source;
  return null;
}

function statusFromNotion(value: string): EditableSnapshot["status"] {
  if (value === "Publikované") return "published";
  if (value === "Archív") return "archived";
  return "draft";
}

function statusToNotion(value: EditableSnapshot["status"]) {
  if (value === "published") return "Publikované";
  if (value === "archived") return "Archív";
  return "Koncept";
}

function multiSelectProperty(page: NotionPage, name: string) {
  const values = notionPropertyRecord(page, name)?.multi_select;
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of values) {
    if (!item || typeof item !== "object") continue;
    const value = clean((item as Record<string, unknown>).name);
    const key = value.toLocaleLowerCase("sk-SK");
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= 12) break;
  }
  return out;
}

function profileSnapshot(shop: ManagedEshop): EditableSnapshot {
  return {
    slug: clean(shop.slug),
    name: clean(shop.name),
    status: shop.status,
    websiteUrl: clean(shop.websiteUrl),
    description: clean(shop.description),
    sourceUrl: clean(shop.sourceUrl),
    focusTags: shop.focusTags.map(clean).filter(Boolean),
    logoUrl: absoluteAsset(shop.logoUrl),
  };
}

function notionSnapshot(page: NotionPage): EditableSnapshot {
  return {
    slug: notionRichTextProperty(page, "Slug"),
    name: notionTitleProperty(page, "Názov"),
    status: statusFromNotion(notionSelectProperty(page, "Psipedia stav")),
    websiteUrl: notionUrlProperty(page, "Web"),
    description: notionRichTextProperty(page, "Popis"),
    sourceUrl: notionUrlProperty(page, "Zdroj"),
    focusTags: multiSelectProperty(page, "Zameranie"),
    logoUrl: notionUrlProperty(page, "Logo URL"),
  };
}


/** Only Notion property edits reported by a signed webhook can pull these fields. */
const ESHOP_EVENT_FIELDS = ESHOP_V2_FIELDS;
export type EshopEventField = keyof typeof ESHOP_EVENT_FIELDS;
export type EshopAdminField = EshopEventField | "slug" | "status" | "logoKey";

export function eshopAdminEditedFields(before: ManagedEshop, after: ManagedEshop): EshopAdminField[] {
  const old = profileSnapshot(before), next = profileSnapshot(after);
  const candidateFields: Array<Exclude<EshopAdminField, "logoKey">> = [
    "name", "websiteUrl", "description", "sourceUrl", "focusTags",
    "logoUrl", "slug", "status",
  ];
  const fields: EshopAdminField[] = candidateFields.filter(
    key => JSON.stringify(old[key]) !== JSON.stringify(next[key]),
  );
  if (before.logoKey !== after.logoKey) fields.push("logoKey");
  return fields;
}

function eshopNotionEditedFields(page: NotionPage, ids: readonly string[]): EshopEventField[] {
  const changed = new Set(ids);
  return (Object.keys(ESHOP_EVENT_FIELDS) as EshopEventField[]).filter(key => {
    const name = ESHOP_EVENT_FIELDS[key];
    const property = page.properties?.[name] as {id?: unknown} | undefined;
    return changed.has(name) || (typeof property?.id === "string" && changed.has(property.id));
  });
}

async function snapshotHash(snapshot: EditableSnapshot) {
  return sha256Text(JSON.stringify(snapshot));
}

function title(value: string) {
  return { title: value ? [{ type: "text", text: { content: value.slice(0, 1900) } }] : [] };
}

function select(value: string) {
  return { select: value ? { name: value } : null };
}

function url(value: string) {
  return { url: value || null };
}

function date(value: string | null | undefined) {
  return { date: value ? { start: value } : null };
}

function number(value: number | null | undefined) {
  return { number: typeof value === "number" && Number.isFinite(value) ? value : null };
}

function multiSelect(values: string[]) {
  return { multi_select: values.slice(0, 12).map((name) => ({ name })) };
}

function notionProperties(shop: ManagedEshop, hash: string, syncedAt: string) {
  return {
    "Názov": title(shop.name),
    "Psipedia ID": notionTextValue(String(shop.id)),
    "Slug": notionTextValue(shop.slug),
    "Psipedia stav": select(statusToNotion(shop.status)),
    "Web": url(shop.websiteUrl),
    "Popis": notionTextValue(shop.description),
    "Zdroj": url(shop.sourceUrl),
    "Zameranie": multiSelect(shop.focusTags),
    "Logo URL": url(absoluteAsset(shop.logoUrl)),
    "Logo Psipedia": url(absoluteAsset(shop.logoUrl)),
    "Logo key": notionTextValue(shop.logoKey ?? ""),
    "URL Psipedia": url(SITE_URL + "/recenzie/eshopy/" + shop.slug),
    "Počet hodnotení": number(shop.ratingCount),
    "Celkové hodnotenie": number(shop.averages?.overall ?? null),
    "Doručenie": number(shop.averages?.delivery ?? null),
    "Komunikácia": number(shop.averages?.communication ?? null),
    "Sortiment": number(shop.averages?.assortment ?? null),
    "Ceny": number(shop.averages?.price ?? null),
    "Vytvorené Psipedia": date(shop.createdAt),
    "Aktualizované Psipedia": date(shop.updatedAt),
    "Publikované Psipedia": date(shop.publishedAt),
    "Vytvoril": notionTextValue("Psipedia"),
    "Upravil": notionTextValue("Psipedia / Notion sync"),
    "Sync hash": notionTextValue(hash),
    "Sync stav": select("Synchronizované"),
    "Sync chyba": notionTextValue(""),
    "Posledný sync": date(syncedAt),
  };
}

async function schemaReady(database: D1Database) {
  const row = await database.prepare(
    "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='eshop_notion_sync' LIMIT 1",
  ).first<{ ok: number }>();
  return Boolean(row?.ok);
}

async function loadMappingByShop(database: D1Database, shopId: number) {
  return database.prepare("SELECT * FROM eshop_notion_sync WHERE eshop_id=? LIMIT 1")
    .bind(shopId).first<EshopNotionMapping>();
}

async function loadMappingByPage(database: D1Database, pageId: string) {
  return database.prepare("SELECT * FROM eshop_notion_sync WHERE notion_page_id=? LIMIT 1")
    .bind(pageId).first<EshopNotionMapping>();
}

async function saveMapping(input: {
  database: D1Database;
  pageId: string;
  shopId: number;
  contentHash: string;
  notionLastEditedTime?: string | null;
  psipediaUpdatedAt?: string | null;
  syncedAt: string;
}) {
  const receipt = await input.database.prepare(
    "INSERT INTO eshop_notion_sync (" +
    "notion_page_id,eshop_id,content_hash,notion_last_edited_time,psipedia_updated_at,last_synced_at,created_at,updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?6,?6) " +
    "ON CONFLICT(eshop_id) DO UPDATE SET " +
    "notion_page_id=excluded.notion_page_id,content_hash=excluded.content_hash," +
    "notion_last_edited_time=excluded.notion_last_edited_time,psipedia_updated_at=excluded.psipedia_updated_at," +
    "last_synced_at=excluded.last_synced_at,updated_at=excluded.updated_at " +
    "WHERE eshop_notion_sync.notion_page_id=excluded.notion_page_id AND (eshop_notion_sync.content_hash<>'INBOUND_ID_PENDING' OR excluded.content_hash='INBOUND_ID_PENDING')",
  ).bind(
    input.pageId,
    input.shopId,
    input.contentHash,
    input.notionLastEditedTime ?? null,
    input.psipediaUpdatedAt ?? null,
    input.syncedAt,
  ).run();
  // A missing change means a canonical shop is already linked to a DIFFERENT
  // Notion page. Never silently reassign its identity or acknowledge the write.
  if (!receipt.success || receipt.meta.changes !== 1)
    throw new Error("ESHOP_MAPPING_REASSIGNMENT_BLOCKED");
}

async function fetchPage(bindings: NotionEshopSyncBindings, pageId: string) {
  return notionRequest<NotionPage>(bindings, "/pages/" + encodeURIComponent(pageId));
}

async function patchPage(bindings: NotionEshopSyncBindings, pageId: string, properties: Record<string, unknown>) {
  return notionRequest<NotionPage>(bindings, "/pages/" + encodeURIComponent(pageId), {
    method: "PATCH",
    body: JSON.stringify({ properties }),
  });
}

async function createPage(
  bindings: NotionEshopSyncBindings,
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

async function markPageError(bindings: NotionEshopSyncBindings, pageId: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  await patchPage(bindings, pageId, {
    "Sync stav": select("Chyba"),
    "Sync chyba": notionTextValue(message.slice(0, 1800)),
    "Posledný sync": date(new Date().toISOString()),
  }).catch(() => undefined);
}

async function acknowledgeStagedEshopDraft(database:D1Database,bindings:NotionEshopSyncBindings,sourceId:string,shop:ManagedEshop,pageId:string){
  const all=notionProperties(shop,"",shop.updatedAt) as Record<string,unknown>;
  await acknowledgeInboundProfileIdentity({database,bindings,agenda:"eshops",id:shop.id,pageId,sourceId,revision:shop.updatedAt,
    desired:Object.fromEntries(["Psipedia ID","Slug","URL Psipedia"].map(name=>[name,all[name]]))});
}
async function writeShopToNotion(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  dataSourceId: string;
  shop: ManagedEshop;
  pageId?: string | null;
}) {
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")throw Error("PROFILE_AUTHORITY_LEGACY_TRANSFER_DISABLED");
  const syncedAt = new Date().toISOString();
  const hash = await snapshotHash(profileSnapshot(input.shop));
  const properties = notionProperties(input.shop, hash, syncedAt);
  let page: NotionPage;
  if (input.pageId) {
    const current = await fetchPage(input.bindings, input.pageId);
    if (current.id !== input.pageId || !notionPageBelongsToDataSource(current, input.dataSourceId))
      throw new Error("ESHOP_IDENTITY_OR_PARENT_MISMATCH");
    const patch = selectiveNotionProperties(current.properties ?? {}, properties);
    page = patch ? await patchPage(input.bindings, input.pageId, patch) : current;
  } else {
    page = await createPage(input.bindings, input.dataSourceId, properties);
  }

  // Notion's 200 response is not sufficient proof of durable field parity.
  // A rejected or partial echo must never advance the common D1 baseline.
  if (!page?.id || (input.pageId && page.id !== input.pageId)
      || !notionPageBelongsToDataSource(page, input.dataSourceId)
      || !page.properties || await snapshotHash(notionSnapshot(page)) !== hash) {
    throw new Error("NOTION_ESHOP_WRITEBACK_ECHO_MISMATCH");
  }
  await saveMapping({
    database: input.database,
    pageId: page.id,
    shopId: input.shop.id,
    contentHash: hash,
    notionLastEditedTime: page.last_edited_time ?? syncedAt,
    psipediaUpdatedAt: input.shop.updatedAt,
    syncedAt,
  });
  await recordProfileFieldBaseline({
    database: input.database, agenda: "eshops", entityId: input.shop.id,
    pageId: page.id, hash, snapshot: profileSnapshot(input.shop), syncedAt,
  });
}

function readyForCreate(page: NotionPage,staged=false) {
  if (page.archived || page.in_trash || notionRichTextProperty(page, "Psipedia ID")) return false;
  const desired = notionSnapshot(page);
  const rawStatus = notionSelectProperty(page, "Psipedia stav");
  if(staged){
    // Keep the minimum identity and creation signal, but do not require
    // editorial completion until the Admin explicitly publishes the draft.
    const rawId=page.properties?.["Psipedia ID"] as {type?:string;rich_text?:unknown[]}|undefined;
    return rawId?.type==="rich_text"&&Array.isArray(rawId.rich_text)&&rawId.rich_text.length===0&&
      (rawStatus==="Koncept"||rawStatus==="Publikované")&&!!desired.name&&/^[a-z0-9-]{1,100}$/.test(desired.slug)&&
      Object.keys(ESHOP_V2_FIELDS).every(field=>observeEshopV2Property(page.properties,field as keyof typeof ESHOP_V2_FIELDS).present);
  }
  return Boolean(
    (rawStatus === "Koncept" || rawStatus === "Publikované")
    && desired.name
    && /^[a-z0-9-]{1,100}$/.test(desired.slug)
    && desired.websiteUrl
    && desired.description
    && desired.sourceUrl
  );
}

async function prepareLogo(bindings: NotionEshopSyncBindings, desiredUrl: string, current?: ManagedEshop | null) {
  const source = clean(desiredUrl);
  if (!source) {
    return {
      imageUrl: null as string | null,
      imageKey: null as string | null,
      uploadedKey: null as string | null,
      replacedKeys: current?.logoKey ? [current.logoKey] : [] as string[],
    };
  }

  const own = localizeOwnAsset(source);
  if (own) {
    const key = own.startsWith("/media/") ? own.slice("/media/".length) : null;
    return {
      imageUrl: own,
      imageKey: key,
      uploadedKey: null as string | null,
      replacedKeys: current?.logoKey && current.logoKey !== key ? [current.logoKey] : [] as string[],
    };
  }

  return prepareNotionMainImage({
    bindings,
    sourceUrl: source,
    sourcePageUrl: current?.websiteUrl ?? source,
    altText: current?.name ?? "Logo e-shopu",
    folder: "eshops",
    existingImageUrl: current?.logoUrl ?? null,
    existingImageKey: current?.logoKey ?? null,
  });
}

function updateInput(
  snapshot: EditableSnapshot,
  logo: { imageUrl: string | null; imageKey: string | null },
): ManagedEshopUpdateInput {
  return {
    name: snapshot.name,
    slug: snapshot.slug,
    websiteUrl: snapshot.websiteUrl,
    description: snapshot.description,
    sourceUrl: snapshot.sourceUrl,
    logoUrl: logo.imageUrl,
    logoKey: logo.imageKey,
    focusTags: snapshot.focusTags,
    status: snapshot.status,
  };
}

async function createFromNotion(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  page: NotionPage;
}) {
  const desired = notionSnapshot(input.page);
  const logo = await prepareLogo(input.bindings, desired.logoUrl, null);
  try {
    // Notion is an import source, not publication authority for a new E-shop.
    // A newly created canonical profile always awaits Admin approval.
    return await createManagedEshop(updateInput({ ...desired, status: "draft" }, logo), SYSTEM_ACTOR, input.database);
  } catch (error) {
    if (logo.uploadedKey) await cleanupNotionImageKeys(input.bindings.BUCKET, [logo.uploadedKey]);
    throw error;
  }
}

/**
 * A signed webhook and the hourly sweep may observe the same unmapped page.
 * Acquire existing D1 locks before creating a canonical E-shop and establish
 * durable one-to-one mapping BEFORE any uncertain remote PATCH.
 */
async function importUnmappedEshop(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  page: NotionPage;
  dataSourceId: string;
}): Promise<"created" | "already-mapped" | "not-ready" | "review-required"> {
  let releaseAgenda: (() => Promise<void>) | null = null;
  let releasePage: (() => Promise<void>) | null = null;
  let canonicalWriteUncertain = false;
  try {
    if (input.bindings.NOTION_PROFILE_AUTHORITY_MODE !== "validated-text") {
      releaseAgenda = await acquireGeminiNotionLock(input.database, "notion-eshop-import");
      if (!releaseAgenda) throw new Error("ESHOP_IMPORT_BUSY");
    }
    releasePage = await acquireGeminiNotionLock(input.database, input.page.id);
    if (!releasePage) throw new Error("ESHOP_IMPORT_PAGE_BUSY");

    // Re-evaluate evidence under both locks, never from a stale webhook body.
    if (await loadMappingByPage(input.database, input.page.id)) return "already-mapped";
    if (await notionPageIsTombstoned(input.database,input.page.id)) return "not-ready";
    const latest = await fetchPage(input.bindings, input.page.id);
    if (latest.id !== input.page.id ||
        !notionPageBelongsToDataSource(latest, input.dataSourceId))
      throw new Error("ESHOP_IMPORT_PAGE_UNSAFE");
    if (latest.last_edited_time !== input.page.last_edited_time)
      throw new Error("ESHOP_IMPORT_STALE_REVISION");
    if (!readyForCreate(latest,input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text") || await notionPageIsTombstoned(input.database,latest.id)) return "not-ready";

    if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      const draft=notionSnapshot(latest);
      const identities=await input.database.prepare("SELECT id,slug,name,website_url FROM managed_eshops ORDER BY id LIMIT 5001").all<{id:number;slug:string;name:string;website_url:string|null}>();
      if(!identities.success||identities.results.length>5000)throw Error("ESHOP_DUPLICATE_SCAN_INCOMPLETE");
      const name=normalizeProfileIdentity(draft.name),site=profileIdentityWebsite(draft.websiteUrl);
      if(identities.results.some(row=>(!!draft.slug&&row.slug===draft.slug)||(!!name&&normalizeProfileIdentity(row.name)===name)||(!!site&&profileIdentityWebsite(row.website_url)===site)))return "review-required";
    }
    // A lost D1 create acknowledgement is ambiguous: preserve both locks,
    // rather than retrying into an accidental duplicate canonical identity.
    canonicalWriteUncertain = true;
    const created = await createFromNotion({
      database: input.database, bindings: input.bindings, page: latest,
    });
    const syncedAt = new Date().toISOString();
    await saveMapping({
      database: input.database, pageId: latest.id, shopId: created.id,
      contentHash: input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"?PROFILE_INBOUND_ID_PENDING:"", notionLastEditedTime: latest.last_edited_time ?? null,
      psipediaUpdatedAt: null, syncedAt,
    });
    // An empty provisional hash cannot be mistaken for a verified common
    // baseline. The established syncMapped reconciler retries safe writeback.
    canonicalWriteUncertain = false;
    if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      await acknowledgeStagedEshopDraft(input.database,input.bindings,input.dataSourceId,created,latest.id);
      return "created";
    }
    await writeShopToNotion({
      database: input.database, bindings: input.bindings,
      dataSourceId: input.dataSourceId, shop: created, pageId: latest.id,
    });
    return "created";
  } finally {
    if (!canonicalWriteUncertain) {
      if (releasePage) await releasePage();
      if (releaseAgenda) await releaseAgenda();
    }
  }
}

async function applyNotionToShop(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  page: NotionPage;
  shop: ManagedEshop;
  desiredOverride?: EditableSnapshot;
}) {
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")throw Error("PROFILE_AUTHORITY_LEGACY_TRANSFER_DISABLED");
  const desired = input.desiredOverride ?? notionSnapshot(input.page);
  const logo = await prepareLogo(input.bindings, desired.logoUrl, input.shop);
  try {
    const updated = await updateManagedEshop(
      input.shop.id,
      updateInput(desired, logo),
      SYSTEM_ACTOR,
      input.database,
    );
    if (!updated) throw new Error("E-shop sa pri synchronizácii nepodarilo uložiť.");
    await cleanupNotionImageKeys(input.bindings.BUCKET, logo.replacedKeys);
    return updated;
  } catch (error) {
    if (logo.uploadedKey) await cleanupNotionImageKeys(input.bindings.BUCKET, [logo.uploadedKey]);
    throw error;
  }
}

async function recentPages(bindings: NotionEshopSyncBindings, dataSourceId: string) {
  const response = await notionRequest<NotionQueryResponse>(
    bindings,
    "/data_sources/" + encodeURIComponent(dataSourceId) + "/query",
    {
      method: "POST",
      body: JSON.stringify({
        sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
        page_size: NOTION_SCAN_BATCH,
      }),
    },
  );
  return response.results ?? [];
}

async function bootstrapIds(database: D1Database,staged=false) {
  const result = await database.prepare(
    "SELECT shop.id FROM managed_eshops shop " +
    "LEFT JOIN eshop_notion_sync ens ON ens.eshop_id=shop.id " +
    "WHERE ens.eshop_id IS NULL "+(staged?"AND shop.status<>\'archived\' AND NOT EXISTS(SELECT 1 FROM notion_unified_manual_fence f WHERE f.agenda=\'eshops\' AND f.entity_id=CAST(shop.id AS TEXT)) AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones t WHERE t.kind=\'eshops\' AND t.record_id=shop.id) ":"")+"ORDER BY shop.id ASC LIMIT ?1",
  ).bind(BOOTSTRAP_BATCH).all<{ id: number }>();
  return (result.results ?? []).map((row) => Number(row.id)).filter(Number.isSafeInteger);
}

async function changedIds(database: D1Database) {
  const result = await database.prepare(
    "SELECT shop.id FROM managed_eshops shop " +
    "JOIN eshop_notion_sync ens ON ens.eshop_id=shop.id " +
    "WHERE COALESCE(ens.psipedia_updated_at,'') <> shop.updated_at " +
    "OR EXISTS (SELECT 1 FROM eshop_ratings rating WHERE rating.eshop_id=shop.id AND rating.updated_at > ens.last_synced_at) " +
    "ORDER BY shop.updated_at ASC, shop.id ASC LIMIT ?1",
  ).bind(CHANGED_BATCH).all<{ id: number }>();
  return (result.results ?? []).map((row) => Number(row.id)).filter(Number.isSafeInteger);
}

async function findEshopIdentityPage(bindings:NotionEshopSyncBindings,dataSourceId:string,shopId:number){
  const result=await notionRequest<NotionQueryResponse>(bindings,"/data_sources/"+encodeURIComponent(dataSourceId)+"/query",{
    method:"POST",body:JSON.stringify({filter:{property:"Psipedia ID",rich_text:{equals:String(shopId)}},page_size:3}),
  });
  if(!Array.isArray(result.results)||result.has_more||result.results.length>1)
    throw Error("ESHOP_IDENTITY_AMBIGUOUS");
  const page=result.results[0];
  if(page&&(!notionPageBelongsToDataSource(page,dataSourceId)||page.archived||page.in_trash||
    notionRichTextProperty(page,"Psipedia ID")!==String(shopId)))throw Error("ESHOP_IDENTITY_OR_PARENT_MISMATCH");
  return page??null;
}

async function recoverMapping(input: { database: D1Database; bindings:NotionEshopSyncBindings; dataSourceId:string; page: NotionPage }) {
  const rawId = notionRichTextProperty(input.page, "Psipedia ID");
  if (!/^[1-9]\d*$/.test(rawId)) return null;
  const shopId = Number(rawId);
  if (!Number.isSafeInteger(shopId) || shopId <= 0) return null;
  const shop = await getManagedEshopById(shopId, input.database);
  if (!shop) return null;

  const existing = await loadMappingByShop(input.database, shopId);
  if (existing && existing.notion_page_id !== input.page.id) {
    throw new Error("Psipedia e-shop ID " + shopId + " už je prepojený s iným Notion záznamom.");
  }

  if(shop.status==="archived"||await notionPageMustSkipInboundSync(input.database,input.page.id))
    throw Error("ESHOP_MAPPING_REVIEW_REQUIRED");
  const unique=await findEshopIdentityPage(input.bindings,input.dataSourceId,shopId);
  if(!unique||unique.id!==input.page.id)throw Error("ESHOP_IDENTITY_AMBIGUOUS");
  const fresh=await fetchPage(input.bindings,input.page.id);
  const latest=await getManagedEshopById(shopId,input.database);
  if(fresh.id!==input.page.id||fresh.archived||fresh.in_trash||!notionPageBelongsToDataSource(fresh,input.dataSourceId)||
    notionRichTextProperty(fresh,"Psipedia ID")!==String(shopId)||!latest||latest.updatedAt!==shop.updatedAt)
    throw Error("ESHOP_MAPPING_REVIEW_REQUIRED");
  const snapshot = profileSnapshot(shop);
  const hash = await snapshotHash(snapshot);
  // A self-reported Notion Sync hash is not evidence of a shared baseline.
  if (await snapshotHash(notionSnapshot(fresh)) !== hash) {
    throw new Error("ESHOP_MAPPING_REVIEW_REQUIRED");
  }
  const syncedAt = new Date().toISOString();
  await saveMapping({
    database: input.database, pageId: input.page.id, shopId,
    contentHash: hash, notionLastEditedTime: fresh.last_edited_time ?? null,
    psipediaUpdatedAt: shop.updatedAt, syncedAt,
  });
  await recordProfileFieldBaseline({
    database: input.database, agenda: "eshops", entityId: shopId,
    pageId: input.page.id, hash, snapshot, syncedAt,
  });
  return loadMappingByShop(input.database, shopId);
}


/** Narrow SQL writer: a Notion field event cannot rewrite any sibling field. */
async function saveEshopEditorialField(
  database: D1Database, current: ManagedEshop,
  path: Exclude<EshopEventField, "logoUrl">, value: EditableSnapshot[typeof path],
): Promise<ManagedEshop> {
  const columns: Record<Exclude<EshopEventField, "logoUrl">, string> = {
    name: "name", websiteUrl: "website_url", description: "description",
    sourceUrl: "source_url", focusTags: "focus_tags_json",
  };
  const column = columns[path];
  if (!column) throw new Error("ESHOP_FIELD_UNKNOWN");
  const normalized = path === "focusTags"
    ? JSON.stringify(Array.isArray(value)
      ? value.filter(item => typeof item === "string" && item.trim()).slice(0, 12) : [])
    : typeof value === "string" ? value.trim() : "";
  if (path === "name" && !String(normalized).trim()) throw new Error("ESHOP_NAME_REQUIRED");
  const now = new Date().toISOString();
  const row = await database.prepare(
    "UPDATE managed_eshops SET " + column + "=?, updated_at=?, updated_by=? " +
    "WHERE id=? AND status <> 'archived' AND updated_at=? RETURNING id",
  ).bind(normalized, now, SYSTEM_ACTOR, current.id, current.updatedAt).first<{id: number}>();
  if (!row) throw new Error("ESHOP_FIELD_WRITE_CONFLICT");
  const updated = await getManagedEshopById(current.id, database);
  if (!updated) throw new Error("ESHOP_FIELD_RELOAD_FAILED");
  return updated;
}

type EshopV2Scope = {
  database:D1Database; bindings:NotionEshopSyncBindings; dataSourceId:string; mapping:EshopNotionMapping;
};
const equalV2=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

/** Each observation revalidates ownership and the canonical revision. No
 * record timestamp is interpreted as an authenticated editorial receipt. */
async function observeEshopV2(input:EshopV2Scope,field:EshopAdminField,allowUrlChange=false){
  const {database,bindings,mapping,dataSourceId}=input;
  const before=await getManagedEshopById(mapping.eshop_id,database);
  const currentMapping=await loadMappingByShop(database,mapping.eshop_id);
  if(!before||currentMapping?.notion_page_id!==mapping.notion_page_id||
    currentMapping.content_hash!==mapping.content_hash||await notionPageIsTombstoned(database,mapping.notion_page_id))
    throw Error("ESHOP_V2_MAPPING_CHANGED");
  const page=await fetchPage(bindings,mapping.notion_page_id);
  if(page.id!==mapping.notion_page_id||!notionPageBelongsToDataSource(page,dataSourceId)||
    notionRichTextProperty(page,"Psipedia ID")!==String(before.id)||
    (!allowUrlChange&&notionUrlProperty(page,"URL Psipedia")!==SITE_URL+"/recenzie/eshopy/"+before.slug))
    throw Error("ESHOP_V2_IDENTITY_CHANGED");
  const after=await getManagedEshopById(before.id,database);
  const latestMapping=await loadMappingByShop(database,before.id);
  if(!after||after.updatedAt!==before.updatedAt||after.status!==before.status||
    latestMapping?.notion_page_id!==page.id||latestMapping.content_hash!==mapping.content_hash||
    await notionPageIsTombstoned(database,page.id))
    throw Error("ESHOP_V2_REVISION_CHANGED");
  const canonical=profileSnapshot(after);
  // Invalid JSON is not an observed empty array.
  let present=true;
  if(field==="focusTags"){
    const raw=await database.prepare("SELECT focus_tags_json FROM managed_eshops WHERE id=? AND updated_at=?")
      .bind(after.id,after.updatedAt).first<{focus_tags_json:string}>();
    try{present=Boolean(raw)&&equalV2(JSON.parse(raw!.focus_tags_json),canonical.focusTags);}catch{present=false;}
  }
  const notion=field==="slug"||field==="status"||field==="logoKey"?{present:false as const}:observeEshopV2Property(page.properties,field);
  const physical=field==="logoKey"?after.logoKey:canonical[field];
  const logical=bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&field==="logoUrl"&&notion.present?await profileMediaSourceAlias("eshops",physical,notion.value,bindings.BUCKET):physical;
  const psipedia=present?{present:true as const,value:logical}:{present:false as const};
  return {shop:after,page,canonical,notion,psipedia};
}

async function syncEshopV2Fields(input:EshopV2Scope,fields:readonly EshopAdminField[],direction:"pull"|"push"){
  const unique=[...new Set(fields)];
  if(unique.includes("slug"))unique.splice(0,0,...unique.splice(unique.indexOf("slug"),1));
  let changed=0;
  const failed:string[]=[];
  for(const field of unique){
    try{
      const structural=field==="slug"||field==="status"||field==="logoKey";
      if(structural&&direction==="pull")throw Error("ESHOP_V2_PROTECTED_FIELD");
      // Logo key is dependent metadata, not an independent editable field.
      // A URL write exports the corresponding key together; never export a
      // changed key while a divergent URL is unresolved.
      const first=await observeEshopV2(input,field,field==="slug");
      if(first.shop.status==="archived"&&!structural)throw Error("ESHOP_V2_ARCHIVED");
      const identity={agenda:"eshops" as const,entityId:String(first.shop.id),pageId:first.page.id,field};
      const authority=input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text";
      const stored=structural||authority?null:await readProfileFieldBaseline({
        database:input.database,agenda:"eshops",entityId:first.shop.id,pageId:first.page.id,expectedHash:input.mapping.content_hash,
      });
      // A whole-record hash is usable only when it proves the exact snapshot.
      const baseline=stored??(!structural&&!authority&&await snapshotHash(first.canonical)===input.mapping.content_hash?first.canonical:null);
      const reservation=structural?null:await reserveUnifiedField({
        database:input.database,identity,authorityBindings:input.bindings,
        authorityProperty:first.page.properties?.[ESHOP_V2_FIELDS[field as keyof typeof ESHOP_V2_FIELDS]],notion:first.notion,psipedia:first.psipedia,direction,
        historicalBaseline:baseline&&Object.hasOwn(baseline,field)?{value:baseline[field as keyof EditableSnapshot],version:input.mapping.content_hash}:null,
        psipediaEdit:authority?undefined:await readUnifiedAdminEdit(input.database,identity,first.shop.updatedAt),
      });
      if(!structural&&!reservation)continue;
      const value=reservation?reservation.value:first.psipedia.present?first.psipedia.value:undefined;
      const fresh=await observeEshopV2(input,field,field==="slug");
      if(fresh.shop.updatedAt!==first.shop.updatedAt||fresh.page.last_edited_time!==first.page.last_edited_time||
        !equalV2(first.notion,fresh.notion)||!equalV2(first.psipedia,fresh.psipedia))
        throw Error("ESHOP_V2_SOURCE_CHANGED");
      if(direction==="pull"){
        if(structural)throw Error("ESHOP_V2_PROTECTED_FIELD");
        let logo:{imageUrl:string|null;imageKey:string|null}|undefined;
        let mediaProof:VerifiedProfileMedia|undefined;
        if(field==="logoUrl"){
          // External fetch may transform the URL into a new R2 identity.
          // That is not equality proof; defer the alias-aware media workflow.
          if(reservation?.profileAuthority){mediaProof=await prepareProfileMedia("eshops",value,input.bindings,fresh.canonical.logoUrl);logo={imageUrl:mediaProof.url,imageKey:mediaProof.key};}
          else {
          const own=typeof value==="string"?localizeOwnAsset(value):null;
          if(!own||!own.startsWith("/media/eshops/")||!input.bindings.BUCKET)
            throw Error("ESHOP_V2_LOGO_REQUIRES_MEDIA_REVIEW");
          const key=own.slice("/media/".length);
          if(!await input.bindings.BUCKET.head(key))throw Error("ESHOP_V2_LOGO_MISSING");
          logo={imageUrl:own,imageKey:key};
          }
          // Recheck after the R2 read. Old assets are not deleted here.
          const current=await observeEshopV2(input,field);
          if(current.shop.updatedAt!==fresh.shop.updatedAt||current.page.last_edited_time!==fresh.page.last_edited_time||
            !equalV2(current.notion,fresh.notion))throw Error("ESHOP_V2_SOURCE_CHANGED");
        }
        if(reservation)await assertUnifiedReservationCurrent(input.database,reservation);
        await updateEshopV2NotionField({database:input.database,id:first.shop.id,pageId:first.page.id,
          revision:first.shop.updatedAt,field,value,logo,mediaProof,authorityReservation:reservation??undefined});
      }else{
        const all=notionProperties(fresh.shop,"",new Date().toISOString()) as Record<string,unknown>;
        const names=field==="slug"?["Slug","URL Psipedia"]:field==="status"?["Psipedia stav"]:
          field==="logoKey"?["Logo key"]:field==="logoUrl"?["Logo URL","Logo Psipedia","Logo key"]:[ESHOP_V2_FIELDS[field]];
        if(field==="logoKey"){
          const remoteLogo=observeEshopV2Property(fresh.page.properties,"logoUrl");
          if(!remoteLogo.present||remoteLogo.value!==fresh.canonical.logoUrl)throw Error("ESHOP_V2_LOGO_KEY_REVIEW");
        }
        const required=names[0];
        if(!Object.hasOwn(fresh.page.properties??{},required))throw Error("ESHOP_V2_SCHEMA_MISSING");
        const desired=Object.fromEntries(names.filter(name=>Object.hasOwn(fresh.page.properties??{},name)).map(name=>[name,all[name]]));
        if(field==="slug"&&!Object.hasOwn(desired,"URL Psipedia"))throw Error("ESHOP_V2_SCHEMA_MISSING");
        const patch=selectiveNotionProperties(fresh.page.properties??{},desired);
        if(reservation)await assertUnifiedReservationCurrent(input.database,reservation);
        if(patch)await patchPage(input.bindings,first.page.id,patch);
        const confirmed=await observeEshopV2(input,field);
        if(confirmed.shop.updatedAt!==fresh.shop.updatedAt||
          Object.entries(desired).some(([name,v])=>!sameNotionProperty(confirmed.page.properties?.[name],v)))
          throw Error("ESHOP_V2_ECHO_MISMATCH");
      }
      const verified=await observeEshopV2(input,field);
      if(reservation)await confirmUnifiedField(input.database,reservation,verified.notion,verified.psipedia);
      changed++;
    }catch(error){
      failed.push(field);
      console.warn("ESHOP_V2_FIELD_PENDING",input.mapping.eshop_id,field,error instanceof Error?error.message:"UNKNOWN");
    }
  }
  if(failed.length)throw Error("ESHOP_V2_FIELDS_PENDING: "+failed.join(","));
  return changed?(direction==="pull"?"pulled" as const:"pushed" as const):"unchanged" as const;
}

async function syncMapped(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  dataSourceId: string;
  mapping: EshopNotionMapping;
  page?: NotionPage;
  forcePush?: boolean;
  manualDirection?: ManualFieldDirection;
  webhookChangedPropertyIds?: readonly string[];
  adminChangedFields?: readonly EshopAdminField[];
}) {
  if(await notionPageMustSkipInboundSync(input.database,input.mapping.notion_page_id))return "unchanged" as const;
  const shop = await getManagedEshopById(input.mapping.eshop_id, input.database);
  if (!shop) throw new Error("ESHOP_CANONICAL_MAPPING_ORPHAN");
  const page = input.page ?? await fetchPage(input.bindings, input.mapping.notion_page_id);
  if (page.id !== input.mapping.notion_page_id
    || !notionPageBelongsToDataSource(page, input.dataSourceId)) {
    throw new Error("ESHOP_IDENTITY_OR_PARENT_MISMATCH");
  }

  const claimedId = notionRichTextProperty(page, "Psipedia ID");
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
    if(input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true")throw Error("PROFILE_AUTHORITY_REQUIRES_V2");
    if(input.mapping.content_hash===PROFILE_INBOUND_ID_PENDING){await acknowledgeStagedEshopDraft(input.database,input.bindings,input.dataSourceId,shop,page.id);return "pushed" as const;}
    await mirrorStandaloneReviewFlag({database:input.database,bindings:input.bindings,agenda:"eshops",id:shop.id,pageId:page.id,sourceId:input.dataSourceId});
    if(await readStandaloneReviewLock(input.database,"eshops",shop.id))return "unchanged" as const;
    if(input.manualDirection||input.forcePush)throw Error("PROFILE_AUTHORITY_LEGACY_TRANSFER_DISABLED");
    if(input.adminChangedFields!==undefined)return "unchanged" as const;
  }
  if ((input.webhookChangedPropertyIds !== undefined || input.adminChangedFields !== undefined)
      && claimedId !== String(shop.id))
    throw new Error("ESHOP_FIELD_EVENT_IDENTITY_MISMATCH");
  if (claimedId !== String(shop.id)) {
    // Never overwrite a page explicitly claimed by a different D1 entity.
    if (claimedId || (input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED==="true"&&!input.manualDirection)) throw new Error("ESHOP_IDENTITY_CONFLICT");
    await writeShopToNotion({ database: input.database, bindings: input.bindings, dataSourceId: input.dataSourceId, shop, pageId: page.id });
    return "pushed" as const;
  }

  if(input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED==="true"&&!input.manualDirection){
    if(input.webhookChangedPropertyIds!==undefined)
      return syncEshopV2Fields(input,eshopNotionEditedFields(page,input.webhookChangedPropertyIds),"pull");
    if(input.adminChangedFields!==undefined)
      return syncEshopV2Fields(input,input.adminChangedFields,"push");
    // No unsigned legacy bulk editorial overwrite in V2. Catch-up is step 10.
    return mirrorEshopSystemFields(input);
  }

  // Explicit field events replace record-wide reconciliation for mapped shops.
  // Canonical slug and publication are never imported from Notion events.
  if (!input.manualDirection && input.webhookChangedPropertyIds !== undefined) {
    const paths = eshopNotionEditedFields(page, input.webhookChangedPropertyIds);
    const remote = notionSnapshot(page);
    let applied = 0;
    const failed: EshopEventField[] = [];
    for (const path of paths) {
      const current = await getManagedEshopById(shop.id, input.database);
      if (!current) throw new Error("ESHOP_FIELD_CANONICAL_MISSING");
      const before = profileSnapshot(current);
      if (JSON.stringify(before[path]) === JSON.stringify(remote[path])) continue;
      try {
        if (path === "name" && !remote.name.trim()) throw new Error("ESHOP_NAME_REQUIRED");
        const desired: EditableSnapshot = { ...before, [path]: remote[path] };
        if (path === "logoUrl") {
          await applyNotionToShop({
            database: input.database, bindings: input.bindings, page, shop: current,
            desiredOverride: desired,
          });
        } else {
          // Exactly ONE D1 column is updated; stale editors cannot overwrite
          // unrelated contacts, labels, publication or uploaded images.
          await saveEshopEditorialField(input.database, current, path, remote[path]);
        }
        const saved = await getManagedEshopById(shop.id, input.database);
        if (!saved || JSON.stringify(profileSnapshot(saved)[path]) !== JSON.stringify(remote[path]))
          throw new Error("ESHOP_FIELD_WRITE_NOT_VERIFIED");
        applied++;
      } catch (error) {
        console.error("ESHOP_FIELD_EVENT_FAILED", shop.id, path, error);
        failed.push(path);
      }
    }
    if (failed.length) throw new Error("ESHOP_FIELD_EVENTS_PENDING: " + failed.join(","));
    if (paths.length) await patchPage(input.bindings, page.id, {
      "Sync stav": select("Synchronizované"),
      "Sync chyba": notionTextValue(""),
      "Posledný sync": date(new Date().toISOString()),
    });
    // Do not advance the old whole-record mapping hash after a partial event.
    return applied ? "pulled" as const : "unchanged" as const;
  }

  if (!input.manualDirection && input.adminChangedFields !== undefined) {
    const fields = [...new Set(input.adminChangedFields)];
    if (!fields.length) return "unchanged" as const;
    const properties = notionProperties(shop, "", new Date().toISOString()) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    for (const field of fields) {
      if (field === "logoKey") {
        if (Object.hasOwn(page.properties ?? {}, "Logo key"))
          patch["Logo key"] = properties["Logo key"];
        continue;
      }
      if (field === "slug") {
        for (const name of ["Slug", "URL Psipedia"]) {
          if (!Object.hasOwn(page.properties ?? {}, name)) throw new Error("ESHOP_ADMIN_FIELD_SCHEMA_MISSING: " + name);
          patch[name] = properties[name];
        }
        continue;
      }
      if (field === "status") {
        if (!Object.hasOwn(page.properties ?? {}, "Psipedia stav")) throw new Error("ESHOP_STATUS_NOTION_MISSING");
        patch["Psipedia stav"] = properties["Psipedia stav"];
        continue;
      }
      const name = ESHOP_EVENT_FIELDS[field];
      if (!name || !Object.hasOwn(page.properties ?? {}, name))
        throw new Error("ESHOP_ADMIN_FIELD_SCHEMA_MISSING: " + String(field));
      patch[name] = properties[name];
      if (field === "logoUrl" && Object.hasOwn(page.properties ?? {}, "Logo Psipedia"))
        patch["Logo Psipedia"] = properties["Logo Psipedia"];
    }
    const actual = selectiveNotionProperties(page.properties ?? {}, patch);
    if (!actual) return "unchanged" as const;
    const written = await patchPage(input.bindings, page.id, actual);
    const confirmed = written.properties ? written : await fetchPage(input.bindings, page.id);
    if (confirmed.id !== page.id || !notionPageBelongsToDataSource(confirmed, input.dataSourceId)
      || Object.entries(actual).some(([name, value]) =>
        !sameNotionProperty(confirmed.properties?.[name], value)))
      throw new Error("ESHOP_ADMIN_FIELD_ECHO_MISMATCH");
    return "pushed" as const;
  }

  const profileHash = await snapshotHash(profileSnapshot(shop));
  const pageHash = await snapshotHash(notionSnapshot(page));
  if(input.manualDirection){
    const group=NOTION_AUTHORITY_GROUPS.find(g=>g.scope==="eshops");
    if(!group)throw Error("TRANSFER_ESHOP_FIELDS_MISSING");
    const plan=planOwnerDirectedFields({
      notion:notionSnapshot(page) as Record<string,unknown>,
      admin:profileSnapshot(shop) as Record<string,unknown>,
      direction:input.manualDirection,
      editablePaths:group.fields.filter(f=>!f.locked).map(f=>f.id),
      protectedPaths:new Set(["slug","status"]),
    });
    if(!plan.changes.length)return "unchanged" as const;
    let updated=shop;
    if(input.manualDirection==="NOTION_TO_ADMIN"){
      const latest=await fetchPage(input.bindings,page.id);
      if(latest.id!==page.id||!notionPageBelongsToDataSource(latest,input.dataSourceId)
        ||await snapshotHash(notionSnapshot(latest))!==pageHash)
        throw Error("TRANSFER_ESHOP_SOURCE_CHANGED");
      const current=await getManagedEshopById(shop.id,input.database);
      if(!current||current.updatedAt!==shop.updatedAt)
        throw Error("TRANSFER_ESHOP_ADMIN_CHANGED");
      updated=await applyNotionToShop({
        database:input.database,bindings:input.bindings,page:latest,shop:current,
        desiredOverride:plan.desired as EditableSnapshot,
      });
    }
    await writeShopToNotion({
      database:input.database,bindings:input.bindings,
      dataSourceId:input.dataSourceId,shop:updated,pageId:page.id,
    });
    return input.manualDirection==="NOTION_TO_ADMIN"?"pulled" as const:"pushed" as const;
  }
  const lastHash = input.mapping.content_hash;
  const profileChanged = profileHash !== lastHash;
  const notionChanged = pageHash !== lastHash;

  if (!profileChanged && !notionChanged) {
    const metadataChanged = (page.last_edited_time ?? null) !== input.mapping.notion_last_edited_time;
    if (input.forcePush || metadataChanged) {
      await writeShopToNotion({ database: input.database, bindings: input.bindings, dataSourceId: input.dataSourceId, shop, pageId: page.id });
      return "pushed" as const;
    }
    await recordProfileFieldBaseline({
      database: input.database, agenda: "eshops", entityId: shop.id,
      pageId: page.id, hash: profileHash, snapshot: profileSnapshot(shop),
      syncedAt: new Date().toISOString(),
    });
    return "unchanged" as const;
  }

  // Per-field reconciliation: the previous acknowledged common snapshot is
  // authoritative evidence, not record-level Notion/Psipedia edit timestamps.
  const canonical = profileSnapshot(shop);
  const notion = notionSnapshot(page);
  const stored = await readProfileFieldBaseline({
    database: input.database, agenda: "eshops", entityId: shop.id,
    pageId: page.id, expectedHash: lastHash,
  });
  const baseline = trustedProfileBaselineFromHashes({
    recorded: stored, notion, psipedia: canonical,
    mappingHash: lastHash, notionHash: pageHash, psipediaHash: profileHash,
  });
  const resolution = reconcileProfileFields({
    baseline, notion, psipedia: canonical,
    protectedFields: new Set(["slug", "status"]),
    canonicalFieldsWin: true,
    authorities: await readNotionFieldAuthorities(input.database,"eshops"),
    // Match Directory: never let historical source priority undo a verified edit.
    changedSideWins: true,
  });
  if (resolution.kind === "CONFLICT") {
    throw new Error("ESHOP_FIELD_REVIEW_REQUIRED (" +
      resolution.conflicts.map(({field, reason}) => field + ":" + reason).join(", ").slice(0,700) + ")");
  }

  const merged = resolution.merged as EditableSnapshot;
  const changedCanonical = await snapshotHash(merged) !== profileHash;
  const updated = changedCanonical
    ? await applyNotionToShop({
        database: input.database, bindings: input.bindings, page, shop,
        desiredOverride: merged,
      }) : shop;
  await writeShopToNotion({
    database: input.database, bindings: input.bindings,
    dataSourceId: input.dataSourceId, shop: updated, pageId: page.id,
  });
  return changedCanonical ? "pulled" as const : "pushed" as const;
}

/**
 * The hourly safety net still mirrors Admin-owned ratings and publication.
 * Never replay old editorial hashes after a per-property webhook/PUT update.
 */
async function mirrorEshopSystemFields(input: {
  database: D1Database; bindings: NotionEshopSyncBindings;
  dataSourceId: string; mapping: EshopNotionMapping;
}): Promise<"pushed" | "unchanged"> {
  if(await notionPageIsTombstoned(input.database,input.mapping.notion_page_id))return "unchanged";
  const shop = await getManagedEshopById(input.mapping.eshop_id, input.database);
  if (!shop) return "unchanged";
  const page = await fetchPage(input.bindings, input.mapping.notion_page_id);
  if (page.id !== input.mapping.notion_page_id ||
      !notionPageBelongsToDataSource(page, input.dataSourceId) ||
      notionRichTextProperty(page, "Psipedia ID") !== String(shop.id))
    throw new Error("ESHOP_SYSTEM_MIRROR_IDENTITY_MISMATCH");
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
    await mirrorStandaloneReviewFlag({database:input.database,bindings:input.bindings,agenda:"eshops",id:shop.id,pageId:page.id,sourceId:input.dataSourceId});
    if(await readStandaloneReviewLock(input.database,"eshops",shop.id))return "unchanged";
  }
  const all = notionProperties(shop, "", new Date().toISOString()) as Record<string, unknown>;
  const names = [
    "Počet hodnotení", "Celkové hodnotenie", "Doručenie",
    "Komunikácia", "Sortiment", "Ceny", "Aktualizované Psipedia",
    "Publikované Psipedia", "Psipedia stav",
  ];
  const desired = Object.fromEntries(names.filter(name =>
    Object.hasOwn(page.properties ?? {}, name)).map(name => [name, all[name]]));
  // Only clear an error produced by this system mirror. An unrelated
  // editorial/field-event failure belongs to its own retry flow.
  if (notionRichTextProperty(page, "Sync chyba").startsWith("ESHOP_SYSTEM_MIRROR_ECHO_MISMATCH")) {
    for (const [name, value] of Object.entries({
      "Sync stav": select("Synchronizované"),
      "Sync chyba": notionTextValue(""),
      "Posledný sync": all["Posledný sync"],
    })) {
      if (Object.hasOwn(page.properties ?? {}, name)) desired[name] = value;
    }
  }
  const patch = selectiveNotionProperties(page.properties ?? {}, desired);
  if (patch) {
    const updated = await patchPage(input.bindings, page.id, patch);
    // PATCH can return an incomplete/stale echo. Confirm against one fresh
    // GET before rejecting the write, but never acknowledge a real mismatch.
    const mismatchedFields = (candidate: NotionPage) => {
      if (candidate.id !== page.id || !notionPageBelongsToDataSource(candidate, input.dataSourceId))
        throw new Error("ESHOP_SYSTEM_MIRROR_ECHO_MISMATCH (identity)");
      return Object.entries(patch).filter(([name, value]) =>
        !sameNotionProperty(candidate.properties?.[name], value)).map(([name]) => name);
    };
    let mismatches = mismatchedFields(updated.properties ? updated : await fetchPage(input.bindings, page.id));
    if (mismatches.length) mismatches = mismatchedFields(await fetchPage(input.bindings, page.id));
    if (mismatches.length)
      throw new Error("ESHOP_SYSTEM_MIRROR_ECHO_MISMATCH (" + mismatches.join(", ") + ")");
  }
  // This is a last-observed timestamp, NOT a synthetic shared editorial hash.
  await input.database.prepare(
    "UPDATE eshop_notion_sync SET psipedia_updated_at=?,last_synced_at=? " +
    "WHERE eshop_id=? AND notion_page_id=?",
  ).bind(shop.updatedAt, new Date().toISOString(), shop.id, page.id).run();
  return patch ? "pushed" : "unchanged";
}

function configured(bindings: NotionEshopSyncBindings) {
  return notionFlagEnabled(bindings.NOTION_ESHOP_SYNC_ENABLED)
    && Boolean(bindings.NOTION_API_TOKEN?.trim())
    && Boolean(bindings.NOTION_ESHOPS_DATA_SOURCE_ID?.trim());
}

export async function runNotionEshopBootstrapSweep(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
}): Promise<NotionEshopBootstrapSummary> {
  const summary: NotionEshopBootstrapSummary = {
    enabled: configured(input.bindings),
    schemaReady: false,
    selected: 0,
    bootstrapped: 0,
    failed: 0,
    hasMore: false,
  };
  if (!summary.enabled) return summary;
  summary.schemaReady = await schemaReady(input.database);
  if (!summary.schemaReady) return summary;

  const dataSourceId = input.bindings.NOTION_ESHOPS_DATA_SOURCE_ID!.trim();
  const ids = await bootstrapIds(input.database,input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text");
  summary.selected = ids.length;

  for (const id of ids) {
    try {
      const shop = await getManagedEshopById(id, input.database);
      if (!shop) continue;
      if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
        await ensureFirstProfileNotionCopy({database:input.database,bindings:input.bindings,agenda:"eshops",id,sourceId:dataSourceId,
          async snapshot(){
            const current=await getManagedEshopById(id,input.database);
            if(!current)throw Error("ESHOP_CANONICAL_MISSING");
            const hash=await snapshotHash(profileSnapshot(current));
            const review=await input.database.prepare("SELECT 1 AS reviewed FROM admin_entity_reviews WHERE entity_type='ESHOP' AND entity_id=?").bind(id).first<{reviewed:number}>();
            return {revision:current.updatedAt,hash,properties:notionProperties(current,hash,current.updatedAt),reviewed:!!review};
          }});
      }else {
        // A missing local mapping is not proof that the remote page is absent.
        const existing=await findEshopIdentityPage(input.bindings,dataSourceId,id);
        if(existing){
          if(!await recoverMapping({database:input.database,bindings:input.bindings,dataSourceId,page:existing}))throw Error("ESHOP_MAPPING_REVIEW_REQUIRED");
        }else await writeShopToNotion({ database: input.database, bindings: input.bindings, dataSourceId, shop });
      }
      summary.bootstrapped += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(JSON.stringify({
        event: "notion_eshop_bootstrap_item",
        eshopId: id,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  summary.hasMore = (await bootstrapIds(input.database,input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")).length > 0;
  return summary;
}

export async function runNotionEshopSyncSweep(input: {
  database: D1Database;
  bindings: NotionEshopSyncBindings;
  targetPageId?: string;
  /** Immediate Admin save: reconcile ONLY an existing mapped e-shop. */
  targetShopId?: number;
  /** Explicit, confirmed single linked profile transfer only. */
  manualDirection?: ManualFieldDirection;
  /** Signed Notion property IDs for mapped field-event changes. */
  changedPropertyIds?: readonly string[];
  /** Explicit Admin before/after differences. */
  adminChangedFields?: readonly EshopAdminField[];
}): Promise<NotionEshopSyncSummary> {
  if (input.targetPageId !== undefined && input.targetShopId !== undefined)
    throw new Error("NOTION_ESHOP_TARGET_SCOPE_AMBIGUOUS");
  if(input.manualDirection && (input.targetShopId===undefined || input.targetPageId!==undefined))
    throw Error("TRANSFER_ESHOP_SCOPE_INVALID");
  if (input.targetShopId !== undefined && (!Number.isSafeInteger(input.targetShopId) || input.targetShopId <= 0))
    throw new Error("NOTION_ESHOP_TARGET_SHOP_INVALID");
  const summary: NotionEshopSyncSummary = {
    enabled: configured(input.bindings),
    schemaReady: false,
    notionScanned: 0,
    bootstrapped: 0,
    createdFromNotion: 0,
    pulledFromNotion: 0,
    pushedToNotion: 0,
    unchanged: 0,
    failed: 0,
  };
  if (!summary.enabled) return summary;
  summary.schemaReady = await schemaReady(input.database);
  if (!summary.schemaReady) return summary;

  const dataSourceId = input.bindings.NOTION_ESHOPS_DATA_SOURCE_ID!.trim();

  // Admin fast path: one verified mapping, one canonical shop and one remote page.
  // No bootstrap, no recent-page query, no unrelated changes, no page creates.
  if (input.targetShopId !== undefined) {
    const mapping = await loadMappingByShop(input.database, input.targetShopId);
    if (!mapping) return summary;
    try {
      const action = await syncMapped({
        database: input.database, bindings: input.bindings, dataSourceId, mapping,
        manualDirection:input.manualDirection,
        adminChangedFields:input.adminChangedFields,
      });
      if (action === "pulled") summary.pulledFromNotion++;
      else if (action === "pushed") summary.pushedToNotion++;
      else summary.unchanged++;
    } catch {
      // Admin save is already committed. The scheduled sweep will retry.
      summary.failed++;
    }
    await recordNotionTransfer(input.database,"eshops","NOTION_TO_ADMIN",summary.pulledFromNotion);
    await recordNotionTransfer(input.database,"eshops","ADMIN_TO_NOTION",summary.pushedToNotion);
    return summary;
  }

  if (!input.targetPageId) {
    const bootstrap = await runNotionEshopBootstrapSweep(input);
    summary.bootstrapped += bootstrap.bootstrapped;
    summary.failed += bootstrap.failed;
  }

  let pages: NotionPage[];
  if (input.targetPageId !== undefined) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.targetPageId))
      throw new Error("NOTION_ESHOP_TARGET_INVALID");
    const page = await fetchPage(input.bindings, input.targetPageId);
    if (page.id !== input.targetPageId || !notionPageBelongsToDataSource(page, dataSourceId))
      throw new Error("NOTION_ESHOP_TARGET_UNSAFE");
    pages = [page];
  } else {
    pages = await recentPages(input.bindings, dataSourceId);
    if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      try{
        const older=await rotateNotionDiscovery<NotionPage>({
          database:input.database,bindings:input.bindings,agenda:"eshops",sourceId:dataSourceId,limit:20,
        });
        pages=mergeNotionDiscovery(older,pages);
      }catch{
        // Preserve the recent safety net; surface incomplete rotation.
        summary.failed++;
        console.warn("NOTION_DISCOVERY_ROTATION_FAILED",{agenda:"eshops"});
      }
    }
  }
  summary.notionScanned = pages.length;

  for (const page of pages) {
    try {
      if(await notionPageMustSkipInboundSync(input.database,page.id)){summary.unchanged++;continue;}
      let mapping = await loadMappingByPage(input.database, page.id);
      if (!mapping) mapping = await recoverMapping({ database: input.database, bindings:input.bindings, dataSourceId, page });

      if (!mapping && readyForCreate(page,input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")) {
        const imported = await importUnmappedEshop({
          database: input.database, bindings: input.bindings, page, dataSourceId,
        });
        if (imported === "created") summary.createdFromNotion += 1;
        else if(imported==="review-required")summary.reviewRequired=(summary.reviewRequired??0)+1;
        else summary.unchanged += 1;
        continue;
      }

      if (!mapping) {
        summary.unchanged += 1;
        continue;
      }

      // The ordinary hourly sweep may bootstrap new shops, but it must not
      // overwrite unrelated mapped fields after an explicit field event.
      if (!input.targetPageId) {
        const systemAction = await mirrorEshopSystemFields({
          database: input.database, bindings: input.bindings, dataSourceId, mapping,
        });
        if (systemAction === "pushed") summary.pushedToNotion++;
        else summary.unchanged++;
        continue;
      }
      const action = await syncMapped({ database: input.database, bindings: input.bindings, dataSourceId, mapping, page,
        webhookChangedPropertyIds: input.changedPropertyIds });
      if (action === "pulled") summary.pulledFromNotion += 1;
      else if (action === "pushed") summary.pushedToNotion += 1;
      else summary.unchanged += 1;
    } catch (error) {
      summary.failed += 1;
      if(input.bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED==="true") {
        // Never PATCH error metadata onto an unverified or moved page.
        console.warn("ESHOP_V2_SYNC_PENDING",page.id,error instanceof Error?error.message:"UNKNOWN");
      } else await markPageError(input.bindings, page.id, error);
    }
  }

  // Extra changed canonical rows (especially ratings) mirror system fields
  // without touching editorial fields already reconciled by explicit events.
  for (const id of input.targetPageId ? [] : await changedIds(input.database)) {
    try {
      const mapping = await loadMappingByShop(input.database, id);
      if (!mapping) continue;
      const action = await mirrorEshopSystemFields({
        database: input.database, bindings: input.bindings, dataSourceId, mapping,
      });
      if (action === "pushed") summary.pushedToNotion += 1;
      else summary.unchanged += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(JSON.stringify({
        event: "notion_eshop_changed_push",
        eshopId: id,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  await recordNotionTransfer(input.database,"eshops","NOTION_TO_ADMIN",summary.createdFromNotion+summary.pulledFromNotion);
  await recordNotionTransfer(input.database,"eshops","ADMIN_TO_NOTION",summary.bootstrapped+summary.pushedToNotion);
  return summary;
}


/** Current mapped e-shop editorial values for independent field verification. */
export async function inspectManualEshopProfile(input:{
  database:D1Database;bindings:NotionEshopSyncBindings;
  profileId:number;pageId:string;
}):Promise<{notion:Record<string,unknown>;admin:Record<string,unknown>;excluded:string[]}>{
  if(!input.bindings.NOTION_ESHOPS_DATA_SOURCE_ID?.trim())throw Error("TRANSFER_ESHOP_TARGET_MISSING");
  const mapping=await loadMappingByShop(input.database,input.profileId);
  const shop=await getManagedEshopById(input.profileId,input.database);
  if(!shop||mapping?.notion_page_id!==input.pageId)
    throw Error("TRANSFER_ESHOP_IDENTITY_MISMATCH");
  const page=await fetchPage(input.bindings,input.pageId);
  assertManualRemoteIdentity({
    page, pageId: input.pageId, profileId: input.profileId,
    belongsToSource: notionPageBelongsToDataSource(page,input.bindings.NOTION_ESHOPS_DATA_SOURCE_ID??""),
    claimedId: notionRichTextProperty(page,"Psipedia ID"),
  });
  if(page.id!==input.pageId)throw Error("TRANSFER_ESHOP_IDENTITY_MISMATCH");
  return {notion:notionSnapshot(page) as unknown as Record<string,unknown>,
    admin:profileSnapshot(shop) as unknown as Record<string,unknown>,
    excluded:["slug","status","logoUrl"]};
}

export async function recoverEshopV2Field(database:D1Database,bindings:NotionEshopSyncBindings,id:number,pageId:string,field:string,direction:"observe"|"pull"="observe"){
  if(bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true"||!configured(bindings)||!Object.hasOwn(ESHOP_V2_FIELDS,field))throw Error("ESHOP_V2_RECOVERY_SCOPE");
  const mapping=await loadMappingByShop(database,id);
  if(!mapping||mapping.notion_page_id!==pageId)throw Error("ESHOP_V2_RECOVERY_MAPPING");
  const scope={database,bindings,dataSourceId:bindings.NOTION_ESHOPS_DATA_SOURCE_ID!.trim(),mapping};
  if(direction==="pull"){await syncEshopV2Fields(scope,[field as EshopEventField],"pull");return;}
  const observed=await observeEshopV2(scope,field as EshopEventField);
  if(observed.shop.status==="archived")throw Error("ESHOP_V2_ARCHIVED");
  const historical=bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"?null:await readProfileFieldBaseline({database,agenda:"eshops",entityId:id,pageId,expectedHash:mapping.content_hash});
  const identity={agenda:"eshops" as const,entityId:String(id),pageId,field};
  await reserveUnifiedField({database,identity,authorityBindings:bindings,
    authorityProperty:observed.page.properties?.[ESHOP_V2_FIELDS[field as keyof typeof ESHOP_V2_FIELDS]],notion:observed.notion,psipedia:observed.psipedia,direction:"observe",
    historicalBaseline:historical&&Object.hasOwn(historical,field)?{value:historical[field],version:mapping.content_hash}:null,
    psipediaEdit:bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"?undefined:await readUnifiedAdminEdit(database,identity,observed.shop.updatedAt)});
}


export async function unlockReviewedEshop(input:{database:D1Database;bindings:NotionEshopSyncBindings;entityId:number}){
  if(!configured(input.bindings))throw Error("ESHOP_REVIEW_SYNC_DISABLED");
  await unlockStandaloneReviewedProfile({database:input.database,bindings:input.bindings,agenda:"eshops",
    id:input.entityId,sourceId:input.bindings.NOTION_ESHOPS_DATA_SOURCE_ID!.trim(),
    async projection(){
      const shop=await getManagedEshopById(input.entityId,input.database);
      if(!shop)throw Error("ESHOP_CANONICAL_MISSING");
      const all=notionProperties(shop,"",shop.updatedAt) as Record<string,unknown>;
      const desired=Object.fromEntries([...Object.values(ESHOP_V2_FIELDS),"Logo Psipedia","Logo key"]
        .map(name=>[name,all[name]]));
      if(Object.values(desired).some(value=>value===undefined))throw Error("ESHOP_REVIEW_PROJECTION_INCOMPLETE");
      return {revision:shop.updatedAt,desired};
    }
  });
}
