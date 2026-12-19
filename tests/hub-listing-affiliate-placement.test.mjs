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

test("help overview ads occur only between populated groups without editorial photo promos", () => {
  const page = source("components/help-overview.tsx");
  assert.match(page, /sections.some\(\(section\) => section.items.length > 0\) \? <PublicPageAffiliateBanner \/>/);
  assert.match(page, /const showAffiliate = !promo && section.items.length > 0\s*&& sections.slice\(index \+ 1\).some\(\(next\) => next.items.length > 0\)/);
  assert.match(page, /<\/section>\s*\{showAffiliate \? <PublicPageAffiliateBanner rotationSlot=\{3 \+ index\}/);
});
