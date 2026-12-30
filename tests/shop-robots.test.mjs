import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SHOP_PRIVATE_CRAWL_PATHS, shopRobotsDisallowPaths } from "../lib/shop-robots.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("closed gate keeps crawlers out of the whole shop", () => {
  for (const value of [undefined, null, "", "0", "true", 1]) {
    assert.deepEqual(shopRobotsDisallowPaths(value), ["/obchod/", "/api/obchod/"]);
  }
});

test("open gate frees the catalogue but never cart, checkout, account or API", () => {
  const paths = shopRobotsDisallowPaths("1");
  assert.deepEqual(paths, [...SHOP_PRIVATE_CRAWL_PATHS]);
  assert.ok(!paths.includes("/obchod/"));
  for (const path of ["/obchod/kosik", "/obchod/pokladna", "/obchod/konto", "/api/obchod/"]) {
    assert.ok(paths.includes(path), path);
  }
});

test("robots route applies the shop rules to every allowed crawler", () => {
  const robots = read("app/robots.ts");
  assert.match(robots, /shopRobotsDisallowPaths\(bindings\.PSIPEDIA_PUBLIC_SHOP\)/);
  assert.match(robots, /\.\.\.INTERNAL_CRAWL_PATHS,/);
  // Fully blocked training crawlers stay blocked.
  assert.match(robots, /userAgent: "GPTBot",\s+disallow: "\/"/);
  assert.match(robots, /userAgent: "ClaudeBot",\s+disallow: "\/"/);
});
