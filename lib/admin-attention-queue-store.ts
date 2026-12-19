import { env } from "cloudflare:workers";
import { ADOPTION_NOINDEX_STALE_DAYS, ADOPTION_STALE_DAYS } from "./adoption.ts";
import {
  adminAttentionQueueSourceTypes,
  isAdminAttentionQueueSourceType,
  mapAdoptionStaleAttention,
  mapHelpSourceReviewAttention,
  mapAutomationActionAttention,
  mapArticleFeedbackAttention,
  mapArticleAuthorizationAttention,
  mapDirectoryInquiryAttention,
  mapGeoLocationAttention,
  mapModerationAttention,
  mapNewsTipAttention,
  mapPartnerClaimAttention,
  mapPartnerCommercialAgreementAttention,
  mapPartnerCommercialAttention,
  mapPartnerEventAttention,
  mapPartnerNewProfileAttention,
  mapPartnerProfileChangeAttention,
  mapPartnerVerificationAttention,
  mapProfileReviewAttention,
  type AdoptionStaleAttentionRow,
  type AutomationActionAttentionRow,
  type AdminAttentionFilters,
  type AdminAttentionItem,
  type AdminAttentionPriority,
  type AdminAttentionQueueSourceType,
  type AdminAttentionState,
  type ArticleFeedbackAttentionRow,
  type ArticleAuthorizationAttentionRow,
  type DirectoryInquiryAttentionRow,
  type GeoLocationAttentionRow,
  type ModerationAttentionRow,
  type NewsTipAttentionRow,
  type PartnerClaimAttentionRow,
  type PartnerCommercialAgreementAttentionRow,
  type PartnerCommercialAttentionRow,
  type PartnerEventAttentionRow,
  type PartnerNewProfileAttentionRow,
  type PartnerProfileChangeAttentionRow,
  type PartnerVerificationAttentionRow,
  type ProfileReviewAttentionRow,
  type HelpSourceReviewAttentionRow,
} from "./admin-attention-queue.ts";

export type AdminAttentionD1Database = Pick<D1Database, "prepare">;
type RuntimeBindings = { DB?: D1Database };

export const ADMIN_ATTENTION_PAGE_SIZE = 24;
export const ADMIN_ATTENTION_MAX_PAGE_SIZE = 50;
// One source (AUTOMATION_ACTION) is retired from the public queue. Do not
// read its legacy automation tables or include their stale rows in the badge.
export const ADMIN_ATTENTION_SOURCE_QUERY_COUNT = adminAttentionQueueSourceTypes.length;
// Fast path: up to three five-source count queries. A failed group is retried
// per active source, without querying archived automation alert sources.
export const ADMIN_ATTENTION_PROBE_GROUP_SIZE = 5;
export const ADMIN_ATTENTION_PROBE_QUERY_COUNT = Math.ceil(
  ADMIN_ATTENTION_SOURCE_QUERY_COUNT / ADMIN_ATTENTION_PROBE_GROUP_SIZE,
);
export const ADMIN_ATTENTION_REQUEST_QUERY_MAX =
  ADMIN_ATTENTION_PROBE_QUERY_COUNT + ADMIN_ATTENTION_SOURCE_QUERY_COUNT * 2;

export const adminAttentionAvailabilityStates = ["OK", "EMPTY", "PARTIAL", "UNAVAILABLE"] as const;
export type AdminAttentionAvailability = (typeof adminAttentionAvailabilityStates)[number];

export type AdminAttentionSourceAvailability = {
  sourceType: AdminAttentionQueueSourceType;
  state: "OK" | "EMPTY" | "UNAVAILABLE";
  activeCount: number | null;
  errorCode?: "ATTENTION_SOURCE_UNAVAILABLE";
};

export type AdminAttentionExactSummary = {
  active: number;
  bySource: Record<AdminAttentionQueueSourceType, number | null>;
  availability: "OK" | "PARTIAL" | "UNAVAILABLE";
  unavailableSources: AdminAttentionQueueSourceType[];
};

export type AdminAttentionPageSummary = {
  total: number;
  active: number;
  unread: number;
  snoozed: number;
  history: number;
  byState: Record<AdminAttentionState, number>;
  byPriority: Record<AdminAttentionPriority, number>;
  bySource: Record<AdminAttentionQueueSourceType, number | null>;
};

export type AdminAttentionPage = {
  items: AdminAttentionItem[];
  summary: AdminAttentionPageSummary;
  resultCount: number;
  availability: AdminAttentionAvailability;
  sourceAvailability: AdminAttentionSourceAvailability[];
  pagination: {
    pageSize: number;
    nextCursor: string | null;
    invalidCursor: boolean;
  };
};

type AttentionGenericRow = {
  sourceType: AdminAttentionQueueSourceType;
  sourceId: string;
  activeRank: number;
  attentionState: AdminAttentionState;
  priority: AdminAttentionPriority;
  priorityRank: number;
  relevantAt: string;
  payload: string;
};

type AttentionSourceProbeRow = {
  total: number;
  activeCount: number;
  historyCount: number;
  newCount: number;
  inProgressCount: number;
  resolvedCount: number;
  dismissedCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  activeHighCount: number;
  activeMediumCount: number;
  activeLowCount: number;
  historyHighCount: number;
  historyMediumCount: number;
  historyLowCount: number;
  unreadCount: number;
  snoozedCount: number;
  unreadHighCount: number;
  unreadMediumCount: number;
  unreadLowCount: number;
  snoozedHighCount: number;
  snoozedMediumCount: number;
  snoozedLowCount: number;
};

type AttentionSourceSnapshot = AdminAttentionSourceAvailability & {
  total: number;
  historyCount: number;
  unreadCount: number;
  snoozedCount: number;
  byState: Record<AdminAttentionState, number>;
  byPriority: Record<AdminAttentionPriority, number>;
  activeByPriority: Record<AdminAttentionPriority, number>;
  historyByPriority: Record<AdminAttentionPriority, number>;
  unreadByPriority: Record<AdminAttentionPriority, number>;
  snoozedByPriority: Record<AdminAttentionPriority, number>;
};

type CursorPayload = {
  v: 1;
  fingerprint: string;
  activeRank: 0 | 1;
  priorityRank: 0 | 1 | 2;
  relevantAt: string;
  sourceType: AdminAttentionQueueSourceType;
  sourceId: string;
};

const RISK_FLAG_SQL = `json_array_length(CASE WHEN json_valid(COALESCE(s.risk_flags_json, '[]')) THEN COALESCE(s.risk_flags_json, '[]') ELSE '[]' END)`;
const PROFILE_RISK_FLAG_SQL = `json_array_length(CASE WHEN json_valid(COALESCE(review.risk_flags_json, '[]')) THEN COALESCE(review.risk_flags_json, '[]') ELSE '[]' END)`;


// Upozornenia are actionable domain state. Automation Operations owns activity/history/metrics.
// Legacy automation findings remain internal technical history; this source exposes only product actions.
const AUTOMATION_ACTION_SELECT = `
  -- Keep this as a flat SELECT/UNION statement. This SQL is embedded inside the
  -- generic source_rows CTE. The previous nested-WITH shape was the production
  -- query shape when AUTOMATION_ACTION became unavailable after the schema rollout.
  SELECT
    'AUTOMATION_ACTION' AS sourceType,
    'new-drafts:' || categorySlug AS sourceId,
    0 AS activeRank,'NEW' AS attentionState,'LOW' AS priority,2 AS priorityRank,MAX(relevantAt) AS relevantAt,
    json_object(
      'actionType','NEW_DRAFTS',
      'sourceId','new-drafts:' || categorySlug,
      'categorySlug',categorySlug,
      'count',COUNT(*),
      'relevantAt',MAX(relevantAt),
      'targetHref',CASE WHEN COUNT(*)=1 THEN MIN(targetHref) ELSE '/admin/automatizacie' END,
      'sourceLabel',NULL
    ) AS payload
  FROM (
    SELECT
      CASE e.resource_type
        WHEN 'automation_draft_veterinari' THEN 'veterinari'
        WHEN 'automation_draft_psie-sluzby' THEN 'psie-sluzby'
        WHEN 'automation_draft_utulky-organizacie' THEN 'utulky-organizacie'
        WHEN 'automation_draft_podujatia' THEN 'podujatia'
        WHEN 'automation_draft_adopcie' THEN 'adopcie'
        WHEN 'automation_draft_docasna-opatera' THEN 'docasna-opatera'
        WHEN 'automation_draft_stratene-najdene' THEN 'stratene-najdene'
        ELSE NULL
      END AS categorySlug,
      e.target_url AS targetHref,
      e.created_at AS relevantAt
    FROM admin_notification_events e
    JOIN admin_notification_runtime runtime ON runtime.id=1
    WHERE e.source_type='AUTOMATION_ACTION'
      AND e.event_type='automation_draft_created'
      AND e.created_at>=runtime.rollout_started_at
      AND (
        (e.resource_type='automation_draft_veterinari' AND EXISTS (
          SELECT 1 FROM directory_profiles d WHERE d.id=CAST(e.resource_ref AS INTEGER) AND LOWER(d.status)='draft'
        ))
        OR (e.resource_type='automation_draft_psie-sluzby' AND EXISTS (
          SELECT 1 FROM directory_profiles d WHERE d.id=CAST(e.resource_ref AS INTEGER) AND LOWER(d.status)='draft'
        ))
        OR (e.resource_type='automation_draft_utulky-organizacie' AND EXISTS (
          SELECT 1 FROM help_organizations o WHERE o.id=CAST(e.resource_ref AS INTEGER) AND LOWER(o.status)='draft'
        ))
        OR (e.resource_type='automation_draft_podujatia' AND EXISTS (
          SELECT 1 FROM managed_events m WHERE m.id=CAST(e.resource_ref AS INTEGER) AND LOWER(m.status)='draft'
        ))
        OR (e.resource_type='automation_draft_adopcie' AND EXISTS (
          SELECT 1 FROM adoption_dogs a WHERE a.id=CAST(e.resource_ref AS INTEGER) AND LOWER(a.status)='draft'
        ))
        OR (e.resource_type='automation_draft_docasna-opatera' AND EXISTS (
          SELECT 1 FROM help_cases h WHERE h.id=CAST(e.resource_ref AS INTEGER) AND LOWER(h.status)='draft'
        ))
        OR (e.resource_type='automation_draft_stratene-najdene' AND EXISTS (
          SELECT 1 FROM lost_found_dog_reports l WHERE l.id=CAST(e.resource_ref AS INTEGER) AND LOWER(l.status)='draft'
        ))
      )
  ) AS draft_events
  WHERE categorySlug IS NOT NULL
  GROUP BY categorySlug

  UNION ALL

  SELECT
    'AUTOMATION_ACTION' AS sourceType,
    'new-sources:' || categorySlug AS sourceId,
    0 AS activeRank,'NEW' AS attentionState,'MEDIUM' AS priority,1 AS priorityRank,MAX(relevantAt) AS relevantAt,
    json_object(
      'actionType','NEW_FEED_SOURCES',
      'sourceId','new-sources:' || categorySlug,
      'categorySlug',categorySlug,
      'count',COUNT(*),
      'relevantAt',MAX(relevantAt),
      'targetHref','/admin/automatizacie/' || categorySlug || '#nove-zdroje',
      'sourceLabel',NULL
    ) AS payload
  FROM (
    SELECT
      CASE c.entity_type
        WHEN 'EVENT' THEN 'podujatia'
        WHEN 'ADOPTION' THEN 'adopcie'
        WHEN 'FOSTER' THEN 'docasna-opatera'
        WHEN 'LOST_FOUND' THEN 'stratene-najdene'
        ELSE NULL
      END AS categorySlug,
      c.last_detected_at AS relevantAt
    FROM automation_source_candidates c
    WHERE c.review_status='NEW'
      AND c.duplicate_source_id IS NULL
      AND c.entity_type IN ('EVENT','ADOPTION','FOSTER','LOST_FOUND')
      AND (
        NOT EXISTS (SELECT 1 FROM automation_source_candidate_evidence e0 WHERE e0.candidate_id=c.id)
        OR EXISTS (
          SELECT 1
          FROM automation_source_candidate_evidence e
          JOIN automation_discovery_roots r ON r.id=e.root_id
          WHERE e.candidate_id=c.id
            AND r.enabled=1
            AND r.review_status='APPROVED'
            AND (
              ((julianday((SELECT nowIso FROM params))-julianday(e.last_seen_at))*1440)
                <= CASE WHEN 3*r.cadence_minutes>4320 THEN 3*r.cadence_minutes ELSE 4320 END
              OR (
                SELECT COUNT(*)
                FROM automation_discovery_runs dr
                WHERE dr.root_id=e.root_id
                  AND dr.status IN ('SUCCESS','PARTIAL')
                  AND dr.started_at>e.last_seen_at
              ) < 3
            )
        )
      )
  ) AS candidate_items
  WHERE categorySlug IS NOT NULL
  GROUP BY categorySlug

  UNION ALL

  SELECT
    'AUTOMATION_ACTION' AS sourceType,
    'updates:' || categorySlug AS sourceId,
    0 AS activeRank,'NEW' AS attentionState,
    CASE WHEN MAX(highPriority)=1 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
    CASE WHEN MAX(highPriority)=1 THEN 0 ELSE 1 END AS priorityRank,
    MAX(relevantAt) AS relevantAt,
    json_object(
      'actionType','UPDATE_SUGGESTIONS',
      'sourceId','updates:' || categorySlug,
      'categorySlug',categorySlug,
      'count',COUNT(*),
      'relevantAt',MAX(relevantAt),
      'targetHref','/admin/automatizacie/' || categorySlug || '#doplnenia-zmeny',
      'sourceLabel',NULL,
      'priority',CASE WHEN MAX(highPriority)=1 THEN 'HIGH' ELSE 'MEDIUM' END
    ) AS payload
  FROM (
    SELECT category_slug AS categorySlug,last_detected_at AS relevantAt,0 AS highPriority
    FROM automation_update_suggestions
    WHERE status='OPEN'
    UNION ALL
    SELECT
      CASE f.entity_type
        WHEN 'EVENT' THEN 'podujatia'
        WHEN 'ADOPTION' THEN 'adopcie'
        WHEN 'FOSTER' THEN 'docasna-opatera'
        WHEN 'LOST_FOUND' THEN 'stratene-najdene'
        ELSE NULL
      END AS categorySlug,
      f.last_detected_at AS relevantAt,
      CASE
        WHEN f.entity_type='EVENT'
          AND f.finding_type='POSSIBLE_CANCELLED'
          AND EXISTS (
            SELECT 1
            FROM managed_events event
            WHERE event.id=f.canonical_entity_id
              AND LOWER(event.status)='published'
              AND event.start_date>=date((SELECT nowIso FROM params))
          )
        THEN 1 ELSE 0
      END AS highPriority
    FROM automation_findings f
    WHERE f.canonical_entity_id IS NOT NULL
      AND f.finding_type IN ('POSSIBLE_UPDATE','POSSIBLE_INACTIVE','POSSIBLE_CANCELLED')
      AND f.review_status IN ('NEW','IN_REVIEW','SUPPRESSED')
      AND f.entity_type IN ('EVENT','ADOPTION','FOSTER','LOST_FOUND')
  ) AS update_items
  WHERE categorySlug IS NOT NULL
  GROUP BY categorySlug

  UNION ALL

  SELECT
    'AUTOMATION_ACTION' AS sourceType,
    sourceId,
    0 AS activeRank,'NEW' AS attentionState,'MEDIUM' AS priority,1 AS priorityRank,relevantAt,
    json_object(
      'actionType',actionType,
      'sourceId',sourceId,
      'categorySlug',categorySlug,
      'count',itemCount,
      'relevantAt',relevantAt,
      'targetHref',targetHref,
      'sourceLabel',NULL
    ) AS payload
  FROM (
    SELECT
      'ADDRESS_REVIEW' AS actionType,
      'address-review:' || r.category_slug AS sourceId,
      r.category_slug AS categorySlug,
      COUNT(*) AS itemCount,
      MAX(r.last_detected_at) AS relevantAt,
      '/admin/automatizacie/adresy?category=' || r.category_slug AS targetHref
    FROM automation_address_review_cases r
    JOIN directory_profiles profile ON profile.id=r.canonical_entity_id
    WHERE r.status='OPEN'
      AND r.category_slug IN ('veterinari','psie-sluzby')
    GROUP BY r.category_slug

    UNION ALL

    SELECT
      'POSSIBLE_MATCH_REVIEW' AS actionType,
      'possible-matches:global' AS sourceId,
      NULL AS categorySlug,
      COUNT(*) AS itemCount,
      MAX(mc.created_at) AS relevantAt,
      '/admin/operations/possible-matches' AS targetHref
    FROM automation_cluster_match_candidates mc
    JOIN automation_cluster_observations co ON co.observation_id=mc.observation_id
    JOIN automation_entity_clusters source_cluster ON source_cluster.id=co.cluster_id
    JOIN automation_entity_clusters target_cluster ON target_cluster.id=mc.candidate_cluster_id
    JOIN automation_observations observation ON observation.id=mc.observation_id
    LEFT JOIN automation_entity_match_decisions decision
      ON decision.source_cluster_id=source_cluster.id
      AND decision.candidate_cluster_id=mc.candidate_cluster_id
      AND decision.is_active=1
    WHERE mc.match_quality='POSSIBLE'
      AND source_cluster.entity_type IN ('DIRECTORY','ORGANIZATION')
      AND target_cluster.entity_type=source_cluster.entity_type
      AND (
        decision.id IS NULL
        OR observation.detected_at>decision.created_at
        OR source_cluster.updated_at>decision.created_at
        OR target_cluster.updated_at>decision.created_at
      )
    HAVING COUNT(*)>0
  ) AS review_groups
`;

const ATTENTION_SOURCE_SELECTS: Record<AdminAttentionQueueSourceType, string> = {
  MODERATION_SUBMISSION: `
    SELECT 'MODERATION_SUBMISSION' AS sourceType, CAST(s.id AS TEXT) AS sourceId,
      CASE WHEN s.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN s.status='SUBMITTED' THEN 'NEW'
        WHEN s.status IN ('PENDING_REVIEW','QUARANTINED') THEN 'IN_PROGRESS'
        WHEN s.status='APPROVED' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      CASE WHEN s.status='QUARANTINED' OR ${RISK_FLAG_SQL}>0 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN s.status='QUARANTINED' OR ${RISK_FLAG_SQL}>0 THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN s.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN s.created_at ELSE s.updated_at END AS relevantAt,
      json_object('id',s.id,'resourceType',s.resource_type,'operation',s.operation,'status',s.status,
        'riskFlagsJson',COALESCE(s.risk_flags_json,'[]'),'subjectId',s.subject_id,
        'createdAt',s.created_at,'updatedAt',s.updated_at) AS payload
    FROM moderation_submissions s
    WHERE s.resource_type IN ('LOST_FOUND_CASE','ADOPTION_DOG')
  `,
  PROFILE_REVIEW_MODERATION: `
    SELECT 'PROFILE_REVIEW_MODERATION' AS sourceType, CAST(review.id AS TEXT) AS sourceId,
      CASE WHEN review.status='PENDING_REVIEW' THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN review.status='PENDING_REVIEW' THEN 'NEW'
        WHEN review.status IN ('VISIBLE','HIDDEN') THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      CASE WHEN review.status='PENDING_REVIEW' AND ${PROFILE_RISK_FLAG_SQL}>0 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN review.status='PENDING_REVIEW' AND ${PROFILE_RISK_FLAG_SQL}>0 THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN review.status='PENDING_REVIEW' THEN review.created_at ELSE review.updated_at END AS relevantAt,
      json_object('id',review.id,'status',review.status,'riskFlagsJson',COALESCE(review.risk_flags_json,'[]'),
        'createdAt',review.created_at,'updatedAt',review.updated_at,'targetType',resource.entity_type,
        'targetName',COALESCE(directory.name,organization.name,'Profil'),'targetCategory',directory.category) AS payload
    FROM profile_reviews review
    JOIN partner_resources resource ON resource.id=review.resource_id
    LEFT JOIN directory_profiles directory ON directory.id=resource.directory_profile_id
    LEFT JOIN help_organizations organization ON organization.id=resource.help_organization_id
  `,
  NEWS_TIP: `
    SELECT 'NEWS_TIP' AS sourceType, CAST(id AS TEXT) AS sourceId,
      CASE WHEN status IN ('new','reviewing') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN status='new' THEN 'NEW' WHEN status='reviewing' THEN 'IN_PROGRESS'
        WHEN status='used' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      'MEDIUM' AS priority, 1 AS priorityRank,
      CASE WHEN status IN ('new','reviewing') THEN created_at ELSE COALESCE(updated_at,created_at) END AS relevantAt,
      json_object('id',id,'title',title,'topic',topic,'status',status,'createdAt',created_at,'updatedAt',updated_at) AS payload
    FROM news_tips
  `,
  DIRECTORY_INQUIRY: `
    SELECT 'DIRECTORY_INQUIRY' AS sourceType, CAST(id AS TEXT) AS sourceId,
      CASE WHEN status IN ('new','read') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN status='new' THEN 'NEW' WHEN status='read' THEN 'IN_PROGRESS' ELSE 'RESOLVED' END AS attentionState,
      CASE WHEN status='new' AND created_at <= (SELECT staleInquiryAt FROM params) THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN status='new' AND created_at <= (SELECT staleInquiryAt FROM params) THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN status IN ('new','read') THEN created_at ELSE COALESCE(updated_at,created_at) END AS relevantAt,
      json_object('id',id,'profileName',profile_name,'profileCategory',profile_category,'status',status,
        'createdAt',created_at,'updatedAt',updated_at) AS payload
    FROM directory_inquiries
  `,
  // Backfills existing decisions from the source of truth. Keep the notification
  // even when a later edit makes that reviewed version stale. Its acknowledgement
  // is independent of the draft, decision and publication states.
  ARTICLE_AUTHORIZATION: `
    SELECT 'ARTICLE_AUTHORIZATION' AS sourceType, CAST(auth.id AS TEXT) AS sourceId,
      0 AS activeRank, 'NEW' AS attentionState, 'MEDIUM' AS priority, 1 AS priorityRank,
      auth.responded_at AS relevantAt,
      json_object('id',auth.id,'articleId',auth.article_id,'articleTitle',article.title,
        'status',auth.status,'respondedAt',auth.responded_at) AS payload
    FROM article_authorizations auth
    JOIN managed_articles article ON article.id=auth.article_id
    WHERE auth.status IN ('approved','changes_requested')
      AND auth.responded_at IS NOT NULL AND auth.responded_at <> ''
  `,
  ARTICLE_FEEDBACK: `
    SELECT 'ARTICLE_FEEDBACK' AS sourceType, CAST(id AS TEXT) AS sourceId,
      CASE WHEN status IN ('new','reviewing') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN status='new' THEN 'NEW' WHEN status='reviewing' THEN 'IN_PROGRESS'
        WHEN status='resolved' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      'MEDIUM' AS priority, 1 AS priorityRank,
      CASE WHEN status IN ('new','reviewing') THEN created_at ELSE COALESCE(attention_updated_at,created_at) END AS relevantAt,
      json_object('id',id,'articleTitle',article_title,'articlePath',article_path,'status',status,
        'createdAt',created_at,'updatedAt',attention_updated_at) AS payload
    FROM article_feedback
    WHERE helpful=0
  `,
  ADOPTION_STALE: `
    SELECT 'ADOPTION_STALE' AS sourceType, CAST(id AS TEXT) AS sourceId,
      0 AS activeRank, 'NEW' AS attentionState,
      CASE WHEN last_verified_at IS NULL OR last_verified_at < (SELECT adoptionHighAt FROM params) THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN last_verified_at IS NULL OR last_verified_at < (SELECT adoptionHighAt FROM params) THEN 0 ELSE 1 END AS priorityRank,
      COALESCE(last_verified_at,created_at) AS relevantAt,
      json_object('id',id,'name',name,'status',status,'lastVerifiedAt',last_verified_at,'createdAt',created_at) AS payload
    FROM adoption_dogs
    WHERE status IN ('ACTIVE','RESERVED')
      AND (last_verified_at IS NULL OR last_verified_at < (SELECT staleAdoptionAt FROM params))
      -- Avoid duplicate alerts once the dedicated inspection has been recorded.
      AND NOT EXISTS (SELECT 1 FROM help_source_checks checked
        WHERE checked.entity_type='ADOPTION' AND checked.entity_id=adoption_dogs.id)
  `,
  HELP_SOURCE_REVIEW: `
    SELECT 'HELP_SOURCE_REVIEW' AS sourceType,
      (c.entity_type || ':' || c.entity_id) AS sourceId,
      0 AS activeRank, 'NEW' AS attentionState,
      CASE WHEN c.source_state='POSSIBLE_CHANGE' THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN c.source_state='POSSIBLE_CHANGE' THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN c.last_reviewed_at IS NOT NULL AND c.last_reviewed_state=c.source_state
        AND julianday((SELECT nowIso FROM params))>=julianday(c.last_reviewed_at)+7
        THEN datetime(c.last_reviewed_at,'+7 days')
        ELSE COALESCE(c.state_changed_at,c.last_checked_at,c.created_at) END AS relevantAt,
      json_object('id',c.entity_id,'entityType',c.entity_type,
        'name',COALESCE(a.name,l.dog_name,l.breed,'Pes'),
        'state',c.source_state,'evidence',c.evidence,
        'sourceUrl',c.source_url,'sourceCheckedAt',c.last_checked_at,
        'lastCheckedAt',CASE WHEN c.last_reviewed_at IS NOT NULL AND c.last_reviewed_state=c.source_state
          AND julianday((SELECT nowIso FROM params))>=julianday(c.last_reviewed_at)+7
          THEN datetime(c.last_reviewed_at,'+7 days')
          ELSE COALESCE(c.state_changed_at,c.last_checked_at,c.created_at) END) AS payload
    FROM help_source_checks c
    LEFT JOIN adoption_dogs a ON c.entity_type='ADOPTION' AND a.id=c.entity_id
      AND a.status IN ('ACTIVE','RESERVED')
    LEFT JOIN lost_found_dog_reports l ON c.entity_type='LOST_FOUND' AND l.id=c.entity_id
      AND l.status='ACTIVE' AND l.published_at IS NOT NULL
    WHERE (a.id IS NOT NULL OR l.id IS NOT NULL)
      AND c.source_state IN ('POSSIBLE_CHANGE','UNCERTAIN','UNAVAILABLE','NO_SOURCE')
      AND (c.last_reviewed_at IS NULL OR c.last_reviewed_state<>c.source_state
        OR julianday((SELECT nowIso FROM params))>=julianday(c.last_reviewed_at)+7)
  `,
  AUTOMATION_ACTION: AUTOMATION_ACTION_SELECT,
  PARTNER_CLAIM_REVIEW: `
    SELECT 'PARTNER_CLAIM_REVIEW' AS sourceType, CAST(x.id AS TEXT) AS sourceId,
      CASE WHEN x.status='PENDING' THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN x.status='PENDING' THEN 'NEW' WHEN x.status='CANCELLED' THEN 'DISMISSED' ELSE 'RESOLVED' END AS attentionState,
      CASE WHEN x.status='PENDING' AND x.conflict=1 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN x.status='PENDING' AND x.conflict=1 THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN x.status='PENDING' THEN x.createdAt ELSE x.updatedAt END AS relevantAt,
      json_object('id',x.id,'status',x.status,'resourceName',x.resourceName,'createdAt',x.createdAt,
        'updatedAt',x.updatedAt,'conflict',x.conflict) AS payload
    FROM (
      SELECT c.id,c.status,c.created_at AS createdAt,c.updated_at AS updatedAt,
        COALESCE(d.name,o.name,'Profil') AS resourceName,
        CASE WHEN EXISTS(
          SELECT 1 FROM partner_memberships om
          JOIN partner_accounts oa ON oa.id=om.account_id AND oa.status='ACTIVE'
          WHERE om.resource_id=c.resource_id AND om.revoked_at IS NULL AND om.role='OWNER' AND om.account_id<>c.account_id
        ) OR EXISTS(
          SELECT 1 FROM partner_claims oc
          WHERE oc.resource_id=c.resource_id AND oc.status='PENDING' AND oc.account_id<>c.account_id
        ) THEN 1 ELSE 0 END AS conflict
      FROM partner_claims c
      JOIN partner_resources r ON r.id=c.resource_id
      LEFT JOIN directory_profiles d ON d.id=r.directory_profile_id
      LEFT JOIN help_organizations o ON o.id=r.help_organization_id
    ) x
  `,
  PARTNER_PROFILE_CHANGE_REVIEW: `
    SELECT 'PARTNER_PROFILE_CHANGE_REVIEW' AS sourceType, CAST(x.id AS TEXT) AS sourceId,
      CASE WHEN x.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN x.status='SUBMITTED' THEN 'NEW' WHEN x.status IN ('PENDING_REVIEW','QUARANTINED') THEN 'IN_PROGRESS'
        WHEN x.status='APPROVED' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      CASE WHEN x.stale=1 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN x.stale=1 THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN x.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN x.createdAt ELSE x.updatedAt END AS relevantAt,
      json_object('id',x.id,'status',x.status,'resourceName',x.resourceName,'resourceType',x.resourceType,
        'changedFieldCount',x.changedFieldCount,'riskFlagsJson',x.riskFlagsJson,'stale',x.stale,
        'createdAt',x.createdAt,'updatedAt',x.updatedAt) AS payload
    FROM (
      SELECT s.id,s.status,s.resource_type AS resourceType,COALESCE(s.risk_flags_json,'[]') AS riskFlagsJson,
        s.created_at AS createdAt,s.updated_at AS updatedAt,COALESCE(d.name,o.name,'Profil') AS resourceName,
        m.changed_field_count AS changedFieldCount,
        CASE WHEN COALESCE(d.updated_at,o.updated_at)<>m.base_updated_at THEN 1 ELSE 0 END AS stale
      FROM moderation_submissions s
      JOIN partner_profile_change_metadata m ON m.submission_id=s.id
      JOIN partner_resources r ON r.id=m.partner_resource_id
      LEFT JOIN directory_profiles d ON d.id=r.directory_profile_id
      LEFT JOIN help_organizations o ON o.id=r.help_organization_id
      WHERE s.resource_type IN ('DIRECTORY_PROFILE','HELP_ORGANIZATION') AND s.submitter_type='PARTNER_ACCOUNT'
    ) x
  `,
  PARTNER_NEW_PROFILE_REVIEW: `
    SELECT 'PARTNER_NEW_PROFILE_REVIEW' AS sourceType, CAST(s.id AS TEXT) AS sourceId,
      CASE WHEN s.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN s.status='SUBMITTED' THEN 'NEW' WHEN s.status IN ('PENDING_REVIEW','QUARANTINED') THEN 'IN_PROGRESS'
        WHEN s.status='APPROVED' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      CASE WHEN m.duplicate_confidence='HIGH' THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN m.duplicate_confidence='HIGH' THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN s.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN s.created_at ELSE s.updated_at END AS relevantAt,
      json_object('id',s.id,'status',s.status,'displayName',m.display_name,'resourceType',m.intended_resource_type,
        'categoryOrType',m.category_or_type,'duplicateConfidence',m.duplicate_confidence,
        'createdAt',s.created_at,'updatedAt',s.updated_at) AS payload
    FROM partner_new_profile_metadata m
    JOIN moderation_submissions s ON s.id=m.submission_id
  `,
  PARTNER_EVENT_REVIEW: `
    SELECT 'PARTNER_EVENT_REVIEW' AS sourceType, CAST(x.id AS TEXT) AS sourceId,
      CASE WHEN x.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN x.status='SUBMITTED' THEN 'NEW' WHEN x.status IN ('PENDING_REVIEW','QUARANTINED') THEN 'IN_PROGRESS'
        WHEN x.status='APPROVED' THEN 'RESOLVED' ELSE 'DISMISSED' END AS attentionState,
      CASE WHEN x.duplicateConfidence='HIGH' OR x.stale=1 OR x.status='QUARANTINED' THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN x.duplicateConfidence='HIGH' OR x.stale=1 OR x.status='QUARANTINED' THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN x.status IN ('SUBMITTED','PENDING_REVIEW','QUARANTINED') THEN x.createdAt ELSE x.updatedAt END AS relevantAt,
      json_object('id',x.id,'status',x.status,'operation',x.operation,'title',x.title,
        'changedFieldCount',x.changedFieldCount,'duplicateConfidence',x.duplicateConfidence,
        'riskFlagsJson',x.riskFlagsJson,'stale',x.stale,'createdAt',x.createdAt,'updatedAt',x.updatedAt) AS payload
    FROM (
      SELECT s.id,s.status,s.operation,COALESCE(s.risk_flags_json,'[]') AS riskFlagsJson,
        COALESCE(e.title,m.display_title,'Podujatie') AS title,m.changed_field_count AS changedFieldCount,
        m.duplicate_confidence AS duplicateConfidence,
        CASE WHEN m.base_updated_at IS NOT NULL AND e.updated_at<>m.base_updated_at THEN 1 ELSE 0 END AS stale,
        s.created_at AS createdAt,s.updated_at AS updatedAt
      FROM partner_event_submission_metadata m
      JOIN moderation_submissions s ON s.id=m.submission_id
      LEFT JOIN partner_resources r ON r.id=m.partner_resource_id
      LEFT JOIN managed_events e ON e.id=r.managed_event_id
      WHERE s.resource_type='MANAGED_EVENT' AND s.submitter_type='PARTNER_ACCOUNT'
    ) x
  `,
  PARTNER_VERIFICATION_REVIEW: `
    SELECT 'PARTNER_VERIFICATION_REVIEW' AS sourceType, CAST(x.id AS TEXT) AS sourceId,
      CASE WHEN x.status='PENDING_VERIFICATION' THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN x.status='PENDING_VERIFICATION' THEN 'NEW' WHEN x.status='REJECTED' THEN 'DISMISSED' ELSE 'RESOLVED' END AS attentionState,
      CASE WHEN x.status='PENDING_VERIFICATION' AND x.conflict=1 THEN 'HIGH' ELSE 'MEDIUM' END AS priority,
      CASE WHEN x.status='PENDING_VERIFICATION' AND x.conflict=1 THEN 0 ELSE 1 END AS priorityRank,
      CASE WHEN x.status='PENDING_VERIFICATION' THEN COALESCE(x.submittedAt,x.createdAt) ELSE x.updatedAt END AS relevantAt,
      json_object('id',x.id,'status',x.status,'resourceName',x.resourceName,'createdAt',x.createdAt,
        'updatedAt',x.updatedAt,'submittedAt',x.submittedAt,'conflict',x.conflict) AS payload
    FROM (
      SELECT v.id,v.status,v.created_at AS createdAt,v.updated_at AS updatedAt,v.submitted_at AS submittedAt,
        COALESCE(d.name,o.name,'Profil') AS resourceName,
        CASE WHEN EXISTS(
          SELECT 1 FROM partner_memberships om
          JOIN partner_accounts oa ON oa.id=om.account_id AND oa.status='ACTIVE'
          WHERE om.resource_id=v.resource_id AND om.revoked_at IS NULL AND om.role='OWNER' AND om.account_id<>v.account_id
        ) OR EXISTS(
          SELECT 1 FROM partner_claims pc
          WHERE pc.resource_id=v.resource_id AND pc.status='PENDING' AND pc.account_id<>v.account_id
        ) THEN 1 ELSE 0 END AS conflict
      FROM partner_resource_verifications v
      JOIN partner_resources r ON r.id=v.resource_id
      LEFT JOIN directory_profiles d ON d.id=r.directory_profile_id
      LEFT JOIN help_organizations o ON o.id=r.help_organization_id
    ) x
  `,
  PARTNER_COMMERCIAL_LEAD: `
    SELECT 'PARTNER_COMMERCIAL_LEAD' AS sourceType, CAST(c.id AS TEXT) AS sourceId,
      CASE WHEN c.status='NEW' THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN c.status='NEW' THEN 'NEW' WHEN c.status='NOT_NOW' THEN 'DISMISSED' ELSE 'RESOLVED' END AS attentionState,
      'LOW' AS priority, 2 AS priorityRank,
      CASE WHEN c.status='NEW' THEN c.created_at ELSE c.updated_at END AS relevantAt,
      json_object('id',c.id,'interestType',c.interest_type,'status',c.status,
        'resourceName',COALESCE(d.name,o.name,e.title),'createdAt',c.created_at,'updatedAt',c.updated_at) AS payload
    FROM partner_commercial_interests c
    LEFT JOIN partner_resources r ON r.id=c.resource_id
    LEFT JOIN directory_profiles d ON d.id=r.directory_profile_id
    LEFT JOIN help_organizations o ON o.id=r.help_organization_id
    LEFT JOIN managed_events e ON e.id=r.managed_event_id
  `,
  PARTNER_COMMERCIAL_AGREEMENT: `
    SELECT 'PARTNER_COMMERCIAL_AGREEMENT' AS sourceType, CAST(a.id AS TEXT) AS sourceId,
      CASE WHEN a.status='OFFERED'
        OR (a.status='AGREED' AND a.payment_status IN ('PAID','WAIVED'))
        OR (a.status='ACTIVE' AND a.end_at>(SELECT nowIso FROM params) AND a.end_at<=(SELECT expiringAt FROM params))
        THEN 0 ELSE 1 END AS activeRank,
      CASE WHEN a.status='OFFERED' OR (a.status='AGREED' AND a.payment_status IN ('PAID','WAIVED')) THEN 'NEW'
        WHEN a.status='ACTIVE' AND a.end_at>(SELECT nowIso FROM params) AND a.end_at<=(SELECT expiringAt FROM params) THEN 'IN_PROGRESS'
        ELSE 'RESOLVED' END AS attentionState,
      CASE WHEN a.status='AGREED' AND a.payment_status IN ('PAID','WAIVED') THEN 'HIGH'
        WHEN a.status='ACTIVE' AND a.end_at>(SELECT nowIso FROM params) AND a.end_at<=(SELECT expiringAt FROM params) THEN 'MEDIUM'
        ELSE 'LOW' END AS priority,
      CASE WHEN a.status='AGREED' AND a.payment_status IN ('PAID','WAIVED') THEN 0
        WHEN a.status='ACTIVE' AND a.end_at>(SELECT nowIso FROM params) AND a.end_at<=(SELECT expiringAt FROM params) THEN 1 ELSE 2 END AS priorityRank,
      CASE WHEN a.status='OFFERED'
        OR (a.status='AGREED' AND a.payment_status IN ('PAID','WAIVED'))
        OR (a.status='ACTIVE' AND a.end_at>(SELECT nowIso FROM params) AND a.end_at<=(SELECT expiringAt FROM params))
        THEN a.created_at ELSE a.updated_at END AS relevantAt,
      json_object('id',a.id,'agreementType',a.agreement_type,'status',a.status,'paymentStatus',a.payment_status,
        'endAt',a.end_at,'resourceName',COALESCE(d.name,o.name,e.title),'createdAt',a.created_at,'updatedAt',a.updated_at) AS payload
    FROM partner_commercial_agreements a
    LEFT JOIN partner_resources r ON r.id=a.resource_id
    LEFT JOIN directory_profiles d ON d.id=r.directory_profile_id
    LEFT JOIN help_organizations o ON o.id=r.help_organization_id
    LEFT JOIN managed_events e ON e.id=r.managed_event_id
  `,
  GEO_LOCATION_ISSUE: `
    SELECT 'GEO_LOCATION_ISSUE' AS sourceType, CAST(g.id AS TEXT) AS sourceId,
      0 AS activeRank, 'IN_PROGRESS' AS attentionState,
      CASE
        WHEN g.last_error_code='CONFLICTING_PUBLIC_PRIVATE_LOCATION' THEN 'HIGH'
        WHEN g.last_error_code='PRIVACY_CLASSIFICATION_MISSING'
          AND ((g.target_type='DIRECTORY_PROFILE' AND d.category IN ('chovatelske-stanice','chovatelske-kluby','treneri','vencenie','kynologicke-kluby'))
            OR (g.target_type='ORGANIZATION_LOCATION' AND l.role IN ('LEGAL_SEAT','UNSPECIFIED'))) THEN 'HIGH'
        WHEN g.public_visibility='EXACT_PUBLIC' AND g.geocode_status='STALE'
          AND ((g.target_type='DIRECTORY_PROFILE' AND d.category IN ('chovatelske-stanice','chovatelske-kluby','treneri','vencenie','kynologicke-kluby'))
            OR (g.target_type='ORGANIZATION_LOCATION' AND l.role IN ('LEGAL_SEAT','UNSPECIFIED'))) THEN 'HIGH'
        WHEN g.last_error_code IN ('PROVIDER_ERROR','RATE_LIMITED') THEN 'LOW'
        ELSE 'MEDIUM' END AS priority,
      CASE
        WHEN g.last_error_code='CONFLICTING_PUBLIC_PRIVATE_LOCATION' THEN 0
        WHEN g.last_error_code='PRIVACY_CLASSIFICATION_MISSING'
          AND ((g.target_type='DIRECTORY_PROFILE' AND d.category IN ('chovatelske-stanice','chovatelske-kluby','treneri','vencenie','kynologicke-kluby'))
            OR (g.target_type='ORGANIZATION_LOCATION' AND l.role IN ('LEGAL_SEAT','UNSPECIFIED'))) THEN 0
        WHEN g.public_visibility='EXACT_PUBLIC' AND g.geocode_status='STALE'
          AND ((g.target_type='DIRECTORY_PROFILE' AND d.category IN ('chovatelske-stanice','chovatelske-kluby','treneri','vencenie','kynologicke-kluby'))
            OR (g.target_type='ORGANIZATION_LOCATION' AND l.role IN ('LEGAL_SEAT','UNSPECIFIED'))) THEN 0
        WHEN g.last_error_code IN ('PROVIDER_ERROR','RATE_LIMITED') THEN 2
        ELSE 1 END AS priorityRank,
      g.updated_at AS relevantAt,
      json_object('id',g.id,'targetType',g.target_type,
        'targetId',COALESCE(g.directory_profile_id,g.organization_location_id,g.managed_event_id),
        'organizationId',l.organization_id,'label',COALESCE(d.name,o.name,e.title,l.label,''),
        'category',d.category,'locationRole',l.role,'publicVisibility',g.public_visibility,
        'status',g.geocode_status,'errorCode',g.last_error_code,'manualOverride',g.manual_override,
        'createdAt',g.created_at,'updatedAt',g.updated_at) AS payload
    FROM geo_points g
    LEFT JOIN directory_profiles d ON d.id=g.directory_profile_id
    LEFT JOIN organization_locations l ON l.id=g.organization_location_id
    LEFT JOIN help_organizations o ON o.id=l.organization_id
    LEFT JOIN managed_events e ON e.id=g.managed_event_id
    WHERE g.geocode_status IN ('NEEDS_REVIEW','STALE','FAILED')
  `,
};

function getD1Binding(database?: AdminAttentionD1Database) {
  if (database && typeof database.prepare === "function") return database;
  const bound = (env as unknown as RuntimeBindings).DB;
  return bound && typeof bound.prepare === "function" ? bound : null;
}

function requireD1Binding(database?: AdminAttentionD1Database) {
  const resolved = getD1Binding(database);
  if (!resolved) throw new Error("Databáza admin operácií zatiaľ nie je pripojená.");
  return resolved;
}

function timeBindings(now: Date) {
  const day = 86_400_000;
  return [
    new Date(now.getTime() - day).toISOString(),
    new Date(now.getTime() - ADOPTION_STALE_DAYS * day).toISOString(),
    new Date(now.getTime() - ADOPTION_NOINDEX_STALE_DAYS * day).toISOString(),
    now.toISOString(),
    new Date(now.getTime() + 14 * day).toISOString(),
  ] as const;
}

function paramsCte() {
  return `WITH params AS (
    SELECT ? AS staleInquiryAt, ? AS staleAdoptionAt, ? AS adoptionHighAt, ? AS nowIso, ? AS expiringAt
  )`;
}

// Reuse exactly the same grouped and isolated aggregate projections.
// The payload is only needed when fetching page rows, so do not compute its
// total length or the unused MIN(relevantAt) when counting each source.
// An inbox acknowledgement applies only to the exact relevant event version.
// READ and SNOOZE must never update a moderation submission's domain status.
const UNREAD_INBOX_PREDICATE = `base.activeRank=0 AND
  (ack.relevant_at IS NULL OR ack.relevant_at<>base.relevantAt
    OR (ack.read_at IS NULL AND (ack.snoozed_until IS NULL
      OR ack.snoozed_until<=(SELECT nowIso FROM params))))`;
const SNOOZED_INBOX_PREDICATE = `base.activeRank=0 AND ack.relevant_at=base.relevantAt
  AND ack.snoozed_until>(SELECT nowIso FROM params)`;

/** One newest unread authorization can surface in the compact bell preview
 * without changing the general inbox order or the shared bell count. */
export async function loadLatestUnreadArticleAuthorization(
  database?: AdminAttentionD1Database, now = new Date(),
): Promise<AdminAttentionItem | null> {
  const db = requireD1Binding(database);
  const row = await db.prepare(`${paramsCte()}
    SELECT base.payload FROM (${ATTENTION_SOURCE_SELECTS.ARTICLE_AUTHORIZATION}) base
    LEFT JOIN admin_attention_ack ack ON ack.source_type=base.sourceType AND ack.source_id=base.sourceId
    WHERE ${UNREAD_INBOX_PREDICATE}
    ORDER BY base.relevantAt DESC, CAST(base.sourceId AS INTEGER) DESC LIMIT 1
  `).bind(...timeBindings(now)).first<{ payload: string }>();
  return row ? mapArticleAuthorizationAttention(JSON.parse(row.payload) as ArticleAuthorizationAttentionRow, now) : null;
}

function sourceProbeSelectSql(source: AdminAttentionQueueSourceType) {
  return `SELECT '${source}' AS sourceType,
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN activeRank=0 THEN 1 ELSE 0 END),0) AS activeCount,
      COALESCE(SUM(CASE WHEN activeRank=1 THEN 1 ELSE 0 END),0) AS historyCount,
      COALESCE(SUM(CASE WHEN attentionState='NEW' THEN 1 ELSE 0 END),0) AS newCount,
      COALESCE(SUM(CASE WHEN attentionState='IN_PROGRESS' THEN 1 ELSE 0 END),0) AS inProgressCount,
      COALESCE(SUM(CASE WHEN attentionState='RESOLVED' THEN 1 ELSE 0 END),0) AS resolvedCount,
      COALESCE(SUM(CASE WHEN attentionState='DISMISSED' THEN 1 ELSE 0 END),0) AS dismissedCount,
      COALESCE(SUM(CASE WHEN priority='HIGH' THEN 1 ELSE 0 END),0) AS highCount,
      COALESCE(SUM(CASE WHEN priority='MEDIUM' THEN 1 ELSE 0 END),0) AS mediumCount,
      COALESCE(SUM(CASE WHEN priority='LOW' THEN 1 ELSE 0 END),0) AS lowCount,
      COALESCE(SUM(CASE WHEN activeRank=0 AND priority='HIGH' THEN 1 ELSE 0 END),0) AS activeHighCount,
      COALESCE(SUM(CASE WHEN activeRank=0 AND priority='MEDIUM' THEN 1 ELSE 0 END),0) AS activeMediumCount,
      COALESCE(SUM(CASE WHEN activeRank=0 AND priority='LOW' THEN 1 ELSE 0 END),0) AS activeLowCount,
      COALESCE(SUM(CASE WHEN activeRank=1 AND priority='HIGH' THEN 1 ELSE 0 END),0) AS historyHighCount,
      COALESCE(SUM(CASE WHEN activeRank=1 AND priority='MEDIUM' THEN 1 ELSE 0 END),0) AS historyMediumCount,
      COALESCE(SUM(CASE WHEN activeRank=1 AND priority='LOW' THEN 1 ELSE 0 END),0) AS historyLowCount,
      COALESCE(SUM(CASE WHEN ${UNREAD_INBOX_PREDICATE} THEN 1 ELSE 0 END),0) AS unreadCount,
      COALESCE(SUM(CASE WHEN ${SNOOZED_INBOX_PREDICATE} THEN 1 ELSE 0 END),0) AS snoozedCount,
      COALESCE(SUM(CASE WHEN (${UNREAD_INBOX_PREDICATE}) AND priority='HIGH' THEN 1 ELSE 0 END),0) AS unreadHighCount,
      COALESCE(SUM(CASE WHEN (${UNREAD_INBOX_PREDICATE}) AND priority='MEDIUM' THEN 1 ELSE 0 END),0) AS unreadMediumCount,
      COALESCE(SUM(CASE WHEN (${UNREAD_INBOX_PREDICATE}) AND priority='LOW' THEN 1 ELSE 0 END),0) AS unreadLowCount,
      COALESCE(SUM(CASE WHEN (${SNOOZED_INBOX_PREDICATE}) AND priority='HIGH' THEN 1 ELSE 0 END),0) AS snoozedHighCount,
      COALESCE(SUM(CASE WHEN (${SNOOZED_INBOX_PREDICATE}) AND priority='MEDIUM' THEN 1 ELSE 0 END),0) AS snoozedMediumCount,
      COALESCE(SUM(CASE WHEN (${SNOOZED_INBOX_PREDICATE}) AND priority='LOW' THEN 1 ELSE 0 END),0) AS snoozedLowCount
    FROM (${ATTENTION_SOURCE_SELECTS[source]}) base
    LEFT JOIN admin_attention_ack ack ON ack.source_type=base.sourceType AND ack.source_id=base.sourceId`;
}

function sourceProbeSql(source: AdminAttentionQueueSourceType) {
  return `${paramsCte()}\n${sourceProbeSelectSql(source)}`;
}

function sourceProbeGroupSql(sources: readonly AdminAttentionQueueSourceType[]) {
  return `${paramsCte()}\n${sources.map(sourceProbeSelectSql).join("\nUNION ALL\n")}`;
}


function safeLogSourceFailure(sourceType: AdminAttentionQueueSourceType, operation: string, error?: unknown) {
  console.warn("Admin attention source unavailable.", {
    sourceType,
    operation,
    errorCode: "ATTENTION_SOURCE_UNAVAILABLE",
    errorMessage: error instanceof Error ? error.message : undefined,
  });
}

function unavailableSnapshot(sourceType: AdminAttentionQueueSourceType): AttentionSourceSnapshot {
  return {
    sourceType,
    state: "UNAVAILABLE",
    activeCount: null,
    errorCode: "ATTENTION_SOURCE_UNAVAILABLE",
    total: 0,
    historyCount: 0,
    unreadCount: 0,
    snoozedCount: 0,
    byState: { NEW: 0, IN_PROGRESS: 0, RESOLVED: 0, DISMISSED: 0 },
    byPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    activeByPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    historyByPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    unreadByPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    snoozedByPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
  };
}

function rowToSnapshot(sourceType: AdminAttentionQueueSourceType, row: AttentionSourceProbeRow | null): AttentionSourceSnapshot {
  const activeCount = Number(row?.activeCount ?? 0);
  return {
    sourceType,
    state: activeCount > 0 ? "OK" : "EMPTY",
    activeCount,
    total: Number(row?.total ?? 0),
    historyCount: Number(row?.historyCount ?? 0),
    unreadCount: Number(row?.unreadCount ?? 0),
    snoozedCount: Number(row?.snoozedCount ?? 0),
    byState: {
      NEW: Number(row?.newCount ?? 0),
      IN_PROGRESS: Number(row?.inProgressCount ?? 0),
      RESOLVED: Number(row?.resolvedCount ?? 0),
      DISMISSED: Number(row?.dismissedCount ?? 0),
    },
    byPriority: {
      HIGH: Number(row?.highCount ?? 0),
      MEDIUM: Number(row?.mediumCount ?? 0),
      LOW: Number(row?.lowCount ?? 0),
    },
    activeByPriority: {
      HIGH: Number(row?.activeHighCount ?? 0),
      MEDIUM: Number(row?.activeMediumCount ?? 0),
      LOW: Number(row?.activeLowCount ?? 0),
    },
    historyByPriority: {
      HIGH: Number(row?.historyHighCount ?? 0),
      MEDIUM: Number(row?.historyMediumCount ?? 0),
      LOW: Number(row?.historyLowCount ?? 0),
    },
    unreadByPriority: {
      HIGH: Number(row?.unreadHighCount ?? 0),
      MEDIUM: Number(row?.unreadMediumCount ?? 0),
      LOW: Number(row?.unreadLowCount ?? 0),
    },
    snoozedByPriority: {
      HIGH: Number(row?.snoozedHighCount ?? 0),
      MEDIUM: Number(row?.snoozedMediumCount ?? 0),
      LOW: Number(row?.snoozedLowCount ?? 0),
    },
  };
}

async function probeSources(
  db: AdminAttentionD1Database,
  now: Date,
  sourceTypes: readonly AdminAttentionQueueSourceType[] = adminAttentionQueueSourceTypes,
): Promise<AttentionSourceSnapshot[]> {
  const bindings = timeBindings(now);
  return Promise.all(sourceTypes.map(async (sourceType) => {
    try {
      const row = await db.prepare(sourceProbeSql(sourceType)).bind(...bindings).first<AttentionSourceProbeRow>();
      return rowToSnapshot(sourceType, row);
    } catch (error) {
      safeLogSourceFailure(sourceType, "summary", error);
      return unavailableSnapshot(sourceType);
    }
  }));
}

// The Operations queue needs all state, view and priority counts, but they
// are independent per source. Group five canonical sources into one D1 read
// while retaining per-source availability and exact cursor/count semantics.
// A group failure retries each source; never let one missing table conceal
// counts from the other four sources.
async function probeSourcesGrouped(
  db: AdminAttentionD1Database,
  now: Date,
): Promise<AttentionSourceSnapshot[]> {
  const groups: AdminAttentionQueueSourceType[][] = [];
  for (let i = 0; i < adminAttentionQueueSourceTypes.length; i += ADMIN_ATTENTION_PROBE_GROUP_SIZE) {
    groups.push(adminAttentionQueueSourceTypes.slice(i, i + ADMIN_ATTENTION_PROBE_GROUP_SIZE));
  }
  const bindings = timeBindings(now);
  const results = await Promise.all(groups.map(async (sources) => {
    try {
      const response = await db.prepare(sourceProbeGroupSql(sources))
        .bind(...bindings).all<AttentionSourceProbeRow & { sourceType: AdminAttentionQueueSourceType }>();
      const counts = new Map<AdminAttentionQueueSourceType, AttentionSourceProbeRow>();
      for (const row of response.results) {
        const values = [
          row.total, row.activeCount, row.historyCount, row.newCount,
          row.inProgressCount, row.resolvedCount, row.dismissedCount,
          row.highCount, row.mediumCount, row.lowCount,
          row.activeHighCount, row.activeMediumCount, row.activeLowCount,
          row.historyHighCount, row.historyMediumCount, row.historyLowCount,
          row.unreadCount, row.snoozedCount,
          row.unreadHighCount, row.unreadMediumCount, row.unreadLowCount,
          row.snoozedHighCount, row.snoozedMediumCount, row.snoozedLowCount,
        ];
        if (!sources.includes(row.sourceType) || counts.has(row.sourceType)
          || values.some((value) => !Number.isSafeInteger(Number(value)) || Number(value) < 0)) {
          throw new Error("Invalid admin attention grouped probe.");
        }
        counts.set(row.sourceType, row);
      }
      if (counts.size !== sources.length) {
        throw new Error("Incomplete admin attention grouped probe.");
      }
      return sources.map((source) => rowToSnapshot(source, counts.get(source)!));
    } catch (error) {
      console.warn("Admin attention grouped probe unavailable; retrying sources.", {
        sourceTypes: sources,
        errorCode: "ATTENTION_SOURCE_UNAVAILABLE",
        errorMessage: error instanceof Error ? error.message : undefined,
      });
      return probeSources(db, now, sources);
    }
  }));
  return results.flat();
}

// The shared bell only needs active counts, not the full priority/history probes
// used by the operations queue. Five canonical sources per statement means
// three round trips instead of fifteen, without merging source identities.
export const ADMIN_ATTENTION_SUMMARY_GROUP_SIZE = 5;
export const ADMIN_ATTENTION_SUMMARY_QUERY_COUNT = Math.ceil(
  adminAttentionQueueSourceTypes.length / ADMIN_ATTENTION_SUMMARY_GROUP_SIZE,
);
type AttentionActiveCountRow = { sourceType: AdminAttentionQueueSourceType; activeCount: number };

function summaryGroupSql(sources: readonly AdminAttentionQueueSourceType[]) {
  const queries = sources.map((sourceType) => `
    SELECT '${sourceType}' AS sourceType,
      COALESCE(SUM(CASE WHEN base.activeRank=0 AND
        (ack.relevant_at IS NULL OR ack.relevant_at<>base.relevantAt
          OR (ack.read_at IS NULL AND (ack.snoozed_until IS NULL OR ack.snoozed_until<=(SELECT nowIso FROM params))))
        THEN 1 ELSE 0 END),0) AS activeCount
    FROM (${ATTENTION_SOURCE_SELECTS[sourceType]}) base
    LEFT JOIN admin_attention_ack ack ON ack.source_type=base.sourceType AND ack.source_id=base.sourceId
  `);
  return `${paramsCte()}\n${queries.join("\nUNION ALL\n")}`;
}

async function probeSourcesSummary(
  db: AdminAttentionD1Database,
  now: Date,
): Promise<AdminAttentionSourceAvailability[]> {
  const sourceGroups: AdminAttentionQueueSourceType[][] = [];
  for (let index = 0; index < adminAttentionQueueSourceTypes.length; index += ADMIN_ATTENTION_SUMMARY_GROUP_SIZE) {
    sourceGroups.push(adminAttentionQueueSourceTypes.slice(index, index + ADMIN_ATTENTION_SUMMARY_GROUP_SIZE));
  }
  const bindings = timeBindings(now);
  const results = await Promise.all(sourceGroups.map(async (sources) => {
    try {
      const response = await db.prepare(summaryGroupSql(sources))
        .bind(...bindings).all<AttentionActiveCountRow>();
      const counts = new Map<AdminAttentionQueueSourceType, number>();
      for (const row of response.results) {
        const count = Number(row.activeCount);
        if (!sources.includes(row.sourceType) || counts.has(row.sourceType)
          || !Number.isSafeInteger(count) || count < 0) {
          throw new Error("Invalid admin attention summary group response.");
        }
        counts.set(row.sourceType, count);
      }
      if (counts.size !== sources.length) {
        throw new Error("Incomplete admin attention summary group response.");
      }
      return sources.map((sourceType): AdminAttentionSourceAvailability => {
        const activeCount = counts.get(sourceType)!;
        return { sourceType, activeCount, state: activeCount > 0 ? "OK" : "EMPTY" };
      });
    } catch (error) {
      // Preserve the unread/unsnoozed acknowledgement predicate even when
      // one source forces a grouped-query fallback. The generic queue probe
      // counts all active work and must not be used for the unread bell.
      console.warn("Admin attention summary group unavailable; retrying sources.", {
        sourceTypes: sources,
        errorCode: "ATTENTION_SOURCE_UNAVAILABLE",
        errorMessage: error instanceof Error ? error.message : undefined,
      });
      return Promise.all(sources.map(async (sourceType): Promise<AdminAttentionSourceAvailability> => {
        try {
          const response = await db.prepare(summaryGroupSql([sourceType]))
            .bind(...bindings).all<AttentionActiveCountRow>();
          const rows = response.results ?? [];
          const count = Number(rows[0]?.activeCount);
          if (rows.length !== 1 || rows[0]?.sourceType !== sourceType
            || !Number.isSafeInteger(count) || count < 0) {
            throw new Error("Invalid admin attention source summary response.");
          }
          return { sourceType, activeCount: count, state: count > 0 ? "OK" : "EMPTY" };
        } catch (sourceError) {
          safeLogSourceFailure(sourceType, "unread-summary", sourceError);
          return { sourceType, state: "UNAVAILABLE", activeCount: null,
            errorCode: "ATTENTION_SOURCE_UNAVAILABLE" };
        }
      }));
    }
  }));
  return results.flat();
}

function publicSourceAvailability(sources: AttentionSourceSnapshot[]): AdminAttentionSourceAvailability[] {
  return sources.map(({ sourceType, state, activeCount, errorCode }) => ({
    sourceType,
    state,
    activeCount,
    ...(errorCode ? { errorCode } : {}),
  }));
}

function summaryAvailability(sources: AdminAttentionSourceAvailability[]): "OK" | "PARTIAL" | "UNAVAILABLE" {
  const available = sources.filter((source) => source.state !== "UNAVAILABLE").length;
  if (available === 0) return "UNAVAILABLE";
  if (available !== sources.length) return "PARTIAL";
  return "OK";
}

function sourceCounts(sources: AdminAttentionSourceAvailability[]) {
  return Object.fromEntries(sources.map((source) => [source.sourceType, source.activeCount])) as Record<AdminAttentionQueueSourceType, number | null>;
}

function filteredSnapshotCount(snapshot: AttentionSourceSnapshot, filters: AdminAttentionFilters) {
  if (snapshot.state === "UNAVAILABLE") return 0;
  const view = filters.view ?? "unread";
  const priority = filters.priority ?? "all";
  if (priority === "all") {
    if (view === "active" || view === "pending") return snapshot.activeCount ?? 0;
    if (view === "unread") return snapshot.unreadCount;
    if (view === "snoozed") return snapshot.snoozedCount;
    if (view === "history") return snapshot.historyCount;
    return snapshot.total;
  }
  if (view === "active" || view === "pending") return snapshot.activeByPriority[priority];
  if (view === "unread") return snapshot.unreadByPriority[priority];
  if (view === "snoozed") return snapshot.snoozedByPriority[priority];
  if (view === "history") return snapshot.historyByPriority[priority];
  return snapshot.byPriority[priority];
}

function snapshotMatchesSource(snapshot: AttentionSourceSnapshot, filters: AdminAttentionFilters) {
  return !filters.sourceType || filters.sourceType === "all" || snapshot.sourceType === filters.sourceType;
}

function summarizeSnapshots(
  snapshots: AttentionSourceSnapshot[],
  sourceAvailability: AdminAttentionSourceAvailability[],
): AdminAttentionPageSummary {
  const available = snapshots.filter((source) => source.state !== "UNAVAILABLE");
  return {
    total: available.reduce((sum, source) => sum + source.total, 0),
    active: available.reduce((sum, source) => sum + (source.activeCount ?? 0), 0),
    unread: available.reduce((sum, source) => sum + source.unreadCount, 0),
    snoozed: available.reduce((sum, source) => sum + source.snoozedCount, 0),
    history: available.reduce((sum, source) => sum + source.historyCount, 0),
    byState: {
      NEW: available.reduce((sum, source) => sum + source.byState.NEW, 0),
      IN_PROGRESS: available.reduce((sum, source) => sum + source.byState.IN_PROGRESS, 0),
      RESOLVED: available.reduce((sum, source) => sum + source.byState.RESOLVED, 0),
      DISMISSED: available.reduce((sum, source) => sum + source.byState.DISMISSED, 0),
    },
    byPriority: {
      HIGH: available.reduce((sum, source) => sum + source.byPriority.HIGH, 0),
      MEDIUM: available.reduce((sum, source) => sum + source.byPriority.MEDIUM, 0),
      LOW: available.reduce((sum, source) => sum + source.byPriority.LOW, 0),
    },
    bySource: sourceCounts(sourceAvailability),
  };
}

function filtersFingerprint(filters: AdminAttentionFilters) {
  return JSON.stringify({
    sourceType: filters.sourceType ?? "all",
    priority: filters.priority ?? "all",
    view: filters.view ?? "unread",
  });
}

function encodeBase64Url(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}

export function encodeAdminAttentionCursor(row: Pick<AttentionGenericRow, "activeRank" | "priorityRank" | "relevantAt" | "sourceType" | "sourceId">, filters: AdminAttentionFilters) {
  const payload: CursorPayload = {
    v: 1,
    fingerprint: filtersFingerprint(filters),
    activeRank: row.activeRank === 1 ? 1 : 0,
    priorityRank: row.priorityRank === 0 ? 0 : row.priorityRank === 2 ? 2 : 1,
    relevantAt: row.relevantAt,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
  };
  return encodeBase64Url(JSON.stringify(payload));
}

export function decodeAdminAttentionCursor(value: string | undefined, filters: AdminAttentionFilters): CursorPayload | null {
  if (!value) return null;
  try {
    if (value.length > 1600) return null;
    const parsed = JSON.parse(decodeBase64Url(value)) as Partial<CursorPayload>;
    if (parsed.v !== 1 || parsed.fingerprint !== filtersFingerprint(filters)) return null;
    if (parsed.activeRank !== 0 && parsed.activeRank !== 1) return null;
    if (parsed.priorityRank !== 0 && parsed.priorityRank !== 1 && parsed.priorityRank !== 2) return null;
    if (typeof parsed.relevantAt !== "string" || parsed.relevantAt.length > 80 || !Number.isFinite(Date.parse(parsed.relevantAt))) return null;
    if (typeof parsed.sourceType !== "string" || !isAdminAttentionQueueSourceType(parsed.sourceType)) return null;
    if (typeof parsed.sourceId !== "string" || !parsed.sourceId || parsed.sourceId.length > 200) return null;
    return parsed as CursorPayload;
  } catch {
    return null;
  }
}

function filterClause(filters: AdminAttentionFilters, tableAlias = "") {
  const prefix = tableAlias ? `${tableAlias}.` : "";
  const clauses: string[] = [];
  const bindings: string[] = [];
  if (filters.sourceType && filters.sourceType !== "all" && isAdminAttentionQueueSourceType(filters.sourceType)) {
    clauses.push(`${prefix}sourceType=?`);
    bindings.push(filters.sourceType);
  }
  if (filters.priority && filters.priority !== "all") {
    clauses.push(`${prefix}priority=?`);
    bindings.push(filters.priority);
  }
  const view = filters.view ?? "unread";
  if (view === "pending" || view === "active") clauses.push(`${prefix}activeRank=0`);
  if (view === "unread") clauses.push(`(${UNREAD_INBOX_PREDICATE})`);
  if (view === "snoozed") clauses.push(`(${SNOOZED_INBOX_PREDICATE})`);
  if (view === "history") clauses.push(`${prefix}activeRank=1`);
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", bindings };
}

function cursorClause(cursor: CursorPayload | null) {
  if (!cursor) return { sql: "", bindings: [] as Array<string | number> };
  if (cursor.activeRank === 0) {
    return {
      sql: `(
        activeRank > ?
        OR (activeRank = ? AND (
          priorityRank > ?
          OR (priorityRank = ? AND (
            relevantAt > ?
            OR (relevantAt = ? AND (
              sourceType > ?
              OR (sourceType = ? AND sourceId > ?)
            ))
          ))
        ))
      )`,
      bindings: [
        cursor.activeRank, cursor.activeRank,
        cursor.priorityRank, cursor.priorityRank,
        cursor.relevantAt, cursor.relevantAt,
        cursor.sourceType, cursor.sourceType, cursor.sourceId,
      ],
    };
  }
  return {
    sql: `(
      activeRank > ?
      OR (activeRank = ? AND (
        relevantAt < ?
        OR (relevantAt = ? AND (
          sourceType > ?
          OR (sourceType = ? AND sourceId > ?)
        ))
      ))
    )`,
    bindings: [
      cursor.activeRank, cursor.activeRank,
      cursor.relevantAt, cursor.relevantAt,
      cursor.sourceType, cursor.sourceType, cursor.sourceId,
    ],
  };
}

function pageWhere(filters: AdminAttentionFilters, cursor: CursorPayload | null) {
  const filter = filterClause(filters);
  const cursorPart = cursorClause(cursor);
  const clauses = [
    filter.sql.replace(/^WHERE\s+/, ""),
    cursorPart.sql,
  ].filter(Boolean);
  return {
    sql: clauses.length ? `WHERE ${clauses.map((clause) => `(${clause})`).join(" AND ")}` : "",
    bindings: [...filter.bindings, ...cursorPart.bindings],
  };
}

const ATTENTION_ORDER_SQL = `ORDER BY
  activeRank ASC,
  CASE WHEN activeRank=0 THEN priorityRank ELSE 0 END ASC,
  CASE WHEN activeRank=0 THEN relevantAt END ASC,
  CASE WHEN activeRank=1 THEN relevantAt END DESC,
  sourceType ASC,
  sourceId ASC`;

function sourcePageQuery(
  source: AdminAttentionQueueSourceType,
  filters: AdminAttentionFilters,
  cursor: CursorPayload | null,
) {
  const where = pageWhere(filters, cursor);
  return {
    sql: `${paramsCte()}, source_rows AS (${ATTENTION_SOURCE_SELECTS[source]})
      SELECT sourceType,sourceId,activeRank,attentionState,priority,priorityRank,relevantAt,payload
      FROM source_rows base
      LEFT JOIN admin_attention_ack ack ON ack.source_type=base.sourceType AND ack.source_id=base.sourceId
      ${where.sql}
      ${ATTENTION_ORDER_SQL}
      LIMIT ?`,
    bindings: where.bindings,
  };
}

function compareAttentionRows(left: AttentionGenericRow, right: AttentionGenericRow) {
  if (left.activeRank !== right.activeRank) return left.activeRank - right.activeRank;
  if (left.activeRank === 0 && left.priorityRank !== right.priorityRank) return left.priorityRank - right.priorityRank;
  if (left.relevantAt !== right.relevantAt) {
    if (left.activeRank === 0) return left.relevantAt < right.relevantAt ? -1 : 1;
    return left.relevantAt > right.relevantAt ? -1 : 1;
  }
  if (left.sourceType !== right.sourceType) return left.sourceType < right.sourceType ? -1 : 1;
  if (left.sourceId !== right.sourceId) return left.sourceId < right.sourceId ? -1 : 1;
  return 0;
}

function mapGenericRow(row: AttentionGenericRow, now: Date): AdminAttentionItem {
  const payload = JSON.parse(row.payload) as unknown;
  switch (row.sourceType) {
    case "MODERATION_SUBMISSION": return mapModerationAttention(payload as ModerationAttentionRow, now)!;
    case "PROFILE_REVIEW_MODERATION": return mapProfileReviewAttention(payload as ProfileReviewAttentionRow, now);
    case "NEWS_TIP": return mapNewsTipAttention(payload as NewsTipAttentionRow, now);
    case "DIRECTORY_INQUIRY": return mapDirectoryInquiryAttention(payload as DirectoryInquiryAttentionRow, now);
    case "ARTICLE_AUTHORIZATION": return mapArticleAuthorizationAttention(payload as ArticleAuthorizationAttentionRow, now);
    case "ARTICLE_FEEDBACK": return mapArticleFeedbackAttention(payload as ArticleFeedbackAttentionRow, now);
    case "ADOPTION_STALE": return mapAdoptionStaleAttention(payload as AdoptionStaleAttentionRow, now);
    case "HELP_SOURCE_REVIEW": return mapHelpSourceReviewAttention(payload as HelpSourceReviewAttentionRow, now);
    case "AUTOMATION_ACTION": return mapAutomationActionAttention(payload as AutomationActionAttentionRow, now);
    case "PARTNER_CLAIM_REVIEW": return mapPartnerClaimAttention(payload as PartnerClaimAttentionRow, now);
    case "PARTNER_PROFILE_CHANGE_REVIEW": return mapPartnerProfileChangeAttention(payload as PartnerProfileChangeAttentionRow, now);
    case "PARTNER_NEW_PROFILE_REVIEW": return mapPartnerNewProfileAttention(payload as PartnerNewProfileAttentionRow, now);
    case "PARTNER_EVENT_REVIEW": return mapPartnerEventAttention(payload as PartnerEventAttentionRow, now);
    case "PARTNER_VERIFICATION_REVIEW": return mapPartnerVerificationAttention(payload as PartnerVerificationAttentionRow, now);
    case "PARTNER_COMMERCIAL_LEAD": return mapPartnerCommercialAttention(payload as PartnerCommercialAttentionRow, now);
    case "PARTNER_COMMERCIAL_AGREEMENT": return mapPartnerCommercialAgreementAttention(payload as PartnerCommercialAgreementAttentionRow, now);
    case "GEO_LOCATION_ISSUE": return mapGeoLocationAttention(payload as GeoLocationAttentionRow, now);
  }
}

function emptyPageSummary(bySource: Record<AdminAttentionQueueSourceType, number | null>): AdminAttentionPageSummary {
  return {
    total: 0,
    active: Object.values(bySource).reduce((sum, value) => sum + (value ?? 0), 0),
    unread: 0,
    snoozed: 0,
    history: 0,
    byState: { NEW: 0, IN_PROGRESS: 0, RESOLVED: 0, DISMISSED: 0 },
    byPriority: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    bySource,
  };
}

export async function loadExactAdminAttentionSummary(database?: AdminAttentionD1Database, now = new Date()): Promise<AdminAttentionExactSummary> {
  const db = requireD1Binding(database);
  const sourceAvailability = await probeSourcesSummary(db, now);
  const bySource = sourceCounts(sourceAvailability);
  return {
    active: Object.values(bySource).reduce((sum, value) => sum + (value ?? 0), 0),
    bySource,
    availability: summaryAvailability(sourceAvailability),
    unavailableSources: sourceAvailability
      .filter((source) => source.state === "UNAVAILABLE")
      .map((source) => source.sourceType),
  };
}

export async function loadAdminAttentionPage(
  options: {
    filters?: AdminAttentionFilters;
    cursor?: string;
    pageSize?: number;
  } = {},
  database?: AdminAttentionD1Database,
  now = new Date(),
): Promise<AdminAttentionPage> {
  const db = requireD1Binding(database);
  const filters = options.filters ?? { sourceType: "all", priority: "all", view: "unread" };
  const pageSize = Math.max(1, Math.min(ADMIN_ATTENTION_MAX_PAGE_SIZE, Math.trunc(options.pageSize ?? ADMIN_ATTENTION_PAGE_SIZE)));
  const requestedCursor = options.cursor?.trim() || "";
  const cursor = decodeAdminAttentionCursor(requestedCursor || undefined, filters);
  const invalidCursor = Boolean(requestedCursor) && !cursor;
  const currentCursor = invalidCursor ? null : cursor;

  let snapshots = await probeSourcesGrouped(db, now);
  let sourceAvailability = publicSourceAvailability(snapshots);

  if (!sourceAvailability.some((source) => source.state !== "UNAVAILABLE")) {
    const bySource = sourceCounts(sourceAvailability);
    return {
      items: [],
      summary: emptyPageSummary(bySource),
      resultCount: 0,
      availability: "UNAVAILABLE",
      sourceAvailability,
      pagination: { pageSize, nextCursor: null, invalidCursor },
    };
  }

  // Snapshot counts already use the exact same view/priority criteria as
  // the page query. A source with zero matching items cannot contribute rows,
  // so avoid an expensive page SELECT for it. Keep every snapshot for exact
  // totals, availability diagnostics and page counters.
  const candidates = snapshots.filter(
    (source) => source.state !== "UNAVAILABLE"
      && snapshotMatchesSource(source, filters)
      && filteredSnapshotCount(source, filters) > 0,
  );
  const bindings = timeBindings(now);
  const pageResults = await Promise.all(candidates.map(async (source) => {
    const query = sourcePageQuery(source.sourceType, filters, currentCursor);
    try {
      const result = await db.prepare(query.sql)
        .bind(...bindings, ...query.bindings, pageSize + 1)
        .all<AttentionGenericRow>();
      return { sourceType: source.sourceType, rows: result.results, failed: false as const };
    } catch (error) {
      safeLogSourceFailure(source.sourceType, "page", error);
      return { sourceType: source.sourceType, rows: [] as AttentionGenericRow[], failed: true as const };
    }
  }));

  const failedSources = new Set(
    pageResults.filter((result) => result.failed).map((result) => result.sourceType),
  );
  if (failedSources.size) {
    snapshots = snapshots.map((snapshot) => failedSources.has(snapshot.sourceType)
      ? unavailableSnapshot(snapshot.sourceType)
      : snapshot);
    sourceAvailability = publicSourceAvailability(snapshots);
  }

  const bySource = sourceCounts(sourceAvailability);
  const summary = summarizeSnapshots(snapshots, sourceAvailability);
  const overallAvailability = summaryAvailability(sourceAvailability);
  const resultCount = snapshots
    .filter((snapshot) => snapshotMatchesSource(snapshot, filters))
    .reduce((sum, snapshot) => sum + filteredSnapshotCount(snapshot, filters), 0);

  const rows = pageResults
    .filter((result) => !result.failed)
    .flatMap((result) => result.rows)
    .sort(compareAttentionRows);
  const visibleRows = rows.slice(0, pageSize);
  const items = visibleRows.map((row) => mapGenericRow(row, now));
  // Read/snooze is user-facing inbox state, NOT canonical domain resolution.
  // Attach it only to the visible page; source probes remain exact domain counts.
  if (items.length) {
    const predicates = items.map(() => "(source_type=? AND source_id=?)").join(" OR ");
    const params = items.flatMap((item) => [item.sourceType, item.sourceId]);
    try {
      const response = await db.prepare(
        "SELECT source_type,source_id,relevant_at,read_at,snoozed_until FROM admin_attention_ack WHERE " + predicates,
      ).bind(...params).all<{ source_type: string; source_id: string; relevant_at: string; read_at: string | null; snoozed_until: string | null }>();
      const acknowledgements = new Map((response.results ?? []).map((entry) => [entry.source_type + ':' + entry.source_id, entry]));
      for (const item of items) {
        const ack = acknowledgements.get(item.sourceType + ':' + item.sourceId);
        if (!ack || ack.relevant_at !== item.relevantAt) continue;
        item.readAt = ack.read_at;
        item.snoozedUntil = ack.snoozed_until && Date.parse(ack.snoozed_until) > now.getTime() ? ack.snoozed_until : null;
      }
    } catch {
      // This is a supplementary overlay. Never hide the canonical queue.
    }
  }
  const nextCursor = rows.length > pageSize && visibleRows.length
    ? encodeAdminAttentionCursor(visibleRows[visibleRows.length - 1], filters)
    : null;
  const availability: AdminAttentionAvailability = overallAvailability === "UNAVAILABLE"
    ? "UNAVAILABLE"
    : overallAvailability === "PARTIAL"
      ? "PARTIAL"
      : resultCount === 0 ? "EMPTY" : "OK";

  return {
    items,
    summary: { ...summary, bySource },
    resultCount,
    availability,
    sourceAvailability,
    pagination: { pageSize, nextCursor, invalidCursor },
  };
}
