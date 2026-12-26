import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  emptyLaunchDraft,
  makeShopLegalDrafts,
  exportShopLegalDrafts,
  SHOP_LAUNCH_FIELDS,
  SHOP_LAUNCH_CHECKS,
  SHOP_LEGAL_SOURCES,
} from "../lib/shop-private-launch.ts";
test("five drafts are explicitly unapproved and missing seller data is never invented", () => {
  const blank = emptyLaunchDraft();
  assert.equal(Object.keys(blank).length, SHOP_LAUNCH_FIELDS.length);
  const docs = makeShopLegalDrafts(blank);
  assert.equal(docs.length, 5);
  for (const doc of docs) {
    assert.match(doc.body, /PRACOVNÝ NÁVRH · NEZVEREJŇOVAŤ/);
    assert.match(doc.body, /DOPLNIŤ/);
  }
  assert.match(docs[0].body, /\[DOPLNIŤ: Obchodné meno predajcu\]/);
  assert.match(docs[1].body, /Personalizácia ich nevylučuje/);
  assert.match(docs[1].body, /online funkcia na odstúpenie/);
});
test("working seller details propagate into text; exports retain official source URLs and warning", () => {
  const data = {
    ...emptyLaunchDraft(),
    seller: "Testovací predajca",
    email: "test@example.invalid",
    payment: "TEST platba",
  };
  const docs = makeShopLegalDrafts(data);
  assert.match(docs[0].body, /Testovací predajca/);
  assert.match(docs[0].body, /test@example\.invalid/);
  assert.match(docs[4].body, /TEST platba/);
  const all = exportShopLegalDrafts(data);
  for (const source of SHOP_LEGAL_SOURCES) assert.ok(all.includes(source.url));
  assert.equal(SHOP_LAUNCH_CHECKS.length, 10);
  assert.ok(all.includes("NEZVEREJŇOVAŤ"));
});
test("document preparation has no server persistence, dispatch, or launch action", () => {
  const source = readFileSync("components/admin-shop-launch-checklist.tsx", "utf8");
  assert.doesNotMatch(
    source,
    /\b(fetch|localStorage|sessionStorage|XMLHttpRequest)\b|stripe\.com|api\.printi(?:fy|ful)/i,
  );
  assert.match(source, /nič neaktivuje/);
  assert.match(source, /po obnovení zmiznú/);
  assert.match(source, /Stiahnuť všetky pracovné návrhy/);
});
test("drafts spell out procedures, recipients and retention without seller data", () => {
  const docs = makeShopLegalDrafts(emptyLaunchDraft());
  const all = docs.map((doc) => doc.body).join("\n");
  assert.match(all, /najneskôr do 30 dní/);
  assert.match(all, /Printify a Printful ako výrobcovia/);
  assert.match(all, /štandardné zmluvné doložky/);
  assert.match(all, /Úradu na ochranu osobných údajov Slovenskej republiky/);
  assert.match(all, /odmietnutie je rovnako jednoduché ako povolenie/);
  assert.match(all, /viacerých zásielkach/);
  // Only seller/launch data remains as placeholders.
  const placeholders = [...all.matchAll(/\[DOPLNIŤ: ([^\]]+)\]/g)].map((m) => m[1]);
  for (const placeholder of placeholders) {
    assert.doesNotMatch(placeholder, /proces|príjemcov|uchovávan|súhlas|zásielk/i);
  }
});
