import {sql} from "drizzle-orm";
import {check,index,integer,sqliteTable,text,uniqueIndex} from "drizzle-orm/sqlite-core";
import {managedArticles} from "@/db/schema";
export const facebookImagePosts=sqliteTable("facebook_image_posts",{
  id:text("id").primaryKey().notNull(),title:text("title").notNull(),
  imageUrl:text("image_url").notNull().default(""),imageKey:text("image_key").notNull().default(""),caption:text("caption").notNull().default(""),
  scheduledAt:text("scheduled_at"),timeZone:text("time_zone").notNull().default("Europe/Bratislava"),status:text("status").notNull().default("draft"),version:integer("version").notNull().default(1),
  approvalStatus:text("approval_status").notNull().default("UNREVIEWED"),approvedAt:text("approved_at"),approvedBy:text("approved_by"),
  facebookPostId:text("facebook_post_id"),publishedAt:text("published_at"),notionPageId:text("notion_page_id"),syncHash:text("sync_hash"),
  createdAt:text("created_at").notNull(),updatedAt:text("updated_at").notNull(),createdBy:text("created_by").notNull(),updatedBy:text("updated_by").notNull(),
  // Additive 0131/0132 fields preserve the physical SQLite column order.
  deletedAt:text("deleted_at"),deletedBy:text("deleted_by"),
  directPublishConsent:integer("direct_publish_consent").notNull().default(0),
  directConsentAt:text("direct_consent_at"),directConsentBy:text("direct_consent_by"),
  // 0144 additions belong at the tail: ALTER TABLE appends physical D1 columns.
  articleId:integer("article_id").references(() => managedArticles.id, {onDelete:"set null"}),
  articleImageMode:text("article_image_mode").notNull().default("photo"),
  articleIncludeLink:integer("article_include_link").notNull().default(1),
  galleryKeysJson:text("gallery_keys_json").notNull().default("[]"),
},t=>[
  check("facebook_image_posts_status_check",sql`${t.status} IN ('draft','scheduled','published')`),
  check("facebook_image_posts_zone_check",sql`${t.timeZone}='Europe/Bratislava'`),check("facebook_image_posts_version_check",sql`${t.version}>=1`),
  check("facebook_image_posts_image_check",sql`(${t.imageUrl}='' AND ${t.imageKey}='') OR (${t.imageKey}<>'' AND ${t.imageUrl}='/media/' || ${t.imageKey})`),
  check("facebook_image_posts_schedule_check",sql`${t.status}<>'scheduled' OR (${t.scheduledAt} IS NOT NULL AND ${t.imageKey}<>'')`),
  index("facebook_image_posts_schedule_idx").on(t.status,t.scheduledAt,t.id),index("facebook_image_posts_updated_idx").on(t.updatedAt,t.id),
  uniqueIndex("facebook_image_posts_notion_idx").on(t.notionPageId).where(sql`${t.notionPageId} IS NOT NULL`),
  uniqueIndex("facebook_image_posts_article_idx").on(t.articleId).where(sql`${t.articleId} IS NOT NULL`),
]);

/** Optional V2 objects: migration 0130 is prepared until separately approved. */
export const facebookImagePublisherSettings=sqliteTable("facebook_image_publisher_settings",{
  id:integer("id").primaryKey().notNull(),
  enabled:integer("enabled").notNull().default(0),
  updatedAt:text("updated_at").notNull(),
  updatedBy:text("updated_by").notNull(),
},t=>[
  check("facebook_image_publisher_settings_singleton",sql`${t.id}=1`),
  check("facebook_image_publisher_settings_enabled",sql`${t.enabled} IN (0,1)`),
]);
export const facebookImagePublishAttempts=sqliteTable("facebook_image_publish_attempts",{
  postId:text("post_id").primaryKey().notNull().references(()=>facebookImagePosts.id,{onDelete:"restrict"}),
  snapshotVersion:integer("snapshot_version").notNull(),
  state:text("state").notNull().default("SENDING"),
  remoteId:text("remote_id"),
  startedAt:text("started_at").notNull(),
  completedAt:text("completed_at"),
  errorCode:text("error_code"),
  retryCount:integer("retry_count").notNull().default(0),
  retryNotBefore:text("retry_not_before"),
  outcomeKind:text("outcome_kind").notNull().default("UNKNOWN"),
},t=>[
  check("facebook_image_publish_attempts_snapshot_version",sql`${t.snapshotVersion}>=1`),
  check("facebook_image_publish_attempts_state",sql`${t.state} IN ('SENDING','PUBLISHED','UNCERTAIN')`),
  check("facebook_image_publish_attempts_remote_id",sql`(${t.state}='PUBLISHED' AND ${t.remoteId} IS NOT NULL AND ${t.completedAt} IS NOT NULL) OR (${t.state}<>'PUBLISHED' AND ${t.remoteId} IS NULL)`),
  check("facebook_image_publish_retry_count",sql`${t.retryCount} BETWEEN 0 AND 3`),
  check("facebook_image_publish_outcome_kind",sql`${t.outcomeKind} IN ('UNKNOWN','PROVEN_REJECTED','AMBIGUOUS','SUPERSEDED')`),
  index("facebook_image_publish_retry_idx").on(t.outcomeKind,t.retryNotBefore,t.postId),
  index("facebook_image_publish_attempts_state_idx").on(t.state,t.startedAt),
]);
