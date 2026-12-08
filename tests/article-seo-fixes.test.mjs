import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { searchResultDescription } from "../lib/seo.ts";
import {
  buildArticleFaqJsonLd,
  cleanBulletListItems,
  cleanNumberedListItems,
  extractArticleFaq,
  stripBulletListMarker,
} from "../lib/article-blocks.ts";

const LONG_EXCERPT =
  "Európska únia prijala prvé spoločné pravidlá pre chov, predaj a evidenciu psov a mačiek. " +
  "Prinášajú povinnú identifikáciu, prísnejšie podmienky chovu aj zmeny pri online predaji psov na Slovensku.";

test("SEO-FIXES meta description is truncated to the search-result length", () => {
  assert.ok(LONG_EXCERPT.length > 155, "fixture must exceed the search-result limit");
  const shortened = searchResultDescription(LONG_EXCERPT);
  assert.ok(shortened.length <= 155, shortened);
  assert.ok(shortened.endsWith("…"), shortened);
  assert.equal(searchResultDescription("Krátky popis článku."), "Krátky popis článku.");
  assert.equal(searchResultDescription("x".repeat(155)), "x".repeat(155));
});

test("SEO-FIXES article metadata builds its description through searchResultDescription", () => {
  const articleSeo = readFileSync(new URL("../lib/article-seo.ts", import.meta.url), "utf8");
  assert.match(articleSeo, /searchResultDescription/);
  assert.match(
    articleSeo,
    /const description = searchResultDescription\(seo\?\.description \|\| article\.excerpt\);/,
  );
  assert.match(articleSeo, /buildPageMetadata\(\{/);
});

test("SEO-FIXES bullet list rendering strips stored markers without touching the text", () => {
  assert.equal(stripBulletListMarker("- žuvačky bez cukru"), "žuvačky bez cukru");
  assert.equal(stripBulletListMarker("* cukríky"), "cukríky");
  assert.equal(stripBulletListMarker("• orechové maslá"), "orechové maslá");
  assert.equal(stripBulletListMarker("  - odsadená položka"), "odsadená položka");
  assert.equal(stripBulletListMarker("bežná položka bez markera"), "bežná položka bez markera");
  assert.equal(stripBulletListMarker("-bez medzery"), "-bez medzery");
  assert.equal(stripBulletListMarker("položka - s pomlčkou vnútri"), "položka - s pomlčkou vnútri");
  assert.deepEqual(
    cleanBulletListItems(["- prvá", "druhá", "* tretia"]),
    ["prvá", "druhá", "tretia"],
  );
});

test("SEO-FIXES numbered list rendering repairs interleaved stored numbers", () => {
  // Data as stored for the "Čo pes nesmie jesť" article: numbered items
  // interleaved with plain items, numbers out of step with the position.
  assert.deepEqual(
    cleanNumberedListItems([
      "1. Zistite, čo presne zjedol.",
      "Odložte obal, etiketu alebo zvyšok výrobku.",
      "2. Odhadnite množstvo.",
      "Skúste zistiť, koľko produktu chýba.",
      "3. Zistite približný čas požitia.",
    ]),
    [
      "Zistite, čo presne zjedol.",
      "Odložte obal, etiketu alebo zvyšok výrobku.",
      "Odhadnite množstvo.",
      "Skúste zistiť, koľko produktu chýba.",
      "Zistite približný čas požitia.",
    ],
  );
  assert.deepEqual(cleanNumberedListItems(["1) Prvý krok", "2) Druhý krok"]), [
    "Prvý krok",
    "Druhý krok",
  ]);
  assert.deepEqual(cleanNumberedListItems(["1. Prvý", "2. Druhý", "3. Tretí"]), [
    "Prvý",
    "Druhý",
    "Tretí",
  ]);
});

test("SEO-FIXES numbered list rendering keeps legitimate numbers in the text", () => {
  assert.deepEqual(cleanNumberedListItems(["2. svetová vojna"]), ["2. svetová vojna"]);
  assert.deepEqual(cleanNumberedListItems(["3. Tretí bez prvých dvoch"]), [
    "3. Tretí bez prvých dvoch",
  ]);
  assert.deepEqual(cleanNumberedListItems(["Rok 2026 bol prelomový"]), [
    "Rok 2026 bol prelomový",
  ]);
});

test("SEO-FIXES article renderer strips stored list markers", () => {
  const renderer = readFileSync(new URL("../components/article-blocks.tsx", import.meta.url), "utf8");
  assert.match(renderer, /cleanBulletListItems\(block\.items\)/);
  assert.match(renderer, /cleanNumberedListItems\(block\.items\)/);
});

function faqBlocks(heading = "Najčastejšie otázky") {
  return [
    { id: "h2-intro", type: "h2", text: "Úvod" },
    { id: "intro", type: "text", content: "Úvodný text." },
    { id: "h2-faq", type: "h2", text: heading },
    { id: "q1", type: "h3", text: "Je normálne, že si pes líže labky?" },
    { id: "a1", type: "text", content: "Krátke čistenie po prechádzke je normálne." },
    { id: "a1b", type: "text", content: "Opakované dlhé lízanie už nie." },
    { id: "q2", type: "h3", text: "Môže to byť alergia na kuracie mäso?" },
    { id: "a2", type: "text", content: "Môže ísť o potravinovú reakciu, ale samotné lízanie ju nepotvrdzuje." },
    { id: "h2-next", type: "h2", text: "Záver" },
    { id: "q3", type: "h3", text: "Táto otázka je už za sekciou FAQ." },
    { id: "a3", type: "text", content: "Nesmie sa dostať do FAQ." },
  ];
}

test("SEO-FIXES FAQ extraction pairs h3 questions with the following text", () => {
  assert.deepEqual(extractArticleFaq(faqBlocks()), [
    {
      question: "Je normálne, že si pes líže labky?",
      answer: "Krátke čistenie po prechádzke je normálne. Opakované dlhé lízanie už nie.",
    },
    {
      question: "Môže to byť alergia na kuracie mäso?",
      answer: "Môže ísť o potravinovú reakciu, ale samotné lízanie ju nepotvrdzuje.",
    },
  ]);
});

test("SEO-FIXES FAQ extraction is diacritics- and case-insensitive and skips incomplete pairs", () => {
  assert.deepEqual(extractArticleFaq(faqBlocks("NAJČASTEJŠIE OTÁZKY"))?.length, 2);
  assert.deepEqual(extractArticleFaq(faqBlocks("Najcastejsie otazky"))?.length, 2);

  const blocks = faqBlocks();
  blocks.splice(4, 1); // remove the first answer; its question becomes incomplete
  const faq = extractArticleFaq(blocks);
  assert.equal(faq?.length, 2);
  assert.equal(faq?.[0].question, "Je normálne, že si pes líže labky?");
  assert.equal(faq?.[0].answer, "Opakované dlhé lízanie už nie.");
});

test("SEO-FIXES FAQ extraction returns null without a complete pair", () => {
  assert.equal(extractArticleFaq([{ id: "t", type: "text", content: "Bez FAQ." }]), null);
  assert.equal(
    extractArticleFaq([
      { id: "h2", type: "h2", text: "Najčastejšie otázky" },
      { id: "q", type: "h3", text: "Otázka bez odpovede?" },
    ]),
    null,
  );
  assert.equal(
    extractArticleFaq([
      { id: "h2", type: "h2", text: "Najčastejšie otázky" },
      { id: "q", type: "h3", text: "" },
      { id: "a", type: "text", content: "Odpoveď bez otázky." },
    ]),
    null,
  );
});

test("SEO-FIXES FAQ JSON-LD has the FAQPage shape and article detail wires it in", () => {
  const canonical = "https://psipedia.sk/starostlivost/pes-si-lize-labky";
  const faqJsonLd = buildArticleFaqJsonLd(faqBlocks(), canonical);
  assert.equal(faqJsonLd?.["@type"], "FAQPage");
  assert.equal(faqJsonLd?.["@id"], `${canonical}#faq`);
  assert.equal(faqJsonLd?.mainEntity.length, 2);
  assert.deepEqual(faqJsonLd?.mainEntity[0], {
    "@type": "Question",
    name: "Je normálne, že si pes líže labky?",
    acceptedAnswer: {
      "@type": "Answer",
      text: "Krátke čistenie po prechádzke je normálne. Opakované dlhé lízanie už nie.",
    },
  });
  assert.equal(
    buildArticleFaqJsonLd([{ id: "t", type: "text", content: "Bez FAQ." }], canonical),
    null,
  );

  const detail = readFileSync(
    new URL("../components/article-detail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(detail, /buildArticleFaqJsonLd\(contentBlocks, canonical\)/);
  assert.match(detail, /\.\.\.\(faqJsonLd \? \[faqJsonLd\] : \[\]\)/);
});
