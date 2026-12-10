export const editorialBreedProperty = "Prepojené plemená";
export type EditorialBreedRef = { breedId: number; pageId: string };

function uuid(value: unknown): string | undefined {
  if (typeof value !== "string" ||
      !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value)) return;
  return value.toLowerCase().replaceAll("-", "");
}

function breedId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

// A Notion page only embeds up to 25 relation items. Fail closed near the unproven boundary.
export function readEditorialNotionBreedIds(value: unknown): string[] | undefined {
  const prop = record(value);
  if (prop?.type !== "relation" || prop.has_more === true || !Array.isArray(prop.relation) || prop.relation.length >= 25) return;
  const ids = prop.relation.map(item => uuid(record(item)?.id));
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) return;
  return (ids as string[]).sort();
}

export function readEditorialAdminBreedIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length >= 25 || !value.every(breedId) || new Set(value).size !== value.length) return;
  return [...value].sort((a,b) => a-b);
}

export async function proveEditorialBreedLinks(
  database: Pick<D1Database,"prepare">, activeSourceId: unknown,
  ref: { notionIds: readonly string[] } | { adminIds: readonly number[] },
): Promise<EditorialBreedRef[] | undefined> {
  const source = uuid(activeSourceId);
  if (!source) return;
  const remote = "notionIds" in ref;
  const ids = remote ? readEditorialNotionBreedIds({ type:"relation", relation:ref.notionIds.map(id => ({id})) })
    : readEditorialAdminBreedIds(ref.adminIds);
  if (!ids) return;
  if (!ids.length) return [];
  const found = await database.prepare(`
    SELECT m.breed_id, lower(replace(m.work_notion_page_id,'-','')) AS page_id
    FROM breed_notion_workcopy_links m JOIN managed_breeds b ON b.id = m.breed_id
    WHERE m.status = 'ACTIVE' AND lower(replace(m.work_data_source_id,'-','')) = ?1
      AND ${remote ? "lower(replace(m.work_notion_page_id,'-',''))" : "m.breed_id"} IN (SELECT value FROM json_each(?2))
    ORDER BY m.breed_id
  `).bind(source, JSON.stringify(ids)).all<{breed_id:number;page_id:string}>();
  if (!found.success || found.results.length !== ids.length) return;
  const result = found.results.map(row => ({ breedId:row.breed_id, pageId:row.page_id }));
  if (result.some(row => !breedId(row.breedId) || !uuid(row.pageId)) ||
      new Set(result.map(row => row.pageId)).size !== ids.length ||
      new Set(result.map(row => row.breedId)).size !== ids.length) return;
  return result;
}

export async function readEditorialBreedAssignments(database: Pick<D1Database,"prepare">, articleId: number) {
  const found = await database.prepare(
    "SELECT breed_id FROM breed_article_relations WHERE article_id = ? ORDER BY breed_id",
  ).bind(articleId).all<{breed_id:number}>();
  return found.success ? readEditorialAdminBreedIds(found.results.map(row => row.breed_id)) : undefined;
}

export type EditorialBreedWriteGuard = {
  sourceId: string; updatedAt: string; notionPageId: string; contentHash: string;
  previous: readonly EditorialBreedRef[]; desired: readonly EditorialBreedRef[];
  lifecycle?: import("./article-editorial-receipt-cas.ts").EditorialLifecycleWitness;
};

function stableRefs(value: readonly EditorialBreedRef[]): string | undefined {
  const ids = readEditorialAdminBreedIds(value.map(row => row.breedId));
  if (!ids || value.some(row => uuid(row.pageId) !== row.pageId) ||
      new Set(value.map(row => row.pageId)).size !== value.length) return;
  return JSON.stringify([...value].sort((a,b) => a.breedId - b.breedId).map(row => [row.breedId,row.pageId]));
}

export async function replaceFixtureArticleBreeds(
  database: D1Database, articleId: number, editor: string, guard: EditorialBreedWriteGuard,
) {
  const source = uuid(guard.sourceId), previous = stableRefs(guard.previous), desired = stableRefs(guard.desired);
  if (!source || previous === undefined || desired === undefined) throw Error("NOTION_ARTICLE_FIXTURE_BREED_MAPPING_INVALID");
  const desiredIds = JSON.stringify(guard.desired.map(row => row.breedId));
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  const marker = `article-breed-fixture:${crypto.randomUUID()}`;
  // Like topic assignments, relations are a set. Retain the unchanged join
  // rows and require a successful guarded article update in the same D1 batch.
  const result = await database.batch([
    database.prepare(`
      UPDATE managed_articles SET updated_at = ?1, updated_by = ?2
      WHERE id = ?3 AND updated_at = ?4 AND status = ?11 AND published_at IS ?12
        AND EXISTS (SELECT 1 FROM article_notion_sync
          WHERE article_id = ?3 AND notion_page_id = ?5 AND content_hash = ?6)
        AND NOT EXISTS (SELECT 1 FROM article_notion_editorial_outbox WHERE article_id = ?3 OR notion_page_id = ?5)
        AND (SELECT json_group_array(json_array(id, page)) FROM (
          SELECT a.breed_id AS id, lower(replace(m.work_notion_page_id,'-','')) AS page
          FROM breed_article_relations a
          LEFT JOIN managed_breeds b ON b.id = a.breed_id
          LEFT JOIN breed_notion_workcopy_links m ON m.breed_id = b.id AND m.status = 'ACTIVE'
            AND lower(replace(m.work_data_source_id,'-','')) = ?7
          WHERE a.article_id = ?3 ORDER BY a.breed_id
        )) = ?8
        AND (SELECT json_group_array(json_array(id, page)) FROM (
          SELECT b.id, lower(replace(m.work_notion_page_id,'-','')) AS page
          FROM managed_breeds b JOIN breed_notion_workcopy_links m ON m.breed_id = b.id
          WHERE m.status = 'ACTIVE' AND lower(replace(m.work_data_source_id,'-','')) = ?7
            AND b.id IN (SELECT value FROM json_each(?9)) ORDER BY b.id
        )) = ?10
    `).bind(updatedAt, marker, articleId, guard.updatedAt, guard.notionPageId, guard.contentHash, source, previous, desiredIds, desired, guard.lifecycle?.status ?? "draft", guard.lifecycle?.publishedAt ?? null),
    database.prepare(`
      DELETE FROM breed_article_relations
      WHERE article_id = ?1 AND breed_id NOT IN (SELECT value FROM json_each(?2))
        AND EXISTS (SELECT 1 FROM managed_articles WHERE id = ?1 AND updated_by = ?3 AND updated_at = ?4)
    `).bind(articleId, desiredIds, marker, updatedAt),
    database.prepare(`
      INSERT INTO breed_article_relations (article_id, breed_id, created_at, created_by)
      SELECT ?1, n.value, ?4, ?5 FROM json_each(?2) n
      WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id = ?1 AND updated_by = ?3 AND updated_at = ?4)
        AND NOT EXISTS (SELECT 1 FROM breed_article_relations WHERE article_id = ?1 AND breed_id = n.value)
    `).bind(articleId, desiredIds, marker, updatedAt, editor),
    database.prepare(`
      UPDATE managed_articles SET updated_by = ?1 WHERE id = ?2 AND updated_by = ?3 AND updated_at = ?4
    `).bind(editor, articleId, marker, updatedAt),
  ]);
  if (result.length !== 4 || result.some(row => !row.success) ||
      result[0]?.meta.changes !== 1 || result[3]?.meta.changes !== 1)
    throw Error("NOTION_ARTICLE_FIXTURE_BREEDS_WRITE_CONFLICT");
  return updatedAt;
}
