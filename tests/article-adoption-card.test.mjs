import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { articleProfileImage, articleProfileReference } from "../lib/article-profile-card.ts";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("same-site public profiles resolve by their own route, not a global slug", () => {
  const cases = [
    ["/pomoc-psom/adopcia/odin-hlada-novy-domov", { kind: "adoption", slug: "odin-hlada-novy-domov" }],
    ["https://www.psipedia.sk/adresar/veterinari/velcare/?ref=magazin#kontakt", { kind: "directory", category: "veterinari", slug: "velcare" }],
    ["/organizacie/utulok-trnava", { kind: "organization", slug: "utulok-trnava" }],
    ["/pomoc-psom/utulky/utulok-trnava", { kind: "organization", slug: "utulok-trnava" }],
    ["/plemena/ovciarske-a-pastierske/border-kolia", { kind: "breed", category: "ovciarske-a-pastierske", slug: "border-kolia" }],
    ["/podujatia/modry-kamen-trails", { kind: "event", slug: "modry-kamen-trails" }],
    ["/pomoc-psom/stratene-psy/neo", { kind: "lost-found", category: "stratene-psy", slug: "neo" }],
    ["/pomoc-psom/docasna-opatera/neo", { kind: "help", category: "docasna-opatera", slug: "neo" }],
    ["/recenzie/eshopy/fera", { kind: "eshop", slug: "fera" }],
  ];
  for (const [url, expected] of cases) assert.deepEqual(articleProfileReference(url)?.target, expected);
  assert.equal(articleProfileReference(cases[1][0]).path, "/adresar/veterinari/velcare");
});

test("category, affiliate, off-site, private and lookalike links never trigger profile reads", () => {
  for (const url of ["/adresar/veterinari", "/adresar/treneri", "/pomoc-psom/adopcia", "/recenzie/eshopy",
    "/admin/clanky/2694", "/adresar/veterinari/velcare/upravit", "https://psipedia.sk.example/adresar/veterinari/velcare",
    "//psipedia.sk/adresar/veterinari/velcare", "https://example.com/pomoc-psom/adopcia/odin",
    "https://go.dognet.com/podujatia/modry-kamen", "/adresar/veterinari/../admin"]) {
    assert.equal(articleProfileReference(url), null, url);
  }
  assert.equal(articleProfileImage("/media/profile.webp"), "/media/profile.webp");
  assert.equal(articleProfileImage("https://example.com/profile.jpg"), "https://example.com/profile.jpg");
  for (const url of ["https://user:secret@example.com/photo", "http://example.com/photo", "//example.com/photo", "data:image/svg+xml,..."]) {
    assert.equal(articleProfileImage(url), null, url);
  }
});

test("only public profiles enrich existing editorial CTAs without changing href, copy or target", () => {
  const store = read("lib/article-profile-card-store.ts");
  const blocks = read("components/article-blocks.tsx");
  const fullscreen = read("components/admin-article-fullscreen-preview.tsx");
  const card = read("components/article-profile-card.tsx");
  assert.match(store, /await getPublicAdoptionBySlug\(slug\)/);
  assert.match(store, /image: dog\.mainImage/);
  assert.match(store, /getPublishedDirectoryProfile\(category, slug\)/);
  assert.match(store, /image: profile\.imageUrl/);
  assert.match(store, /block\.type !== "cta" \|\| block\.sponsored/);
  assert.match(blocks, /<ArticleProfileCard key=\{block\.id\} name=\{profile\.name\} image=\{profile\.image\} href=\{href\}\s*buttonText=\{block\.buttonText\} newTab=\{block\.newTab\}/);
  assert.match(card, /\{photo && <img/);
  assert.match(card, /<Link[^>]*href=\{href\}/);
  assert.match(fullscreen, /profileCards=\{props\.profileCards\}/);
});

test("generic editorial CTAs share the category banner frame and size without losing sponsorship", () => {
  const callout = read("components/public-visual-system/public-article-callout.tsx");
  const promo = read("components/article-promo.tsx");
  const magazine = read("components/public-visual-system/public-magazine-banner.tsx");
  assert.match(callout, /<PublicBannerFrame[\s\S]*?size=\{sponsored \? "small" : "medium"\}/);
  assert.match(callout, /sponsored nofollow/);
  assert.match(callout, /data-public-banner-content/);
  assert.match(promo, /<PublicMagazineBanner[\s\S]*?size=\{compact \? "small" : "medium"\}/);
  assert.match(magazine, /<PublicBannerFrame/);
});
