import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesArticleEditorialShadowPair,
  observeArticleEditorialShadow,
  parseArticleEditorialShadowPair,
  resolveMappedArticleEditorialPair,
} from "../lib/notion-article-editorial-shadow.ts";

const remoteId = "f2222222-2222-4222-8222-222222222222";
const sourceId = "e2222222-2222-4222-8222-222222222222";
const rich = value => ({ type: "rich_text", rich_text: [{ type: "text", plain_text: value }] });
const candidate = () => ({
  pair: parseArticleEditorialShadowPair(`123:${remoteId}`), dataSourceId: sourceId,
  page: {
    id: remoteId, parent: { type: "data_source_id", data_source_id: sourceId },
    properties: {
      "Psipedia ID": rich("123"), "Slug": rich("clanok"),
      "Stav": { type: "select", select: { name: "Draft" } },
      "Dátum publikácie": { type: "date", date: null },
      "URL Psipedia": { type: "url", url: null },
    },
  },
  article: { id: 123, status: "draft", publishedAt: null, slug: "clanok", excerpt: "Admin editorial text" },
  mapping: { article_id: 123, notion_page_id: remoteId },
});

test("one well-formed optional article/Notion pair activates candidate checking", () => {
  assert.deepEqual(parseArticleEditorialShadowPair(`123:${remoteId.toUpperCase()}`),
    { articleId: 123, notionPageId: remoteId.replaceAll("-", "") });
  for (const value of ["", "123", `0:${remoteId}`, `001:${remoteId}`, `9007199254740992:${remoteId}`, `123:${remoteId}:other`, "123:first-copy:123", undefined]) {
    assert.equal(parseArticleEditorialShadowPair(value), null);
  }
  assert.equal(matchesArticleEditorialShadowPair(candidate()), true);
});

test("outbound shadow denies missing, mismatched, archived, published, and unapproved identities", () => {
  const modifications = [
    x => { x.pair = null; }, x => { x.mapping.article_id = 124; }, x => { x.mapping.notion_page_id = "first-copy:123"; },
    x => { x.page.archived = true; }, x => { x.page.in_trash = true; },
    x => { x.page.parent.data_source_id = remoteId; }, x => { x.page.parent.type = "database_id"; },
    x => { x.article.status = "published"; }, x => { x.article.publishedAt = "2026-02-01"; },
    x => { delete x.article.publishedAt; }, x => { x.page.properties["Psipedia ID"] = rich("124"); },
    x => { x.page.properties.Slug = rich("iny-clanok"); },
    x => { x.page.properties["Dátum publikácie"].date = { start: "2026-02-01" }; },
    x => { x.page.properties["URL Psipedia"].url = "https://psipedia.sk/clanky/clanok"; },
    x => { delete x.page.properties["Dátum publikácie"]; },
    x => { x.page.properties.Stav.select.name = "Ready"; },
    x => { x.page.properties.Stav.select.name = "Publikované"; },
  ];
  for (const edit of modifications) {
    const input = candidate();
    edit(input);
    assert.equal(matchesArticleEditorialShadowPair(input), false, String(edit));
  }
  const opted = candidate();
  opted.page.properties.Stav.select.name = "Ready";
  opted.page.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: true };
  assert.equal(matchesArticleEditorialShadowPair(opted), true);
});

test("the existing mapping resolves exact identities without granting lifecycle or write authority", () => {
  const input = candidate();
  const expected = { articleId: 123, notionPageId: remoteId.replaceAll("-", "") };
  for (const status of ["draft", "scheduled", "published"]) {
    input.article.status = status;
    assert.deepEqual(resolveMappedArticleEditorialPair(input), expected);
    assert.equal(matchesArticleEditorialShadowPair(input), status === "draft");
  }
  for (const change of [
    x => { x.mapping.notion_page_id = "first-copy:123"; },
    x => { x.mapping.article_id = 124; },
    x => { x.page.in_trash = true; },
    x => { x.page.parent.data_source_id = remoteId; },
    x => { x.page.properties["Psipedia ID"] = rich("124"); },
    x => { x.page.properties.Slug = rich("druhy-clanok"); },
  ]) {
    const changed = candidate();
    change(changed);
    assert.equal(resolveMappedArticleEditorialPair(changed), null);
  }
});

test("shadow reports only group classifications and never invents receipt baselines", async () => {
  const input = candidate();
  input.page.properties.Perex = rich("Notion editorial text");
  const result = await observeArticleEditorialShadow({ article: input.article, page: input.page, agreed: undefined, direction: "admin-to-notion" });
  assert.ok(result.review.some(item => item.group === "excerpt" && item.reason === "BASELINE_REQUIRED"));
  assert.ok(result.review.some(item => item.group === "body" && item.reason === "INCOMPLETE_OBSERVATION"));
  assert.ok(result.review.some(item => item.group === "hero" && item.reason === "INCOMPLETE_OBSERVATION"));
  assert.deepEqual(result.toAdmin, []);
  assert.deepEqual(result.toNotion, []);
  assert.doesNotMatch(JSON.stringify(result), /Admin editorial text|Notion editorial text/);
});
