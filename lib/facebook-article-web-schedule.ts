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

export function articleDraftWebsiteScheduleQuery(
  id: number, version: string, websiteAt: string, updatedAt: string, editor: string,
) {
  return {
    sql: `UPDATE managed_articles
      SET status='scheduled', published_at=?, updated_at=?, updated_by=?
      WHERE id=? AND status='draft' AND published_at IS NULL AND updated_at=?
        AND ${articleDraftReviewAllowsSchedule}
      RETURNING id`,
    bindings: [websiteAt, updatedAt, editor, id, version] as const,
  };
}
