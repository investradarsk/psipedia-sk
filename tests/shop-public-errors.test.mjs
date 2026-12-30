import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PUBLIC_SHOP_NOTICES,
  isPublicShopCatalogAvailable,
  publicShopNotFoundNotice,
} from "../lib/shop-public-errors.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("catalogue is available when at least one supplier feed answered", () => {
  assert.equal(isPublicShopCatalogAvailable(["connected", "unconfigured"]), true);
  assert.equal(isPublicShopCatalogAvailable(["unavailable", "connected"]), true);
  assert.equal(isPublicShopCatalogAvailable(["unavailable", "unauthorized"]), false);
  assert.equal(isPublicShopCatalogAvailable(["unconfigured"]), false);
  assert.equal(isPublicShopCatalogAvailable([]), false);
});

test("customer notices are friendly and free of technical detail", () => {
  for (const notice of Object.values(PUBLIC_SHOP_NOTICES)) {
    assert.ok(notice.title.length > 0);
    assert.ok(notice.text.length > 0);
    assert.match(notice.actionHref, /^\//);
    assert.doesNotMatch(
      `${notice.title} ${notice.text}`,
      /HTTP|Printify|Printful|token|API|chyba \d|error/i,
    );
  }
  assert.equal(PUBLIC_SHOP_NOTICES["product-not-found"].actionHref, "/obchod");
  assert.equal(PUBLIC_SHOP_NOTICES["cart-empty"].actionHref, "/obchod");
});

test("shop pages distinguish a closed gate from an unavailable catalogue", () => {
  const server = read("lib/shop-public-server.ts");
  assert.match(server, /state: "closed"/);
  assert.match(server, /state: "unavailable"/);
  assert.match(server, /catch \{/);
  for (const page of [
    "app/obchod/page.tsx",
    "app/obchod/[slug]/page.tsx",
    "app/obchod/kosik/page.tsx",
    "app/obchod/pokladna/page.tsx",
    "app/obchod/konto/page.tsx",
  ]) {
    const source = read(page);
    assert.match(source, /readPublicShopCatalog/);
    assert.match(source, /catalog\.state === "closed"[^)]*\) notFound\(\)/);
    assert.match(source, /catalog-unavailable/);
  }
  assert.match(read("app/obchod/[slug]/page.tsx"), /product-not-found/);
  assert.match(read("app/obchod/page.tsx"), /catalog-empty/);
});

test("empty cart and checkout share the friendly notice", () => {
  for (const component of [
    "components/public-shop-cart.tsx",
    "components/public-shop-checkout.tsx",
  ]) {
    const source = read(component);
    assert.match(source, /PublicShopNotice kind="cart-empty"/);
    assert.doesNotMatch(source, /Košík je prázdny\. <Link/);
  }
  const notice = read("components/public-shop-notice.tsx");
  assert.match(notice, /role="status"/);
});

test("shop error boundary is friendly, retryable and hides technical detail", () => {
  const notice = PUBLIC_SHOP_NOTICES["shop-error"];
  assert.equal(notice.actionHref, "/obchod");
  assert.match(notice.text, /košík uložený v tomto prehliadači zostáva zachovaný/);
  const boundary = read("app/obchod/error.tsx");
  assert.match(boundary, /^"use client";/);
  assert.match(boundary, /role="alert"/);
  assert.match(boundary, /reset\(\)/);
  assert.match(boundary, /Skúsiť znova/);
  assert.doesNotMatch(boundary, /error\.message|error\.digest|\{error\}/);
});

test("shop 404 is friendly and reveals nothing while the gate is closed", () => {
  const closed = publicShopNotFoundNotice(false);
  assert.equal(closed.actionHref, "/clanky");
  assert.doesNotMatch(`${closed.title} ${closed.text} ${closed.actionLabel}`, /obchod/i);
  const open = publicShopNotFoundNotice(true);
  assert.equal(open.actionHref, "/obchod");
  const page = read("app/obchod/not-found.tsx");
  assert.match(page, /publicShopNotFoundNotice\(isPublicShopGateOpen\(\)\)/);
  assert.match(page, /role="status"/);
});
