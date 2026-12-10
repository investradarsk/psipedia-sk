import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { searchResultDescription } from "../lib/seo.ts";
import {
  normalizeEditorialRichText,
  withoutStoredListMarkers,
} from "../lib/editorial-content.ts";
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
  assert.equal(stripBulletListMarker("– müsli"), "müsli");
  assert.equal(
    stripBulletListMarker("— položka s dlhou pomlčkou"),
    "položka s dlhou pomlčkou",
  );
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

const richTextPlain = (inline) =>
  inline.map((node) => (node.type === "text" ? node.text : "\n")).join("");

const richTextListPlain = (items) => items.map(richTextPlain);

const cleanRichText = (content) =>
  withoutStoredListMarkers(
    normalizeEditorialRichText({ version: 2, type: "doc", content }),
  );

test("SEO-FIXES rich text rendering strips stored bullet markers and drops lone markers", () => {
  // Stored shape of the legacy "Čo pes nesmie jesť" article: bullet-list
  // items in the rich-text document still carry their "- " / "– " prefix,
  // and one item is only a lone marker.
  const cleaned = cleanRichText([
    {
      type: "bulletList",
      items: [
        [{ type: "text", text: "- žuvačkách bez cukru," }],
        [{ type: "text", text: "- cukríkoch," }],
        [{ type: "text", text: "– müsli," }],
        [{ type: "text", text: "-" }],
        [{ type: "text", text: "–" }],
        [{ type: "text", text: "položka bez markera" }],
      ],
    },
  ]);
  assert.deepEqual(richTextListPlain(cleaned.content[0].items), [
    "žuvačkách bez cukru,",
    "cukríkoch,",
    "müsli,",
    "položka bez markera",
  ]);
});

test("SEO-FIXES rich text rendering repairs the interleaved numbered steps", () => {
  // Exact stored items of the "Pes zjedol niečo, čo nemal. Čo teraz?"
  // section: 11 items, inner numbering only 1–7, interleaved with plain
  // lines. Numbered items are bold in the stored document.
  const bold = (text) => [{ type: "text", text, marks: [{ type: "bold" }] }];
  const plain = (text) => [{ type: "text", text }];
  const cleaned = cleanRichText([
    {
      type: "orderedList",
      items: [
        bold("1. Zistite, čo presne zjedol."),
        plain("Odložte obal, etiketu alebo zvyšok výrobku."),
        bold("2. Odhadnite množstvo."),
        plain("Skúste zistiť, koľko produktu chýba."),
        bold("3. Zistite približný čas požitia."),
        plain("Informácia „pred desiatimi minútami“ môže byť pre veterinára veľmi dôležitá."),
        bold("4. Poznajte približnú hmotnosť psa."),
        bold("5. Kontaktujte veterinára pri potenciálne nebezpečnej expozícii."),
        bold("6. Nevyvolávajte vracanie svojvoľne."),
        plain("Postupujte podľa pokynov veterinára."),
        bold("7. Sledujte stav psa, ale pri vysoko rizikových látkach nečakajte na prvé príznaky."),
      ],
    },
  ]);
  assert.equal(cleaned.content.length, 1);
  assert.equal(cleaned.content[0].type, "orderedList");
  assert.deepEqual(richTextListPlain(cleaned.content[0].items), [
    "Zistite, čo presne zjedol.",
    "Odložte obal, etiketu alebo zvyšok výrobku.",
    "Odhadnite množstvo.",
    "Skúste zistiť, koľko produktu chýba.",
    "Zistite približný čas požitia.",
    "Informácia „pred desiatimi minútami“ môže byť pre veterinára veľmi dôležitá.",
    "Poznajte približnú hmotnosť psa.",
    "Kontaktujte veterinára pri potenciálne nebezpečnej expozícii.",
    "Nevyvolávajte vracanie svojvoľne.",
    "Postupujte podľa pokynov veterinára.",
    "Sledujte stav psa, ale pri vysoko rizikových látkach nečakajte na prvé príznaky.",
  ]);
  // Bold marks survive the prefix strip.
  assert.deepEqual(cleaned.content[0].items[0][0].marks, [{ type: "bold" }]);
  assert.deepEqual(cleaned.content[0].items[2][0].marks, [{ type: "bold" }]);
});

test("SEO-FIXES rich text marker repair keeps legitimate numbers and headings", () => {
  const cleaned = cleanRichText([
    {
      type: "orderedList",
      items: [[{ type: "text", text: "2. svetová vojna" }]],
    },
    {
      type: "bulletList",
      items: [[{ type: "text", text: "položka - s pomlčkou vnútri" }]],
    },
    { type: "heading", level: 2, content: [{ type: "text", text: "1. Xylitol" }] },
    { type: "paragraph", content: [{ type: "text", text: "Psipedia – koniec úvodu" }] },
    { type: "paragraph", content: [{ type: "text", text: "-" }] },
  ]);
  assert.equal(cleaned.content.length, 4);
  assert.deepEqual(richTextListPlain(cleaned.content[0].items), ["2. svetová vojna"]);
  assert.deepEqual(richTextListPlain(cleaned.content[1].items), [
    "položka - s pomlčkou vnútri",
  ]);
  assert.equal(cleaned.content[2].type, "heading");
  assert.equal(richTextPlain(cleaned.content[2].content), "1. Xylitol");
  assert.equal(cleaned.content[3].type, "paragraph");
  assert.equal(
    richTextPlain(cleaned.content[3].content),
    "Psipedia – koniec úvodu",
  );
});

test("SEO-FIXES rich text renderer strips stored list markers", () => {
  const renderer = readFileSync(
    new URL("../components/editorial-rich-text.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    renderer,
    /withoutStoredListMarkers\(\s*normalizeEditorialRichText\(document\)/,
  );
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
