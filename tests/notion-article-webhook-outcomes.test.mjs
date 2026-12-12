import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { notionPageBelongsToDataSource } from "../lib/notion-sync-page-ownership.ts";

async function readFunction(file, name) {
  const source = await readFile(new URL("../lib/" + file, import.meta.url), "utf8");
  const start = source.indexOf("export async function " + name + "(");
  assert.notEqual(start, -1);
  return stripTypeScriptTypes(source.slice(start + "export ".length, source.indexOf("\n}\n", start) + 2));
}

const sweep = await readFunction("notion-article-sync.ts", "runNotionArticleSyncSweep");
const dispatch = await readFunction("notion-webhook-dispatch.ts", "dispatchNotionPageChange");

function scenario({ guarded = false, error, previous, empty = false } = {}) {
  const id = "10101010-2222-4333-8444-555555555555";
  const source = "20101010-2222-4333-8444-555555555555";
  const page = { id, parent: { type: "data_source_id", data_source_id: source } };
  const writes = [];
  const calls = [];
  const ctx = {
    console: { error() {} },
    UUID: /^[a-f0-9-]{36}$/,
    EVENT_TYPES: new Set(["page.content_updated"]),
    sameSource: (a, b) => a === b,
    notionPageBelongsToDataSource,
    notionRequest: async () => page,
    metadataOnlyChange: () => false,
    flagEnabled: () => true,
    MAX_EDITORIAL_UPDATES_PER_SWEEP: 20,
    notionPageMustSkipInboundSync: async () => guarded,
    syncOneNotionPage: async () => {
      calls.push(id);
      if (error) throw error;
      return "unchanged";
    },
    selectProperty: (_, field) => (field === "Sync stav" && previous ? "Chyba" : ""),
    richTextProperty: (_, field) => (field === "Sync chyba" ? previous : ""),
    updateNotionSyncState: async (_, pageId, data) => writes.push([pageId, data.error]),
    recordNotionTransfer: async (_, agenda, direction, count) => assert.equal(count, 0),
  };
  const run = runInNewContext(sweep + "\nrunNotionArticleSyncSweep", ctx);
  const send = runInNewContext(dispatch + "\ndispatchNotionPageChange", {
    ...ctx,
    runNotionArticleSyncSweep: empty ? async () => ({ enabled: true, failed: 0, scanned: 0 }) : run,
  });
  const bindings = { DB: {}, NOTION_API_TOKEN: "fixture", NOTION_ARTICLES_DATA_SOURCE_ID: source };
  return {
    id, writes, calls,
    deliver: () => send({ type: "page.content_updated", entity: { type: "page", id } }, bindings),
  };
}

test("a protected article is ignored but a missing scan still defers", async () => {
  const held = scenario({ guarded: true });
  assert.equal(await held.deliver(), "ignored");
  assert.deepEqual(held.calls, []);
  assert.deepEqual(held.writes, []);
  assert.equal(await scenario({ empty: true }).deliver(), "deferred");
  assert.equal(await scenario().deliver(), "processed");
});

test("explicit editorial conflicts require review without repeated Notion patches", async () => {
  for (const error of [
    "ARTICLE_IDENTITY_REVIEW_REQUIRED",
    "ARTICLE_IDENTITY_REVIEW_REQUIRED: Psipedia ID nesúhlasí.",
    "ARTICLE_MAPPING_REVIEW_REQUIRED",
    "ARTICLE_LEGACY_READY_CONTENT_REVIEW_REQUIRED",
    "ARTICLE_LEGACY_READY_IDENTITY_REVIEW_REQUIRED",
    "ARTICLE_DUPLICATE_REVIEW_REQUIRED: fixture",
  ]) {
    const first = scenario({ error });
    assert.equal(await first.deliver(), "review-required");
    assert.deepEqual(first.writes, [[first.id, error]]);
    const repeat = scenario({ error, previous: error });
    assert.equal(await repeat.deliver(), "review-required");
    assert.deepEqual(repeat.writes, []);
  }
});

test("temporary and pending failures keep retries without rewriting unchanged diagnostics", async () => {
  for (const error of ["Request timed out", "NOTION_EDITORIAL_WRITEBACK_PENDING"]) {
    const retry = scenario({ error, previous: error });
    await assert.rejects(retry.deliver(), /NOTION_TARGETED_RECONCILIATION_FAILED/);
    assert.deepEqual(retry.writes, []);
  }
  const changed = scenario({ error: "Request timed out", previous: "Different error" });
  await assert.rejects(changed.deliver(), /NOTION_TARGETED_RECONCILIATION_FAILED/);
  assert.deepEqual(changed.writes, [[changed.id, "Request timed out"]]);
});
