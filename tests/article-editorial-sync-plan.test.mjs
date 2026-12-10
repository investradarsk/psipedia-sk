import test from "node:test";
import assert from "node:assert/strict";
import { ARTICLE_EDITORIAL_GROUPS, planArticleEditorialSync, verifyArticleEditorialReadback, recheckArticleEditorialPreimages } from "../lib/article-editorial-sync-plan.ts";

const digest = value => value.repeat(64);
const old = digest("a");
const notionEdit = digest("b");
const adminEdit = digest("c");

test("a complete article projection plans each changed group in the correct direction", () => {
  const before = Object.fromEntries(ARTICLE_EDITORIAL_GROUPS.map(key => [key, old]));
  const plan = planArticleEditorialSync(
    { ...before, body: notionEdit, seoTitle: notionEdit },
    { ...before, hero: adminEdit, excerpt: adminEdit },
    before,
  );
  assert.deepEqual(plan.toAdmin.map(({ group }) => group), ["body", "seoTitle"]);
  assert.deepEqual(plan.toNotion.map(({ group }) => group), ["excerpt", "hero"]);
  assert.equal(Object.keys(plan.confirmedEqual).length, ARTICLE_EDITORIAL_GROUPS.length - 4);
  assert.deepEqual(plan.review, []);
});

test("independent differences advance without overwriting conflicting edits or accepting them as synced", () => {
  const plan = planArticleEditorialSync(
    { body: notionEdit, excerpt: old },
    { body: adminEdit, excerpt: adminEdit },
    { body: old, excerpt: old },
    ["body", "excerpt"],
  );
  assert.deepEqual(plan.review, [{ group: "body", reason: "CONCURRENT_EDITS" }]);
  assert.deepEqual(plan.toAdmin, []);
  assert.deepEqual(plan.toNotion, [{ group: "excerpt", expected: adminEdit, observedNotion: old, observedAdmin: adminEdit }]);
  assert.deepEqual(plan.confirmedEqual, {});
});

test("legacy differences with no common baseline are not overwritten or converted into a receipt", () => {
  const plan = planArticleEditorialSync(
    { excerpt: notionEdit, title: old },
    { excerpt: adminEdit, title: old },
    {},
    ["excerpt", "title"],
  );
  assert.deepEqual(plan.review, [{ group: "excerpt", reason: "BASELINE_REQUIRED" }]);
  assert.deepEqual(plan.toAdmin, []);
  assert.deepEqual(plan.toNotion, []);
  assert.deepEqual(plan.confirmedEqual, { title: old });
});

test("incomplete observations do not clear values; confirmed explicit emptiness may transfer", () => {
  const plan = planArticleEditorialSync(
    { hero: null, ogImage: "incomplete" },
    { hero: old, ogImage: old, seoTitle: old },
    { hero: old, ogImage: old, seoTitle: old },
    ["hero", "ogImage", "seoTitle"],
  );
  assert.deepEqual(plan.toAdmin, [{ group: "hero", expected: null, observedNotion: null, observedAdmin: old }]);
  assert.deepEqual(plan.review, [
    { group: "ogImage", reason: "INCOMPLETE_OBSERVATION" },
    { group: "seoTitle", reason: "INCOMPLETE_OBSERVATION" },
  ]);
});

test("duplicates and reconciled echo events have no writes", () => {
  const state = { body: notionEdit, hero: null };
  const plan = planArticleEditorialSync(state, state, { body: old, hero: old }, ["body", "body", "hero"]);
  assert.deepEqual(plan, { toNotion: [], toAdmin: [], confirmedEqual: state, review: [] });
});

test("identity, publishing controls and routing cannot enter the editorial planner", () => {
  for (const group of ["id", "slug", "status", "publishedAt", "portalSection", "sendToPsipedia"]) {
    assert.throws(() => planArticleEditorialSync({}, {}, {}, [group]), /ARTICLE_EDITORIAL_GROUP_NOT_SUPPORTED/);
  }
  assert.deepEqual(planArticleEditorialSync(
    { body: old, slug: old }, { body: old, slug: adminEdit }, { body: old }, ["body"],
  ).review, []);
});

test("decision is symmetric for the same pair observed from either save direction", () => {
  const a = { body: notionEdit }, b = { body: old }, base = { body: old };
  const first = planArticleEditorialSync(a, b, base, ["body"]);
  const second = planArticleEditorialSync(b, a, base, ["body"]);
  assert.equal(first.toAdmin[0].expected, second.toNotion[0].expected);
  assert.equal(first.toNotion.length + second.toAdmin.length, 0);
});

test("readback advances only owned transfers and independently re-observed equality", () => {
  const before = { body: old, hero: old, seoTitle: old };
  const n = { ...before, body: notionEdit };
  const a = { ...before, hero: adminEdit };
  const plan = planArticleEditorialSync(n, a, before, ["body", "hero", "seoTitle"]);
  const after = { ...n, hero: adminEdit };
  assert.deepEqual(verifyArticleEditorialReadback(plan, "toAdmin", after, after), {
    confirmedEqual: { body: notionEdit, seoTitle: old }, unverified: [],
  });
  assert.deepEqual(verifyArticleEditorialReadback(plan, "toNotion", after, after), {
    confirmedEqual: { hero: adminEdit, seoTitle: old }, unverified: [],
  });
});

test("partial writes, missing cells and racing editors cannot acknowledge a stale snapshot", () => {
  const before = { body: old, hero: old, seoTitle: old, excerpt: old };
  const n = { ...before, body: notionEdit, hero: null, seoTitle: notionEdit };
  const a = { ...before, seoTitle: adminEdit };
  const plan = planArticleEditorialSync(n, a, before, ["body", "hero", "seoTitle", "excerpt"]);
  assert.deepEqual(verifyArticleEditorialReadback(
    plan, "toAdmin",
    { body: adminEdit, hero: null, seoTitle: notionEdit, excerpt: adminEdit },
    { body: notionEdit, seoTitle: notionEdit, excerpt: adminEdit },
  ), { confirmedEqual: {}, unverified: ["excerpt", "body", "hero"] });
});

test("readback confirms a genuine clear but does not trust an unrelated equal change", () => {
  const before = { hero: old, excerpt: old };
  const n = { hero: null, excerpt: old };
  const plan = planArticleEditorialSync(n, before, before, ["hero", "excerpt"]);
  const afterward = { hero: null, excerpt: notionEdit };
  assert.deepEqual(verifyArticleEditorialReadback(plan, "toAdmin", afterward, afterward), {
    confirmedEqual: { hero: null }, unverified: ["excerpt"],
  });
});

test("preimage recheck allows idempotent retry but blocks a raced destination", () => {
  const before = { body: old, hero: old, seoTitle: old };
  const n = { body: notionEdit, hero: null, seoTitle: notionEdit };
  const plan = planArticleEditorialSync(n, before, before, ["body", "hero", "seoTitle"]);
  const a = { ...before, body: notionEdit, seoTitle: adminEdit };
  const rechecked = recheckArticleEditorialPreimages(plan, "toAdmin", n, a);
  assert.deepEqual(rechecked, {
    toWrite: [{ group: "hero", expected: null, observedNotion: null, observedAdmin: old }],
    alreadyAtTarget: ["body"], stale: ["seoTitle"],
  });
});

test("preimage recheck blocks missing or newly changed outbound source even if the target matches", () => {
  const before = { body: old, seoTitle: old };
  const a = { body: adminEdit, seoTitle: adminEdit };
  const plan = planArticleEditorialSync(before, a, before, ["body", "seoTitle"]);
  assert.deepEqual(recheckArticleEditorialPreimages(plan, "toNotion", a, { seoTitle: notionEdit }), {
    toWrite: [], alreadyAtTarget: [], stale: ["body", "seoTitle"],
  });
});
