import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("breed atlas shows a compact affiliate spot only between populated FCI groups", () => {
  const page = source("app/plemena/page.tsx");
  const browser = source("components/breed-browser.tsx");
  assert.match(page, /<AffiliateRotatingBanner placement="horizontal" \/>/);
  assert.match(page, /<BreedBrowser\b/);
  assert.match(browser, /<\/section>\s*\{groupBreeds.length >= 2 && \(groupedBreeds\[index \+ 1\]\?\.breeds.length \?\? 0\) >= 2 \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{group.number \+ 2\}/);
});

test("reviews hub monetizes the gap between populated review groups, not filter views", () => {
  const reviews = source("components/reviews-hub.tsx");
  assert.match(reviews, /populatedServices = view === "all" && profileReviews.length >= 2/);
  assert.match(reviews, /populatedProducts && populatedServices \? <PublicPageAffiliateBanner rotationSlot=\{3\}/);
  assert.match(reviews, /\(populatedProducts \|\| populatedServices\) && populatedEshops \? <PublicPageAffiliateBanner rotationSlot=\{4\}/);
});

test("news archive keeps its existing guarded affiliate placement", () => {
  const news = source("components/news-hub.tsx");
  assert.match(news, /withInteriorAd = newsArticles.length >= 6/);
  assert.equal((news.match(/<PublicPageAffiliateBanner\b/g) ?? []).length, 1);
});
