import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register, stripTypeScriptTypes } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import * as plan from "../lib/article-editorial-sync-plan.ts";
import * as projection from "../lib/article-editorial-projection.ts";
import * as shadow from "../lib/notion-article-editorial-shadow.ts";
register(new URL("./admin-events-loader.mjs", import.meta.url));
const receipt = await import("../lib/article-editorial-receipt-cas.ts");
const { decodeArticleSeoReceipt } = await import("../lib/notion-article-seo-receipt.ts");
const bodyProof = await import("../lib/article-editorial-shadow-media.ts");
const editorial = await import("../lib/editorial-content.ts");
const blockCodec = await import("../lib/article-blocks.ts");
const publicGuard = await import("../lib/public-editorial-guard.ts");


const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const id = 123;
const pageId = "f2222222-2222-4222-8222-222222222222";
const dataSource = "f3333333-3333-4333-8333-333333333333";
const revision = "2026-12-09T14:00:00.001Z";
const pair = { articleId: id, notionPageId: pageId.replaceAll("-", "") };
const rich = value => ({ type: "rich_text", rich_text: value ? [{ type: "text", plain_text: value }] : [] });

const notionBlock = (id, type, value, annotations) => ({ id, type, has_children: false, [type]: {
  rich_text: [{ type: "text", plain_text: value, text: { content: value }, ...(annotations ? { annotations } : {}) }],
} });
const draftBody = [
  notionBlock("intro", "paragraph", "Nový úvod článku"),
  notionBlock("h2", "heading_2", "Podnadpis článku"),
  notionBlock("p", "paragraph", "Nový odsek článku"),
];
const oldBody = { intro: "Pôvodný úvod článku", introRichText: null, blocks: [{ id: "p0", type: "text", content: "Pôvodný odsek" }] };

async function setup({ expected = "Notion SEO", d1Title = "Old SEO", race = "", body = false, remoteBody = draftBody } = {}) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE managed_articles (
    id INTEGER PRIMARY KEY, slug TEXT, status TEXT, published_at TEXT, updated_at TEXT, updated_by TEXT,
    seo_title TEXT, meta_description TEXT, canonical_url TEXT, blocks_json TEXT, image_key TEXT, intro TEXT, intro_rich_text_json TEXT
  );
  CREATE TABLE relations (article_id INTEGER, breed_id INTEGER);
  INSERT INTO relations VALUES (123, 32);
  `);
  sql.exec(read("drizzle/0044_notion_article_sync.sql"));
  sql.exec(read("drizzle/0138_article_editorial_outbox.sql"));
  sql.prepare("INSERT INTO managed_articles VALUES (?, 'draft', 'draft', NULL, ?, 'original', ?, 'other SEO', 'https://psipedia.sk/original', 'blocks', 'image', NULL, NULL)").run(id, revision, d1Title);
  if (body) sql.prepare("UPDATE managed_articles SET intro=?, blocks_json=?").run(oldBody.intro, JSON.stringify(oldBody.blocks));
  const old = await projection.digestArticleEditorialValues({ seoTitle: d1Title || null,
    ...(body ? projection.projectAdminArticleEditorialValues({}, { body: bodyProof.projectAdminShadowBody(oldBody) }) : {}),
  });
  const sha = "a".repeat(64);
  const hash = "seo2:" + JSON.stringify({ hash: sha, seo: {}, agreedEditorial: old });
  sql.prepare("INSERT INTO article_notion_sync VALUES (?, ?, 'notion-clock', ?, 'ack', 'created', 'row-clock')").run(pageId, id, hash);
  const notionPage = { id: pageId, last_edited_time: "remote-revision", parent: { type: "data_source_id", data_source_id: dataSource },
    properties: { "Psipedia ID": rich(String(id)), Slug: rich("draft"), Stav: { type: "select", select: { name: "Draft" } },
      "Dátum publikácie": { type: "date", date: null }, "URL Psipedia": { type: "url", url: null }, "SEO title": rich(expected) } };
  const writes = [];
  const db = { prepare(query) {
    return { bind(...args) {
      const statement = sql.prepare(query);
      const params = query.includes("?1") ? [Object.fromEntries(args.map((a, i) => ["?" + (i + 1), a]))] : args;
      return {
        async first() { return statement.get(...params) ?? null; },
        async run() {
          if (query.includes("UPDATE managed_articles")) {
            if (race === "mapping") sql.exec("UPDATE article_notion_sync SET content_hash='different'");
            if (race === "admin-version") sql.exec("UPDATE managed_articles SET updated_at='other-editor'");
            if (race === "outbox") sql.prepare("INSERT INTO article_notion_editorial_outbox VALUES (?, ?, ?, ?, '{}', NULL, NULL, 'created', 'updated')").run(pageId, id, revision, hash);
            if (race === "published") sql.exec("UPDATE managed_articles SET published_at='now'");
          }
          const result = statement.run(...params);
          writes.push([query, Number(result.changes)]);
          if (race === "readback" && query.includes("UPDATE managed_articles")) sql.exec(body
            ? "UPDATE managed_articles SET intro='Interleaved edit', intro_rich_text_json=NULL"
            : "UPDATE managed_articles SET seo_title='interleaved'");
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
    } };
  } };
  const row = () => sql.prepare("SELECT * FROM managed_articles").get();
  const mapping = () => sql.prepare("SELECT * FROM article_notion_sync").get();
  const getManagedArticleById = async () => ({ id, slug: row().slug, status: row().status,
    publishedAt: row().published_at, updatedAt: row().updated_at, seo: { title: row().seo_title || undefined } });
  // Load the real store entry and scoped SQL branch, while the unrelated
  // legacy full-save branch has no injected dependencies and cannot run.
  const store = read("lib/article-store.ts");
  const take = (source, begin, end) => source.slice(source.indexOf(begin), source.indexOf(end, source.indexOf(begin)));
  const replaceImports = source => source.replace(/await import\("([^"]+)"\)/g, 'deps["$1"]');
  const deps = { "./article-editorial-shadow-media.ts": bodyProof, "./article-editorial-projection.ts": projection };
  const normalize = take(store, "function normalizeArticleSeoTitle(", "async function normalizeInput(");
  const section = replaceImports(normalize + take(store, "async function updateManagedArticleFixtureSeoTitle(", "\n/**\n * Calendar-only scheduling adapter"))
    .replace("export async function updateManagedArticle", "async function updateManagedArticle");
  const normalizeArgs = { ...editorial, ...blockCodec, hasCompletePublicPhotoCredit: publicGuard.hasCompletePublicPhotoCredit };
  const updateManagedArticle = new Function("requireD1Binding", "ensureArticleStore", "ArticleUpdateConflictError",
    "deps", ...Object.keys(normalizeArgs), stripTypeScriptTypes(section) + "\nreturn updateManagedArticle;")(
    () => db, async () => {}, class extends Error { constructor() { super("CAS_CONFLICT"); } }, deps, ...Object.values(normalizeArgs));
  const source = read("lib/notion-article-sync.ts");
  const converter = [
    take(source, "function normalizeText(", "function propertyRecord("),
    take(source, "function blockPayload(", "type NotionArticlePlacement"),
    take(source, "function isStartHeading(", "function estimateReadingMinutes("),
    take(source, "async function getBlockChildren(", "function notionTextValue("),
  ].join("\n");
  const inbound = source.slice(source.indexOf("type InboundEditorialFixture"), source.indexOf("  if (bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR)", source.indexOf("type InboundEditorialFixture")))
    .replace(/await import\("([^"]+)"\)/g, "deps[\"$1\"]") + "throw Error('LEGACY_ENTRY');\n}";
  let requests = 0, blockReads = 0;
  const converterArgs = {
    isInternalArticleInstructionText: publicGuard.isInternalArticleInstructionText,
    isNotionOnlySocialDraftHeading: publicGuard.isNotionOnlySocialDraftHeading,
    isPhotoAttributionHeading: publicGuard.isPhotoAttributionHeading,
    isPrivateEditorialArticleHeading: publicGuard.isPrivateEditorialArticleHeading,
    ...editorial,
  };
  const sync = new Function("deps", "loadMapping", "getManagedArticleById", "notionRequest", "decodeArticleSeoReceipt",
    "updateManagedArticle", "SYNC_ACTOR", ...Object.keys(converterArgs),
    stripTypeScriptTypes(converter + inbound) + "\nreturn syncOneNotionPage;")({
    ...deps,
    "@/lib/notion-article-editorial-shadow": shadow,
    "./article-editorial-sync-plan.ts": plan,
    "./article-editorial-receipt-cas.ts": receipt,
  }, async () => mapping(), getManagedArticleById, async (_bindings, path) => {
    if (path.startsWith("/blocks/")) {
      assert.ok(body);
      if (race === "truncated") return { results: remoteBody, has_more: true, next_cursor: null };
      if (path.includes("start_cursor")) return { results: remoteBody.slice(1), has_more: false, next_cursor: null };
      blockReads++;
      const first = race === "body-preimage" && blockReads === 2 || race === "body-postimage" && blockReads === 3
        ? notionBlock("intro", "paragraph", "Iná zmena úvodu") : remoteBody[0];
      return { results: [first], has_more: true, next_cursor: "fixture-next" };
    }
    requests++;
    return race === "remote" && requests === 1 ? { ...notionPage, last_edited_time: "changed" } : notionPage;
  }, decodeArticleSeoReceipt, updateManagedArticle, "notion-sync@psipedia.sk", ...Object.values(converterArgs));
  return { row, mapping, writes, sql, sync: (fixture = { pair, group: body ? "body" : "seoTitle" }) =>
    sync(db, { NOTION_ARTICLES_DATA_SOURCE_ID: dataSource }, notionPage, undefined, undefined, fixture),
    legacy: () => sync(db, { NOTION_ARTICLES_DATA_SOURCE_ID: dataSource }, notionPage) };
}

test("actually transports SEO title, preserves independent fields and verifies the relevant receipt group", async () => {
  const f = await setup();
  const original = f.row();
  assert.equal(await f.sync(), "updated");
  const row = f.row();
  assert.equal(row.seo_title, "Notion SEO");
  for (const key of ["slug", "status", "published_at", "meta_description", "canonical_url", "blocks_json", "image_key"]) {
    assert.equal(row[key], original[key], key);
  }
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const expected = await projection.digestArticleEditorialValues({ seoTitle: "Notion SEO" });
  assert.deepEqual(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial, expected);
  assert.equal(await f.sync(), "unchanged");
  assert.equal(f.writes.length, 2);
});

test("clears the stored SEO title and independently reads back the empty cell", async () => {
  const f = await setup({ expected: "" });
  assert.equal(await f.sync(), "updated");
  assert.equal(f.row().seo_title, "");
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.seoTitle, null);
});

test("unselected, mismatched and normal legacy paths cannot write through the fixture branch", async () => {
  const f = await setup();
  await assert.rejects(f.sync({ pair, group: "hero" }), /GROUP_UNSUPPORTED/);
  await assert.rejects(f.sync({ pair: { ...pair, notionPageId: "a".repeat(32) }, group: "seoTitle" }), /IDENTITY_MISMATCH/);
  await assert.rejects(f.legacy(), /LEGACY_ENTRY/);
  assert.equal(f.writes.length, 0);
});

for (const race of ["mapping", "admin-version", "outbox", "published", "remote", "readback"]) {
  test("does not acknowledge stale or unverified state: " + race, async () => {
    const f = await setup({ race });
    await assert.rejects(f.sync(), /CAS_CONFLICT|NOTION_CHANGED|READBACK_UNVERIFIED/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
    if (race !== "readback") assert.equal(f.row().seo_title, "Old SEO");
  });
}


test("transports actual parsed paragraphs and heading through scoped Admin serialization", async () => {
  const f = await setup({ body: true });
  const original = f.row();
  assert.equal(await f.sync(), "updated");
  const row = f.row();
  assert.equal(row.intro, "Nový úvod článku");
  assert.equal(JSON.parse(row.intro_rich_text_json).content[0].content[0].text, row.intro);
  const blocks = JSON.parse(row.blocks_json);
  assert.deepEqual(blocks.map(b => b.type), ["h2", "text"]);
  assert.equal(blocks[1].richText.content[0].content[0].text, "Nový odsek článku");
  for (const key of ["slug", "status", "published_at", "seo_title", "meta_description", "canonical_url", "image_key"]) {
    assert.equal(row[key], original[key], key);
  }
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues({},
    { body: bodyProof.projectNotionShadowBody({ blocks: draftBody, complete: true }) }));
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.body, expected.body);
  assert.equal(await f.sync(), "unchanged");
  assert.equal(f.writes.length, 2);
});

for (const race of ["mapping", "admin-version", "outbox", "published", "body-preimage", "body-postimage", "readback", "truncated"]) {
  test("body transfer cannot acknowledge unsafe observations: " + race, async () => {
    const f = await setup({ body: true, race });
    await assert.rejects(f.sync(), /CAS_CONFLICT|PREIMAGE_CHANGED|READBACK_UNVERIFIED|BLOCK_READ_INCOMPLETE/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
    if (race !== "readback" && race !== "body-postimage") assert.equal(f.row().intro, oldBody.intro);
  });
}

test("unrepresented body structures and malformed persisted JSON fail before writing", async () => {
  for (const remoteBody of [
    [draftBody[0], notionBlock("bold", "paragraph", "Formátovaný odsek", { bold: true })],
    [draftBody[0], { id: "asset", type: "image", has_children: false, image: { type: "external", external: { url: "https://example.com/image.jpg" } } }],
  ]) {
    const f = await setup({ body: true, remoteBody });
    await assert.rejects(f.sync(), /BODY_NOTION_UNREPRESENTABLE/);
    assert.deepEqual(f.writes, []);
  }
  const f = await setup({ body: true });
  f.sql.exec("UPDATE managed_articles SET blocks_json='invalid json'");
  await assert.rejects(f.sync(), /BODY_ADMIN_UNREPRESENTABLE/);
  assert.deepEqual(f.writes, []);
});
