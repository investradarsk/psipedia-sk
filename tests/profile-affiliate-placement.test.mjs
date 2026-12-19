import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("directory profile banner sits inside the content flow, before the contact form and footer", () => {
  const page = source("components/directory-profile-detail.tsx");
  const intro = page.indexOf('key: "intro"');
  const ad = page.indexOf('key: "affiliate-after-intro"');
  const enquiry = page.indexOf('key: "enquiry"');
  assert.ok(intro >= 0 && ad > intro && enquiry > ad);
  assert.match(page, /key: "affiliate-after-intro",\s*column: "main" as const,\s*content: <PublicPageAffiliateBanner \/>/);
  assert.equal((page.match(/<PublicPageAffiliateBanner\b/g) ?? []).length, 1);
  assert.doesNotMatch(page, /<PublicDetailFlow[^>]*\/>\s*<PublicPageAffiliateBanner/);
});

test("extended profile placements require real groups before and after the banner", () => {
  const breed = source("app/plemena/[slug]/page.tsx");
  assert.match(breed, /hasCharacteristics && accordions.length >= 2 &&\s*\(healthParagraphs.length \|\| healthRisks.length \|\| goodFor.length \|\| consider.length\) \? \(\s*<PublicPageAffiliateBanner \/>/);
  assert.match(breed, /healthParagraphs.length && hasFciReference && sports.length >= 2 \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{3\}/);

  const event = source("components/event-detail.tsx");
  assert.match(event, /event.description\?\.trim\(\).length \?\? 0\) >= 500 &&\s*\(event.practicalInfo\?\.trim\(\).length \?\? 0\) >= 150 \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{3\}/);

  const organization = source("components/organization-profile-detail.tsx");
  assert.match(organization, /presentation.description\?\.trim\(\) && presentation.galleryUrls.length >= 2 &&\s*\(fundraising.length > 0 \|\| adoptions.length > 0\) \? \(\s*<PublicPageAffiliateBanner rotationSlot=\{3\}/);
});
