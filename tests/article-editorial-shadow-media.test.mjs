import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as seo from "../lib/notion-article-seo-properties.ts";
import { digestArticleEditorialValues } from "../lib/article-editorial-projection.ts";
import {
  projectAdminShadowBody, projectNotionShadowBody, projectAdminShadowHero, projectNotionShadowHero,
} from "../lib/article-editorial-shadow-media.ts";

// Exercise the actual production serializer+verifier; fake the provider GET envelope,
// never an HTTP request, and the persisted Admin row after reverse import.
const exports = {};
const source = readFileSync(new URL("../lib/notion-article-content-plan.ts",import.meta.url), "utf8");
runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{
  exports, URL, require(name) {
    if(name === "./notion-article-seo-properties") return seo;
    throw Error("Unexpected production codec dependency: " + name);
  },
});
const { articleFirstCopyBody, verifyArticleFirstCopyBody } = exports;
const id = "40f793fc-1d18-81ec-88fc-d549de8bb5ec";
const key = "articles/2026/16a59650-1b62-442d-aaf6-528ed34ff50c.jpg";
const marks = { bold:false,italic:false,strikethrough:false,underline:false,code:false,color:"default" };
const rich = value => value ? [{ type:"text",text:{content:value,link:null},plain_text:value,href:null,annotations:{...marks} }] : [];
const admin = () => ({
  id:3251, status:"draft", title:"Test článku", slug:"test-clanku",
  intro:"Krátky úvod.", introRichText:null, blocks:[
    { id:"admin-h2",type:"h2",text:"Pozorovanie" },
    { id:"admin-para",type:"text",content:"Pes odpočíva.",alignment:"left" },
    { id:"admin-h3",type:"h3",text:"Ďalší krok" },
  ], seoTitle:"", metaDescription:"", focusKeyword:"",
});
function fromWriter(article) {
  const expected = articleFirstCopyBody(article,"https://psipedia.sk");
  const actual = expected.map(({payload},index) => ({
    ...payload, id:"notion-" + index, has_children:false, archived:false, in_trash:false,
    [payload.type]: { color:"default", ...payload[payload.type],
      rich_text:payload[payload.type].rich_text.map(item => ({
        ...item, plain_text:item.text.content, href:item.text.link?.url ?? null,
        annotations:{...marks,...item.annotations},
      })) },
  }));
  verifyArticleFirstCopyBody(expected,actual);
  return { complete:true,blocks:actual };
}
const digest = async (group, value) => (await digestArticleEditorialValues(value === undefined ? {} : { [group]:value }))[group];
function notionHero({ signed = "first", empty = false } = {}) {
  const prop = value => ({ type:"rich_text", rich_text:rich(value) });
  return { properties:{
    "Hlavný obrázok URL":{ type:"url", url:null },
    "Titulný obrázok":{ type:"files", files:empty ? [] : [{
      id, name:"pes.jpg", type:"file",
      file:{ url:"https://files.notion.example/private/pes.jpg?X-Amz-Signature=" + signed, expiry_time:"2026-12-09T15:00:00Z" },
    }] },
    "Alt text obrázka":prop("Ležiaci pes"), "Popis fotografie":prop("Oddych medzi tréningami."),
    "Kredit fotografie":prop("Meno autora"), "Zdroj obrázka":{ type:"url",url:"https://example.com/fotografia" },
  } };
}
const adminHero = () => ({
  image:"/media/" + key, imageKey:key, imageAlt:"Ležiaci pes",imageCaption:"Oddych medzi tréningami.",
  imageCredit:"Meno autora",imageCreditUrl:"https://example.com/fotografia",
});
async function provenance() {
  const sourceIdentity = "notion-file:" + id;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(sourceIdentity));
  return { sourceIdentity,object:{ key, customMetadata:{ source:"notion-sync",
    notionSourceHash:Buffer.from(bytes).toString("hex") } } };
}

test("actual Notion serializer/GET verifier round-trips the plain D1 body without provider IDs", async () => {
  const d1 = admin();
  const remote = fromWriter(d1);
  const a = projectAdminShadowBody(d1), n = projectNotionShadowBody(remote);
  assert.ok(a && n);
  assert.deepEqual(a,n);
  assert.equal(await digest("body",a),await digest("body",n));
  remote.blocks[2].paragraph.rich_text = rich("Pes sa hrá.");
  const modified = projectNotionShadowBody(remote);
  assert.ok(modified);
  assert.notEqual(await digest("body",a),await digest("body",modified));
  // Reverse normalized D1 stored fixture (rich text shape produced by inbound importer).
  const doc = value => ({ type:"doc",version:1,content:[{type:"paragraph",content:[{type:"text",text:value}]}] });
  d1.blocks[1] = { id:"reimported-block",type:"text",content:"Pes sa hrá.",richText:doc("Pes sa hrá.") };
  d1.introRichText = doc(d1.intro);
  assert.equal(await digest("body",projectAdminShadowBody(d1)),await digest("body",modified));
});
test("unsupported body, incomplete pages, ignored editorial sections and formatting are not empty or equal", () => {
  for (const change of [
    page => page.complete = false,
    page => page.blocks[1].heading_2.is_toggleable = true,
    page => page.blocks[2].paragraph.color = "yellow_background",
    page => page.blocks[2].paragraph.rich_text = rich("Pes\u00a0odpočíva."),
    page => page.blocks[2].paragraph.rich_text[0].annotations.underline = true,
    page => page.blocks[2].has_children = true,
    page => page.blocks.push(page.blocks[0]),
    page => page.blocks[1].heading_2.rich_text = rich("Redakčné poznámky"),
    page => page.blocks[1].heading_2.rich_text = rich("Psipedia – koniec úvodu"),
    page => page.blocks[1].type = "to_do",
    page => page.blocks[1].type = "table",
    page => page.blocks[1].type = "image",
    page => page.blocks = [],
  ]) {
    const page = fromWriter(admin());
    change(page);
    assert.equal(projectNotionShadowBody(page),undefined);
  }
  for (const change of [
    d1 => d1.blocks[1].alignment = "center",
    d1 => d1.blocks.push({ id:"gal",type:"gallery",images:[] }),
    d1 => d1.blocks[0].richText = { type:"doc",version:1,content:[] },
    d1 => delete d1.blocks,
    d1 => d1.blocks[1].content = "- Odpočinok",
    d1 => d1.intro = "Prvý odsek.\n\nDruhý odsek.",
    d1 => d1.introRichText = { type:"doc",version:2,content:[{type:"paragraph",content:[{type:"text",text:d1.intro,marks:[{type:"color",color:"#123456"}]}]}] },
  ]) {
    const d1 = admin();
    change(d1);
    assert.equal(projectAdminShadowBody(d1),undefined);
  }
});
test("native writer and readback preserve bold, italic, literal canonical links, and flat list order", async () => {
  const d1 = admin();
  const link = "https://psipedia.sk/atlas";
  const richDoc = content => ({ type:"doc",version:1,content:[{type:"paragraph",content}] });
  d1.introRichText = richDoc([{type:"text",text:d1.intro,marks:[{type:"bold"}]}]);
  d1.blocks[1].richText = richDoc([
    {type:"text",text:"Pes ",marks:[{type:"italic"}]},
    {type:"text",text:"odpočíva.",marks:[{type:"bold"},{type:"italic"},{type:"link",href:link}]},
  ]);
  d1.blocks.push({id:"bullets",type:"bullet-list",items:["Prvá položka","Druhá položka"]},
    {id:"ordered",type:"numbered-list",items:["Jeden","Dva"]});
  const provider = fromWriter(d1);
  const local = projectAdminShadowBody(d1);
  assert.ok(local);
  assert.equal(await digest("body",local),await digest("body",projectNotionShadowBody(provider)));
  const paragraph = provider.blocks[2].paragraph.rich_text;
  const split = paragraph.pop();
  paragraph.push(...["odpo","číva."].map(part => ({
    ...split,plain_text:part,text:{...split.text,content:part},
  })));
  assert.equal(await digest("body",local),await digest("body",projectNotionShadowBody(provider)));
  paragraph[1].text.link = { url: "https://psipedia.sk/plemena" };
  paragraph[1].href = paragraph[1].text.link.url;
  assert.notEqual(await digest("body",local),await digest("body",projectNotionShadowBody(provider)));

  const markedList = fromWriter(d1);
  markedList.blocks[4].bulleted_list_item.rich_text[0].annotations.italic = true;
  assert.equal(projectNotionShadowBody(markedList),undefined);
  const nested = fromWriter(d1);
  nested.blocks[4].has_children = true;
  assert.equal(projectNotionShadowBody(nested),undefined);
  d1.blocks.push({id:"another-ordered",type:"numbered-list",items:["Strata hranice"]});
  assert.equal(projectAdminShadowBody(d1),undefined);
});
test("hosted hero and D1/R2 copy share verified asset identity despite rotating signed URLs", async () => {
  const n = projectNotionShadowHero(notionHero()), a = await projectAdminShadowHero(adminHero(),await provenance());
  assert.ok(n && a);
  assert.deepEqual(n,a);
  assert.equal(await digest("hero",n), await digest("hero",projectNotionShadowHero(notionHero({signed:"new"}))));
  const changed = adminHero();
  changed.imageCaption = "Nový popis.";
  assert.notEqual(await digest("hero",n), await digest("hero",await projectAdminShadowHero(changed,await provenance())));
  const edited = notionHero();
  edited.properties["Popis fotografie"].rich_text = rich("Nový popis.");
  assert.equal(await digest("hero",projectNotionShadowHero(edited)), await digest("hero",await projectAdminShadowHero(changed,await provenance())));
});
test("missing, stale or conflicting media evidence stays unknown; only explicit clear has null identity", async () => {
  for (const change of [
    page => delete page.properties["Titulný obrázok"],
    page => delete page.properties["Titulný obrázok"].files[0].id,
    page => page.properties["Titulný obrázok"].files[0].type = "external",
    page => page.properties["Titulný obrázok"].files.push(page.properties["Titulný obrázok"].files[0]),
    page => page.properties["Hlavný obrázok URL"].url = "https://example.com/pes.jpg",
    page => delete page.properties["Popis fotografie"],
    page => page.properties["Alt text obrázka"].has_more = true,
  ]) {
    const page = notionHero();
    change(page);
    assert.equal(projectNotionShadowHero(page),undefined);
  }
  assert.equal(await projectAdminShadowHero(adminHero()),undefined);
  for (const change of [
    proof => proof.object.key = key + ".other",
    proof => proof.object.customMetadata.notionSourceHash = "0".repeat(64),
    proof => proof.object.customMetadata.source = "admin-upload",
    proof => proof.sourceIdentity = "notion-file:56f793fc-1d18-81ec-88fc-d549de8bb5ec",
  ]) {
    const proof = await provenance();
    change(proof);
    assert.equal(await projectAdminShadowHero(adminHero(),proof),undefined);
  }
  const clear = { ...adminHero(),image:null,imageKey:null };
  const n = projectNotionShadowHero(notionHero({empty:true})), a = await projectAdminShadowHero(clear);
  assert.equal(n.identity,null);
  assert.deepEqual(a,n);
  assert.notEqual(await digest("hero",a),await digest("hero",projectNotionShadowHero(notionHero())));
  delete clear.imageKey;
  assert.equal(await projectAdminShadowHero(clear),undefined);
});
