import mapping from "@/docs/notion-profile-v4-step-4-mapping.json";
import { createIdentityRegistry } from "@/lib/notion-profile-v4-identity.mjs";
import { v4InboundCallDetails, v4InboundDiagnosticCause } from "@/lib/notion-profile-v4-sync.mjs";
import { notionRemoteDeletionNeedsReview, notionPageIsTombstoned } from "@/lib/admin-record-lifecycle";
import { articleEventAuthors, metadataOnlyChange, notionWebhookBotAuthors, sameSource, UUID, EVENT_TYPES, type NotionWebhookEvent as WebhookEvent } from "@/lib/notion-webhook-contract";
import type { NotionWebhookInboxResult } from "@/lib/notion-webhook-inbox";
import { runNotionArticleSyncSweep } from "@/lib/notion-article-sync";
import { enqueueArticleNotionSnapshot, fullArticleSnapshotMode } from "@/lib/article-full-snapshot-queue";
import { runNotionFacebookImagesSync, NOTION_FACEBOOK_IMAGES_SOURCE_ID } from "@/lib/notion-facebook-images-sync";
import { notionRequest, notionRichTextProperty, sha256Text, type NotionPage, type NotionSyncBindings } from "@/lib/notion-sync-shared";
import { notionPageBelongsToDataSource } from "@/lib/notion-sync-page-ownership";

/** Targeted, owner-verified reconciliation for a single signed Notion page event. */

export type WebhookBindings = NotionSyncBindings & {
  DB?: D1Database;
  NOTION_WEBHOOK_SYNC_ENABLED?: string;
  NOTION_PROFILE_V4_ENABLED?: string;
  NOTION_WEBHOOK_INBOX_ENABLED?: string;
  NOTION_WEBHOOK_VERIFICATION_TOKEN?: string;
  NOTION_WEBHOOK_HANDSHAKE_LOG_ENABLED?: string;
  NOTION_WEBHOOK_SUBSCRIPTION_ID?: string;
  NOTION_BREEDS_DATA_SOURCE_ID?: string;
  NOTION_BREEDS_WORK_DATA_SOURCE_ID?: string;
  NOTION_ARTICLE_SYNC_ENABLED?: string;
  NOTION_ARTICLE_EDITORIAL_MODE?: string;
  NOTION_ARTICLES_DATA_SOURCE_ID?: string;
  NOTION_FACEBOOK_IMAGES_SYNC_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_DATA_SOURCE_ID?: string;
  NOTION_FACEBOOK_IMAGES_ADMIN_AUTHORITY_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_SCHEDULE_V2_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_SCHEDULE_V2_CUTOVER_AT?: string;
  FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED?: string;
};

type OwnedPage = NotionPage & {
  parent?: { type?: string; data_source_id?: string };
  archived?: boolean;
  in_trash?: boolean;
  last_edited_by?: {id?:string;type?:string};
};

// Suppress the observed Directory service-choice echo only, not edits to
// editorial or publication fields even if a workflow uses the same token.
const directoryChoices = mapping.canonicalMappings.filter(
  field => field.agenda === "directory" && field.adminFieldId.startsWith("directory.serviceChoice."),
);
const directoryChoicePropertyIds = new Set(directoryChoices.map(field => decodeURIComponent(field.notionPropertyId)));
/** IDs are opaque and can be delivered in encoded or decoded form. */
export function hasOnlyCanonicalDirectoryChoiceProperties(properties: unknown) {
  if (!Array.isArray(properties) || !properties.length || properties.length > 100) return false;
  try {
    return properties.every(property => typeof property === "string" && property.length > 0 &&
      property.length <= 128 && directoryChoicePropertyIds.has(decodeURIComponent(property)));
  } catch {
    return false;
  }
}
const directoryChoiceSource = directoryChoices[0]?.dataSourceId;
const BOT_ID_TTL_MS = 10 * 60 * 1000;
let ownBotCache: { key: string; id: string; expiresAt: number } | undefined;

async function isV4DirectoryChoiceEcho(event: WebhookEvent, page: OwnedPage, bindings: WebhookBindings, db: D1Database) {
  const properties = event.data?.updated_properties;
  const authors = notionWebhookBotAuthors(event.type, event.authors, properties);
  if (!authors || !sameSource(page.parent?.data_source_id, directoryChoiceSource) ||
      !authors.every(author => author.id === authors[0].id)) return false;
  try {
    if (!hasOnlyCanonicalDirectoryChoiceProperties(properties)) return false;
    const profileId = notionRichTextProperty(page, "Psipedia ID");
    if (!/^[1-9]\d*$/.test(profileId)) return false;
    const link = await createIdentityRegistry(db).byPage(page.id.toLowerCase());
    if (link?.agenda !== "directory" || String(link.profile_id) !== profileId) return false;

    const token = bindings.NOTION_API_TOKEN?.trim();
    if (!token) return false;
    const key = await sha256Text(token);
    let ownBotId: string;
    if (ownBotCache?.key === key && ownBotCache.expiresAt > Date.now()) {
      ownBotId = ownBotCache.id;
    } else {
      const me = await notionRequest<{ object?: unknown; type?: unknown; id?: unknown }>(
        bindings, "/users/me", {}, { retryTransient: false, timeoutMs: 2000 },
      );
      if (me?.object !== "user" || me.type !== "bot" || typeof me.id !== "string" || !UUID.test(me.id)) return false;
      ownBotId = me.id.toLowerCase();
      // Cache only settled, authenticated metadata; never share request I/O
      // promises across Worker invocations or store the raw token.
      ownBotCache = { key, id: ownBotId, expiresAt: Date.now() + BOT_ID_TTL_MS };
    }
    return authors[0].id === ownBotId;
  } catch {
    // A missing/unverifiable identity is not evidence that we wrote the event.
    return false;
  }
}

/** Only our own integration's writes are echoes. A human or another
 * integration is a legitimate whole-article source, regardless of fields. */
async function isFullArticleEcho(event:WebhookEvent,bindings:WebhookBindings){
  const authors=articleEventAuthors(event.articleAuthors??event.authors);
  if(authors?.some(author=>author.type==="person"))return false;
  // A later metadata write can change last_edited_by while an earlier
  // human event is still in flight. Never use that value as event authorship.
  // Unknown authors are safe wakeups: full revision verification makes them
  // no-ops when there is no actual editorial change.
  const candidates=authors??[];
  if(!candidates.length)return false;
  if(candidates.some(author=>author.type==="person"))return false;
  if(!candidates.every(author=>author.id===candidates[0].id))return false;
  const token=bindings.NOTION_API_TOKEN?.trim();
  if(!token)throw Error("ARTICLE_SNAPSHOT_BOT_ID_UNAVAILABLE");
  const key=await sha256Text(token);
  let ownId:string;
  if(ownBotCache?.key===key&&ownBotCache.expiresAt>Date.now())ownId=ownBotCache.id;
  else{
    const me=await notionRequest<{object?:unknown;type?:unknown;id?:unknown}>(bindings,"/users/me",{},{retryTransient:false,timeoutMs:5000});
    if(me?.object!=="user"||me.type!=="bot"||typeof me.id!=="string"||!UUID.test(me.id))throw Error("ARTICLE_SNAPSHOT_BOT_ID_UNAVAILABLE");
    ownId=me.id.toLowerCase();
    ownBotCache={key,id:ownId,expiresAt:Date.now()+BOT_ID_TTL_MS};
  }
  return candidates[0].id===ownId;
}

export async function dispatchNotionPageChange(event: WebhookEvent, bindings: WebhookBindings): Promise<NotionWebhookInboxResult> {
  if (!bindings.DB || !bindings.NOTION_API_TOKEN) return "not-configured";
  const id = event.entity?.id ?? "";
  if (!UUID.test(id) || (event.entity?.type !== "page" && event.entity?.entity_type !== "page"))
    return "ignored";
  if (!EVENT_TYPES.has(event.type ?? "")) return "ignored";

  // Remote trash is only a diagnostic, never a canonical delete. A deleted
  // page may be inaccessible to GET; existing D1 mapping proves scope.
  if (event.type === "page.deleted") {
    if(await notionRemoteDeletionNeedsReview(bindings.DB,id))return "remote-deleted";
    if(bindings.NOTION_PROFILE_V4_ENABLED==="true"&&await (await import("@/lib/notion-profile-v4-notifications")).notifyV4RemoteDeletion(bindings.DB,id))return "remote-deleted";
    return "ignored";
  }

  // A single GET also proves source ownership. Never trust an ID or category
  // just because it appeared in a signed event from this connection.
  const page = await notionRequest<OwnedPage>(bindings, "/pages/" + encodeURIComponent(id));
  if (page.id !== id) return "ignored";
  const sourceId = page.parent?.data_source_id;
  // Article receipts remain available for a later resume, without using up
  // retry attempts while profile processing is active.
  if (bindings.NOTION_ARTICLE_SYNC_ENABLED === "false" &&
      sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID)) return "article-paused";
  // V4 profile routing is independent from the existing articles/Facebook paths.
  if (bindings.NOTION_PROFILE_V4_ENABLED === "true" &&
      !sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID) &&
      !sameSource(sourceId, NOTION_FACEBOOK_IMAGES_SOURCE_ID)) {
    const v4=(await import("@/lib/notion-profile-v4-runtime")).runtime(bindings);
    if (!v4.hasSource(sourceId)) return "out-of-scope";
    if (await notionPageIsTombstoned(bindings.DB,id))return "ignored";
    if (page.archived || page.in_trash)return await (await import("@/lib/notion-profile-v4-notifications")).notifyV4RemoteDeletion(bindings.DB,id)?"remote-deleted":"ignored";
    // V4 retries must go through the existing durable webhook inbox. The
    // synchronous legacy fallback returns 503 for "deferred"; it must not
    // acknowledge or apply a V4 write when the inbox is unavailable.
    if (bindings.NOTION_WEBHOOK_INBOX_ENABLED !== "true") return "deferred";
    if (await isV4DirectoryChoiceEcho(event, page, bindings, bindings.DB)) return "ignored";
    let phase="notion_identity", field:string|undefined;
    let agenda:string|undefined,profileId:number|undefined;
    const mark=(nextPhase:string,nextField?:string,context?:{agenda:string;profileId?:number})=>{
      phase=nextPhase;field=nextField;
      if(context){agenda=context.agenda;profileId=context.profileId;}
    };
    try {
      const changed = event.data?.updated_properties;
      const choiceProperties = event.type === "page.properties_updated" && event.completeProperties === true &&
        sameSource(sourceId, directoryChoiceSource) && hasOnlyCanonicalDirectoryChoiceProperties(changed)
        ? changed : undefined;
      const result=await v4.pullNotion(page,event,mark,choiceProperties);
      if (!result || ("ignored" in result && result.ignored)) return "ignored";
      if ("deferred" in result && result.deferred) return "deferred";
      mark("publication_request");
      await (await import("@/lib/notion-profile-v4-publication")).receiveV4PublicationRequest(bindings.DB,page);
      return "processed";
    } catch (error) {
      // The inbox retains the event identity and retries a fresh GET.
      // Never log a provider response body or profile content.
      const code=error instanceof Error && /^V4_[A-Z0-9_]+$/.test(error.message)
        ? error.message : "V4_INBOUND_RETRY";
      console.error("V4_NOTION_PULL_FAILED",{pageId:id,code,operation:"notion_to_admin",agenda,profileId,phase,field,cause:v4InboundDiagnosticCause(error),...v4InboundCallDetails(error)});
      throw error;
    }
  }
  if (!sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID) &&
      !sameSource(sourceId, NOTION_FACEBOOK_IMAGES_SOURCE_ID)) return "out-of-scope";
  if (page.archived || page.in_trash)
    return await notionRemoteDeletionNeedsReview(bindings.DB,id) ? "remote-deleted" : "ignored";
  if(fullArticleSnapshotMode(bindings)&&sameSource(sourceId,bindings.NOTION_ARTICLES_DATA_SOURCE_ID)){
    if(bindings.NOTION_WEBHOOK_INBOX_ENABLED!=="true")return "deferred";
    if(!notionPageBelongsToDataSource(page,bindings.NOTION_ARTICLES_DATA_SOURCE_ID!))return "out-of-scope";
    if(metadataOnlyChange(event,page))return "metadata-only";
    if(await isFullArticleEcho(event,bindings))return "ignored";
    // A signed edit needs only the page identity, never changed-property
    // IDs, publication approval, a baseline or an editorial field group.
    return await enqueueArticleNotionSnapshot(bindings.DB,bindings,id,event.id)?"processed":"article-paused";
  }
  if (metadataOnlyChange(event, page)) return "metadata-only";
  // A field edit without field IDs does not identify which value is newest.
  // Never guess by replaying the entire page; only signed explicit fields may
  // overwrite D1. Let Notion retry instead of acknowledging an unsafe import.
  if (event.type === "page.properties_updated" &&
      !event.data?.updated_properties?.length) return "deferred";

  let summary: {
    enabled: boolean; failed: number; schemaReady?: boolean;
    scanned?: number; notionScanned?: number; reviewRequired?:number;
  } | undefined;
  if (sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_ARTICLES_DATA_SOURCE_ID!)) {
    summary = await runNotionArticleSyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
      eventType: event.type,
    });
  } else if (sameSource(sourceId, NOTION_FACEBOOK_IMAGES_SOURCE_ID)) {
    // An incorrectly configured Facebook source must remain queued for
    // operator attention, not be falsely acknowledged as out-of-scope.
    if (!sameSource(sourceId, bindings.NOTION_FACEBOOK_IMAGES_DATA_SOURCE_ID))
      return "disabled";
    if (!notionPageBelongsToDataSource(page, NOTION_FACEBOOK_IMAGES_SOURCE_ID))
      return "out-of-scope";
    // Reuse the EXISTING Facebook scheduling, approval and published-post
    // protections, but fetch only this verified changed Notion page.
    const result = await runNotionFacebookImagesSync({
      database: bindings.DB, bindings, targetPageId: id,
    });
    // A concurrent five-minute Facebook sweep can lose the CAS; retry later.
    // Truly invalid Notion posts require review rather than endless retries.
    if (result.invalid) return "review-required";
    if (result.conflicts) return "deferred";
    summary = { enabled: result.enabled, failed: result.failed, scanned: result.scanned };
  } else {
    // Legacy profile synchronization is being removed. Only articles and
    // the separate Facebook integration retain their existing webhook paths.
    return "out-of-scope";
  }
  if (!summary) throw new Error("NOTION_TARGETED_NO_RESULT");
  if (!summary.enabled) return "disabled";
  if (summary.schemaReady === false) throw new Error("NOTION_TARGETED_SCHEMA_UNAVAILABLE");
  if (summary.failed > 0) throw new Error("NOTION_TARGETED_RECONCILIATION_FAILED");
  if(summary.reviewRequired)return "review-required";
  if (summary.scanned === 0 || summary.notionScanned === 0) return "deferred";
  return "processed";
}

