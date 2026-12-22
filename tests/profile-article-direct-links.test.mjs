import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDirectProfileArticleQuery } from "../lib/profile-article-topics.ts";
import { directProfileArticleMatch, publicProfilePath } from "../lib/profile-article-direct-links.ts";
const path = "/adresar/treneri/canislog-poprad";
const related = (href = path) => ({ id: "profile", type: "related", title: "Canislog", href });
const matches = (...blocks) => directProfileArticleMatch(JSON.stringify(blocks), new Set([path]));
test("explicit public profile banners and text links match exact canonical paths", () => {
  assert.equal(matches(related()), true);
  assert.equal(matches(related("https://psipedia.sk" + path + "/?utm_source=news#profile")), true);
  assert.equal(matches(related(path + "-other")), false);
  assert.equal(matches(related("https://example.com" + path)), false);
  assert.equal(matches(related("//example.com" + path)), false);
  assert.equal(matches({ id: "public", type: "text", content: "Profil", richText: { version: 2, type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Profil", marks: [{ type: "link", href: path }] }] }] } }), true);
  assert.equal(matches({ id: "source", type: "source", label: "Zdroj", url: path }), false);
  assert.equal(matches({ id: "private", type: "h2", text: "Redakčné poznámky" }, related()), false);
  assert.equal(directProfileArticleMatch("not JSON", new Set([path])), false);
  for (const profile of ["/organizacie/utulok", "/pomoc-psom/adopcia/pes", "/pomoc-psom/ostatna-pomoc/pripad", "/podujatia/preteky", "/recenzie/eshopy/obchod"]) {
    assert.equal(directProfileArticleMatch(JSON.stringify([related(profile)]), new Set([profile])), true);
  }
  assert.equal(publicProfilePath("https://psipedia.sk@example.com" + path), undefined);
});
test("candidate query never returns draft, noindex or future schedule", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, portal_section TEXT, image_url TEXT, blocks_json TEXT, image_credit TEXT, image_credit_url TEXT, noindex INTEGER, status TEXT, published_at TEXT)`);
    const insert = db.prepare("INSERT INTO managed_articles VALUES (NULL, ?, ?, 'clanky', NULL, ?, NULL, NULL, ?, ?, ?)");
    const add = (slug, status, date, hidden = 0, href = path) =>
      insert.run(slug, slug, JSON.stringify([related(href)]), hidden, status, date);
    add("published", "published", "2026-12-19");
    add("later", "scheduled", "2026-12-25");
    add("draft", "draft", "2026-12-22");
    add("hidden", "published", "2026-12-21", 1);
    add("due", "scheduled", "2026-12-21");
    add("unrelated", "published", "2026-12-22", 0, "/adresar/treneri/other");
    const q = buildDirectProfileArticleQuery([path], "2026-12-22T00:00:00Z");
    assert.deepEqual(db.prepare(q.sql).all(...q.bindings).map(row => row.slug), ["due", "published"]);
  } finally { db.close(); }
});
test("all relevant canonical detail entry points provide profile paths", () => {
  for (const file of [
    "app/adresar/[category]/[slug]/page.tsx", "app/organizacie/[slug]/page.tsx",
    "app/pomoc-psom/adopcia/[slug]/page.tsx", "app/pomoc-psom/[category]/[slug]/page.tsx",
    "app/[section]/[slug]/page.tsx", "app/recenzie/eshopy/[slug]/page.tsx",
    "components/lost-found-dog-detail.tsx",
  ]) assert.match(readFileSync(file, "utf8"), /profileHrefs: \[/);
});
