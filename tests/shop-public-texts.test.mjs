import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

const publicShopFiles = [
  ...readdirSync(new URL("components", root))
    .filter((name) => name.startsWith("public-shop-") && name.endsWith(".tsx"))
    .map((name) => `components/${name}`),
  ...readdirSync(new URL("lib", root))
    .filter((name) => name.startsWith("shop-public-") && name.endsWith(".ts"))
    .map((name) => `lib/${name}`),
  "app/obchod/page.tsx",
  "app/obchod/[slug]/page.tsx",
  "app/obchod/kosik/page.tsx",
  "app/obchod/pokladna/page.tsx",
];
const texts = publicShopFiles.map(read).join("\n");

// Texty verejného obchodu: zrozumiteľná slovenčina a žiadne sľuby,
// ktoré pred spustením predaja ešte neplatia.
test("verejné texty nepoužívajú nejasné alebo chybné formulácie", () => {
  for (const bad of ["Drobčeková", "vas@email.sk"]) {
    assert.ok(!texts.includes(bad), `nájdené: ${bad}`);
  }
});

test("verejné texty nesľubujú sklad, rýchle odoslanie ani garantované termíny", () => {
  for (const promise of ["skladom", "odosielame do 24", "garantujeme dodanie", "ihneď odosielame"]) {
    assert.ok(!texts.toLowerCase().includes(promise), `sľub: ${promise}`);
  }
  assert.match(texts, /predaj zatiaľ nie je spustený/i);
});

test("navigačná cesta detailu má zrozumiteľný popis", () => {
  assert.match(read("app/obchod/[slug]/page.tsx"), /aria-label="Navigačná cesta"/);
});
