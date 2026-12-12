import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readNotionQueueDiagnostics } from "../lib/notion-queue-diagnostics.ts";

const page = "20000000-1111-4222-8333-123456789abc";
const now = 1800000000;

async function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  for (const migration of ["0145_notion_webhook_inbox", "0189_notion_profile_v4_identity_links"]) {
    sql.exec(await readFile(new URL("../drizzle/" + migration + ".sql", import.meta.url), "utf8"));
  }
  sql.exec("CREATE TABLE article_notion_sync (article_id INTEGER, notion_page_id TEXT)");
  const db = {
    prepare(query) {
      assert.match(query, /^(SELECT|WITH)/);
      const statement = sql.prepare(query);
      function bind(...args) {
        return {
          bind,
          first: async () => statement.get(...args),
          all: async () => ({ success: true, results: statement.all(...args) }),
        };
      }
      return bind();
    },
  };
  const add = sql.prepare(
    "INSERT INTO notion_webhook_inbox(event_key,page_id,event_type,status,updated_at,lease_until) " +
      "VALUES(?,?,'page.properties_updated',?,?,?)",
  );
  return { sql, add, read: () => readNotionQueueDiagnostics(db, now * 1000) };
}

test("active jobs remain visible ahead of a full page of historical reviews", async (t) => {
  const { add, read } = await fixture(t);
  for (let i = 0; i < 80; i++) add.run("old" + i, page, "REVIEW", now, null);
  add.run("waiting", page, "PENDING", now - 20, null);
  add.run("expired", page, "PROCESSING", now - 40, now - 1);
  const result = await read();
  assert.equal(result.inbox.review, 80);
  assert.equal(result.inbox.expired, 1);
  assert.equal(result.issues.length, 50);
  assert.equal(result.truncated, true);
  assert.equal(result.issues[0].reason, "LEASE_EXPIRED");
  assert.equal(result.issues[1].state, "PENDING");
});

test("V4 maps a compact page ID, preserves ambiguity and exposes no Notion IDs", async (t) => {
  const { add, sql, read } = await fixture(t);
  add.run("webhook", page.replaceAll("-", ""), "REVIEW", now, null);
  sql.prepare("INSERT INTO notion_profile_v4_identity_links VALUES ('breeds',3165,?)").run(page);
  const first = await read();
  assert.equal(first.issues[0].agenda, "breeds");
  assert.equal(first.issues[0].entityId, 3165);
  assert.equal(first.issues[0].mappingState, "UNIQUE");
  assert.equal(JSON.stringify(first).includes(page.replaceAll("-", "")), false);
  sql.prepare("INSERT INTO article_notion_sync VALUES (59,?)").run(page);
  const conflict = (await read()).issues[0];
  assert.equal(conflict.mappingState, "AMBIGUOUS");
  assert.equal(conflict.entityId, null);
  assert.equal(conflict.editorHref, null);
  sql.exec("DROP TABLE notion_profile_v4_identity_links");
  const partial = await read();
  assert.equal(partial.mappingAvailable, false);
  assert.equal(partial.issues[0].mappingState, "UNKNOWN");
  assert.equal(partial.issues[0].editorHref, "/admin/clanky/59");
});

test("outbound V4 receipts are distinct from inbound pages and never expose arbitrary keys", async (t) => {
  const { add, read } = await fixture(t);
  add.run("v4-admin:job", "v4-admin:directory:123", "PENDING", now, null);
  add.run("unknown", "v4-admin:invalid:999", "REVIEW", now - 5, null);
  const { issues } = await read();
  assert.equal(issues[0].source, "profile");
  assert.equal(issues[0].agenda, "directory");
  assert.equal(issues[0].entityId, 123);
  assert.equal(issues[0].mappingState, "UNKNOWN");
  assert.equal(issues[1].entityId, null);
  assert.equal(issues[1].agenda, null);
  assert.equal(JSON.stringify(issues).includes("v4-admin:"), false);
});
