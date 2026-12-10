import assert from "node:assert/strict";
import test from "node:test";
import { projectImportedAdminHero, projectImportedNotionHero } from "../lib/article-editorial-imported-hero.ts";
import { digestArticleEditorialValues } from "../lib/article-editorial-projection.ts";
import { planArticleEditorialSync, verifyArticleEditorialReadback } from "../lib/article-editorial-sync-plan.ts";

const ids = ["f2222222-2222-4222-8222-222222222222", "f3333333-3333-4333-8333-333333333333"];
const keys = ids.map(id => `articles/2026/${id}.jpg`);
const rich = value => ({ type: "rich_text", rich_text: [{ type: "text", plain_text: value, text: { content: value, link: null } }] });
function notion(id, query="one") {
  return { properties: {
    "Hlavný obrázok URL": { type: "url", url: null },
    "Titulný obrázok": { type: "files", files: id ? [{ type: "file", id, file: { url: `https://files.notion.example/${id}?Expires=${query}` } }] : [] },
    "Alt text obrázka": rich("Pes v tráve"),
    "Popis fotografie": rich("Pes odpočíva."),
    "Kredit fotografie": rich("Autor"),
    "Zdroj obrázka": { type: "url", url: null },
  } };
}
const admin = key => ({ image: key ? "/media/" + key : null, imageKey: key,
  imageAlt: "Pes v tráve", imageCaption: "Pes odpočíva.", imageCredit: "Autor", imageCreditUrl: null });
async function head(id, key) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("notion-file:" + id));
  return { key, customMetadata: { source: "notion-sync", notionSourceHash: Buffer.from(bytes).toString("hex") } };
}
const observe = hero => digestArticleEditorialValues(hero === undefined ? {} : { hero });

test("separately verifiable old Admin receipt and changed Notion file plan an inbound replacement", async () => {
  const oldNotion = await projectImportedNotionHero(notion(ids[0]));
  const oldHead = await head(ids[0], keys[0]);
  const oldAdmin = projectImportedAdminHero(admin(keys[0]), oldHead);
  assert.deepEqual(oldAdmin, oldNotion);
  const agreed = await observe(oldNotion);
  const next = await projectImportedNotionHero(notion(ids[1], "two"));
  assert.deepEqual(next, await projectImportedNotionHero(notion(ids[1], "three")));
  const source = await observe(next);
  const plan = planArticleEditorialSync(source, await observe(oldAdmin), agreed, ["hero"]);
  assert.deepEqual(plan.toAdmin.map(item => item.group), ["hero"]);
  assert.deepEqual(plan.review, []);
  // Only an independently read owned copy of the new file can confirm receipt.
  const verified = await observe(projectImportedAdminHero(admin(keys[1]), await head(ids[1], keys[1])));
  assert.deepEqual(verifyArticleEditorialReadback(plan, "toAdmin", source, verified), {
    confirmedEqual: source, unverified: [],
  });
  assert.deepEqual(verifyArticleEditorialReadback(plan, "toAdmin", source, await observe(oldAdmin)), {
    confirmedEqual: {}, unverified: ["hero"],
  });
});

test("incomplete or unrelated remote/R2 evidence cannot prove equality or a clear", async () => {
  const p = notion(ids[1]);
  delete p.properties["Titulný obrázok"].files[0].id;
  assert.equal(await projectImportedNotionHero(p), undefined);
  const e = await head(ids[0], keys[0]);
  assert.equal(projectImportedAdminHero(admin(keys[1]), e), undefined);
  assert.equal(projectImportedAdminHero(admin(keys[0]), { ...e, customMetadata: { ...e.customMetadata, source: "admin-upload" } }), undefined);
  assert.equal(projectImportedAdminHero(admin(keys[0]), { key: keys[0], customMetadata: { source: "notion-sync", notionSourceHash: "bad" } }), undefined);
  assert.equal((await projectImportedNotionHero(notion(null))).identity, null);
  assert.equal(projectImportedAdminHero(admin(null)).identity, null);
  assert.deepEqual(await observe(undefined), {});
});
