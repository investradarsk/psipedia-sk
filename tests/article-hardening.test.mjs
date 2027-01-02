import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { buildArticleMetadata } from "../lib/article-seo.ts";
import { articleMetadataModifiedDate } from "../lib/article-publication-dates.ts";
import { publicArticleBlocks } from "../lib/article-blocks.ts";
import { preserveArticlePromoBlocks } from "../lib/article-promo.ts";
import { resolveContextualArticlePromo } from "../lib/article-promo-context.ts";

const detail = readFileSync("components/article-detail.tsx", "utf8");
const detailStyles = readFileSync("components/article-detail.module.css", "utf8");
const popularitySidebar = readFileSync("components/article-popularity-sidebar.tsx", "utf8");
const popularityStyles = readFileSync("components/article-popularity-sidebar.module.css", "utf8");
const blocksRenderer = readFileSync("components/article-blocks.tsx", "utf8");
const magazine = readFileSync("lib/article-magazine.ts", "utf8");
const store = readFileSync("lib/article-store.ts", "utf8");
const notionSync = readFileSync("lib/notion-article-sync.ts", "utf8");

function articleFixture(overrides = {}) {
  return {
    slug: "hardening-article",
    portalSection: "starostlivost",
    portalSubpage: "zdravie",
    blocks: [],
    topics: [],
    ...overrides,
  };
}

function topic(label, overrides = {}) {
  return {
    label,
    slug: label.toLocaleLowerCase("sk").replace(/\s+/g, "-"),
    normalizedKey: label.toLocaleLowerCase("sk"),
    isActive: true,
    ...overrides,
  };
}

test("ARTICLE-HARDENING keeps the approved 0104/0105 article schema intact after unrelated migrations", () => {
  const migrations = readdirSync("drizzle")
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
  assert.ok(migrations.includes("0104_article_topics.sql"));
  assert.ok(migrations.includes("0105_article_popularity.sql"));
  assert.ok(migrations.includes("0106_section_visuals.sql"));
  assert.ok(migrations.includes("0107_section_hero_config.sql"));
  assert.equal(migrations.some((name) => /^01(?:06|07)_.*article/i.test(name)), false);
  assert.equal(migrations.filter((name) => name.startsWith("0107_")).length, 1);
});

test("contextual promo descends the existing hierarchy instead of duplicating a manual target", () => {
  const decision = resolveContextualArticlePromo(articleFixture({
    topics: [topic("Dentálna hygiena")],
    blocks: [
      { id: "manual-vet", type: "psipedia-promo", promoKey: "veterinari", variant: "auto" },
    ],
  }), { utcDay: "2026-10-01" });

  assert.ok(decision);
  assert.equal(decision.source, "subsection");
  assert.equal(decision.promoKey, "fyzioterapia");
});

test("contextual promo suppresses the automatic card when every contextual fallback is already manual", () => {
  const decision = resolveContextualArticlePromo(articleFixture({
    portalSection: "clanky",
    portalSubpage: undefined,
    blocks: [
      { id: "manual-map", type: "psipedia-promo", promoKey: "mapa", variant: "v1" },
    ],
  }), { utcDay: "2026-10-01" });

  assert.equal(decision, null);
  assert.match(detail, /showDiscoverySidebar = hasPopularity \|\| Boolean\(discovery\.promo\)/);
  assert.match(detail, /\{discovery\.promo \? \(/);
});

test("inactive article topics do not override the active subsection promo context", () => {
  const decision = resolveContextualArticlePromo(articleFixture({
    portalSubpage: "srst-a-hygiena",
    topics: [topic("Dentálna hygiena", { isActive: false })],
  }), { utcDay: "2026-10-01" });

  assert.ok(decision);
  assert.equal(decision.source, "subsection");
  assert.ok(decision.candidates.includes("salony"));
});

test("public manual and automatic promo share the server-resolved UTC day", () => {
  assert.match(detail, /promoUtcDay=\{discovery\.utcDay\}/);
  assert.match(detail, /utcDay=\{discovery\.utcDay\}/);
  assert.match(blocksRenderer, /utcDay=\{promoUtcDay\}/);
});

test("secondary article recommendation reads are fail-soft and no dead mid-related presentation remains", () => {
  assert.match(magazine, /manual related read failed/);
  assert.match(magazine, /topic candidates read failed/);
  assert.match(magazine, /end recommendations read failed/);
  assert.doesNotMatch(magazine, /sameArticleTopic/);
  assert.doesNotMatch(detailStyles, /midRelated/);
});

test("long titles, links, source labels and popularity items cannot force page-level horizontal overflow", () => {
  assert.match(detailStyles, /\.title h1[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(detailStyles, /\.readingShell \.standfirst\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(detailStyles, /article-blocks a\)[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(detailStyles, /article-block-sources li\)[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(popularityStyles, /\.list a[\s\S]*?min-width:\s*0/);
  assert.match(popularityStyles, /\.list strong[\s\S]*?overflow-wrap:\s*anywhere/);
});

test("popularity toggle stays client-local and the qualified-read tracker has exactly one article mount", () => {
  assert.doesNotMatch(popularitySidebar, /fetch\(|axios|\/api\//);
  assert.match(popularitySidebar, /role="tablist"/);
  assert.match(popularitySidebar, /aria-selected=\{selected\}/);
  assert.match(popularitySidebar, /ArrowLeft/);
  assert.match(popularitySidebar, /ArrowRight/);
  assert.equal((detail.match(/<ArticleFeedback\b/g) ?? []).length, 1);
});

test("Notion preservation keeps promo order while article updates without topicIds keep manual topics", () => {
  const existing = [
    { id: "notion-a", type: "text" },
    { id: "promo-a", type: "psipedia-promo" },
    { id: "promo-b", type: "psipedia-promo" },
    { id: "notion-b", type: "h2" },
  ];
  const next = [{ id: "notion-b", type: "h2" }];
  assert.deepEqual(preserveArticlePromoBlocks(existing, next).map((block) => block.id), [
    "promo-a",
    "promo-b",
    "notion-b",
  ]);

  assert.match(notionSync, /preserveArticlePromoBlocks/);
  assert.match(notionSync, /topicIds: "Témy článku"/);
  assert.match(notionSync, /if\(key==="topicIds"&&!edited\.has\("topicIds"\)\)continue|if\(key==="topicIds"&&!edited\.has\(key\)\)continue/);
  assert.match(notionSync, /inboundTopicIds!==undefined\?\{topicIds:inboundTopicIds\}:\{\}/);
  assert.match(store, /payload\.topicIds === undefined \? undefined/);
  assert.match(store, /topicIds === undefined \? existing\.topics/);
});

test("hardening does not expose article topics or alter the established SEO article schema contract", () => {
  assert.doesNotMatch(detail, /article\.topics.*chip|topic-chip|\/tema\/\$\{.*topic/i);
  assert.match(detail, /"@type": section === "novinky" \? "NewsArticle" : "Article"/);
  assert.match(detail, /articleSection: topicLabel/);
  assert.match(detail, /datePublished: article\.dateIso/);
  assert.match(detail, /dateModified: metadataModifiedDate/);
  assert.match(detail, /wordCount/);
  assert.doesNotMatch(detail, /keywords:[^\n]*article\.topics/);
});

test("public article metadata omits drafts' earlier edit days and preserves valid revisions", () => {
  assert.equal(articleMetadataModifiedDate("2026-12-03", "2026-11-13"), undefined);
  assert.equal(articleMetadataModifiedDate("2026-12-03", "2026-12-03"), "2026-12-03");
  assert.equal(articleMetadataModifiedDate("2026-12-03", "2026-12-04"), "2026-12-04");
  assert.equal(articleMetadataModifiedDate("2026-12-03", "2027-02-29"), undefined);
  assert.equal(articleMetadataModifiedDate("2026-12-03", undefined), undefined);
  assert.equal(articleMetadataModifiedDate(undefined, "2026-12-04"), undefined);
});

test("public projection removes paragraph-shaped editorial social posts but keeps bibliography", () => {
  const blocks = [
    { id: "body", type: "text", content: "Text pre čitateľov." },
    { id: "social", type: "h2", text: "Sociálne siete" },
    { id: "fb", type: "text", content: "Facebook: V článku ukazujeme nácvik. [URL článku po publikovaní] #psipedia" },
    { id: "ig", type: "text", content: "Instagram: Krátky nácvik." },
    { id: "bibliography", type: "source", label: "Nácvik", url: "https://example.com" },
    { id: "after", type: "h2", text: "Záver" },
    { id: "conclusion", type: "text", content: "Skutočný záver." },
  ];
  const before = JSON.stringify(blocks);
  assert.deepEqual(publicArticleBlocks(blocks).map(block => block.id), ["body", "bibliography", "after", "conclusion"]);
  assert.equal(JSON.stringify(blocks), before);
  const real = [
    { id: "social", type: "h2", text: "Sociálne siete" },
    { id: "fb", type: "text", content: "Facebook: skupiny pomáhajú nájsť susedov." },
    { id: "ig", type: "text", content: "Instagram: zdieľaj iba overené informácie." },
  ];
  assert.deepEqual(publicArticleBlocks(real), real);
});

test("literal article URL placeholder is removed without removing surrounding formatted prose", () => {
  const mark = { type: "bold" };
  const block = { id: "p", type: "text", content: "Nácvik. [URL článku po publikovaní]", richText: { type: "doc", version: 2, content: [
    { type: "paragraph", content: [{ type: "text", text: "Nácvik.", marks: [mark] }, { type: "text", text: " [URL článku po publikovaní]" }] },
  ] } };
  const [clean] = publicArticleBlocks([block]);
  assert.equal(clean.content.trim(), "Nácvik.");
  assert.equal(clean.richText.content[0].content.map(part => part.text).join("").trim(), "Nácvik.");
  assert.deepEqual(clean.richText.content[0].content[0].marks, [mark]);
});

test("social previews use the local article photograph even with a stale external OG override", () => {
  const image = "/media/articles/2026/test-image.jpg";
  const article = {
    slug: "test-local-photo",
    portalSection: "starostlivost",
    title: "Test fotografie článku",
    excerpt: "Kontrola náhľadu pri zdieľaní článku.",
    dateIso: "2026-12-01",
    image,
    seo: { ogImage: "https://example.org/stale-image.jpg" },
  };
  const metadata = buildArticleMetadata(article);
  const localUrl = "https://psipedia.sk" + image;
  assert.equal(metadata.openGraph.images[0].url, localUrl);
  assert.deepEqual(metadata.twitter.images, [localUrl]);
  const fallback = buildArticleMetadata({ ...article, image: undefined });
  assert.equal(fallback.openGraph.images[0].url, article.seo.ogImage);
  assert.deepEqual(fallback.twitter.images, [article.seo.ogImage]);
});
