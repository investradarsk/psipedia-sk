import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Node's native TypeScript stripping cannot resolve bundler-style extensionless
// imports inside a directly imported .ts file. Execute the same production
// source with its real SEO contract through an ESM data URL.
const asUrl = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = async path => ts.transpileModule(
  await readFile(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const seoUrl = asUrl(await compile("../lib/notion-article-seo-properties.ts"));
const contentPlanSource = (await compile("../lib/notion-article-content-plan.ts"))
  .replace('from "./notion-article-seo-properties"', 'from "' + seoUrl + '"');
const {
  buildNotionEditorialPlan, EditorialSyncConflict, buildEditorialStructure, observeEditorialStructure, editorialInsertionIds, articleFirstCopyBody, verifyArticleFirstCopyBody,
  notionEditorialBlockShape, notionEditorialPropertyText,
} = await import(asUrl(contentPlanSource));

const rich = (value, bold = false) => value
  ? [{ type: "text", plain_text: value, text: { content: value },
    annotations: { bold, italic: false } }] : [];
const block = (id, type, value) => ({
  id, type, has_children: false, [type]: { rich_text: rich(value) },
});
const article = () => ({
  id: 11, status: "draft", title: "Názov článku", slug: "clanok",
  intro: "Dlhší úvodný odsek s dôležitými informáciami pre používateľa.",
  blocks: [
    { id: "notion-h", type: "h2", text: "Pôvodný nadpis" },
    { id: "notion-p", type: "text", content: "Pôvodný odsek." },
  ],
  seoTitle: "SEO názov", metaDescription: "Pôvodný SEO opis článku.",
  focusKeyword: "tréning", ogTitle: "SEO názov",
  ogDescription: "Pôvodný SEO opis článku.",
  image: null, imageAlt: "", imageCreditUrl: "",
});
const page = () => ({
  "Názov": { title: rich("Názov článku") },
  "SEO title": { rich_text: rich("SEO názov") },
  "Meta description": { rich_text: rich("Pôvodný SEO opis článku.") },
  "Hlavné kľúčové slovo": { rich_text: rich("tréning") },
  "Hlavný obrázok URL": { url: null },
  "Alt text obrázka": { rich_text: [] },
  "Zdroj obrázka": { url: null },
});
const originalBlocks = () => [
  block("intro", "paragraph", article().intro),
  block("h", "heading_2", "Pôvodný nadpis"),
  block("p", "paragraph", "Pôvodný odsek."),
];
const build = (a = article(), b = originalBlocks(), p = page()) =>
  buildNotionEditorialPlan({ article: a, remoteBlocks: b, pageProperties: p,
    siteUrl: "https://psipedia.sk" });

test("no-op is idempotent: text and SEO round-trip unchanged", () => {
  const result = build();
  assert.equal(result.blocks.length, 0);
  assert.deepEqual(result.properties, {});
});

test("an explicitly selected draft Perex writeback leaves SEO and Notion blocks alone", () => {
  const old = "Pôvodný redakčný perex článku.";
  const perex = "Upravený redakčný perex článku.";
  const properties = { ...page(), Perex: { rich_text: rich(old) } };
  const plan = (fields) => buildNotionEditorialPlan({
    article: article(), remoteBlocks: originalBlocks(), pageProperties: properties,
    siteUrl: "https://psipedia.sk", seoFields: [], ...fields,
  });
  assert.deepEqual(plan({}).properties, {});
  const change = plan({ perex });
  assert.deepEqual(Object.keys(change.properties), ["Perex"]);
  assert.equal(change.propertyBefore.Perex, old);
  assert.equal(change.propertyAfter.Perex, perex);
  assert.equal(change.blocks.length, 0);
});

test("Admin heading and paragraph edits preserve slot ordering and original Notion block identities", () => {
  const a = article();
  a.blocks[0].text = "Upravený nadpis";
  a.blocks[1].content = "Nový odsek.";
  const plan = build(a);
  assert.deepEqual(plan.blocks.map((b) => b.id), ["h", "p"]);
  assert.deepEqual(plan.blocks.map((b) => b.type), ["heading_2", "paragraph"]);
  assert.match(JSON.stringify(plan.blocks[0].payload), /Upravený nadpis/);
  assert.match(JSON.stringify(plan.blocks[1].payload), /Nový odsek/);
  assert.notEqual(plan.blocks[0].before, plan.blocks[0].after);
});

test("title, SEO, optional OG and explicit clearing are precise property PATCH changes", () => {
  const a = article();
  const p = page();
  p["OG title"] = { rich_text: rich("SEO názov") };
  p["OG popis"] = { rich_text: rich("Pôvodný SEO opis článku.") };
  a.title = "Nový názov";
  a.metaDescription = "";
  a.ogDescription = "Nový OG opis";
  const plan = build(a, originalBlocks(), p);
  assert.deepEqual(Object.keys(plan.properties).sort(),
    ["Názov", "Meta description", "OG popis"].sort());
  assert.deepEqual(plan.properties["Meta description"].rich_text, []);
  assert.equal(plan.propertyBefore["Názov"], "Názov článku");
  assert.equal(plan.propertyAfter["Názov"], "Nový názov");
});

test("formatting marks are transferred without stripping links or bold", () => {
  const a = article();
  a.blocks[1].richText = {
    version: 1, type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "Odkaz", marks: [{ type: "bold" },
        { type: "link", href: "https://example.org/" }] },
    ] }],
  };
  const plan = build(a);
  const node = plan.blocks.at(-1).payload.paragraph.rich_text[0];
  assert.equal(node.annotations.bold, true);
  assert.equal(node.text.link.url, "https://example.org/");
});


test("legacy Psipedia HTTP inline links round-trip without changing the saved URL or formatting", () => {
  const a = article();
  const link = "http://psipedia.sk/";
  const linked = value => ({ type: "paragraph", content: [
    { type: "text", text: value, marks: [{ type: "bold" }, { type: "link", href: link }] },
  ] });
  a.intro = "Psipedia.sk\n\nDruhý odsek";
  a.introRichText = { version: 1, type: "doc", content: [linked("Psipedia.sk"),
    { type: "paragraph", content: [{ type: "text", text: "Druhý odsek" }] }] };
  a.blocks[1].content = "Psipedia.sk";
  a.blocks[1].richText = { version: 1, type: "doc", content: [linked("Psipedia.sk")] };
  const expected = articleFirstCopyBody(a, "https://psipedia.sk");
  const actual = expected.map(({ payload }, index) => ({ id: "legacy-" + index, ...payload }));
  verifyArticleFirstCopyBody(expected, actual);
  const links = actual.flatMap(b => (b[b.type].rich_text ?? []).filter(n => n.text?.link));
  assert.equal(links.length, 2);
  assert.ok(links.every(n => n.text.link.url === link && n.annotations.bold === true));
  assert.equal(buildEditorialStructure(a, actual, actual, "https://psipedia.sk"), undefined);
  const plan = build(a, actual);
  assert.equal(plan.blocks.length, 0);
});

test("legacy link exception cannot relax media or other unsafe URL validation", () => {
  const a = article();
  for (const href of ["http://example.org/", "http://psipedia.sk.evil.example/", "http://user:pass@psipedia.sk/", "http://psipedia.sk:8080/", "javascript:alert(1)"]) {
    a.blocks[1].richText = { version: 1, type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "Odkaz", marks: [{ type: "link", href }] },
    ] }] };
    assert.throws(() => articleFirstCopyBody(a, "https://psipedia.sk"), /UNSUPPORTED_EDITORIAL_URL/);
  }
  a.blocks = [{ id: "image", type: "image", url: "http://psipedia.sk/media/test.jpg", caption: "Test" }];
  assert.throws(() => articleFirstCopyBody(a, "https://psipedia.sk"), /UNSUPPORTED_EDITORIAL_URL/);
});

test("images retain HTTPS URLs and captions, without dropping alt metadata", () => {
  const a = article();
  a.blocks = [{ id: "i", type: "image", url: "/media/article.jpg",
    imageKey: "article.jpg", alt: "Labrador pri vode", caption: "Labrador pri vode" }];
  const b = [originalBlocks()[0], {
    id: "i", type: "image", image: {
      type: "external", external: { url: "https://psipedia.sk/media/old.jpg" },
      caption: rich("Labrador pri vode"),
    },
  }];
  const plan = build(a, b);
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].payload.image.external.url,
    "https://psipedia.sk/media/article.jpg");
});

test("same-slot supported list order can update; insert/delete and type reorder fail closed", () => {
  const a = article();
  a.blocks = [{ id: "l", type: "bullet-list", items: ["Druhý", "Prvý"] }];
  const b = [originalBlocks()[0], block("l1", "bulleted_list_item", "Prvý"),
    block("l2", "bulleted_list_item", "Druhý")];
  assert.deepEqual(build(a, b).blocks.map((op) => op.id), ["l1", "l2"]);
  a.blocks[0].items.push("Tretí");
  assert.throws(() => build(a, b), /UNSUPPORTED_BLOCK_INSERT_DELETE/);
  assert.throws(() => build(article(), [b[0], block("x", "quote", "x"), b[2]]),
    /UNSUPPORTED_BLOCK_REORDER_OR_TYPE/);
});

test("unsupported Notion children/marks and unsafe Admin blocks never disappear", () => {
  const unknown = originalBlocks();
  unknown[2] = { id: "x", type: "child_page", child_page: { title: "Sensitive" } };
  assert.throws(() => build(article(), unknown), EditorialSyncConflict);
  const withChildren = originalBlocks();
  withChildren[2].has_children = true;
  assert.throws(() => build(article(), withChildren), /UNSUPPORTED_NOTION_CHILDREN/);
  const a = article();
  a.blocks[1] = { id: "g", type: "gallery", images: [] };
  assert.throws(() => build(a), /UNSUPPORTED_ADMIN_BLOCK_GALLERY/);
  const underlined = originalBlocks();
  underlined[2].paragraph.rich_text[0].annotations.strikethrough = true;
  assert.throws(() => build(article(), underlined), /UNSUPPORTED_NOTION_MARK/);
});

test("scheduled and published articles cannot enter editorial planner", () => {
  for (const status of ["published", "scheduled"]) {
    const a = article(); a.status = status;
    assert.throws(() => build(a), /NOT_A_DRAFT/);
  }
});

test("partial retries have stable preimage and target block fingerprints", () => {
  const a = article();
  a.blocks[0].text = "Po úprave";
  const plan = build(a);
  const op = plan.blocks[0];
  assert.equal(op.before, notionEditorialBlockShape(originalBlocks()[1]));
  const patched = { id: "h", type: "heading_2", heading_2: {
    rich_text: rich("Po úprave"),
  } };
  assert.equal(op.after, notionEditorialBlockShape(patched));
  assert.equal(notionEditorialPropertyText({ rich_text: rich("SEO názov") }, "rich_text"), "SEO názov");
});

test("existing draft source, affiliate, gallery and related blocks stay in the manifest lane without V3",async()=>{
  const sync=await readFile(new URL("../lib/notion-article-sync.ts",import.meta.url),"utf8");
  // Execute the actual projection and manifest layout helpers, not a separate implementation.
  const helpers=sync.slice(sync.indexOf("function manifestOwned("),sync.indexOf("function manifestCodeText("))+
    sync.slice(sync.indexOf("function manifestComparable("),sync.indexOf("function manifestRichText("));
  const compiled=ts.transpileModule(helpers+"\nexport { stagedNativeArticleProjection,manifestLayout };",{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const {stagedNativeArticleProjection,manifestLayout}=await import(asUrl(compiled));
  const a=article();
  const specials=[
    {id:"notion-manifest-test-1",type:"source",title:"Zdroj",url:"https://example.org/"},
    {id:"notion-manifest-test-2",type:"cta",label:"Affiliate",url:"https://example.org/shop"},
    {id:"notion-manifest-test-3",type:"gallery",images:[]},
    {id:"notion-manifest-test-4",type:"related",items:[]}
  ];
  a.blocks.push(...specials,{id:"local-promo",type:"psipedia-promo"});
  const before=structuredClone(a);
  a.blocks[1].content="Nový odsek.";
  const plan=build(stagedNativeArticleProjection(a));
  assert.deepEqual(plan.blocks.map(b=>b.id),["p"]);
  assert.deepEqual(manifestLayout(a.blocks),manifestLayout(before.blocks));
  assert.equal(manifestLayout(a.blocks).length,4);
  assert.equal(manifestLayout(a.blocks,true).length,5);
  assert.deepEqual(manifestLayout(a.blocks,new Set(["local-promo"])),manifestLayout(a.blocks,true));
  assert.equal(a.blocks.length,7);
  const image={id:"local-image",type:"image",url:"/media/articles/photo.jpg",imageKey:"articles/photo.jpg",alt:"Pes na prechádzke",caption:"Popis fotografie",size:"normal"};
  assert.equal(stagedNativeArticleProjection({...a,blocks:[image]}).blocks.length,0);
  assert.deepEqual(manifestLayout([image]),[{type:"image",url:image.url,imageKey:image.imageKey,alt:image.alt,caption:image.caption,size:image.size,beforeBlockIndex:0}]);
  assert.match(sync,/const manifestLane=staged\|\|\[article\.blocks,args\.before\?\.blocks,current\.blocks\]/);
  assert.match(sync,/const scope=fixtureGroups \? \{[\s\S]*?\} : manifestLane\?articleEditorialScope\(args\.before!,article,staged\):undefined/);
  assert.match(sync,/plan\.scope\?\.body\|\|plan\.manifest\|\|plan\.manifestCreate/);
});
test("source contracts: outbox, content gating, no-publish and post-commit integration", async () => {
  const [sync, route, migration] = await Promise.all([
    readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/articles/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0138_article_editorial_outbox.sql", import.meta.url), "utf8"),
  ]);
  assert.match(sync, /NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED/);
  assert.match(sync, /article\.status !== "draft"/);
  assert.match(sync, /ADMIN_ARTICLE_REVISION_CONFLICT/);
  assert.match(sync, /NOTION_EDITORIAL_REMOTE_CONFLICT/);
  assert.match(sync, /NOTION_EDITORIAL_BLOCK_CONFLICT/);
  assert.match(sync, /NOTION_EDITORIAL_VERIFICATION_FAILED/);
  assert.match(sync, /INSERT OR IGNORE INTO article_notion_editorial_outbox/);
  assert.match(sync, /NOTION_EDITORIAL_WRITEBACK_PENDING/);
  assert.match(sync, /ADMIN_UNACKNOWLEDGED_EDITORIAL_REVISION/);
  assert.match(sync, /adminTime > receiptTime/);
  assert.match(migration, /article_id INTEGER NOT NULL UNIQUE/);
  assert.match(route, /writeBackDraftArticleContentToNotion/);
  assert.match(route, /before\.status === "draft" && article\.status === "draft"/);
  assert.match(route, /writeBackPublishedArticleToNotion/);
  assert.match(route, /notionEditorialWriteback = \{ status: "blocked", code \}/);
  assert.match(route, /return Response\.json\(\{ article, \.*\(notionEditorialWriteback/);
});


test("Notion property type drift cannot be mistaken for an empty SEO, title or URL field", () => {
  assert.throws(
    () => notionEditorialPropertyText({ type: "select", select: null }, "rich_text"),
    /NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT/,
  );
  assert.throws(
    () => notionEditorialPropertyText({ type: "rich_text", rich_text: null }, "rich_text"),
    /NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT/,
  );
  assert.throws(
    () => notionEditorialPropertyText({ type: "url", url: { address: "malformed" } }, "url"),
    /NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT/,
  );
  const p = page();
  p["SEO title"] = { type: "number", number: 42 };
  const a = article();
  a.seoTitle = "Changed by Admin";
  assert.throws(() => build(a, originalBlocks(), p), /NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT/);
  assert.equal(notionEditorialPropertyText({ type: "url", url: null }, "url"), "");
});

test("main image and SEO writeback preserve separate metadata without changing publication", () => {
  const a = article();
  a.image = "https://psipedia.sk/media/replaced.webp";
  a.imageAlt = "Pes na lúke";
  a.imageCreditUrl = "https://example.org/source";
  a.seoTitle = "Nový titul pre vyhľadávače";
  const plan = build(a);
  assert.equal(plan.properties["Hlavný obrázok URL"].url, a.image);
  assert.equal(plan.properties["Zdroj obrázka"].url, a.imageCreditUrl);
  assert.match(JSON.stringify(plan.properties["Alt text obrázka"]), /Pes na lúke/);
  assert.match(JSON.stringify(plan.properties["SEO title"]), /Nový titul/);
  assert.equal(Object.hasOwn(plan.properties, "Stav"), false);
  assert.equal(Object.hasOwn(plan.properties, "Psipedia ID"), false);
  assert.equal(Object.hasOwn(plan.properties, "Slug"), false);
  assert.equal(Object.hasOwn(plan.properties, "Kategória"), false);
});

test("malformed Notion rich text cannot become an empty paragraph", () => {
  const b = originalBlocks();
  b[2].paragraph.rich_text = { invalid: true };
  assert.throws(() => build(article(), b), /INVALID_REMOTE_RICH_TEXT/);
});

test("canonical prepared D1 0138 journal enforces foreign keys, single owner and CAS lease in SQLite", async () => {
  const sql = await readFile(new URL("../drizzle/0138_article_editorial_outbox.sql", import.meta.url), "utf8");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("CREATE TABLE managed_articles (id INTEGER PRIMARY KEY);");
    db.exec("CREATE TABLE article_notion_sync (notion_page_id TEXT PRIMARY KEY, article_id INTEGER UNIQUE);");
    db.exec(sql);
    db.exec("INSERT INTO managed_articles (id) VALUES (11), (12);");
    db.exec("INSERT INTO article_notion_sync (notion_page_id, article_id) VALUES ('p11', 11), ('p12', 12);");
    const create = db.prepare("INSERT INTO article_notion_editorial_outbox (notion_page_id, article_id, article_updated_at, base_content_hash, operations_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    create.run("p11", 11, "rev11", "hash", "{}", "2026-10-21T00:00:00.000Z", "2026-10-21T00:00:00.000Z");
    assert.throws(() => create.run("p12", 11, "rev11", "hash", "{}", "now", "now"), /UNIQUE/);
    const claim = db.prepare("UPDATE article_notion_editorial_outbox SET lease_owner = ?, lease_until = ? WHERE notion_page_id = ? AND (lease_owner IS NULL OR lease_until <= ?)");
    assert.equal(claim.run("worker-a", "2026-10-22T00:00:00.000Z", "p11", "2026-10-21T00:00:00.000Z").changes, 1);
    assert.equal(claim.run("worker-b", "2026-10-22T00:00:00.000Z", "p11", "2026-10-21T00:00:00.000Z").changes, 0);
    db.prepare("DELETE FROM article_notion_sync WHERE notion_page_id = ?").run("p11");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM article_notion_editorial_outbox").get().n, 0);
  } finally {
    db.close();
  }
});

test("production enables the global editorial draft writeback without a per-article canary", async () => {
  const [config, sync, route] = await Promise.all([
    readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
    readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/articles/[id]/route.ts", import.meta.url), "utf8"),
  ]);
  const vars = JSON.parse(config).vars;
  assert.equal(vars.NOTION_ARTICLE_SYNC_ENABLED, "true");
  assert.equal(vars.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED, "true");
  assert.match(sync, /if \(!flagEnabled\(args\.bindings\.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED\)\)/);
  assert.match(route, /before\.status === "draft" && article\.status === "draft"/);
  assert.match(sync, /if \(article\.status !== "draft"\)/);
  assert.match(sync, /SELECT notion_page_id, article_id, content_hash FROM article_notion_sync WHERE article_id = \?/);
  assert.doesNotMatch(config, /NOTION_ARTICLE_WRITEBACK_CANARY|NOTION_ARTICLE_WRITEBACK_ALLOWLIST/);
});

test("staged scheduled and published editorial planning touches only selected cells",()=>{
  for(const status of ["published","scheduled"]){
    const a=article();a.status=status;a.title="Nový titul";
    const p={...page(),Perex:{rich_text:rich("Pôvodný perex článku.")}};
    const plan=buildNotionEditorialPlan({article:a,remoteBlocks:[{id:"unsupported",type:"unsupported"}],pageProperties:p,siteUrl:"https://psipedia.sk",allowNonDraft:true,scope:{properties:["Názov"],body:false},seoFields:[]});
    assert.deepEqual(Object.keys(plan.properties),["Názov"]);
    assert.equal(plan.blocks.length,0);
    assert.equal(plan.blockSnapshots.length,0);
    assert.throws(()=>buildNotionEditorialPlan({article:a,remoteBlocks:originalBlocks(),pageProperties:p,siteUrl:"https://psipedia.sk",allowNonDraft:true,scope:{properties:["Kredit fotografie"],body:false},seoFields:[]}),/NOTION_ARTICLE_PROPERTY_MISSING/);
  }
});

test("structural middle insertion preserves original notes and unchanged block identities",()=>{
  const a=article();a.blocks.splice(1,0,{id:"new",type:"text",content:"Nový odsek."});
  const body=originalBlocks(),note=block("private","heading_2","SEO");
  const plan=buildEditorialStructure(a,body,[...body,note],"https://psipedia.sk");
  assert.equal(plan.remove.length,0);assert.equal(plan.insert.length,1);
  assert.deepEqual(plan.prefix.map(b=>b.id),["intro","h"]);assert.deepEqual(plan.suffix.map(b=>b.id),["p","private"]);
  assert.equal(observeEditorialStructure(plan,[...body,note]).complete,false);
  const newBlock=block("remote-new","paragraph","Nový odsek.");
  plan.insertedIds=editorialInsertionIds(plan,[newBlock]);
  assert.equal(observeEditorialStructure(plan,[body[0],body[1],newBlock,body[2],note]).complete,true);
  assert.throws(()=>observeEditorialStructure(plan,[body[0],body[1],newBlock,body[2],block("private","heading_2","Changed")]));
});
test("structural delete and reorder preserve unrelated notes and reject unknown append",()=>{
  const a=article();a.blocks.reverse();
  const body=originalBlocks(),note=block("private","heading_2","SEO");
  const plan=buildEditorialStructure(a,body,[...body,note],"https://psipedia.sk");
  assert.deepEqual(plan.remove.map(b=>b.id),["h","p"]);
  assert.equal(plan.insert.length,2);
  const added=[block("new-p","paragraph",a.blocks[0].content),block("new-h","heading_2",a.blocks[1].text)];
  assert.throws(()=>observeEditorialStructure(plan,[...body,...added,note]),/NOTION_EDITORIAL_APPEND_UNCERTAIN/);
  plan.insertedIds=editorialInsertionIds(plan,added);
  assert.deepEqual(observeEditorialStructure(plan,[...body,...added,note]).remaining,["h","p"]);
  assert.throws(()=>observeEditorialStructure(plan,[body[0],body[2],...added,note]),/NOTION_EDITORIAL_STRUCTURE_CONFLICT/);
  plan.deleteStartedIds=["h"];
  assert.deepEqual(observeEditorialStructure(plan,[body[0],body[2],...added,note]).remaining,["p"]);
  plan.deleteStartedIds.push("p");
  assert.equal(observeEditorialStructure(plan,[body[0],...added,note]).complete,true);
  const shorter=article();shorter.blocks.pop();
  const deletion=buildEditorialStructure(shorter,body,[...body,note],"https://psipedia.sk");
  assert.equal(deletion.insert.length,0);assert.deepEqual(deletion.remove.map(b=>b.id),["p"]);
  deletion.deleteStartedIds=["p"];
  assert.equal(observeEditorialStructure(deletion,[body[0],body[1],note]).complete,true);
});

test("first-copy native serialization uses the same exact readback shapes",()=>{
  const expected=articleFirstCopyBody(article(),"https://psipedia.sk");
  assert.equal(expected.length,originalBlocks().length);
  verifyArticleFirstCopyBody(expected,originalBlocks());
  assert.throws(()=>verifyArticleFirstCopyBody(expected,originalBlocks().slice(1)),/NOTION_ARTICLE_FIRST_COPY_BODY_CONFLICT/);
});

test("native underline round-trips without flattening italic or bold marks",()=>{
  const a=article();a.blocks[1].richText={version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Pôvodný odsek.",marks:[{type:"underline"},{type:"italic"}]}]}]};
  const b=originalBlocks();b[2].paragraph.rich_text[0].annotations.underline=true;b[2].paragraph.rich_text[0].annotations.italic=true;
  assert.equal(build(a,b).blocks.length,0);
  assert.equal(build(a).blocks[0].payload.paragraph.rich_text[0].annotations.underline,true);
});

test("V3 article topic multi-select supports addition and explicit clear without touching prose",()=>{
  const a=article(),p={...page(),"Témy článku":{type:"multi_select",multi_select:[]}};
  const plan=()=>buildNotionEditorialPlan({article:a,remoteBlocks:originalBlocks(),pageProperties:p,siteUrl:"https://psipedia.sk",seoFields:[],scope:{body:false,properties:["Témy článku"]}});
  a.topicNames=["Zuby","Výcvik"];
  const add=plan();
  assert.deepEqual(add.properties,{"Témy článku":{multi_select:[{name:"Výcvik"},{name:"Zuby"}]}});
  assert.equal(add.blocks.length,0);
  p["Témy článku"].multi_select=[{name:"Zuby"},{name:"Výcvik"}];
  assert.deepEqual(plan().properties,{});
  a.topicNames=[];
  assert.deepEqual(plan().properties,{"Témy článku":{multi_select:[]}});
  p["Témy článku"].has_more=true;
  assert.throws(plan,/PROPERTY_INCOMPLETE/);
});
test("empty canonical text document can be serialized as an empty Notion paragraph",()=>{
  const a=article();
  a.blocks[1]={id:"notion-p",type:"text",content:"",richText:{version:1,type:"doc",content:[]}};
  const plan=build(a);
  assert.deepEqual(plan.blocks[0].payload,{paragraph:{rich_text:[]}});
});

test("V3 signed hero ALT edits preserve other image and SEO fields and incomplete hero cannot clear",async()=>{
  const sync=await readFile(new URL("../lib/notion-article-sync.ts",import.meta.url),"utf8");
  const helper=sync.slice(sync.indexOf("async function prepareV3SignedArticleHero("),sync.indexOf("async function cleanupImageKeys("));
  const compiled=ts.transpileModule(helper+"\nexport { prepareV3SignedArticleHero };",{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  const helpers=`const SITE_URL="https://psipedia.sk";
  const propertyRecord=(page,name)=>page.properties?.[name];
  const notionEditorialPropertyText=(raw,type)=>type==="url"?raw.url??"":raw.rich_text.map(x=>x.plain_text).join("");
  const notionArticleMainImageSource=page=>({url:page.properties["Hlavný obrázok URL"].url??"",kind:"url"});
  const prepareNotionMainImage=()=>{throw Error("unexpected download")};\n`;
  const {prepareV3SignedArticleHero}=await import(asUrl(helpers+compiled));
  const before={image:"/media/article.jpg",imageKey:"article.jpg",imageAlt:"Pôvodný ALT"};
  const payload={title:"Článok",ogImageUrl:"/media/og.jpg",ogImageKey:"og.jpg",imageCreditUrl:"https://example.org"};
  const remote={properties:{"Alt text obrázka":{type:"rich_text",rich_text:[{plain_text:"Nový ALT"}]}}};
  const alt=await prepareV3SignedArticleHero({},remote,payload,before,new Set(["imageAlt"]));
  assert.deepEqual(alt.payload,{...payload,imageUrl:before.image,imageKey:before.imageKey,imageAlt:"Nový ALT"});
  remote.properties["Alt text obrázka"].rich_text=[];
  assert.equal((await prepareV3SignedArticleHero({},remote,payload,before,new Set(["imageAlt"]))).payload.imageAlt,null);
  remote.properties["Hlavný obrázok URL"]={type:"url",url:null};
  await assert.rejects(prepareV3SignedArticleHero({},remote,payload,before,new Set(["imageUrl"])),/HERO_INCOMPLETE/);
  remote.properties["Titulný obrázok"]={type:"files",files:[]};
  const clear=await prepareV3SignedArticleHero({},remote,payload,before,new Set(["imageUrl"]));
  assert.equal(clear.payload.imageUrl,null);
  assert.equal(clear.payload.imageKey,null);
  assert.equal(clear.payload.imageAlt,before.imageAlt);
  assert.equal(clear.payload.ogImageKey,"og.jpg");
  assert.deepEqual(clear.replacedKeys,[]);
});

test("Multi-paragraph introduction exports native formatting and an explicit boundary",()=>{
  const a=article();
  a.introRichText={version:2,type:"doc",content:[
    {type:"paragraph",content:[{type:"text",text:a.intro,marks:[{type:"bold"}]}]},
    {type:"paragraph",content:[{type:"text",text:"Druhý odsek",marks:[{type:"underline"}]}]},
  ]};
  const expected=articleFirstCopyBody(a,"https://psipedia.sk");
  assert.equal(expected.length,5);
  assert.equal(expected[0].payload.paragraph.rich_text[0].annotations.bold,true);
  assert.equal(expected[1].payload.paragraph.rich_text[0].annotations.underline,true);
  assert.equal(expected[2].payload.heading_3.rich_text[0].text.content,"Psipedia – koniec úvodu");
  const remote=originalBlocks();
  const structure=buildEditorialStructure(a,remote,remote,"https://psipedia.sk");
  assert.deepEqual(structure.remove.map(x=>x.id),["intro"]);
  assert.deepEqual(structure.suffix.map(x=>x.id),["h","p"]);
  assert.equal(structure.insert.length,3);
});


test("Notion uploaded hero fingerprint ignores signed URL expiry but detects actual changes",()=>{
  const files=(url,id)=>({type:"files",files:[{type:"file",name:"hero.jpg",...(id?{id}:{}),file:{url,expiry_time:"2026-11-30"}}]});
  const a=files("https://files.example/hero.jpg?signature=one");
  const b=files("https://files.example/hero.jpg?signature=two");
  assert.equal(notionEditorialPropertyText(a,"files"),notionEditorialPropertyText(b,"files"));
  assert.notEqual(notionEditorialPropertyText(a,"files"),notionEditorialPropertyText(files("https://files.example/other.jpg?signature=one"),"files"));
  assert.notEqual(notionEditorialPropertyText(a,"files"),notionEditorialPropertyText({type:"files",files:[]},"files"));
});
test("Hero clear or replacement removes legacy attachment; ALT-only edit preserves it",()=>{
  const p={...page(),"Titulný obrázok":{type:"files",files:[{type:"file",name:"hero.jpg",file:{url:"https://files.example/hero.jpg?sig=1"}}]}};
  const a=article();
  const plan=(properties)=>buildNotionEditorialPlan({article:a,remoteBlocks:originalBlocks(),pageProperties:p,siteUrl:"https://psipedia.sk",seoFields:[],scope:{body:false,properties}});
  a.imageAlt="Nový ALT";
  assert.deepEqual(Object.keys(plan(["Alt text obrázka"]).properties),["Alt text obrázka"]);
  const clear=plan(["Hlavný obrázok URL","Titulný obrázok"]);
  assert.deepEqual(clear.properties,{"Titulný obrázok":{files:[]}});
  a.image="/media/new.jpg";
  assert.deepEqual(plan(["Hlavný obrázok URL","Titulný obrázok"]).properties,{"Hlavný obrázok URL":{url:"https://psipedia.sk/media/new.jpg"},"Titulný obrázok":{files:[]}});
  p["Titulný obrázok"].files=[];
  p["Hlavný obrázok URL"].url="https://psipedia.sk/media/new.jpg";
  assert.deepEqual(plan(["Hlavný obrázok URL","Titulný obrázok"]).properties,{});
});

test("scoped article metadata round-trips caption, day and update label without moving the article", () => {
  const a = { ...article(), status: "published", imageCaption: "Nový popis", contentUpdatedAt: "2026-12-09T00:00:00.000Z", showUpdated: true };
  const props = { ...page(),
    "Popis fotografie": { type: "rich_text", rich_text: rich("Starý popis") },
    "Dátum poslednej aktualizácie": { type: "date", date: null },
    "Zobraziť aktualizáciu": { type: "checkbox", checkbox: false },
    "Stav": { select: { name: "Publikované" } }, "Slug": { rich_text: rich("clanok") },
  };
  const options = { article: a, remoteBlocks: originalBlocks(), pageProperties: props, siteUrl: "https://psipedia.sk",
    allowNonDraft: true, scope: { body: false, properties: ["Popis fotografie", "Dátum poslednej aktualizácie", "Zobraziť aktualizáciu"] } };
  const plan = buildNotionEditorialPlan(options);
  assert.deepEqual(Object.keys(plan.properties), options.scope.properties);
  assert.deepEqual(plan.properties["Dátum poslednej aktualizácie"], { date: { start: "2026-12-09" } });
  assert.deepEqual(plan.properties["Zobraziť aktualizáciu"], { checkbox: true });
  assert.equal(plan.propertyBefore["Dátum poslednej aktualizácie"], "");
  assert.equal(plan.propertyBefore["Zobraziť aktualizáciu"], "false");
  assert.throws(() => buildNotionEditorialPlan({ ...options, pageProperties: { ...props,
    "Dátum poslednej aktualizácie": { type: "date", date: { start: "2026-12-08T15:00:00.000+01:00" } },
  } }), /NOTION_ARTICLE_EDITORIAL_DATE_REVIEW_REQUIRED/);
  const cleared = buildNotionEditorialPlan({ ...options,
    article: { ...a, imageCaption: null, contentUpdatedAt: null, showUpdated: false },
    pageProperties: { ...props, ...plan.properties },
  });
  assert.deepEqual(cleared.properties["Dátum poslednej aktualizácie"], { date: null });
  assert.deepEqual(cleared.properties["Popis fotografie"], { rich_text: [] });
  assert.deepEqual(cleared.properties["Zobraziť aktualizáciu"], { checkbox: false });
});


test("formatted source lists with HTTP and HTTPS links no longer block native article writeback", () => {
  const a=article();
  const items=[
    "_Písomný rozhovor pre _[Psipedia.sk](http://psipedia.sk/)_ december 2026._",
    "[Slovenský zväz psích záprahov](https://mushing.sk/)_._",
    "**Dôležitý zdroj** a _poznámka_.",
  ];
  a.blocks.push({id:"sources",type:"bullet-list",items});
  a.blocks.push({id:"ordered",type:"numbered-list",items:["[IFSS](https://sleddogsport.net/)"]});
  const expected=articleFirstCopyBody(a,"https://psipedia.sk");
  const actual=expected.map(({payload},index)=>({id:"marked-list-"+index,...payload}));
  verifyArticleFirstCopyBody(expected,actual);
  const lists=actual.filter(b=>b.type==="bulleted_list_item"||b.type==="numbered_list_item");
  const reconstruct=b=>b[b.type].rich_text.map(n=>{
    const value=n.text.content;
    if(n.text.link)return "["+value+"]("+n.text.link.url+")";
    if(n.annotations.bold)return "**"+value+"**";
    if(n.annotations.italic)return "_"+value+"_";
    return value;
  }).join("");
  assert.deepEqual(lists.map(reconstruct),[...items,"[IFSS](https://sleddogsport.net/)"]);
  assert.equal(lists[0].bulleted_list_item.rich_text[1].text.link.url,"http://psipedia.sk/");
  assert.equal(buildEditorialStructure(a,actual,actual,"https://psipedia.sk"),undefined);
  assert.equal(build(a,actual).blocks.length,0);
});

test("list markdown that cannot safely become a native hyperlink is kept verbatim",()=>{
  const a=article();
  const item="[Relatívny odkaz](/aktivity/psie-sporty) a **poznámka**";
  a.blocks.push({id:"source",type:"bullet-list",items:[item]});
  const expected=articleFirstCopyBody(a,"https://psipedia.sk");
  const actual=expected.map(({payload},index)=>({id:"literal-list-"+index,...payload}));
  const rich=actual.at(-1).bulleted_list_item.rich_text;
  assert.equal(rich.map(n=>n.text.content).join(""),item);
  assert.ok(rich.every(n=>!n.text.link));
  verifyArticleFirstCopyBody(expected,actual);
});


test("Admin-only formatting and photo layout use the lossless manifest instead of blocking native writeback",async()=>{
  const sync=await readFile(new URL("../lib/notion-article-sync.ts",import.meta.url),"utf8");
  const helpers=sync.slice(sync.indexOf("function manifestOwned("),sync.indexOf("function manifestCodeText("))+
    sync.slice(sync.indexOf("function manifestComparable("),sync.indexOf("function manifestRichText("));
  const compiled=ts.transpileModule(helpers+"\nexport { stagedNativeArticleProjection,manifestLayout };",{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const {stagedNativeArticleProjection,manifestLayout}=await import(asUrl(compiled));
  const a=article();
  const specials=[
    {id:"styled",type:"text",content:"Farebný odsek",richText:{version:2,type:"doc",content:[{type:"paragraph",textAlign:"center",content:[{type:"text",text:"Farebný odsek",marks:[{type:"color",color:"#123456"},{type:"fontSize",value:20}]}]}]}},
    {id:"heading",type:"h2",text:"Nadpis",richText:{version:2,type:"doc",content:[{type:"heading",level:2,content:[{type:"text",text:"Nadpis",marks:[{type:"bold"}]}]}]}},
    {id:"photo",type:"image",url:"/media/photo.jpg",alt:"ALT",caption:"Popis",widthPercent:50,alignment:"center"},
    {id:"video",type:"embed",url:"https://example.org/video",title:"Video",caption:"Popis videa"}
  ];
  a.blocks.push(...specials);
  assert.deepEqual(stagedNativeArticleProjection(a).blocks,a.blocks.slice(0,2));
  assert.deepEqual(manifestLayout(a.blocks),specials.map(({id,...content})=>({...content,beforeBlockIndex:2})));
});
