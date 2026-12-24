import test from "node:test";
import assert from "node:assert/strict";
import {
  homeShopSuggestion,
  relatedContentForProduct,
  shopSuggestionForArticle,
  shouldShowShopBlock,
} from "../lib/shop-content-links.ts";

test("shop block stays hidden while the gate is closed", () => {
  assert.equal(shouldShowShopBlock(false, homeShopSuggestion()), false);
  assert.equal(shouldShowShopBlock(true, homeShopSuggestion()), true);
  assert.equal(shouldShowShopBlock(true, null), false);
});

test("article suggestion only for fitting sections and only own shop", () => {
  for (const section of ["aktivity", "starostlivost", "steniatka", "recenzie", "clanky"]) {
    const suggestion = shopSuggestionForArticle({ section });
    assert.ok(suggestion, section);
    assert.equal(suggestion.href, "/obchod");
  }
  for (const section of ["novinky", "podujatia", "plemena", "pomoc-psom", ""]) {
    assert.equal(shopSuggestionForArticle({ section }), null, section);
  }
});

test("product links point to related editorial content, never foreign shops", () => {
  const shirt = relatedContentForProduct({ title: "Ja, pes a pivo", category: "Oblečenie" });
  assert.ok(shirt.some((link) => link.href === "/aktivity"));
  const mug = relatedContentForProduct({ title: "Môj parťák", category: "Domov" });
  assert.ok(mug.some((link) => link.href === "/starostlivost"));
  const bag = relatedContentForProduct({ title: "Všetko pre psa", category: "Doplnky" });
  assert.ok(bag.some((link) => link.href === "/aktivity/vylety-so-psom"));
  for (const links of [shirt, mug, bag]) {
    assert.ok(links.length >= 1 && links.length <= 3);
    assert.ok(links.every((link) => link.href.startsWith("/") && !link.href.startsWith("/obchod")));
    assert.equal(new Set(links.map((link) => link.href)).size, links.length);
  }
});

test("unknown product still links to articles", () => {
  const links = relatedContentForProduct({ title: "Neznámy", category: "Ostatné" });
  assert.deepEqual(
    links.map((link) => link.href),
    ["/clanky"],
  );
});
