import { test } from "node:test";
import assert from "node:assert/strict";
import { articleFullSnapshot, ARTICLE_FULL_SNAPSHOT_KEYS, transferFullArticle, assertCompleteArticleSnapshot } from "../lib/article-full-snapshot.ts";

const page = "410793fc-1d18-81f5-8944-e249b9f5d7cb";
const doc = { version: 2, blocks: [] };
const article = status => ({
  id: 17, slug: "article", title: "Test", excerpt: "", category: "Zdravie",
  portalSection: "starostlivost", portalSubpage: "zdravie", status, accent: "forest",
  author: "Redakcia Psipedia", authorProfileId: null,
  intro: "", introRichText: doc, takeaway: "", takeawayRichText: doc,
  sections: [], blocks: [], sources: [], imageKey: null, ogImageKey: null,
  readingMinutes: 5, publishedAt: status === "draft" ? null : "2026-09-10T12:00:00Z",
  contentUpdatedAt: null, showUpdated: false, socialCaption: "", relatedBreedIds: [], topics: [],
  createdAt: "2026-08-01T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z",
  createdBy: "editor", updatedBy: "editor",
});
const full = status => articleFullSnapshot(article(status));
function harness(snapshot) {
  const calls = [];
  return { calls, adapters: {
    readAdmin: async id => { calls.push(["readAdmin", id]); return snapshot; },
    readNotion: async id => { calls.push(["readNotion", id]); return snapshot; },
    replaceNotion: async (id, value) => calls.push(["replaceNotion", id, value]),
    replaceAdmin: async (id, value) => calls.push(["replaceAdmin", id, value]),
  }};
}

test("all 45 input keys exist; absent optionals are represented explicitly", () => {
  const snapshot = full("draft");
  assert.equal(Object.keys(ARTICLE_FULL_SNAPSHOT_KEYS).length, 45);
  assert.deepEqual(Object.keys(snapshot).sort(), Object.keys(ARTICLE_FULL_SNAPSHOT_KEYS).sort());
  assertCompleteArticleSnapshot(snapshot);
  assert.equal(snapshot.excerpt, "");
  assert.equal(snapshot.imageUrl, null);
  assert.equal(snapshot.ogImageUrl, null);
  assert.equal(snapshot.noindex, false);
  assert.equal(snapshot.showUpdated, false);
  assert.equal(snapshot.publishedAt, null);
  assert.deepEqual(snapshot.relatedBreedIds, []);
  assert.deepEqual(snapshot.topicIds, []);
  assert.ok(!Object.hasOwn(snapshot, "updatedAt"));
  assert.ok(!Object.hasOwn(snapshot, "createdBy"));
});

for (const status of ["draft", "scheduled", "published"]) {
  test("Admin → Notion replaces entire " + status + " snapshot", async () => {
    const snapshot = full(status);
    const {calls, adapters} = harness(snapshot);
    await transferFullArticle({source:"admin", articleId:17}, adapters);
    assert.deepEqual(calls, [["readAdmin",17],["replaceNotion",17,snapshot]]);
  });
  test("Notion → Admin replaces entire " + status + " snapshot", async () => {
    const snapshot = full(status);
    const {calls, adapters} = harness(snapshot);
    await transferFullArticle({source:"notion", notionPageId:page}, adapters);
    assert.deepEqual(calls, [["readNotion",page],["replaceAdmin",page,snapshot]]);
  });
}

test("a second job reads the current source, not a cached previous payload", async () => {
  const writes = [];
  let snapshot = full("draft");
  const { adapters } = harness(snapshot);
  adapters.readAdmin = async () => snapshot;
  adapters.replaceNotion = async (_, value) => writes.push(value);
  await transferFullArticle({source:"admin",articleId:17},adapters);
  snapshot = {...snapshot,title:"Updated",status:"published",publishedAt:"2026-12-10T00:00:00Z"};
  await transferFullArticle({source:"admin",articleId:17},adapters);
  assert.equal(writes.length,2);
  assert.equal(writes[1].title,"Updated");
  assert.equal(writes[1].status,"published");
});

test("explicit clear of every optional field is not a partial update", async () => {
  const snapshot = {...full("published"),imageUrl:null, imageKey:null, ogImageUrl:null, ogImageKey:null,
    excerpt:"", seoTitle:"", metaDescription:"", canonicalUrl:"", imageCaption:null,
    intro:"", takeaway:"", blocks:[], sources:[], relatedBreedIds:[], topicIds:[], noindex:false};
  const { calls, adapters } = harness(snapshot);
  await transferFullArticle({source:"notion",notionPageId:page},adapters);
  assert.deepEqual(calls[1][2],snapshot);
});

test("missing field is technical read failure, never an implicit clear", async () => {
  const snapshot = full("draft");
  delete snapshot.blocks;
  const {calls, adapters} = harness(snapshot);
  await assert.rejects(transferFullArticle({source:"admin",articleId:17},adapters),/MISSING_FIELD:blocks/);
  assert.deepEqual(calls,[["readAdmin",17]]);
});

test("destination failure propagates for retry; no false success", async () => {
  const {adapters} = harness(full("published"));
  adapters.replaceNotion = async () => { throw Error("notion 429"); };
  await assert.rejects(transferFullArticle({source:"admin",articleId:17},adapters),/429/);
});

test("invalid identity is rejected before source read", async () => {
  const {calls, adapters} = harness(full("draft"));
  await assert.rejects(transferFullArticle({source:"admin",articleId:0},adapters),/ID_INVALID/);
  await assert.rejects(transferFullArticle({source:"notion",notionPageId:"invalid"},adapters),/ID_INVALID/);
  assert.deepEqual(calls,[]);
});

test("incident regression: delayed Notion event never restores the old article after an Admin save",async()=>{
  const {articleRevisionDigest,chooseArticleRevision}=await import("../lib/article-full-snapshot-revision.ts");
  for(const status of ["draft","scheduled","published"]){
    const original=full(status);
    const digest=await articleRevisionDigest(original);
    const baseline={admin_digest:digest,notion_digest:digest};
    const edited={...original, intro:"Nový úvod",introRichText:{version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Nový úvod"}]}]},
      imageUrl:"/media/articles/hero.jpg",imageKey:"articles/hero.jpg",imageAlt:"ALT",imageCaption:"Popis",imageCredit:"Autor",
      author:"Martin",authorProfileId:2,
      blocks:[{type:"h2",id:"h1",text:"Rozhovor"},{type:"image",id:"i1",url:"/media/articles/inline.webp",alt:"ALT 2",caption:"Popis 2",credit:"Autor 2",imageKey:"articles/inline.webp"},{type:"text",id:"p1",content:"Text",richText:{version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Text",marks:[{type:"bold"}]}]}]}}]};
    const next=await articleRevisionDigest(edited);
    assert.equal(chooseArticleRevision(baseline,next,digest),"admin");
    assert.equal(chooseArticleRevision({admin_digest:next,notion_digest:next},next,next),"unchanged");
    const remote=await articleRevisionDigest({...edited,imageAlt:"Nový ALT v Notione",blocks:[...edited.blocks].reverse()});
    assert.equal(chooseArticleRevision({admin_digest:next,notion_digest:next},next,remote),"notion");
    const newerAdmin=await articleRevisionDigest({...edited,intro:"Súbežná zmena Adminu"});
    assert.equal(chooseArticleRevision({admin_digest:next,notion_digest:next},newerAdmin,remote),"concurrent");
    assert.equal(chooseArticleRevision(null,next,digest),"unseeded");
  }
});
test("whole-snapshot revision includes every mapped field and preserves block order",async()=>{
  const {articleRevisionDigest}=await import("../lib/article-full-snapshot-revision.ts");
  const base=full("published");
  const digest=await articleRevisionDigest(base);
  for(const key of Object.keys(ARTICLE_FULL_SNAPSHOT_KEYS)){
    // Technical test: mutate exactly one complete field value without omitting it.
    const v=base[key];
    let changed;
    if(key==="status")changed="draft";
    else if(typeof v==="string")changed=v+"x";
    else if(typeof v==="boolean")changed=!v;
    else if(typeof v==="number")changed=v+1;
    else if(Array.isArray(v))changed=key==="topicIds"||key==="relatedBreedIds"?[1]:[{id:"fixture",type:"h2",text:"x"}];
    else if(v===null)changed=key==="authorProfileId"||key==="imageFocusX"||key==="imageFocusY"?1:"changed";
    else changed={...v,test:"changed"};
    assert.notEqual(await articleRevisionDigest({...base,[key]:changed}),digest,key);
  }
  const blocks=[{id:"a",type:"h2",text:"A"},{id:"b",type:"h2",text:"B"}];
  assert.notEqual(await articleRevisionDigest({...base,blocks}),await articleRevisionDigest({...base,blocks:[...blocks].reverse()}));
  assert.equal(await articleRevisionDigest({...base,topicIds:[1,2],relatedBreedIds:[4,3]}),await articleRevisionDigest({...base,topicIds:[2,1],relatedBreedIds:[3,4]}));
});

test("cutover observes separate revisions without reconciling historical content",async()=>{
  const {chooseArticleRevision}=await import("../lib/article-full-snapshot-revision.ts");
  const baseline={admin_digest:"admin-before",notion_digest:"notion-before"};
  assert.equal(chooseArticleRevision(baseline,"admin-before","notion-before"),"unchanged");
  assert.equal(chooseArticleRevision(baseline,"admin-new","notion-before"),"admin");
  assert.equal(chooseArticleRevision(baseline,"admin-before","notion-new"),"notion");
  assert.equal(chooseArticleRevision(baseline,"admin-new","notion-new"),"concurrent");
});
