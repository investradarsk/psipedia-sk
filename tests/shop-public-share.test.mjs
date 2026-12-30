import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { publicShopProductPath, publicShopShareData } from "../lib/shop-public-share.ts";

test("share path is the canonical product path without tracking", () => {
  assert.equal(publicShopProductPath("tricko-jazvecik"), "/obchod/tricko-jazvecik");
  assert.equal(publicShopProductPath("  hrncek moj partak "), "/obchod/hrncek%20moj%20partak");
  assert.equal(publicShopProductPath(""), "/obchod");
});

test("share data carries title and category, never price or personal data", () => {
  const data = publicShopShareData(
    { slug: "tricko", title: "Tričko Jazvečík", category: "Oblečenie" },
    "https://psipedia.sk",
  );
  assert.equal(data.title, "Tričko Jazvečík | Obchod Psipedia.sk");
  assert.match(data.text, /Tričko Jazvečík \(Oblečenie\)/);
  assert.equal(data.url, "https://psipedia.sk/obchod/tricko");
  assert.doesNotMatch(JSON.stringify(data), /€|price|utm_|personaliz/i);
});

test("share url falls back to the path for missing or unsafe origins", () => {
  const product = { slug: "taska", title: "Taška" };
  assert.equal(publicShopShareData(product).url, "/obchod/taska");
  assert.equal(publicShopShareData(product, "javascript:alert(1)").url, "/obchod/taska");
  assert.equal(publicShopShareData(product, "nie je url").url, "/obchod/taska");
  assert.equal(
    publicShopShareData(product, "https://psipedia.sk/obchod?x=1").url,
    "https://psipedia.sk/obchod/taska",
  );
});

test("share button uses the browser sheet or clipboard, nothing is sent", () => {
  const component = readFileSync("components/public-shop-share.tsx", "utf8");
  assert.match(component, /navigator\.share/);
  assert.match(component, /navigator\.clipboard\.writeText/);
  assert.match(component, /Zdieľať produkt/);
  assert.match(component, /aria-live="polite"/);
  assert.doesNotMatch(component, /fetch\(|sendBeacon|XMLHttpRequest|localStorage/);
  const detail = readFileSync("app/obchod/[slug]/page.tsx", "utf8");
  assert.match(detail, /PublicShopShare/);
  const css = readFileSync("components/public-shop-share.module.css", "utf8");
  assert.match(css, /min-height: 44px/);
  assert.match(css, /focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /var\(--forest/);
});

test("share confirmation clears itself, fallback link stays for manual copying", () => {
  const component = readFileSync("components/public-shop-share.tsx", "utf8");
  assert.match(component, /statusPersistent/);
  assert.match(component, /window\.setTimeout\(\(\) => setStatus\(""\)/);
  assert.match(component, /window\.clearTimeout\(timer\)/);
  // Fallback URL must not auto-clear before the customer can copy it.
  assert.match(component, /setStatusPersistent\(true\);\s*setStatus\(`Odkaz na produkt:/);
  assert.match(component, /if \(!status \|\| statusPersistent\) return;/);
});
