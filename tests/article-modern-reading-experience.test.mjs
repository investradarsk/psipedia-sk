import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  firstManualRelatedPath,
  selectAutomaticMidRelated,
  selectEndRelated,
} from "../lib/article-magazine-selection.ts";

const detail = readFileSync("components/article-detail.tsx", "utf8");
const popularitySidebar = readFileSync("components/article-popularity-sidebar.tsx", "utf8");
const popularityStyles = readFileSync("components/article-popularity-sidebar.module.css", "utf8");
const blocks = readFileSync("components/article-blocks.tsx", "utf8");
const styles = readFileSync("components/article-detail.module.css", "utf8");
const shareComponent = readFileSync("components/share-button.tsx", "utf8");
const shareStyles = readFileSync("components/share-button.module.css", "utf8");
const feedbackComponent = readFileSync("components/article-feedback.tsx", "utf8");
const siteHeader = readFileSync("components/site-header.tsx", "utf8");
const siteHeaderStyles = readFileSync("components/site-header.module.css", "utf8");
const backToTopStyles = readFileSync("components/back-to-top.module.css", "utf8");
const magazine = readFileSync("lib/article-magazine.ts", "utf8");
const selection = readFileSync("lib/article-magazine-selection.ts", "utf8");
const articleStore = readFileSync("lib/article-store.ts", "utf8");
const adminBlockEditor = readFileSync("components/admin-article-block-editor.tsx", "utf8");
const cookieConsent = readFileSync("components/cookie-consent.tsx", "utf8");
const legacyRoute = readFileSync("app/clanky/[slug]/page.tsx", "utf8");
const canonicalRoute = readFileSync("app/[section]/[slug]/page.tsx", "utf8");
const articleSeo = readFileSync("lib/article-seo.ts", "utf8");
const articleCard = readFileSync("components/article-card.tsx", "utf8");
const articleListItem = readFileSync("components/article-list-item.tsx", "utf8");
const publicVisual = readFileSync(
  "components/public-visual-system/public-visual-system.tsx",
  "utf8",
);
const publicVisualStyles = readFileSync(
  "components/public-visual-system/public-visual-system.module.css",
  "utf8",
);
const globalStyles = readFileSync("app/globals.css", "utf8");
const homeEditorial = readFileSync("components/home-editorial.tsx", "utf8");
const searchPage = readFileSync("app/hladat/page.tsx", "utf8");
const searchStyles = readFileSync("app/hladat/search.module.css", "utf8");

function indexOfOrFail(source, value, message) {
  const index = source.replace(/\s+/g, "").indexOf(value.replace(/\s+/g, ""));
  assert.notEqual(index, -1, message);
  return index;
}

function articleFixture(slug, overrides = {}) {
  return {
    slug,
    title: slug,
    category: "Zdravie",
    portalSection: "starostlivost",
    portalSubpage: "zdravie",
    blocks: [],
    ...overrides,
  };
}

test("ARTICLE-2 recommendation selectors reject self-links and keep recommendation surfaces unique", () => {
  const current = articleFixture("current");
  const sameTopic = articleFixture("same-topic");
  const wrongTopic = articleFixture("wrong-topic", { portalSubpage: "vyziva" });
  const newest = [
    articleFixture("current"),
    sameTopic,
    articleFixture("end-a"),
    articleFixture("end-b"),
    articleFixture("end-c"),
    articleFixture("latest-a"),
    articleFixture("latest-b"),
  ];

  assert.equal(
    selectAutomaticMidRelated(current, [current, wrongTopic, sameTopic])?.slug,
    "same-topic",
  );
  assert.equal(selectAutomaticMidRelated(current, [current, wrongTopic]), null);

  const end = selectEndRelated(
    current,
    [current, sameTopic, newest[2], newest[2], newest[3], newest[4]],
    sameTopic,
    3,
  );
  assert.deepEqual(
    end.map((item) => item.slug),
    ["end-a", "end-b", "end-c"],
  );
});

test("ARTICLE-2 manual related selector accepts one clean internal article path only", () => {
  const valid = articleFixture("current", {
    blocks: [{ id: "r1", type: "related", title: "Related", href: "/starostlivost/related" }],
  });
  const external = articleFixture("current", {
    blocks: [{ id: "r1", type: "related", title: "Related", href: "https://example.com/related" }],
  });
  const query = articleFixture("current", {
    blocks: [
      { id: "r1", type: "related", title: "Related", href: "/starostlivost/related?preview=1" },
    ],
  });

  assert.equal(firstManualRelatedPath(valid), "/starostlivost/related");
  assert.equal(firstManualRelatedPath(external), null);
  assert.equal(firstManualRelatedPath(query), null);
});

test("ARTICLE-2 canonical article routes share one magazine data contract", () => {
  for (const route of [legacyRoute, canonicalRoute]) {
    assert.match(route, /getArticleMagazineData/);
    assert.match(route, /<ArticleDetail article=\{article\} magazine=\{magazine\}/);
    assert.doesNotMatch(route, /getRelatedPublishedArticles\(article,\s*3\)/);
  }
  assert.match(detail, /magazine:\s*ArticleMagazineData/);
});

test("ARTICLE-DISCOVERY-2 removes the legacy related/latest sidebar contract without changing analytics", () => {
  assert.match(cookieConsent, /MEASUREMENT_ID = "G-Z6KV64S2CK"/);
  assert.match(cookieConsent, /gtag\?\.\("event", "page_view"/);
  assert.match(cookieConsent, /savedChoice === "analytics"/);
  assert.doesNotMatch(
    magazine,
    /ArticleSidebarMode|sidebarMode|sidebarItems|latestCandidates|selectLatestSidebar/,
  );
  assert.doesNotMatch(selection, /selectLatestSidebar/);
  assert.match(detail, /ArticlePopularitySidebar/);
  assert.match(detail, /data-automatic-article-promo/);
  assert.doesNotMatch(detail, /Najnovšie články|Súvisiace články/);
  assert.doesNotMatch(articleStore, /\bview_count\b|\bpage_views\b|\bpopularity_score\b/i);
});

test("manual related article reuses the canonical related block and is revalidated through the published reader", () => {
  assert.match(selection, /article\.blocks\?\.find\(\(block\) => block\.type === "related"\)/);
  assert.match(selection, /normalizedInternalArticlePath\(related\.href\)/);
  assert.match(magazine, /getPublishedArticle\(slug\)/);
  assert.match(magazine, /candidate\.slug === article\.slug/);
  assert.match(magazine, /articleHref\(candidate\).*=== path/s);
  assert.match(
    articleStore,
    /WHERE slug = \? AND \(status = 'published' OR \(status = 'scheduled' AND published_at <= \?\)\)/,
  );
  assert.match(adminBlockEditor, /item\.id !== currentArticleId && item\.status === "published"/);
});

test("automatic related placement is deterministic, topic-scoped and duplicate-safe", () => {
  assert.match(selection, /candidate\.slug === article\.slug/);
  assert.match(selection, /portalSection\(candidate\) !== portalSection\(article\)/);
  assert.match(selection, /candidate\.newsCategory === article\.newsCategory/);
  assert.match(selection, /candidate\.portalSubpage === article\.portalSubpage/);
  assert.match(selection, /candidate\.category === article\.category/);
  assert.match(magazine, /selectAutomaticMidRelated\(article, topicCandidates\)/);
  assert.match(selection, /selectEndRelated/);
  assert.match(selection, /seen\.has\(candidate\.slug\)/);
});

test("automatic related candidates are no longer injected into the article body", () => {
  assert.doesNotMatch(
    detail,
    /structurallySafeMidRelated|relatedSplitIndex|contentBeforeRelated|contentAfterRelated/,
  );
  assert.doesNotMatch(detail, /SÚVISIACI ČLÁNOK|className=\{styles\.midRelated\}/);
  assert.match(
    detail,
    /const \{ contentBlocks, manualBlocks, sourceBlocks, sourceCount \} = planCollapsibleArticleSources\(publicBlocks, imageCreditHref\)/,
  );
  assert.match(
    detail,
    /<ArticleBlocks blocks=\{contentBlocks\} promoUtcDay=\{discovery\.utcDay\} groupedPhotos relatedImages=\{magazine\.relatedImages\}[^>]*\/>/,
  );
  assert.match(detail, /!magazine\.manualRelatedResolved && magazine\.midRelated/);
  assert.match(blocks, /block\.type === "related"/);
});
test("editor-authored related blocks stay in body flow while sources remain at the article end", () => {
  assert.match(detail, /planCollapsibleArticleSources\(publicBlocks, imageCreditHref\)/);
  assert.doesNotMatch(detail, /block\.type !== "source" && block\.type !== "related"/);
  assert.match(
    detail,
    /data-article-sources/,
  );
  const body = indexOfOrFail(
    detail,
    "<ArticleBlocks blocks={contentBlocks} promoUtcDay={discovery.utcDay} groupedPhotos",
    "article body blocks are missing",
  );
  const sources = indexOfOrFail(
    detail,
    "<details className={styles.sourceDetails} data-article-sources>",
    "sources are missing",
  );
  assert.ok(body < sources);
  assert.match(blocks, /article-related-photo-card/);
});
test("a related article is a compact photo card with an accessible text link", () => {
  const card = blocks.slice(blocks.indexOf('if (block.type === "related")'), blocks.indexOf('if (block.type === "breed-banner")'));
  assert.match(card, /relatedImages\[href\]/);
  assert.match(card, /<strong>\{block.title\}<\/strong>/);
  assert.match(card, /Prečítať článok/);
  assert.doesNotMatch(card, /block\.description|Odporúčame prečítať/);
  assert.match(globalStyles, /\.article-related-photo-card > a\s*\{[^}]*display:\s*flex/);
  assert.match(globalStyles, /\.article-related-photo-card-image\s*\{[^}]*width:\s*144px/);
  assert.match(globalStyles, /\.article-related-photo-card-image\s*\{[^}]*object-fit:\s*contain/);
  assert.doesNotMatch(globalStyles, /\.article-related-photo-card-image\s*\{[^}]*aspect-ratio:/);
  assert.match(globalStyles, /\.article-related-photo-card\s*\{[^}]*border-inline-start:\s*4px solid #b44939/);
  assert.match(globalStyles, /\.article-related-photo-card\s*\{[^}]*psipedia-banner-waves-light\.svg/);
  assert.match(globalStyles, /\.article-related-photo-card\s*\{[^}]*linear-gradient\(rgba\(247, 242, 233, \.6\), rgba\(247, 242, 233, \.6\)\)/);
  assert.doesNotMatch(globalStyles, /\.article-related-photo-card\s*\{[^}]*\bopacity\s*:/);
  assert.match(globalStyles, /\.article-related-photo-card-copy\s*\{[^}]*min-width:\s*0/);
  assert.match(globalStyles, /\.article-related-photo-card > a:focus-visible\s*\{[^}]*outline:\s*3px solid/);
  assert.match(styles, /\.article-related-photo-card > a:hover\)\s*\{[^}]*text-decoration:\s*none/);
});
test("in-body image zoom links stay free of prose underline styles", () => {
  assert.match(
    styles,
    /\.readingShell :global\(\.article-blocks a\[data-pswp-gallery-item\]\)[^{]*\{[^}]*text-decoration:\s*none;/s,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-blocks a\[data-pswp-gallery-item\]:hover\)\s*\{[^}]*text-decoration:\s*none;/s,
  );
  // Inline editorial links keep their underline; the override must stay scoped to zoom links.
  assert.match(
    styles,
    /\.readingShell :global\(\.article-blocks a\),\s*\.readingShell :global\(\.article-disclaimer a\) \{[^}]*text-decoration:\s*underline;/s,
  );
});
test("article header follows compact editorial hierarchy and aligns with the reading grid", () => {
  const kicker = indexOfOrFail(detail, "className={styles.kicker}", "category kicker is missing");
  const title = indexOfOrFail(detail, "<h1>{article.title}</h1>", "headline is missing");
  const excerpt = indexOfOrFail(
    detail,
    "<p className={styles.standfirst} data-article-standfirst>{article.excerpt}</p>",
    "perex is missing",
  );
  const meta = indexOfOrFail(
    detail,
    "className={styles.metaActions}",
    "metadata actions are missing",
  );
  const favorite = indexOfOrFail(
    detail,
    "<FavoriteButton slug={article.slug} />",
    "favorite is missing",
  );
  const compactShare = indexOfOrFail(
    detail,
    "url={canonical} compact",
    "compact header share is missing",
  );
  const figure = indexOfOrFail(detail, "className={styles.heroFigure}", "hero figure is missing");
  const articleBody = indexOfOrFail(
    detail,
    'className="article-prose" data-article-reading-end',
    "article body is missing",
  );
  assert.ok(
    kicker < title &&
      title < meta &&
      meta < favorite &&
      favorite < compactShare &&
      compactShare < figure &&
      figure < articleBody &&
      articleBody < excerpt,
  );
  assert.match(styles, /font-size:\s*clamp\(2rem,\s*3\.2vw,\s*2\.7rem\)/);
  assert.match(styles, /\.title h1\s*\{[^}]*max-width:\s*none/);
  assert.match(styles, /--article-layout-gap:\s*clamp\(20px,\s*2vw,\s*30px\)/);
  assert.match(styles, /\.heroGrid[\s\S]*max-width:\s*var\(--article-reading-width\)/);
  assert.match(styles, /\.title[\s\S]*max-width:\s*var\(--article-reading-width\)/);
  assert.match(styles, /\.heroFigure[\s\S]*max-width:\s*var\(--article-reading-width\)/);
  assert.match(styles, /\.modernArticle \.heroMedia[\s\S]*aspect-ratio:\s*16 \/ 9/);
});
test("desktop magazine layout widens the reading column and scrolls the sidebar naturally", () => {
  assert.match(styles, /--article-sidebar-width:\s*290px/);
  assert.match(styles, /\.readingShell \.standfirst\s*\{[^}]*margin:\s*0 0 var\(--ps-reading-paragraph-gap\)/);
  assert.doesNotMatch(detail, /<h1>\{article\.title\}<\/h1>\s*<p>\{article\.excerpt\}<\/p>/);
  assert.match(styles, /--article-reading-width:\s*min\(800px,\s*var\(--ps-reading-measure\)\)/);
  assert.match(
    styles,
    /grid-template-columns:\s*minmax\(0,\s*var\(--article-reading-width\)\)\s+minmax\(\s*220px,\s*var\(--article-sidebar-width\)\s*\)/,
  );
  assert.match(styles, /\.sidebarSticky\s*\{[^}]*position:\s*static/);
  assert.doesNotMatch(styles, /\.sidebarSticky\s*\{[^}]*position:\s*sticky/);
  assert.match(popularitySidebar, /String\(index \+ 1\)\.padStart\(2, "0"\)/);
  assert.match(popularityStyles, /\.rank[\s\S]*color:\s*var\(--brand-accent-strong/);
  assert.doesNotMatch(popularitySidebar, /dateIso|<time/);
});

test("ARTICLE-READING-WHITE-1 uses left-aligned prose and lifts the desktop discovery rail", () => {
  const layout = indexOfOrFail(detail, "data-article-layout", "shared article layout is missing");
  const mainColumn = indexOfOrFail(
    detail,
    "className={styles.articleMainColumn}",
    "article main column is missing",
  );
  const header = indexOfOrFail(
    detail,
    "data-article-reading-start",
    "article header reading marker is missing",
  );
  const body = indexOfOrFail(
    detail,
    'className="article-prose" data-article-reading-end',
    "article body is missing",
  );
  const sidebar = indexOfOrFail(
    detail,
    "data-article-discovery-sidebar",
    "discovery sidebar is missing",
  );
  assert.ok(layout < mainColumn && mainColumn < header && header < body && body < sidebar);

  assert.match(
    styles,
    /\.articleLayout[\s\S]*grid-template-columns:\s*minmax\(0,\s*var\(--article-reading-width\)\)\s+minmax\(\s*220px,\s*var\(--article-sidebar-width\)\s*\)/,
  );
  assert.match(styles, /\.sidebar[\s\S]*align-self:\s*stretch/);
  assert.match(styles, /\.sidebarSticky\s*\{[^}]*position:\s*static/);
  assert.doesNotMatch(styles, /\.sidebarSticky\s*\{[^}]*position:\s*sticky/);
  assert.match(
    styles,
    /\.readingShell :global\(\.article-intro p\)[\s\S]*text-align:\s*left[\s\S]*text-align-last:\s*auto[\s\S]*hyphens:\s*none/,
  );
  assert.match(styles, /\.readingShell :global\(\.article-block-text li\)/);
  assert.match(
    styles,
    /\.readingShell :global\(\.article-block-quote \.article-block-rich-content blockquote\)/,
  );
  assert.doesNotMatch(styles, /\.title h1[^{]*\{[^}]*text-align:\s*justify/s);
  assert.doesNotMatch(styles, /\.articleMeta[^{]*\{[^}]*text-align:\s*justify/s);
  assert.doesNotMatch(styles, /\.article-disclaimer\)[^{]*\{[^}]*text-align:\s*justify/s);
  assert.match(
    styles,
    /@media \(max-width: 1199px\)[\s\S]*\.articleLayout\s*\{[\s\S]*grid-template-columns:\s*minmax\(0,\s*var\(--article-reading-width\)\)/,
  );
});

test("ARTICLE-READING-WHITE-1 keeps compact sans-serif text and flush-left mobile paragraphs", () => {
  const mobileStyles = styles.slice(
    styles.indexOf("@media (max-width: 767px)"),
    styles.indexOf("@media (max-width: 420px)"),
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-prose\)[^{]*\{[^}]*font-family:\s*var\(--ps-reading-font\)/s,
  );
  assert.match(
    mobileStyles,
    /\.readingShell :global\(\.article-prose\)[^{]*\{[^}]*font-size:\s*var\(--ps-reading-size\);[^}]*line-height:\s*var\(--ps-reading-leading\)/s,
  );
  assert.match(
    mobileStyles,
    /\.readingShell :global\(\.article-prose \.article-intro\)[^{]*\{[^}]*font-size:\s*1em/s,
  );
  assert.match(
    mobileStyles,
    /\.readingShell :global\(\.article-intro p\)[\s\S]*\.readingShell :global\(\.article-block-text li\)[\s\S]*text-align:\s*left;\s*text-align-last:\s*auto;\s*-webkit-hyphens:\s*none;\s*hyphens:\s*none;/,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-intro p\)[\s\S]*text-align:\s*left;\s*text-align-last:\s*auto;\s*hyphens:\s*none;/,
  );
  assert.match(mobileStyles, /\.sidebar\s*\{\s*display:\s*none;/);
});

test("ARTICLE-ALIGNMENT-1 keeps the article axis without a progress strip", () => {
  assert.match(detail, /data-article-reading-start/);
  assert.match(detail, /data-article-reading-end/);
  assert.doesNotMatch(detail, /ArticleReadingProgress/);
  assert.doesNotMatch(styles, /\.readingProgress\s*\{/);
  assert.match(styles, /\.heroFigure[\s\S]*max-width:\s*var\(--article-reading-width\)/);
  assert.match(
    styles,
    /\.relatedInner[\s\S]*max-width:\s*calc\(\s*var\(--article-reading-width\) \+ var\(--article-layout-gap\) \+ var\(--article-sidebar-width\)\s*\)/,
  );
  assert.equal((detail.match(/<ArticleFeedback\b/g) ?? []).length, 1);
});

test("mobile article composition hides sidebar and keeps compact readable controls", () => {
  assert.match(styles, /@media \(max-width: 767px\)/);
  assert.match(styles, /@media \(max-width: 767px\)[\s\S]*\.sidebar\s*\{\s*display:\s*none/);
  assert.match(
    styles,
    /\.favoriteAction :global\(\.favorite-button\)[\s\S]*min-width:\s*44px[\s\S]*min-height:\s*44px/,
  );
  assert.match(
    styles,
    /@media \(max-width: 767px\)[\s\S]*font-size:\s*var\(--ps-reading-size\)[\s\S]*line-height:\s*var\(--ps-reading-leading\)/,
  );
  assert.match(styles, /font-size:\s*clamp\(1\.65rem,\s*6\.8vw,\s*1\.95rem\)/);
  assert.match(styles, /article-block-sources\)[^{]*\{[^}]*font-size:\s*0\.9rem/s);
  assert.match(shareStyles, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(shareStyles, /min-height:\s*var\(--ps-control-min-height,\s*44px\)/);
  assert.match(styles, /\.article-block-table-wrap\)[^{]*\{[^}]*overflow-x:\s*auto/s);
  assert.match(
    styles,
    /\.article-block-image--wide\)[^{]*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*margin-inline:\s*0/s,
  );
  assert.doesNotMatch(styles, /width:\s*calc\(100vw \+/);
});
test("article without hero image skips hero media instead of reserving a large placeholder", () => {
  assert.match(detail, /\{article\.image \? \(\s*<figure className=\{styles\.heroFigure\}>/s);
  assert.doesNotMatch(detail, /article-hero-placeholder/);
  assert.doesNotMatch(detail, /PawMark/);
});

test("article with no safe related candidate renders no automatic mid card", () => {
  assert.match(
    selection,
    /return candidates\.find\(\(candidate\) => sameArticleTopic\(article, candidate\)\) \?\? null/,
  );
  assert.doesNotMatch(detail, /aria-label="Súvisiaci článok"/);
  assert.match(detail, /\{relatedItems\.length > 0 \? \(/);
});
test("end recommendations use three unique items and the requested editorial heading", () => {
  assert.match(selection, /slice\(0, Math\.max\(0, limit\)\)/);
  assert.match(magazine, /selectEndRelated\(article, endCandidates, midRelated, 3\)/);
  assert.match(
    detail,
    /items\.findIndex\(\(candidate\) => candidate\.slug === item\.slug\) === index/,
  );
  assert.match(
    detail,
    /<PublicHeading as="h2" role="section">\s*Ďalšie články\s*<\/PublicHeading>/,
  );
  assert.match(detail, /<PublicContentList\s+label="Ďalšie články k téme"/);
});

test("ARTICLE-READING-UX-2 preserves tracker, compact feedback, sticky-header and back-to-top contracts", () => {
  assert.doesNotMatch(detail, /from [^\n]*article-read-tracker/);
  assert.match(detail, /<ArticleFeedback[^>]+articleSlug=\{article\.slug\} \/>/);
  assert.doesNotMatch(feedbackComponent, /🐾|👍|👎/);
  assert.match(feedbackComponent, />\s*Áno\s*<\/button>/);
  assert.match(feedbackComponent, />\s*Nie\s*<\/button>/);
  assert.match(
    styles,
    /\.article-feedback\)[^{]*\{[^}]*border-left:\s*1px solid var\(--ps-border-soft\);[^}]*border-radius:\s*var\(--ps-radius-card\)/,
  );
  assert.match(shareStyles, /var\(--brand-accent-strong/);

  const mobileUtility = indexOfOrFail(
    siteHeader,
    "data-mobile-name-day",
    "mobile name-day strip is missing",
  );
  const stickyHeader = indexOfOrFail(
    siteHeader,
    '<header className="site-header" ref={headerRef}>',
    "sticky header is missing",
  );
  assert.ok(
    mobileUtility < stickyHeader,
    "mobile utility strip must scroll away before the sticky header",
  );
  assert.match(
    siteHeaderStyles,
    /@media \(max-width: 620px\)[\s\S]*\.masthead\s*\{[\s\S]*min-height:\s*60px/,
  );

  assert.match(
    backToTopStyles,
    /@media \(max-width: 760px\)[\s\S]*min-width:\s*44px[\s\S]*min-height:\s*44px/,
  );
  assert.match(backToTopStyles, /env\(safe-area-inset-right\)/);
  assert.match(backToTopStyles, /env\(safe-area-inset-bottom\)/);
});

test("save and share remain available in header and at article end", () => {
  assert.match(detail, /<FavoriteButton slug=\{article\.slug\} \/>/);
  assert.match(
    detail,
    /<ShareButton title=\{article\.title\} label=\{shareLabel\} url=\{canonical\} compact \/>/,
  );
  assert.match(detail, /id="zdielat-clanok"/);
  assert.match(shareComponent, /compact\?: boolean/);
  assert.match(shareComponent, /supportsNativeShare \? nativeShare : copyLink/);
  assert.match(shareComponent, /facebook\.com\/sharer\/sharer\.php/);
  assert.match(shareComponent, /wa\.me/);
  assert.match(shareComponent, /navigator\.clipboard\.writeText/);
});

test("TOC stays deterministic, H2-only, collapsible and accessible with anchor links", () => {
  assert.match(detail, /articleBlockHeadings\(contentBlocks\)/);
  assert.match(
    detail,
    /const tocHeadings = headings\.filter\(\(heading\) => heading\.level === 2\)/,
  );
  assert.match(detail, /const showTableOfContents = tocHeadings\.length >= 3/);
  assert.match(detail, /tocHeadings\.map/);
  assert.doesNotMatch(detail, /tocHeadings\.slice/);
  assert.doesNotMatch(detail, /readMinutes|article\.readTime/);
  assert.match(detail, /<details className=\{styles\.toc\}>/);
  assert.match(detail, /<summary className=\{styles\.tocTitle\}>Obsah článku<\/summary>/);
  assert.match(detail, /<nav aria-label="Obsah článku">/);
  assert.doesNotMatch(detail, /<details className=\{styles\.toc\} open/);
  assert.match(detail, /className=\{styles\.tocTitle\}/);
  assert.match(blocks, /const headingIds = new Map\(\s*articleBlockHeadings\(blocks\)/);
  assert.match(blocks, /<h2\s+id=\{headingIds\.get\(block\.id\)\}/);
  assert.match(styles, /scroll-margin-top:\s*calc\(var\(--psipedia-sticky-header-height,/);
  assert.match(styles, /\.tocTitle\s*\{/);
  assert.match(styles, /\.toc\[open\] > \.tocTitle::after/);
  assert.match(styles, /\.tocTitle:focus-visible/);
});

test("article schema and metadata preserve canonical, dates, author and image semantics", () => {
  assert.match(detail, /"@type": section === "novinky" \? "NewsArticle" : "Article"/);
  assert.match(detail, /datePublished: article\.dateIso/);
  assert.match(detail, /articleMetadataModifiedDate\(article\.dateIso, article\.updatedDateIso\)/);
  assert.equal((detail.match(/dateModified: metadataModifiedDate/g) || []).length, 2);
  assert.match(detail, /author: articleAuthorJsonLd\(authorName\)/);
  assert.match(detail, /mainEntityOfPage:/);
  assert.match(detail, /image: image \? \[image\] : undefined/);
  assert.match(articleSeo, /canonical = seo\?\.canonicalUrl \|\| articleHref\(article\)/);
  assert.match(articleSeo, /publishedTime: article\.dateIso/);
  assert.match(articleSeo, /modifiedTime: articleMetadataModifiedDate\(article\.dateIso, article\.updatedDateIso\)/);
  assert.match(articleSeo, /authors: \[article\.author\]/);
});

test("hero image accessibility metadata remains separate from visible caption and credit", () => {
  assert.match(detail, /article\.imageAlt \|\| article\.title/);
  assert.match(detail, /const showImageMeta = Boolean\(\s*article\.image/);
  assert.match(detail, /<figcaption className=\{styles\.heroImageMeta\}>/);
  assert.match(detail, /article\.imageCaption/);
  assert.match(detail, /article\.imageCredit/);
  assert.match(detail, /safeExternalImageCreditUrl\(article\.imageCreditUrl\)/);
  assert.match(detail, /target="_blank" rel="noopener noreferrer"/);
});

test("canonical author presentation keeps a safe legacy fallback without redundant role copy", () => {
  assert.match(detail, /authorProfile\?\.displayName \|\| article\.author/);
  assert.match(detail, /authorProfile\?\.avatarUrl/);
  assert.match(detail, /const authorRole = authorProfile\?\.role\?\.trim\(\)/);
  assert.match(
    detail,
    /authorName\.toLocaleLowerCase\("sk"\)\.includes\(authorRole\.toLocaleLowerCase\("sk"\)\)/,
  );
  assert.match(articleStore, /export async function getPublishedArticleAuthorProfile/);
  assert.match(articleStore, /getEditorialAuthorProfile\(database, authorProfileId, true\)/);
});

test("Novinky still uses the complete published reader and existing taxonomy", () => {
  const newsHub = readFileSync("components/news-hub.tsx", "utf8");
  assert.match(articleStore, /export async function getAllPublishedArticleSummaries/);
  assert.match(newsHub, /newsCategories\.map/);
  assert.match(newsHub, /newsArticles\.map/);
  assert.match(newsHub, /<PublicContentList/);
});

test("ARTICLE-CARDS-1 variants use one media/metadata renderer without invented metadata", () => {
  const renderer = readFileSync("components/public-visual-system/public-article-card.tsx", "utf8");
  const presentation = readFileSync("lib/article-card-presentation.ts", "utf8");
  assert.match(articleCard, /PublicArticleCard/);
  assert.match(articleListItem, /variant="row"/);
  assert.match(renderer, /"featured" \| "grid" \| "row"/);
  assert.match(renderer, /function ArticleMedia/);
  assert.match(renderer, /function ArticleMeta/);
  assert.match(presentation, /article.date\?\.trim\(\)/);
  assert.match(renderer, /<time dateTime=\{dateTime\}/);
  for (const source of [renderer, articleCard, articleListItem, homeEditorial]) {
    assert.doesNotMatch(source, /readTime|čas čítania|min čítania/i);
    assert.doesNotMatch(source, /\bOverené\b|\bPreverené\b/);
  }
});

test("ARTICLE-CARDS-1 reserves media geometry and keeps long titles unclamped", () => {
  const start = globalStyles.indexOf(
    "/* ARTICLE-CARDS-1: shared editorial cards and responsive article grids */",
  );
  assert.ok(start >= 0, "ARTICLE-CARDS-1 global style contract is missing");
  const cardStyles = globalStyles.slice(start);
  assert.match(cardStyles, /\.article-card-media\s*\{[\s\S]*?aspect-ratio:\s*3 \/ 2/);
  assert.match(
    cardStyles,
    /\.article-card--featured \.article-card-media\s*\{[\s\S]*?aspect-ratio:\s*16 \/ 9/,
  );
  assert.match(cardStyles, /\.article-card-media img[\s\S]*?object-fit:\s*cover/);
  assert.match(cardStyles, /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(cardStyles, /\.article-card-title[\s\S]{0,500}-webkit-line-clamp/);
  assert.match(
    readFileSync("components/public-visual-system/public-article-card.tsx", "utf8"),
    /loading=\{imagePriority \? "eager" : "lazy"\}/,
  );
  assert.match(
    readFileSync("components/public-visual-system/public-article-card.tsx", "utf8"),
    /fetchPriority=\{imagePriority \? "high" : "auto"\}/,
  );
  assert.match(publicVisualStyles, /\.articleListMedia img\s*\{[^}]*aspect-ratio:\s*4 \/ 3/s);
});

test("ARTICLE-CARDS-1 homepage and unified search consume the same article family", () => {
  assert.match(homeEditorial, /<ArticleCard article=\{lead\} variant="featured"/);
  assert.match(homeEditorial, /<ArticleCard article=\{article\} variant="compact"/);
  assert.doesNotMatch(homeEditorial, /home-latest-lead-link|home-latest-thumb|home-latest-copy/);
  assert.match(searchPage, /result\.items\.map\(\(item\) =>/);
  assert.match(searchPage, /<PublicArticleListItem/);
  assert.match(searchPage, /dateTime=\{item.publishedAt \|\| undefined\}/);
  assert.doesNotMatch(searchStyles, /\.articleCopy\b|\.articleImage\b/);
});

test("ARTICLE-READING-WHITE-1 scopes a high-contrast reading surface to article pages", () => {
  assert.match(styles, /\.modernArticle\s*\{[^}]*background:\s*var\(--cream\);/s);
  assert.match(styles, /--article-reading-width:\s*min\(800px,\s*var\(--ps-reading-measure\)\)/);
  assert.match(
    styles,
    /\.readingShell :global\(\.article-prose\)\s*\{[^}]*color:\s*var\(--ps-reading-color\);[^}]*font-size:\s*var\(--ps-reading-size\);[^}]*line-height:\s*var\(--ps-reading-leading\);/s,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-prose \.article-intro\)\s*\{[^}]*color:\s*inherit;[^}]*font-size:\s*1em;/s,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-blocks h2\)\s*\{[^}]*font-size:\s*var\(--ps-detail-heading-size\);/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 767px\)[\s\S]*\.readingShell :global\(\.article-blocks h2\)\s*\{[^}]*font-size:\s*clamp\(1\.5rem,\s*5\.8vw,\s*1\.65rem\);/s,
  );
});

test("ARTICLE-READING-EDITORIAL-2 keeps original editor blocks and makes two-column mobile tables readable", () => {
  assert.match(blocks, /data-columns=\{block\.headers\.length\}/);
  assert.match(
    styles,
    /article-block-table-wrap\[data-columns="2"\] table\)[^{]*\{[^}]*min-width:\s*0;[^}]*table-layout:\s*fixed;/s,
  );
  assert.match(
    styles,
    /article-block-table-wrap\[data-columns="2"\] td:first-child\)[^{]*\{[^}]*font-weight:\s*700;/s,
  );
  assert.match(styles, /article-block-callout--warning\)[^{]*\{[^}]*background:\s*#fcebdc;/s);
  assert.match(
    styles,
    /article-blocks h2\),[\s\S]*article-blocks h3\)[^{]*\{[^}]*font-family:\s*var\(--ps-font-heading\)/,
  );
  assert.doesNotMatch(detail, /autoGeneratedReadingCards|newArticleWidgets/);
});

test("ARTICLE-READING-COMPACT-3 reduces only prose and paragraph spacing without changing editorial blocks", () => {
  assert.match(
    styles,
    /\.readingShell :global\(\.article-block-text\)\s*\{\s*gap:\s*var\(--ps-reading-paragraph-gap\);/,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-prose \.article-intro\)\s*\{[^}]*gap:\s*var\(--ps-reading-paragraph-gap\);[^}]*margin-bottom:\s*var\(--ps-reading-paragraph-gap\);[^}]*line-height:\s*var\(--ps-reading-leading\);/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 767px\)[\s\S]*\.readingShell :global\(\.article-prose \.article-intro\)\s*\{[^}]*margin-bottom:\s*var\(--ps-reading-paragraph-gap\);[^}]*line-height:\s*var\(--ps-reading-leading\);/s,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-block-callout--warning\)\s*\{[^}]*background:\s*#fcebdc;/s,
  );
  assert.match(
    styles,
    /\.readingShell :global\(\.article-block-table-wrap\[data-columns="2"\] table\)\s*\{[^}]*table-layout:\s*fixed;/s,
  );
});

test("ARTICLE-READING-PEREX-4 keeps perex typography with aligned mobile prose", () => {
  const scopedText = styles.slice(
    styles.indexOf("/* Use the perex's calm typeface"),
    styles.indexOf(".readingShell :global(.takeaway-box)"),
  );
  assert.match(scopedText, /\.article-intro > p\)/);
  assert.match(scopedText, /\.article-block-text > p\)/);
  assert.match(scopedText, /\.article-blocks > ul\)/);
  assert.match(scopedText, /color:\s*var\(--ps-reading-color\);/);
  assert.match(
    scopedText,
    /font-family:\s*var\(--ps-reading-font\);/,
  );
  assert.doesNotMatch(
    scopedText,
    /\.article-block-callout|\.article-block-table-wrap|\.article-blocks h2/,
  );
  const mobile = styles.slice(
    styles.indexOf("@media (max-width: 767px)"),
    styles.indexOf("@media (max-width: 420px)"),
  );
  assert.match(mobile, /\.article-block-text > p\)[\s\S]*margin-inline:\s*0;/);
  assert.doesNotMatch(
    mobile.slice(
      mobile.indexOf("/* The canonical mobile shell"),
      mobile.indexOf("/* Editorial paragraphs remain"),
    ),
    /\.article-block-callout|\.article-block-table-wrap|\.article-blocks h2/,
  );
});

test("PUBLIC-MOBILE-GUTTER-1 keeps titles and prose aligned with the homepage mobile axis", () => {
  const designSystem = readFileSync("app/design-system.css", "utf8");
  const mobile = styles.slice(
    styles.indexOf("@media (max-width: 767px)"),
    styles.indexOf("@media (max-width: 420px)"),
  );
  assert.match(
    designSystem,
    /\.public-shell\s*\{[^}]*max\(12px, env\(safe-area-inset-left, 0px\)\)[^}]*max\(12px, env\(safe-area-inset-right, 0px\)\)/s,
  );
  assert.match(mobile, /\.articleLayout\s*\{[^}]*padding-inline:\s*0;/s);
  assert.match(mobile, /\.article-intro > p\)[\s\S]*?margin-inline:\s*0;/);
  assert.match(mobile, /\.readingShell :global\(\.article-blocks\)\s*\{\s*gap:\s*var\(--ps-reading-paragraph-gap\);/);
  assert.match(mobile, /\.readingShell :global\(\.article-block-text\)\s*\{\s*gap:\s*var\(--ps-reading-paragraph-gap\);/);
  assert.match(
    mobile,
    /\.article-blocks h2\)\s*\{[^}]*margin-top:\s*0\.38em;[^}]*margin-bottom:\s*0;/s,
  );
  assert.match(styles, /color:\s*var\(--ps-reading-color\);/);
  assert.doesNotMatch(mobile, /margin-inline:\s*-8px;/);
});

test("editorial callouts and tables retain subtle contrast and existing geometry", () => {
  assert.match(styles, /article-block-callout--warning\)[^{]*\{[^}]*border: 1px solid #ead1b8;[^}]*background: #fcebdc;/s);
  assert.match(styles, /article-block-callout--tip\)[^{]*\{[^}]*background: #eaf3ec;/s);
  const globalStyles = readFileSync("app/globals.css", "utf8");
  assert.match(globalStyles, /\.article-block-table-wrap th\s*\{[^}]*background: #e1ebe3;/s);
  assert.match(globalStyles, /\.article-block-table-wrap tbody tr:nth-child\(even\)/);
});

test("shared compact article titles are five percent larger at each breakpoint", () => {
  const base = readFileSync("components/public-visual-system/public-visual-system.module.css", "utf8");
  const card = readFileSync("components/public-visual-system/public-article-card.module.css", "utf8");
  const section = readFileSync("components/editorial-section.module.css", "utf8");
  assert.match(base, /\.articleListTitle\s*\{[^}]*font-size: clamp\(1\.05rem, 1\.5225vw, 1\.26rem\)/s);
  assert.match(card, /\.row \[data-article-title\]\s*\{[^}]*font-size: 1\.155rem;/s);
  assert.match(card, /\.row\.stacked \[data-article-title\]\s*\{[^}]*font-size: clamp\(1\.2075rem, 1\.575vw, 1\.47rem\)/s);
  assert.match(section, /\.featuredContentList > :first-child \[data-article-title\]\s*\{[^}]*font-size: clamp\(1\.239rem, 2\.1vw, 1\.6275rem\)/s);
});

test("article row thumbnails remove title-only repetition but preserve descriptive editorial alt", async () => {
  const { articleRowThumbnailAlt } = await import("../lib/article-thumbnail-alt.ts");
  const title = "Dvojmesačná Leila hľadá domov";
  assert.equal(articleRowThumbnailAlt(`Ilustračná fotografia k článku: ${title}`, title), "");
  assert.equal(articleRowThumbnailAlt(title.toUpperCase(), title), "");
  assert.equal(articleRowThumbnailAlt("Ilustračná fotografia k článku", title), "");
  assert.equal(articleRowThumbnailAlt("  ", title), "");
  const descriptive = "Dve svetlohnedé šteniatka za pletivom v útulku";
  assert.equal(articleRowThumbnailAlt(descriptive, title), descriptive);
  const contextual = `${title} – fenka leží vo voliére`;
  assert.equal(articleRowThumbnailAlt(contextual, title), contextual);
});
