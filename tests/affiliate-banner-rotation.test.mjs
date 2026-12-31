import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { planArticleAffiliateSlots } from "../lib/article-affiliate-slots.ts";
import {
  AFFILIATE_BANNER_PARTNERS,
  AFFILIATE_BANNER_ORIGINAL_CREATIVES,
  getAvailableAffiliateOriginalBanners,
  getAffiliateBannerCandidates,
  canShowGlobalAffiliateBanner,
  canShowPublicPageExtraAffiliate,
  nextAffiliateRotation,
  initialAffiliateBannerIndex,
} from "../lib/affiliate-banner-rotation.ts";

const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("merchant rotation covers all four approved advertisers without skipping", () => {
  assert.deepEqual(AFFILIATE_BANNER_PARTNERS.map((partner) => partner.id), ["zoohit", "abc-zoo", "fera", "dobra-miska"]);
  let value = null;
  const sequence = [];
  for (let i = 0; i < 12; i++) {
    const rotated = nextAffiliateRotation(value);
    sequence.push(AFFILIATE_BANNER_PARTNERS[rotated.selected].id);
    value = rotated.next;
  }
  assert.deepEqual(sequence, Array.from({ length: 3 }, () => ["zoohit", "abc-zoo", "fera", "dobra-miska"]).flat());
});

test("merchant links use the owner's actual Dognet tracking channel", () => {
  for (const partner of AFFILIATE_BANNER_PARTNERS) {
    const url = new URL(partner.href);
    assert.equal(url.hostname, "go.dognet.com");
    assert.equal(url.searchParams.get("chid"), "PW4rE4bS");
    assert.equal(new URL(url.searchParams.get("url")).protocol, "https:");
  }
});

test("global ad is on every public and partner page but not admin or API routes", () => {
  for (const path of [
    "/", "/plemena", "/plemena/labradorsky-retriever",
    "/adresar", "/adresar/veterinari/example", "/podujatia",
    "/pomoc-psom", "/novinky", "/zdravie", "/steniatka",
    "/recenzie", "/clanky", "/kontakt", "/mapa",
    "/partner", "/partner/spravy", "/partner/profily/novy",
    "/recenzia/napisat", "/recenzia/prihlasenie",
    "/recenzie/eshopy/test/hodnotit",
    "/adresar/veterinari/test/upravit",
    "/novinky/poslat-tip", "/overenie-profilu/test",
    "/cookies", "/sukromie", "/pravne-informacie",
    "/podmienky-pouzivania", "/partner/", "/admin-like",
  ]) assert.equal(canShowGlobalAffiliateBanner(path), true, path);

  for (const path of ["/admin", "/admin/clanky", "/admin/", "/api", "/api/partner", "//other", "", null, undefined]) {
    assert.equal(canShowGlobalAffiliateBanner(path), false, String(path));
  }
});

test("ads have fixed mobile/desktop geometry, label and sponsored link", () => {
  const component = source("components/affiliate-rotating-banner.tsx");
  const css = source("components/affiliate-rotating-banner.module.css");
  assert.match(component, /Reklama · affiliate/);
  assert.doesNotMatch(component, /<aside\b|role="complementary"/);
  assert.match(component, /aria-label=\{`Reklama \$\{selected\.name\}/);
  assert.match(component, /nofollow sponsored noopener noreferrer/);
  assert.doesNotMatch(component, /sessionStorage|localStorage|setInterval/);
  assert.match(component, /nextAffiliateRotation/);
  assert.match(css, /\.horizontal\s*\{\s*--affiliate-max-creative-height: 100px/);
  assert.match(css, /aspect-ratio: var\(--affiliate-creative-ratio\)/);
  assert.match(css, /max-width: 767px/);
  assert.match(component, /nextBannerIndexBySlot/);
  assert.match(component, /<img[\s\S]*src=\{original\.src\}/);
  assert.doesNotMatch(component, /styles\.message|styles\.shop|styles\.title|styles\.description|styles\.cta/);
  assert.match(source("app/layout.tsx"), /<SitewideAffiliateBanner\s*\/>/);
  assert.match(source("app/page.tsx"), /<AffiliateRotatingBanner placement="horizontal"\s*\/>/);
  assert.match(source("components/article-detail.tsx"), /<AffiliateRotatingBanner placement="sidebar"\s*\/>/);
});

test("only original Dognet images appear in compatible placements", () => {
  const horizontal = getAvailableAffiliateOriginalBanners("horizontal");
  const mobile = getAvailableAffiliateOriginalBanners("mobile");
  const sidebar = getAvailableAffiliateOriginalBanners("sidebar");

  assert.deepEqual(horizontal.map((item) => item.id), ["zoohit", "fera", "dobra-miska", "zoohit", "fera", "dobra-miska", "zoohit", "fera"]);
  assert.deepEqual(mobile.map((item) => item.id), ["zoohit", "abc-zoo", "fera", "dobra-miska", "fera"]);
  assert.deepEqual(sidebar.map((item) => item.id), ["zoohit", "abc-zoo", "fera", "dobra-miska", "zoohit", "abc-zoo", "fera", "zoohit"]);
  assert.ok(horizontal.every(({ creative }) => creative.width > creative.height));
  assert.ok(mobile.every(({ creative }) => creative.width === creative.height));
  assert.ok(sidebar.every(({ creative }) => creative.width <= creative.height * 1.25 && creative.height <= creative.width * 1.5));
  assert.equal(new Set([...horizontal, ...mobile, ...sidebar].map(({ creative }) => creative.src)).size, 16);
  assert.ok(sidebar.some(({ creative }) => creative.width === 1080 && creative.height === 1350));

  for (const item of [...horizontal, ...mobile, ...sidebar]) {
    const url = new URL(item.creative.src);
    assert.ok(
      url.hostname === "api.app.dognet.com" || url.hostname === "visibility.postaffiliatepro.com",
      "original image must originate from an existing Dognet creative host",
    );
    assert.ok(item.creative.width > 0);
    assert.ok(item.creative.height > 0);
  }
  assert.deepEqual(nextAffiliateRotation(0, 1), { selected: 0, next: 0 });
  assert.deepEqual(nextAffiliateRotation(0, 3), { selected: 0, next: 1 });
  assert.deepEqual(nextAffiliateRotation(2, 3), { selected: 2, next: 0 });
});

test("mobile uses square originals and sidebar uses compact portrait or square originals", () => {
  const component = source("components/affiliate-rotating-banner.tsx");
  const css = source("components/affiliate-rotating-banner.module.css");
  assert.match(component, /matchMedia/);
  assert.match(component, /"mobile"/);
  assert.match(component, /"horizontal"/);
  assert.doesNotMatch(component, /"adaptive"/);
  assert.match(component, /referrerPolicy="no-referrer"/);
  assert.match(component, /getAvailableAffiliateOriginalBanners\(format\)/);
  assert.match(css, /--affiliate-max-creative-height: 260px/);
  assert.match(css, /\.horizontal\[data-affiliate-compact\]\s*\{\s*--affiliate-max-creative-height: 200px/);
  assert.match(css, /object-fit: contain/);
  assert.doesNotMatch(component, /styles\.message|styles\.shop|styles\.title|styles\.description|styles\.cta/);
});

test("single-column article places Zverolinka first and moves the original baseline affiliate lower", () => {
  const article = source("components/article-detail.tsx");
  const articleCSS = source("components/article-detail.module.css");
  const footerCSS = source("components/sitewide-affiliate-banner.module.css");
  const intro = article.indexOf('keyPrefix="article-intro"');
  const zverolinka = article.indexOf('<ZverolinkaBanner placement="article" />');
  const takeaway = article.indexOf('showTakeaway ? (');
  const feedback = article.indexOf('<ArticleFeedback ');
  const inline = article.indexOf('data-article-mobile-affiliate-banner');
  assert.ok(intro !== -1 && zverolinka > intro && zverolinka < takeaway);
  assert.ok(feedback > takeaway && inline > feedback);
  assert.equal(article.match(/data-article-mobile-affiliate-banner/g)?.length, 1);
  assert.match(article, /data-article-mobile-affiliate-banner>[\s\S]*?<AffiliateRotatingBanner placement="horizontal" compact\s*\/>/);
  assert.match(articleCSS, /\.mobileAffiliateBanner\s*\{\s*display:\s*none;/);
  assert.match(articleCSS, /@media\s*\(max-width:\s*1199px\)[\s\S]*?\.mobileAffiliateBanner\s*\{\s*display:\s*block;/);
  assert.match(footerCSS, /@media\s*\(max-width:\s*1199px\)[\s\S]*?body:has\(\[data-article-layout\] \[data-article-mobile-affiliate-banner\] \[data-affiliate-rotating-banner\]\)/);
  assert.match(footerCSS, /display:\s*none;/);
  assert.match(article, /<AffiliateRotatingBanner placement="sidebar"\s*\/>/);
});

test("mapped directory and event details allow only original Dognet image hosts", () => {
  const worker = source("worker/index.ts");
  const imgSrcPolicy = worker.match(/"img-src 'self'[^"]+"/)?.[0] ?? "";
  assert.match(imgSrcPolicy, /https:\/\/api\.app\.dognet\.com/);
  assert.match(imgSrcPolicy, /https:\/\/visibility\.postaffiliatepro\.com/);
  assert.doesNotMatch(imgSrcPolicy, /(?:^|\s)\*(?:\s|$)/);
  assert.match(worker, /if \(isGoogleMapsPublicRoute\(url\.pathname\)\)/);
  assert.match(worker, /\^\\\/adresar/);
  assert.match(worker, /\^\\\/podujatia/);
});

test("an unavailable external artwork never leaves a blank affiliate label", () => {
  const component = source("components/affiliate-rotating-banner.tsx");
  const css = source("components/affiliate-rotating-banner.module.css");
  assert.match(component, /if \(!selected \|\| !original\) return null/);
  assert.match(component, /!failedSources\.includes\(creative\.src\)/);
  assert.match(component, /onLoad=\{\(\) => setLoadedImage\(\{ key: selectionKey, src: original\.src \}\)\}/);
  assert.match(component, /onError=\{\(\) =>\s*setFailedImages/);
  assert.match(component, /styles\.pending/);
  assert.match(css, /\.pending\s*\{\s*visibility:\s*hidden;/);
  assert.doesNotMatch(component, /styles\.placeholder/);
});

test("sitewide fallback uses a separate rotation offset and yields to contextual article ads", () => {
  const sitewide = source("components/sitewide-affiliate-banner.tsx");
  const css = source("components/sitewide-affiliate-banner.module.css");
  assert.match(sitewide, /<AffiliateRotatingBanner placement="horizontal" sitewide rotationSlot=\{extraAllowed \? 2 : 0\}\s*\/>/);
  assert.match(sitewide, /canShowGlobalAffiliateBanner\(pathname\)/);
  assert.match(css, /\[data-affiliate-rotating-banner="sidebar"\]/);
  assert.match(css, /:not\(\[data-sitewide-affiliate-banner\] \*\)/);
});

test("every placement can retry each compatible creative exactly once", () => {
  for (const format of ["mobile", "horizontal", "sidebar"]) {
    const primary = getAvailableAffiliateOriginalBanners(format);
    for (let index = 0; index < primary.length; index++) {
      const candidates = getAffiliateBannerCandidates(format, index);
      assert.equal(candidates[0].creative.src, primary[index].creative.src);
      assert.equal(candidates.length, primary.length);
      assert.deepEqual(new Set(candidates.map((item) => item.creative.src)), new Set(primary.map((item) => item.creative.src)));
      assert.equal(new Set(candidates.map((item) => item.creative.src)).size, primary.length);
    }
  }
});

test("all public and partner page templates inherit the root banner policy", () => {
  const app = new URL("../app/", import.meta.url);
  const pages = readdirSync(app, { recursive: true }).filter((path) => /(?:^|[/\\\\])page\.tsx$/.test(path));
  assert.ok(pages.length > 100);
  for (const page of pages) {
    const normalized = page.replace(/\\\\/g, "/");
    const route = "/" + normalized.replace(/(?:^|\/)page\.tsx$/, "").replace(/\[[^\]]+\]/g, "example");
    // Authorization is a private capability page, not an advertising surface.
    const privatePage = normalized.startsWith("admin/") || normalized.startsWith("autorizacia/");
    assert.equal(canShowGlobalAffiliateBanner(route), !privatePage, normalized);
  }
});

test("empty slots collapse and stacked article layouts never show portrait sidebar ads", () => {
  const footer = source("components/sitewide-affiliate-banner.module.css");
  const article = source("components/article-detail.module.css");
  assert.match(footer, /\.wrapper:not\(:has\(:global\(\[data-affiliate-rotating-banner\]\)\)\)\s*\{\s*display:\s*none;/);
  assert.match(footer, /@media \(min-width: 1200px\)/);
  assert.match(article, /@media \(max-width: 1199px\)[\s\S]*?\.sidebar :global\(\[data-affiliate-rotating-banner="sidebar"\]\)\s*\{\s*display:\s*none;/);
  assert.match(article, /\.mobileAffiliateBanner:has\(:global\(\[data-affiliate-rotating-banner\]\)\)/);
});

test("sidebar ads follow existing panel content; no external advertising rail", () => {
  const article = source("components/article-detail.tsx");
  const home = source("app/page.tsx");
  const directory = source("components/directory-page.tsx");
  const calendar = source("components/event-calendar.tsx");
  const sitewide = source("components/sitewide-affiliate-banner.tsx");
  const css = source("components/affiliate-rotating-banner.module.css");
  const railCSS = source("components/sitewide-affiliate-banner.module.css");
  const detail = source("components/detail-primitives/detail-primitives.tsx");
  assert.match(article, /className=\{styles\.sidebarSticky\}>[\s\S]*?<ArticlePopularitySidebar[\s\S]*?<AffiliateRotatingBanner placement="sidebar"\s*\/>\s*<\/div>/);
  assert.match(home, /<\/HomeMagazineSidebar>\s*<AffiliateRotatingBanner placement="sidebar"\s*\/>/);
  assert.match(source("app/home-v2.module.css"), /\.home-magazine-side\)\s*\{\s*display: flex;\s*flex-direction: column;/);
  assert.match(directory, /data-directory-popular-content[\s\S]*?<AffiliateRotatingBanner placement="sidebar"\s*\/>\s*<\/aside>/);
  assert.match(calendar, /<div data-events-popularity>\{sidebar\}<\/div>\s*<AffiliateRotatingBanner placement="sidebar"\s*\/>/);
  assert.match(detail, /\{aside\}\s*<AffiliateRotatingBanner placement="sidebar"\s*\/>/);
  assert.match(source("app/plemena/page.tsx"), /<\/UnifiedSectionHeroShell>\s*<AffiliateRotatingBanner placement="horizontal"\s*\/>/);
  assert.doesNotMatch(sitewide, /data-sitewide-affiliate-rail|placement="sidebar"/);
  assert.doesNotMatch(railCSS, /position:\s*absolute|\.rail\s*\{/);
  assert.match(css, /@media \(max-width: 1199px\)\s*\{\s*\.sidebar\s*\{\s*display: none;/);
  assert.match(css, /\.sidebar\s*\{\s*--affiliate-max-creative-height: 320px/);
  assert.match(source("components/events-page.tsx"), /data-affiliate-stacked-fallback>\s*<AffiliateRotatingBanner placement="horizontal"\s*\/>/);
  assert.doesNotMatch(source("components/affiliate-rotating-banner.tsx"), /Math\.random/);
});


test("fresh page loads are spread across days without persistent state", () => {
  const count = getAvailableAffiliateOriginalBanners("horizontal").length;
  const overDays = Array.from({ length: count }, (_, day) => initialAffiliateBannerIndex("/clanky", count, 21000 + day));
  assert.equal(new Set(overDays).size, count);
  const routes = ["/clanky", "/plemena", "/recenzie", "/podujatia", "/steniatka"];
  assert.ok(new Set(routes.map((path) => initialAffiliateBannerIndex(path, count, 21000))).size > 1);
  assert.equal(initialAffiliateBannerIndex("/clanky", 0, 21000), 0);
  assert.ok(initialAffiliateBannerIndex("/clanky", count, -1) >= 0);
  assert.match(source("components/affiliate-rotating-banner.tsx"), /initialAffiliateBannerIndex\(pathname, banners\.length/);
});

function prose(id, words) {
  return { id, type: "text", content: Array(words).fill("slovo").join(" ") };
}

test("article affiliate slots scale to four total, with at least 300 words per stretch", () => {
  const segments = Array.from({ length: 10 }, (_, i) => prose(String(i), 300));
  assert.deepEqual(planArticleAffiliateSlots([]), []);
  assert.deepEqual(planArticleAffiliateSlots([segments[0], prose("short", 299)]), []);
  assert.deepEqual(planArticleAffiliateSlots(segments.slice(0, 2)), [{ blockIndex: 0, paragraphIndex: 0 }]);
  assert.equal(planArticleAffiliateSlots(segments.slice(0, 3)).length, 2);
  assert.deepEqual(planArticleAffiliateSlots(segments), [0, 1, 2].map(blockIndex => ({ blockIndex, paragraphIndex: 0 })));
});

test("article affiliate slots work inside a single formatted text document but not inside a paragraph", () => {
  const paragraph = () => ({ type: "paragraph", content: [{ type: "text", text: "slovo ".repeat(310).trim(), marks: [{ type: "bold" }] }] });
  const doc = { version: 2, type: "doc", content: [paragraph(), paragraph(), paragraph(), paragraph()] };
  assert.deepEqual(planArticleAffiliateSlots([{ ...prose("formatted", 1), richText: doc }]), [0, 1, 2].map(paragraphIndex => ({ blockIndex: 0, paragraphIndex })));
  assert.deepEqual(planArticleAffiliateSlots([prose("single-paragraph", 2400)]), []);
});

test("article affiliate slots avoid existing cards and media and do not count source or quote copy", () => {
  const h2 = { id: "h", type: "h2", text: "Ďalšia časť" };
  const promo = { id: "promo", type: "psipedia-promo", promoKey: "key", variant: "banner" };
  const quote = { id: "q", type: "quote", content: "slovo ".repeat(2000) };
  assert.deepEqual(planArticleAffiliateSlots([prose("lead", 300), promo, prose("bridge", 25), h2, prose("body", 300), quote]), []);
  assert.deepEqual(planArticleAffiliateSlots([prose("lead", 300), h2, prose("body", 300)]), [{ blockIndex: 0, paragraphIndex: 0 }]);
  assert.deepEqual(planArticleAffiliateSlots([prose("lead", 300), h2, { id: "photo", type: "image" }, prose("body", 300)]), []);
  assert.deepEqual(planArticleAffiliateSlots([prose("lead", 300), quote]), []);
});

test("article affiliate extras only render in public body, without empty gaps", () => {
  const detail = source("components/article-detail.tsx");
  const blocks = source("components/article-blocks.tsx");
  const styles = source("components/article-inline-affiliate.module.css");
  assert.match(detail, /<ArticleBlocks blocks=\{contentBlocks\}[^>]*\bwithAffiliateSlots\s*\/>/);
  assert.doesNotMatch(detail, /<ArticleBlocks blocks=\{\[\.\.\.manualBlocks, \.\.\.sourceBlocks\]\}[^>]*withAffiliateSlots/);
  assert.match(blocks, /withAffiliateSlots && !preview/);
  assert.match(blocks, /<AffiliateRotatingBanner placement="horizontal" compact rotationSlot=\{index \+ 1\}/);
  assert.match(styles, /\.inArticleAffiliate\s*\{\s*display: none;/);
  assert.match(styles, /\.inArticleAffiliate:has\(:global\(\[data-affiliate-rotating-banner\]\)\)\s*\{\s*display: block;/);
});

test("public affiliate extras cover home, listings and profile categories but not private or form workflows", () => {
  for (const path of ["/", "/clanky", "/novinky", "/plemena", "/plemena/nemecky-ovciak", "/adresar/veterinari/ambulancia", "/podujatia/skuska", "/pomoc-psom", "/adopcia/meno", "/strateni-a-najdeni/meno", "/organizacie/utulok", "/recenzie/eshopy/obchod", "/mapa"]) {
    assert.equal(canShowPublicPageExtraAffiliate(path), true, path);
  }
  for (const path of [null, "/admin/clanky", "/api/cron", "/autorizacia/ref", "/partner", "/partner/prihlasenie", "/registracia", "/kontakt", "/podujatia/pridat", "/adresar/pridat-profil", "/pomoc-psom/nahlasit", "/pomoc-psom/nahlasit-psa-v-nudzi", "/adresar/veterinari/ambulancia/upravit", "/novinky/poslat-tip", "/recenzie/eshopy/obchod/hodnotit", "/recenzia/napisat", "/overenie-profilu/test", "/odhlasenie-osloveni/test", "/opravy-a-podnety", "/404", "/offline"]) {
    assert.equal(canShowPublicPageExtraAffiliate(path), false, String(path));
  }
});

test("public affiliate extras use a universal fallback, not two ads after the hero", () => {
  const layout = source("app/layout.tsx");
  const extra = source("components/public-page-affiliate-banner.tsx");
  const styles = source("components/public-page-affiliate-banner.module.css");
  const footer = source("components/sitewide-affiliate-banner.module.css");
  assert.match(layout, /<SiteHeader[^>]*\/>\s*<ZverolinkaPublicFrame\b[^\r\n]*\r?\n\s*<PublicPageAffiliateBanner fallback\s*\/>\s*\{children\}\s*<\/ZverolinkaPublicFrame>\s*<SitewideAffiliateBanner\s*\/>/);
  assert.equal((layout.match(/<PublicPageAffiliateBanner\b/g) ?? []).length, 1);
  assert.equal((layout.match(/<SitewideAffiliateBanner\b/g) ?? []).length, 1);
  assert.match(extra, /!canShowPublicPageExtraAffiliate\(pathname\)/);
  assert.match(extra, /fallback && \(pathname === "\/plemena"/);
  assert.match(styles, /body:has\(\[data-article-layout\]\)/);
  assert.match(styles, /body:has\(\[data-public-content-affiliate="contextual"\]\)/);
  assert.match(styles, /body:has\(\[data-affiliate-stacked-fallback\]\)/);
  assert.match(styles, /--affiliate-max-creative-height: 120px/);
  assert.match(footer, /\.wrapper:not\(\[data-affiliate-content-footer\]\)/);
  for (const path of ["components/directory-profile-detail.tsx", "components/event-detail.tsx", "components/organization-profile-detail.tsx", "components/public-visual-system/public-help-profile-detail-layout.tsx", "app/recenzie/eshopy/[slug]/page.tsx", "app/page.tsx", "components/news-hub.tsx"]) {
    assert.match(source(path), /<PublicPageAffiliateBanner(?:\s+rotationSlot=\{affiliateSlot\})?\s*\/>/, path);
  }
});

test("public event footer starts at a different artwork than the existing narrow stacked banner", () => {
  const page = "/podujatia";
  for (const format of ["mobile", "horizontal"]) {
    const choices = getAvailableAffiliateOriginalBanners(format);
    const index = initialAffiliateBannerIndex(page, choices.length, 21000);
    assert.notEqual(choices[index].creative.src, choices[(index + 2) % choices.length].creative.src);
  }
  const directory = source("components/directory-profile-detail.tsx");
  assert.match(directory, /key: "affiliate-after-intro",\s*column: "main" as const,\s*content: <PublicPageAffiliateBanner \/>/);
});

test("global affiliate slots outside main are in distinct named landmarks", () => {
  const footer = source("components/sitewide-affiliate-banner.tsx");
  const extra = source("components/public-page-affiliate-banner.tsx");
  assert.match(footer, /<aside aria-label="Reklama v pätičke"/);
  assert.match(extra, /const Wrapper = fallback \? "aside" : "div"/);
  assert.match(extra, /<Wrapper\s+aria-label=\{fallback \? "Reklama pred hlavným obsahom" : undefined\}/);
});

test("care overview spreads the existing tool banners and keeps urgent guidance near the start", () => {
  const overview = source("components/editorial-section.tsx").split("export async function EditorialSectionTopic")[0];
  const topics = overview.indexOf("data-section-topic-groups");
  const calendar = overview.indexOf("<DogHealthCalendarLink section={section}");
  const next = overview.indexOf("<section className={styles.nextSection}");
  const calculator = overview.indexOf("<DogCalculatorsLink section={section}");
  assert.ok(overview.indexOf("<HubCallout sectionSlug={sectionSlug}") < topics);
  assert.ok(topics >= 0 && calendar > topics && next > calendar && calculator > next);
  assert.match(overview, /stage.groups.some\(\(\{ related \}\) => related.length > 0\) \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{1 \+ stageIndex \* 3\}/);
  assert.match(source("components/editorial-section.module.css"), /contextual"\]\)\s*\{\s*grid-column: 1 \/ -1;/);
});

test("care tools keep their navigation and banners without empty article category cards", () => {
  const overview = source("components/editorial-section.tsx").split("export async function EditorialSectionTopic")[0];
  assert.match(overview, /sectionSlug === "starostlivost" && \["zdravotny-kalendar", "kalkulacky"\]\.includes\(subpage\.slug\)/);
  assert.match(overview, /slugs: \["zdravie", "vyziva", "srst-a-hygiena"\]/);
  assert.match(overview, /visibleAreaSlugs = new Set\(subpages\.map/);
  assert.match(overview, /!visibleAreaSlugs\.has\(articleArea/);
  assert.match(overview, /<PortalSectionTabs section=\{section\}/);
  assert.match(overview, /<DogHealthCalendarLink section=\{section\}/);
  assert.match(overview, /<DogCalculatorsLink section=\{section\}/);
});

test("care recommendations show every service in a responsive grid without carousel controls", () => {
  const overview = source("components/editorial-section.tsx").split("export async function EditorialSectionTopic")[0];
  const styles = source("components/editorial-section.module.css");
  assert.match(overview, /hasScrollableServices = sectionSlug !== "starostlivost" && nextCards\.length > 3/);
  assert.match(overview, /className=\{styles\.careServiceIcon\}/);
  assert.match(styles, /\.careServices \.nextCarousel \{\s*display: grid;\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 450px\)\s*\{\s*\.careServices \.nextCarousel \{ grid-template-columns: minmax\(0, 1fr\)/);
});
test("only the top puppy chooser becomes the compact banner variant", () => {
  const component = source("components/editorial-section.tsx");
  assert.match(component, /size=\{sectionSlug === "steniatka" && !subpage \? "small" : subpage \? "medium" : "large"\}/);
  assert.match(component, /Ešte sa rozhodujem/);
  assert.match(component, /Šteniatko je doma/);
});

test("public news archive keeps chronology while alternating a lead and smaller rows", () => {
  const news = source("components/news-hub.tsx");
  const styles = source("components/news-hub.module.css");
  assert.match(news, /NEWS_BLOCK_SIZE = 4/);
  assert.match(news, /position % NEWS_BLOCK_SIZE === 0/);
  assert.match(news, /newsArticles.slice\(0, NEWS_BLOCK_SIZE\)/);
  assert.match(news, /renderNewsRows\(laterRows, NEWS_BLOCK_SIZE\)/);
  assert.match(news, /imagePriority=\{position === 0\}/);
  assert.match(styles, /\.newsLead\s*\{\s*grid-column: 1 \/ -1;/);
});
test("provider banner and directory results keep a responsive visual gap", () => {
  const directory = source("components/directory-page.tsx");
  const css = source("components/directory-public.module.css");
  assert.match(directory, /<div data-directory-provider-cta>/);
  assert.match(css, /\.resultsShell :global\(\[data-directory-provider-cta\]\)\s*\{\s*margin-block-end: clamp\(20px, 2\.4vw, 32px\)/);
});

test("related articles precede reviews on public directory, organization and e-shop profiles", () => {
  for (const [file, reviews] of [
    ["components/directory-profile-detail.tsx", 'key: "reviews"'],
    ["components/organization-profile-detail.tsx", "<ProfileReviewSection"],
    ["app/recenzie/eshopy/[slug]/page.tsx", "{shop.averages ? ("],
  ]) {
    const profile = source(file);
    const articles = profile.indexOf("<ProfileArticlesBanner articles={articleLinks} contained />");
    assert.ok(articles >= 0 && profile.indexOf(reviews) > articles, file);
    assert.equal((profile.match(/<ProfileArticlesBanner\b/g) ?? []).length, 1, file);
  }
  assert.match(source("components/directory-profile-detail.tsx"), /content: articleLinks.length \? <ProfileArticlesBanner/);
});

test("home places at most ten affiliate banners and only adds placements to populated sections", () => {
  const home = source("app/page.tsx");
  const homeEditorial = source("components/home-editorial.tsx");
  const banner = source("components/public-page-affiliate-banner.tsx");
  const footer = source("components/sitewide-affiliate-banner.tsx");
  const inlineSlots = Array.from(home.matchAll(/<PublicPageAffiliateBanner rotationSlot=\{(\d+)\}/g), (match) => Number(match[1]));
  const sectionSlots = Array.from(home.matchAll(/affiliateSlot: (\d+)/g), (match) => Number(match[1]));

  assert.deepEqual(inlineSlots, [3, 4, 5, 6, 7]);
  assert.deepEqual(sectionSlots, [9, 8, 1]);
  assert.equal(new Set([0, ...inlineSlots, ...sectionSlots, 2]).size, 10);
  assert.match(home, /betweenLatestCards=\{articleSelection.latest.length >= 5 \? <PublicPageAffiliateBanner rotationSlot=\{3\}/);
  assert.doesNotMatch(homeEditorial, /index === 1 \? afterSecondSecondary/);
  assert.match(homeEditorial, /\{\/\* The banner slot sits below the whole article list[\s\S]*?\{afterSecondSecondary\}/);
  for (const [section, slot] of [["steniatka", 4], ["starostlivost", 5], ["aktivity", 7]]) {
    assert.ok(home.includes(`articleSelection.bySection.${section}.length >= 2 ? <PublicPageAffiliateBanner rotationSlot={${slot}}`));
  }
  assert.match(home, /activeHelpCases.length >= 2 \? <PublicPageAffiliateBanner rotationSlot=\{6\}/);
  assert.match(home, /articles.length >= 2 \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{affiliateSlot\}/);
  assert.match(banner, /placement="horizontal" compact rotationSlot=\{rotationSlot\}/);
  assert.match(footer, /rotationSlot=\{extraAllowed \? 2 : 0\}/);

  // The creative pools are smaller than the placement budget; neighboring inline
  // slots should still never start on the same creative when full.
  for (const format of ["horizontal", "mobile"]) {
    const pool = getAvailableAffiliateOriginalBanners(format);
    const offsets = [...inlineSlots, ...sectionSlots, 2];
    for (const day of [0, 1, 20261219]) {
      const first = initialAffiliateBannerIndex("/", pool.length, day);
      const artwork = offsets.map((slot) => pool[(first + slot) % pool.length].creative.src);
      assert.equal(new Set(artwork).size, pool.length);
      assert.ok(artwork.slice(1).every((src, index) => src !== artwork[index]), format);
    }
  }
});

test("Zverolinka remains one responsive editorial placement per supported viewport", () => {
  const banner = source("components/zverolinka-banner.tsx");
  const frame = source("components/zverolinka-public-frame.tsx");
  const css = source("components/zverolinka-banner.module.css");
  const hero = source("components/public-visual-system/unified-section-hero.tsx");
  const home = source("app/page.tsx");
  const layout = source("app/layout.tsx");
  assert.match(banner, /href="https:\/\/zverolinka\.sk\/"/);
  assert.doesNotMatch(banner, /AffiliateRotatingBanner|data-affiliate|fetch\(/);
  assert.match(layout, /<ZverolinkaPublicFrame rail=\{<ZverolinkaBanner placement="rail" \/>\}>/);
  assert.match(frame, /if \(!canShowPublicPageExtraAffiliate\(pathname\)\)/);
  assert.match(home, /portalSearchSlot=\{[\s\S]*?<HomePortalSearch[\s\S]*?label: "Veterinár"[\s\S]*?afterPortalSearchSlot=\{<ZverolinkaBanner placement="home" \/>\}/);
  assert.match(hero, /data-unified-hero-portal-search>[\s\S]*?\{portalSearchSlot \? afterPortalSearchSlot : null\}/);
  assert.match(css, /\.rail,\s*\.banner\[data-zverolinka-placement="rail"\]\s*\{\s*display: none/);
  const wide = css.split("@media (min-width: 1200px)")[1];
  assert.ok(wide);
  assert.match(wide, /grid-template-columns: clamp\([^\n]+minmax\(0, 1fr\)/);
  assert.match(wide, /placement="home"\][\s\S]*?placement="article"\]\s*\{\s*display: none/);
  assert.match(wide, /placement="rail"\]\s*\{\s*display: block/);
  assert.doesNotMatch(css, /position:\s*(fixed|absolute)/);
});

test("Zverolinka premium rail uses the taller desktop treatment without changing mobile placement", () => {
  const component = source("components/zverolinka-banner.tsx");
  const css = source("components/zverolinka-banner.module.css");
  const [compact, desktop] = css.split("@media (min-width: 1200px)");
  assert.match(compact, /min-height: 44px/);
  assert.doesNotMatch(compact, /min-height: clamp\(360px/);
  assert.match(compact, /var\(--forest, #174d3a\)/);
  assert.match(compact, /var\(--ps-premium-accent, #b44939\)/);
  assert.match(compact, /\.kicker\s*\{\s*display: none/);
  assert.match(desktop, /min-height: clamp\(360px, 30vw, 430px\)/);
  assert.match(desktop, /\.icon\s*\{\s*width: 74px;/);
  assert.match(desktop, /\.action\s*\{[\s\S]*?min-height: 44px/);
  assert.match(component, /Našiel si zviera v núdzi\?/);
  assert.match(component, /Získať pomoc/);
});

test("eligible desktop fallback reserves its loaded footprint before hydration and collapses if every creative fails", () => {
  const wrapper = source("components/public-page-affiliate-banner.tsx");
  const styles = source("components/public-page-affiliate-banner.module.css");
  const rotating = source("components/affiliate-rotating-banner.tsx");
  assert.match(wrapper, /if \(!canShowPublicPageExtraAffiliate\(pathname\)\) return null/);
  assert.match(wrapper, /reserveFallback=\{fallback\}/);
  assert.match(styles, /@media \(min-width: 1200px\)\s*\{\s*\.fallback,\s*\.fallback:has\([^{}]+\)\s*\{\s*display: flow-root;\s*min-block-size: 149px;/);
  assert.match(styles, /\.fallback:has\(:global\(\[data-affiliate-fallback-exhausted\]\)\)\s*\{\s*display: none;/);
  assert.match(rotating, /if \(reserveFallback && exhausted\) return <span hidden data-affiliate-fallback-exhausted/);
});
