import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { planArticleSourceDisplay, planCollapsibleArticleSources } from "../lib/article-source-dedup.ts";

test("bibliography links already in the article are not rendered twice", () => {
  const duplicateUrl = "https://pubmed.ncbi.nlm.nih.gov/35883300/";
  const uniqueUrl = "https://www.vet.cornell.edu/clinical-guide";
  const blocks = [
    { id: "intro", type: "text", content: "Praktické informácie o spánku." },
    { id: "source-heading", type: "h2", text: "Odborné zdroje" },
    { id: "manual-list", type: "bullet-list", items: [
      "[Tooley & Heath](https://pubmed.ncbi.nlm.nih.gov/35883300/) – primárna štúdia",
    ] },
    { id: "duplicate-source", type: "source", label: "Tooley & Heath", url: duplicateUrl },
    { id: "additional-source", type: "source", label: "Cornell", url: uniqueUrl },
  ];
  const plan = planArticleSourceDisplay(blocks);
  assert.equal(plan.hasManualSourceSection, true);
  assert.deepEqual(plan.sourceBlocks.map(block => block.id), ["additional-source"]);
  assert.equal(plan.contentBlocks.length, 3);
});

test("all structured sources remain visible without a manual bibliography", () => {
  const blocks = [
    { id: "h2", type: "h2", text: "Socializácia psa" },
    { id: "p", type: "text", content: "Pravidelný odpočinok." },
    { id: "source", type: "source", label: "Cornell", url: "https://www.vet.cornell.edu/" },
  ];
  const plan = planArticleSourceDisplay(blocks);
  assert.equal(plan.hasManualSourceSection, false);
  assert.equal(plan.sourceBlocks.length, 1);
});

test("a plain article section mentioning a source URL is not treated as a bibliography", () => {
  const url = "https://pubmed.ncbi.nlm.nih.gov/35883300/";
  const plan = planArticleSourceDisplay([
    { id: "h2", type: "h2", text: "Čo hovoria štúdie" },
    { id: "body", type: "text", content: "Pozri " + url },
    { id: "source", type: "source", label: "Study", url },
  ]);
  assert.equal(plan.sourceBlocks.length, 1);
  const detail = readFileSync(new URL("../components/article-detail.tsx", import.meta.url), "utf8");
  assert.match(detail, /planCollapsibleArticleSources\(publicBlocks, imageCreditHref\)/);
  assert.match(detail, /data-article-sources/);
});


test("public bibliography merges manual and structured sources, without changing body or input", () => {
  const input = [
    { id: "body", type: "h2", text: "Výcvik" },
    { id: "p", type: "text", content: "Obsah." },
    { id: "heading", type: "h2", text: "Zdroje a fotografie" },
    { id: "list", type: "bullet-list", items: ["[A](https://a.example/)", "[B](https://b.example/)"] },
    { id: "duplicate", type: "source", label: "A", url: "https://a.example" },
    { id: "extra", type: "source", label: "C", url: "https://c.example" },
    { id: "related", type: "related", title: "Ďalšie čítanie", href: "/clanky" },
    { id: "next", type: "h2", text: "Záver" },
    { id: "last", type: "text", content: "Záver." },
  ];
  const before = JSON.stringify(input);
  const plan = planCollapsibleArticleSources(input);
  assert.deepEqual(plan.contentBlocks.map(block => block.id), ["body", "p", "related", "next", "last"]);
  assert.deepEqual(plan.manualBlocks.map(block => block.id), ["list"]);
  assert.deepEqual(plan.sourceBlocks.map(block => block.id), ["extra"]);
  assert.equal(plan.sourceCount, 3);
  assert.equal(JSON.stringify(input), before);
});

test("rich-text bibliography deduplicates link marks and counts list items", () => {
  const input = [
    { id: "heading", type: "h3", text: "Zdroje a literatúra" },
    { id: "text", type: "text", content: "A B", richText: { version: 2, type: "doc", content: [
      { type: "bulletList", items: [[{ type: "text", text: "A", marks: [{ type: "link", href: "https://a.example/" }] }], [{ type: "text", text: "B" }]] }
    ] } },
    { id: "dup", type: "source", label: "A", url: "https://a.example" },
  ];
  const plan = planCollapsibleArticleSources(input);
  assert.equal(plan.sourceCount, 2);
  assert.equal(plan.sourceBlocks.length, 0);
});

test("empty or invalid sources do not render a disclosure", () => {
  const plan = planCollapsibleArticleSources([
    { id: "h", type: "h2", text: "Zdroje" },
    { id: "s", type: "source", label: "Invalid", url: "javascript:alert(1)" },
  ]);
  assert.equal(plan.sourceCount, 0);
});

test("photo attribution stays visible without inflating the scholarly source count", () => {
  const block = { id: "credit", type: "text", content: "Ilustračná fotografia: pes. Autor: redakcia." };
  const heading = { id: "sources", type: "h2", text: "Zdroje a literatúra" };
  const scholarly = { id: "list", type: "bullet-list", items: ["Štúdia", "Oficiálna príručka", "Veterinárna fakulta", "Fotografia pri výcviku (odborný článok)"] };
  const plan = planCollapsibleArticleSources([heading, scholarly, block]);
  assert.equal(plan.sourceCount, 4);
  assert.deepEqual(plan.manualBlocks, [scholarly, block]);
  const creditOnly = planCollapsibleArticleSources([heading, block]);
  assert.equal(creditOnly.sourceCount, 0);
  assert.deepEqual(creditOnly.contentBlocks, [block]);
});

test("photo attribution with a formatted prefix remains visible and uncounted", () => {
  const plan = planCollapsibleArticleSources([
    { id: "heading", type: "h2", text: "Zdroje" },
    { id: "entry", type: "text", content: "Fotografia: Attribution", richText: { version: 2, type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Foto" }, { type: "text", text: "grafia:", marks: [{ type: "bold" }] }, { type: "text", text: " Attribution" }] }
    ] } },
    { id: "study", type: "source", label: "Research", url: "https://example.com/study" },
  ]);
  assert.equal(plan.sourceCount, 1);
  assert.deepEqual(plan.manualBlocks.map(block => block.id), ["entry"]);
});
