import * as articleEditorialShadow from "../lib/notion-article-editorial-shadow.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import {adminMediaIdentity} from "../lib/admin-media-library.ts";
import { isIsoDay } from "../lib/article-publication-dates.ts";

function rich(value) {
  return value ? [{ type: "text", plain_text: value, text: { content: value } }] : [];
}
function node(id, type, value) {
  return { id, type, has_children: false, [type]: { rich_text: rich(value) } };
}
function fingerprint(block) {
  const records = block[block.type]?.rich_text ?? [];
  return JSON.stringify({ type: block.type, value: records.map(x => x.plain_text ?? x.text?.content ?? "").join("") });
}
function setup({ enabled = true, inactiveAtRead = null } = {}) {
  const pageId = "f2222222-2222-4222-8222-222222222222";
  const notion = {
    id: pageId,
    parent: { type: "data_source_id", data_source_id: "synthetic-articles" },
    properties: {
      "Stav": { select: { name: "Ready" } },
      "Odoslať na Psipedia": { checkbox: true },
      "Psipedia ID": { rich_text: rich("123") },
      "Názov": { title: rich("Základný titul") },
      "Slug": { rich_text: rich("zakladny-titul") },
      "Kategória": { select: { name: "Výživa" } },
      "SEO title": { rich_text: rich("Old SEO") },
      "Meta description": { rich_text: rich("Toto je opis článku pre SEO výsledky.") },
      "Hlavné kľúčové slovo": { rich_text: rich("krmivo") },
      "Hlavný obrázok URL": { url: null },
      "Alt text obrázka": { rich_text: [] },
      "Zdroj obrázka": { url: null },
    },
  };
  const blocks = [
    node("intro", "paragraph", "Toto je veľmi dlhý úvod článku, ktorý obsahuje základné údaje."),
    node("heading-a", "heading_2", "Prvá kapitola"),
    node("paragraph-a", "paragraph", "Obsah prvej kapitoly."),
    node("heading-b", "heading_2", "Druhá kapitola"),
  ];
  const originalA = fingerprint(blocks[1]);
  const targetA = fingerprint(node("heading-a", "heading_2", "Upravená prvá kapitola"));
  const originalB = fingerprint(blocks[3]);
  const targetB = fingerprint(node("heading-b", "heading_2", "Upravená druhá kapitola"));
  const protectedPropertyNames = [
    "Psipedia ID", "Slug", "Kategória", "Typ obsahu",
    "Stav", "Odoslať na Psipedia", "Titulný obrázok",
  ];
  const plan = {
    pageGuard: JSON.stringify(protectedPropertyNames.map(name => [name, notion.properties[name] ?? null])),
    fullBlockOrder: blocks.map(block => block.id + ":" + block.type),
    blockSnapshots: blocks.map(block => ({ id: block.id, type: block.type, before: fingerprint(block) })),
    properties: { "SEO title": { rich_text: [{ type: "text", text: { content: "New SEO" } }] } },
    propertyBefore: { "SEO title": "Old SEO" },
    propertyAfter: { "SEO title": "New SEO" },
    blocks: [
      { id: "heading-a", type: "heading_2", before: originalA, after: targetA,
        payload: { heading_2: { rich_text: [{ type: "text", text: { content: "Upravená prvá kapitola" } }] } } },
      { id: "heading-b", type: "heading_2", before: originalB, after: targetB,
        payload: { heading_2: { rich_text: [{ type: "text", text: { content: "Upravená druhá kapitola" } }] } } },
    ],
  };
  const journal = {
    notion_page_id: pageId, article_id: 123, article_updated_at: "rev-100",
    base_content_hash: "baseline-hash", operations_json: JSON.stringify(plan),
  };
  const mapping = { notion_page_id: pageId, article_id: 123, content_hash: "baseline-hash", last_synced_at: "2026-12-10T10:01:00Z" };
  const article = {
    id: 123, status: "draft", updatedAt: "rev-100", updatedBy: "notion-sync@psipedia.sk",
    title: "Základný titul", slug: "zakladny-titul",
    intro: "Toto je veľmi dlhý úvod článku, ktorý obsahuje základné údaje.",
    blocks: [
      { id: "heading-a", type: "h2", text: "Upravená prvá kapitola" },
      { id: "paragraph-a", type: "text", content: "Obsah prvej kapitoly." },
      { id: "heading-b", type: "h2", text: "Upravená druhá kapitola" },
    ],
    seo: { title: "New SEO", description: "Toto je opis článku pre SEO výsledky.", focusKeyword: "krmivo" },
    image: null, imageAlt: null, imageCreditUrl: null,
  };
  const calls = [];
  let failSecond = true;
  let failFinalReceipt = false;
  let unsafeRemoteChange = false;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              calls.push(["sql-first", sql]);
              if (sql.includes("SELECT notion_page_id, article_id, content_hash")) return { ...mapping };
              if (sql.includes("SELECT article_id, content_hash, last_synced_at")) return { ...mapping };
              if (sql.includes("m.notion_page_id LIKE 'first-copy:%'")) return null;
              if (sql.includes("SELECT breed_id FROM breed_notion_")) return null;
              if (sql.includes("SELECT status, updated_at FROM managed_articles"))
                return { status: article.status, updated_at: article.updatedAt };
              if (sql.includes("SELECT * FROM article_notion_editorial_outbox")) return journal.deleted ? null : { ...journal };
              if (sql.includes("SELECT article_id FROM article_notion_editorial_outbox")) return journal.deleted ? null : { article_id: journal.article_id };
              throw Error("Unexpected SELECT: " + sql);
            },
            async run() {
              calls.push(["sql-run", sql]);
              if (sql.trimStart().startsWith("INSERT INTO article_notion_sync")) return { meta: { changes: 1 } };
              if (sql.startsWith("UPDATE article_notion_editorial_outbox SET lease_owner = ?")) {
                if (journal.deleted || (journal.lease_owner && journal.lease_until > args[5])) {
                  return { meta: { changes: 0 } };
                }
                journal.lease_owner = args[0];
                journal.lease_until = args[1];
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith("UPDATE article_notion_editorial_outbox SET lease_until = ?")) {
                if (journal.deleted || journal.lease_owner !== args[4] || journal.lease_until <= args[5]) {
                  return { meta: { changes: 0 } };
                }
                journal.lease_until = args[0];
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith("UPDATE article_notion_editorial_outbox SET lease_owner = NULL")) {
                if (!journal.deleted && journal.lease_owner === args[2]) {
                  journal.lease_owner = null; journal.lease_until = null;
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.startsWith("UPDATE article_notion_sync SET")) {
                mapping.content_hash = args[0];
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith("DELETE FROM article_notion_editorial_outbox")) {
                if (journal.lease_owner !== args[3]) return { meta: { changes: 0 } };
                journal.deleted = true; return { meta: { changes: 1 } };
              }
              throw Error("Unexpected DML: " + sql);
            },
          };
        },
        async first() {
          if (sql.includes("sqlite_master")) return null;
          throw Error("Unexpected SELECT: " + sql);
        },
      };
    },
  };
  let pageReads = 0;
  const fetchMock = async (endpoint, options = {}) => {
    const url = new URL(endpoint);
    const method = options.method ?? "GET";
    calls.push([method, url.pathname]);
    if (url.pathname === "/v1/data_sources/synthetic-articles/query" && method === "POST") {
      const { filter } = JSON.parse(options.body);
      return Response.json({ results: filter.or ? [structuredClone(notion)] : [], has_more: false });
    }
    if (url.pathname === "/v1/pages/" + pageId) {
      if (method === "GET") {
        pageReads++;
        if (inactiveAtRead?.read === pageReads) notion[inactiveAtRead.flag] = true;
        return Response.json(structuredClone(notion));
      }
      const props = JSON.parse(options.body).properties;
      if (failFinalReceipt && props["Sync stav"]?.select?.name === "Synchronizované") {
        return Response.json({ message: "synthetic acknowledgement failure" }, { status: 503 });
      }
      for (const [key, value] of Object.entries(props)) {
        const raw = { ...value };
        for (const type of ["title", "rich_text"]) {
          if (Array.isArray(raw[type])) {
            raw[type] = raw[type].map(x => ({
              ...x, plain_text: x.text?.content ?? x.plain_text ?? "",
            }));
          }
        }
        notion.properties[key] = raw;
      }
      return Response.json(structuredClone(notion));
    }
    if (url.pathname === "/v1/blocks/" + pageId + "/children") {
      return Response.json({ results: structuredClone(blocks), has_more: false });
    }
    if (url.pathname.startsWith("/v1/blocks/")) {
      const id = url.pathname.slice("/v1/blocks/".length);
      const block = blocks.find(x => x.id === id);
      if (!block) throw Error("Unknown block");
      if (method === "GET") {
        if (unsafeRemoteChange && id === "heading-b")
          block.heading_2.rich_text = rich("Nezávislá úprava v Notione");
        return Response.json(structuredClone(block));
      }
      if (id === "heading-b" && failSecond) {
        return Response.json({ message: "synthetic HTTP failure" }, { status: 503 });
      }
      const update = JSON.parse(options.body)[block.type];
      Object.assign(block[block.type], {
        ...update,
        rich_text: update.rich_text.map(x => ({
          ...x, plain_text: x.text?.content ?? x.plain_text ?? "",
        })),
      });
      return Response.json(structuredClone(block));
    }
    throw Error("Unexpected Notion route: " + url.pathname);
  };
  const bindings = {
    NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED: enabled ? "true" : "false",
    NOTION_ARTICLE_SYNC_ENABLED: "true", NOTION_API_TOKEN: "synthetic-token",
    NOTION_ARTICLES_DATA_SOURCE_ID: "synthetic-articles",
  };
  const planner = {
    buildNotionEditorialPlan({ remoteBlocks }) {
      assert.equal(remoteBlocks.length, 4);
      assert.equal(fingerprint(remoteBlocks[1]), targetA);
      assert.equal(fingerprint(remoteBlocks[3]), targetB);
      assert.equal(notion.properties["SEO title"].rich_text[0].text.content, "New SEO");
      return { properties: {}, blocks: [], propertyBefore: {}, propertyAfter: {} };
    },
    notionEditorialBlockShape: fingerprint,
    notionEditorialPropertyText(raw, type) {
      if (type === "url") return raw?.url ?? "";
      return (raw?.[type] ?? []).map(x => x.plain_text ?? x.text?.content ?? "").join("");
    },
  };
  return { db, article, calls, journal, mapping, bindings, notion, blocks,
    get failSecond() { return failSecond; },
    set failSecond(v) { failSecond = v; },
    set failFinalReceipt(v) { failFinalReceipt = v; },
    set unsafeRemoteChange(v) { unsafeRemoteChange = v; },
    planner, fetchMock };
}
async function loadWriter(h, overrides = {}, exportName = "writeBackDraftArticleContentToNotion", fixtureConsole = console) {
  const source = await readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source + "\nexport { notionArticlePageContentHash, convertBodyBlocks, syncInboundEditorialFixture };", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const dependencies = {
    "@/lib/notion-article-editorial-shadow": articleEditorialShadow,
    "./admin-media-library.ts": {adminMediaIdentity},
    "./article-similarity-review.ts": { findSimilarArticles: async () => { throw Error("Unexpected similarity scan during editorial retry"); }, strongArticleDuplicate: () => null },
    "./notion-discovery-cursor.ts": { rotateNotionDiscovery: async () => { throw Error("Unexpected discovery during editorial retry"); }, mergeNotionDiscovery: (a,b) => [...a,...b] },
    "./notion-selective-property-patch": {sameNotionProperty:()=>false},
    "./notion-article-seo-properties": {
      ARTICLE_NOTION_SEO_PROPERTIES: { ogImageUrl: { name: "OG obrázok" } },
      articleSeoFromNotion: () => ({
        seoTitle: "Old SEO", metaDescription: "Toto je opis článku pre SEO výsledky.",
        focusKeyword: "krmivo", canonicalUrl: "", noindex: false,
        ogTitle: "Old SEO", ogDescription: "", ogImageUrl: null, ogImageKey: null,
      }),
      articleSeoExplicitClears: () => new Set(),
      // This baseline mock has no SEO field edits; specialized fixtures override it.
      articleSeoSignedChangedFields: () => new Set(),
    },
    "./notion-article-seo-writeback": {
      articleSeoChangedFields: () => [],
      planArticleSeoWriteback: () => ({ changed: [], properties: {} }),
      verifyArticleSeoPatch: () => {},
    },
    "./notion-article-seo-receipt": {
      decodeArticleSeoReceipt: value => ({ hash: value, seo: null }),
      encodeArticleSeoReceipt: hash => hash,
    },
    "./admin-record-lifecycle": { notionPageMustSkipInboundSync: async () => false },
    "@/lib/article-effective-status": {
    effectiveArticleStatus(status, publishedAt, now = Date.now()) {
      if (status !== "scheduled" || !publishedAt) return status;
      const due = Date.parse(publishedAt);
      const clock = now instanceof Date ? now.getTime() : typeof now === "string" ? Date.parse(now) : now;
      return Number.isFinite(due) && Number.isFinite(clock) && due <= clock ? "published" : "scheduled";
    },
  },
    "@/lib/article-publication-dates": { isIsoDay },
    "@/lib/notion-field-authority": {readNotionFieldAuthorities:async()=>({})},
    "@/lib/notion-transfer-audit": {recordNotionTransfer:async()=>{}},
    "@/lib/article-store": {},
    "@/lib/article-blocks": {},
    "@/lib/public-editorial-guard": {
      hasCompletePublicPhotoCredit: () => false,
      isPhotoAttributionHeading: () => false,
      isPrivateEditorialArticleHeading: () => false,
      isNotionOnlySocialDraftHeading: () => false,
      isInternalArticleInstructionText: () => false,
      photoCreditFromNotionAttribution: () => "",
    },
    "@/lib/article-promo": {},
    "@/lib/notion-article-image-source": { notionArticleMainImageSource: () => ({ url: "", identity: "", fileIdentity: null, kind: "none" }) },
    "@/lib/notion-article-related-publication": { assertPublishedRelatedBlocks: async () => {} },
    "@/lib/editorial-content": {
      EDITORIAL_RICH_TEXT_VERSION: 1,
      sanitizeEditorialHref: (value) => String(value).startsWith("https://") ? value : "",
    },
    "@/lib/portal": {},
    "@/lib/article-subsection-taxonomy": {},
    "@/lib/notion-article-breed-placement": {
      isBreedArticlePlacementChange: () => false,
      isBreedArticleNotionChange: () => false,
      notionArticleBreedPlacement: () => null,
    },
    "@/config/public-site": { SITE_URL: "https://psipedia.sk" },
    "@/lib/notion-article-content-plan": h.planner,
    // The article module now uses the shared transport for retries. Keep
    // this behavioral test's mocked Notion HTTP state machine unchanged.
    "@/lib/notion-sync-shared": {
      notionRequest: async (_bindings, path, init = {}) => {
        const response = await h.fetchMock("https://api.notion.com/v1" + path, init);
        const body = await response.text();
        if (!response.ok) throw Error("Notion API " + response.status + ": " + body);
        return body ? JSON.parse(body) : {};
      },
    },
  };
  runInNewContext(compiled, {
    exports, module: { exports },
    require(name) {
      if (!(name in dependencies) && !(name in overrides)) throw Error("Unexpected import: " + name);
      return { ...dependencies[name], ...overrides[name] };
    },
    fetch: h.fetchMock, Response, Request, Headers, URL, URLSearchParams,
    TextEncoder, TextDecoder, crypto, Date, JSON, console: fixtureConsole,
  }, { timeout: 1500 });
  return exports[exportName];
}

for (const status of ["draft", "published"]) {
  test(`targeted Notion updates preserve unrelated fields on a ${status} article`, async () => {
    const h = setup();
    const pageId = h.notion.id;
    h.notion.parent = { type: "data_source_id", data_source_id: "synthetic-articles" };
    h.notion.properties.Stav.select.name = status === "published" ? "Publikované" : "Ready";
    h.notion.properties.Perex = { id: "opaque-perex", type: "rich_text", rich_text: rich("Samostatný redakčný perex článku.") };
    h.notion.properties["Meta description"].id = "opaque-seo";
    h.notion.properties["Prepojené plemená"] = {
      id: "opaque-breeds",
      relation: [{ id: "b2222222-2222-4222-8222-222222222222" }],
    };
    h.notion.properties["Zdroj obrázka"].url = "https://example.test/old-photo-source";
    const untouched = {
      takeaway: "Hlavná myšlienka uložená v Admine.",
      sources: [{ label: "Redakčný zdroj", url: "https://example.test/editorial-source" }],
      accent: "gold",
      imageCreditUrl: "https://example.test/verified-photo-source",
      imageAlt: "Titulná fotografia z Adminu",
      showUpdated: true,
    };
    const local = {
      ...h.article, ...untouched, status, category: "Výživa", portalSection: "starostlivost",
      portalSubpage: "vyziva", relatedBreedIds: [160],
      excerpt: "Pôvodný perex uložený v Admine.", image: "/original.webp", imageKey: "original.webp",
    };
    let stored = { ...local };
    const sweep = await loadWriter(h, {
      "./notion-article-seo-properties": {
        articleSeoFromNotion: (page) => ({
          metaDescription: page.properties["Meta description"].rich_text[0].plain_text,
        }),
        articleSeoSignedChangedFields: (_page, ids) =>
          new Set(ids.includes("opaque-seo") ? ["metaDescription"] : []),
      },
      "@/lib/article-store": {
        getManagedArticleById: async () => stored,
        updateManagedArticle: async (id, data) => {
          assert.equal(id, local.id);
          stored = { ...stored, ...data, seo: { description: data.metaDescription } };
          return stored;
        },
      },
      "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
    }, "runNotionArticleSyncSweep");
    const send = (property, eventType = "page.properties_updated") => sweep({
      database: h.db, bindings: { ...h.bindings, NOTION_ARTICLES_DATA_SOURCE_ID: "synthetic-articles" },
      targetPageId: pageId, eventType, changedPropertyIds: [property],
    });
    assert.equal((await send("opaque-perex")).updated, 1);
    assert.equal(stored.excerpt, "Samostatný redakčný perex článku.");
    const assertUntouched = () => {
      for (const [key, value] of Object.entries(untouched)) {
        assert.deepEqual(stored[key], value, key);
      }
    };
    assertUntouched();
    assert.equal(stored.seo.description, local.seo.description);
    h.notion.properties["Meta description"].rich_text = rich("Samostatný upravený opis pre SEO.");
    assert.equal((await send("opaque-seo")).updated, 1);
    assert.equal(stored.excerpt, "Samostatný redakčný perex článku.");
    assert.equal(stored.seo.description, "Samostatný upravený opis pre SEO.");
    assertUntouched();
    h.notion.properties["Kredit fotografie"] = {
      id: "opaque-credit", type: "rich_text", rich_text: rich("Autor doplnený v Notione"),
    };
    assert.equal((await send("opaque-credit")).updated, 1);
    assert.equal(stored.imageCredit, "Autor doplnený v Notione");
    assertUntouched();
    h.blocks[0].paragraph.rich_text = rich("Úvod článku má teraz úplne iný obsah ako publikovaný perex.");
    assert.equal((await send("", "page.content_updated")).updated, 1);
    assert.equal(stored.excerpt, "Samostatný redakčný perex článku.");
    assert.equal(stored.intro, "Úvod článku má teraz úplne iný obsah ako publikovaný perex.");
    assertUntouched();
    h.notion.properties.Perex.rich_text = rich("");
    assert.equal((await send("opaque-perex")).updated, 1);
    assert.equal(stored.excerpt, "");
    assert.equal(stored.imageKey, local.imageKey);
    assert.deepEqual(stored.relatedBreedIds, [160]);
    assert.equal(h.calls.some(([method, sql]) =>
      method === "sql-first" && sql.includes("FROM breed_notion_")), false);

    assert.equal((await send("opaque-breeds")).failed, 1);
    assert.deepEqual(stored.relatedBreedIds, [160]);
    h.notion.properties["Prepojené plemená"].relation = [{ id: "invalid-id" }];
    assert.equal((await send("opaque-breeds")).failed, 1);
    assert.deepEqual(stored.relatedBreedIds, [160]);
    h.notion.properties["Prepojené plemená"].relation = [];
    assert.equal((await send("opaque-breeds")).updated, 1);
    assert.deepEqual(Array.from(stored.relatedBreedIds), []);

    h.notion.properties["Popis fotografie"] = {
      id: "opaque-caption", type: "rich_text", rich_text: rich("Popis titulnej fotografie z Notionu"),
    };
    h.notion.properties["Dátum poslednej aktualizácie"] = {
      id: "opaque-date", type: "date", date: { start: "2026-12-03T23:30:00-03:00", end: null },
    };
    h.notion.properties["Zobraziť aktualizáciu"] = {
      id: "opaque-label", type: "checkbox", checkbox: true,
    };
    h.notion.properties["Zobraziť aktualizáciu"].checkbox = false;
    assert.equal((await send("opaque-label")).updated, 1);
    assert.equal(stored.showUpdated, false);
    h.notion.properties["Zobraziť aktualizáciu"].checkbox = true;
    const previousDate = stored.contentUpdatedAt;
    assert.equal((await send("opaque-caption")).updated, 1);
    assert.equal(stored.imageCaption, "Popis titulnej fotografie z Notionu");
    assert.equal(stored.contentUpdatedAt, previousDate);
    assert.equal(stored.showUpdated, false);
    assert.equal((await send("opaque-date")).updated, 1);
    assert.equal(stored.contentUpdatedAt, "2026-12-03");
    assert.equal((await send("opaque-label")).updated, 1);
    assert.equal(stored.showUpdated, true);
    assert.equal(stored.imageKey, local.imageKey);
    assert.equal(stored.status, status);
    assert.equal(stored.publishedAt, local.publishedAt);

    h.notion.properties["Dátum poslednej aktualizácie"].date = { start: "2026-02-30", end: null };
    assert.equal((await send("opaque-date")).failed, 1);
    assert.equal(stored.contentUpdatedAt, "2026-12-03");
    h.notion.properties["Popis fotografie"].rich_text = [];
    assert.equal((await send("opaque-caption")).updated, 1);
    assert.equal(stored.imageCaption, null);
    h.notion.properties["Dátum poslednej aktualizácie"].date = null;
    assert.equal((await send("opaque-date")).updated, 1);
    assert.equal(stored.contentUpdatedAt, null);
    assert.equal(stored.showUpdated, true);
    h.notion.properties["Zobraziť aktualizáciu"].checkbox = false;
    assert.equal((await send("opaque-label")).updated, 1);
    assert.equal(stored.showUpdated, false);
    assert.equal(stored.contentUpdatedAt, null);
  });
}
test("regular Notion article sync retains draft fields maintained by the Admin editor", async () => {
  const h = setup();
  const untouched = {
    accent: "gold",
    author: "Redakčný autor",
    authorProfileId: 42,
    takeaway: "Hlavná myšlienka uložená v Admine.",
    takeawayRichText: { version: 1, content: [] },
    sources: [{ label: "Redakčný zdroj", url: "https://example.test/editorial-source" }],
    showUpdated: true,
    contentUpdatedAt: "2026-11-26T10:30:00.000Z",
  };
  const local = {
    ...h.article, ...untouched, updatedBy: "notion-sync@psipedia.sk",
    category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
    excerpt: "Pôvodný perex uložený v Admine.", relatedBreedIds: [160],
  };
  let written;
  const sweep = await loadWriter(h, {
    "@/lib/article-store": {
      getManagedArticleById: async () => local,
      updateManagedArticle: async (_id, data) => {
        written = data;
        return local;
      },
    },
    "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
  }, "runNotionArticleSyncSweep");
  h.notion.properties["Názov"].title = rich("Upravený titul v Notione");
  const args={database:h.db,bindings:{...h.bindings,NOTION_ARTICLES_DATA_SOURCE_ID:"synthetic-articles"}};
  const scan=await sweep(args);
  assert.equal(scan.updated,0);
  assert.equal(written,undefined);
  const result=await sweep({...args,targetPageId:h.notion.id,eventType:"page.properties_updated",changedPropertyIds:["Názov"]});
  assert.equal(result.updated,1);
  assert.equal(written.title,"Upravený titul v Notione");
  assert.equal(written.excerpt, local.excerpt);
  for (const [key, value] of Object.entries(untouched)) assert.deepEqual(written[key], value, key);
});

test("retry recovers an exact already public Ready article without opt-in or rescheduling", async () => {
  const h = setup();
  h.notion.parent = { type: "data_source_id", data_source_id: "synthetic-articles" };
  h.notion.properties["Odoslať na Psipedia"].checkbox = false;
  h.notion.properties["Sync chyba"] = { rich_text: rich("ARTICLE_STATUS_REVIEW_REQUIRED") };
  h.blocks[0].paragraph.rich_text = rich("Nový úvod upravený v Notione pre už zverejnený článok.");
  const baseline = {
    ...h.article, status: "scheduled", publishedAt: "2026-10-10T09:34:00.000Z",
    category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
    relatedBreedIds: [],
  };
  let local = { ...baseline, slug: "ina-url" };
  let writes = 0;
  const sweep = await loadWriter(h, {
    "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
    "@/lib/article-store": {
      getManagedArticleById: async () => local,
      updateManagedArticle: async (id, data, _actor, _existing, guard) => {
        ++writes;
        assert.equal(id, baseline.id);
        assert.equal(data.slug, baseline.slug);
        assert.equal(data.status, "scheduled");
        assert.equal(data.publishedAt, baseline.publishedAt);
        assert.equal(guard.status, "scheduled");
        assert.equal(guard.updatedAt, baseline.updatedAt);
        assert.equal(guard.allowPastDueScheduledContentEdit, true);
        assert.match(data.intro, /Nový úvod upravený v Notione/);
        return { ...local, ...data, id };
      },
    },
  }, "runNotionArticleSyncSweep");
  const run = () => sweep({
    database: h.db, bindings: { ...h.bindings, NOTION_ARTICLES_DATA_SOURCE_ID: "synthetic-articles" },
    targetPageId: h.notion.id,
  });
  assert.equal((await run()).unchanged, 1);
  assert.equal(writes, 0);
  local = { ...baseline, publishedAt: "2099-01-01T00:00:00.000Z" };
  assert.equal((await run()).unchanged, 1);
  assert.equal(writes, 0);
  local = baseline;
  assert.equal((await run()).unchanged, 1);
  assert.equal(writes, 0);
  assert.equal((await sweep({database:h.db,bindings:{...h.bindings,NOTION_ARTICLES_DATA_SOURCE_ID:"synthetic-articles"},targetPageId:h.notion.id,eventType:"page.content_updated"})).updated,1);
  assert.equal(writes, 1);
  assert.equal(h.notion.properties.Stav.select.name, "Ready");
  assert.equal(h.notion.properties["Odoslať na Psipedia"].checkbox, false);
});

test("regular Notion article sync retains attribution for the published Admin photo", async () => {
  const h = setup();
  h.notion.properties.Stav.select.name = "Publikované";
  h.notion.properties["Kredit fotografie"] = { rich_text: rich("Starý kredit v Notione") };
  h.notion.properties["Zdroj obrázka"].url = "https://example.test/old-photo-source";
  h.notion.properties["Názov"] = { id: "title", type: "title", title: rich("Upravený titul v Notione") };
  const local = {
    ...h.article, status: "published", updatedBy: "notion-sync@psipedia.sk",
    category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
    excerpt: "Pôvodný perex uložený v Admine.", relatedBreedIds: [160],
    image: "/admin-photo.webp", imageKey: "admin-photo.webp",
    imageCredit: "Overený autor fotografie",
    imageCreditUrl: "https://example.test/admin-photo-source",
  };
  let written;
  const sweep = await loadWriter(h, {
    "@/lib/article-store": {
      getManagedArticleById: async () => local,
      updateManagedArticle: async (_id, data) => {
        written = data;
        return local;
      },
    },
    "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
  }, "runNotionArticleSyncSweep");
  const args={database:h.db,bindings:{...h.bindings,NOTION_ARTICLES_DATA_SOURCE_ID:"synthetic-articles"}};
  const scan=await sweep(args);
  assert.equal(scan.updated,0);
  assert.equal(written,undefined);
  const result=await sweep({...args,targetPageId:h.notion.id,eventType:"page.properties_updated",changedPropertyIds:["title"]});
  assert.equal(result.updated,1);
  assert.equal(written.title,"Upravený titul v Notione");
  assert.equal(written.imageUrl, local.image);
  assert.equal(written.imageKey, local.imageKey);
  assert.equal(written.imageCredit, local.imageCredit);
  assert.equal(written.imageCreditUrl, local.imageCreditUrl);
});

test("disabled content writeback performs zero database or Notion I/O", async () => {
  const h = setup({ enabled: false });
  const writer = await loadWriter(h);
  const result = await writer({ database: h.db, bindings: h.bindings, article: h.article });
  assert.equal(result.linked, false);
  assert.equal(result.updated, false);
  assert.equal(result.reason, "disabled");
  assert.equal(h.calls.length, 0);
});

test("interrupted Notion block PATCH leaves outbox and retry resumes without rewriting successful blocks", async () => {
  const h = setup();
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }), /Notion API 503/);
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
  assert.equal(h.notion.properties["SEO title"].rich_text[0].text.content, "New SEO");
  assert.equal(h.blocks[1].heading_2.rich_text[0].text.content, "Upravená prvá kapitola");
  assert.equal(h.blocks[3].heading_2.rich_text[0].text.content, "Druhá kapitola");
  const originalCount = h.calls.filter(x => x[0] === "PATCH" && x[1].endsWith("/heading-a")).length;
  h.failSecond = false;
  const outcome = await writer({ database: h.db, bindings: h.bindings, article: h.article });
  assert.equal(outcome.linked, true);
  assert.equal(outcome.updated, true);
  assert.equal(h.journal.deleted, true);
  assert.notEqual(h.mapping.content_hash, "baseline-hash");
  assert.equal(h.calls.filter(x => x[0] === "PATCH" && x[1].endsWith("/heading-a")).length, originalCount);
  assert.equal(h.blocks[3].heading_2.rich_text[0].text.content, "Upravená druhá kapitola");
  assert.equal(h.notion.properties["Sync stav"].select.name, "Synchronizované");
});

test("human edits to a remaining Notion block stop retry without false success", async () => {
  const h = setup();
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }), /Notion API 503/);
  h.failSecond = false;
  h.unsafeRemoteChange = true;
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_BLOCK_CONFLICT/);
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
  assert.equal(h.notion.properties["Sync stav"].select.name, "Chyba");
});

test("updated Admin revision blocks retry even when remote changes already started", async () => {
  const h = setup();
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }), /Notion API 503/);
  h.article.updatedAt = "rev-101";
  h.failSecond = false;
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_OUTBOX_CONFLICT/);
  assert.equal(h.journal.deleted, undefined);
});


test("Notion page with missing canonical Psipedia ID cannot receive editorial patches", async () => {
  const h = setup();
  delete h.notion.properties["Psipedia ID"];
  const writer = await loadWriter(h);
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_ARTICLE_IDENTITY_CONFLICT/,
  );
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});

test("journal retry rejects an externally reassigned Notion page identity", async () => {
  const h = setup();
  const writer = await loadWriter(h);
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /Notion API 503/,
  );
  const previousPatches = h.calls.filter(([verb]) => verb === "PATCH").length;
  h.notion.properties["Psipedia ID"] = { rich_text: rich("999") };
  h.failSecond = false;
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_ARTICLE_IDENTITY_CONFLICT/,
  );
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, previousPatches);
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});

test("initial, latest and verification reads each enforce immutable Notion canonical identity", async () => {
  const source = await readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8");
  const writer = source.slice(source.indexOf("export async function writeBackDraftArticleContentToNotion("),
    source.indexOf("async function sha256(", source.indexOf("export async function writeBackDraftArticleContentToNotion(")));
  assert.equal((writer.match(/matchesEditorialIdentity\((page|latest|verifiedPage)\)/g) || []).length, 3);
  assert.match(writer, /value\.id === mapping\.notion_page_id/);
  assert.match(writer, /richTextProperty\(value, "Psipedia ID"\) === String\(article\.id\)/);
});


test("later-block Notion human conflict aborts before the first SEO or block PATCH", async () => {
  const h = setup();
  h.blocks[3].heading_2.rich_text = rich("Human modified the second heading");
  const writer = await loadWriter(h);
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_BLOCK_CONFLICT/,
  );
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0,
    "detect known later-block conflicts before any remote mutation");
  assert.equal(h.notion.properties["SEO title"].rich_text[0].text.content, "Old SEO");
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});

test("deleted planned Notion block aborts before any remote patch", async () => {
  const h = setup();
  h.blocks.pop();
  const writer = await loadWriter(h);
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_STRUCTURE_CONFLICT/,
  );
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.journal.deleted, undefined);
});


test("reordered planned blocks never trigger partial Notion writes", async () => {
  const h = setup();
  [h.blocks[1], h.blocks[3]] = [h.blocks[3], h.blocks[1]];
  const writer = await loadWriter(h);
  await assert.rejects(
    writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_STRUCTURE_CONFLICT/,
  );
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});


for (const flag of ["archived", "in_trash"]) {
  for (const [read, stage] of [[1, "initial lookup"], [2, "pre-mutation read"], [3, "final readback"]]) {
    test(`Notion ${flag} at ${stage} refuses writeback success and retains recovery journal`, async () => {
      const h = setup({ inactiveAtRead: { read, flag } });
      h.failSecond = false;
      const writer = await loadWriter(h);
      await assert.rejects(
        writer({ database: h.db, bindings: h.bindings, article: h.article }),
        /NOTION_ARTICLE_IDENTITY_CONFLICT/,
      );
      if (read < 3) {
        assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0,
          "a known withdrawn page must receive no remote mutation");
      }
      assert.equal(h.mapping.content_hash, "baseline-hash");
      if (read === 3) assert.equal(h.notion.properties["Sync stav"].select.name, "Chyba");
      else assert.equal(h.notion.properties["Sync stav"], undefined);
      assert.equal(h.journal.deleted, undefined,
        "a withdrawal during an attempt must not erase its recovery evidence");
    });
  }
}

test("concurrent worker cannot acquire an active writeback lease", async () => {
  const h = setup();
  h.journal.lease_owner = "another-writer";
  h.journal.lease_until = "9999-12-31T00:00:00.000Z";
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_WRITEBACK_BUSY/);
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.journal.deleted, undefined);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});

test("expired writeback lease is claimable for idempotent crash recovery", async () => {
  const h = setup();
  h.journal.lease_owner = "crashed-writer";
  h.journal.lease_until = "2000-01-01T00:00:00.000Z";
  h.failSecond = false;
  const writer = await loadWriter(h);
  const result = await writer({ database: h.db, bindings: h.bindings, article: h.article });
  assert.equal(result.updated, true);
  assert.equal(h.journal.deleted, true);
});

test("metadata mutation by a Notion human blocks writeback before any PATCH", async () => {
  const h = setup();
  h.notion.properties["Slug"] = { rich_text: rich("human-edited-slug") };
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_ARTICLE_IDENTITY_CONFLICT/);
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.mapping.content_hash, "baseline-hash");
  assert.equal(h.journal.deleted, undefined);
});

test("unplanned block content drift blocks writeback before first remote mutation", async () => {
  const h = setup();
  h.blocks[2].paragraph.rich_text = rich("Human changed an unplanned paragraph");
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_BLOCK_CONFLICT/);
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
  assert.equal(h.mapping.content_hash, "baseline-hash");
});

test("unexpected inserted block must not be silently ignored on journal retry", async () => {
  const h = setup();
  h.blocks.push(node("added", "paragraph", "Human inserted a block"));
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /NOTION_EDITORIAL_STRUCTURE_CONFLICT/);
  assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, 0);
});

test("failed final Notion acknowledgement retains journal and cannot claim SYNCED", async () => {
  const h = setup();
  h.failSecond = false;
  h.failFinalReceipt = true;
  const writer = await loadWriter(h);
  await assert.rejects(writer({ database: h.db, bindings: h.bindings, article: h.article }),
    /Notion API 503/);
  assert.equal(h.notion.properties["Sync stav"].select.name, "Chyba");
  assert.equal(h.journal.deleted, undefined);
  // After all content patches, the guarded local mapping may have the new
  // projection hash. The pending journal remains the authoritative receipt.
  assert.notEqual(h.mapping.content_hash, "baseline-hash");
  const firstBlockPatchCount = h.calls.filter(([verb, path]) =>
    verb === "PATCH" && path.endsWith("/heading-a")).length;
  h.failFinalReceipt = false;
  const outcome = await writer({ database: h.db, bindings: h.bindings, article: h.article });
  assert.equal(outcome.updated, true);
  assert.equal(h.journal.deleted, true);
  assert.equal(h.notion.properties["Sync stav"].select.name, "Synchronizované");
  assert.equal(h.calls.filter(([verb, path]) =>
    verb === "PATCH" && path.endsWith("/heading-a")).length, firstBlockPatchCount);
});

test("published article defers Notion replay until the newer Admin revision is confirmed, then imports genuine edits", async () => {
  const h = setup();
  h.notion.parent = { type: "data_source_id", data_source_id: "synthetic-articles" };
  h.notion.properties["Odoslať na Psipedia"].checkbox = false;
  h.mapping.last_synced_at = "2026-12-01T10:00:00Z";
  const local = {
    ...h.article, status: "published", publishedAt: "2026-10-01T08:03:00Z",
    updatedAt: "2026-12-06T10:00:00Z", updatedBy: "editor@example.test",
    category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
    relatedBreedIds: [160], topics: [], excerpt: "Novší perex v Admine zostane.", 
    image: "/original.webp", imageKey: "original.webp", imageCredit: "Pôvodný autor",
    imageCreditUrl: "https://example.test/credits", imageAlt: "Pôvodný alt",
    imageCaption: "Pôvodný popis", contentUpdatedAt: "2026-12-05", showUpdated: true,
  };
  let stored = { ...local };
  let writes = 0;
  let compareAndSwapConflict = false;
  const remoteFetch = h.fetchMock;
  h.fetchMock = (url, init) => new URL(url).hostname === "images.example.test"
    ? Promise.resolve(new Response(Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WRekAAAAASUVORK5CYII=", "base64")))
    : remoteFetch(url, init);
  const uploads = [];
  const sweep = await loadWriter(h, {
    "./notion-article-seo-properties": { articleSeoSignedChangedFields: () => new Set() },
    "@/lib/notion-article-image-source": { notionArticleMainImageSource: (page) => {
      const url = page.properties["Hlavný obrázok URL"]?.url ?? "";
      return { url, identity: url, fileIdentity: null, kind: url ? "url" : "none" };
    } },
    "@/lib/article-store": {
      getManagedArticleById: async () => stored,
      updateManagedArticle: async (id, data, _actor, _before, guard) => {
        assert.equal(id, local.id);
        assert.equal(guard.status, "published");
        assert.equal(guard.updatedAt, stored.updatedAt);
        if (compareAndSwapConflict) return null;
        writes++;
        stored = { ...stored, ...data, image: data.imageUrl, updatedBy: "notion-sync@psipedia.sk" };
        return stored;
      },
    },
    "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
  }, "runNotionArticleSyncSweep");
  const bindings = { ...h.bindings, NOTION_ARTICLES_DATA_SOURCE_ID: "synthetic-articles",
    NOTION_PROFILE_AUTHORITY_MODE: "validated-text",
    BUCKET: { head: async () => null, put: async key => uploads.push(key), delete: async () => {} },
  };
  const send = (eventType, ...changedPropertyIds) => sweep({
    database: h.db, bindings, targetPageId: h.notion.id, eventType, changedPropertyIds,
  });
  const snapshots = ["id", "status", "publishedAt", "slug", "portalSection", "relatedBreedIds"];
  const stable = () => { for (const key of snapshots) assert.deepEqual(stored[key], local[key]); };
  h.blocks[0].paragraph.rich_text = rich("Úvod opravený v Notione bez opätovného zverejnenia.");
  assert.equal((await send(undefined)).failed, 1);
  assert.equal(writes, 0);
  assert.equal((await send("page.content_updated")).failed, 1);
  assert.equal(writes, 0);
  assert.equal(stored.intro,local.intro);
  h.mapping.last_synced_at="2026-12-06T10:01:00Z";
  assert.equal((await send("page.content_updated")).updated, 1);
  assert.equal(stored.intro, "Úvod opravený v Notione bez opätovného zverejnenia.");
  assert.equal(stored.excerpt, local.excerpt);
  assert.equal(stored.contentUpdatedAt, local.contentUpdatedAt);
  stable();

  h.notion.properties["Popis fotografie"] = { id: "caption", type: "rich_text", rich_text: [] };
  h.notion.properties["Dátum poslednej aktualizácie"] = { id: "date", type: "date", date: null };
  h.notion.properties["Zobraziť aktualizáciu"] = { id: "show", type: "checkbox", checkbox: false };
  assert.equal((await send("page.properties_updated", "caption", "date", "show")).updated, 1);
  assert.equal(stored.imageCaption, null);
  assert.equal(stored.contentUpdatedAt, null);
  assert.equal(stored.showUpdated, false);
  assert.equal(stored.imageKey, local.imageKey);

  h.notion.properties["Hlavný obrázok URL"] = { id: "image", type: "url", url: "https://images.example.test/dog.png" };
  h.notion.properties["Titulný obrázok"] = { type: "files", files: [] };
  h.notion.properties["Kredit fotografie"] = { id: "credit", type: "rich_text", rich_text: rich("Nový autor") };
  h.notion.properties["Zdroj obrázka"] = { id: "credit-link", type: "url", url: "https://example.test/new-credits" };
  assert.equal((await send("page.properties_updated", "image", "credit", "credit-link")).updated, 1);
  assert.equal(uploads.length, 1);
  assert.equal(stored.imageKey, uploads[0]);
  assert.equal(stored.imageCredit, "Nový autor");
  assert.equal(stored.imageCreditUrl, "https://example.test/new-credits");
  assert.equal(stored.imageAlt, null);
  stable();

  h.notion.properties["Hlavný obrázok URL"].url = null;
  assert.equal((await send("page.properties_updated", "image")).updated, 1);
  assert.equal(stored.imageKey, null);
  assert.equal(stored.imageCredit, null);
  assert.equal(stored.imageCreditUrl, null);
  stable();

  compareAndSwapConflict = true;
  h.blocks[0].paragraph.rich_text=rich("Skutočná súbežná úprava počas kontroly revízie.");
  assert.equal((await send("page.content_updated")).failed, 1);
  assert.equal(writes, 4);
  compareAndSwapConflict = false;
  h.notion.properties["Slug"].rich_text = rich("mismatched-slug");
  assert.equal((await send("page.content_updated")).failed, 1);
  assert.equal(writes, 4);
});

test("exact never-public article shadow holds webhook with zero D1, receipt, or Notion writes", async () => {
  const h = setup();
  const sourceId = "feeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  h.notion.parent = { type: "data_source_id", data_source_id: sourceId };
  h.notion.properties.Stav = { type: "select", select: { name: "Draft" } };
  h.notion.properties["Psipedia ID"].type = "rich_text";
  h.notion.properties.Slug.type = "rich_text";
  h.notion.properties["Dátum publikácie"] = { type: "date", date: null };
  h.notion.properties["URL Psipedia"] = { type: "url", url: null };
  h.notion.properties.Názov.type = "title";
  h.notion.properties.Perex = { id: "excerpt-id", type: "rich_text", rich_text: rich("Notion obsah pre test.") };
  h.journal.deleted = true;
  let article = { ...h.article, publishedAt: null, excerpt: "Admin obsah pre test." };
  let reads = 0;
  const observations = [];
  let writes = 0;
  const sweep = await loadWriter(h, {
    "@/lib/article-store": {
      getManagedArticleById: async () => { reads++; return article; },
      updateManagedArticle: async () => { writes++; throw Error("the shadow must not write"); },
    },
    "@/lib/notion-article-editorial-shadow": {
      async observeArticleEditorialShadow(input) {
        const result = await articleEditorialShadow.observeArticleEditorialShadow(input);
        observations.push(result);
        return result;
      },
    },
    "@/lib/notion-transfer-audit": {
      recordNotionTransfer: async (_db, _scope, _direction, count) => assert.equal(count, 0),
    },
  }, "runNotionArticleSyncSweep");
  const bindings = { ...h.bindings, NOTION_ARTICLES_DATA_SOURCE_ID: sourceId,
    NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR: h.article.id + ":" + h.notion.id,
  };
  const send = () => sweep({ database: h.db, bindings, targetPageId: h.notion.id,
    eventType: "page.properties_updated", changedPropertyIds: ["excerpt-id"] });
  for (const [phase, expectedReads, expectedObservations] of [
    ["eligible", 1, 1], ["in-flight outbox", 2, 1], ["published", 3, 1], ["wrong mapped ID", 3, 1],
  ]) {
    if (phase === "in-flight outbox") h.journal.deleted = false;
    if (phase === "published") {
      h.journal.deleted = true;
      article = { ...article, status: "published", publishedAt: "2026-10-01T08:03:00Z" };
    }
    if (phase === "wrong mapped ID") h.mapping.article_id = 456;
    const result = await send();
    assert.equal(result.reviewRequired, 1, phase);
    assert.equal(result.updated, 0, phase);
    assert.equal(result.created, 0, phase);
    assert.equal(result.failed, 0, phase);
    assert.equal(reads, expectedReads, phase);
    assert.equal(observations.length, expectedObservations, phase);
  }
  assert.equal(observations[0].direction, "notion-to-admin");
  assert.deepEqual(observations[0].toAdmin, []);
  assert.deepEqual(observations[0].toNotion, []);
  assert.equal(observations[0].equal.includes("title"), true);
  assert.equal(observations[0].review.some(r => r.group === "excerpt" && r.reason === "BASELINE_REQUIRED"), true);
  assert.equal(writes, 0);
  assert.equal(h.mapping.content_hash, "baseline-hash");
  assert.equal(h.calls.some(([verb, path]) => verb === "sql-run" || verb === "PATCH" || verb === "POST" ||
    verb === "DELETE" || (verb === "GET" && path.includes("/blocks/"))), false);
});

test("native Notion checklist retains all ten public items in order without importing editorial tasks", async () => {
  const { register } = await import("node:module");
  register(new URL("./admin-events-loader.mjs", import.meta.url));
  const { notionPageToManagedArticleInput } = await import("../lib/notion-article-sync.ts");
  const { normalizeArticleBlocks, publicArticleBlocks } = await import("../lib/article-blocks.ts");

  const page = {
    id: "checklist-test",
    properties: {
      "Názov": { title: rich("Cestovanie autom") },
      "Slug": { rich_text: rich("cestovanie-autom") },
      "Kategória": { select: { name: "Výcvik a aktivity" } },
      "Podsekcia": { select: { name: "Dovolenka so psom" } },
    },
  };
  const expected = [
    "**Pes je bezpečne zaistený.**",
    "[Zádržný systém](https://psipedia.sk/aktivity) nezasahuje do krku.",
    "Prepravka je upevnená.",
    "Auto je vyvetrané a primerane chladné.",
    "Mám vodu a misku.",
    "Vodidlo je dostupné ešte pred otvorením dverí.",
    "Viem, kde spravím prestávky.",
    "Pes necestuje prvýkrát rovno niekoľko hodín.",
    "Pri sklone k nevoľnosti mám plán od veterinára.",
    "Psa nenechám samého v teplom aute.",
  ];
  const checklist = expected.map((value, index) => {
    const item = node(`todo-${index}`, "to_do", value);
    item.to_do.checked = index === 0;
    return item;
  });
  checklist[0].to_do.rich_text = [{ ...rich("Pes je bezpečne zaistený.")[0], annotations: { bold: true } }];
  checklist[1].to_do.rich_text = [
    { ...rich("Zádržný systém")[0], href: "https://psipedia.sk/aktivity" },
    ...rich(" nezasahuje do krku."),
  ];
  const source = [
    node("intro", "paragraph", "Úvod, ktorý sa nestratí."),
    node("before", "bulleted_list_item", "Obyčajná odrážka."),
    node("checklist", "heading_2", "Rýchly checklist pred odjazdom"),
    ...checklist,
    node("empty-todo", "to_do", ""),
    node("faq", "heading_2", "Najčastejšie otázky"),
    node("numbered", "numbered_list_item", "Obyčajná číslovaná položka."),
    node("private", "heading_2", "Pred publikovaním"),
    node("private-task", "to_do", "Neverejná redakčná úloha."),
  ];

  const article = notionPageToManagedArticleInput(page, source);
  assert.equal(article.intro, "Úvod, ktorý sa nestratí.");
  assert.deepEqual(publicArticleBlocks(normalizeArticleBlocks(article.blocks)), [
    { id: "notion-before", type: "bullet-list", items: ["Obyčajná odrážka."] },
    { id: "notion-checklist", type: "h2", text: "Rýchly checklist pred odjazdom" },
    { id: "notion-todo-0", type: "bullet-list", items: expected },
    { id: "notion-faq", type: "h2", text: "Najčastejšie otázky" },
    { id: "notion-numbered", type: "numbered-list", items: ["Obyčajná číslovaná položka."] },
  ]);
});

test("outbound shadow runs only on the exact never-public pair without changing legacy writes", async () => {
  const shape = async (select) => {
    const h = setup();
    h.failSecond = false;
    h.article.publishedAt = null;
    const source = "e2222222-2222-4222-8222-222222222222";
    h.bindings.NOTION_ARTICLES_DATA_SOURCE_ID = source;
    h.notion.parent = { type: "data_source_id", data_source_id: source };
    for (const [name, type] of [
      ["Stav", "select"], ["Psipedia ID", "rich_text"], ["Slug", "rich_text"],
      ["Odoslať na Psipedia", "checkbox"], ["SEO title", "rich_text"],
    ]) h.notion.properties[name].type = type;
    h.notion.properties["Dátum publikácie"] = { type: "date", date: null };
    h.notion.properties["URL Psipedia"] = { type: "url", url: null };
    const plan = JSON.parse(h.journal.operations_json);
    plan.pageGuard = JSON.stringify(JSON.parse(plan.pageGuard).map(([name]) => [name, h.notion.properties[name] ?? null]));
    h.journal.operations_json = JSON.stringify(plan);
    if (select === "exact") h.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR = "123:" + h.notion.id;
    if (select === "wrong") h.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR = "124:" + h.notion.id;
    const logs = [];
    const writer = await loadWriter(h, {}, "writeBackDraftArticleContentToNotion", {
      info(...entry) { logs.push(entry); },
      warn(...entry) { logs.push(entry); },
    });
    const result = await writer({ database: h.db, bindings: h.bindings, article: h.article });
    return { result: JSON.stringify(result), logs, writes: h.calls.filter(([verb]) => verb === "PATCH" || verb === "sql-run") };
  };
  const neutral = await shape("unset");
  const wrong = await shape("wrong");
  const exact = await shape("exact");
  assert.deepEqual(wrong, neutral);
  assert.equal(exact.result, neutral.result);
  assert.deepEqual(exact.writes, neutral.writes);
  assert.equal(exact.logs.length, 1);
  assert.equal(exact.logs[0][0], "notion_article_editorial_shadow_observed");
  assert.equal(exact.logs[0][1].articleId, 123);
  assert.equal(exact.logs[0][1].direction, "admin-to-notion");
  assert.ok(exact.logs[0][1].review.some(x => x.group === "seoTitle" && x.reason === "BASELINE_REQUIRED"));
  assert.doesNotMatch(JSON.stringify(exact.logs), /Old SEO|New SEO|synthetic-token/);
});

test("outbound fixture sends verified same-shape body, SEO title, and stable photo caption through existing writer", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const media = await import("../lib/article-editorial-shadow-media.ts");
  const projection = await import("../lib/article-editorial-projection.ts");
  const groups = await import("../lib/article-editorial-sync-plan.ts");
  const image = await import("../lib/notion-article-image-source.ts");
  const importedHero = await import("../lib/article-editorial-imported-hero.ts");
  const seoDefs = await import("../lib/notion-article-seo-properties.ts");
  const vmModules = {
    "./notion-article-seo-properties": { ARTICLE_NOTION_SEO_PROPERTIES: seoDefs.ARTICLE_NOTION_SEO_PROPERTIES },
  };
  async function loadReal(name, imports) {
    const source = await readFile(new URL("../lib/" + name + ".ts", import.meta.url), "utf8");
    const exports = {};
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
      { exports, Set, URL, require(key) {
        if (!Object.hasOwn(imports,key)) throw Error("Unexpected dependency " + key);
        return imports[key];
      } });
    return exports;
  }
  vmModules["./notion-article-seo-receipt"] = await loadReal("notion-article-seo-receipt", {
    "./notion-article-seo-properties": seoDefs, "./article-editorial-sync-plan": groups,
  });
  vmModules["@/lib/notion-article-content-plan"] = await loadReal("notion-article-content-plan", {
    "./notion-article-seo-properties": seoDefs,
  });
  vmModules["@/lib/article-editorial-shadow-media"] = media;
  vmModules["@/lib/article-editorial-imported-hero"] = importedHero;
  const sourceProof = vmModules["./article-editorial-fixture-sources.ts"] = await import("../lib/article-editorial-fixture-sources.ts");
  const displayProof = vmModules["./article-editorial-fixture-display.ts"] = await import("../lib/article-editorial-fixture-display.ts");
  const breedProof = vmModules["./article-editorial-fixture-breeds.ts"] = await import("../lib/article-editorial-fixture-breeds.ts");
  const authorProof = vmModules["@/lib/article-editorial-fixture-author.ts"] = await import("../lib/article-editorial-fixture-author.ts");
  const ogProof = vmModules["@/lib/article-editorial-fixture-og"] = await import("../lib/article-editorial-fixture-og.ts");
  vmModules["@/lib/article-editorial-fixture-topic-witness"] = await import("../lib/article-editorial-fixture-topic-witness.ts");
  vmModules["@/lib/article-editorial-projection"] = projection;
  vmModules["@/lib/article-editorial-sync-plan"] = groups;
  vmModules["@/lib/notion-article-editorial-shadow"] = articleEditorialShadow;
  vmModules["@/lib/notion-article-image-source"] = image;
  vmModules["@/lib/editorial-content"] = await import("../lib/editorial-content.ts");
  const { encodeArticleSeoReceipt, decodeArticleSeoReceipt } = vmModules["./notion-article-seo-receipt"];
  for (const race of ["none","configured-pilot","configured-pilot-approved","configured-pilot-stale-legacy-hash","configured-pilot-stale-group","configured-pilot-source-preserve","configured-pilot-source-drift","configured-pilot-source-combined","configured-pilot-source-combined-race","configured-pilot-checklist-seo","configured-pilot-checklist-paragraph","configured-pilot-checklist-body","remote","identity","receipt","resume","unsupported","replace","replace-empty","replace-hosted","same-hosted-signed","changed-hosted-id","changed-hosted-legacy-acked","missing-hosted-proof","mismatched-hosted-proof","old-raw-receipt","rich-supported","rich-partial","marked","inline-manifest","remote-manifest","changed-old-object","foreign-url","scalar-only","scalar-conflict","short-perex",
    "label-set","label-change","label-clear","label-toggle","label-stale","label-range","label-time","label-missing",
    "noindex-set","noindex-clear","noindex-already-target","noindex-malformed","noindex-missing","noindex-admin-unknown",
    "takeaway-set","takeaway-change","takeaway-clear","takeaway-rich","takeaway-remote-marked","takeaway-stale",
    "topic-set","topic-change","topic-clear","topic-unknown","topic-bad-id","topic-stale","topic-late-admin",
    "canonical-set","canonical-change","canonical-clear","canonical-missing","canonical-stale","canonical-query",
    "og-set","og-change","og-clear","og-external","og-missing","og-version-drift",
    "author-set","author-change","author-unlink","author-inactive","author-empty","author-remote-drift","author-catalogue-drift",
    "breed-set","breed-change","breed-clear","breed-wrong-source","breed-mapping-drift",
    "display-set","display-change","display-clear","display-invalid","display-schema-race",
    "source-in-place","source-round-trip","source-add","source-add-lost","source-add-timeout","source-add-unsupported","source-metadata-unsupported","source-conflict"]) {
    const combinedSources = race.startsWith("configured-pilot-source-combined");
    const sourcesCase = race.startsWith("source-") || combinedSources;
    const roundTrip = race === "source-round-trip";
    const sourceAppend = ["source-add", "source-add-lost", "source-add-timeout"].includes(race);
    let sourceAppendCalls = 0;
    const appendedId = "d2222222-2222-4222-8222-222222222222";
    const appendedVersion = "2026-12-09T20:00:00.001Z";
    const displayCase = race.startsWith("display-");
    const breedCase = race.startsWith("breed-");
    const authorCase = race.startsWith("author-");
    const ogCase = race.startsWith("og-");
    const h = setup();
    h.failSecond = false;
    const source = "e2222222-2222-4222-8222-222222222222";
    const file = "e3222222-2222-4222-8222-222222222222";
    const key = "articles/2026/16a59650-1b62-442d-aaf6-528ed34ff50c.jpg";
    const identity = "notion-file:" + file;
    const replacing = ["replace","replace-empty","changed-old-object","foreign-url","replace-hosted"].includes(race);
    const canonical = displayCase || replacing && race !== "replace-hosted";
    const nextKey = "articles/2026/16a59650-1b62-442d-aaf6-528ed34ff50d.png";
    const stableOld = { key, version:"old-version", etag:"old-etag", size:384,httpMetadata:{contentType:"image/jpeg"} };
    const stableNext = { key:nextKey,version:"new-version",etag:"new-etag",size:561,httpMetadata:{contentType:"image/png"} };
    const oldOg = { ...stableOld, key: key.replace("ff50c.jpg", "ff50e.jpg") };
    const nextOg = { ...stableNext, key: nextKey.replace("ff50d.png", "ff50f.png") };
    let ogDrift = false;
    let oldReads = 0;
    const mediaWrites = [];
    const notionSourceHash = Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(identity))).toString("hex");
    const object = { key, customMetadata:{ source:"notion-sync", notionSourceHash } };
    h.bindings.NOTION_ARTICLES_DATA_SOURCE_ID = source;
    h.bindings.BUCKET = {
      head: async lookup => {
        if (ogCase && lookup === oldOg.key) return oldOg;
        if (ogCase && lookup === nextOg.key) return race === "og-missing" ? null :
          { ...nextOg, ...(ogDrift ? { version:"newer-object" } : {}) };
        if (lookup === nextKey && replacing) return { ...stableNext };
        if (lookup !== key) return null;
        oldReads++;
        return canonical ? { ...stableOld, ...(race === "changed-old-object" && oldReads > 4 ? {version:"different"} : {}) }
          : race === "missing-hosted-proof" ? { key, customMetadata:{ source:"notion-sync" } }
          : race === "mismatched-hosted-proof" ? { key, customMetadata:{ source:"notion-sync", notionSourceHash:"f".repeat(64) } }
          : object;
      },
      put: async key => {mediaWrites.push(["put",key]); throw Error("Unexpected R2 write");},
      delete: async key => {mediaWrites.push(["delete",key]); throw Error("Unexpected R2 delete");},
    };
    h.notion.parent = { type:"data_source_id",data_source_id:source };
    const props = h.notion.properties;
    if (race.startsWith("configured-pilot") || roundTrip) {
      h.bindings.NOTION_ARTICLE_EDITORIAL_PILOT_PAIR = "123:" + h.notion.id;
      if (race !== "configured-pilot-approved") {
        props.Stav.select.name = "Draft";
        props["Odoslať na Psipedia"].checkbox = false;
      }
    }
    for (const [name, type] of [
      ["Stav","select"], ["Psipedia ID","rich_text"], ["Slug","rich_text"], ["Názov","title"],
      ["Odoslať na Psipedia","checkbox"], ["SEO title","rich_text"], ["Hlavný obrázok URL","url"],
      ["Alt text obrázka","rich_text"], ["Zdroj obrázka","url"],
    ]) props[name].type=type;
    Object.assign(props,{
      "Dátum publikácie":{ type:"date",date:null }, "URL Psipedia":{ type:"url",url:null },
      "Titulný obrázok":{ type:"files",files:[{ id:file,type:"file",file:{ url:"https://files.notion.example/private/pes.jpg?X-Amz-Signature=fake" } }] },
      "Popis fotografie":{ type:"rich_text",rich_text:rich("Pôvodný popis.") },
      "Kredit fotografie":{ type:"rich_text",rich_text:[] },
    });
    if (canonical) {
      props["Titulný obrázok"].files = [];
      props["Hlavný obrázok URL"].url = race === "replace-empty" ? null :
        (race === "foreign-url" ? "https://example.com" : "https://psipedia.sk") + "/media/" + key;
    }
    const before = {
      ...h.article, publishedAt:null, updatedAt:"rev-before",
      image:race === "replace-empty" ? undefined : "/media/" + key, imageKey:race === "replace-empty" ? null : key,
      imageCaption:"Pôvodný popis.", imageAlt:undefined, imageCredit:undefined, imageCreditUrl:undefined,
      blocks:[{id:"heading-a",type:"h2",text:"Prvá kapitola"},{id:"paragraph-a",type:"text",content:"Obsah prvej kapitoly."},{id:"heading-b",type:"h2",text:"Druhá kapitola"}],
      seo:{...h.article.seo,title:"Old SEO"},
    };
    const after = {...before, updatedAt:"rev-after", imageCaption:"Upravený popis.", seo:{...before.seo,title:"Nový SEO"},
      blocks:before.blocks.map(block => block.id === "paragraph-a" ? {...block,content:"Nový obsah."} : block),
    };
    if (race.startsWith("configured-pilot-checklist")) {
      const first = node("todo-1", "to_do", "Voda a miska");
      const second = node("todo-2", "to_do", "Nasadiť postroj");
      first.to_do.checked = true;
      second.to_do.checked = false;
      h.blocks.push(first, second);
      const checklist = { id:"admin-list",type:"bullet-list",items:["Voda a miska","Nasadiť postroj"] };
      before.blocks.push(checklist);
      after.blocks.push(race === "configured-pilot-checklist-body"
        ? { ...checklist, items:["Iná položka",checklist.items[1]] } : checklist);
      if (race === "configured-pilot-checklist-seo")
        Object.assign(after, { blocks:before.blocks, imageCaption:before.imageCaption });
    }
    const previousCitations=[{label:"Pôvodný zdroj",url:"https://example.com/archive"},{label:"Druhý zdroj",url:"https://example.org/study"}];
    const newCitations=[{label:"Nový zdroj",url:"https://example.com/paper#review"},previousCitations[1]];
    const setupCitation=(id,v)=>({id,type:"bulleted_list_item",has_children:false,
      bulleted_list_item:{rich_text:[{type:"text",plain_text:v.label,href:v.url,text:{content:v.label,link:{url:v.url}}}]}});
    let sourceBlockReads=0;
    if(race.startsWith("configured-pilot-source-") && !combinedSources){
      before.sources=previousCitations;
      after.sources=previousCitations;
      h.blocks.push(node("citation-heading","heading_2","Zdroje"),...previousCitations.map((v,i)=>setupCitation("citation-"+i,v)));
    }
    if (roundTrip) {
      after.updatedAt = "2026-12-09T20:00:00.001Z";
      h.notion.last_edited_time = "2026-12-09T20:00:00.000Z";
    }
    if(sourcesCase){
      before.sources=previousCitations;
      h.blocks.push(node("citation-heading","heading_2","Zdroje"),...previousCitations.map((v,i)=>setupCitation("citation-"+i,v)));
      const additional = {label:"Tretí",url:"https://example.com/three"};
      const sources=sourceAppend ? [...previousCitations, additional] :
        race==="source-add-unsupported" ? [...newCitations, additional] :
        race==="source-metadata-unsupported"?[{...newCitations[0],accessedAt:"2026-01-01"},newCitations[1]]:newCitations;
      h.notion.properties["Research zdroje"]={type:"relation",relation:[{id:"private-research"}]};
      if (combinedSources) after.sources = sources;
      else Object.assign(after,{sources,blocks:before.blocks,seo:before.seo,imageCaption:before.imageCaption});
    }
    const displayEdits = [], modeOptions = [{id:"crop-id",name:"crop"},{id:"blur-id",name:"blur"},{id:"auto-id",name:"auto"},{id:"natural-id",name:"natural"}];
    const crop = {mode:"crop",x:0,y:59,zoom:1.75};
    let displaySchemaReads=0;
    const entries = Object.entries(displayProof.editorialDisplayCells);
    if(displayCase){
      before.thumbnailImageDisplay=race==="display-set"?null:crop;
      before.detailImageDisplay=null;
      for(const [which,cells] of entries){
        const value=which==="thumbnail"?before.thumbnailImageDisplay:null;
        for(const [i,name] of cells.entries())
          props[name]=i===0?{type:"select",select:value ? {id:"crop-id",name:value.mode}:null}:
            {type:"number",number:value?.[["","x","y","zoom"][i]]??null};
      }
      Object.assign(after,{ thumbnailImageDisplay:race==="display-clear"?null:{...crop,mode:"blur",x:race==="display-invalid"?120:55},
        detailImageDisplay:null,blocks:before.blocks,seo:before.seo,imageCaption:before.imageCaption });
    }
    const breedEdits = [], breedProperty = "Prepojené plemená";
    const breedSource = "d3222222-2222-4222-8222-222222222222";
    const breedPages = ["a3222222-2222-4222-8222-222222222222","b3222222-2222-4222-8222-222222222222"];
    if (breedCase) {
      h.bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID = breedSource;
      before.relatedBreedIds = race === "breed-set" ? [] : [1];
      props[breedProperty] = {type:"relation",relation:before.relatedBreedIds.map(id=>({id:breedPages[id-1]}))};
      Object.assign(after,{relatedBreedIds:race === "breed-clear" ? [] : [2],
        blocks:before.blocks,imageCaption:before.imageCaption,seo:before.seo});
    }
    const authorEdits = [];
    if (authorCase) {
      before.author = "Prvý autor";
      before.authorProfileId = race === "author-set" ? null : 1;
      props["Autor profil ID"] = { type:"number", number:before.authorProfileId };
      props["Redakčný autor"] = { type:"rich_text", rich_text:rich(before.author) };
      props.Autor = {type:"people",people:[{id:"private"}]};
      Object.assign(after, { author:race === "author-empty" ? "" : "Nová autorka", authorProfileId:race === "author-unlink" ? null : 2,
        blocks:before.blocks, imageCaption:before.imageCaption, seo:before.seo });
    }
    const ogEdits = [];
    if (ogCase) {
      before.ogImageKey = race === "og-set" ? null : oldOg.key;
      before.seo.ogImage = before.ogImageKey ? "/media/" + before.ogImageKey : undefined;
      props["OG obrázok"] = { type:"url", url:before.seo.ogImage ? "https://psipedia.sk" + before.seo.ogImage : null };
      const target = race === "og-clear" ? null : nextOg.key;
      Object.assign(after, { ogImageKey:target, blocks:before.blocks, imageCaption:before.imageCaption,
        seo:{ ...before.seo, ogImage:target ? (race === "og-external" ? "https://example.com" : "") + "/media/" + target : undefined } });
    }
    const canonicalCase = race.startsWith("canonical-");
    const canonicalEdits = [];
    if (canonicalCase) {
      const previous = race === "canonical-set" ? null : "https://psipedia.sk/clanky/prvy-kanonicky-clanok";
      const desired = race === "canonical-clear" ? null : race === "canonical-query"
        ? "https://psipedia.sk/clanky/novy-kanonicky-clanok?utm_source=bad"
        : "https://psipedia.sk/clanky/novy-kanonicky-clanok";
      props["Canonical URL"] = { type: "url", url: previous };
      before.seo = { ...before.seo, canonicalUrl: previous ?? undefined, ogImage: "/media/preserved-og.webp" };
      Object.assign(after, { seo: { ...before.seo, canonicalUrl: desired ?? undefined },
        blocks: before.blocks, imageCaption: before.imageCaption });
    }
    const topicsCase = race.startsWith("topic-");
    const topicProperty = "Témy článku", stableTopicPropertyId = "Tp%3A1";
    const catalogue = [{ id: "opt-a", name: "Výchova" }, { id: "opt-b", name: "Zdravie" }, { id: "opt-c", name: "Výživa" }];
    const topicIdEdits = [];
    let topicSchemaReads = 0;
    if (topicsCase) {
      before.topics = race === "topic-set" ? [] : [{ id: 1, label: "Výchova", isActive: true }];
      const label = race === "topic-unknown" ? "Neznáma téma" : "Zdravie";
      const chosen = race === "topic-clear" ? [] : [{ id: 2, label, isActive: true }];
      props[topicProperty] = { id: stableTopicPropertyId, type: "multi_select",
        multi_select: before.topics.map(() => ({ ...catalogue[0], ...(race === "topic-bad-id" ? { id: "wrong" } : {}) })),
      };
      Object.assign(after, { topics: chosen, blocks: before.blocks, seo: before.seo, imageCaption: before.imageCaption });
    }
    const scalar = ["scalar-only", "scalar-conflict", "short-perex"].includes(race);
    if (scalar) {
      before.excerpt = "Pôvodný overený perex článku.";
      props.Perex = { type: "rich_text", rich_text: rich(before.excerpt) };
      before.socialCaption = "Pôvodný text pre sociálne siete.";
      props["Popis na sociálne siete"] = { type: "rich_text", rich_text: rich(before.socialCaption) };
      Object.assign(before.seo, { ogTitle: "Pôvodný OG titulok", ogDescription: "Pôvodný OG popis" });
      for (const [name, value] of [["OG title", before.seo.ogTitle], ["OG popis", before.seo.ogDescription]]) {
        props[name] = { type: "rich_text", rich_text: rich(value) };
      }
      for (const name of ["Meta description", "Hlavné kľúčové slovo"]) props[name].type = "rich_text";
      Object.assign(after, { title: "Nový redakčný názov", excerpt:
        race === "short-perex" ? "Krátke." : "Nový samostatný perex článku pripravený v Admine.",
        socialCaption: undefined, seo: { ...before.seo, description: "Aktualizovaný meta popis článku.",
          ogTitle: "Nadpis pri zdieľaní", ogDescription: "Aktualizovaný OG popis", focusKeyword: undefined },
        blocks: before.blocks, imageCaption: before.imageCaption });
    }
    const dateName = "Dátum poslednej aktualizácie", checkboxName = "Zobraziť aktualizáciu";
    const dateEdits = [];
    let datePageReads = 0;
    if (race.startsWith("label-")) {
      const wasEmpty = race === "label-set";
      const nextDay = race === "label-clear" ? null : race === "label-toggle" ? "2026-12-05" : "2026-12-06";
      Object.assign(before, { contentUpdatedAt:wasEmpty ? null : "2026-12-05T00:00:00.000Z", showUpdated:!wasEmpty });
      props[dateName] = { type:"date", date:wasEmpty ? null : { start:"2026-12-05",end:null,time_zone:null } };
      props[checkboxName] = { type:"checkbox", checkbox:before.showUpdated };
      Object.assign(after, {
        contentUpdatedAt:nextDay ? nextDay + (race === "label-time" ? "T12:15:00.000Z" : "T00:00:00.000Z") : null,
        showUpdated:race !== "label-clear" && race !== "label-toggle",
        blocks:before.blocks, imageCaption:before.imageCaption, seo:before.seo,
      });
    }
    const noindexEdits = [];
    if (race.startsWith("noindex-")) {
      const wasIndexable = race !== "noindex-clear";
      before.seo.noindex = !wasIndexable;
      props.Noindex = { type:"checkbox", checkbox:before.seo.noindex };
      Object.assign(after, {
        seo:{ ...before.seo, noindex:race === "noindex-admin-unknown" ? undefined : wasIndexable },
        blocks:before.blocks, imageCaption:before.imageCaption,
      });
    }
    const takeawayName = "To najdôležitejšie";
    const takeawayEdits = [];
    if (race.startsWith("takeaway-")) {
      const plain = content => content ? { type:"doc",version:1,content:[{
        type:"paragraph",content:[{type:"text",text:content}],
      }] } : { type:"doc",version:1,content:[] };
      before.takeaway = race === "takeaway-set" ? "" : "Pôvodné odporúčanie.";
      before.takeawayRichText = plain(before.takeaway);
      props[takeawayName] = { type:"rich_text", rich_text:rich(before.takeaway) };
      Object.assign(after, {
        takeaway:race === "takeaway-clear" ? "" : "Nové odporúčanie.",
        blocks:before.blocks, imageCaption:before.imageCaption, seo:before.seo,
      });
      after.takeawayRichText = plain(after.takeaway);
      if (race === "takeaway-rich") after.takeawayRichText.content[0].content[0].marks = [{type:"bold"}];
    }
    if (replacing) Object.assign(after, {
      image:"/media/" + nextKey, imageKey:nextKey, imageAlt:"Nová fotografia.",
      imageCredit:"Fotografka",imageCreditUrl:"https://example.com/licencia",
    });
    if (race === "rich-supported") {
      h.blocks.push(
        node("bullet-1","bulleted_list_item","Prvá položka"),
        node("bullet-2","bulleted_list_item","Druhá položka"),
        node("numbered-1","numbered_list_item","Jeden"),
      );
      before.blocks.push(
        {id:"bullet-old",type:"bullet-list",items:["Prvá položka","Druhá položka"]},
        {id:"numbered-old",type:"numbered-list",items:["Jeden"]},
      );
      after.blocks.push(
        {id:"bullet-old",type:"bullet-list",items:["Nová položka","Druhá položka"]},
        {id:"numbered-old",type:"numbered-list",items:["Jeden"]},
      );
      after.blocks[1].richText={type:"doc",version:1,content:[{type:"paragraph",content:[
        {type:"text",text:"Nový ",marks:[{type:"bold"},{type:"italic"}]},
        {type:"text",text:"obsah.",marks:[{type:"link",href:"https://psipedia.sk/atlas"}]},
      ]}]};
    }
    vmModules["@/lib/article-store"] = { getManagedArticleById: async () => structuredClone(after) };
    const body = media.projectAdminShadowBody(before);
    const storedHero = { ...before, image:before.image ?? null, imageAlt:before.imageAlt ?? null,
      imageCredit:before.imageCredit ?? null, imageCreditUrl:before.imageCreditUrl ?? null };
    const hero = canonical || race === "old-raw-receipt"
      ? await media.projectAdminShadowHero(storedHero, canonical ? undefined : { sourceIdentity:identity,object },
        canonical ? {siteOrigin:"https://psipedia.sk",object:stableOld} : undefined)
      : importedHero.projectImportedAdminHero(storedHero, object);
    const agreed = await projection.digestArticleEditorialValues(projection.projectAdminArticleEditorialValues(
      before, { body, hero, storedAdminScalars: canonicalCase, ogImage: ogCase ? await ogProof.readNotionArticleOgPointer(h.notion, h.bindings.BUCKET) : undefined },
    ));
    if (race === "remote-manifest") h.blocks.push(
      node("manifest-heading","heading_2","Psipedia bloky"),
      node("manifest-json","code","{}"),
    );
    if (race === "changed-hosted-legacy-acked") props["Titulný obrázok"].files[0].id =
      "e4222222-2222-4222-8222-222222222222";
    const calculate = await loadWriter(h,vmModules,"notionArticlePageContentHash");
    const hash = await calculate(h.notion,h.blocks,after,decodeArticleSeoReceipt(encodeArticleSeoReceipt("0".repeat(64),h.notion)).seo);
    if(sourcesCase)Object.assign(agreed,await projection.digestArticleEditorialValues({sources:previousCitations}));
    if (displayCase) Object.assign(agreed,await projection.digestArticleEditorialValues({ heroDisplay:{image:hero.identity,thumbnail:before.thumbnailImageDisplay,detail:null} }));
    if (breedCase) Object.assign(agreed,await projection.digestArticleEditorialValues({ relatedBreeds:before.relatedBreedIds.map(id=>({breedId:id,pageId:breedPages[id-1].replaceAll("-","")})) }));
    if (authorCase) Object.assign(agreed, await projection.digestArticleEditorialValues({
      author:authorProof.readNotionEditorialAuthor(props),
    }));
    const staleLegacy = race.startsWith("configured-pilot-stale");
    const legacy = staleLegacy ? "0".repeat(64) : hash;
    if(staleLegacy) assert.notEqual(legacy,hash);
    if(race === "configured-pilot-stale-group") {
      h.blocks[2].paragraph.rich_text=rich("Nezávislá úprava v Notione.");
    }
    const receipt = encodeArticleSeoReceipt(legacy,h.notion,undefined,undefined,agreed);
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(`
      CREATE TABLE managed_articles (id INTEGER PRIMARY KEY,status TEXT NOT NULL,updated_at TEXT NOT NULL,published_at TEXT);
      CREATE TABLE article_notion_sync (notion_page_id TEXT PRIMARY KEY,article_id INTEGER NOT NULL,content_hash TEXT NOT NULL,notion_last_edited_time TEXT,last_synced_at TEXT,updated_at TEXT);
      CREATE TABLE article_notion_editorial_outbox (notion_page_id TEXT PRIMARY KEY,article_id INTEGER NOT NULL,article_updated_at TEXT NOT NULL,base_content_hash TEXT NOT NULL,operations_json TEXT NOT NULL,lease_owner TEXT,lease_until TEXT,created_at TEXT,updated_at TEXT);
      INSERT INTO managed_articles VALUES (123,'draft','rev-after',NULL);
    `);
    sqlite.prepare("INSERT INTO article_notion_sync(notion_page_id,article_id,content_hash) VALUES(?,123,?)").run(h.notion.id,receipt);
    if (topicsCase) {
      sqlite.exec("CREATE TABLE article_topics (id INTEGER PRIMARY KEY,label TEXT,is_active INTEGER); CREATE TABLE article_topic_assignments (article_id INTEGER,topic_id INTEGER);");
      for (const [i, opt] of catalogue.entries())
        sqlite.prepare("INSERT INTO article_topics VALUES (?, ?, 1)").run(i + 1, i === 1 && race === "topic-unknown" ? "Neznáma téma" : opt.name);
      for (const topic of after.topics) sqlite.prepare("INSERT INTO article_topic_assignments VALUES (123, ?)").run(topic.id);
    }
    if (authorCase) {
      sqlite.exec(`CREATE TABLE editorial_author_profiles (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL,is_active INTEGER NOT NULL);
        INSERT INTO editorial_author_profiles VALUES (1,'Prvý autor',1),(2,'Nová autorka',1);`);
      if (race === "author-inactive") sqlite.exec("UPDATE editorial_author_profiles SET is_active=0 WHERE id=2");
    }
    if (breedCase) {
      sqlite.exec(`CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY);
        CREATE TABLE breed_notion_workcopy_links(breed_id INTEGER,work_notion_page_id TEXT,work_data_source_id TEXT,status TEXT);
        CREATE TABLE breed_article_relations(breed_id INTEGER,article_id INTEGER);
        INSERT INTO managed_breeds VALUES(1),(2);`);
      for (const [i,page] of breedPages.entries()) {
        sqlite.prepare("INSERT INTO breed_notion_workcopy_links VALUES(?,?,?,'ACTIVE')")
          .run(i+1,page,race === "breed-wrong-source" && i===1 ? source : breedSource);
      }
      for(const id of after.relatedBreedIds) sqlite.prepare("INSERT INTO breed_article_relations VALUES(?,123)").run(id);
    }
    if(displayCase){
      sqlite.exec("ALTER TABLE managed_articles ADD COLUMN thumbnail_display_json TEXT; ALTER TABLE managed_articles ADD COLUMN detail_display_json TEXT");
      sqlite.prepare("UPDATE managed_articles SET thumbnail_display_json=?").run(after.thumbnailImageDisplay?JSON.stringify(after.thumbnailImageDisplay):null);
    }
    let roundTripArticle = after;
    if (roundTrip) {
      sqlite.exec("ALTER TABLE managed_articles ADD COLUMN updated_by TEXT");
      sqlite.prepare("UPDATE managed_articles SET updated_at=?").run(after.updatedAt);
      vmModules["@/lib/article-store"] = { getManagedArticleById: async () => {
        const row = sqlite.prepare("SELECT updated_at, sources_json FROM managed_articles").get();
        return { ...structuredClone(roundTripArticle), updatedAt: row.updated_at, sources: JSON.parse(row.sources_json) };
      } };
      vmModules["./article-editorial-receipt-cas.ts"] = await loadReal("article-editorial-receipt-cas", {
        "./article-editorial-sync-plan.ts": groups,
        "./notion-article-seo-receipt.ts": vmModules["./notion-article-seo-receipt"],
      });
      vmModules["./article-editorial-fixture-scalars.ts"] = await import("../lib/article-editorial-fixture-scalars.ts");
      vmModules["./article-editorial-projection.ts"] = projection;
      vmModules["./article-editorial-sync-plan.ts"] = groups;
    }
    if(sourcesCase){
      sqlite.exec("ALTER TABLE managed_articles ADD COLUMN sources_json TEXT");
      sqlite.prepare("UPDATE managed_articles SET sources_json=?").run(JSON.stringify(after.sources));
    }
    const db = { prepare(sql) {
      return { bind(...args) {
        const parameters = /\?\d+/.test(sql)
          ? [Object.fromEntries(args.map((value, i) => ["?" + (i + 1), value]))] : args;
        return {
        async first() { return sqlite.prepare(sql).get(...parameters) ?? null; },
        async all() { return {success:true,results:sqlite.prepare(sql).all(...parameters)}; },
        async run() {
          if (race === "topic-late-admin" && sql.startsWith("UPDATE article_notion_sync SET"))
            sqlite.exec("UPDATE article_topics SET label='Iný názov' WHERE id=2");
          if (race === "receipt" && sql.startsWith("UPDATE article_notion_sync SET")) {
            sqlite.exec("UPDATE managed_articles SET published_at='future' WHERE id=123");
          }
          return { success:true,meta:{ changes:Number(sqlite.prepare(sql).run(...parameters).changes) } };
        },
      }; } };
    } };
    const platform = h.fetchMock;
    h.fetchMock = async (endpoint,options={}) => {
      if (sourceAppend && options.method === "PATCH" && new URL(endpoint).pathname === "/v1/blocks/"+h.notion.id+"/children") {
        sourceAppendCalls++;
        const operation = JSON.parse(options.body);
        const insertion = operation.children[0];
        assert.equal(operation.after, "citation-1");
        assert.equal(operation.children.length, 1);
        assert.equal(insertion.type, "bulleted_list_item");
        assert.equal(JSON.parse(sqlite.prepare("SELECT operations_json FROM article_notion_editorial_outbox")
          .get().operations_json).structure.appendStarted, true);
        if (race === "source-add-timeout") throw Error("synthetic response not available");
        const block = { ...setupCitation(appendedId, after.sources.at(-1)), last_edited_time: appendedVersion };
        assert.deepEqual(insertion[block.type].rich_text[0].text, block[block.type].rich_text[0].text);
        h.blocks.splice(h.blocks.findIndex(b => b.id === operation.after) + 1, 0, block);
        if (race === "source-add-lost") throw Error("synthetic response not available");
        return Response.json({results:[block],has_more:false,next_cursor:null});
      }
      if ((sourcesCase || race === "configured-pilot-source-drift") &&
          new URL(endpoint).pathname === "/v1/blocks/"+h.notion.id+"/children" &&
          ++sourceBlockReads===2 && ["source-conflict","configured-pilot-source-drift","configured-pilot-source-combined-race"].includes(race)){
        const index=h.blocks.findIndex(b=>b.id==="citation-1");
        h.blocks[index]=setupCitation("citation-1",{label:"Novšia ľudská úprava",url:"https://example.net/new"});
      }
      if(displayCase && new URL(endpoint).pathname === "/v1/data_sources/" + source){
        const options=++displaySchemaReads>1&&race==="display-schema-race"?
          modeOptions.map(o=>o.name==="blur"?{...o,id:"changed-option"}:o):modeOptions;
        return Response.json({object:"data_source",id:source,properties:Object.fromEntries(entries.flatMap(([,cells])=>
          cells.map((name,i)=>[name,i===0?{type:"select",select:{options}}:{type:"number"}])))});
      }
      if (topicsCase && new URL(endpoint).pathname === "/v1/data_sources/" + source) {
        assert.equal(options.method ?? "GET", "GET");
        topicSchemaReads++;
        return Response.json({ object: "data_source", id: source,
          properties: { [topicProperty]: { id: stableTopicPropertyId, type: "multi_select", multi_select: { options: catalogue } } },
        });
      }
      if (race === "rich-partial" && new URL(endpoint).pathname === "/v1/blocks/" + h.notion.id + "/children") {
        return Response.json({ results:structuredClone(h.blocks) });
      }
      const pageUrl = new URL(endpoint).pathname === "/v1/pages/" + h.notion.id;
      if (pageUrl && (options.method ?? "GET") === "GET" && ++datePageReads === 2) {
        if (race === "label-stale") props[dateName].date.start = "2026-12-07";
        if (race === "label-range") props[dateName].date.end = "2026-12-09";
        if (race === "label-missing") delete props[checkboxName];
        if (race === "noindex-malformed") props.Noindex = { type:"rich_text", rich_text:rich("true") };
        if (race === "noindex-missing") delete props.Noindex;
        if (race === "noindex-already-target") props.Noindex.checkbox = after.seo.noindex;
        if (race === "takeaway-remote-marked") props[takeawayName].rich_text[0].annotations = { italic:true };
        if (race === "takeaway-stale") props[takeawayName].rich_text = rich("Medzitým uložené v Notione.");
        if (race === "topic-stale") props[topicProperty].multi_select = [{ ...catalogue[2] }];
        if (race === "breed-mapping-drift") sqlite.exec("UPDATE breed_notion_workcopy_links SET status='ROLLED_BACK' WHERE breed_id=2");
        if (race === "author-remote-drift") props["Redakčný autor"].rich_text = rich("Iná autorka");
        if (race === "author-catalogue-drift") sqlite.exec("UPDATE editorial_author_profiles SET display_name='Iné meno' WHERE id=2");
        if (race === "og-version-drift") ogDrift = true;
        if (race === "canonical-missing") delete props["Canonical URL"];
        if (race === "canonical-stale") props["Canonical URL"].url = "https://psipedia.sk/clanky/suhlasny-novsi-clanok";
      }
      if (options.method === "PATCH" && pageUrl) {
        const updated = JSON.parse(options.body).properties;
        if (topicsCase && Object.hasOwn(updated, stableTopicPropertyId)) {
          assert.deepEqual(Object.keys(updated), [stableTopicPropertyId]);
          const selections = updated[stableTopicPropertyId].multi_select;
          for (const option of selections) assert.deepEqual(Object.keys(option), ["id"]);
          const chosen = selections.map(({ id }) => {
            const option = catalogue.find(opt => opt.id === id);
            assert.ok(option, "must reuse an existing provider option ID");
            return { ...option };
          });
          topicIdEdits.push(updated);
          h.calls.push(["PATCH", new URL(endpoint).pathname]);
          props[topicProperty] = { ...props[topicProperty], multi_select: chosen };
          return Response.json(structuredClone(h.notion));
        }
        assert.ok(!topicsCase || !Object.hasOwn(updated, topicProperty));
        const result = await platform(endpoint,options);
        if (Object.hasOwn(updated,"Noindex")) noindexEdits.push(updated);
        if (displayCase && entries.some(([,cells])=>cells.some(name=>Object.hasOwn(updated,name)))){
          displayEdits.push(updated);
          for(const [,cells] of entries) for(const [i,name] of cells.entries()) if(Object.hasOwn(updated,name)){
            if(i===0){
              const value=updated[name].select;
              if(value) assert.deepEqual(Object.keys(value),["id"]);
              props[name]={type:"select",select:value ? modeOptions.find(o=>o.id===value.id):null};
            }else props[name]={type:"number",number:updated[name].number};
          }
        }
        if (Object.hasOwn(updated,breedProperty)) { breedEdits.push(updated); props[breedProperty].type = "relation"; }
        if (Object.hasOwn(updated,"Autor profil ID") || Object.hasOwn(updated,"Redakčný autor")) {
          authorEdits.push(updated);
          props["Autor profil ID"].type = "number";
          props["Redakčný autor"].type = "rich_text";
        }
        if (Object.hasOwn(updated,"OG obrázok")) { ogEdits.push(updated); props["OG obrázok"].type = "url"; }
        if (Object.hasOwn(updated,"Canonical URL")) {
          canonicalEdits.push(updated);
          h.notion.properties["Canonical URL"].type = "url";
        }
        if (Object.hasOwn(updated,takeawayName)) takeawayEdits.push(updated);
        if (Object.hasOwn(updated,dateName) || Object.hasOwn(updated,checkboxName)) dateEdits.push(updated);
        for (const name of Object.keys(updated)) {
          if (["SEO title","Popis fotografie","Psipedia ID","Alt text obrázka","Kredit fotografie","Perex",
            "Meta description","Hlavné kľúčové slovo","OG title","OG popis","Popis na sociálne siete"].includes(name))
            h.notion.properties[name].type="rich_text";
          if (name === takeawayName) h.notion.properties[name].type = "rich_text";
          if (name === dateName) h.notion.properties[name].type = "date";
          if (name === checkboxName || name === "Noindex") h.notion.properties[name].type = "checkbox";
          if (name === "Názov") h.notion.properties[name].type = "title";
          if (["Hlavný obrázok URL","Zdroj obrázka"].includes(name)) h.notion.properties[name].type="url";
        }
        return result;
      }
      return platform(endpoint,options);
    };
    if (race === "remote") h.blocks[2].paragraph.rich_text=rich("Nezávislá úprava.");
    if (race === "same-hosted-signed") props["Titulný obrázok"].files[0].file.url =
      "https://files.notion.example/private/pes.jpg?X-Amz-Signature=rotated";
    if (race === "changed-hosted-id") props["Titulný obrázok"].files[0].id =
      "e4222222-2222-4222-8222-222222222222";
    if (race === "unsupported") after.blocks.push({ id:"native-new",type:"h3",text:"Nová kapitola" });
    if (race === "marked") after.blocks[1].richText={type:"doc",version:1,content:[{
      type:"paragraph",content:[{type:"text",text:after.blocks[1].content,marks:[{type:"fontSize",value:18}]}],
    }]};
    if (race === "inline-manifest") after.blocks.push({
      id:"native-promo",type:"psipedia-promo",promoKey:"veterinari",variant:"auto",
    });
    if (race === "resume") h.failFinalReceipt = true;
    if (race === "scalar-conflict") props.Perex.rich_text = rich("Novší perex uložený v Notione.");
    const writer = await loadWriter(h,vmModules);
    const run = () => writer({ database:db,bindings:h.bindings,article:after,before,
      editorialFixturePair:(race === "identity" ? "124:" : "123:") + h.notion.id });
    if(displayCase){
      const notionHero=media.projectNotionShadowHero(h.notion,{siteOrigin:"https://psipedia.sk",object:stableOld});
      assert.equal(notionHero?.identity,hero?.identity,race+" preimage");
      assert.ok(displayProof.readNotionEditorialDisplay(props),race+" cells");
    }
    let work = run();
    if (race === "resume") {
      await assert.rejects(work,/synthetic acknowledgement failure/);
      assert.notEqual(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
      h.failFinalReceipt = false;
      work = run();
    }
    if (sourceAppend) {
      if (race === "source-add") {
        assert.equal((await work.catch(error => { throw Error(race + ": " + error.message, { cause: error }); })).updated, true);
        const received = sourceProof.readNotionEditorialPublicSources(h.blocks);
        assert.deepEqual(received.values, after.sources);
        assert.deepEqual(received.ids, ["citation-0", "citation-1", appendedId]);
        const written = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
        assert.equal(written.agreedEditorial.sources, (await projection.digestArticleEditorialValues({ sources: after.sources })).sources);
        const review = { complete: true, articleId: 123, pageId: h.notion.id,
          blocks: h.blocks, receipt: written.publicSourceAppend, desired: previousCitations };
        assert.deepEqual(await sourceProof.proveFixtureSourceRemoval(review), { id: appendedId, version: appendedVersion });
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, receipt: undefined }), undefined);
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, complete: false }), undefined);
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, articleId: 456 }), undefined);
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, pageId: appendedId }), undefined);
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, desired: previousCitations.slice(1) }), undefined);
        for (const override of [{id: h.notion.id}, {last_edited_time: "2026-12-09T20:00:00.002Z"}, {has_children: true}]) {
          const blocks = h.blocks.map(block => block.id === appendedId ? { ...block, ...override } : block);
          assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, blocks }), undefined);
        }
        const edited = h.blocks.map(block => block.id === appendedId
          ? { ...setupCitation(appendedId, { label:"Ľudská úprava", url:after.sources.at(-1).url }), last_edited_time: appendedVersion } : block);
        assert.equal(await sourceProof.proveFixtureSourceRemoval({ ...review, blocks: edited }), undefined);
        assert.equal(sqlite.prepare("SELECT count(*) AS count FROM article_notion_editorial_outbox").get().count, 0);
      } else {
        await assert.rejects(work, /synthetic response not available/);
        await assert.rejects(run(), /APPEND_UNCERTAIN/);
        const retained = JSON.parse(sqlite.prepare("SELECT operations_json FROM article_notion_editorial_outbox").get().operations_json);
        assert.equal(retained.structure.appendStarted, true);
        assert.equal(retained.structure.insertedIds, undefined);
        assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash, receipt);
        assert.notEqual(props["Sync stav"]?.select?.name, "Synchronizované");
        assert.equal(h.blocks.filter(b => b.id === appendedId).length, race === "source-add-lost" ? 1 : 0);
      }
      assert.equal(sourceAppendCalls, 1);
      assert.deepEqual(h.blocks.slice(0, 4).map(b => b.id), ["intro", "heading-a", "paragraph-a", "heading-b"]);
      assert.deepEqual(props["Research zdroje"].relation, [{id:"private-research"}]);
      assert.equal(props["URL Psipedia"].url, null);
      assert.equal(h.calls.some(([verb]) => verb === "DELETE"), false);
    } else if(sourcesCase){
      if(race==="source-in-place" || roundTrip || race==="configured-pilot-source-combined"){
        assert.equal((await work).updated,true);
        const actual=sourceProof.readNotionEditorialPublicSources(h.blocks);
        assert.deepEqual(actual.values,newCitations);
        assert.deepEqual(props["Research zdroje"].relation,[{id:"private-research"}]);
        const patched = h.calls.filter(([verb,path])=>verb==="PATCH"&&path.includes("/blocks/")).map(([,path])=>path);
        assert.deepEqual(patched, combinedSources ? ["/v1/blocks/paragraph-a","/v1/blocks/citation-0"] : ["/v1/blocks/citation-0"]);
        if (combinedSources) {
          assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text,"Nový obsah.");
          assert.equal(props["SEO title"].rich_text[0].plain_text,"Nový SEO");
          assert.equal(props["Popis fotografie"].rich_text[0].plain_text,"Upravený popis.");
          assert.equal(props.Stav.select.name,"Draft");
          assert.equal(props["URL Psipedia"].url,null);
        }
        const next=decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
        const digest=await projection.digestArticleEditorialValues({sources:actual.values});
        assert.equal(next.agreedEditorial.sources,digest.sources);
        if (roundTrip) {
          // A real outbound receipt becomes the inbound baseline on the same
          // fixture page and SQLite row. A Notion edit adds a citation and
          // changes the order without changing a single prose block.
          const prose = structuredClone(h.blocks.slice(0, 4));
          const desired = [newCitations[1], { label:"Tretí zdroj", url:"https://example.net/reference" }, newCitations[0]];
          h.blocks.splice(5, 2, ...desired.map((value, i) => setupCitation("new-citation-" + i, value)));
          h.notion.last_edited_time = "2026-12-09T20:00:59.000Z";
          const inbound = await loadWriter(h, vmModules, "syncInboundEditorialFixture");
          const pull = () => inbound(db, h.bindings, structuredClone(h.notion), {
            pair: { articleId: 123, notionPageId: h.notion.id.replaceAll("-", "") }, group: "sources",
            requireUnapprovedDraft: true,
          });
          let outboundMutations = h.calls.filter(([verb]) => verb === "PATCH").length;
          assert.equal(await pull(), "updated");
          const stored = sqlite.prepare("SELECT status, published_at, sources_json FROM managed_articles").get();
          assert.deepEqual(JSON.parse(stored.sources_json), desired);
          assert.equal(stored.status, "draft");
          assert.equal(stored.published_at, null);
          assert.equal(props["URL Psipedia"].url, null);
          assert.deepEqual(h.blocks.slice(0, 4), prose);
          assert.deepEqual(props["Research zdroje"].relation, [{id:"private-research"}]);
          const returned = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
          assert.deepEqual({ ...returned.agreedEditorial }, { ...next.agreedEditorial,
            ...await projection.digestArticleEditorialValues({ sources: desired }) });
          assert.equal(await pull(), "unchanged");

          // The inbound receipt changes the agreed group, not the legacy hash.
          // Save again in Admin through the same configured draft writer.
          assert.equal(returned.hash, next.hash);
          assert.notEqual(await calculate(h.notion,h.blocks,after,returned.seo), returned.hash);
          const beforeNext = await vmModules["@/lib/article-store"].getManagedArticleById();
          const finalSources = [{label:"Spresnený zdroj",url:"https://example.net/reference-v2"},...desired.slice(1)];
          roundTripArticle = {
            ...beforeNext, updatedAt:new Date(Date.parse(beforeNext.updatedAt)+1000).toISOString(),
            sources:finalSources, blocks:beforeNext.blocks.map(block=>block.id==="paragraph-a"
              ? {...block,content:"Ďalšia úprava v Admine."} : block),
          };
          sqlite.prepare("UPDATE managed_articles SET updated_at=?,sources_json=?")
            .run(roundTripArticle.updatedAt,JSON.stringify(finalSources));
          const saveAgain = await writer({database:db,bindings:h.bindings,article:roundTripArticle,before:beforeNext,
            editorialFixturePair:"123:"+h.notion.id});
          assert.equal(saveAgain.updated,true);
          assert.deepEqual(sourceProof.readNotionEditorialPublicSources(h.blocks)?.values,finalSources);
          assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text,"Ďalšia úprava v Admine.");
          assert.equal(props.Stav.select.name,"Draft");
          assert.equal(props["Dátum publikácie"].date,null);
          assert.equal(props["URL Psipedia"].url,null);
          assert.equal(await pull(),"unchanged");
          outboundMutations = h.calls.filter(([verb]) => verb === "PATCH").length;

          // If both editors subsequently change the same source list, do not
          // overwrite either author or acknowledge a false completion.
          const local = JSON.stringify([desired[0]]);
          sqlite.prepare("UPDATE managed_articles SET sources_json=?").run(local);
          h.blocks.splice(5, 3, setupCitation("conflicting-citation", desired[1]));
          const conflictingRemote = structuredClone(h.blocks);
          const confirmed = sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash;
          await assert.rejects(pull(), /FIXTURE_REVIEW_REQUIRED/);
          assert.equal(sqlite.prepare("SELECT sources_json FROM managed_articles").get().sources_json, local);
          assert.deepEqual(h.blocks, conflictingRemote);
          assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash, confirmed);
          assert.equal(h.calls.filter(([verb]) => verb === "PATCH").length, outboundMutations);
          assert.equal(sqlite.prepare("SELECT count(*) AS count FROM article_notion_editorial_outbox").get().count, 0);
        }
      }else{
        await assert.rejects(work,/SOURCES_STRUCTURE_UNSUPPORTED|SOURCES_PREIMAGE_CHANGED|PROJECTION_INCOMPLETE|BLOCK_CONFLICT|BASELINE_CONFLICT/);
        assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
        assert.equal(h.calls.some(([verb])=>verb==="PATCH"),false);
      }
    } else if (["display-set","display-change","display-clear"].includes(race)){
      assert.equal((await work).updated,true);
      assert.equal(displayEdits.length,1);
      const actual=displayProof.readNotionEditorialDisplay(props);
      assert.deepEqual(actual,{thumbnail:after.thumbnailImageDisplay,detail:null});
      assert.equal(props["Hlavný obrázok URL"].url,"https://psipedia.sk/media/"+key);
      assert.equal(props["URL Psipedia"].url,null);
      const next=decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const digest=await projection.digestArticleEditorialValues({heroDisplay:{image:hero.identity,...actual}});
      assert.equal(next.agreedEditorial.heroDisplay,digest.heroDisplay);
    } else if (displayCase){
      await assert.rejects(work,/PROJECTION_INCOMPLETE|DISPLAY_SCHEMA_UNVERIFIED/);
      assert.equal(h.calls.some(([verb])=>verb==="PATCH"),false);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
    } else if (["breed-set","breed-change","breed-clear"].includes(race)) {
      assert.equal((await work).updated,true);
      assert.deepEqual(breedEdits,[{[breedProperty]:{relation:after.relatedBreedIds.map(id=>({id:breedPages[id-1]}))}}]);
      assert.equal(props["URL Psipedia"].url,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const expected = await projection.digestArticleEditorialValues({relatedBreeds:after.relatedBreedIds.map(id=>({breedId:id,pageId:breedPages[id-1].replaceAll("-","")}))});
      assert.equal(next.agreedEditorial.relatedBreeds,expected.relatedBreeds);
    } else if (breedCase) {
      await assert.rejects(work,/PROJECTION_INCOMPLETE|BREED_PREIMAGE_CHANGED/);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
      assert.equal(h.calls.some(([verb]) => verb==="PATCH"),false);
    } else if (["author-set","author-change","author-unlink"].includes(race)) {
      assert.equal((await work).updated,true);
      assert.equal(authorEdits.length,1);
      assert.deepEqual(Object.keys(authorEdits[0]).sort(), ["Autor profil ID","Redakčný autor"].sort());
      const actual = authorProof.readNotionEditorialAuthor(props);
      assert.deepEqual(actual,{profileId:after.authorProfileId,byline:after.author});
      assert.deepEqual(props.Autor.people,[{id:"private"}]);
      assert.equal(props["URL Psipedia"].url,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const readback = await projection.digestArticleEditorialValues({author:actual});
      assert.equal(next.agreedEditorial.author,readback.author);
    } else if (authorCase) {
      await assert.rejects(work,/PROJECTION_INCOMPLETE|AUTHOR_PREIMAGE_CHANGED|PROPERTY_CONFLICT/);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
      assert.equal(h.calls.some(([verb]) => verb === "PATCH"),false);
    } else if (["og-set","og-change","og-clear"].includes(race)) {
      assert.equal((await work).updated, true);
      const url = after.seo.ogImage ? "https://psipedia.sk" + after.seo.ogImage : null;
      assert.deepEqual(ogEdits, [{ "OG obrázok":{ url } }]);
      assert.equal(props["OG obrázok"].url, url);
      assert.equal(props["Titulný obrázok"].files[0].id, file);
      assert.equal(props["URL Psipedia"].url, null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const actual = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props, {
        ogImage:await ogProof.readNotionArticleOgPointer(h.notion, h.bindings.BUCKET),
      }));
      assert.ok(Object.hasOwn(actual,"ogImage"));
      assert.equal(next.agreedEditorial.ogImage,actual.ogImage);
      assert.equal(next.agreedEditorial.hero,agreed.hero);
      assert.deepEqual(mediaWrites,[]);
    } else if (ogCase) {
      await assert.rejects(work, /PROJECTION_INCOMPLETE|OG_PREIMAGE_CHANGED/);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash, receipt);
      assert.equal(h.calls.some(([verb]) => verb === "PATCH"), false);
      assert.deepEqual(mediaWrites,[]);
    } else if (["canonical-set", "canonical-change", "canonical-clear"].includes(race)) {
      assert.equal((await work).updated, true);
      assert.deepEqual(canonicalEdits, [{ "Canonical URL": { url: after.seo.canonicalUrl ?? null } }]);
      assert.equal(props["Canonical URL"].url, after.seo.canonicalUrl ?? null);
      assert.equal(props.Slug.rich_text[0].plain_text, before.slug);
      assert.equal(props["URL Psipedia"].url, null);
      assert.equal(props["Dátum publikácie"].date, null);
      assert.equal(props.Stav.select.name, "Ready");
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const actual = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      assert.ok(Object.hasOwn(actual, "canonicalOverride"));
      assert.equal(next.agreedEditorial.canonicalOverride, actual.canonicalOverride);
      assert.equal(next.agreedEditorial.hero, agreed.hero);
    } else if (canonicalCase) {
      await assert.rejects(work, race === "canonical-stale" ? /PROPERTY_CONFLICT/ : /PROJECTION_INCOMPLETE/);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash, receipt);
      assert.equal(h.calls.some(([verb]) => verb === "PATCH"), false);
    } else if (["topic-set", "topic-change", "topic-clear"].includes(race)) {
      assert.equal((await work).updated, true);
      assert.deepEqual(topicIdEdits, [{ [stableTopicPropertyId]: { multi_select: race === "topic-clear" ? [] : [{ id: "opt-b" }] } }]);
      assert.equal(topicSchemaReads, 3);
      assert.equal(props["Dátum publikácie"].date, null);
      assert.equal(props["URL Psipedia"].url, null);
      assert.equal(props.Stav.select.name, "Ready");
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      assert.equal(next.agreedEditorial.topics, expected.topics);
      assert.notEqual(next.agreedEditorial.topics, agreed.topics);
      assert.equal(next.agreedEditorial.body, agreed.body);
    } else if (topicsCase) {
      const expected = { "topic-unknown": /TOPIC_OPTION_UNKNOWN/, "topic-bad-id": /TOPIC_SELECTION_UNVERIFIED/,
        "topic-stale": /PROPERTY_CONFLICT/, "topic-late-admin": /MAPPING_CONFLICT/ };
      await assert.rejects(work, expected[race], race);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash, receipt);
      if (race === "topic-late-admin") assert.equal(topicIdEdits.length, 1);
      else assert.equal(h.calls.some(([verb]) => verb === "PATCH"), false);
    } else if (["takeaway-set","takeaway-change","takeaway-clear"].includes(race)) {
      assert.equal((await work).updated,true);
      assert.equal(props[takeawayName].rich_text.map(part=>part.plain_text).join(""),after.takeaway);
      assert.equal(takeawayEdits.length,1);
      assert.deepEqual(Object.keys(takeawayEdits[0]),[takeawayName]);
      assert.equal(props["Dátum publikácie"].date,null);
      assert.equal(props["URL Psipedia"].url,null);
      assert.equal(props.Stav.select.name,"Ready");
      assert.equal(props["Odoslať na Psipedia"].checkbox,true);
      assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text,"Obsah prvej kapitoly.");
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      assert.ok(Object.hasOwn(expected,"takeaway"));
      assert.equal(next.agreedEditorial.takeaway,expected.takeaway);
      assert.notEqual(next.agreedEditorial.takeaway,agreed.takeaway);
      assert.equal(next.agreedEditorial.body,agreed.body);
    } else if (["noindex-set","noindex-clear","noindex-already-target"].includes(race)) {
      assert.equal((await work).updated,true);
      assert.equal(props.Noindex.checkbox,after.seo.noindex);
      assert.deepEqual(noindexEdits,race === "noindex-already-target" ? [] : [{ Noindex:{ checkbox:after.seo.noindex } }]);
      assert.equal(props["Dátum publikácie"].date,null);
      assert.equal(props["URL Psipedia"].url,null);
      assert.equal(props.Stav.select.name,"Ready");
      assert.equal(props["Odoslať na Psipedia"].checkbox,true);
      assert.equal(sqlite.prepare("SELECT published_at FROM managed_articles").get().published_at,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      assert.equal(next.agreedEditorial.noindex,expected.noindex);
      assert.notEqual(next.agreedEditorial.noindex,agreed.noindex);
      assert.equal(next.agreedEditorial.hero,agreed.hero);
    } else if (["label-set","label-change","label-clear","label-toggle"].includes(race)) {
      assert.equal((await work).updated,true);
      const day = after.contentUpdatedAt?.slice(0,10) ?? null;
      assert.equal(props[dateName].date?.start ?? null,day);
      assert.equal(props[checkboxName].checkbox,after.showUpdated);
      assert.deepEqual(dateEdits, [{
        ...(before.contentUpdatedAt === after.contentUpdatedAt ? {} : { [dateName]:{ date:day ? { start:day } : null } }),
        ...(before.showUpdated === after.showUpdated ? {} : { [checkboxName]:{ checkbox:after.showUpdated } }),
      }],race);
      assert.equal(props["Dátum publikácie"].date,null);
      assert.equal(props["URL Psipedia"].url,null);
      assert.equal(props.Stav.select.name,"Ready");
      assert.equal(props["Odoslať na Psipedia"].checkbox,true);
      assert.equal(sqlite.prepare("SELECT published_at FROM managed_articles").get().published_at,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      assert.equal(next.agreedEditorial.updatedLabel,expected.updatedLabel);
      assert.notEqual(next.agreedEditorial.updatedLabel,agreed.updatedLabel);
      assert.equal(next.agreedEditorial.body,agreed.body);
    } else if (race === "scalar-only") {
      assert.equal((await work).updated, true);
      assert.equal(props["Názov"].title[0].plain_text, after.title);
      assert.equal(props.Perex.rich_text[0].plain_text, after.excerpt);
      assert.equal(props.Slug.rich_text[0].plain_text, before.slug);
      assert.equal(props["URL Psipedia"].url, null);
      assert.equal(props["Dátum publikácie"].date, null);
      assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text, "Obsah prvej kapitoly.");
      assert.equal(props["Popis fotografie"].rich_text[0].plain_text, before.imageCaption);
      assert.equal(props["SEO title"].rich_text[0].plain_text, before.seo.title);
      assert.equal(props["Meta description"].rich_text[0].plain_text, after.seo.description);
      assert.equal(props["OG title"].rich_text[0].plain_text, after.seo.ogTitle);
      assert.equal(props["OG popis"].rich_text[0].plain_text, after.seo.ogDescription);
      assert.deepEqual(props["Hlavné kľúčové slovo"].rich_text, []);
      assert.deepEqual(props["Popis na sociálne siete"].rich_text, []);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      const check = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues(props));
      for (const group of ["title", "excerpt", "socialCaption", "metaDescription", "focusKeyword", "ogTitle", "ogDescription"])
        assert.equal(next.agreedEditorial[group], check[group], group);
      assert.equal(next.agreedEditorial.body, agreed.body);
    } else if (["configured-pilot-checklist-seo","configured-pilot-checklist-paragraph"].includes(race)) {
      assert.equal((await work).updated, true);
      assert.equal(props["SEO title"].rich_text[0].plain_text, "Nový SEO");
      assert.deepEqual(h.blocks.slice(4).map(block => [block.id,block.type,block.to_do.checked]),
        [["todo-1","to_do",true],["todo-2","to_do",false]]);
      assert.deepEqual(h.calls.filter(([verb,path])=>verb==="PATCH"&&path.includes("/blocks/")).map(([,path])=>path),
        race.endsWith("-seo") ? [] : ["/v1/blocks/paragraph-a"]);
      assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text,
        race.endsWith("-seo") ? "Obsah prvej kapitoly." : "Nový obsah.");
      assert.equal(props.Stav.select.name,"Draft");
      assert.equal(props["Dátum publikácie"].date,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      if (race.endsWith("-seo")) assert.equal(next.agreedEditorial.body, agreed.body);
      else assert.notEqual(next.agreedEditorial.body, agreed.body);
      assert.notEqual(next.agreedEditorial.seoTitle, agreed.seoTitle);
    } else if (race === "configured-pilot-source-preserve") {
      assert.equal((await work).updated,true);
      assert.equal(h.blocks[2].paragraph.rich_text[0].plain_text,"Nový obsah.");
      const citations=sourceProof.readNotionEditorialPublicSources(h.blocks);
      assert.deepEqual(citations?.values,previousCitations);
      assert.deepEqual(citations?.ids,["citation-0","citation-1"]);
      assert.deepEqual(h.calls.filter(([verb,path])=>verb==="PATCH"&&path.includes("/blocks/")).map(([,path])=>path),
        ["/v1/blocks/paragraph-a"]);
      assert.equal(props["Dátum publikácie"].date,null);
    } else if (["none","configured-pilot","configured-pilot-stale-legacy-hash","resume","replace","replace-empty","same-hosted-signed","rich-supported"].includes(race)) {
      assert.equal((await work).updated,true);
      assert.equal(h.blocks[2].paragraph.rich_text.map(item=>item.plain_text).join(""),"Nový obsah.");
      if (race === "rich-supported") {
        assert.equal(h.blocks[2].paragraph.rich_text[0].annotations.bold,true);
        assert.equal(h.blocks[2].paragraph.rich_text[0].annotations.italic,true);
        assert.equal(h.blocks[2].paragraph.rich_text[1].text.link.url,"https://psipedia.sk/atlas");
        assert.deepEqual(h.blocks.slice(4).map(x=>x.id),["bullet-1","bullet-2","numbered-1"]);
        const importBody = await loadWriter(h,vmModules,"convertBodyBlocks");
        const restored = media.projectAdminShadowBody(importBody(h.blocks));
        assert.ok(restored);
        assert.deepEqual(restored, media.projectAdminShadowBody(after));
      }
      assert.equal(props["SEO title"].rich_text[0].plain_text,"Nový SEO");
      assert.equal(props["Popis fotografie"].rich_text[0].plain_text,"Upravený popis.");
      if (replacing) {
        assert.equal(props["Hlavný obrázok URL"].url,"https://psipedia.sk/media/" + nextKey);
        assert.equal(props["Titulný obrázok"].files.length,0);
        assert.equal(props["Alt text obrázka"].rich_text[0].plain_text,"Nová fotografia.");
        assert.equal(props["Kredit fotografie"].rich_text[0].plain_text,"Fotografka");
        assert.equal(props["Zdroj obrázka"].url,"https://example.com/licencia");
        if (race === "replace") {
          assert.ok(oldReads >= 4);
          assert.deepEqual(await h.bindings.BUCKET.head(key),stableOld);
        }
      } else assert.equal(props["Titulný obrázok"].files[0].id,file);
      assert.equal(props["Dátum publikácie"].date,null);
      assert.equal(props["URL Psipedia"].url,null);
      const next = decodeArticleSeoReceipt(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash);
      for (const group of ["body","hero","seoTitle"]) assert.notEqual(next.agreedEditorial[group],agreed[group]);
      if (!canonical) {
        const observed = await importedHero.projectImportedNotionHero(h.notion);
        const remote = await projection.digestArticleEditorialValues(
          projection.projectNotionArticleEditorialValues(props, { hero:observed }),
        );
        assert.equal(observed.identity,"notion-file-sha256:" + notionSourceHash);
        assert.equal(next.agreedEditorial.hero,remote.hero);
      }
      assert.equal(sqlite.prepare("SELECT count(*) AS count FROM article_notion_editorial_outbox").get().count,0);
    } else {
      const expected = {
        "configured-pilot-approved": /FIXTURE_PAIR_MISMATCH/, "configured-pilot-stale-group": /FIXTURE_BASELINE_CONFLICT/, "configured-pilot-source-drift": /STRUCTURE_CONFLICT/, "configured-pilot-checklist-body": /UNSUPPORTED_CHECKLIST_CHANGE/,
        remote:/CONFLICT/, identity:/FIXTURE_PAIR_MISMATCH/, unsupported:/UNSUPPORTED_BLOCK_INSERT_DELETE/,
        receipt:/MAPPING_CONFLICT/, "replace-hosted":/HERO_IDENTITY_NOT_REVERSIBLE/,
        "rich-partial":/BLOCK_READ_INCOMPLETE/, marked:/PROJECTION_INCOMPLETE/, "inline-manifest":/PROJECTION_INCOMPLETE/,
        "remote-manifest":/PROJECTION_INCOMPLETE/, "changed-hosted-id":/CONFLICT/,
        "missing-hosted-proof":/PROJECTION_INCOMPLETE/, "old-raw-receipt":/BASELINE_CONFLICT/,
        "changed-hosted-legacy-acked":/BASELINE_CONFLICT/, "mismatched-hosted-proof":/BASELINE_CONFLICT/,
        "foreign-url":/PROJECTION_INCOMPLETE/, "changed-old-object":/PRIOR_HERO_CHANGED/,
        "scalar-conflict": /CONFLICT/, "short-perex": /PEREX_REVIEW_REQUIRED/,
        "label-stale": /PROPERTY_CONFLICT/, "label-range": /PROJECTION_INCOMPLETE/,
        "label-time": /PROJECTION_INCOMPLETE/, "label-missing": /PROJECTION_INCOMPLETE/,
        "noindex-malformed": /PROJECTION_INCOMPLETE/, "noindex-missing": /PROJECTION_INCOMPLETE/,
        "noindex-admin-unknown": /PROJECTION_INCOMPLETE/, "takeaway-rich": /PROJECTION_INCOMPLETE/,
        "takeaway-remote-marked": /PROJECTION_INCOMPLETE/, "takeaway-stale": /PROPERTY_CONFLICT/,
      };
      await assert.rejects(work,expected[race],race);
      assert.equal(sqlite.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,receipt);
      if (race !== "receipt" && race !== "changed-old-object") assert.equal(h.calls.some(([verb]) => verb==="PATCH"),false,race);
      else {
        assert.equal(sqlite.prepare("SELECT count(*) AS count FROM article_notion_editorial_outbox").get().count,1);
        assert.notEqual(props["Sync stav"]?.select?.name,"Synchronizované");
        if (race === "changed-old-object") {
          const journal = JSON.parse(sqlite.prepare("SELECT operations_json FROM article_notion_editorial_outbox").get().operations_json);
          assert.equal(journal.propertyBefore["Hlavný obrázok URL"], "https://psipedia.sk/media/" + key);
          assert.ok(!Object.hasOwn(journal.properties,"Titulný obrázok"));
        }
      }
    }
    assert.deepEqual(mediaWrites,[],race);
    if (race === "replace-hosted") {
      assert.equal(props["Titulný obrázok"].files[0].id,file);
      assert.equal(props["Hlavný obrázok URL"].url,null);
    }
    sqlite.close();
  }
});

test("topic option witness rejects schema ambiguity, replacement and the wrong source", async () => {
  const { proveEditorialTopicOptions } = await import("../lib/article-editorial-fixture-topic-witness.ts");
  const sourceId = "e2222222-2222-4222-8222-222222222222";
  const name = "Témy článku", id = "topic-prop";
  const options = [{ id: "first", name: "Výchova" }, { id: "second", name: "Výživa" }];
  const page = { id, type: "multi_select", multi_select: [options[0]] };
  const make = values => ({ object: "data_source", id: sourceId,
    properties: { [name]: { id, type: "multi_select", multi_select: { options: values } } },
  });
  const first = proveEditorialTopicOptions(make(options), sourceId, page, ["Výživa"]);
  assert.deepEqual(first.desired, [options[1]]);
  assert.throws(() => proveEditorialTopicOptions(make([...options, { id: "other", name: "Vychova" }]),
    sourceId, page, ["Výživa"]), /SCHEMA_AMBIGUOUS/);
  assert.throws(() => proveEditorialTopicOptions(make([options[0], { ...options[1], id: "new-id" }]),
    sourceId, page, ["Výživa"], { ...first, admin: "test" }), /SCHEMA_CHANGED/);
  assert.throws(() => proveEditorialTopicOptions({ ...make(options), id: "d2222222-2222-4222-8222-222222222222" },
    sourceId, page, ["Výživa"]), /SCHEMA_UNVERIFIED/);
  assert.throws(() => proveEditorialTopicOptions(make(options), sourceId, { ...page, id: "wrong" }, ["Výživa"]),
    /SCHEMA_UNVERIFIED/);
  const schema = make(options);
  schema.properties.Other = { id };
  assert.throws(() => proveEditorialTopicOptions(schema, sourceId, page, ["Výživa"]), /SCHEMA_UNVERIFIED/);
});

for (const status of ["published", "scheduled"]) {
  test(`a scoped ${status} property write cannot acknowledge a Notion body that has not transferred`, async () => {
    const h = setup();
    h.notion.properties["Odoslať na Psipedia"].checkbox = false;
    h.notion.properties["Popis fotografie"] = { id: "caption", type: "rich_text", rich_text: rich("Pôvodný popis") };
    let saved = {
      ...h.article, status, publishedAt: "2026-10-01T08:03:00Z",
      category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
      relatedBreedIds: [], topics: [], excerpt: "Zachovaný článok.", imageCaption: "Pôvodný popis",
    };
    let writes = 0;
    let mappingWrites = 0;
    const prepare = h.db.prepare.bind(h.db);
    h.db.prepare = (sql) => {
      if (!sql.trimStart().startsWith("INSERT INTO article_notion_sync")) return prepare(sql);
      return { bind(pageId, articleId, revision, receipt, syncedAt) { return { async run() {
        assert.equal(pageId, h.mapping.notion_page_id);
        assert.equal(articleId, h.mapping.article_id);
        h.mapping.content_hash = receipt;
        h.mapping.notion_last_edited_time = revision;
        h.mapping.last_synced_at = syncedAt;
        mappingWrites++;
        return { meta: { changes: 1 } };
      } }; } };
    };
    const sweep = await loadWriter(h, {
      "@/lib/article-store": {
        getManagedArticleById: async () => saved,
        updateManagedArticle: async (id, data, actor, _before, guard) => {
          assert.equal(id, saved.id);
          assert.equal(guard.status, status);
          assert.equal(guard.updatedAt, saved.updatedAt);
          writes++;
          saved = { ...saved, ...data, updatedBy: actor, updatedAt: "rev-" + writes };
          return saved;
        },
      },
      "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
    }, "runNotionArticleSyncSweep");
    const bindings = { ...h.bindings, NOTION_PROFILE_AUTHORITY_MODE: "validated-text" };
    const send = (eventType, ...changedPropertyIds) => sweep({
      database: h.db, bindings, targetPageId: h.notion.id, eventType, changedPropertyIds,
    });
    const body = () => send("page.content_updated");
    const caption = () => send("page.properties_updated", "caption");
  
    assert.equal((await body()).updated, 1);
    h.notion.properties["Popis fotografie"].rich_text = rich("Samostatná zmena popisu");
    assert.equal((await caption()).updated, 1);
    assert.equal((await body()).unchanged, 1, "an unchanged body echo remains a no-op");
    assert.equal(writes, 2);
  
    const priorReceipt = h.mapping.content_hash;
    const oldIntro = saved.intro;
    h.blocks[0].paragraph.rich_text = rich("Nový, zatiaľ neprenesený úvod upravený spolu s popisom.");
    h.notion.properties["Popis fotografie"].rich_text = rich("Nový popis fotografie");
    assert.equal((await caption()).updated, 1);
    assert.equal(saved.imageCaption, "Nový popis fotografie");
    assert.equal(saved.intro, oldIntro);
    assert.equal(mappingWrites, 3);
    const scopedReceipt = h.mapping.content_hash;
    assert.equal((await body()).updated, 1, "the next signed body event is not a redundant echo");
    assert.equal(scopedReceipt, priorReceipt, "the property write must not acknowledge the pending body");
    assert.equal(saved.intro, "Nový, zatiaľ neprenesený úvod upravený spolu s popisom.");
    assert.equal(saved.slug, h.article.slug);
    assert.equal(saved.status, status);
    assert.equal(saved.publishedAt, "2026-10-01T08:03:00Z");
    assert.equal((await body()).unchanged, 1, "echo after the real body transfer is a no-op");
    assert.equal(writes, 4);
  });
}


for (const status of ["draft", "published"]) {
  test(`Notion webhook imports public bibliography toggle children into a ${status} article only`, async () => {
    const h = setup();
    h.notion.properties.Stav.select.name = status === "published" ? "Publikované" : "Ready";
    h.notion.properties.Perex = { id: "excerpt-id", type: "rich_text", rich_text: rich("Samostatný perex článku.") };
    h.journal.deleted = true;
    const toggle = (id, heading) => ({
      ...node(id, "heading_2", heading), has_children: true,
      heading_2: { rich_text: rich(heading), is_toggleable: true },
    });
    h.blocks.push(
      toggle("public-sources", status === "published" ? "Zdroje a fotografie" : "Zdroje a literatúra"),
      { ...node("private-toggle", "toggle", "Interné podklady"), has_children: true },
      node("end-of-public-body", "heading_2", "Pred publikovaním"),
      toggle("private-tail-sources", "Zdroje"),
    );
    const link = (label, href) => ({ ...rich(label)[0], href, text: { content: label, link: { url: href } } });
    const bullet = (id, records) => ({ ...node(id, "bulleted_list_item", ""), bulleted_list_item: { rich_text: records } });
    const fci = bullet("fci", [link("FCI – platný štandard", "https://www.fci.be/standards/14?lang=en&edition=1")]);
    const photo = bullet("photo", [
      ...rich("Fotografia v texte: "),
      link("originál", "https://commons.example.test/photo.jpg"),
      ...rich(", "),
      link("licencia", "https://creativecommons.org/licenses/by/2.0/"),
      ...rich("."),
    ]);
    const privateNote = bullet("note", rich("Interná neverejná poznámka."));
    const privateNest = { ...bullet("nested", [link("Interný odkaz", "https://example.test/private")]), has_children: true };
    const previousFetch = h.fetchMock;
    const requests = [];
    let complete = true;
    h.fetchMock = (url, init) => {
      const route = new URL(url);
      if (route.pathname === "/v1/blocks/public-sources/children") {
        assert.equal(init?.method ?? "GET", "GET");
        const cursor = route.searchParams.get("start_cursor");
        requests.push(cursor);
        return cursor === "next"
          ? Response.json(complete ? { results: [photo, { ...fci, id: "duplicate" }, privateNote, privateNest], has_more: false, next_cursor: null }
            : { results: [photo] })
          : Response.json({ results: [fci], has_more: true, next_cursor: "next" });
      }
      assert.ok(!/private-toggle\/children|private-tail-sources\/children|nested\/children/.test(route.pathname),
        "the importer must never request descendants of private or nested containers");
      return previousFetch(url, init);
    };
    const original = {
      ...h.article, status, publishedAt: status === "published" ? "2026-10-01T08:03:00Z" : null,
      category: "Výživa", portalSection: "starostlivost", portalSubpage: "vyziva",
      relatedBreedIds: [], topics: [], image: "/original.webp", imageKey: "original.webp",
      sources: [{ label: "Existujúci zdroj Adminu", url: "https://example.test/existing" }],
    };
    let stored = original;
    let writes = 0;
    const sweep = await loadWriter(h, {
      "@/lib/public-editorial-guard": {
        isPrivateEditorialArticleHeading: value => value === "Pred publikovaním",
      },
      "@/lib/article-store": {
        getManagedArticleById: async () => stored,
        updateManagedArticle: async (id, data) => {
          assert.equal(id, original.id);
          writes++;
          stored = { ...stored, ...data };
          return stored;
        },
      },
      "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
    }, "runNotionArticleSyncSweep");
    const run = () => sweep({ database: h.db, bindings: { ...h.bindings, NOTION_ARTICLES_DATA_SOURCE_ID: "synthetic-articles" },
      targetPageId: h.notion.id, eventType: "page.content_updated" });
    assert.equal((await run()).updated, 1);
    // Published imports re-read the full snapshot to guard against concurrent edits.
    assert.deepEqual(requests, status === "published" ? [null, "next", null, "next"] : [null, "next"]);
    const lists = stored.blocks.filter(block => block.type === "bullet-list");
    assert.deepEqual(JSON.parse(JSON.stringify(lists.map(block => block.items))), [[
      "[FCI – platný štandard](https://www.fci.be/standards/14?lang=en&edition=1)",
      "Fotografia v texte: [originál](https://commons.example.test/photo.jpg), [licencia](https://creativecommons.org/licenses/by/2.0/).",
    ]]);
    assert.doesNotMatch(JSON.stringify(stored.blocks), /Interná neverejná|Interný odkaz|Interné podklady/);
    for (const key of ["status", "publishedAt", "id", "slug", "imageKey", "sources"]) assert.deepEqual(stored[key], original[key], key);
    complete = false;
    assert.equal((await run()).failed, 1);
    assert.equal(writes, 1, "an incomplete child listing must not replace stored article content");
  });
}



const slugDiagnostic = "Slug už používa iný článok v Psipedii. Zmeň slug v Notione alebo prepojenie vyrieš ručne.";

function draftCollisionFixture() {
  const h = setup();
  h.notion.last_edited_time = "2026-12-10T10:02:00Z";
  h.notion.properties.Stav.select.name = "Draft";
  const article = {
    ...h.article, publishedAt: null, category: "Výživa", portalSection: "starostlivost",
    portalSubpage: "vyziva", relatedBreedIds: [], excerpt: "Pôvodný perex uložený v Admine.",
    updatedAt: "2026-12-10T10:00:00Z",
  };
  return { h, article };
}

test("stale same-page draft slug diagnostic repairs only an exact committed receipt, never article content", async () => {
  for (const mode of ["exact", "different-hash", "fresh-admin", "archived-during-reread", "different-id", "unapproved", "unrelated-error"]) {
    const { h, article } = draftCollisionFixture();
    h.notion.properties["Sync stav"] = { select: { name: "Chyba" } };
    h.notion.properties["Sync chyba"] = { rich_text: rich(mode === "unrelated-error" ? "Iná chyba" : slugDiagnostic) };
    const overrides = {
      "@/lib/article-store": {
        getManagedArticleById: async (id) => id === article.id ? article : null,
        updateManagedArticle: async () => { throw Error("unexpected article update"); },
        createManagedArticle: async () => { throw Error("unexpected article create"); },
      },
      "@/lib/article-promo": { preserveArticlePromoBlocks: (_old, incoming) => incoming },
    };
    const hash = await loadWriter(h, overrides, "notionArticlePageContentHash");
    h.mapping.content_hash = await hash(h.notion, h.blocks, article, null);
    if (mode === "different-hash") h.mapping.content_hash = "different-revision";
    if (mode === "fresh-admin") { article.updatedBy = "editor@psipedia.sk"; article.updatedAt = "2026-12-10T11:00:00Z"; }
    if (mode === "different-id") h.notion.properties["Psipedia ID"].rich_text = rich("999");
    if (mode === "unapproved") h.notion.properties["Odoslať na Psipedia"].checkbox = false;
    if (mode === "archived-during-reread") {
      // The first GET is the sweep target. The second GET is the recheck.
      let reads = 0;
      const original = h.fetchMock;
      h.fetchMock = async (endpoint, options = {}) => {
        if (new URL(endpoint).pathname === "/v1/pages/" + h.notion.id && (options.method ?? "GET") === "GET" && ++reads === 2) {
          h.notion.archived = true;
        }
        return original(endpoint, options);
      };
    }
    const before = structuredClone(article);
    const previousMapping = structuredClone(h.mapping);
    const sweep = await loadWriter(h, overrides, "runNotionArticleSyncSweep", { ...console, error() {}, warn() {} });
    const result = await sweep({ database: h.db, bindings: h.bindings, targetPageId: h.notion.id });
    // The existing pending-Admin guard counts a held revision as failed but
    // must not issue a Notion diagnostic write or overwrite any content.
    assert.equal(result.unchanged, mode === "fresh-admin" ? 0 : 1, mode);
    assert.equal(result.failed, mode === "fresh-admin" ? 1 : 0, mode);
    assert.deepEqual(article, before, mode);
    assert.deepEqual(h.mapping, previousMapping, mode);
    assert.equal(h.calls.some(([kind]) => kind === "sql-run"), false, mode);
    const patches = h.calls.filter(([method]) => method === "PATCH");
    assert.equal(patches.length, mode === "exact" ? 1 : 0, mode);
    assert.equal(h.notion.properties["Sync stav"].select.name, mode === "exact" ? "Synchronizované" : "Chyba", mode);
    if (mode === "exact") {
      assert.deepEqual(h.notion.properties["Sync chyba"].rich_text, []);
      assert.equal(h.notion.properties["Psipedia ID"].rich_text[0].plain_text, "123");
      assert.equal(h.notion.properties["Posledný sync"].date.start, previousMapping.last_synced_at);
    }
  }
});

test("concurrent draft insert loser cannot overwrite a committed same-page receipt or adopt another draft", async () => {
  for (const mode of ["same-page-same-hash", "no-mapping", "different-hash", "claimed-other-id", "wrong-slug"]) {
    const { h, article } = draftCollisionFixture();
    // The incoming page has no ID until the winning worker acknowledges it.
    h.notion.properties["Psipedia ID"].rich_text = mode === "claimed-other-id" ? rich("999") : [];
    let committed = false;
    const originalPrepare = h.db.prepare.bind(h.db);
    h.db.prepare = (sql) => {
      if (sql.includes("SELECT article_id, content_hash, last_synced_at FROM article_notion_sync")) {
        return { bind(pageId) { return { async first() {
          assert.equal(pageId, h.notion.id);
          return committed && mode !== "no-mapping" ? { ...h.mapping } : null;
        } }; } };
      }
      if (sql.includes("SELECT id, portal_section FROM managed_articles WHERE slug")) {
        return { bind() { return { async all() { return { results: [] }; } }; } };
      }
      return originalPrepare(sql);
    };
    const createConflict = Error("UNIQUE constraint failed: managed_articles.slug");
    const overrides = {
      "@/lib/article-store": {
        getManagedArticleById: async (id) => id === article.id ? article : null,
        createManagedArticle: async () => {
          committed = true;
          if (mode === "wrong-slug") article.slug = "unrelated-draft";
          throw createConflict;
        },
        isArticleSlugConflict: (error) => error === createConflict,
        updateManagedArticle: async () => { throw Error("unexpected article update"); },
        deleteManagedArticle: async () => { throw Error("unexpected article deletion"); },
      },
    };
    const hash = await loadWriter(h, overrides, "notionArticlePageContentHash");
    h.mapping.content_hash = mode === "different-hash" ? "other-content" : await hash(h.notion, h.blocks, undefined, null);
    const sweep = await loadWriter(h, overrides, "runNotionArticleSyncSweep", { ...console, error() {}, warn() {} });
    const result = await sweep({ database: h.db, bindings: h.bindings, targetPageId: h.notion.id });
    assert.equal(committed, true, mode);
    assert.equal(result.unchanged, mode === "same-page-same-hash" ? 1 : 0, mode);
    assert.equal(result.failed, mode === "same-page-same-hash" ? 0 : 1, mode);
    assert.equal(h.calls.some(([kind]) => kind === "sql-run"), false, mode);
    assert.equal(h.calls.filter(([method]) => method === "PATCH").length, mode === "same-page-same-hash" ? 0 : 1, mode);
    if (mode !== "same-page-same-hash")
      assert.equal(h.notion.properties["Sync chyba"].rich_text[0].plain_text, slugDiagnostic, mode);
  }
});


test("review-only Notion page with send checked and no ID does not create an Admin draft", async () => {
  const { h } = draftCollisionFixture();
  h.notion.properties.Stav.select.name = "Na kontrolu";
  h.notion.properties["Psipedia ID"].rich_text = [];
  h.notion.properties["Odoslať na Psipedia"].checkbox = true;
  const originalPrepare = h.db.prepare.bind(h.db);
  h.db.prepare = (sql) => {
    if (sql.includes("SELECT article_id, content_hash, last_synced_at FROM article_notion_sync") ||
        sql.includes("SELECT id FROM managed_articles WHERE slug = ? AND status = 'published'")) {
      return { bind() { return { async first() { return null; } }; } };
    }
    return originalPrepare(sql);
  };
  const sweep = await loadWriter(h, {
    "@/lib/article-store": {
      getManagedArticleById: async () => { throw Error("unexpected mapped article"); },
      createManagedArticle: async () => { throw Error("review-only must not create"); },
      updateManagedArticle: async () => { throw Error("review-only must not update"); },
    },
  }, "runNotionArticleSyncSweep", { ...console, error() {} });
  const result = await sweep({ database: h.db, bindings: h.bindings, targetPageId: h.notion.id });
  assert.equal(result.unchanged, 1);
  assert.equal(result.created, 0);
  assert.equal(result.failed, 0);
  assert.equal(h.calls.some(([kind]) => kind === "sql-run" || kind === "PATCH"), false);
});
