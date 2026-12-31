import { renderArticleRssFeed } from "../lib/rss-feed.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import "./seo-serp-landing-targeting.test.mjs";

import {
  ORGANIZATION_ID,
  SITE_LOGO_ID,
  SITE_LOGO_URL,
  WEBSITE_ID,
  articleAuthorJsonLd,
  buildGenericMainEntityJsonLd,
  buildSiteIdentityJsonLd,
  buildWebPageJsonLd,
} from "../lib/seo.ts";

function graphEntity(schema, type) {
  const entity = schema["@graph"].find((item) => item["@type"] === type);
  assert.ok(entity, `${type} entity must exist`);
  return entity;
}

test("SEO-STRUCTURED-DATA-2 exposes one canonical Psipedia publisher identity with a real logo", () => {
  const schema = buildSiteIdentityJsonLd();
  const organization = graphEntity(schema, "Organization");
  const website = graphEntity(schema, "WebSite");

  assert.equal(organization["@id"], ORGANIZATION_ID);
  assert.equal(organization.logo["@id"], SITE_LOGO_ID);
  assert.equal(organization.logo.url, SITE_LOGO_URL);
  assert.equal(organization.logo.contentUrl, SITE_LOGO_URL);
  assert.equal(organization.logo.width, 512);
  assert.equal(organization.logo.height, 512);
  assert.deepEqual(website.publisher, { "@id": ORGANIZATION_ID });
});

test("SEO-STRUCTURED-DATA-2 canonical WebPage references the shared WebSite, publisher, main entity and breadcrumbs by @id", () => {
  const page = buildWebPageJsonLd({
    canonical: "/test-detail",
    name: "Test detail",
    description: "Canonical detail page.",
    mainEntityId: "/test-detail#entity",
    breadcrumbId: "/test-detail#breadcrumb",
    datePublished: "2026-09-01T10:00:00.000Z",
    dateModified: "2026-10-03T10:00:00.000Z",
  });

  assert.equal(page["@id"], "https://psipedia.sk/test-detail");
  assert.equal(page.url, "https://psipedia.sk/test-detail");
  assert.deepEqual(page.publisher, { "@id": ORGANIZATION_ID });
  assert.deepEqual(page.isPartOf, { "@id": WEBSITE_ID });
  assert.deepEqual(page.mainEntity, { "@id": "https://psipedia.sk/test-detail#entity" });
  assert.deepEqual(page.breadcrumb, { "@id": "https://psipedia.sk/test-detail#breadcrumb" });
  assert.equal(page.datePublished, "2026-09-01T10:00:00.000Z");
  assert.equal(page.dateModified, "2026-10-03T10:00:00.000Z");
  assert.equal(page.inLanguage, "sk-SK");
});

test("SITEWIDE-AI-ENTITY-SURFACE-1 generic public entities get deterministic canonical identity without invented subtype semantics", () => {
  const entity = buildGenericMainEntityJsonLd({
    canonical: "/pomoc-psom/adopcia/ben",
    name: "Ben",
    description: "Verejný opis psa.",
    image: "/images/ben.webp",
    idSuffix: "dog",
  });

  assert.deepEqual(entity, {
    "@type": "Thing",
    "@id": "https://psipedia.sk/pomoc-psom/adopcia/ben#dog",
    name: "Ben",
    url: "https://psipedia.sk/pomoc-psom/adopcia/ben",
    mainEntityOfPage: { "@id": "https://psipedia.sk/pomoc-psom/adopcia/ben" },
    description: "Verejný opis psa.",
    image: "https://psipedia.sk/images/ben.webp",
  });
});

test("SEO-STRUCTURED-DATA-2 editorial author reuses the canonical Psipedia Organization instead of creating a second incomplete Organization", () => {
  assert.deepEqual(articleAuthorJsonLd("Redakcia Psipedia"), { "@id": ORGANIZATION_ID });
  assert.deepEqual(articleAuthorJsonLd("Jana Testovacia"), { "@type": "Person", name: "Jana Testovacia" });
});

test("SEO-STRUCTURED-DATA-2 public detail routes use canonical WebPage publisher references", () => {
  const layout = fs.readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const article = fs.readFileSync(new URL("../components/article-detail.tsx", import.meta.url), "utf8");
  const breed = fs.readFileSync(new URL("../app/plemena/[slug]/page.tsx", import.meta.url), "utf8");
  const event = fs.readFileSync(new URL("../app/[section]/[slug]/page.tsx", import.meta.url), "utf8");
  const eventSchema = fs.readFileSync(new URL("../lib/event-schema.ts", import.meta.url), "utf8");
  const directory = fs.readFileSync(new URL("../app/adresar/[category]/[slug]/page.tsx", import.meta.url), "utf8");
  const directorySchema = fs.readFileSync(new URL("../lib/directory-profile-schema.ts", import.meta.url), "utf8");
  const help = fs.readFileSync(new URL("../app/pomoc-psom/[category]/[slug]/page.tsx", import.meta.url), "utf8");
  const organization = fs.readFileSync(new URL("../lib/organization-seo.ts", import.meta.url), "utf8");

  assert.match(layout, /<StructuredData value=\{buildSiteIdentityJsonLd\(\)\}/);

  for (const source of [article, breed, eventSchema, directorySchema, help, organization]) {
    assert.match(source, /buildWebPageJsonLd\(/);
  }
  assert.match(event, /buildEventJsonLd\(event, canonical\)/);
  assert.match(directory, /buildDirectoryProfileJsonLd\(/);

  assert.match(article, /publisher: \{ "@id": ORGANIZATION_ID \}/);
  assert.match(breed, /publisher: \{ "@id": ORGANIZATION_ID \}/);
  assert.doesNotMatch(article, /publisher:[\s\S]{0,240}favicon\.svg/);
  assert.doesNotMatch(breed, /publisher:[\s\S]{0,240}favicon\.svg/);
});

test("SEO-STRUCTURED-DATA-2 never substitutes the Psipedia brand for a foreign organization logo", () => {
  const event = fs.readFileSync(new URL("../lib/event-schema.ts", import.meta.url), "utf8");
  const directorySchema = fs.readFileSync(new URL("../lib/directory-profile-schema.ts", import.meta.url), "utf8");
  const organization = fs.readFileSync(new URL("../lib/organization-seo.ts", import.meta.url), "utf8");

  assert.match(event, /Do not invent a foreign Person\/Organization entity/);
  assert.doesNotMatch(event, /organizer: \{ "@type": "Organization"/);

  assert.match(directorySchema, /schemaType === "Organization" && profileImage/);
  assert.match(directorySchema, /logo: \{ "@type": "ImageObject", url: profileImage \}/);
  assert.match(organization, /logo: \{ "@type": "ImageObject", url: imageUrl \}/);

  for (const source of [event, directorySchema, organization]) {
    assert.doesNotMatch(source, /favicon\.svg|pwa\/icon-512\.png/);
  }
});


test("RSS 2.0 preserves media without fabricated enclosure metadata and emits safe XML", () => {
  const base = { href: "/novinky/test", title: "Pes & mačka <doma>", excerpt: "Rada\u0000 & \"citát\"", author: "Redakcia", category: "Zdravie", dateIso: "2026-12-31" };
  const xml = renderArticleRssFeed({
    siteUrl: "https://psipedia.sk", siteName: "Psipedia & pes", siteDescription: "A & B",
    articles: [
      { ...base, image: "/media/articles/test.png?x=1&y=2", publishedAtIso: "2026-12-31T12:34:56+01:00" },
      { ...base, href: "/novinky/druhy", image: "https://images.example.com/dog.avif", dateIso: "2026-02-28" },
      { ...base, href: "/novinky/treti", image: "https://example.com/image.jpg", dateIso: "2026-02-30" },
      ...["http://example.com/photo.jpg", "//example.com/photo.jpg", "javascript:alert(1)", "https://user:pw@example.com/x.png", "/media/quarantine/photo.png", "/media/safe/photo.png", "/media/safe%252Fphoto.png", "/admin/private.png", "/media/quality-missing-candidates/photo.png", "images/no-root.png"].map((image, i) => ({ ...base, href: "/novinky/hidden-" + i, image })),
      { ...base, href: "https://other.example/pretend" },
    ],
  });
  assert.match(xml, /xmlns:media="http:\/\/search\.yahoo\.com\/mrss\/"/);
  assert.match(xml, /<media:content url="https:\/\/psipedia\.sk\/media\/articles\/test\.png\?x=1&amp;y=2" medium="image" \/>/);
  assert.match(xml, /<media:content url="https:\/\/images\.example\.com\/dog\.avif" medium="image" \/>/);
  assert.match(xml, /<media:content url="https:\/\/example\.com\/image\.jpg" medium="image" \/>/);
  assert.equal((xml.match(/<media:content /g) ?? []).length, 3);
  assert.doesNotMatch(xml, /<enclosure\b|type="image\/webp"/);
  assert.match(xml, /Pes &amp; mačka &lt;doma&gt;/);
  assert.match(xml, /Rada &amp; &quot;citát&quot;/);
  assert.match(xml, /<pubDate>Thu, 31 Dec 2026 11:34:56 GMT<\/pubDate>/);
  assert.match(xml, /<pubDate>Sat, 28 Feb 2026 00:00:00 GMT<\/pubDate>/);
  assert.doesNotMatch(xml, /1970|other\.example|javascript:|user:pw|\/media\/quarantine\/|\/media\/safe\/|\/admin\/private/);
  assert.equal((xml.match(/<pubDate>/g) ?? []).length, 12);
  assert.equal((xml.match(/<item>/g) ?? []).length, 13);
});
