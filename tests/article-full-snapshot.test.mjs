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
