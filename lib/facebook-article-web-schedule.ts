import { facebookScheduleInstant, facebookWallTime } from "./facebook-image-post.ts";

export const WEBSITE_LEAD_TIME_MS = 5 * 60 * 1000;

export function facebookArticleScheduleTimes(date: string, time: string, repeatedHour?: string, now = Date.now()) {
  const facebookAt = facebookScheduleInstant(date, time, repeatedHour);
  const websiteAtMs = Date.parse(facebookAt) - WEBSITE_LEAD_TIME_MS;
  if (websiteAtMs <= now) {
    throw new Error("Čas Facebooku musí byť viac ako 5 minút v budúcnosti.");
  }
  const websiteAt = new Date(websiteAtMs).toISOString();
  return { facebookAt, websiteAt, websiteWall: facebookWallTime(websiteAt) };
}

// Apply at the same time as the draft revision check. A review created between
// preflight and the write must not permit the earlier draft to be scheduled.
export const articleDraftReviewAllowsSchedule = `(
  NOT EXISTS (SELECT 1 FROM article_authorizations ar WHERE ar.article_id = managed_articles.id)
  OR EXISTS (
    SELECT 1 FROM article_authorizations ar
    WHERE ar.article_id = managed_articles.id
      AND ar.id = (SELECT MAX(last.id) FROM article_authorizations last WHERE last.article_id = managed_articles.id)
      AND ar.status = 'approved'
      AND ar.article_version = managed_articles.updated_at
  )
)`;

const linkedDraftMatches = `id=? AND version=? AND article_id=?
  AND article_publication_required=1 AND status='draft' AND scheduled_at IS NULL
  AND deleted_at IS NULL AND approval_status='UNREVIEWED' AND image_key<>''
  AND NOT EXISTS (SELECT 1 FROM facebook_image_publish_attempts WHERE post_id=facebook_image_posts.id)
  AND COALESCE((SELECT enabled FROM facebook_image_publisher_settings WHERE id=1),0)=1`;

/** Run both statements in one D1 batch. The article requires the exact unapproved
 * linked draft, and the post requires the revision created by that article write. */
export function articleDraftFacebookScheduleQueries(input: {
  id: number; version: string; websiteAt: string; facebookAt: string; updatedAt: string; editor: string;
  postId: string; postVersion: number; caption: string;
}) {
  const {id, version, websiteAt, facebookAt, updatedAt, editor, postId, postVersion, caption}=input;
  return [
    {sql: `UPDATE managed_articles SET status='scheduled', published_at=?, updated_at=?, updated_by=?
       WHERE id=? AND status='draft' AND published_at IS NULL AND updated_at=?
         AND ${articleDraftReviewAllowsSchedule}
         AND EXISTS (SELECT 1 FROM facebook_image_posts WHERE ${linkedDraftMatches})
       RETURNING id`,
     bindings: [websiteAt,updatedAt,editor,id,version,postId,postVersion,id]},
    {sql: `UPDATE facebook_image_posts SET status='scheduled', scheduled_at=?, caption=?, article_include_link=1,
         approval_status='APPROVED', approved_at=?, approved_by=?, updated_at=?, updated_by=?, version=version+1
       WHERE ${linkedDraftMatches}
         AND EXISTS (SELECT 1 FROM managed_articles WHERE id=? AND updated_at=? AND updated_by=? AND status='scheduled' AND published_at=?)
       RETURNING id`,
     bindings: [facebookAt,caption,updatedAt,editor,updatedAt,editor,postId,postVersion,id,id,updatedAt,editor,websiteAt]},
  ];
}
