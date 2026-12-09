import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import {
  articleSeoFromNotion,
  articleSeoExplicitClears,
  articleSeoSignedChangedFields,
} from "../lib/notion-article-seo-properties.ts";

// Standalone Node test of the same TypeScript source used by Workers.
// Rewrite the pure module's relative import for Node's data URL loader.
const asUrl = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = async path => ts.transpileModule(
  await readFile(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText;
const propsUrl = asUrl(await compile("../lib/notion-article-seo-properties.ts"));
const editorialPlanUrl = asUrl(await compile("../lib/article-editorial-sync-plan.ts"));
const receipt = await import(asUrl((await compile("../lib/notion-article-seo-receipt.ts"))
  .replace(/from ["']\.\/article-editorial-sync-plan["']/, 'from "' + editorialPlanUrl + '"')
  .replace(/from ["']\.\/notion-article-seo-properties["']/, 'from "' + propsUrl + '"')));
const { encodeArticleSeoReceipt, decodeArticleSeoReceipt, articleSeoRemoteValues } = receipt;

const hex = "a".repeat(64);
const rich = content => ({
  type: "rich_text", rich_text: content ? [
    { type: "text", text: { content }, plain_text: content },
  ] : [],
});
const remote = (overrides = {}) => ({properties: {
  "SEO title": rich("Old title"),
  "Meta description": rich("Old description"),
  "Hlavné kľúčové slovo": rich("dog"),
  "Canonical URL": { type: "url", url: "https://psipedia.sk/clanky/original" },
  "Noindex": { type: "checkbox", checkbox: true },
  "OG title": rich("OG title"),
  "OG popis": rich("OG description"),
  "OG obrázok": { type: "url", url: "https://psipedia.sk/media/hero.webp" },
  ...overrides,
}});
const old = () => ({seo: {
  title: "Old title", description: "Old description", focusKeyword: "dog",
  canonicalUrl: "https://psipedia.sk/clanky/original", noindex: true,
  ogTitle: "OG title", ogDescription: "OG description", ogImage: "/media/hero.webp",
}, ogImageKey: "hero.webp"});

test("old hash-only receipts remain readable but cannot authorize deleting old Admin SEO", () => {
  const legacy = decodeArticleSeoReceipt(hex);
  assert.equal(legacy.hash, hex);
  assert.equal(legacy.seo, null);
  const blank = remote({
    "SEO title": rich(""),
    "Noindex": { type: "checkbox", checkbox: false },
    "OG obrázok": { type: "url", url: null },
  });
  const values = articleSeoFromNotion(blank, old(), legacy.seo);
  assert.equal(values.seoTitle, "Old title");
  assert.equal(values.noindex, true);
  assert.equal(values.ogImageUrl, "/media/hero.webp");
});

test("the new receipt persists exact confirmed raw Notion values, not Admin fallbacks", () => {
  const baseline = remote();
  const saved = encodeArticleSeoReceipt(hex, baseline);
  assert.match(saved, /^seo2:/);
  const parsed = decodeArticleSeoReceipt(saved);
  assert.equal(parsed.hash, hex);
  assert.deepEqual(parsed.seo, articleSeoRemoteValues(baseline));
  assert.equal(parsed.seo.noindex, true);
  assert.equal(parsed.seo.ogImageUrl, "https://psipedia.sk/media/hero.webp");
});

test("a formerly nonempty Notion SEO text/URL can now be explicitly cleared", () => {
  const baseline = decodeArticleSeoReceipt(encodeArticleSeoReceipt(hex, remote())).seo;
  const cleared = remote({
    "SEO title": rich(""), "Canonical URL": { type: "url", url: null },
    "OG popis": rich(""), "OG obrázok": { type: "url", url: null },
  });
  const keys = articleSeoExplicitClears(cleared, baseline);
  assert.deepEqual([...keys].sort(), ["seoTitle", "canonicalUrl", "ogDescription", "ogImageUrl"].sort());
  const values = articleSeoFromNotion(cleared, old(), baseline);
  assert.equal(values.seoTitle, "");
  assert.equal(values.canonicalUrl, "");
  assert.equal(values.ogDescription, "");
  assert.equal(values.ogImageUrl, null);
  assert.equal(values.ogImageKey, null);
  assert.equal(values.metaDescription, "Old description");
});

test("Noindex true -> false overrides old Admin true, but legacy false stays non-destructive", () => {
  const baseline = articleSeoRemoteValues(remote());
  const unchecked = remote({ "Noindex": { type: "checkbox", checkbox: false } });
  assert.equal(articleSeoFromNotion(unchecked, old(), baseline).noindex, false);
  assert.equal(articleSeoFromNotion(unchecked, old()).noindex, true);
  // New baseline now records the false value; repeat reads keep it false.
  const after = decodeArticleSeoReceipt(encodeArticleSeoReceipt(hex, unchecked)).seo;
  const existing = old();
  existing.seo.noindex = false;
  assert.equal(articleSeoFromNotion(unchecked, existing, after).noindex, false);
});

test("unchanged historic blanks remain non-destructive after they get their first baseline", () => {
  const blank = remote({
    "OG obrázok": {type:"url", url:null},
    "SEO title": rich(""),
    "Noindex": {type:"checkbox", checkbox:false},
  });
  const prev = decodeArticleSeoReceipt(encodeArticleSeoReceipt(hex, blank)).seo;
  const actual = articleSeoFromNotion(blank, old(), prev);
  assert.equal(actual.seoTitle, "Old title");
  assert.equal(actual.noindex, true);
  assert.equal(actual.ogImageUrl, "/media/hero.webp");
});

test("missing remote property cannot be mistaken for an explicit deletion", () => {
  const initial = articleSeoRemoteValues(remote());
  const edited = remote();
  delete edited.properties["OG obrázok"];
  assert.equal(articleSeoExplicitClears(edited, initial).has("ogImageUrl"), false);
  assert.equal(articleSeoFromNotion(edited, old(), initial).ogImageKey, "hero.webp");
});

test("receipt corruption and changed Notion SEO types fail safely", () => {
  assert.throws(() => decodeArticleSeoReceipt("seo2:{oops"), /NOTION_ARTICLE_SEO_RECEIPT_INVALID/);
  assert.throws(() => encodeArticleSeoReceipt("not-a-real-sha", remote()),
    /NOTION_ARTICLE_SEO_RECEIPT_INVALID/);
  assert.throws(() => articleSeoRemoteValues(remote({
    "Noindex": {type: "select", select: {name:"No"}},
  })), /NOTION_ARTICLE_SEO_TYPE_MISMATCH/);
});

test("SEO receipt integration covers inbound, draft, and targeted writeback", async () => {
  const source = await readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8");
  assert.match(source, /decodeArticleSeoReceipt\(mapping\.content_hash\)\.hash === contentHash/);
  assert.match(source, /encodeArticleSeoReceipt\(contentHash, page,promoIds,topicNames,agreedEditorial\)/);
  assert.match(source, /encodeArticleSeoReceipt\(finalHash, verified,receipt\.promoIds,receipt\.topicNames,receipt\.agreedEditorial\)/);
  assert.match(source, /encodeArticleSeoReceipt\(finalHash, verifiedPage,promoReceipt,topicReceipt,priorReceipt\.agreedEditorial\)/);
  assert.match(source, /articleSeoExplicitClears\(page, previousSeo\)\.has\("ogImageUrl"\)/);
  assert.match(source, /notionPageToManagedArticleInput\(\s*page, blocks, existing \?\? undefined, previousSeo, explicitSeo,/);
});


test("latest signed SEO edit overrides even a formerly empty Notion field", async () => {
  const blank = remote({
    "SEO title": { ...rich(""), id: "edited-title" },
    "Noindex": { type: "checkbox", checkbox: false, id: "edited-noindex" },
    "Canonical URL": { type: "url", url: null, id: "edited-canonical" },
  });
  const signed = articleSeoSignedChangedFields(blank, [
    "edited-title", "edited-noindex", "edited-canonical",
  ]);
  assert.deepEqual([...signed].sort(), ["seoTitle", "noindex", "canonicalUrl"].sort());
  const resolved = articleSeoFromNotion(blank, old(), null, signed);
  assert.equal(resolved.seoTitle, "");
  assert.equal(resolved.noindex, false);
  assert.equal(resolved.canonicalUrl, "");
  assert.equal(resolved.metaDescription, "Old description");
  const code = await import("node:fs/promises")
    .then(m => m.readFile(new URL("../lib/notion-article-sync.ts", import.meta.url), "utf8"));
  assert.match(code, /articleApplySignedFields\(inboundPayload, existing, signedFields\)/);
  const dispatch = await import("node:fs/promises")
    .then(m => m.readFile(new URL("../lib/notion-webhook-dispatch.ts", import.meta.url), "utf8"));
  assert.match(dispatch, /changedPropertyIds: event\.data\?\.updated_properties \?\? \[\]/);
});

test("an invalid Notion field must not masquerade as a deliberate SEO deletion", () => {
  const previous = articleSeoRemoteValues(remote());
  const invalid = remote({
    "SEO title": { type: "select", select: { name: "invalid" } },
    "Canonical URL": { type: "url", url: 12 },
    "Noindex": { type: "checkbox", checkbox: "false" },
  });
  const clears = articleSeoExplicitClears(invalid, previous);
  assert.equal(clears.has("seoTitle"), false);
  assert.equal(clears.has("canonicalUrl"), false);
  assert.equal(clears.has("noindex"), false);
  const actual = articleSeoFromNotion(invalid, old(), previous);
  assert.equal(actual.seoTitle, "Old title");
  assert.equal(actual.canonicalUrl, "https://psipedia.sk/clanky/original");
  assert.equal(actual.noindex, true);
});


test("article receipt retains only explicit verified shared group digests", () => {
  const page = { properties: {} };
  const shared = { excerpt: null, body: "b".repeat(64) };
  const encoded = encodeArticleSeoReceipt(hex, page, ["promo"], ["Výcvik"], shared);
  const decoded = decodeArticleSeoReceipt(encoded);
  assert.deepEqual(decoded.agreedEditorial, shared);
  assert.deepEqual(decoded.promoIds, ["promo"]);
  assert.deepEqual(decoded.topicNames, ["Výcvik"]);
  assert.equal(encodeArticleSeoReceipt(hex, page, decoded.promoIds, decoded.topicNames, decoded.agreedEditorial), encoded);
  assert.equal(decodeArticleSeoReceipt(hex).agreedEditorial, undefined);
  assert.equal(decodeArticleSeoReceipt(encodeArticleSeoReceipt(hex, page)).agreedEditorial, undefined);
});

test("receipt refuses unsupported groups and incomplete observation values", () => {
  const page = { properties: {} };
  for (const invalid of [{ status: hex }, { body: "" }, { body: undefined }, { photo: false }]) {
    assert.throws(() => encodeArticleSeoReceipt(hex, page, undefined, undefined, invalid), /NOTION_ARTICLE_EDITORIAL_RECEIPT_INVALID/);
  }
  const invalidStorage = "seo2:" + JSON.stringify({ hash: hex, seo: {}, agreedEditorial: ["malformed"] });
  assert.throws(() => decodeArticleSeoReceipt(invalidStorage), /NOTION_ARTICLE_SEO_RECEIPT_INVALID/);
});
