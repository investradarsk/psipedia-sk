import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  buildProfileArticleQuery,
  profileArticleRecommendations,
} from "../lib/profile-article-topics.ts";

const now = "2026-12-16T08:00:00Z";

test("profile classes use relevant topics instead of a sitewide article list", () => {
  const cases = [
    [
      { kind: "event", eventType: "Preteky", title: "Silvestrovský canicross" },
      ["aktivity", "psie-sporty"],
    ],
    [{ kind: "directory", category: "veterinari" }, ["starostlivost", "zdravie"]],
    [{ kind: "directory", category: "salony-a-sluzby" }, ["starostlivost", "srst-a-hygiena"]],
    [{ kind: "lost" }, ["starostlivost", "zdravie"]],
    [{ kind: "adoption" }, ["steniatka", "prve-dni"]],
    [{ kind: "organization" }, ["steniatka", "prve-dni"]],
    [{ kind: "help" }, ["steniatka", "prve-dni"]],
    [{ kind: "breed" }, ["steniatka", "vyber-plemena"]],
    [{ kind: "eshop" }, ["recenzie", "postroje-a-vodidla"]],
  ];
  for (const [context, expected] of cases)
    assert.deepEqual(profileArticleRecommendations(context).topic, expected);
  assert.notDeepEqual(
    profileArticleRecommendations({ kind: "lost" }).pinned,
    profileArticleRecommendations({ kind: "found" }).pinned,
  );
});

test("profile lookup prioritizes curated topics, excludes hidden articles and returns at most three", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (
      id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, portal_section TEXT, portal_subpage TEXT,
      status TEXT, published_at TEXT, noindex INTEGER, image_url TEXT
    )`);
    const insert = db.prepare(
      "INSERT INTO managed_articles VALUES (NULL, ?, ?, 'aktivity', ?, ?, ?, ?, NULL)",
    );
    const add = (
      slug,
      status = "published",
      date = "2026-12-01",
      noindex = 0,
      topic = "psie-sporty",
    ) => insert.run(slug, slug, topic, status, date, noindex);
    add("canicross-so-psom-ako-zacat");
    add("ako-vybrat-postroj-pre-psa", "published", "2026-12-15", 1);
    add("draft", "draft", "2026-12-16");
    add("future", "scheduled", "2026-12-18T00:00:00Z");
    add("actual", "scheduled", "2026-12-16T07:00:00Z");
    add("older");
    add("not-relevant", "published", "2026-12-15", 0, "trening");
    const q = buildProfileArticleQuery(
      { kind: "event", eventType: "Preteky", title: "Beh so psom" },
      now,
    );
    assert.deepEqual(
      db
        .prepare(q.sql)
        .all(...q.bindings)
        .map(({ slug }) => slug),
      ["canicross-so-psom-ako-zacat", "actual", "older"],
    );
    const unrelated = buildProfileArticleQuery({ kind: "breed" }, now);
    assert.deepEqual(db.prepare(unrelated.sql).all(...unrelated.bindings), []);
  } finally {
    db.close();
  }
});

test("each canonical profile detail uses the shared panel", () => {
  for (const file of [
    "components/adoption-detail.tsx",
    "components/directory-profile-detail.tsx",
    "components/event-detail.tsx",
    "components/help-details/help-detail-shell.tsx",
    "components/lost-found-dog-detail.tsx",
    "components/organization-profile-detail.tsx",
    "app/recenzie/eshopy/[slug]/page.tsx",
  ])
    assert.match(readFileSync(file, "utf8"), /<ProfileArticlesBanner\b/);
  assert.match(readFileSync("app/plemena/[slug]/page.tsx", "utf8"), /<ProfileArticlesPanel\b/);
});
