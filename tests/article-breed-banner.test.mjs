import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createArticleBlock, normalizeArticleBlocks } from "../lib/article-blocks.ts";
import { articleBlocksToContinuousNodes } from "../lib/article-continuous-document.ts";
import { preserveArticlePromoBlocks } from "../lib/article-promo.ts";

test("breed banner retains the chosen breed and canonical internal URL", () => {
  const block = { ...createArticleBlock("breed-banner", "breed1"), breedId: 3000, title: "Otterhound", href: "/plemena/durice/otterhound", image: "/images/otterhound.webp" };
  assert.deepEqual(normalizeArticleBlocks([block]), [block]);
  assert.equal(normalizeArticleBlocks([{ ...block, href: "//evil.example/plemena" }])[0].href, "");
  assert.equal(normalizeArticleBlocks([{ ...block, image: "javascript:alert(1)" }])[0].image, "");
  assert.equal(articleBlocksToContinuousNodes([block])[0].attrs.block.id, block.id);
});
test("manual breed banner survives Notion refresh at its original anchor", () => {
  const a = { id: "notion-a", type: "text" };
  const b = { id: "notion-b", type: "text" };
  const banner = createArticleBlock("breed-banner", "manual-breed");
  assert.deepEqual(preserveArticlePromoBlocks([a, banner, b], [a, b]), [a, banner, b]);
});
test("breed banner is available in insert menu, editor and public renderer", () => {
  for (const path of ["components/admin-tiptap-article-editor.tsx", "components/admin-article-block-editor.tsx", "components/article-blocks.tsx"]) {
    assert.match(readFileSync(path, "utf8"), /breed-banner/);
  }
});
