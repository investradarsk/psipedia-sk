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
const sourceProof = await import("../lib/article-editorial-fixture-sources.ts");
const initialSources=[{label:"Pôvodný zdroj",url:"https://example.com/old"}];
const nextSources=[{label:"Nový zdroj",url:"https://example.com/reference?a=1#note"},{label:"Druhý zdroj",url:"https://example.org/study"}];
const citationBlock=(v,i)=>({id:"citation-"+i,type:"bulleted_list_item",bulleted_list_item:{rich_text:[{type:"text",plain_text:v.label,href:v.url,text:{content:v.label,link:{url:v.url}}}]}});
const displayProof = await import("../lib/article-editorial-fixture-display.ts");
const breedProof = await import("../lib/article-editorial-fixture-breeds.ts");
const breedWork = "e9222222-2222-4222-8222-222222222222";
const breedPages = ["a9222222-2222-4222-8222-222222222222","b9222222-2222-4222-8222-222222222222"];
const breedCell = ids => ({ "Prepojené plemená":{type:"relation",relation:ids.map(id => ({id}))} });
const authorProof = await import("../lib/article-editorial-fixture-author.ts");
const ogProof = await import("../lib/article-editorial-fixture-og.ts");
const heroProof = await import("../lib/article-editorial-imported-hero.ts");
const { notionArticleMainImageSource } = await import("../lib/notion-article-image-source.ts");
const scalars = await import("../lib/article-editorial-fixture-scalars.ts");
const canonicalProof = await import("../lib/seo-canonical-url.ts");
const { isIsoDay } = await import("../lib/article-publication-dates.ts");
const editorial = await import("../lib/editorial-content.ts");
const blockCodec = await import("../lib/article-blocks.ts");
const publicGuard = await import("../lib/public-editorial-guard.ts");
const topicFixture = await import("../lib/article-editorial-fixture-topics.ts");
const { getArticleTopicsByArticleId, normalizeArticleTopicKey } = await import("../lib/article-topics.ts");
const { notionEditorialPropertyText } = await import("../lib/notion-article-content-plan.ts");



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

const hostedFile = "f4444444-4444-4444-8444-444444444444";
const formerFile = "f5555555-5555-4555-8555-555555555555";
const oldKey = "articles/2026/f6666666-6666-4666-8666-666666666666.png";
const host = "prod-files-secure.s3.us-west-2.amazonaws.com";
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x11]);
const hashFile = id => crypto.subtle.digest("SHA-256", new TextEncoder().encode("notion-file:" + id))
  .then(bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join(""));
function heroProps(fileId, signed = "initial", caption = "Nový popis", domain = host) {
  const fullRich = value => ({ type: "rich_text", rich_text: value
    ? [{ type: "text", plain_text: value, text: { content: value } }] : [] });
  return {
    "Hlavný obrázok URL": { type: "url", url: null },
    "Titulný obrázok": { type: "files", files: fileId ? [{ type: "file", id: fileId,
      file: { url: `https://${domain}/article.png?temporary=${signed}` } }] : [] },
    "Alt text obrázka": fullRich(fileId ? "Nový alt" : ""),
    "Popis fotografie": fullRich(fileId ? caption : ""),
    "Kredit fotografie": fullRich(fileId ? "Nový autor" : ""),
    "Zdroj obrázka": { type: "url", url: fileId ? "https://example.com/credit" : null },
  };
}

const scalarCells = {
  title: ["Názov", "title"], excerpt: ["Perex", "rich_text"], socialCaption: ["Popis na sociálne siete", "rich_text"],
  seoTitle: ["SEO title", "rich_text"], metaDescription: ["Meta description", "rich_text"],
  focusKeyword: ["Hlavné kľúčové slovo", "rich_text"], ogTitle: ["OG title", "rich_text"],
  ogDescription: ["OG popis", "rich_text"], noindex: ["Noindex", "checkbox"], canonicalOverride: ["Canonical URL", "url"],
};
function scalarCell(group, value) {
  const [name, type] = scalarCells[group];
  return { [name]: type === "checkbox" ? { type, checkbox: value }
    : type === "url" ? { type, url: value } : { type, [type]: rich(value).rich_text } };
}

function labelCells(day, show) {
  return {
    "Dátum poslednej aktualizácie": { type: "date", date: day === null ? null : { start: day, end: null, time_zone: null } },
    "Zobraziť aktualizáciu": { type: "checkbox", checkbox: show },
  };
}

const takeawayName = "To najdôležitejšie";
function takeawayCell(value, annotations) {
  return { [takeawayName]: { type: "rich_text", rich_text: value ? [{
    type: "text", plain_text: value, text: { content: value }, ...(annotations ? { annotations } : {}),
  }] : [] } };
}

const topicName = "Témy článku";
const topicLabels = ["Výživa", 'Výcvik "A"', "Šteňatá", "Zdravie"];
const topicsCell = (labels, extra) => ({ [topicName]: { type: "multi_select", multi_select: labels.map((name, i) => ({ id: "option" + i, name, color: "default" })), ...extra } });

const ogName = "OG obrázok";
const ogOldKey = "articles/2026/f1111111-1111-4111-8111-111111111111.webp";
const ogNewKey = "articles/2026/f0000000-0000-4000-8000-000000000000.webp";
const siteOg = key => "https://psipedia.sk/media/" + key;
const ogCell = url => ({ [ogName]: { type: "url", url } });

const displayKey = "articles/2026/16a59650-1b62-442d-aaf6-528ed34ff50c.jpg";
const crop = {mode:"crop",x:25,y:59,zoom:1.75};
const layoutCells = (thumbnail,detail) => Object.fromEntries(
  Object.entries(displayProof.editorialDisplayCells).flatMap(([name,cells]) =>
    cells.map((cell,i) => [cell, i===0 ? {type:"select",select:(name==="thumbnail"?thumbnail:detail)?.mode ?
      {name:(name==="thumbnail"?thumbnail:detail).mode} : null} :
      {type:"number",number:(name==="thumbnail"?thumbnail:detail)?.[["","x","y","zoom"][i]] ?? null}]))
);
async function setup({ expected = "Notion SEO", d1Title = "Old SEO", race = "", body = false, remoteBody = draftBody,
  hero = false, targetFile = hostedFile, previousFile = formerFile, domain = host, captionOnly = false,
  group = "seoTitle", previousScalar = "Baseline pre vybrané pole", canonicalBase = previousScalar, rawNotion,
  label = false, labelDay = "2024-02-29", labelShow = true, rawLabel,
  previousLabelDate = "2024-02-28T00:00:00.000Z", previousLabelShow = 0,
  takeaway = false, takeawayText = "Nové stručné zhrnutie", rawTakeaway,
  previousTakeaway = "Pôvodné stručné zhrnutie", previousTakeawayRich = null,
  topics = false, targetTopicLabels = [topicLabels[2], topicLabels[1]], rawTopics, previousTopics = [1, 2], inactiveTopics = [],
  sources = false, targetSources = nextSources, beforeSources = initialSources, duplicateSources = false,
  display = false, displayClear = false, rawDisplay,
  breeds = false, breedTarget = [breedPages[1]],
  author = false, targetAuthorId = 2, targetByline = "Nová autorka",
  ogImage = false, ogUrl = siteOg(ogNewKey), previousOgKey = ogOldKey, rawOg, previousOgUrl, invalidOgHead,
} = {}) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE managed_articles (
    id INTEGER PRIMARY KEY, slug TEXT, status TEXT, published_at TEXT, updated_at TEXT, updated_by TEXT,
    seo_title TEXT, meta_description TEXT, canonical_url TEXT, blocks_json TEXT, image_key TEXT, intro TEXT, intro_rich_text_json TEXT,
    image_url TEXT, image_alt TEXT, image_caption TEXT, image_credit TEXT, image_credit_url TEXT, og_image_key TEXT, og_image_url TEXT, image_display TEXT,
    title TEXT DEFAULT 'Pôvodný titul', excerpt TEXT DEFAULT 'Pôvodný perex článku', social_caption TEXT DEFAULT 'Pôvodná sociálna veta',
    focus_keyword TEXT DEFAULT 'pôvodné slovo', og_title TEXT DEFAULT 'Pôvodný OG titul', og_description TEXT DEFAULT 'Pôvodný OG popis',
    noindex INTEGER DEFAULT 0, content_updated_at TEXT, show_updated_label INTEGER DEFAULT 0,
    takeaway TEXT DEFAULT '', takeaway_rich_text_json TEXT, author TEXT, author_profile_id INTEGER, thumbnail_display_json TEXT, detail_display_json TEXT, sources_json TEXT
  );
  CREATE TABLE relations (article_id INTEGER, breed_id INTEGER);
  INSERT INTO relations VALUES (123, 32);
  `);
  sql.exec(read("drizzle/0044_notion_article_sync.sql"));
  sql.exec(read("drizzle/0138_article_editorial_outbox.sql"));
  if (topics) sql.exec(read("drizzle/0104_article_topics.sql"));
  sql.prepare("INSERT INTO managed_articles (id, slug, status, published_at, updated_at, updated_by, seo_title, meta_description, canonical_url, blocks_json, image_key, intro, intro_rich_text_json, image_url, image_alt, image_caption, image_credit, image_credit_url, og_image_key, image_display) VALUES (?, 'draft', 'draft', NULL, ?, 'original', ?, 'other SEO', 'https://psipedia.sk/original', 'blocks', 'image', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'og-original', 'cover')").run(id, revision, d1Title);
  if (body) sql.prepare("UPDATE managed_articles SET intro=?, blocks_json=?").run(oldBody.intro, JSON.stringify(oldBody.blocks));
  const objects = new Map(), downloads = [], uploads = [], heads = new Map();
  const bucket = {
    async head(key) {
      const count = (heads.get(key) ?? 0) + 1;
      heads.set(key, count);
      const object = objects.get(key);
      if (key === ogNewKey && object && (race === "og-head-before" && count >= 2 || race === "og-head-after" && count >= 3))
        return { ...object, version: "replaced-version", etag: "replaced-etag" };
      return object;
    },
    async put(key, bytes, metadata) {
      uploads.push({ key, bytes, metadata });
      objects.set(key, { key, customMetadata: race === "hero-bad-head"
        ? { source: "wrong" } : metadata.customMetadata });
    },
    async delete() { throw new Error("HISTORIC_MEDIA_TOUCHED"); },
  };
  if (hero) {
    const sourceHash = previousFile ? await hashFile(previousFile) : null;
    if (sourceHash) objects.set(oldKey, { key: oldKey,
      customMetadata: { source: "notion-sync", notionSourceHash: sourceHash } });
    sql.prepare("UPDATE managed_articles SET image_url=?, image_key=?, image_alt=?, image_caption=?, image_credit=?, image_credit_url=?")
      .run(previousFile ? "/media/" + oldKey : null, previousFile ? oldKey : null,
        previousFile ? "Starý alt" : null, previousFile ? "Starý popis" : null, null, null);
  }
  const initialHero = hero ? heroProof.projectImportedAdminHero({
    image: previousFile ? "/media/" + oldKey : null, imageKey: previousFile ? oldKey : null,
    imageAlt: previousFile ? "Starý alt" : null, imageCaption: previousFile ? "Starý popis" : null,
    imageCredit: null, imageCreditUrl: null,
  }, objects.get(oldKey)) : undefined;
  const scalarColumn = scalars.articleFixtureScalarColumn(group);
  if (group !== "seoTitle") sql.prepare(`UPDATE managed_articles SET ${scalarColumn}=?`).run(previousScalar);
  if (label) sql.prepare("UPDATE managed_articles SET content_updated_at=?, show_updated_label=?")
    .run(previousLabelDate, previousLabelShow);
  if (takeaway) sql.prepare("UPDATE managed_articles SET takeaway=?, takeaway_rich_text_json=?")
    .run(previousTakeaway, previousTakeawayRich);
  if (topics) {
    const insert = sql.prepare("INSERT INTO article_topics VALUES (?, ?, ?, ?, ?, 'now', 'now', 'editor', 'editor')");
    for (const [i, label] of topicLabels.entries())
      insert.run(i + 1, "slug-" + i, label, normalizeArticleTopicKey(label), inactiveTopics.includes(i + 1) ? 0 : 1);
    const assign = sql.prepare("INSERT INTO article_topic_assignments VALUES (?, ?, ?)");
    for (const topic of previousTopics) assign.run(id, topic, "created-" + topic);
    sql.prepare("INSERT INTO managed_articles (id) VALUES (?)").run(456);
    assign.run(456, 1, "other-article");
  }
  let initialOg;
  if (ogImage) {
    for (const key of [ogOldKey, ogNewKey]) objects.set(key, { key, version: "version-1", etag: "etag-1", size: 256,
      httpMetadata: { contentType: "image/webp" } });
    const former = { ogImageUrl: previousOgUrl === undefined ? previousOgKey === null ? null : "/media/" + previousOgKey : previousOgUrl,
      ogImageKey: previousOgKey };
    sql.prepare("UPDATE managed_articles SET og_image_url=?, og_image_key=?" +
      (hero ? "" : ", image_url='/media/hero', image_alt='unchanged ALT'"))
      .run(former.ogImageUrl, former.ogImageKey);
    initialOg = await ogProof.readAdminArticleOgPointer(former, { head: async key => objects.get(key) });
    if (invalidOgHead) {
      if (invalidOgHead === "missing") objects.delete(ogNewKey);
      else {
        const original = objects.get(ogNewKey);
        const invalid = { ...original, ...(invalidOgHead === "type" ? { httpMetadata: { contentType: "text/plain" } }
          : invalidOgHead === "key" ? { key: ogOldKey } : { [invalidOgHead]: "" }) };
        objects.set(ogNewKey, invalid);
      }
    }
  }
  if(sources){
    sql.prepare("UPDATE managed_articles SET sources_json=?").run(JSON.stringify(beforeSources));
    const item={id:"citation-heading",type:"heading_2",heading_2:{rich_text:[{type:"text",plain_text:"Zdroje",text:{content:"Zdroje",link:null}}]}};
    remoteBody=[...remoteBody,item,...targetSources.map(citationBlock)];
  }
  let displayImage;
  if (display) {
    const object = {key:displayKey,version:"r2-v1",etag:"tag",size:500,httpMetadata:{contentType:"image/jpeg"}};
    objects.set(displayKey,object);
    displayImage = bodyProof.canonicalShadowHeroIdentity(displayKey,object);
    sql.prepare("UPDATE managed_articles SET image_url=?, image_key=?,thumbnail_display_json=?")
      .run("/media/"+displayKey,displayKey,displayClear ? JSON.stringify(crop) : null);
  }
  if (breeds) {
    sql.exec(`CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY);
      CREATE TABLE breed_notion_workcopy_links(breed_id INTEGER,work_notion_page_id TEXT,work_data_source_id TEXT,status TEXT);
      CREATE TABLE breed_article_relations(breed_id INTEGER,article_id INTEGER,created_at TEXT,created_by TEXT,PRIMARY KEY(article_id,breed_id));
      INSERT INTO managed_breeds VALUES(31),(32);
      INSERT INTO breed_article_relations VALUES(31,123,'original','editor'),(31,555,'unchanged','editor');`);
    for (const [i,page] of breedPages.entries())
      sql.prepare("INSERT INTO breed_notion_workcopy_links VALUES (?,?,?,'ACTIVE')").run(31+i,page,breedWork);
  }
  const oldAuthor = { profileId:1, byline:"Prvý autor" };
  if (author) {
    sql.exec(`CREATE TABLE editorial_author_profiles (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL,is_active INTEGER NOT NULL);
      INSERT INTO editorial_author_profiles VALUES (1,'Prvý autor',1),(2,'Nová autorka',1);
      UPDATE managed_articles SET author='Prvý autor', author_profile_id=1;`);
  }
  const old = await projection.digestArticleEditorialValues({ seoTitle: d1Title || null,
    ...(author ? { author:oldAuthor } : {}),
    ...(sources?{sources:beforeSources}:{}),
    ...(display ? {heroDisplay:{image:displayImage,thumbnail:displayClear?crop:null,detail:null}} : {}),
    ...(breeds ? { relatedBreeds:[{breedId:31,pageId:breedPages[0].replaceAll("-","")}] } : {}),
    ...(ogImage ? projection.projectAdminArticleEditorialValues({}, { ogImage: initialOg }) : {}),
    ...(topics ? { topics: previousTopics.map(i => topicLabels[i - 1]).sort() } : {}),
    ...(takeaway ? { takeaway: previousTakeaway || null } : {}),
    ...(label ? projection.projectAdminArticleEditorialValues({
      contentUpdatedAt: previousLabelDate, showUpdated: previousLabelShow === 1,
    }) : {}),
    ...(group !== "seoTitle" ? scalars.projectArticleFixtureScalarRow(group, canonicalBase) : {}),
    ...(body ? projection.projectAdminArticleEditorialValues({}, { body: bodyProof.projectAdminShadowBody(oldBody) }) : {}),
    ...(hero ? projection.projectAdminArticleEditorialValues({}, { hero: initialHero }) : {}),
  });
  const sha = "a".repeat(64);
  const hash = "seo2:" + JSON.stringify({ hash: sha, seo: {}, agreedEditorial: old });
  sql.prepare("INSERT INTO article_notion_sync VALUES (?, ?, 'notion-clock', ?, 'ack', 'created', 'row-clock')").run(pageId, id, hash);
  const photoCells = (signed, caption) => {
    const cells = heroProps(targetFile, signed, caption, domain);
    return captionOnly ? { ...cells, "Alt text obrázka": { type: "rich_text", rich_text: [{ type: "text", plain_text: "Starý alt", text: { content: "Starý alt" } }] },
      "Kredit fotografie": rich(""), "Zdroj obrázka": { type: "url", url: null } } : cells;
  };
  const notionPage = { id: pageId, last_edited_time: "remote-revision", parent: { type: "data_source_id", data_source_id: dataSource },
    properties: { "Psipedia ID": rich(String(id)), Slug: rich("draft"), Stav: { type: "select", select: { name: "Draft" } },
      "Dátum publikácie": { type: "date", date: null }, "URL Psipedia": { type: "url", url: null }, ...(rawNotion !== undefined ? rawNotion : scalarCell(group, expected)),
      ...(label ? rawLabel ?? labelCells(labelDay, labelShow) : {}), ...(takeaway ? rawTakeaway ?? takeawayCell(takeawayText) : {}), ...(topics ? rawTopics ?? topicsCell(targetTopicLabels) : {}), ...(display ? { ...rawDisplay ?? layoutCells(displayClear ? null : crop, null),
        "Titulný obrázok":{type:"files",files:[]},
        "Hlavný obrázok URL":{type:"url",url:"https://psipedia.sk/media/"+displayKey},
      } : {}), ...(breeds ? breedCell(breedTarget) : {}), ...(author ? {
        "Autor profil ID":{ type:"number", number:targetAuthorId },
        "Redakčný autor":{ type:"rich_text", rich_text: targetByline ? [{type:"text",plain_text:targetByline,text:{content:targetByline}}] : [] },
        Autor:{ type:"people", people:[{ id:"unchanged" }] },
      } : {}), ...(ogImage ? rawOg ?? ogCell(ogUrl) : {}), ...(hero ? photoCells("initial", "Nový popis") : {}) } };
  const writes = [];
  let insideBatch = false;
  const db = { async batch(statements) {
    if (race === "topic-catalog") sql.exec("UPDATE article_topics SET label='Téma premenovaná' WHERE id=3");
    if (race === "topic-old-set") sql.prepare("INSERT INTO article_topic_assignments VALUES (?, 4, 'other-editor')").run(id);
    if (race === "topic-cas-version") sql.exec("UPDATE managed_articles SET updated_at='other-editor' WHERE id=123");
    if (race === "topic-cas-mapping") sql.exec("UPDATE article_notion_sync SET content_hash='different'");
    if (race === "topic-cas-outbox") sql.prepare("INSERT INTO article_notion_editorial_outbox VALUES (?, ?, ?, ?, '{}', NULL, NULL, 'created', 'updated')").run(pageId, id, revision, hash);
    if (race === "topic-cas-published") sql.exec("UPDATE managed_articles SET status='published', published_at='now' WHERE id=123");
    if (race === "topic-batch-fail") sql.exec("CREATE TRIGGER reject_fixture_insert BEFORE INSERT ON article_topic_assignments BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
    sql.exec("BEGIN");
    insideBatch = true;
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      sql.exec("COMMIT");
      if (race === "topic-post-read") sql.exec("DELETE FROM article_topic_assignments WHERE article_id=123 AND topic_id=3");
      return results;
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    } finally { insideBatch = false; }
  }, prepare(query) {
    return { bind(...args) {
      const statement = sql.prepare(query);
      const params = query.includes("?1") ? [Object.fromEntries(args.map((a, i) => ["?" + (i + 1), a]))] : args;
      return {
        async first() { return statement.get(...params) ?? null; },
        async all() { return { success: true, results: statement.all(...params) }; },
        async run() {
          if (!insideBatch && query.includes("UPDATE managed_articles")) {
            if (race === "mapping") sql.exec("UPDATE article_notion_sync SET content_hash='different'");
            if (race === "admin-version") sql.exec("UPDATE managed_articles SET updated_at='other-editor'");
            if (race === "outbox") sql.prepare("INSERT INTO article_notion_editorial_outbox VALUES (?, ?, ?, ?, '{}', NULL, NULL, 'created', 'updated')").run(pageId, id, revision, hash);
            if (race === "published") sql.exec("UPDATE managed_articles SET published_at='now'");
            if (race === "takeaway-target-text") sql.exec("UPDATE managed_articles SET takeaway='rád prepisuje'");
            if (race === "takeaway-target-rich") sql.exec("UPDATE managed_articles SET takeaway_rich_text_json='{}'");
            if (race === "source-list-race") sql.prepare("UPDATE managed_articles SET sources_json=?").run(JSON.stringify(nextSources.slice(1)));
            if (race === "display-image-race") sql.exec("UPDATE managed_articles SET image_url='different'");
            if (race === "author-rename") sql.exec("UPDATE editorial_author_profiles SET display_name='Zmenené meno' WHERE id=2");
            if (race === "author-admin-race") sql.exec("UPDATE managed_articles SET author='Iný autor'");
            if (race === "og-pointer-url") sql.exec("UPDATE managed_articles SET og_image_url=NULL");
            if (race === "og-pointer-key") sql.exec("UPDATE managed_articles SET og_image_key=NULL");
            if (race === "label-target-date") sql.exec("UPDATE managed_articles SET content_updated_at=NULL");
            if (race === "label-target-show") sql.exec("UPDATE managed_articles SET show_updated_label=1");
            if (race === "scalar-race") sql.prepare(`UPDATE managed_articles SET ${scalarColumn}=?`).run("súbežná úprava");
            if (race === "hero-pointer-cas") sql.exec("UPDATE managed_articles SET image_url=NULL, image_key=NULL");
          }
          const result = statement.run(...params);
          if (race === "combined-revision-changed" && query.includes("UPDATE article_notion_sync") && result.changes)
            notionPage.last_edited_time = "later-notion-edit";
          if (race === "combined-admin-race" && query.includes("UPDATE managed_articles") && query.includes("image_caption") && result.changes)
            sql.prepare("UPDATE managed_articles SET seo_title=? WHERE id=?").run("Súbežný titulok po uložení fotky", id);
          if (race === "og-post-read" && query.includes("UPDATE managed_articles"))
            sql.exec("UPDATE managed_articles SET og_image_url=NULL, og_image_key=NULL");
          if (race === "takeaway-post-read" && query.includes("UPDATE managed_articles"))
            sql.exec("UPDATE managed_articles SET takeaway='nová zmena po zápise', takeaway_rich_text_json=NULL");

          if (race === "label-post-read" && query.includes("UPDATE managed_articles")) sql.exec("UPDATE managed_articles SET show_updated_label=0");

          writes.push([query, Number(result.changes)]);
          if (race === "readback" && query.includes("UPDATE managed_articles")) sql.exec(body
            ? "UPDATE managed_articles SET intro='Interleaved edit', intro_rich_text_json=NULL"
            : "UPDATE managed_articles SET seo_title='interleaved'");
          if (race === "hero-post-pointer" && query.includes("UPDATE managed_articles")) sql.exec("UPDATE managed_articles SET image_url=NULL, image_key=NULL");
          if (race === "hero-same-id-different-pointer" && query.includes("UPDATE managed_articles")) {
            const alias = "articles/2026/f7777777-7777-4777-8777-777777777777.png";
            objects.set(alias, { ...objects.get(uploads[0].key), key: alias });
            sql.prepare("UPDATE managed_articles SET image_url=?, image_key=?").run("/media/" + alias, alias);
          }
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
    } };
  } };
  const row = () => sql.prepare("SELECT * FROM managed_articles WHERE id = 123").get();
  const mapping = () => sql.prepare("SELECT * FROM article_notion_sync").get();
  const getManagedArticleById = async () => ({ id, slug: row().slug, status: row().status,
    publishedAt: row().published_at, updatedAt: row().updated_at, seo: { title: row().seo_title || undefined },
    topics: topics ? await getArticleTopicsByArticleId(db, id) : undefined,
    blocks:duplicateSources?[{type:"h2",text:"Zdroje"}]:undefined,
    relatedBreedIds:breeds ? await breedProof.readEditorialBreedAssignments(db,id) : undefined });
  // Load the real store entry and scoped SQL branch, while the unrelated
  // legacy full-save branch has no injected dependencies and cannot run.
  const store = read("lib/article-store.ts");
  const take = (source, begin, end) => source.slice(source.indexOf(begin), source.indexOf(end, source.indexOf(begin)));
  const replaceImports = source => source.replace(/await import\("([^"]+)"\)/g, 'deps["$1"]');
  const deps = { "./article-editorial-shadow-media.ts": bodyProof, "./article-editorial-projection.ts": projection,
    "./article-editorial-imported-hero.ts": heroProof, "./article-editorial-fixture-scalars.ts": scalars, "./article-editorial-fixture-topics.ts": topicFixture,
    "./seo-canonical-url.ts": canonicalProof, "./article-editorial-fixture-og.ts": ogProof, "./article-editorial-fixture-author.ts": authorProof, "./article-editorial-fixture-breeds.ts":breedProof, "./article-editorial-fixture-display.ts":displayProof, "./article-editorial-fixture-sources.ts":sourceProof };
  const normalize = take(store, "function normalizeArticleSeoTitle(", "async function normalizeInput(");
  const section = replaceImports(normalize + take(store, "type FixtureScalarGuard = ", "\n/**\n * Calendar-only scheduling adapter"))
    .replace("export async function updateManagedArticle", "async function updateManagedArticle");
  const normalizeArgs = { ...editorial, ...blockCodec, getArticleTopicsByArticleId, isIsoDay, hasCompletePublicPhotoCredit: publicGuard.hasCompletePublicPhotoCredit };
  const updateManagedArticle = new Function("requireD1Binding", "ensureArticleStore", "ArticleUpdateConflictError",
    "deps", ...Object.keys(normalizeArgs), stripTypeScriptTypes(section) + "\nreturn updateManagedArticle;")(
    () => db, async () => {}, class extends Error { constructor() { super("CAS_CONFLICT"); } }, deps, ...Object.values(normalizeArgs));
  const source = read("lib/notion-article-sync.ts");
  const converter = [
    take(source, "function normalizeText(", "function propertyRecord("),
    take(source, "function notionTopicNames(", "function normalizeText("),
    take(source, "function blockPayload(", "type NotionArticlePlacement"),
    take(source, "function isStartHeading(", "function estimateReadingMinutes("),
    take(source, "async function getBlockChildren(", "function notionTextValue("),
    take(source, "const MAX_REMOTE_IMAGE_BYTES", "function flagEnabled("),
    take(source, "function safeRemoteImageUrl(", "type PreparedNotionImage"),
    take(source, "async function sha256(", "async function loadMapping("),
  ].join("\n");
  const inbound = source.slice(source.indexOf("type InboundEditorialFixture"), source.indexOf("  if (bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR)", source.indexOf("type InboundEditorialFixture")))
    .replace(/await import\("([^"]+)"\)/g, "deps[\"$1\"]") + "throw Error('LEGACY_ENTRY');\n}";
  let requests = 0, blockReads = 0;
  const converterArgs = {
    selectProperty: (page, name) => page.properties?.[name]?.select?.name ?? "",
    SITE_URL:"https://psipedia.sk",
    isInternalArticleInstructionText: publicGuard.isInternalArticleInstructionText,
    isNotionOnlySocialDraftHeading: publicGuard.isNotionOnlySocialDraftHeading,
    isPhotoAttributionHeading: publicGuard.isPhotoAttributionHeading,
    isPrivateEditorialArticleHeading: publicGuard.isPrivateEditorialArticleHeading,
    notionArticleMainImageSource,
    notionEditorialPropertyText,
    fetch: async (target, options) => {
      downloads.push({ target, options });
      if (race === "hero-redirect") return new Response(null, { status: 302, headers: { location: "https://example.com/outside.png" } });
      if (race === "hero-bad-bytes") return new Response("not a supported image");
      return new Response(png, { headers: { "content-type": "image/png" } });
    },
    ...editorial,
  };
  const sweep = source.slice(source.indexOf("export async function runNotionArticleSyncSweep("))
    .replace("export async function", "async function")
    .replace(/await import\("([^"]+)"\)/g, 'deps["$1"]');
  const sweepDeps = {
    flagEnabled: value => value === "true",
    listReadyNotionPages: async () => [notionPage],
    notionPageMustSkipInboundSync: async () => false,
    recordNotionTransfer: async () => {},
    MAX_EDITORIAL_UPDATES_PER_SWEEP: 20,
    console: { error() {}, warn() {} },
  };
  const sync = new Function("deps", "loadMapping", "getManagedArticleById", "notionRequest", "decodeArticleSeoReceipt",
    "updateManagedArticle", "SYNC_ACTOR", "structuredClone", ...Object.keys(converterArgs), ...Object.keys(sweepDeps),
    stripTypeScriptTypes(converter + inbound + sweep) + "\nreturn { one: syncOneNotionPage, batch: syncInboundEditorialFixtureBatch, sweep: runNotionArticleSyncSweep };")({
    ...deps,
    "@/lib/notion-article-editorial-shadow": shadow,
    "./article-editorial-sync-plan.ts": plan,
    "./article-editorial-receipt-cas.ts": receipt,
  }, async () => mapping(), getManagedArticleById, async (_bindings, path) => {
    if (path.startsWith("/blocks/")) {
      assert.ok(body || sources);
      if (race === "truncated") return { results: remoteBody, has_more: true, next_cursor: null };
      if (path.includes("start_cursor")) return { results: remoteBody.slice(1), has_more: false, next_cursor: null };
      blockReads++;
      const first = race === "body-preimage" && blockReads === 2 || race === "body-postimage" && blockReads === 3
        ? notionBlock("intro", "paragraph", "Iná zmena úvodu") : remoteBody[0];
      return { results: [first], has_more: true, next_cursor: "fixture-next" };
    }
    requests++;
    if (race === "remote" && requests === 1 || race === "hero-pre-page" && requests === 2)
      return { ...notionPage, last_edited_time: "changed" };
    if (race === "topic-source-race" && requests === 2) return { ...notionPage, properties: {
      ...notionPage.properties, ...topicsCell([topicLabels[3]]),
    } };
    if (race === "og-source-race" && requests === 1) return { ...notionPage, properties: {
      ...notionPage.properties, ...ogCell(siteOg(ogOldKey)),
    } };
    if (race === "takeaway-source-race" && requests === 1) return { ...notionPage, properties: {
      ...notionPage.properties, ...takeawayCell("Iný nový text"),
    } };
    if (race === "label-source-race" && requests === 1) return { ...notionPage, properties: {
      ...notionPage.properties, ...labelCells("2024-03-01", labelShow),
    } };
    if (race === "scalar-source-race" && requests === 1) return { ...notionPage, properties: {
      ...notionPage.properties, ...scalarCell(group, "vzdialená súbežná zmena"),
    } };
    return hero ? { ...notionPage, properties: { ...notionPage.properties,
      ...Object.fromEntries(Object.entries(photoCells(String(requests),
        race === "hero-post-page" && requests === 3 ? "Iná zmena popisu" : "Nový popis"))
        .map(([name, value]) => [name, { ...value, id: notionPage.properties[name]?.id }])),
    } } : notionPage;
  }, decodeArticleSeoReceipt, updateManagedArticle, "notion-sync@psipedia.sk", structuredClone, ...Object.values(converterArgs), ...Object.values(sweepDeps));
  const bindings = { NOTION_ARTICLES_DATA_SOURCE_ID: dataSource,
    ...(hero || ogImage || display ? { BUCKET: bucket } : {}), ...(breeds ? { NOTION_BREEDS_WORK_DATA_SOURCE_ID:breedWork } : {}) };
  return { row, mapping, writes, sql, objects, uploads, downloads, notionPage, heads,
    sweep: (options = {}, extraBindings = {}) => sync.sweep({
      database: db, bindings: { ...bindings, NOTION_ARTICLE_SYNC_ENABLED: "true",
        NOTION_ARTICLE_EDITORIAL_PILOT_PAIR: id + ":" + pageId, ...extraBindings }, ...options,
    }),
    batch: (groups = ["body", "seoTitle", "hero"], editorialLifecycle) => sync.batch(db, bindings, notionPage, { pair, groups, editorialLifecycle }),
    sync: (fixture = { pair, group: hero ? "hero" : body ? "body" : label ? "updatedLabel" : takeaway ? "takeaway" : topics ? "topics" : ogImage ? "ogImage" : author ? "author" : breeds ? "relatedBreeds" : display ? "heroDisplay" : sources ? "sources" : group }) =>
    sync.one(db, bindings, notionPage, undefined, undefined, fixture),
    legacy: () => sync.one(db, { NOTION_ARTICLES_DATA_SOURCE_ID: dataSource }, notionPage) };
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
  await assert.rejects(f.sync({ pair, group: "publication" }), /GROUP_UNSUPPORTED/);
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

test("inbound paragraphs preserve supported bold and italic in stored Admin JSON", async () => {
  const remoteBody = [draftBody[0], notionBlock("formatted", "paragraph", "Formátovaný odsek", { bold: true, italic: true })];
  const f = await setup({ body: true, remoteBody });
  assert.equal(await f.sync(), "updated");
  const block = JSON.parse(f.row().blocks_json)[0];
  const text = block.richText.content[0].content[0];
  assert.equal(text.text, "Formátovaný odsek");
  assert.deepEqual(text.marks.map(mark => mark.type).sort(), ["bold", "italic"]);
  const expected = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues({}, {
    body: bodyProof.projectNotionShadowBody({ blocks: remoteBody, complete: true }),
  }));
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.body, expected.body);
});

test("unrepresented body structures and malformed persisted JSON fail before writing", async () => {
  for (const remoteBody of [
    [draftBody[0], notionBlock("underline", "paragraph", "Nepodporovaný odsek", { underline: true })],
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


test("imports a hosted title photo using bounded transport and proves the exact new R2 pointer", async () => {
  const f = await setup({ hero: true });
  const original = f.row();
  assert.equal(await f.sync(), "updated");
  const row = f.row();
  assert.notEqual(row.image_key, oldKey);
  assert.equal(row.image_url, "/media/" + row.image_key);
  assert.equal(row.image_caption, "Nový popis");
  assert.equal(row.image_alt, "Nový alt");
  assert.equal(row.image_credit, "Nový autor");
  assert.equal(row.image_credit_url, "https://example.com/credit");
  assert.equal(f.downloads.length, 1);
  assert.equal(f.downloads[0].options.redirect, "manual");
  assert.deepEqual(f.uploads[0].bytes, png);
  assert.deepEqual(f.uploads[0].metadata.customMetadata,
    { source: "notion-sync", notionSourceHash: await hashFile(hostedFile) });
  assert.equal(f.objects.has(oldKey), true);
  for (const key of ["slug", "status", "published_at", "seo_title", "meta_description", "canonical_url", "image_display", "og_image_key", "blocks_json"])
    assert.equal(row[key], original[key], key);
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const desired = await heroProof.projectImportedNotionHero(f.notionPage);
  const verified = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues({}, { hero: desired }));
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.hero, verified.hero);
});

test("supports a hosted metadata-only update and explicit clear without downloading or deleting assets", async () => {
  const change = await setup({ hero: true, previousFile: hostedFile });
  assert.equal(await change.sync(), "updated");
  assert.equal(change.row().image_key, oldKey);
  assert.equal(change.row().image_caption, "Nový popis");
  assert.deepEqual(change.downloads, []);
  const clear = await setup({ hero: true, targetFile: null });
  assert.equal(await clear.sync(), "updated");
  for (const key of ["image_url", "image_key", "image_alt", "image_caption", "image_credit", "image_credit_url"])
    assert.equal(clear.row()[key], null);
  assert.deepEqual(clear.downloads, []);
  assert.equal(clear.objects.has(oldKey), true);
});

for (const race of ["hero-bad-head", "hero-bad-bytes", "hero-redirect", "hero-pre-page", "hero-post-page", "hero-pointer-cas", "hero-post-pointer", "hero-same-id-different-pointer", "mapping", "outbox"]) {
  test("hero transfer does not acknowledge unverified state: " + race, async () => {
    const f = await setup({ hero: true, race });
    await assert.rejects(f.sync(), /HERO_(?:POINTER_UNVERIFIED|HOST_UNSUPPORTED)|musí byť JPG|NOTION_CHANGED|CAS_CONFLICT|READBACK_UNVERIFIED/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
    assert.equal(f.objects.has(oldKey), true);
  });
}

test("imports a hosted title photo from a completely empty Admin pointer", async () => {
  const f = await setup({ hero: true, previousFile: null });
  assert.equal(await f.sync(), "updated");
  assert.equal(f.row().image_key, f.uploads[0].key);
});

test("untrusted initial host and old R2 provenance fail closed", async () => {
  const external = await setup({ hero: true, domain: "example.com" });
  await assert.rejects(external.sync(), /HERO_HOST_UNSUPPORTED/);
  assert.deepEqual(external.downloads, []);
  const missingHead = await setup({ hero: true });
  missingHead.objects.delete(oldKey);
  await assert.rejects(missingHead.sync(), /HERO_ADMIN_UNREPRESENTABLE/);
  assert.deepEqual(missingHead.writes, []);
});


for (const group of ["title", "excerpt", "socialCaption", "metaDescription", "focusKeyword", "ogTitle", "ogDescription", "noindex"]) {
  test("transfers only the independently changed scalar: " + group, async () => {
    const noindex = group === "noindex";
    const expected = noindex ? false : "Úplne nová kontrolná hodnota";
    const previousScalar = noindex ? 1 : "Pôvodná kontrolná hodnota";
    const f = await setup({ group, expected, previousScalar });
    const before = f.row();
    assert.equal(await f.sync(), "updated");
    const column = scalars.articleFixtureScalarColumn(group);
    const after = f.row();
    assert.equal(after[column], noindex ? 0 : expected);
    for (const key of Object.keys(before).filter(key => ![column, "updated_at", "updated_by"].includes(key))) {
      assert.equal(after[key], before[key], key);
    }
    const verified = await projection.digestArticleEditorialValues({ [group]: expected });
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial[group], verified[group]);
    assert.equal(await f.sync(), "unchanged");
    assert.equal(f.writes.length, 2);
  });
}

test("a draft perex, OG text and meta description can be explicitly cleared", async () => {
  for (const group of ["excerpt", "ogDescription", "metaDescription"]) {
    const f = await setup({ group, expected: "" });
    assert.equal(await f.sync(), "updated");
    assert.equal(f.row()[scalars.articleFixtureScalarColumn(group)], "");
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial[group], null);
  }
});

test("cannot erase the required title or truncate a requested field", async () => {
  for (const [group, expected] of [["title", ""], ["excerpt", "A".repeat(701)], ["ogTitle", "A".repeat(181)]]) {
    const f = await setup({ group, expected });
    await assert.rejects(f.sync(), /SCALAR_INVALID|najviac 700/);
    assert.deepEqual(f.writes, []);
  }
});

test("missing and partial Notion fields, malformed checkbox cells and unilateral conflicts are never clears", async () => {
  for (const config of [
    { group: "excerpt", rawNotion: {} },
    { group: "excerpt", rawNotion: { Perex: { type: "rich_text", rich_text: [], has_more: true } } },
    { group: "metaDescription", rawNotion: { "Meta description": { type: "url", url: null } } },
    { group: "noindex", previousScalar: 2, canonicalBase: 1, expected: false },
    { group: "noindex", previousScalar: 1, rawNotion: { Noindex: { type: "checkbox", checkbox: 0 } } },
    { group: "title", previousScalar: "Paralelný nový titul", canonicalBase: "Pôvodný spoločný titul" },
  ]) {
    const f = await setup(config);
    await assert.rejects(f.sync(), /REVIEW_REQUIRED/);
    assert.deepEqual(f.writes, []);
  }
});

test("store closes a same-revision scalar race and fresh Notion re-reading closes a source race", async () => {
  const target = await setup({ group: "metaDescription", race: "scalar-race" });
  await assert.rejects(target.sync(), /CAS_CONFLICT/);
  assert.equal(target.row().meta_description, "súbežná úprava");
  assert.ok(target.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
  const source = await setup({ group: "ogTitle", race: "scalar-source-race" });
  await assert.rejects(source.sync(), /PREIMAGE_CHANGED/);
  assert.deepEqual(source.writes, []);
});


test("updates a calendar day and checkbox together without touching publication or other article fields", async () => {
  const f = await setup({ label: true });
  const before = f.row();
  assert.equal(await f.sync(), "updated");
  const after = f.row();
  assert.equal(after.content_updated_at, "2024-02-29T00:00:00.000Z");
  assert.equal(after.show_updated_label, 1);
  for (const key of Object.keys(before).filter(key => !["content_updated_at", "show_updated_label", "updated_at", "updated_by"].includes(key))) {
    assert.equal(after[key], before[key], key);
  }
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const proof = await projection.digestArticleEditorialValues({ updatedLabel: { day: "2024-02-29", show: true } });
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.updatedLabel, proof.updatedLabel);
  assert.equal(await f.sync(), "unchanged");
  assert.equal(f.writes.length, 2);
});

test("clears the update date without inventing a day, and disables the checkbox without erasing its date", async () => {
  const empty = await setup({ label: true, labelDay: null });
  assert.equal(await empty.sync(), "updated");
  assert.equal(empty.row().content_updated_at, null);
  assert.equal(empty.row().show_updated_label, 1);
  const hidden = await setup({ label: true, labelDay: "2024-02-28", labelShow: false, previousLabelShow: 1 });
  assert.equal(await hidden.sync(), "updated");
  assert.equal(hidden.row().content_updated_at, "2024-02-28T00:00:00.000Z");
  assert.equal(hidden.row().show_updated_label, 0);
});

test("rejects partial, ranged, timed, malformed or conflicting values before writing a day", async () => {
  const day = "2024-02-29", valid = labelCells(day, true);
  const date = "Dátum poslednej aktualizácie";
  for (const config of [
    { rawLabel: { [date]: valid[date] } },
    { rawLabel: { "Zobraziť aktualizáciu": valid["Zobraziť aktualizáciu"] } },
    { rawLabel: labelCells("2025-02-29", true) },
    { rawLabel: labelCells("2024-02-29T04:30:00+01:00", true) },
    { rawLabel: { ...valid, [date]: { type: "date", date: { start: day, end: "2024-03-01" } } } },
    { rawLabel: { ...valid, [date]: { type: "date", date: { start: day, time_zone: "Europe/Bratislava" } } } },
    { rawLabel: { ...valid, [date]: { ...valid[date], has_more: true } } },
    { rawLabel: labelCells(day, "true") },
    { previousLabelDate: "2024-02-28T13:00:00.000Z" },
    { previousLabelShow: 2 },
  ]) {
    const f = await setup({ label: true, ...config });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED|UPDATED_LABEL_ADMIN_UNVERIFIED/);
    assert.deepEqual(f.writes, []);
  }
  const simultaneous = await setup({ label: true });
  simultaneous.sql.exec("UPDATE managed_articles SET content_updated_at='2024-03-02T00:00:00.000Z'");
  await assert.rejects(simultaneous.sync(), /REVIEW_REQUIRED/);
  assert.deepEqual(simultaneous.writes, []);
});

for (const race of ["label-target-date", "label-target-show", "label-source-race", "label-post-read", "mapping", "outbox", "published"]) {
  test("does not acknowledge concurrent update-label or protected state: " + race, async () => {
    const f = await setup({ label: true, race });
    await assert.rejects(f.sync(), /PREIMAGE_CHANGED|READBACK_UNVERIFIED|CAS_CONFLICT/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
  });
}


test("writes a complete plain takeaway and its exact Admin document without touching other data", async () => {
  const f = await setup({ takeaway: true });
  const before = f.row();
  assert.equal(await f.sync(), "updated");
  const after = f.row();
  assert.equal(after.takeaway, "Nové stručné zhrnutie");
  const rich = JSON.parse(after.takeaway_rich_text_json);
  assert.deepEqual(rich, editorial.legacyRichTextToDocument(after.takeaway));
  for (const key of Object.keys(before).filter(key => !["takeaway", "takeaway_rich_text_json", "updated_at", "updated_by"].includes(key))) {
    assert.equal(after[key], before[key], key);
  }
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const proof = await projection.digestArticleEditorialValues({ takeaway: after.takeaway });
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.takeaway, proof.takeaway);
  assert.equal(await f.sync(), "unchanged");
  assert.equal(f.writes.length, 2);
});

test("clears proven plain takeaway on both Admin representations", async () => {
  const previousTakeaway = "Pôvodné stručné zhrnutie";
  const f = await setup({ takeaway: true, takeawayText: "", previousTakeaway,
    previousTakeawayRich: JSON.stringify(editorial.legacyRichTextToDocument(previousTakeaway)) });
  assert.equal(await f.sync(), "updated");
  assert.equal(f.row().takeaway, "");
  assert.deepEqual(JSON.parse(f.row().takeaway_rich_text_json).content, []);
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.takeaway, null);
});

test("rejects incomplete or formatted Notion takeaways and divergent or styled Admin documents", async () => {
  const marked = JSON.stringify({ type: "doc", version: 2, content: [{ type: "paragraph",
    content: [{ type: "text", text: "Pôvodné stručné zhrnutie", marks: [{ type: "bold" }] }],
  }] });
  for (const config of [
    { rawTakeaway: {} },
    { rawTakeaway: { [takeawayName]: { type: "rich_text", rich_text: [], has_more: true } } },
    { rawTakeaway: { [takeawayName]: { type: "checkbox", checkbox: true } } },
    { rawTakeaway: { [takeawayName]: { type: "rich_text", rich_text: [{ type: "text", plain_text: "Vnorená hodnota chýba" }] } } },
    { rawTakeaway: takeawayCell("Tu je výrazný text", { bold: true }) },
    { rawTakeaway: takeawayCell("Skrytá vlastnosť", { font: "nové-formátovanie" }) },
    { takeawayText: "**bol by z toho výrazný text**" },
    { takeawayText: "Prvý riadok\nDruhý riadok" },
    { takeawayText: " . " },
    { previousTakeawayRich: marked, takeawayText: "" },
    { previousTakeawayRich: JSON.stringify(editorial.legacyRichTextToDocument("Text sa nezhoduje")) },
    { previousTakeawayRich: "{nie JSON" },
  ]) {
    const f = await setup({ takeaway: true, ...config });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED|TAKEAWAY_ADMIN_UNVERIFIED/);
    assert.deepEqual(f.writes, []);
  }
});

for (const race of ["takeaway-target-text", "takeaway-target-rich", "takeaway-source-race", "takeaway-post-read", "mapping", "outbox", "published"]) {
  test("does not acknowledge concurrent takeaway or protected state: " + race, async () => {
    const f = await setup({ takeaway: true, race });
    await assert.rejects(f.sync(), /PREIMAGE_CHANGED|READBACK_UNVERIFIED|CAS_CONFLICT/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
  });
}


const assignments = (f, articleId = id) => f.sql.prepare(
  "SELECT topic_id, created_at FROM article_topic_assignments WHERE article_id=? ORDER BY topic_id",
).all(articleId).map(row => [row.topic_id, row.created_at]);

test("atomically replaces exact topic labels only, keeps existing link metadata, and verifies both article stores", async () => {
  const f = await setup({ topics: true });
  const before = f.row();
  assert.equal(await f.sync(), "updated");
  const after = f.row();
  assert.deepEqual(assignments(f), [[2, "created-2"], [3, after.updated_at]]);
  assert.deepEqual(assignments(f, 456), [[1, "other-article"]]);
  assert.equal(after.updated_by, "notion-sync@psipedia.sk");
  for (const key of Object.keys(before).filter(key => !["updated_at", "updated_by"].includes(key))) assert.equal(after[key], before[key], key);
  assert.equal(f.sql.prepare("SELECT breed_id FROM relations").get().breed_id, 32);
  const proof = await projection.digestArticleEditorialValues({ topics: [topicLabels[2], topicLabels[1]].sort() });
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.topics, proof.topics);
  assert.equal(await f.sync(), "unchanged");
  assert.equal(f.writes.length, 5);
});

test("supports explicitly clearing all topic links, and ignores a different order of the same set", async () => {
  const clear = await setup({ topics: true, targetTopicLabels: [] });
  assert.equal(await clear.sync(), "updated");
  assert.deepEqual(assignments(clear), []);
  const proof = await projection.digestArticleEditorialValues({ topics: [] });
  assert.equal(decodeArticleSeoReceipt(clear.mapping().content_hash).agreedEditorial.topics, proof.topics);
  const reorder = await setup({ topics: true, targetTopicLabels: [topicLabels[1], topicLabels[0]] });
  assert.equal(await reorder.sync(), "unchanged");
  assert.deepEqual(reorder.writes, []);
});

test("missing, partial, trimmed, equivalent, unknown and inactive topics cannot clear or silently replace", async () => {
  for (const config of [
    { rawTopics: {} },
    { rawTopics: { [topicName]: { type: "rich_text", rich_text: [] } } },
    { rawTopics: topicsCell([], { has_more: true }) },
    { targetTopicLabels: Array.from({ length: 25 }, (_, i) => "Téma " + i) },
    { targetTopicLabels: [" " + topicLabels[0]] },
    { targetTopicLabels: ["Výcvik", "Vycvik"] },
    { targetTopicLabels: ["Nesprávna alebo neznáma téma"] },
    { inactiveTopics: [1] },
    { inactiveTopics: [3] },
  ]) {
    const f = await setup({ topics: true, ...config });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED|TOPICS_ADMIN_UNVERIFIED|TOPIC_UNRESOLVED|TOPICS_WRITE_CONFLICT/);
    assert.deepEqual(assignments(f), [[1, "created-1"], [2, "created-2"]]);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
  }
});

for (const race of ["topic-catalog", "topic-old-set", "topic-cas-version", "topic-cas-mapping", "topic-cas-outbox", "topic-cas-published", "topic-source-race", "topic-post-read", "topic-batch-fail"]) {
  test("does not acknowledge concurrent topic changes or transactional failures: " + race, async () => {
    const f = await setup({ topics: true, race });
    await assert.rejects(f.sync(), /PREIMAGE_CHANGED|READBACK_UNVERIFIED|TOPICS_WRITE_CONFLICT|fixture failure/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
    assert.equal(f.row().updated_by.startsWith("article-topic-fixture:"), false);
    if (race === "topic-old-set") assert.deepEqual(assignments(f), [[1, "created-1"], [2, "created-2"], [4, "other-editor"]]);
    else if (race !== "topic-post-read") assert.deepEqual(assignments(f), [[1, "created-1"], [2, "created-2"]]);
  });
}


const oldCanonical = "https://psipedia.sk/clanky/stary-clanok";
const newCanonical = "https://psipedia.sk/clanky/novsi-clanok";

for (const [description, previous, next] of [
  ["sets", "", newCanonical],
  ["changes", oldCanonical, newCanonical],
  ["clears", oldCanonical, null],
]) {
  test(description + " only the explicit same-origin canonical override", async () => {
    const f = await setup({ group: "canonicalOverride", previousScalar: previous, expected: next });
    const before = f.row();
    assert.equal(await f.sync(), "updated");
    const after = f.row();
    assert.equal(after.canonical_url, next ?? "");
    for (const key of Object.keys(before).filter(key => !["canonical_url", "updated_at", "updated_by"].includes(key))) {
      assert.equal(after[key], before[key], key);
    }
    const proof = await projection.digestArticleEditorialValues({ canonicalOverride: next });
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.canonicalOverride, proof.canonicalOverride);
    assert.equal(await f.sync(), "unchanged");
    assert.equal(f.writes.length, 2);
  });
}

test("unsafe canonical paths, incomplete properties and malformed values cannot overwrite or masquerade as clears", async () => {
  for (const expected of [
    "", "https://example.com/clanky/a", "https://www.psipedia.sk/clanky/a", "http://psipedia.sk/clanky/a",
    "https://user:pass@psipedia.sk/clanky/a", "https://psipedia.sk:443/clanky/a",
    "https://psipedia.sk/clanky/a?tracking=1", "https://psipedia.sk/clanky/a#fragment",
    "/clanky/a", "https://psipedia.sk/clanky/../b", "https://psipedia.sk/clanky/%2e%2e/b",
    "https://psipedia.sk/clanky/%2fother", "https://psipedia.sk//clanky/b", "https://psipedia.sk/api/x",
    "https://psipedia.sk/partner/prihlasenie", "https://psipedia.sk/",
    "https://psipedia.sk/clanky/a/", " https://psipedia.sk/clanky/a", "https://psipedia.sk/clanky/" + "a".repeat(701),
    { invalid: true },
  ]) {
    const f = await setup({ group: "canonicalOverride", previousScalar: oldCanonical, expected });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED/);
    assert.deepEqual(f.writes, []);
    assert.equal(f.row().canonical_url, oldCanonical);
  }
  for (const rawNotion of [
    {}, { "Canonical URL": { type: "rich_text", rich_text: [] } },
    { "Canonical URL": { type: "url", has_more: true, url: null } },
  ]) {
    const f = await setup({ group: "canonicalOverride", previousScalar: oldCanonical, rawNotion });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED/);
    assert.deepEqual(f.writes, []);
  }
  const unsafeAdmin = await setup({ group: "canonicalOverride", previousScalar: "https://example.com/a", expected: newCanonical });
  await assert.rejects(unsafeAdmin.sync(), /REVIEW_REQUIRED/);
  assert.deepEqual(unsafeAdmin.writes, []);
});

test("distinguishes hidden mapped canonical field in a full Admin DTO from a partial observation", () => {
  assert.equal(projection.projectAdminArticleEditorialValues({ seo: {} }).canonicalOverride, undefined);
  assert.equal(projection.projectAdminArticleEditorialValues({ seo: {} }, { storedAdminScalars: true }).canonicalOverride, null);
  assert.equal(projection.projectAdminArticleEditorialValues({}, { storedAdminScalars: true }).canonicalOverride, undefined);
});

test("does not acknowledge same-revision destination changes or source races", async () => {
  for (const race of ["scalar-race", "scalar-source-race", "mapping", "outbox", "published"]) {
    const f = await setup({ group: "canonicalOverride", previousScalar: oldCanonical, expected: newCanonical, race });
    await assert.rejects(f.sync(), /CAS_CONFLICT|PREIMAGE_CHANGED/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
  }
});


for (const [description, previous, next] of [
  ["sets", null, siteOg(ogNewKey)],
  ["replaces", ogOldKey, siteOg(ogNewKey)],
  ["clears", ogOldKey, null],
]) {
  test(description + " only the explicit OG R2 pointer using HEAD, leaving hero and old media intact", async () => {
    const f = await setup({ ogImage: true, previousOgKey: previous, ogUrl: next });
    const before = f.row();
    assert.equal(await f.sync(), "updated");
    const after = f.row();
    assert.equal(after.og_image_url, next ? "/media/" + ogNewKey : null);
    assert.equal(after.og_image_key, next ? ogNewKey : null);
    for (const key of Object.keys(before).filter(key => !["og_image_url", "og_image_key", "updated_at", "updated_by"].includes(key))) {
      assert.equal(after[key], before[key], key);
    }
    const p = await ogProof.readNotionArticleOgPointer(f.notionPage, { head: async key => f.objects.get(key) });
    const proof = await projection.digestArticleEditorialValues(projection.projectNotionArticleEditorialValues({}, { ogImage: p }));
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.ogImage, proof.ogImage);
    assert.equal(await f.sync(), "unchanged");
    assert.deepEqual(f.downloads, []);
    assert.deepEqual(f.uploads, []);
    assert.equal(f.objects.has(ogOldKey), true);
  });
}

test("untrusted URLs, incomplete fields, missing R2 identities and orphaned Admin URLs are not writable", async () => {
  for (const config of [
    { ogUrl: "" }, { ogUrl: "https://example.com/media/" + ogNewKey }, { ogUrl: "/media/" + ogNewKey },
    { ogUrl: siteOg(ogNewKey) + "?v=1" }, { ogUrl: siteOg(ogNewKey) + "#v" },
    { ogUrl: siteOg(ogNewKey) + "\n" }, { ogUrl: siteOg("../" + ogNewKey) },
    { rawOg: {} }, { rawOg: { [ogName]: { type: "url", url: null, has_more: true } } },
    { rawOg: { [ogName]: { type: "rich_text", rich_text: [] } } },
    { invalidOgHead: "missing" }, { invalidOgHead: "type" }, { invalidOgHead: "etag" },
    { invalidOgHead: "version" }, { invalidOgHead: "key" }, { invalidOgHead: "size" },
    { previousOgKey: null, previousOgUrl: siteOg(ogOldKey) },
  ]) {
    const f = await setup({ ogImage: true, ...config });
    await assert.rejects(f.sync(), /REVIEW_REQUIRED/);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.downloads, []);
    assert.deepEqual(f.uploads, []);
    assert.ok([...f.heads.keys()].every(key => key === ogOldKey || key === ogNewKey));
  }
});

for (const race of ["og-head-before", "og-head-after", "og-pointer-url", "og-pointer-key", "og-source-race", "og-post-read", "mapping", "outbox", "published"]) {
  test("does not acknowledge concurrent OG pointer, object, Notion, or article-state changes: " + race, async () => {
    const f = await setup({ ogImage: true, race });
    await assert.rejects(f.sync(), /CAS_CONFLICT|PREIMAGE_CHANGED|READBACK_UNVERIFIED/);
    assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE article_notion_sync")));
    assert.equal(f.objects.has(ogOldKey), true);
    assert.deepEqual(f.downloads, []);
  });
}

test("inbound exact verified author is copied without changing publication, slug or Notion people", async () => {
  for (const [profileId, byline] of [[2,"Nová autorka"],[null,"Externá autorka"]]) {
    const f = await setup({ author:true, targetAuthorId:profileId, targetByline:byline });
    const before = f.row();
    assert.equal(await f.sync(), "updated");
    const result = f.row();
    assert.equal(result.author_profile_id,profileId);
    assert.equal(result.author,byline);
    for(const key of ["slug","status","published_at","blocks_json","og_image_key"])
      assert.equal(result[key],before[key]);
    assert.deepEqual(f.notionPage.properties.Autor.people,[{id:"unchanged"}]);
    const expected = await projection.digestArticleEditorialValues({ author:{profileId,byline} });
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.author,expected.author);
  }
});

test("inbound author mismatch and empty byline never overwrite the existing credit", async () => {
  for (const targetByline of ["Nesprávna autorka",""]) {
    const f = await setup({author:true,targetByline});
    const snapshot = f.mapping().content_hash;
    await assert.rejects(() => f.sync(),/AUTHOR|REVIEW/);
    assert.equal(f.row().author,"Prvý autor");
    assert.equal(f.mapping().content_hash,snapshot);
  }
});

test("inbound author protects renamed catalogue entry and same-revision editor change", async () => {
  for(const [race,author] of [["author-rename","Prvý autor"],["author-admin-race","Iný autor"]]){
    const f = await setup({author:true,race});
    const snapshot = f.mapping().content_hash;
    await assert.rejects(() => f.sync(),/CAS_CONFLICT/);
    assert.equal(f.row().author,author);
    assert.equal(f.mapping().content_hash,snapshot);
  }
});

test("inbound linked breeds replaces or clears exact active work-copy assignments only", async () => {
  for (const [breedTarget,expected] of [[[breedPages[1]],[32]],[[],[]]]) {
    const f = await setup({breeds:true,breedTarget});
    const old = f.row();
    assert.equal(await f.sync(),"updated");
    assert.deepEqual(f.sql.prepare("SELECT breed_id FROM breed_article_relations WHERE article_id=123").all().map(row=>row.breed_id),expected);
    assert.equal(f.sql.prepare("SELECT breed_id FROM breed_article_relations WHERE article_id=555").get().breed_id,31);
    assert.equal(f.row().slug,old.slug);
    assert.equal(f.row().published_at,old.published_at);
    const digest = await projection.digestArticleEditorialValues({relatedBreeds:expected.map(breedId=>({breedId,pageId:breedPages[1].replaceAll("-","")}))});
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.relatedBreeds,digest.relatedBreeds);
  }
});

test("inbound an unmapped breed is not treated as an empty relation", async () => {
  const f = await setup({breeds:true,breedTarget:[breedPages[1].replace(/^b/,"d")]});
  const old = f.mapping().content_hash;
  await assert.rejects(() => f.sync(),/REVIEW/);
  assert.equal(f.sql.prepare("SELECT breed_id FROM breed_article_relations WHERE article_id=123").get().breed_id,31);
  assert.equal(f.mapping().content_hash,old);
});

test("incoming image layout sets and explicitly clears settings for the same verified photo", async () => {
  for (const displayClear of [false,true]) {
    const f=await setup({display:true,displayClear});
    const before=f.row();
    assert.equal(await f.sync(),"updated");
    assert.equal(f.row().thumbnail_display_json,displayClear?null:JSON.stringify(crop));
    for (const key of ["detail_display_json","image_key","image_url","image_alt","image_credit","published_at","slug"])
      assert.equal(f.row()[key],before[key],key);
    assert.deepEqual(f.uploads,[]);
    const image=bodyProof.canonicalShadowHeroIdentity(displayKey,f.objects.get(displayKey));
    const digest=await projection.digestArticleEditorialValues({heroDisplay:{image,thumbnail:displayClear?null:crop,detail:null}});
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.heroDisplay,digest.heroDisplay);
  }
});

test("incomplete or out-of-range crop and simultaneous hero change cannot overwrite either image or layout", async () => {
  for(const [race,rawDisplay] of [["",layoutCells({...crop,x:110},null)],["display-image-race",undefined]]){
    const f=await setup({display:true,race,rawDisplay});
    const before=f.mapping().content_hash;
    await assert.rejects(() => f.sync(),/DISPLAY|REVIEW/);
    assert.equal(f.row().thumbnail_display_json,null);
    assert.equal(f.mapping().content_hash,before);
  }
});

test("incoming public citations keep labels, links, exact order, and explicit clear without changing prose",async()=>{
  for(const targetSources of [nextSources,[]]){
    const f=await setup({sources:true,targetSources});
    const before=f.row();
    assert.equal(await f.sync(),"updated");
    assert.deepEqual(JSON.parse(f.row().sources_json),targetSources);
    for(const key of ["blocks_json","intro","title","status","published_at","image_url"])
      assert.equal(f.row()[key],before[key],key);
    const digest=await projection.digestArticleEditorialValues({sources:targetSources});
    assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.sources,digest.sources);
  }
});

test("inbound ambiguous source sections, unsupported access dates and editor races never overwrite",async()=>{
  for(const flags of [
    {targetSources:[{label:"Chybný link",url:"http://example.org"}]},
    {duplicateSources:true},
    {beforeSources:[{...initialSources[0],accessedAt:"2026-12-01"}]},
    {race:"source-list-race"},
  ]){
    const f=await setup({sources:true,...flags});
    const before=f.mapping().content_hash;
    await assert.rejects(()=>f.sync(),/SOURCES|REVIEW/);
    assert.equal(f.mapping().content_hash,before);
  }
});


test("one Notion revision with body, SEO and caption is verified per group on the same draft", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  const original = f.row();
  const baseline = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  const sync = group => f.sync({ pair, group });
  const observed = () => decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.equal(await sync("body"), "updated");
  assert.notEqual(observed().body, baseline.body);
  assert.equal(observed().seoTitle, baseline.seoTitle);
  assert.equal(observed().hero, baseline.hero);
  assert.equal(f.row().seo_title, original.seo_title);
  assert.equal(f.row().image_caption, original.image_caption);
  const updatedBody = f.row().blocks_json;
  assert.deepEqual(JSON.parse(updatedBody).map(block => [block.type, block.text ?? block.content]), [
    ["h2", "Podnadpis článku"], ["text", "Nový odsek článku"],
  ]);
  assert.equal(await sync("seoTitle"), "updated");
  assert.notEqual(observed().seoTitle, baseline.seoTitle);
  assert.equal(observed().hero, baseline.hero);
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().image_caption, original.image_caption);
  assert.equal(await sync("hero"), "updated");
  assert.notEqual(observed().hero, baseline.hero);
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().blocks_json, updatedBody);
  for (const column of ["id", "status", "published_at", "slug", "image_url", "image_key", "image_alt", "image_credit", "image_credit_url", "canonical_url"]) {
    assert.equal(f.row()[column], original[column], column);
  }
  assert.equal(f.notionPage.properties["URL Psipedia"].url, null);
  assert.deepEqual(f.uploads, []);
  assert.deepEqual(f.downloads, []);
  const finalHash = f.mapping().content_hash;
  for (const group of ["body", "seoTitle", "hero"]) assert.equal(await sync(group), "unchanged");
  assert.equal(f.mapping().content_hash, finalHash);
  f.sql.close();
});

test("a later same-field Admin edit is not erased or acknowledged by a partial inbound transfer", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  const baseline = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  const sync = group => f.sync({ pair, group });
  assert.equal(await sync("body"), "updated");
  f.sql.prepare("UPDATE managed_articles SET seo_title=?, updated_at=? WHERE id=?")
    .run("Novšia úprava SEO z Adminu", "2026-12-09T23:59:59.999Z", id);
  const beforeConflict = f.mapping().content_hash;
  const writes = f.writes.length;
  await assert.rejects(sync("seoTitle"), /FIXTURE_REVIEW_REQUIRED/);
  assert.equal(f.mapping().content_hash, beforeConflict);
  assert.equal(f.writes.length, writes);
  assert.equal(await sync("hero"), "updated");
  const checked = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.notEqual(checked.body, baseline.body);
  assert.notEqual(checked.hero, baseline.hero);
  assert.equal(checked.seoTitle, baseline.seoTitle);
  assert.equal(f.row().seo_title, "Novšia úprava SEO z Adminu");
  assert.equal(f.notionPage.properties["SEO title"].rich_text[0].plain_text, "Notion SEO");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().published_at, null);
  assert.deepEqual(f.uploads, []);
  f.sql.close();
});


test("a single fixture ingress settles three fields and then re-reads them without writes", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  await assert.rejects(f.batch(["body", "body"]), /BATCH_GROUPS_INVALID/);
  await assert.rejects(f.batch(["body", "publication"]), /BATCH_GROUPS_INVALID/);
  assert.equal(f.writes.length, 0);
  assert.deepEqual(await f.batch(), {
    outcome: "verified", groups: { body: "updated", seoTitle: "updated", hero: "updated" },
  });
  assert.equal(f.writes.filter(([query]) => query.includes("UPDATE managed_articles")).length, 3);
  assert.equal(f.writes.filter(([query]) => query.includes("UPDATE article_notion_sync")).length, 3);
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.row().published_at, null);
  const writes = f.writes.length;
  assert.deepEqual(await f.batch(), {
    outcome: "verified", groups: { body: "unchanged", seoTitle: "unchanged", hero: "unchanged" },
  });
  assert.equal(f.writes.length, writes);
  assert.deepEqual(f.uploads, []);
  f.sql.close();
});

test("a single ingress returns a partial result and preserves a conflicting Admin title", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  f.sql.prepare("UPDATE managed_articles SET seo_title=? WHERE id=?").run("Súbežná úprava v Admine", id);
  const before = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.deepEqual(await f.batch(), {
    outcome: "partial", groups: { body: "updated", seoTitle: "review", hero: "updated" },
  });
  const after = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.equal(f.row().seo_title, "Súbežná úprava v Admine");
  assert.equal(after.seoTitle, before.seoTitle);
  assert.notEqual(after.body, before.body);
  assert.notEqual(after.hero, before.hero);
  f.sql.close();
});

test("a newer Notion revision stops the ingress from writing the remaining fields", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true, race: "combined-revision-changed" });
  assert.deepEqual(await f.batch(), {
    outcome: "unverified", groups: { body: "unverified", seoTitle: "unverified", hero: "notAttempted" },
  });
  assert.equal(f.row().seo_title, "Old SEO");
  assert.equal(f.row().image_caption, "Starý popis");
  assert.equal(f.writes.filter(([query]) => query.includes("UPDATE managed_articles")).length, 1);
  f.sql.close();
});

test("a late Admin SEO edit cannot return a full result with stale readback", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true, race: "combined-admin-race" });
  assert.deepEqual(await f.batch(), {
    outcome: "partial", groups: { body: "updated", seoTitle: "unverified", hero: "updated" },
  });
  assert.equal(f.row().seo_title, "Súbežný titulok po uložení fotky");
  f.sql.close();
});


test("the existing targeted article sweep invokes one draft-only pilot after a content edit", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  const result = await f.sweep({ targetPageId: pageId, eventType: "page.content_updated" });
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.created, 0);
  assert.equal(f.row().status, "draft");
  assert.equal(f.row().published_at, null);
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.deepEqual(f.uploads, []);
  const unchanged = await f.sweep({ targetPageId: pageId, eventType: "page.content_updated" });
  assert.equal(unchanged.unchanged, 1);
  f.sql.close();
});

test("the article pilot holds unscoped, unsupported and publication-approved events", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false, id: "publish-id" };
  let result = await f.sweep();
  assert.equal(result.reviewRequired, 1);
  result = await f.sweep({ targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["publish-id"] });
  assert.equal(result.reviewRequired, 1);
  result = await f.sweep({ targetPageId: pageId, eventType: "page.content_updated" }, {
    NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR: id + ":" + pageId,
  });
  assert.equal(result.reviewRequired, 1);
  f.notionPage.properties["Odoslať na Psipedia"].checkbox = true;
  result = await f.sweep({ targetPageId: pageId, eventType: "page.content_updated" });
  assert.equal(result.reviewRequired, 1);
  assert.deepEqual(f.writes, []);
  assert.equal(f.row().published_at, null);
  f.sql.close();
});

test("the article pilot keeps a partial result out of the existing inbox success summary", async () => {
  const f = await setup({ body: true, hero: true, targetFile: formerFile, captionOnly: true });
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  f.notionPage.properties["SEO title"].id = "seo-prop";
  f.sql.prepare("UPDATE managed_articles SET seo_title=? WHERE id=?").run("Zmena v Admine", id);
  const result = await f.sweep({ targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["seo-prop"] });
  assert.equal(result.reviewRequired, 1);
  assert.equal(result.updated, 0);
  assert.equal(f.row().seo_title, "Zmena v Admine");
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.row().image_caption, "Nový popis");
  f.sql.close();
});

test("the signed draft sweep applies an explicit meta description clear in the same transfer", async () => {
  const f = await setup({ group: "metaDescription", expected: "", body: true, hero: true, targetFile: formerFile, captionOnly: true });
  Object.assign(f.notionPage.properties, scalarCell("seoTitle", "Old SEO"));
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false, id: "publish-id" };
  f.notionPage.properties["Meta description"].id = "description-id";
  const mixed = await f.sweep({ targetPageId: pageId, eventType: "page.properties_updated",
    changedPropertyIds: ["description-id", "publish-id"] });
  assert.equal(mixed.reviewRequired, 1);
  assert.deepEqual(f.writes, []);
  const edit = { targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["description-id"] };
  const result = await f.sweep(edit);
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(f.row().meta_description, "");
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().published_at, null);
  const writeCount = f.writes.length;
  assert.equal((await f.sweep(edit)).unchanged, 1);
  assert.equal(f.writes.length, writeCount);
  f.sql.close();
});

test("the signed draft sweep replaces a hosted title photo and clears the separate OG pointer once", async () => {
  const f = await setup({ body: true, hero: true, ogImage: true, previousOgKey: ogOldKey, ogUrl: null });
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  f.notionPage.properties["Titulný obrázok"].id = "hero-files";
  f.notionPage.properties["OG obrázok"].id = "og-url";
  const edit = { targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["hero-files", "og-url"] };
  const result = await f.sweep(edit);
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(f.row().status, "draft");
  assert.equal(f.row().published_at, null);
  assert.equal(f.row().image_key, f.uploads[0].key);
  assert.equal(f.row().image_credit, "Nový autor");
  assert.equal(f.row().og_image_url, null);
  assert.equal(f.row().og_image_key, null);
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.objects.has(oldKey), true);
  assert.equal(f.objects.has(ogOldKey), true);
  const writeCount = f.writes.length;
  assert.equal((await f.sweep(edit)).unchanged, 1);
  assert.equal(f.writes.length, writeCount);
  assert.equal(f.uploads.length, 1);
  assert.equal(f.downloads.length, 1);
  f.sql.close();
});

test("the signed draft sweep preserves an unrepresentable body and still applies independent SEO", async () => {
  const remoteBody = [draftBody[0], {
    id: "comparison", type: "table", has_children: true,
    table: { table_width: 2, has_column_header: true, has_row_header: false },
  }];
  const f = await setup({ body: true, remoteBody, hero: true, targetFile: formerFile, captionOnly: true });
  const before = f.row();
  const priorBody = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.body;
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  f.notionPage.properties["SEO title"].id = "seo-prop";
  const request = { targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["seo-prop"] };
  const result = await f.sweep(request);
  assert.equal(result.reviewRequired, 1);
  assert.equal(result.updated, 0);
  assert.equal(result.failed, 0);
  assert.equal(f.row().blocks_json, before.blocks_json);
  assert.equal(f.row().intro, before.intro);
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().published_at, null);
  assert.equal(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial.body, priorBody);
  const writeCount = f.writes.length;
  assert.equal((await f.sweep(request)).reviewRequired, 1);
  assert.equal(f.writes.length, writeCount);
  f.sql.close();
});

test("the normal signed sweep safely learns an equal baseline before the first editorial change", async () => {
  const remoteBody = [
    notionBlock("intro", "paragraph", oldBody.intro),
    notionBlock("p0", "paragraph", oldBody.blocks[0].content),
  ];
  const f = await setup({ expected: "Old SEO", body: true, remoteBody,
    hero: true, targetFile: formerFile, captionOnly: true });
  const stable = decodeArticleSeoReceipt(f.mapping().content_hash);
  const oldHash = f.mapping().content_hash;
  const legacyEnvelope = JSON.parse(oldHash.slice("seo2:".length));
  delete legacyEnvelope.agreedEditorial;
  f.sql.prepare("UPDATE article_notion_sync SET content_hash=?").run("seo2:" + JSON.stringify(legacyEnvelope));
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  f.notionPage.properties["SEO title"].id = "seo-prop";
  const request = { targetPageId: pageId, eventType: "page.properties_updated", changedPropertyIds: ["seo-prop"] };
  const expectedRow = f.row();

  // The hero caption in the fixture is deliberately different. It must not be
  // chosen as authoritative while there is no verified common baseline.
  const baseline = await f.sweep(request);
  assert.equal(baseline.reviewRequired, 1);
  assert.deepEqual(f.row(), expectedRow);
  assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE managed_articles")));
  const learned = decodeArticleSeoReceipt(f.mapping().content_hash);
  assert.deepEqual(learned.agreedEditorial, { body: stable.agreedEditorial.body, seoTitle: stable.agreedEditorial.seoTitle });
  assert.equal(learned.hash, stable.hash);
  assert.deepEqual(f.uploads, []);

  f.notionPage.last_edited_time = "later-notion-revision";
  Object.assign(f.notionPage.properties["SEO title"], rich("Prvý nový SEO titulok"));
  const edited = await f.sweep(request);
  assert.equal(edited.reviewRequired, 1);
  assert.equal(edited.updated, 0);
  assert.equal(f.row().seo_title, "Prvý nový SEO titulok");
  assert.equal(f.row().image_caption, expectedRow.image_caption);
  assert.equal(f.row().blocks_json, expectedRow.blocks_json);
  assert.equal(f.row().published_at, null);
  f.sql.close();
});

test("the normal signed sweep seeds every equal core group without rewriting the draft", async () => {
  const f = await setup({ expected: "Old SEO", body: true,
    remoteBody: [notionBlock("intro", "paragraph", oldBody.intro),
      notionBlock("p0", "paragraph", oldBody.blocks[0].content)],
    hero: true, targetFile: formerFile, captionOnly: true });
  const old = JSON.parse(f.mapping().content_hash.slice("seo2:".length));
  delete old.agreedEditorial;
  f.sql.prepare("UPDATE article_notion_sync SET content_hash=?").run("seo2:" + JSON.stringify(old));
  f.sql.prepare("UPDATE managed_articles SET image_caption=? WHERE id=?").run("Nový popis", id);
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  const existing = f.row();
  const request = { targetPageId: pageId, eventType: "page.content_updated" };
  const bootstrap = await f.sweep(request);
  assert.equal(bootstrap.unchanged, 1);
  assert.equal(bootstrap.updated, 0);
  assert.equal(bootstrap.failed, 0);
  assert.deepEqual(f.row(), existing);
  assert.equal(f.writes.filter(([sql]) => sql.includes("UPDATE article_notion_sync")).length, 3);
  assert.deepEqual(Object.keys(decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial).sort(),
    ["body", "hero", "seoTitle"]);
  const writeCount = f.writes.length;
  assert.equal((await f.sweep(request)).unchanged, 1);
  assert.equal(f.writes.length, writeCount);
  assert.deepEqual(f.uploads, []);
  f.sql.close();
});

test("the signed draft sweep copies native checklist text in order and leaves the Notion check marks alone", async () => {
  const todo = (id, value, checked) => {
    const node = notionBlock(id, "to_do", value);
    return { ...node, to_do: { ...node.to_do, checked } };
  };
  const remoteBody = [draftBody[0], draftBody[1], todo("water", "Voda a miska", true),
    todo("harness", "Nasadiť postroj", false), notionBlock("bag", "bulleted_list_item", "Pribaliť vrecká")];
  const f = await setup({ body: true, remoteBody, hero: true, targetFile: formerFile, captionOnly: true });
  f.notionPage.properties["Odoslať na Psipedia"] = { type: "checkbox", checkbox: false };
  const request = { targetPageId: pageId, eventType: "page.content_updated" };
  const result = await f.sweep(request);
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.reviewRequired ?? 0, 0);
  const blocks = JSON.parse(f.row().blocks_json);
  assert.deepEqual(blocks.map(b => b.type), ["h2", "bullet-list"]);
  assert.deepEqual(blocks[1].items, ["Voda a miska", "Nasadiť postroj", "Pribaliť vrecká"]);
  assert.equal(remoteBody[2].to_do.checked, true);
  assert.equal(remoteBody[3].to_do.checked, false);
  assert.equal(f.row().published_at, null);

  const writeCount = f.writes.length;
  remoteBody[2].to_do.checked = false;
  f.notionPage.last_edited_time = "later-check-mark";
  assert.equal((await f.sweep(request)).unchanged, 1);
  assert.equal(f.writes.length, writeCount);
  f.sql.close();
});


test("one signed draft edit transports explicit takeaway clear, canonical and update label alongside body and caption", async () => {
  const canonical = newCanonical;
  const f = await setup({ group:"canonicalOverride", previousScalar:oldCanonical, expected:canonical,
    takeaway:true, takeawayText:"", previousTakeawayRich:JSON.stringify(editorial.legacyRichTextToDocument("Pôvodné stručné zhrnutie")),
    label:true, labelDay:"2024-02-29", labelShow:true,
    body:true, hero:true, targetFile:formerFile, captionOnly:true });
  Object.assign(f.notionPage.properties, scalarCell("seoTitle", "Old SEO"));
  const names = ["To najdôležitejšie", "Canonical URL", "Dátum poslednej aktualizácie", "Zobraziť aktualizáciu"];
  const ids = names.map((name, i) => f.notionPage.properties[name].id = "metadata-prop-" + i);
  f.notionPage.properties["Odoslať na Psipedia"] = { type:"checkbox", checkbox:false, id:"publish-id" };
  const request = { targetPageId:pageId, eventType:"page.properties_updated", changedPropertyIds:ids };
  const mixed = await f.sweep({ ...request, changedPropertyIds:[...ids, "publish-id"] });
  assert.equal(mixed.reviewRequired, 1);
  assert.deepEqual(f.writes, []);
  const result = await f.sweep(request);
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(f.row().takeaway, "");
  assert.equal(f.row().canonical_url, canonical);
  assert.equal(f.row().content_updated_at, "2024-02-29T00:00:00.000Z");
  assert.equal(f.row().show_updated_label, 1);
  assert.equal(f.row().intro, "Nový úvod článku");
  assert.equal(f.row().image_caption, "Nový popis");
  assert.equal(f.row().slug, "draft");
  assert.equal(f.row().status, "draft");
  assert.equal(f.row().published_at, null);
  const proof = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.equal(proof.takeaway, null);
  assert.ok(proof.canonicalOverride && proof.updatedLabel);
  const count = f.writes.length;
  assert.equal((await f.sweep(request)).unchanged, 1);
  assert.equal(f.writes.length, count);
  f.sql.close();
});

test("one signed draft edit transports mapped topics, breed relation and author but not the Notion people field", async () => {
  const f = await setup({ topics:true, breeds:true, author:true,
    body:true, hero:true, targetFile:formerFile, captionOnly:true });
  const names = ["Témy článku", "Prepojené plemená", "Autor profil ID", "Redakčný autor"];
  const ids = names.map((name, i) => f.notionPage.properties[name].id = "relation-prop-" + i);
  f.notionPage.properties.Autor.id = "people-id";
  f.notionPage.properties["Odoslať na Psipedia"] = { type:"checkbox", checkbox:false };
  const request = { targetPageId:pageId, eventType:"page.properties_updated", changedPropertyIds:ids };
  const rejected = await f.sweep({ ...request, changedPropertyIds:[...ids,"people-id"] });
  assert.equal(rejected.reviewRequired, 1);
  assert.deepEqual(f.writes, []);
  const result = await f.sweep(request);
  assert.equal(result.updated, 1);
  assert.equal(result.failed, 0);
  assert.equal(f.row().author_profile_id, 2);
  assert.equal(f.row().author, "Nová autorka");
  assert.equal(f.row().published_at, null);
  const proof = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  const expected = await projection.digestArticleEditorialValues({
    author:{profileId:2,byline:"Nová autorka"},
    relatedBreeds:[{breedId:32,pageId:breedPages[1].replaceAll("-","")}],
    topics:[topicLabels[1],topicLabels[2]].sort(),
  });
  assert.equal(proof.author, expected.author);
  assert.equal(proof.relatedBreeds, expected.relatedBreeds);
  assert.equal(proof.topics, expected.topics);
  assert.deepEqual(f.sql.prepare("SELECT breed_id FROM breed_article_relations WHERE article_id=123").all().map(row=>row.breed_id),[32]);
  const count = f.writes.length;
  assert.equal((await f.sweep(request)).unchanged, 1);
  assert.equal(f.writes.length, count);
  f.sql.close();
});


test("signed content edit writes recognized source links separately from prose, including an explicit empty section", async () => {
  for (const targetSources of [nextSources, []]) {
    const f = await setup({ sources:true, targetSources, body:true, hero:true, targetFile:formerFile, captionOnly:true });
    f.notionPage.properties["Odoslať na Psipedia"] = {type:"checkbox",checkbox:false};
    const request = {targetPageId:pageId,eventType:"page.content_updated"};
    const result = await f.sweep(request);
    assert.equal(result.updated, 1);
    assert.equal(result.failed, 0);
    assert.equal(f.row().intro, "Nový úvod článku");
    assert.deepEqual(JSON.parse(f.row().blocks_json).map(block=>block.type), ["h2","text"]);
    assert.deepEqual(JSON.parse(f.row().sources_json), targetSources);
    assert.equal(f.row().image_caption, "Nový popis");
    assert.equal(f.row().published_at, null);
    const count = f.writes.length;
    assert.equal((await f.sweep(request)).unchanged, 1);
    assert.equal(f.writes.length, count);
    f.sql.close();
  }
});

test("signed content edit without a source heading cannot infer a clear", async () => {
  const f = await setup({ body:true, hero:true, targetFile:formerFile, captionOnly:true });
  const retained = JSON.stringify(initialSources);
  f.sql.prepare("UPDATE managed_articles SET sources_json=?").run(retained);
  f.notionPage.properties["Odoslať na Psipedia"] = {type:"checkbox",checkbox:false};
  const result = await f.sweep({targetPageId:pageId,eventType:"page.content_updated"});
  assert.equal(result.updated, 1);
  assert.equal(f.row().sources_json, retained);
  assert.equal(f.writes.some(([sql])=>sql.includes("SET sources_json")), false);
  f.sql.close();
});


test("malformed recognized source section cannot migrate into prose or erase structured sources", async () => {
  const f = await setup({ sources:true, targetSources:[{label:"Neplatný zdroj",url:"http://example.org"}],
    body:true, hero:true, targetFile:formerFile, captionOnly:true });
  f.notionPage.properties["Odoslať na Psipedia"] = {type:"checkbox",checkbox:false};
  const before = f.row();
  const result = await f.sweep({targetPageId:pageId,eventType:"page.content_updated"});
  assert.equal(result.reviewRequired, 1);
  assert.equal(result.updated, 0);
  assert.equal(f.row().blocks_json, before.blocks_json);
  assert.equal(f.row().sources_json, before.sources_json);
  assert.equal(f.row().seo_title, "Notion SEO");
  assert.equal(f.row().image_caption, "Nový popis");
  f.sql.close();
});

for (const status of ["scheduled", "published"]) {
  const publishedAt = "2026-12-11T12:00:00.000Z";
  const witness = { status, publishedAt };
  test(`mapped ${status} SEO title lands through the store without changing publication`, async () => {
    const f = await setup();
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=?").run(status, publishedAt);
    const before = f.row();
    const scoped = { pair, group: "seoTitle", editorialLifecycle: witness };
    await assert.rejects(f.sync(), /IDENTITY_MISMATCH/);
    assert.equal(await f.sync(scoped), "updated");
    const { seo_title, updated_at, updated_by, ...unchanged } = f.row();
    assert.equal(seo_title, "Notion SEO");
    assert.notEqual(updated_at, before.updated_at);
    assert.equal(updated_by, "notion-sync@psipedia.sk");
    const { seo_title: oldTitle, updated_at: oldRevision, updated_by: oldEditor, ...original } = before;
    assert.deepEqual(unchanged, original);
    assert.equal(await f.sync(scoped), "unchanged");
    assert.equal(f.row().updated_at, updated_at);
  });

  test(`a changed ${status} publication timestamp prevents a write and acknowledgement`, async () => {
    const f = await setup({ race: "published" });
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=?").run(status, publishedAt);
    const before = f.mapping();
    await assert.rejects(f.sync({ pair, group: "seoTitle", editorialLifecycle: witness }), /CAS_CONFLICT/);
    assert.equal(f.row().seo_title, "Old SEO");
    assert.deepEqual(f.mapping(), before);
  });
}

for (const status of ["scheduled", "published"]) {
  const publishedAt = "2026-12-10T12:00:00.000Z";
  const witness = { status, publishedAt };
  test(`mapped ${status} Notion content uses the editor body store while preserving title, media and publication`, async () => {
    const f = await setup({ body: true });
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=?").run(status, publishedAt);
    const before = f.row();
    const scoped = { pair, group: "body", editorialLifecycle: witness };
    await assert.rejects(f.sync(), /IDENTITY_MISMATCH/);
    assert.equal(await f.sync(scoped), "updated");
    assert.equal(f.row().intro, "Nový úvod článku");
    assert.match(f.row().blocks_json, /Nový odsek článku/);
    for (const key of ["status","published_at","slug","title","seo_title","image_key","image_url"])
      assert.equal(f.row()[key], before[key], key);
    assert.equal(await f.sync(scoped), "unchanged");
  });

  test(`a changed ${status} publication timestamp prevents a body write and acknowledgement`, async () => {
    const f = await setup({ body: true, race: "published" });
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=?").run(status, publishedAt);
    const before = f.row(), mapping = f.mapping();
    await assert.rejects(f.sync({ pair, group: "body", editorialLifecycle: witness }), /CAS_CONFLICT/);
    assert.equal(f.row().blocks_json, before.blocks_json);
    assert.deepEqual(f.mapping(), mapping);
  });
}

for (const status of ["scheduled", "published"]) {
  const publishedAt = "2026-12-10T12:00:00.000Z";
  const witness = { status, publishedAt };
  test(`one signed mapped ${status} event applies content, SEO and media, and verifies the whole batch`, async () => {
    const f = await setup({ body:true, hero:true, ogImage:true, previousOgKey:ogOldKey, ogUrl:null,
      group:"metaDescription", rawNotion:{...scalarCell("metaDescription",""), ...scalarCell("seoTitle","Notion SEO")} });
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=?").run(status, publishedAt);
    const before = f.row();
    f.notionPage.properties.Stav.select.name = status === "published" ? "Publikované" : "Ready";
    f.notionPage.properties["Meta description"].id = "description";
    f.notionPage.properties["OG obrázok"].id = "og";
    f.notionPage.properties["URL Psipedia"].id = "url";
    f.notionPage.properties["URL Psipedia"].url = "https://psipedia.sk/clanky/fixture";
    const mode = { NOTION_ARTICLE_EDITORIAL_MODE:"mapped", NOTION_ARTICLE_EDITORIAL_PILOT_PAIR:undefined };
    const edit = { targetPageId:pageId, eventType:"page.properties_updated", changedPropertyIds:["description","og"] };
    assert.equal((await f.sweep({}, mode)).unchanged, 1, "an unsigned sweep cannot import the article");
    assert.equal((await f.sweep({ ...edit, changedPropertyIds:["url"] }, mode)).unchanged, 1);
    assert.deepEqual(f.writes, []);
    const result = await f.sweep(edit, mode);
    assert.equal(result.updated, 1);
    assert.equal(result.failed, 0);
    assert.equal(result.reviewRequired ?? 0, 0);
    assert.equal(f.row().intro, "Nový úvod článku");
    assert.equal(f.row().seo_title, "Notion SEO");
    assert.equal(f.row().meta_description, "");
    assert.equal(f.row().image_key, f.uploads[0].key);
    assert.equal(f.row().og_image_url, null);
    assert.equal(f.row().og_image_key, null);
    for (const key of ["status","published_at","slug","title","canonical_url"])
      assert.equal(f.row()[key], before[key], key);
    assert.equal(f.objects.has(oldKey), true);
    assert.equal(f.objects.has(ogOldKey), true);
    const writes = f.writes.length;
    assert.equal((await f.sweep(edit, mode)).unchanged, 1);
    assert.equal(f.writes.length, writes);
    assert.equal(f.uploads.length, 1);
    f.sql.close();
  });
}

test("bootstrap confirms only equal observations and enables the first signed edit without writing article content during bootstrap", async () => {
  const f = await setup({ body:true, hero:true, targetFile:null, previousFile:null,
    remoteBody:[notionBlock("intro", "paragraph", oldBody.intro), notionBlock("p", "paragraph", oldBody.blocks[0].content)],
    rawNotion:{...scalarCell("seoTitle", "Old SEO"), ...scalarCell("metaDescription", "Only in Notion")} });
  const publishedAt = "2026-12-10T12:00:00.000Z";
  f.sql.prepare("UPDATE managed_articles SET status='published', published_at=?").run(publishedAt);
  f.notionPage.properties.Stav.select.name = "Publikované";
  f.notionPage.properties["SEO title"].id = "seo";
  const old = f.row();
  const original = decodeArticleSeoReceipt(f.mapping().content_hash);
  f.sql.prepare("UPDATE article_notion_sync SET content_hash=?")
    .run("seo2:" + JSON.stringify({hash:original.hash,seo:{}}));
  const baseline = { targetPageId:pageId, bootstrapEditorialBaseline:true };
  const withoutPilot = {NOTION_ARTICLE_EDITORIAL_PILOT_PAIR:undefined};
  await assert.rejects(f.sweep(baseline, withoutPilot), /BASELINE_SCOPE_INVALID/);
  const review = await f.sweep(baseline, {...withoutPilot,NOTION_ARTICLE_EDITORIAL_MODE:"baseline"});
  assert.ok(review.editorialBaseline.confirmed >= 3);
  assert.ok(review.editorialBaseline.review > 0);
  assert.deepEqual(f.row(), old);
  assert.ok(f.writes.every(([sql]) => !sql.includes("UPDATE managed_articles")));
  assert.deepEqual(f.downloads, []);
  const seeded = decodeArticleSeoReceipt(f.mapping().content_hash).agreedEditorial;
  assert.ok(Object.hasOwn(seeded,"body"));
  assert.ok(Object.hasOwn(seeded,"hero"));
  assert.ok(Object.hasOwn(seeded,"seoTitle"));
  assert.ok(!Object.hasOwn(seeded,"metaDescription"));
  f.notionPage.properties["SEO title"] = { ...scalarCell("seoTitle", "Nový SEO")["SEO title"], id:"seo" };
  f.notionPage.last_edited_time = "remote-revision-first-editor-edit";
  const applied = await f.sweep({targetPageId:pageId,eventType:"page.properties_updated",changedPropertyIds:["seo"]},
    {...withoutPilot,NOTION_ARTICLE_EDITORIAL_MODE:"mapped"});
  assert.equal(applied.updated, 1);
  assert.equal(applied.failed, 0);
  assert.equal(f.row().seo_title, "Nový SEO");
  assert.equal(f.row().published_at, publishedAt);
  assert.equal(f.row().meta_description, old.meta_description);
  f.sql.close();
});
