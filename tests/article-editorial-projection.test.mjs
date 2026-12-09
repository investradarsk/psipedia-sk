import assert from "node:assert/strict";
import test from "node:test";
import {
  digestArticleEditorialValues, projectAdminArticleEditorialValues, projectNotionArticleEditorialValues,
} from "../lib/article-editorial-projection.ts";
import { planArticleEditorialSync } from "../lib/article-editorial-sync-plan.ts";

const property = (type, text) => ({ type, [type]: text ? [{ type:"text", plain_text:text }] : [] });
const checkbox = value => ({ type:"checkbox", checkbox:value });
const notion = () => ({
  Názov: property("title", "Článok"),
  Perex: property("rich_text", "Úvod článku"),
  "SEO title": property("rich_text", "Titulok"),
  Noindex: checkbox(false),
  "Dátum poslednej aktualizácie": { type:"date", date: { start:"2026-12-09", end:null } },
  "Zobraziť aktualizáciu": checkbox(true),
});
const admin = () => ({
  title: "Článok", excerpt: "Úvod článku", contentUpdatedAt: "2026-12-09T00:00:00.000Z",
  showUpdated: true, seo: { title:"Titulok", noindex:false },
});
const part = (id, value) => ({ body: { intro:"Úvod", introRichText:null, blocks:[{ id, type:"text", content:value }] } });

test("known Notion and Admin scalar, date, checkbox and body observations agree", async () => {
  const remote = await digestArticleEditorialValues(projectNotionArticleEditorialValues(notion(), part("notion", "Odsek")));
  const local = await digestArticleEditorialValues(projectAdminArticleEditorialValues(admin(), part("admin", "Odsek")));
  assert.deepEqual(remote, local);
  assert.deepEqual(Object.keys(local).sort(), ["body","excerpt","noindex","seoTitle","title","updatedLabel"]);
});

test("ambiguous time range, marked title and missing cell cannot erase verified data", async () => {
  const invalid = notion();
  delete invalid.Perex;
  invalid.Názov.title[0].annotations = { bold:true };
  invalid["Dátum poslednej aktualizácie"].date.end = "2026-12-10";
  const a = await digestArticleEditorialValues(projectAdminArticleEditorialValues(admin()));
  const plan = planArticleEditorialSync(
    await digestArticleEditorialValues(projectNotionArticleEditorialValues(invalid)), a, a, ["title","excerpt","updatedLabel"],
  );
  assert.equal(plan.review.length, 3);
  assert.ok(plan.review.every(item => item.reason === "INCOMPLETE_OBSERVATION"));
  assert.equal(plan.toAdmin.length + plan.toNotion.length, 0);
});

test("media must have verified common identity; caption change is observable and differs", async () => {
  const hero = { identity: "verified-source-asset", alt: "Pes", caption:"Nový popis", credit:"Autor", creditUrl:null };
  const n = projectNotionArticleEditorialValues(notion(), { hero });
  const a = projectAdminArticleEditorialValues(admin(), { hero:{...hero,caption:"Starý popis"} });
  assert.equal(Object.hasOwn(projectAdminArticleEditorialValues(admin()), "hero"), false);
  assert.notEqual((await digestArticleEditorialValues(n)).hero, (await digestArticleEditorialValues(a)).hero);
});

test("explicit empty values and different formatting remain distinct from incomplete input", async () => {
  let n = notion();
  n.Perex = property("rich_text", "");
  const res = await digestArticleEditorialValues(projectNotionArticleEditorialValues(n, {
    body:{ intro:"", introRichText:null, blocks:[{ type:"text", content:"Text", rich:undefined }] },
  }));
  assert.equal(res.excerpt, null);
  assert.equal(Object.hasOwn(res,"body"),false);
  assert.notEqual(
    (await digestArticleEditorialValues({body:{value:"x", emphasis:true}})).body,
    (await digestArticleEditorialValues({body:{value:"x", emphasis:false}})).body,
  );
  assert.equal(
    (await digestArticleEditorialValues({body:{value:"x", emphasis:true}})).body,
    (await digestArticleEditorialValues({body:{emphasis:true, value:"x"}})).body,
  );
});
