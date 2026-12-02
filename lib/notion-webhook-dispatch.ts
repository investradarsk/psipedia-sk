import { v4InboundCallDetails, v4InboundDiagnosticCause } from "@/lib/notion-profile-v4-sync.mjs";
import { notionRemoteDeletionNeedsReview, notionPageIsTombstoned } from "@/lib/admin-record-lifecycle";
import { metadataOnlyChange, sameSource, UUID, EVENT_TYPES, type NotionWebhookEvent as WebhookEvent } from "@/lib/notion-webhook-contract";
import type { NotionWebhookInboxResult } from "@/lib/notion-webhook-inbox";
import { runNotionArticleSyncSweep } from "@/lib/notion-article-sync";
import { runNotionFacebookImagesSync, NOTION_FACEBOOK_IMAGES_SOURCE_ID } from "@/lib/notion-facebook-images-sync";
import { notionRequest, type NotionPage, type NotionSyncBindings } from "@/lib/notion-sync-shared";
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
};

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
    let phase="notion_identity", field:string|undefined;
    const mark=(nextPhase:string,nextField?:string)=>{phase=nextPhase;field=nextField;};
    try {
      const result=await v4.pullNotion(page,event,mark);
      if (!result || ("ignored" in result && result.ignored)) return "ignored";
      mark("publication_request");
      await (await import("@/lib/notion-profile-v4-publication")).receiveV4PublicationRequest(bindings.DB,page);
      return "processed";
    } catch (error) {
      // The inbox retains the event identity and retries a fresh GET.
      // Never log a provider response body or profile content.
      const code=error instanceof Error && /^V4_[A-Z0-9_]+$/.test(error.message)
        ? error.message : "V4_INBOUND_RETRY";
      console.error("V4_NOTION_PULL_FAILED",{pageId:id,code,phase,field,cause:v4InboundDiagnosticCause(error),...v4InboundCallDetails(error)});
      throw error;
    }
  }
  if (!sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID) &&
      !sameSource(sourceId, NOTION_FACEBOOK_IMAGES_SOURCE_ID)) return "out-of-scope";
  if (page.archived || page.in_trash)
    return await notionRemoteDeletionNeedsReview(bindings.DB,id) ? "remote-deleted" : "ignored";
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

