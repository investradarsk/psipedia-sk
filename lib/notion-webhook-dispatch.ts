import { notionRemoteDeletionNeedsReview } from "@/lib/admin-record-lifecycle";
import { metadataOnlyChange, sameSource, UUID, EVENT_TYPES, type NotionWebhookEvent as WebhookEvent } from "@/lib/notion-webhook-contract";
import { directoryPropertyEventMissingChangedIds } from "@/lib/notion-directory-field-event-scope";
import type { NotionWebhookInboxResult } from "@/lib/notion-webhook-inbox";
import { runNotionDirectorySyncSweep } from "@/lib/notion-directory-sync";
import { runNotionBreedSyncSweep } from "@/lib/notion-breed-sync";
import { runNotionBreedWorkCopySyncSweep } from "@/lib/notion-breed-workcopy-sync";
import { runNotionArticleSyncSweep } from "@/lib/notion-article-sync";
import { runNotionEshopSyncSweep } from "@/lib/notion-eshop-sync";
import { runNotionEventsHelpSyncSweep } from "@/lib/notion-events-help-sync";
import { syncEventNotionFields } from "@/lib/notion-event-field-sync";
import { runNotionFacebookImagesSync, NOTION_FACEBOOK_IMAGES_SOURCE_ID } from "@/lib/notion-facebook-images-sync";
import { notionRequest, type NotionPage, type NotionSyncBindings } from "@/lib/notion-sync-shared";
import { notionPageBelongsToDataSource } from "@/lib/notion-sync-page-ownership";
import { PROFILE_INBOUND_ID_PENDING } from "@/lib/notion-profile-first-create";

/** Targeted, owner-verified reconciliation for a single signed Notion page event. */

export type WebhookBindings = NotionSyncBindings & {
  DB?: D1Database;
  NOTION_WEBHOOK_SYNC_ENABLED?: string;
  NOTION_UNIFIED_FIELD_SYNC_ENABLED?: string;
  NOTION_WEBHOOK_INBOX_ENABLED?: string;
  NOTION_WEBHOOK_VERIFICATION_TOKEN?: string;
  NOTION_WEBHOOK_HANDSHAKE_LOG_ENABLED?: string;
  NOTION_WEBHOOK_SUBSCRIPTION_ID?: string;
  NOTION_DIRECTORY_SYNC_ENABLED?: string;
  NOTION_DIRECTORY_DATA_SOURCE_ID?: string;
  NOTION_BREED_SYNC_ENABLED?: string;
  NOTION_BREED_WORKCOPY_SYNC_ENABLED?: string;
  NOTION_BREEDS_DATA_SOURCE_ID?: string;
  NOTION_BREEDS_WORK_DATA_SOURCE_ID?: string;
  NOTION_ARTICLE_SYNC_ENABLED?: string;
  NOTION_ARTICLES_DATA_SOURCE_ID?: string;
  NOTION_ESHOP_SYNC_ENABLED?: string;
  NOTION_ESHOPS_DATA_SOURCE_ID?: string;
  NOTION_FACEBOOK_IMAGES_SYNC_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_DATA_SOURCE_ID?: string;
  NOTION_FACEBOOK_IMAGES_ADMIN_AUTHORITY_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_SCHEDULE_V2_ENABLED?: string;
  NOTION_FACEBOOK_IMAGES_SCHEDULE_V2_CUTOVER_AT?: string;
  FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED?: string;
  NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED?: string;
  NOTION_EVENTS_DATA_SOURCE_ID?: string;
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
  if (event.type === "page.deleted")
    return await notionRemoteDeletionNeedsReview(bindings.DB,id) ? "remote-deleted" : "ignored";

  // A single GET also proves source ownership. Never trust an ID or category
  // just because it appeared in a signed event from this connection.
  const page = await notionRequest<OwnedPage>(bindings, "/pages/" + encodeURIComponent(id));
  if (page.id !== id) return "ignored";
  if (page.archived || page.in_trash)
    return await notionRemoteDeletionNeedsReview(bindings.DB,id) ? "remote-deleted" : "ignored";
  if (metadataOnlyChange(event, page)) return "metadata-only";
  // A field edit without field IDs does not identify which value is newest.
  // Never guess by replaying the entire page; only signed explicit fields may
  // overwrite D1. Let Notion retry instead of acknowledging an unsafe import.
  if (event.type === "page.properties_updated" &&
      !event.data?.updated_properties?.length) return "deferred";

  const sourceId = page.parent?.data_source_id;
  // Existing mapped Events use signed, individual property events just like
  // breeder profiles. New pages still enter the existing gated draft importer.
  if(bindings.NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED==="true" &&
     sameSource(sourceId,bindings.NOTION_EVENTS_DATA_SOURCE_ID) &&
     notionPageBelongsToDataSource(page,bindings.NOTION_EVENTS_DATA_SOURCE_ID!) &&
     event.type==="page.properties_updated" && event.data?.updated_properties?.length){
    const mapping=await bindings.DB.prepare(
      "SELECT event_id,content_hash FROM event_notion_sync WHERE notion_page_id=? LIMIT 1"
    ).bind(page.id).first<{event_id:number;content_hash:string}>();
    if(mapping&&!(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&mapping.content_hash===PROFILE_INBOUND_ID_PENDING))return syncEventNotionFields({
      database:bindings.DB,bindings,page,updatedPropertyIds:event.data.updated_properties,
    });
  }
  // All agenda runners must be configured before a webhook is acknowledged.
  // Missing schema/provider failure is retried by Notion; intentionally
  // disabled agendas are reported explicitly, never falsely "processed".
  let summary: {
    enabled: boolean; failed: number; schemaReady?: boolean;
    scanned?: number; notionScanned?: number; reviewRequired?:number;
  } | undefined;
  if (sameSource(sourceId, bindings.NOTION_DIRECTORY_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_DIRECTORY_DATA_SOURCE_ID!)) {
    // A signed property edit without the edited property IDs is not proof of
    // a successful per-field import. Keep it pending/reviewable rather than
    // silently treating the Directory no-op as processed. A later complete
    // event can still apply the actual edit without overwriting other fields.
    if (directoryPropertyEventMissingChangedIds(event.type, event.data?.updated_properties)) {
      console.warn("DIRECTORY_WEBHOOK_MISSING_CHANGED_PROPERTIES", id);
      return "deferred";
    }
    summary = await runNotionDirectorySyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
    });
  } else if (sameSource(sourceId, bindings.NOTION_BREEDS_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_BREEDS_DATA_SOURCE_ID!)) {
    // After cutover, stale old-source webhooks cannot run a second sync engine.
    if (bindings.NOTION_BREED_WORKCOPY_SYNC_ENABLED === "true") return "out-of-scope";
    summary = await runNotionBreedSyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
    });
  } else if (sameSource(sourceId, bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID!)) {
    // The new 60-field source is inert until the explicitly gated cutover.
    if (bindings.NOTION_BREED_WORKCOPY_SYNC_ENABLED !== "true") return "out-of-scope";
    summary = await runNotionBreedWorkCopySyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
    });
  } else if (sameSource(sourceId, bindings.NOTION_ARTICLES_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_ARTICLES_DATA_SOURCE_ID!)) {
    summary = await runNotionArticleSyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
      eventType: event.type,
    });
  } else if (sameSource(sourceId, bindings.NOTION_ESHOPS_DATA_SOURCE_ID)
      && notionPageBelongsToDataSource(page, bindings.NOTION_ESHOPS_DATA_SOURCE_ID!)) {
    summary = await runNotionEshopSyncSweep({
      database: bindings.DB, bindings, targetPageId: id,
      changedPropertyIds: event.data?.updated_properties ?? [],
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
  } else if (bindings.NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED === "true") {
    // Dynamic event/help targets come from canonical D1 agenda configuration,
    // never from a page title or a Notion-editable category. Unmapped pages
    // may enter ONLY the existing private-draft / human-Ready import gate.
    const table = await bindings.DB.prepare(
      "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='notion_agenda_targets' LIMIT 1",
    ).first<{ ok: number }>();
    if (!table) return "out-of-scope";
    const agenda = await bindings.DB.prepare(
      "SELECT agenda FROM notion_agenda_targets " +
      "WHERE replace(lower(data_source_id),'-','') = replace(lower(?),'-','') LIMIT 1",
    ).bind(sourceId ?? "").first<{ agenda: string }>();
    const allowed = ["events", "organizations", "adoptions", "help-cases", "lost-found"] as const;
    if (!agenda || !allowed.some(value => value === agenda.agenda)) return "out-of-scope";
    const result = await runNotionEventsHelpSyncSweep({
      database: bindings.DB, bindings, mode: "sync",
      agendas: [agenda.agenda as (typeof allowed)[number]],
      targetPageId: id, webhookMappedOnly: true,
      // Events retain their existing specialized field sync.
      ...(agenda.agenda !== "events"
        ? { changedPropertyIds: event.data?.updated_properties ?? [] } : {}),
      // Signed, owner-verified one-page delivery: unmapped Ready pages and
      // trusted Gemini private drafts may now be imported immediately.
      // Admin targeted writeback still does NOT enable this option.
      webhookImportUnmapped: true,
    });
    if (!result.enabled) return "disabled";
    if (!result.schemaReady || result.agendas.length !== 1 ||
        result.agendas[0].targetMissing || !result.agendas[0].dataSourceId) {
      throw new Error("NOTION_TARGETED_AGENDA_UNAVAILABLE");
    }
    if (result.totals.failed === 0 && (result.totals.conflicts || result.totals.reviewRequired))
      return "review-required";
    summary = {
      enabled: result.enabled, schemaReady: result.schemaReady,
      failed: result.totals.failed, scanned: result.totals.scanned,
    };
  } else {
    // Services V3 is intentionally canonical Admin -> Notion (no inbound
    // webhook writes), as are other unrecognized sources.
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

