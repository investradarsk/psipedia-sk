import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

register(new URL("./admin-events-loader.mjs", import.meta.url));
const { commitVerifiedArticleEditorialReceipt } = await import("../lib/article-editorial-receipt-cas.ts");
const { decodeArticleSeoReceipt } = await import("../lib/notion-article-seo-receipt.ts");

const migration = path => readFileSync(new URL("../drizzle/" + path, import.meta.url), "utf8");
const page = "f2222222-2222-4222-8222-222222222222";
const otherPage = "f3333333-3333-4333-8333-333333333333";
const revision = "2026-12-09T14:00:00.001Z";
const oldDigest = "0".repeat(64);
const newDigest = "1".repeat(64);
const unselectedDigest = "2".repeat(64);
const prefix = "seo2:";
const legacyEnvelope = {
  hash: "a".repeat(64),
  seo: { seoTitle: "Old acknowledged SEO, not a fresh property value", noindex: true },
  promoIds: ["promo-one"],
  topicNames: ["Topic A", "Topic B"],
  futureMetadata: { untouched: true },
  agreedEditorial: { title: oldDigest, excerpt: oldDigest, body: oldDigest },
};
const makeHash = envelope => prefix + JSON.stringify(envelope);
const currentHash = makeHash(legacyEnvelope);

function setup({ hash = currentHash } = {}) {
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys = ON");
  sql.exec(`CREATE TABLE managed_articles (
    id INTEGER PRIMARY KEY, updated_at TEXT NOT NULL, status TEXT NOT NULL, published_at TEXT
  );`);
  sql.exec(migration("0044_notion_article_sync.sql"));
  sql.exec(migration("0138_article_editorial_outbox.sql"));
  sql.prepare("INSERT INTO managed_articles VALUES (?, ?, 'draft', NULL)").run(1, revision);
  sql.prepare("INSERT INTO managed_articles VALUES (?, ?, 'draft', NULL)").run(2, revision);
  const insertMapping = sql.prepare("INSERT INTO article_notion_sync VALUES (?, ?, 'notion-clock', ?, 'last-ack', 'created', 'row-clock')");
  insertMapping.run(page, 1, hash);
  insertMapping.run(otherPage, 2, currentHash);
  const calls = [];
  const d1 = {
    prepare(query) {
      calls.push(query);
      const statement = sql.prepare(query);
      return {
        bind(...args) {
          const bound = Object.fromEntries(args.map((value, i) => ["?" + (i + 1), value]));
          return {
            async run() { return { success: true, meta: { changes: Number(statement.run(bound).changes) } }; },
            async first() { return statement.get(bound) ?? null; },
          };
        },
      };
    },
  };
  return {
    sql, calls,
    getMapping: (id = 1) => ({ ...sql.prepare("SELECT * FROM article_notion_sync WHERE article_id=?").get(id) }),
    getArticle: (id = 1) => ({ ...sql.prepare("SELECT * FROM managed_articles WHERE id=?").get(id) }),
    insertOutbox: (notionId, articleId) => sql.prepare(
      "INSERT INTO article_notion_editorial_outbox VALUES (?, ?, ?, ?, '{}', NULL, NULL, 'created', 'updated')",
    ).run(notionId, articleId, revision, currentHash),
    expectedMapping: { articleId: 1, notionPageId: page, contentHash: hash },
    d1,
  };
}

function readback(title = newDigest) {
  return {
    notion: { pageId: page, observation: { title, excerpt: null, body: unselectedDigest } },
    admin: { articleId: 1, updatedAt: revision, observation: { title, excerpt: null, body: unselectedDigest } },
    groups: ["title", "excerpt"],
  };
}

const save = (f, proof = readback(), expectedMapping = f.expectedMapping) =>
  commitVerifiedArticleEditorialReceipt({ database: f.d1, expectedMapping, readback: proof });

test("SQLite CAS advances only explicitly selected two-sided groups; keeps lifecycle and legacy metadata", async () => {
  const f = setup();
  const previous = f.getMapping();
  const admin = f.getArticle();
  const unrelated = f.getMapping(2);
  assert.deepEqual(await save(f), { status: "updated", groups: ["title", "excerpt"] });
  const result = f.getMapping();
  assert.deepEqual({ ...result, content_hash: currentHash }, previous);
  assert.deepEqual(f.getArticle(), admin);
  assert.deepEqual(f.getMapping(2), unrelated);
  const next = JSON.parse(result.content_hash.slice(prefix.length));
  assert.deepEqual(next, { ...legacyEnvelope, agreedEditorial: {
    title: newDigest, excerpt: null, body: oldDigest,
  } });
  assert.deepEqual(decodeArticleSeoReceipt(result.content_hash).agreedEditorial, next.agreedEditorial);
});

test("idempotent equality checks current versions and outbox rather than acknowledging stale reads", async () => {
  const f = setup();
  assert.deepEqual(await save(f), { status: "updated", groups: ["title", "excerpt"] });
  const next = { ...f.expectedMapping, contentHash: f.getMapping().content_hash };
  assert.deepEqual(await save(f, readback(), next), { status: "unchanged", groups: ["title", "excerpt"] });
  assert.match(f.calls.at(-1), /^SELECT 1 /);
  f.insertOutbox(page, 1);
  assert.deepEqual(await save(f, readback(), next), { status: "conflict" });
  f.sql.exec("DELETE FROM article_notion_editorial_outbox; UPDATE managed_articles SET updated_at='new revision' WHERE id=1;");
  assert.deepEqual(await save(f, readback(), next), { status: "conflict" });
  f.sql.prepare("UPDATE managed_articles SET updated_at=? WHERE id=1").run(revision);
  f.sql.exec("DELETE FROM article_notion_sync WHERE article_id=1");
  assert.deepEqual(await save(f, readback(), next), { status: "conflict" });
});

test("fresh SQLite predicates prevent updating a moved mapping, newer revision, or article leaving unpublished draft", async () => {
  for (const [label, change] of [
    ["changed mapping hash", (f) => f.sql.exec("UPDATE article_notion_sync SET content_hash='different' WHERE article_id=1")],
    ["changed page", (f) => f.sql.exec("UPDATE article_notion_sync SET notion_page_id='replacement' WHERE article_id=1")],
    ["changed article", (f) => f.sql.exec("DELETE FROM article_notion_sync WHERE article_id=2; UPDATE article_notion_sync SET article_id=2 WHERE article_id=1;")],
    ["changed Admin revision", (f) => f.sql.exec("UPDATE managed_articles SET updated_at='other version' WHERE id=1")],
    ["published", (f) => f.sql.exec("UPDATE managed_articles SET status='published' WHERE id=1")],
    ["scheduled", (f) => f.sql.exec("UPDATE managed_articles SET status='scheduled' WHERE id=1")],
    ["stored publish date", (f) => f.sql.exec("UPDATE managed_articles SET published_at='2026-01-30' WHERE id=1")],
  ]) {
    const f = setup();
    change(f);
    const before = f.sql.prepare("SELECT * FROM article_notion_sync ORDER BY article_id").all();
    assert.deepEqual(await save(f), { status: "conflict" }, label);
    assert.deepEqual(f.sql.prepare("SELECT * FROM article_notion_sync ORDER BY article_id").all(), before, label);
  }
});

test("even partially mismatched journals block the pair by either Notion page or D1 article", async () => {
  for (const [notionId, articleId] of [[page, 1], [page, 2], [otherPage, 1]]) {
    const f = setup();
    f.insertOutbox(notionId, articleId);
    assert.deepEqual(await save(f), { status: "conflict" });
    assert.equal(f.getMapping().content_hash, currentHash);
  }
  const f = setup();
  f.insertOutbox(otherPage, 2);
  assert.deepEqual(await save(f), { status: "updated", groups: ["title", "excerpt"] });
});

test("an explicit scheduled or published witness advances the common receipt without editing the article", async () => {
  for (const status of ["scheduled", "published"]) {
    const f = setup();
    const publishedAt = "2026-12-10T09:00:00.000Z";
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=? WHERE id=1").run(status, publishedAt);
    const previous = f.getArticle();
    assert.deepEqual(await save(f), { status: "conflict" });
    const proof = readback();
    proof.admin.lifecycle = { status, publishedAt };
    assert.deepEqual(await save(f, proof), { status: "updated", groups: ["title", "excerpt"] });
    assert.deepEqual(f.getArticle(), previous);
    const expected = { ...f.expectedMapping, contentHash: f.getMapping().content_hash };
    assert.deepEqual(await save(f, proof, expected), { status: "unchanged", groups: ["title", "excerpt"] });
    f.sql.prepare("UPDATE managed_articles SET published_at=? WHERE id=1").run("2026-12-10T10:00:00.000Z");
    assert.deepEqual(await save(f, proof, expected), { status: "conflict" });
    f.sql.prepare("UPDATE managed_articles SET status=?, published_at=? WHERE id=1").run(
      status === "published" ? "scheduled" : "published", publishedAt,
    );
    assert.deepEqual(await save(f, proof, expected), { status: "conflict" });
    assert.equal(f.getMapping().content_hash, expected.contentHash);
  }
});

test("incoherent lifecycle proof cannot acknowledge a receipt or execute SQL", async () => {
  const f = setup();
  for (const lifecycle of [null, { status: "draft", publishedAt: "2026-12-10" },
    { status: "published", publishedAt: null }, { status: "published", publishedAt: "invalid" },
    { status: "archived", publishedAt: null }]) {
    const proof = readback();
    proof.admin.lifecycle = lifecycle;
    assert.deepEqual(await save(f, proof), { status: "unverified" });
  }
  assert.equal(f.calls.length, 0);
});

test("incomplete or unequal observations, wrong proof identities and absent scope never write", async () => {
  const f = setup();
  for (const proof of [
    { ...readback(), notion: { ...readback().notion, pageId: otherPage } },
    { ...readback(), admin: { ...readback().admin, articleId: 2 } },
    { ...readback(), admin: { ...readback().admin, updatedAt: "" } },
    { ...readback(), admin: { ...readback().admin, observation: { title: oldDigest, excerpt: null } } },
    { ...readback(), admin: { ...readback().admin, observation: { title: newDigest } } },
    { ...readback(), notion: { ...readback().notion, observation: { title: "not-sha256", excerpt: null } } },
    { ...readback(), groups: [] },
  ]) assert.deepEqual(await save(f, proof), { status: "unverified" });
  assert.equal(f.calls.length, 0);
  assert.equal(f.getMapping().content_hash, currentHash);
});

test("legacy and malformed receipts cannot establish an invented agreed baseline", async () => {
  const old = setup({ hash: "a".repeat(64) });
  assert.deepEqual(await save(old), { status: "legacy-receipt" });
  assert.equal(old.calls.length, 0);
  const invalid = setup({ hash: prefix + JSON.stringify({ ...legacyEnvelope, agreedEditorial: { title: "invalid" } }) });
  await assert.rejects(save(invalid), /NOTION_ARTICLE_SEO_RECEIPT_INVALID/);
  assert.equal(invalid.calls.length, 0);
});

test("a D1 result without confirmed affected-row count cannot report an updated receipt", async () => {
  const f = setup();
  await assert.rejects(commitVerifiedArticleEditorialReceipt({
    database: { prepare: () => ({ bind: () => ({ run: async () => ({ success: true }) }) }) },
    expectedMapping: f.expectedMapping, readback: readback(),
  }), /NOTION_ARTICLE_EDITORIAL_RECEIPT_WRITE_UNCONFIRMED/);
});

test("one isolated draft advances its receipt after each direction, retaining the conflicting group", async () => {
  const { planArticleEditorialSync, recheckArticleEditorialPreimages, verifyArticleEditorialReadback } =
    await import("../lib/article-editorial-sync-plan.ts");
  const { digestArticleEditorialValues, projectAdminArticleEditorialValues, projectNotionArticleEditorialValues } =
    await import("../lib/article-editorial-projection.ts");
  const f = setup();
  const cell = value => ({ type: "rich_text", rich_text: value === null ? [] : [
    { type: "text", plain_text: value, text: { content: value, link: null } },
  ] });
  // All provider I/O in this test is simulated; the receipt and its SQL predicates are real.
  const remote = { "SEO title": cell("Pôvodné SEO"), "Meta description": cell("Pôvodný opis"), Perex: cell("Pôvodný perex") };
  const doc = { seo: { title: "Pôvodné SEO", description: "Pôvodný opis" }, excerpt: "Pôvodný perex" };
  f.sql.exec("ALTER TABLE managed_articles ADD COLUMN test_editorial_json TEXT");
  const writeLocal = f.sql.prepare("UPDATE managed_articles SET test_editorial_json = ?, updated_at = ? WHERE id = 1 AND status = 'draft' AND published_at IS NULL AND updated_at = ?");
  assert.equal(Number(writeLocal.run(JSON.stringify(doc), revision, revision).changes), 1);
  function freshLocal() {
    const row = f.getArticle();
    return { articleId: row.id, updatedAt: row.updated_at, doc: JSON.parse(row.test_editorial_json) };
  }
  async function observe() {
    const local = freshLocal();
    return {
      notion: { pageId: page, observation: await digestArticleEditorialValues(projectNotionArticleEditorialValues(structuredClone(remote))) },
      admin: { articleId: local.articleId, updatedAt: local.updatedAt,
        observation: await digestArticleEditorialValues(projectAdminArticleEditorialValues(local.doc)) },
    };
  }
  const picked = ["seoTitle", "metaDescription", "excerpt"];
  const initial = await observe();
  assert.equal((await save(f, { ...initial, groups: picked })).status, "updated");
  const baseline = () => decodeArticleSeoReceipt(f.getMapping().content_hash).agreedEditorial;

  remote["SEO title"] = cell("SEO z Notionu");
  remote.Perex = cell("Perex z Notionu");
  const revised = "2026-12-09T14:00:00.002Z";
  const editor = { ...doc, excerpt: "Iný perex z Adminu", seo: { ...doc.seo, description: "Opis z Adminu" } };
  assert.equal(Number(writeLocal.run(JSON.stringify(editor), revised, revision).changes), 1);

  for (const direction of ["toAdmin", "toNotion"]) {
    const originalHash = f.getMapping().content_hash;
    const snapshot = await observe();
    const plan = planArticleEditorialSync(snapshot.notion.observation, snapshot.admin.observation, baseline(), picked);
    assert.deepEqual(plan.review, [{ group: "excerpt", reason: "CONCURRENT_EDITS" }]);
    const guard = await observe();
    const allowed = recheckArticleEditorialPreimages(plan, direction, guard.notion.observation, guard.admin.observation);
    assert.deepEqual(allowed.stale, []);
    if (direction === "toAdmin") {
      assert.deepEqual(allowed.toWrite.map(item => item.group), ["seoTitle"]);
      const saved = freshLocal();
      saved.doc.seo.title = remote["SEO title"].rich_text[0].plain_text;
      assert.equal(Number(writeLocal.run(JSON.stringify(saved.doc), "2026-12-09T14:00:00.003Z", saved.updatedAt).changes), 1);
    } else {
      assert.deepEqual(allowed.toWrite.map(item => item.group), ["metaDescription"]);
      remote["Meta description"] = cell(freshLocal().doc.seo.description);
    }
    const after = await observe();
    const verified = verifyArticleEditorialReadback(plan, direction, after.notion.observation, after.admin.observation);
    assert.deepEqual(verified.unverified, []);
    assert.ok(!Object.hasOwn(verified.confirmedEqual, "excerpt"));
    assert.equal((await save(f, { ...after, groups: Object.keys(verified.confirmedEqual) }, {
      ...f.expectedMapping, contentHash: originalHash,
    })).status, "updated");
  }
  assert.equal(freshLocal().doc.seo.title, "SEO z Notionu");
  assert.equal(remote["Meta description"].rich_text[0].plain_text, "Opis z Adminu");
  assert.equal(freshLocal().doc.excerpt, "Iný perex z Adminu");
  assert.equal(remote.Perex.rich_text[0].plain_text, "Perex z Notionu");
  assert.equal(baseline().excerpt, initial.admin.observation.excerpt);
  assert.equal(f.getArticle().status, "draft");
  assert.equal(f.getArticle().published_at, null);
  assert.equal(f.getMapping().last_synced_at, "last-ack");
});
