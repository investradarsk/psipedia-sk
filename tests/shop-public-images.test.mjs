import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

const shopSources = [
  "app/obchod/[slug]/page.tsx",
  ...readdirSync(new URL("components", root))
    .filter((name) => name.startsWith("public-shop-") && name.endsWith(".tsx"))
    .map((name) => `components/${name}`),
];

// Every product photo in the public shop, as written in JSX.
function imageTags() {
  const tags = [];
  for (const path of shopSources) {
    const source = read(path);
    for (const match of source.matchAll(/<img\b[\s\S]*?\/>/g)) {
      tags.push({ path, tag: match[0] });
    }
  }
  return tags;
}

test("public shop product photos reserve space and decode asynchronously", () => {
  const tags = imageTags();
  assert.ok(tags.length >= 5, "expected the public shop product photos");
  for (const { path, tag } of tags) {
    assert.match(tag, /\bwidth=\{\d+\}/, `${path} photo needs a width against layout shift`);
    assert.match(tag, /\bheight=\{\d+\}/, `${path} photo needs a height against layout shift`);
    assert.match(tag, /\bdecoding="async"/, `${path} photo should decode asynchronously`);
    assert.match(tag, /\balt=/, `${path} photo needs an alt attribute`);
    assert.match(tag, /\bloading=/, `${path} photo needs an explicit loading mode`);
  }
});

test("only the main product photo and the single featured storefront image load eagerly", () => {
  const detail = read("app/obchod/[slug]/page.tsx");
  assert.match(detail, /loading=\{index === 0 \? "eager" : "lazy"\}/);
  assert.match(detail, /fetchPriority=\{index === 0 \? "high" : "low"\}/);
  const tags = imageTags();
  const featured = tags.filter(
    ({ path, tag }) =>
      path === "components/public-shop-catalog.tsx" && /src=\{featured.image\}/.test(tag),
  );
  assert.equal(featured.length, 1, "one above-the-fold storefront image");
  assert.match(featured[0].tag, /loading="eager"/);
  assert.match(featured[0].tag, /fetchPriority="high"/);
  for (const { path, tag } of tags) {
    if (path === "app/obchod/[slug]/page.tsx" || tag === featured[0].tag) continue;
    assert.doesNotMatch(tag, /loading="eager"/, `${path} photo should stay lazy`);
    assert.doesNotMatch(
      tag,
      /fetchPriority="high"/,
      `${path} photo should not compete for bandwidth`,
    );
  }
});

test("gallery photos keep a stable square box in CSS", () => {
  const css = read("app/obchod/obchod.module.css");
  assert.match(css, /\.gallery img \{[^}]*aspect-ratio: 1;/);
  assert.match(css, /\.gallery img \{[^}]*height: auto;/);
  for (const file of [
    "app/obchod/obchod.module.css",
    "components/public-shop-catalog.module.css",
  ]) {
    assert.match(read(file), /\.card img \{[^}]*height: auto;/, file);
  }
});

test("catalogue cards skip off-screen rendering in a large catalogue", () => {
  const css = read("components/public-shop-catalog.module.css");
  assert.match(css, /\.card \{[^}]*content-visibility: auto;/);
  assert.match(css, /\.card \{[^}]*contain-intrinsic-size: auto \d+px;/);
});
