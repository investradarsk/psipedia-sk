import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("directory and events lead affiliate placements are outside filters and category cards", () => {
  for (const [file, guard, content] of [
    ["components/directory-page.tsx", /isOverview && categoryPreviews && directoryCategories.some/, "resultsSection"],
    ["components/events-page.tsx", /isMainListing && events.length > 0/, "calendarSection"],
  ]) {
    const page = source(file);
    const lead = page.indexOf("<PublicPageAffiliateBanner />");
    assert.ok(lead > page.indexOf("</UnifiedSectionHeroShell>"));
    assert.ok(lead < page.indexOf(`<section className={styles.${content}}`));
    assert.match(page.slice(page.indexOf("</UnifiedSectionHeroShell>"), lead), guard);
    assert.match(page, /data-affiliate-stacked-fallback/);
  }
});

test("help overview keeps promos above substantive cards and Dognet at populated boundaries", () => {
  const page = source("components/help-overview.tsx");
  assert.match(page, /sections.some\(\(section\) => section.items.length > 0\) \? <PublicPageAffiliateBanner \/>/);
  assert.match(page, /const showAffiliate = section.items.length > 0\s*&& sections.slice\(index \+ 1\).some\(\(next\) => next.items.length > 0\)/);
  assert.match(page, /<Promo promo=\{promo\} anchorId=\{helpOverviewBannerAnchor\(index\)\}[\s\S]*?className=\{styles.overviewGrid\}/);
  assert.match(page, /<\/section>\s*\{showAffiliate \? <PublicPageAffiliateBanner rotationSlot=\{3 \+ index\}/);
});

test("directory ads follow populated category cards and retain map promo destinations", () => {
  const page = source("components/directory-page.tsx");
  assert.match(page, /const showAffiliate = profiles.length > 0 && directoryCategories.slice\(index \+ 1\)\s*\.some/);
  const heading = page.indexOf('className={styles.categoryPreviewTitle}');
  const cards = page.indexOf('className={styles.categoryPreviewCards}', heading);
  const promo = page.indexOf('href={mapHref(filters, category.slug)}', heading);
  const cta = page.indexOf('className={styles.categoryPreviewMore}', cards);
  const ad = page.indexOf('<PublicPageAffiliateBanner rotationSlot={3 + index}', cta);
  assert.ok(heading < promo && promo < cards && cards < cta && cta < ad);
});

test("event ads only occur at boundaries between real grouped event types on the unfiltered hub", () => {
  const page = source("components/event-listing-results.tsx");
  assert.match(page, /const groupedByType = !day && eventTypeBatchGroupingEnabled\(f\)/);
  assert.match(page, /href=\{eventCategoryPhotoPromos\[event.eventType\].href\}[\s\S]*?<EventCard/);
  assert.match(page, /groupedByType && \(index === events.length - 1 \|\| events\[index \+ 1\]\?\.eventType !== event.eventType\)[\s\S]*?pathname === "\/podujatia" && index < events.length - 1[\s\S]*?<PublicPageAffiliateBanner/);
});
