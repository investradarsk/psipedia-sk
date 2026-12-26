import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SHOP_INFO_PAGES,
  SHOP_INFO_PRELAUNCH_NOTE,
  findShopInfoPage,
  shopInfoFooterLinks,
} from "../lib/shop-public-info.ts";

test("shop information pages cover shipping, returns, FAQ and contact", () => {
  assert.deepEqual(
    SHOP_INFO_PAGES.map((page) => page.slug),
    [
      "doprava-a-platba",
      "vratenie-tovaru",
      "caste-otazky",
      "darcekove-poukazy",
      "obchodne-podmienky",
      "ochrana-osobnych-udajov",
      "kontakt",
    ],
  );
  for (const page of SHOP_INFO_PAGES) {
    assert.equal(findShopInfoPage(page.slug), page);
    assert.ok(page.title.length > 0);
    assert.ok(page.description.length >= 50, `${page.slug} needs a meta description`);
    assert.ok(page.sections.length > 0);
    for (const section of page.sections) {
      assert.ok(section.heading.length > 0);
      assert.ok(section.paragraphs.length > 0);
      for (const paragraph of section.paragraphs) assert.ok(paragraph.trim().length > 0);
    }
  }
  assert.equal(findShopInfoPage("kosik"), undefined);
  assert.equal(findShopInfoPage("neexistuje"), undefined);
});

test("information pages never invent seller data or launch promises", () => {
  const text = SHOP_INFO_PAGES.flatMap((page) => [
    page.title,
    page.description,
    ...page.sections.flatMap((section) => [section.heading, ...section.paragraphs]),
  ]).join("\n");
  // No placeholders from the admin legal drafts may leak to the public pages.
  assert.doesNotMatch(text, /DOPLNIŤ|\[.*?\]/);
  // No invented identifiers, prices or payment promises before launch.
  assert.doesNotMatch(text, /IČO|DIČ|IČ DPH|Stripe|dobierk/i);
  assert.doesNotMatch(text, /\d+[.,]\d{2}\s*€/);
  assert.match(SHOP_INFO_PRELAUNCH_NOTE, /predaj zatiaľ nie je spustený/);
  // Suppliers are only Printify and Printful.
  assert.match(text, /Printify/);
  assert.match(text, /Printful/);
});

test("footer links point at the information pages", () => {
  assert.deepEqual(shopInfoFooterLinks(), [
    { href: "/obchod/doprava-a-platba", label: "Doprava a platba" },
    { href: "/obchod/vratenie-tovaru", label: "Vrátenie tovaru a reklamácie" },
    { href: "/obchod/caste-otazky", label: "Časté otázky" },
    { href: "/obchod/darcekove-poukazy", label: "Darčekové poukazy a akcie" },
    { href: "/obchod/obchodne-podmienky", label: "Obchodné podmienky" },
    { href: "/obchod/ochrana-osobnych-udajov", label: "Ochrana osobných údajov v obchode" },
    { href: "/obchod/kontakt", label: "Kontakt" },
  ]);
});

test("information routes stay behind the gate and noindex", () => {
  for (const page of SHOP_INFO_PAGES) {
    const route = readFileSync(`app/obchod/${page.slug}/page.tsx`, "utf8");
    assert.match(route, new RegExp(`shopInfoMetadata\\("${page.slug}"\\)`));
    assert.match(route, new RegExp(`<PublicShopInfoPage slug="${page.slug}" />`));
  }
  const renderer = readFileSync("components/public-shop-info-page.tsx", "utf8");
  assert.match(renderer, /isPublicShopGateOpen\(\)/);
  assert.match(renderer, /notFound\(\)/);
  assert.match(renderer, /robots: \{ index: false, follow: false \}/);
  assert.match(renderer, /description: page\?\.description/);
});

test("every public shop page links the information footer", () => {
  for (const path of [
    "app/obchod/page.tsx",
    "app/obchod/[slug]/page.tsx",
    "app/obchod/kosik/page.tsx",
    "app/obchod/pokladna/page.tsx",
    "components/public-shop-info-page.tsx",
  ]) {
    assert.match(readFileSync(path, "utf8"), /<PublicShopFooter \/>/, path);
  }
});

test("returns page states exact procedure and deadlines", () => {
  const page = findShopInfoPage("vratenie-tovaru");
  const text = page.sections.flatMap((section) => section.paragraphs).join("\n");
  assert.match(text, /24 mesiacov/);
  assert.match(text, /30 dní/);
  assert.match(text, /do 14 dní od odstúpenia/);
  assert.match(text, /rovnakým platobným prostriedkom/);
});

test("privacy page names Printify/Printful recipients and retention", () => {
  const page = findShopInfoPage("ochrana-osobnych-udajov");
  const text = page.sections.flatMap((section) => section.paragraphs).join("\n");
  assert.match(text, /Printify a Printful/);
  assert.match(text, /len údaje potrebné na výrobu a doručenie/);
  assert.match(text, /Úradu na ochranu osobných údajov/);
  assert.match(text, /bez mena, e-mailu, adresy, IP adresy a mena psa/);
});
