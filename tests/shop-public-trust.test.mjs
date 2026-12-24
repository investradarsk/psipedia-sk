import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SHOP_TRUST_HEADING,
  SHOP_TRUST_PARAGRAPHS,
  SHOP_TRUST_PRELAUNCH_NOTE,
  shopTrustLinks,
} from "../lib/shop-public-trust.ts";
import { findShopInfoPage } from "../lib/shop-public-info.ts";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

// Dôvera a informácie pre zákazníka: výroba na objednávku cez
// Printify/Printful bez sľubov termínov, odkazy na dopravu/vrátenie/FAQ.
test("vysvetlenie výroby na objednávku menuje Printify aj Printful a dôvod dlhšieho dodania", () => {
  const text = [SHOP_TRUST_HEADING, ...SHOP_TRUST_PARAGRAPHS].join("\n");
  assert.match(text, /Printify/);
  assert.match(text, /Printful/);
  assert.match(text, /nemáme na sklade/);
  assert.match(text, /dlhšie než pri tovare zo skladu/);
  assert.match(text, /čas výroby/);
});

test("texty nesľubujú konkrétny termín ani sklad a priznávajú nespustený predaj", () => {
  const text = [...SHOP_TRUST_PARAGRAPHS, SHOP_TRUST_PRELAUNCH_NOTE].join("\n");
  assert.doesNotMatch(text, /\d+\s*(pracovných\s*)?dní/);
  assert.doesNotMatch(text, /garantujeme|doručíme do|odosielame do/i);
  assert.match(text, /nesľubujeme/);
  assert.match(SHOP_TRUST_PRELAUNCH_NOTE, /Predaj zatiaľ nie je spustený/);
});

test("odkazy vedú na existujúce informačné stránky dopravy, vrátenia a FAQ", () => {
  const links = shopTrustLinks();
  assert.deepEqual(
    links.map((link) => link.href),
    ["/obchod/doprava-a-platba", "/obchod/vratenie-tovaru", "/obchod/caste-otazky"],
  );
  for (const link of links) {
    const slug = link.href.replace("/obchod/", "");
    assert.ok(findShopInfoPage(slug), `chýba informačná stránka ${slug}`);
    assert.ok(link.label.length > 0);
  }
});

test("blok dôvery je v detaile produktu aj v pokladni a je prístupný", () => {
  assert.match(read("app/obchod/[slug]/page.tsx"), /<PublicShopTrust \/>/);
  assert.match(read("components/public-shop-checkout.tsx"), /<PublicShopTrust \/>/);
  const component = read("components/public-shop-trust.tsx");
  assert.match(component, /aria-labelledby="vyroba-na-objednavku"/);
  assert.match(component, /aria-label="Informácie o doprave/);
  const css = read("components/public-shop-trust.module.css");
  assert.match(css, /min-height: 44px/);
  assert.match(css, /focus-visible/);
  assert.match(css, /var\(--forest/);
});
