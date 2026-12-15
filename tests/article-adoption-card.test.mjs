import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { articleAdoptionSlug } from "../lib/article-adoption-card.ts";

test("Psipedia adoption links identify the same public profile in either supported URL form", () => {
  assert.equal(articleAdoptionSlug("/pomoc-psom/adopcia/odin-hlada-novy-domov"), "odin-hlada-novy-domov");
  assert.equal(articleAdoptionSlug("https://psipedia.sk/pomoc-psom/adopcia/beky-hlada-novy-domov/"), "beky-hlada-novy-domov");
  assert.equal(articleAdoptionSlug("/pomoc-psom/adopcia"), null);
  assert.equal(articleAdoptionSlug("/organizacie/pomoc-zdruzenie-na-ochranu-zvierat-trnava"), null);
  assert.equal(articleAdoptionSlug("https://trnava.utulok.sk/na-adopciu"), null);
});

test("saved adoption CTAs reuse only public profile media in the compact article card", () => {
  const store = readFileSync(new URL("../lib/article-adoption-card-store.ts", import.meta.url), "utf8");
  const blocks = readFileSync(new URL("../components/article-blocks.tsx", import.meta.url), "utf8");
  const fullscreen = readFileSync(new URL("../components/admin-article-fullscreen-preview.tsx", import.meta.url), "utf8");
  assert.match(store, /await getPublicAdoptionBySlug\(slug\)/);
  assert.match(store, /image: dog\.mainImage/);
  assert.match(store, /block\.type !== "cta" \|\| block\.sponsored/);
  assert.match(blocks, /adoption\.image &&/);
  assert.match(blocks, /className="article-related-photo-card" key=\{block\.id\} aria-label=\{`Profil psa:/);
  assert.match(fullscreen, /adoptionCards=\{props\.adoptionCards\}/);
});
