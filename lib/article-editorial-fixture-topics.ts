import { projectAdminArticleEditorialValues } from "./article-editorial-projection.ts";

export type FixtureArticleTopicRef = { id: number; label: string; isActive: true };
type TopicGuard = { notionPageId: string; contentHash: string; updatedAt: string; previous: readonly FixtureArticleTopicRef[]; lifecycle?: import("./article-editorial-receipt-cas.ts").EditorialLifecycleWitness; };

export async function readFixtureArticleTopics(database: D1Database, articleId: number) {
  // Unlike the public inner join, keep a broken assignment visible.
  const result = await database.prepare(`
    SELECT a.topic_id AS id, t.label, t.is_active FROM article_topic_assignments a
    LEFT JOIN article_topics t ON t.id = a.topic_id WHERE a.article_id = ? ORDER BY a.topic_id
  `).bind(articleId).all<{ id: number; label: string | null; is_active: unknown }>();
  if (!result.success) throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_ADMIN_UNVERIFIED");
  const values = result.results.map(row => ({ id: row.id, label: row.label, isActive: row.is_active === 1 }));
  if (!Array.isArray(projectAdminArticleEditorialValues({ topics: values }).topics))
    throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_ADMIN_UNVERIFIED");
  return values as FixtureArticleTopicRef[];
}

function topicRowsJson(values: readonly FixtureArticleTopicRef[]) {
  if (!Array.isArray(projectAdminArticleEditorialValues({ topics: values }).topics))
    throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_INVALID");
  return JSON.stringify([...values].sort((a, b) => a.id - b.id).map(topic => [topic.id, topic.label, 1]));
}

/** D1 batch is transactional. A one-off marker is written only by a successful
 * CAS and is required by every relation mutation. It is restored in the same
 * transaction; a CAS that matched no rows never authorizes delete/insert. */
export async function replaceFixtureArticleTopics(args: {
  database: D1Database; articleId: number; editor: string; guard: TopicGuard;
  desired: readonly FixtureArticleTopicRef[];
}) {
  const { database, articleId, editor, guard, desired } = args;
  const previousJson = topicRowsJson(guard.previous), desiredJson = topicRowsJson(desired);
  const desiredIds = JSON.stringify(desired.map(topic => topic.id));
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  const marker = `article-topic-fixture:${crypto.randomUUID()}`;
  const applied = await database.batch([
    database.prepare(`
      UPDATE managed_articles SET updated_at = ?1, updated_by = ?2
      WHERE id = ?3 AND updated_at = ?4 AND status = ?10 AND published_at IS ?11
        AND EXISTS (SELECT 1 FROM article_notion_sync
          WHERE article_id = ?3 AND notion_page_id = ?5 AND content_hash = ?6)
        AND NOT EXISTS (SELECT 1 FROM article_notion_editorial_outbox WHERE article_id = ?3 OR notion_page_id = ?5)
        AND (SELECT json_group_array(json_array(id, label, active)) FROM (
          SELECT a.topic_id AS id, t.label, t.is_active AS active
          FROM article_topic_assignments a LEFT JOIN article_topics t ON t.id = a.topic_id
          WHERE a.article_id = ?3 ORDER BY a.topic_id
        )) = ?7
        AND (SELECT json_group_array(json_array(id, label, active)) FROM (
          SELECT id, label, is_active AS active FROM article_topics
          WHERE id IN (SELECT value FROM json_each(?8)) ORDER BY id
        )) = ?9
    `).bind(updatedAt, marker, articleId, guard.updatedAt, guard.notionPageId, guard.contentHash, previousJson, desiredIds, desiredJson, guard.lifecycle?.status ?? "draft", guard.lifecycle?.publishedAt ?? null),
    database.prepare(`
      DELETE FROM article_topic_assignments
      WHERE article_id = ?1 AND topic_id NOT IN (SELECT value FROM json_each(?2))
        AND EXISTS (SELECT 1 FROM managed_articles WHERE id = ?1 AND updated_by = ?3 AND updated_at = ?4)
    `).bind(articleId, desiredIds, marker, updatedAt),
    database.prepare(`
      INSERT INTO article_topic_assignments (article_id, topic_id, created_at)
      SELECT ?1, n.value, ?4 FROM json_each(?2) n
      WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id = ?1 AND updated_by = ?3 AND updated_at = ?4)
        AND NOT EXISTS (SELECT 1 FROM article_topic_assignments WHERE article_id = ?1 AND topic_id = n.value)
    `).bind(articleId, desiredIds, marker, updatedAt),
    database.prepare(`
      UPDATE managed_articles SET updated_by = ?1 WHERE id = ?2 AND updated_by = ?3 AND updated_at = ?4
    `).bind(editor, articleId, marker, updatedAt),
  ]);
  if (applied.length !== 4 || applied.some(result => !result.success) ||
      applied[0]?.meta.changes !== 1 || applied[3]?.meta.changes !== 1)
    throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_WRITE_CONFLICT");
  return updatedAt;
}
