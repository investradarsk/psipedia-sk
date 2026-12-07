import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mayApplyPublishedNotionEdit } from "../lib/notion-article-signed-authority.ts";

const body = new Set(["intro", "blocks"]);
const approved = { published: true, matchesIdentity: true, activeNotionPage: true,
  notionState: "Publikované", signedFields: body, modes: { intro: "notion", blocks: "notion" } };

test("mapped published article allows only intentionally edited Notion-owned fields", () => {
  assert.equal(mayApplyPublishedNotionEdit(approved), true);
  assert.equal(mayApplyPublishedNotionEdit({ ...approved, notionState: "Ready" }), true);
  assert.equal(mayApplyPublishedNotionEdit({ ...approved, signedFields: new Set(["title"]), modes: { title: "notion" } }), false);
});

test("no auto overwrite for safe mode, missing policy, unsigned sweep or mixed ownership", () => {
  for (const modes of [{}, { intro: "notion" }, { intro: "safe", blocks: "notion" },
    { intro: "admin", blocks: "notion" }, { intro: "latest", blocks: "notion" }]) {
    assert.equal(mayApplyPublishedNotionEdit({ ...approved, modes }), false);
  }
  for (const signedFields of [null, new Set(), new Set(["blocks", "imageUrl"]), new Set(["blocks", "category"])]) {
    assert.equal(mayApplyPublishedNotionEdit({ ...approved, signedFields }), false);
  }
  assert.equal(mayApplyPublishedNotionEdit({ ...approved, signedFields: new Set(["slug"]), modes: { slug: "notion" } }), false);
});

test("not a publication path, identity override, or unarchive path", () => {
  for (const patch of [{ published: false }, { matchesIdentity: false }, { activeNotionPage: false }, { notionState: "Draft" }]) {
    assert.equal(mayApplyPublishedNotionEdit({ ...approved, ...patch }), false);
  }
});

test("sync preserves publication, unrelated dates and optimistic concurrency", () => {
  const source = readFileSync(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8");
  const sync = source.split("async function syncOneNotionPage")[1];
  assert.ok(sync.indexOf("NOTION_EDITORIAL_WRITEBACK_PENDING") < sync.indexOf("scopedPublishedEdit = mayApplyPublishedNotionEdit"));
  assert.match(sync, /if \(!scopedPublishedEdit && staged && mapping && mappedExisting/);
  assert.match(sync, /articleApplySignedFields\(inboundPayload,existing,signedFields\)/);
  assert.ok(sync.indexOf("await assertRestoredArticleProjection(database,bindings,scopedProjection") < sync.indexOf("await updateManagedArticle(existing.id, preparedHero.payload"));
  assert.match(sync, /publishedAt: existing\.publishedAt/);
  assert.match(sync, /contentUpdatedAt: scopedPublishedEdit \? existing\.contentUpdatedAt/);
  assert.match(sync, /updatedAt: existing\.updatedAt,[\s\S]*?status: scopedPublishedEdit \? "published"/);
});
