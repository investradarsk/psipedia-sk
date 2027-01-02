import { readPublicSitemap } from "../scripts/read-public-sitemap.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isolatedRenderedTest } from "./isolated-rendered-test.mjs";
const renderedTest = (name, run) => isolatedRenderedTest(import.meta.url, name, run);

const developmentPreviewMeta =
  /<meta(?=[^>]*\bname=["']codex-preview["'])(?=[^>]*\bcontent=["']development["'])[^>]*>/i;

function encodeJwtPart(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function createAccessToken({ audience, email, issuer, keyId }) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const header = encodeJwtPart({ alg: "RS256", kid: keyId });
  const payload = encodeJwtPart({
    aud: [audience],
    email,
    exp: Math.floor(Date.now() / 1000) + 300,
    iss: issuer,
  });
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keyPair.privateKey,
    new TextEncoder().encode(input),
  );

  return {
    jwk: { ...publicKey, alg: "RS256", kid: keyId, use: "sig" },
    token: `${input}.${Buffer.from(signature).toString("base64url")}`,
  };
}

function createAdminMockDatabase() {
  const now = "2026-08-25T12:00:00.000Z";
  const articleRow = {
    id: 7,
    slug: "testovaci-clanok",
    title: "Testovací článok",
    excerpt: "Dostatočne dlhý perex testovacieho článku pre administráciu.",
    category: "Výcvik",
    portal_section: "clanky",
    portal_subpage: null,
    news_category: null,
    status: "draft",
    accent: "forest",
    author: "Redakcia Psipedia",
    intro: "Dostatočne dlhý úvod testovacieho článku pre administráciu.",
    takeaway: "Hlavné posolstvo testovacieho článku.",
    sections_json: "[]",
    sources_json: "[]",
    blocks_json: JSON.stringify([
      { id: "text-1", type: "text", content: "Obsah testovacieho článku.", alignment: "left" },
      { id: "cta-1", type: "cta", text: "Odporúčaná pomôcka pre tento tréning.", buttonText: "Pozrieť produkt", url: "https://example.com/produkt", newTab: true, sponsored: true },
    ]),
    image_url: null,
    image_key: null,
    reading_minutes: 5,
    created_at: now,
    updated_at: now,
    published_at: null,
    created_by: "admin@example.invalid",
    updated_by: "admin@example.invalid",
    content_updated_at: null,
    show_updated_label: 0,
    seo_title: "",
    meta_description: "",
    canonical_url: "",
    noindex: 0,
    focus_keyword: "",
    og_title: "",
    og_description: "",
    og_image_url: null,
    og_image_key: null,
  };
  const profileRow = {
    id: 9,
    slug: "testovaci-klub",
    name: "Testovací kynologický klub",
    category: "kynologicke-kluby",
    status: "published",
    excerpt: "Dostatočne dlhý krátky popis testovacieho kynologického klubu.",
    description: "Dostatočne dlhý podrobný popis testovacieho kynologického klubu pre overenie detailu.",
    services_json: JSON.stringify(["Výcvik", "Socializácia"]),
    qualifications_json: JSON.stringify(["Stav overenia: Čiastočne overené", "Skúsený tím"]),
    city: "Bratislava",
    district: "Bratislava I",
    region: "Bratislavský kraj",
    address: "Testovacia 1",
    online: 0,
    price_note: "",
    website_url: "https://example.com",
    internal_email: "klub@example.com",
    image_url: null,
    image_key: null,
    import_key: "test-klub-9",
    source_data_json: JSON.stringify({ Zdroj: "interný test", Telefón: "+421 900 111 222", "E-mail": "klub@example.com", Facebook: "https://facebook.com/testklub" }),
    search_text: "testovaci kynologicky klub bratislava",
    verified: 1,
    featured: 0,
    created_at: now,
    updated_at: now,
    published_at: now,
    created_by: "admin@example.invalid",
    updated_by: "admin@example.invalid",
    seo_json: "{}",
  };
  const queries = [];

  function rowsFor(sql) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    // The admin editor requires the canonical SQL-only services/image
    // projection; missing sidecar data is an empty but present response.
    if (/FROM directory_profile_service_texts/i.test(normalized) &&
        /FROM directory_profile_image_display_settings/i.test(normalized) &&
        /AS services\s*,/i.test(normalized) && /AS thumbnail\s*,/i.test(normalized) &&
        !/FROM directory_profiles\b/i.test(normalized)) {
      return [{ services: "[]", thumbnail: null, detail: null, trainer_text: null }];
    }
    // The detail loader now requires canonical 0173 SQL-backed qualifications,
    // SEO, quality and media. Simulate an applied, empty sidecar schema instead
    // of returning null (which correctly fails closed in production).
    if (/FROM directory_profile_qualifications/i.test(normalized) &&
        /FROM directory_profile_seo/i.test(normalized) &&
        /FROM directory_profile_opening_hours/i.test(normalized) &&
        /FROM directory_profile_quality_resolutions/i.test(normalized) &&
        /FROM directory_profile_media/i.test(normalized)) {
      return [{
        qualifications_json: "[]", seo_json: null, hours_text: null,
        quality_json: "[]", media_json: "[]",
      }];
    }
    // A successful SQL-first 0173 detail read returns an empty, *present*
    // projection for this lightweight fixture. Missing rows are a production
    // error and must not be disguised by changing the application read path.
    if (/AS qualifications_json/i.test(normalized) &&
        /AS seo_json/i.test(normalized) && /AS quality_json/i.test(normalized) &&
        /AS media_json/i.test(normalized)) {
      return [{ qualifications_json: "[]", seo_json: null, hours_text: null,
        quality_json: "[]", media_json: "[]" }];
    }
    // SQL 0170 editorial detail always performs one fail-closed facts/filters
    // projection. This fixture models an applied but empty 0170 sidecar schema.
    if (/FROM directory_profile_public_facts WHERE profile_id=\?1/i.test(normalized) &&
        /FROM directory_profile_filter_values WHERE profile_id=\?1/i.test(normalized)) {
      return [{ facts_json: "[]", filters_json: "[]" }];
    }
    if (/FROM directory_profile_public_facts/i.test(normalized) &&
        /FROM directory_profile_filter_values/i.test(normalized)) {
      // 0170 SQL-first detail projection: this fixture has no post-cutover
      // fact/filter rows. Empty arrays are a valid canonical read, unlike a
      // missing response which must fail closed in production.
      return [{ facts_json: "[]", filters_json: "[]" }];
    }
    // The SQL-first 0170 editorial read is mandatory before rendering an editable form.
    // No explicitly mirrored facts/filters in this isolated fixture: keep legacy values.
    if (/AS facts_json/i.test(normalized) && /AS filters_json/i.test(normalized))
      return [{ facts_json: "[]", filters_json: "[]" }];
    if (/FROM sqlite_master/i.test(normalized)) {
      // Intentionally omit the newer module tables to verify that the dashboard
      // still renders while production migrations catch up.
      return [{ name: "managed_articles" }, { name: "directory_profiles" }];
    }
    if (/COUNT\(\*\) AS count/i.test(normalized) && /FROM managed_articles/i.test(normalized)) {
      return [{ count: /portal_section != 'steniatka'/i.test(normalized) ? 1 : 0 }];
    }
    if (/COUNT\(\*\) AS count/i.test(normalized) && /FROM directory_profiles/i.test(normalized)) {
      return [{ count: 1 }];
    }
    if (/COUNT\(\*\) AS total/i.test(normalized) && /FROM managed_articles/i.test(normalized)) {
      return [{ total: 1, published: 0, scheduled: 0, draft: 1 }];
    }
    if (/COUNT\(\*\) AS total/i.test(normalized) && /FROM directory_profiles/i.test(normalized)) {
      return [{ total: 1, published: 1, draft: 0 }];
    }
    if (/SELECT id, slug, title, excerpt, category, portal_section, news_category, (?:status|CASE WHEN .* END AS status), accent, image_url, .*updated_at FROM managed_articles/i.test(normalized)) {
      return [{
        id: articleRow.id,
        slug: articleRow.slug,
        title: articleRow.title,
        excerpt: articleRow.excerpt,
        category: articleRow.category,
        portal_section: articleRow.portal_section,
        news_category: articleRow.news_category,
        status: articleRow.status,
        accent: articleRow.accent,
        image_url: articleRow.image_url,
        updated_at: articleRow.updated_at,
      }];
    }
    if (/SELECT id, slug, name, excerpt, category, status, services_json, city, district, region, image_url, verified, featured, updated_at,\s+COALESCE\(json_extract\(source_data_json, '\$\._psipedia_profile_review_reviewed_at'\), ''\) AS reviewed_at\s+FROM directory_profiles/i.test(normalized)) {
      return [{
        id: profileRow.id,
        slug: profileRow.slug,
        name: profileRow.name,
        category: profileRow.category,
        status: profileRow.status,
        services_json: profileRow.services_json,
        city: profileRow.city,
        district: profileRow.district,
        region: profileRow.region,
        image_url: profileRow.image_url,
        verified: profileRow.verified,
        featured: profileRow.featured,
        updated_at: profileRow.updated_at,
        reviewed_at: "",
      }];
    }
    // The admin list and public cards now project SQL-owned services and
    // secondary membership; do not require the old physical JSON column.
    if (/SELECT id, slug, name, excerpt, category, status/i.test(normalized)
      && /FROM directory_profiles(?: WHERE [^;]*)? ORDER BY [^;]* LIMIT \? OFFSET \?/i.test(normalized)) {
      return [{...profileRow,reviewed_at:""}];
    }
    if (/SELECT id, slug, name, category, status, excerpt/i.test(normalized)
      && /FROM directory_profiles\b/i.test(normalized) && /LIMIT \?/i.test(normalized)) {
      return [{
        ...profileRow,
        source_data_json: '{"_psipedia_additional_categories":"[]"}',
      }];
    }
    if (/FROM directory_profiles WHERE status = 'published'.*LIMIT \?/i.test(normalized)) return [profileRow];
    if (/FROM directory_profiles WHERE status = 'published'.*category = \?.*slug = \?.*LIMIT 1/i.test(normalized)) return [profileRow];
    if (/SELECT \* FROM managed_articles WHERE id = \?/i.test(normalized)) return [articleRow];
    if (/FROM directory_profiles WHERE id = \?/i.test(normalized)) return [profileRow];
    if (/INSERT INTO managed_articles/i.test(normalized) || /UPDATE managed_articles SET/i.test(normalized)) return [articleRow];
    return [];
  }

  function statement(sql, bindings = []) {
    return {
      bind(...values) { return statement(sql, values); },
      async all() {
        queries.push({ sql, bindings, operation: "all" });
        return { success: true, results: rowsFor(sql), meta: {} };
      },
      async first() {
        queries.push({ sql, bindings, operation: "first" });
        return rowsFor(sql)[0] ?? null;
      },
      async run() {
        queries.push({ sql, bindings, operation: "run" });
        return { success: true, results: [], meta: { last_row_id: articleRow.id } };
      },
    };
  }

  return {
    queries,
    prepare(sql) { return statement(sql); },
    async batch(statements) { return Promise.all(statements.map((item) => item.all())); },
  };
}

renderedTest("renders the portal homepage", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  const html = await response.text();
  const visibleText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(visibleText, /\b(?:canonical|lifecycle)\b|publikované položky|zoradené podľa dátumu|bez opakovania položiek|bez predstieranej polohy/i);
  // The externally hosted Cloudflare build intentionally has no Sites-only
  // development preview marker.
  assert.doesNotMatch(html, developmentPreviewMeta);
  assert.match(visibleText, /Všetko dôležité\s+pre život so psom\./);
  assert.match(html, /Najnovšie články/);
  assert.match(html, /Najbližšie podujatia/);
  assert.match(html, /<h2 id="home-steniatka-title">Šteniatka<\/h2>/);
  assert.match(html, /Veterinári/);
  assert.match(html, /Tréneri a psie školy/);
  assert.match(html, /Objav plemená/);
  assert.match(html, /<h2 id="home-starostlivost-title">Zdravie a starostlivosť<\/h2>/);
  // The agreed magazine pairs editorial topics with their contextual right-side links.
  assert.match(html, /<h2 id="home-aktivity-title">Výcvik a aktivity<\/h2>/);
  assert.match(html, /Pomoc psom/);
  assert.doesNotMatch(html, /Plemeno dňa/);
  assert.match(html, /Koľko „ľudských rokov“ má tvoj pes/);
  assert.match(html, /Najbližšie podujatia/);
  assert.match(html, /Objav možnosti pomoci psom/);
  assert.doesNotMatch(html, /Nové podujatia práve dopĺňame|Momentálne tu nie je otvorená výzva/);
  assert.match(html, /href="\/kontakt"/);
  assert.doesNotMatch(html, /href="\/o-nas#kontakt"/);
  assert.match(html, /id="mobile-menu"[^>]*aria-hidden="true"[^>]*inert=""/);
  // Homepage alternates editorial and profile categories; banners live between
  // their current neighbouring sections rather than in the old V2 positions.
  const magazineTitles = [
    "home-latest-title",
    "home-steniatka-title",
    "home-starostlivost-title",
    "home-help-title",
    "home-aktivity-title",
  ];
  const titlePositions = magazineTitles.map((id) => html.indexOf(`id="${id}"`));
  assert.ok(titlePositions.every((position) => position >= 0), "all homepage section headings must render");
  assert.ok(titlePositions.every((position, index) => index === 0 || position > titlePositions[index - 1]), "editorial and help sections retain their approved magazine order");
  const profileBanner = html.indexOf('data-home-banner="profil"');
  assert.ok(profileBanner > html.indexOf('id="home-steniatka-title"') && profileBanner < html.indexOf('id="home-starostlivost-title"'), "profile banner follows puppies and precedes care");
  assert.match(html, /href="\/partner\/profily\/novy"/);
  assert.doesNotMatch(html, /data-home-banner="podujatie"/);
  assert.doesNotMatch(html, /Vybrané redakciou/);
  assert.doesNotMatch(html, /Najnovšie publikovaný obsah naprieč Psipediou/);
  assert.doesNotMatch(html, /Najbližšie publikované podujatia zoradené podľa dátumu/);
  assert.doesNotMatch(html, /Priamy vstup do canonical adresára/);
  assert.doesNotMatch(html, /Všetky novinky/);
  assert.doesNotMatch(html, /Psipedia je viac než magazín/);
  assert.doesNotMatch(html, /Portál, ktorý sa hýbe s komunitou/);
  assert.doesNotMatch(html, /Vyber si, koho hľadáš/);

  const homeSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const articleStoreSource = readFileSync(new URL("../lib/article-store.ts", import.meta.url), "utf8");
  const breedStoreSource = readFileSync(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
  const publishedSummariesStart = articleStoreSource.indexOf("export async function getPublishedArticleSummaries");
  const featuredBreedsStart = breedStoreSource.indexOf("export async function listHomepageFeaturedBreeds");
  const publishedSummariesQuery = articleStoreSource.slice(publishedSummariesStart, articleStoreSource.indexOf("/** Backwards-compatible", publishedSummariesStart));
  const featuredBreedsQuery = breedStoreSource.slice(featuredBreedsStart, breedStoreSource.indexOf("export async function getManagedBreed", featuredBreedsStart));
  assert.match(homeSource, /getPublishedArticleSummaries\(\{ limit: 120 \}\)/);
  assert.match(homeSource, /selectHomepageArticles\(publishedArticles/);
  assert.match(homeSource, /listHomepageFeaturedBreeds\(8\)/);
  assert.doesNotMatch(homeSource, /getHomepageArticles|getPublishedArticles|listPublishedBreedsForComparison/);
  assert.match(publishedSummariesQuery, /ORDER BY published_at DESC/);
  assert.match(publishedSummariesQuery, /LIMIT \?/);
  assert.doesNotMatch(publishedSummariesQuery, /SELECT \*/);
  assert.match(featuredBreedsQuery, /canonicalBreedIdsForRuntime/);
  // Recommendations are stable within the local day and advance on the next day.
  assert.match(featuredBreedsQuery, /homepageRotationOffset\(bratislavaDateKey\(\), safeLimit\)/);
  assert.match(featuredBreedsQuery, /ROW_NUMBER\(\) OVER \(ORDER BY slug ASC\)/);
  assert.match(featuredBreedsQuery, /rotation_index[\s\S]*LIMIT \?/);
  assert.doesNotMatch(featuredBreedsQuery, /ORDER BY RANDOM\(\)/);
  assert.doesNotMatch(featuredBreedsQuery, /fci_standard_json|SELECT \*/);
});

renderedTest("homepage events retain approved photographs and show category fallback art when missing", async () => {
  const now = new Date().toISOString();
  // A fixed 2026 date would become a past event and disappear from homepage selection.
  const upcomingDate = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const followingDate = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
  const eventRows = [
    {
      id: 301,
      slug: "home-event-s-obrazkom",
      title: "Podujatie s obrázkom",
      excerpt: "Testovacie podujatie s obrázkom pre homepage.",
      event_type: "Výstava",
      status: "published",
      start_date: upcomingDate,
      start_time: "10:00",
      end_date: null,
      end_time: null,
      venue: "Výstavisko Agrokomplex",
      city: "Nitra",
      region: "Nitriansky kraj",
      address: "Výstavná 4",
      organizer: "Psipedia test",
      description: "Dostatočne dlhý testovací popis podujatia pre homepage kartu.",
      practical_info: "",
      website_url: null,
      registration_url: null,
      image_url: "/media/events/home-event.webp",
      image_key: "events/home-event.webp",
      cancelled: 0,
      created_at: now,
      updated_at: now,
      published_at: now,
      created_by: "test@example.com",
      updated_by: "test@example.com",
      seo_json: "{}",
    },
    {
      id: 302,
      slug: "home-event-bez-obrazka",
      title: "Podujatie bez obrázka",
      excerpt: "Testovacie podujatie bez obrázka pre homepage.",
      event_type: "Tréning",
      status: "published",
      start_date: followingDate,
      start_time: "09:00",
      end_date: null,
      end_time: null,
      venue: "Cvičisko",
      city: "Bratislava",
      region: "Bratislavský kraj",
      address: "Testovacia 1",
      organizer: "Psipedia test",
      description: "Dostatočne dlhý testovací popis podujatia bez obrázka.",
      practical_info: "",
      website_url: null,
      registration_url: null,
      image_url: null,
      image_key: null,
      cancelled: 0,
      created_at: now,
      updated_at: now,
      published_at: now,
      created_by: "test@example.com",
      updated_by: "test@example.com",
      seo_json: "{}",
    },
  ];
  const database = {
    prepare(sql) {
      const statement = {
        bind() { return statement; },
        async all() {
          return {
            success: true,
            results: /FROM managed_events\s+WHERE status = 'published' AND cancelled = 0/i.test(sql) ? eventRows : [],
            meta: {},
          };
        },
        async first() { return null; },
        async run() { return { success: true, results: [], meta: {} }; },
      };
      return statement;
    },
    async batch(statements) { return Promise.all(statements.map((item) => item.all())); },
  };

  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  const previousRuntimeEnv = { ...runtimeEnv };
  Object.assign(runtimeEnv, { DB: database });
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("home-event-visual-test", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);
    const response = await worker.fetch(
      new Request("http://localhost/", { headers: { accept: "text/html" } }),
      { DB: database, ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
      { waitUntil() {}, passThroughOnException() {} },
    );

    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Podujatie s obrázkom/);
    assert.match(html, /Podujatie bez obrázka/);
    assert.match(html, /src="\/media\/events\/home-event\.webp"/);
    assert.match(html, /\/images\/events\/defaults\/treningy\.webp/);
    assert.doesNotMatch(html, /home-event-placeholder/);
    assert.ok(html.indexOf("home-event-list") < html.indexOf("Celý kalendár"));
  } finally {
    for (const key of Object.keys(runtimeEnv)) delete runtimeEnv[key];
    Object.assign(runtimeEnv, previousRuntimeEnv);
  }
});

renderedTest("passes a verified Cloudflare Access identity to the admin application", async () => {
  const issuer = "https://psipedia-test.cloudflareaccess.com";
  const audience = "psipedia-admin-test";
  const email = "admin@example.invalid";
  const keyId = "psipedia-test-key";
  const { jwk, token } = await createAccessToken({ audience, email, issuer, keyId });
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  const previousRuntimeEnv = { ...runtimeEnv };
  Object.assign(runtimeEnv, {
    AUTH_MODE: "cloudflare-access",
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${issuer}/cdn-cgi/access/certs`) {
      return Response.json({ keys: [jwk] });
    }
    return originalFetch(input, init);
  };

  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("access-test", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/navigation", {
        headers: {
          accept: "application/json",
          "cf-access-jwt-assertion": token,
        },
      }),
      {
        ACCESS_AUD: audience,
        ACCESS_TEAM_DOMAIN: issuer,
        ADMIN_EMAILS: email,
        ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
        AUTH_MODE: "cloudflare-access",
      },
      { waitUntil() {}, passThroughOnException() {} },
    );

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.ok(Array.isArray(payload.items));
    assert.ok(payload.items.length > 0);

    const spoofedResponse = await worker.fetch(
      new Request("http://localhost/api/admin/navigation", {
        headers: {
          accept: "application/json",
          "x-psipedia-admin-authorized": "1",
          "x-psipedia-auth-provider": "cloudflare-access",
          "oai-authenticated-user-email": email,
        },
      }),
      {
        ACCESS_AUD: audience,
        ACCESS_TEAM_DOMAIN: issuer,
        ADMIN_EMAILS: email,
        ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
        AUTH_MODE: "cloudflare-access",
      },
      { waitUntil() {}, passThroughOnException() {} },
    );
    assert.equal(spoofedResponse.status, 403);

    const staleDeniedPage = await worker.fetch(
      new Request("http://localhost/admin/nepovoleny", {
        headers: {
          accept: "text/html",
          "cf-access-jwt-assertion": token,
        },
      }),
      {
        ACCESS_AUD: audience,
        ACCESS_TEAM_DOMAIN: issuer,
        ADMIN_EMAILS: email,
        ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
        AUTH_MODE: "cloudflare-access",
      },
      { waitUntil() {}, passThroughOnException() {} },
    );
    assert.equal(staleDeniedPage.status, 307);
    assert.equal(new URL(staleDeniedPage.headers.get("location")).pathname, "/admin");

    const deniedResponse = await worker.fetch(
      new Request("http://localhost/api/admin/navigation", {
        headers: {
          accept: "application/json",
          "cf-access-jwt-assertion": token,
        },
      }),
      {
        ACCESS_AUD: "ine-publikum",
        ACCESS_TEAM_DOMAIN: issuer,
        ADMIN_EMAILS: email,
        ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
        AUTH_MODE: "cloudflare-access",
      },
      { waitUntil() {}, passThroughOnException() {} },
    );
    assert.equal(deniedResponse.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(runtimeEnv)) delete runtimeEnv[key];
    Object.assign(runtimeEnv, previousRuntimeEnv);
  }
});

renderedTest("uses light admin lists and loads full records only for detail and save", async () => {
  const issuer = "https://psipedia-admin-performance.cloudflareaccess.com";
  const audience = "psipedia-admin-performance";
  const email = "admin@example.invalid";
  const keyId = "psipedia-admin-performance-key";
  const { jwk, token } = await createAccessToken({ audience, email, issuer, keyId });
  const database = createAdminMockDatabase();
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  const previousRuntimeEnv = { ...runtimeEnv };
  Object.assign(runtimeEnv, { DB: database, AUTH_MODE: "cloudflare-access" });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${issuer}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    return originalFetch(input, init);
  };

  const bindings = {
    ACCESS_AUD: audience,
    ACCESS_TEAM_DOMAIN: issuer,
    ADMIN_EMAILS: email,
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    AUTH_MODE: "cloudflare-access",
    DB: database,
  };
  const context = { waitUntil() {}, passThroughOnException() {} };
  const adminRequest = (path, init = {}) => new Request(`http://localhost${path}`, {
    ...init,
    headers: { accept: "text/html", "cf-access-jwt-assertion": token,
      ...(["POST", "PUT", "PATCH", "DELETE"].includes(init.method ?? "GET") ? { origin: "http://localhost", "sec-fetch-site": "same-origin" } : {}),
      ...(init.headers ?? {}) },
  });

  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("admin-performance-test", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);

    const dashboard = await worker.fetch(adminRequest("/admin"), bindings, context);
    assert.equal(dashboard.status, 200);
    const dashboardHtml = await dashboard.text();
    assert.match(dashboardHtml, /Pracovný prehľad/);
    assert.match(dashboardHtml, /<h2 id="admin-priority-title">Na vybavenie<\/h2>/);
    assert.match(dashboardHtml, /href="\/admin\/nastavenia\/statistiky">Štatistiky<\/a>/);

    const articles = await worker.fetch(adminRequest("/admin/clanky"), bindings, context);
    assert.equal(articles.status, 200);
    const articlesHtml = await articles.text();
    assert.match(articlesHtml, /Testovací článok/);
    assert.match(articlesHtml, /Články a novinky/);

    const directory = await worker.fetch(adminRequest("/admin/adresar"), bindings, context);
    assert.equal(directory.status, 200);
    const directoryHtml = await directory.text();
    assert.match(directoryHtml, /Testovací kynologický klub/,
      "Admin directory missing mocked profile; queries: "+JSON.stringify(database.queries.filter(q=>/directory_profiles/i.test(q.sql)).slice(-8).map(q=>({sql:q.sql.slice(0,250),bindings:q.bindings,operation:q.operation}))));

    const filteredDirectory = await worker.fetch(adminRequest("/admin/adresar?category=kynologicke-kluby"), bindings, context);
    assert.equal(filteredDirectory.status, 200);
    assert.match(await filteredDirectory.text(), /Kategória/);
    const filteredDirectoryQuery = database.queries.find(({ sql, bindings: queryBindings }) => /FROM directory_profiles\s+WHERE category = \?/i.test(sql) && queryBindings[0] === "kynologicke-kluby");
    assert.ok(filteredDirectoryQuery, "adresár musí filtrovať kategóriu v databázovom dotaze");

    const breeds = await worker.fetch(adminRequest("/admin/plemena"), bindings, context);
    assert.equal(breeds.status, 200);
    assert.match(await breeds.text(), /FCI skupina/);

    const articleListQueries = database.queries.filter(({ sql }) => /FROM managed_articles/i.test(sql) && /LIMIT \?/i.test(sql));
    assert.ok(articleListQueries.length > 0);
    for (const { sql } of articleListQueries) {
      assert.doesNotMatch(sql, /SELECT\s+\*/i);
      assert.doesNotMatch(sql, /sections_json|blocks_json|sources_json|seo_title|meta_description/i);
    }
    const directoryListQueries = database.queries.filter(({ sql }) => /FROM directory_profiles/i.test(sql) && /LIMIT \?/i.test(sql));
    assert.ok(directoryListQueries.length > 0);
    for (const { sql } of directoryListQueries) {
      assert.doesNotMatch(sql, /SELECT\s+\*/i);
      // The one allowed scalar JSON extraction carries review state; full source_data_json must not be selected.
      const withoutReviewScalar = sql.replace(/json_extract\(source_data_json, '\$\._psipedia_profile_review_reviewed_at'\)/gi, "");
      assert.doesNotMatch(withoutReviewScalar, /description|qualifications_json|source_data_json|internal_email/i);
    }

    const articleDetail = await worker.fetch(adminRequest("/admin/clanky/7"), bindings, context);
    assert.equal(articleDetail.status, 200);
    const articleDetailHtml = await articleDetail.text();
    assert.match(articleDetailHtml, /Upraviť článok/);
    assert.match(articleDetailHtml, /Testovací článok/);
    // The editor shell renders on the server; its rich-text surface mounts on the client.
    // The following shell and source assertions cover the actual editor contract.
    assert.doesNotMatch(articleDetailHtml, /Súvislý editor \(Word štýl\)/);
    // The Blocks tab is not initially selected in the Editor Workspace. The
    // HTML smoke verifies the editor shell; block labels and CTA safety are
    // covered at their canonical source rather than requiring hidden controls.
    assert.match(articleDetailHtml, /data-admin-editor-section/);
    const blockDefinitions = readFileSync(new URL("../lib/article-blocks.ts", import.meta.url), "utf8");
    assert.match(blockDefinitions, /source: "Zdroj"/);
    assert.match(blockDefinitions, /cta: "CTA"/);
    assert.match(blockDefinitions, /buttonText: "Pozrieť produkt"/);
    const publicCalloutSource = readFileSync(new URL("../components/public-visual-system/public-article-callout.tsx", import.meta.url), "utf8");
    assert.match(publicCalloutSource, /sponsored nofollow/);
    assert.match(publicCalloutSource, /Partnerský odkaz/);
    // The Word-style editor is a client-mounted surface. SSR provides its
    // navigation and editor shell; the editable Tiptap node appears on
    // hydration. Verify the source contract instead of demanding client-only
    // attributes from the server-rendered HTML.
    const tiptapSource = readFileSync(new URL("../components/admin-tiptap-article-editor.tsx", import.meta.url), "utf8");
    assert.match(tiptapSource, /data-admin-tiptap-rich-text/);
    assert.match(tiptapSource, /data-admin-rich-text-editor/);
    assert.match(tiptapSource, /aria-label="Spoločná lišta formátovania článku"/);
    assert.match(tiptapSource, /formattingSection && <TiptapSharedToolbar/);
    assert.doesNotMatch(articleDetailHtml, /aria-label="Formátovanie textu"/);
    assert.doesNotMatch(articleDetailHtml, /Prázdny riadok vytvorí na webe nový odsek/);

    const profileDetail = await worker.fetch(adminRequest("/admin/adresar/9"), bindings, context);
    assert.equal(profileDetail.status, 200);
    const profileDetailHtml = await profileDetail.text();
    assert.match(profileDetailHtml, /Upraviť profil/);
    assert.match(profileDetailHtml, /Testovací kynologický klub/);

    const articlePayload = {
      title: "Nový testovací článok",
      slug: "novy-testovaci-clanok",
      excerpt: "Dostatočne dlhý perex nového testovacieho článku.",
      category: "Výcvik",
      portalSection: "clanky",
      status: "draft",
      accent: "forest",
      author: "Redakcia Psipedia",
      intro: "Dostatočne dlhý úvod nového testovacieho článku.",
      takeaway: "Dôležité posolstvo testovacieho článku.",
      blocks: [
        { id: "text-1", type: "text", content: "Obsah nového testovacieho článku.", alignment: "left" },
        { id: "cta-1", type: "cta", text: "Odporúčaná pomôcka.", buttonText: "Pozrieť produkt", url: "https://example.com/produkt", newTab: true, sponsored: true },
      ],
    };
    const created = await worker.fetch(adminRequest("/api/admin/articles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(articlePayload),
    }), bindings, context);
    assert.equal(created.status, 201);
    const createdArticle = (await created.json()).article;
    assert.equal(createdArticle.id, 7);
    assert.ok(createdArticle.updatedAt, "created article must expose the version token");
    const createArticleQuery = database.queries.find(({ sql }) => /INSERT INTO managed_articles/i.test(sql));
    const storedBlocks = createArticleQuery?.bindings.find((value) => typeof value === "string" && value.includes('"type":"cta"'));
    assert.match(storedBlocks ?? "", /"buttonText":"Pozrieť produkt"/);
    assert.match(storedBlocks ?? "", /"sponsored":true/);

    database.queries.length = 0;
    const saved = await worker.fetch(adminRequest("/api/admin/articles/7", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...articlePayload, expectedUpdatedAt: createdArticle.updatedAt }),
    }), bindings, context);
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).article.id, 7);
    assert.equal(database.queries.filter(({ sql }) => /SELECT \* FROM managed_articles WHERE id = \?/i.test(sql)).length, 1);
    assert.equal(database.queries.filter(({ sql }) => /UPDATE managed_articles SET/i.test(sql)).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(runtimeEnv)) delete runtimeEnv[key];
    Object.assign(runtimeEnv, previousRuntimeEnv);
  }
});

renderedTest("renders the news portal and stable topic URLs without published news", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("news-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const news = await worker.fetch(new Request("http://localhost/novinky", { headers: { accept: "text/html" }, redirect: "manual" }), bindings, context);
  assert.equal(news.status, 200);
  const newsHtml = await news.text();
  assert.match(newsHtml, /Novinky zo sveta psov/);
  assert.match(newsHtml, /Prvé správy pripravujeme/);

  const landing = await worker.fetch(new Request("http://localhost/clanky", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(landing.status, 200);
  const landingHtml = await landing.text();
  assert.match(landingHtml, /Všetky články/);

  const science = await worker.fetch(new Request("http://localhost/novinky/veda-a-zdravie", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(science.status, 200);
  const scienceHtml = await science.text();
  // The topic archive now uses its public category heading, not the retired
  // static editorial guidance callout.
  assert.match(scienceHtml, /Veda a zdravie/);
  assert.match(scienceHtml, /Prvú správu pripravujeme/);
});

renderedTest("renders the community news-tip workflow on its own stable URL", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("news-tip-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const news = await worker.fetch(new Request("http://localhost/novinky", { headers: { accept: "text/html" }, redirect: "manual" }), bindings, context);
  assert.equal(news.status, 200);

  const tipPage = await worker.fetch(new Request("http://localhost/novinky/poslat-tip", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(tipPage.status, 200);
  const tipHtml = await tipPage.text();
  assert.match(tipHtml, /Pošli tip Psipedii/);
  assert.match(tipHtml, /Čo by sme mali preveriť/);
  assert.match(tipHtml, /Odoslať tip redakcii/);
  assert.match(tipHtml, /Tip nie je automaticky článok/);
});

renderedTest("searches the whole portal on a dedicated results URL", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("search-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const response = await worker.fetch(
    new Request("http://localhost/hladat?q=labrador", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Čo hľadáš/);
  assert.match(html, /Výsledky pre/);
  assert.match(html, /Labradorský retriever/);
  assert.match(html, /Plemeno/);
  assert.match(html, /Prvý rok labradora/);
  assert.match(html, /Článok/);
  assert.match(html, /<meta[^>]+name="robots"[^>]+content="noindex, follow"/i);
});

renderedTest("renders article freshness and expert sources", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("article-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/starostlivost/ako-vybrat-granule-bez-marketingovych-mytov", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Aktualizované/);
  assert.match(html, /Zdroje a literatúra/);
  const sourcesDisclosure = html.match(/<details\b[^>]*\bdata-article-sources(?:="[^"]*")?[^>]*>/);
  assert.ok(sourcesDisclosure, "Sources must render in a native disclosure");
  assert.doesNotMatch(sourcesDisclosure[0], /\sopen(?:[\s=>])/);
  assert.match(html, /2 použité zdroje/);
  assert.match(html, /<nav[^>]*aria-label="Obsah článku"/);
  assert.doesNotMatch(html, /<details[^>]*><summary>Obsah článku<\/summary>/);
  assert.match(html, /Ďalšie články k téme/);
  assert.match(html, /WSAVA: Global Nutrition Guidelines/);
  assert.match(html, /"dateModified":"2026-08-16"/);
  assert.doesNotMatch(html, /\| Psipedia(?:\.sk)? \| Psipedia\.sk/);
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.article-blocks\s*>\s*ul\s*\{[^}]*list-style:\s*disc outside/s);
  assert.match(css, /\.article-blocks\s*>\s*ol\s*\{[^}]*list-style:\s*decimal outside/s);
  const adminCss = readFileSync(new URL("../app/admin/admin-root-extracted.css", import.meta.url), "utf8");
  assert.match(adminCss, /\.admin-section-nav\s*\{[^}]*position:\s*sticky[^}]*top:\s*76px/s);
});

renderedTest("redirects an old article URL to its portal section URL", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("redirect-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/clanky/ako-vybrat-granule-bez-marketingovych-mytov", {
      headers: { accept: "text/html" },
      redirect: "manual",
    }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );

  // Canonical article URL changes are permanent redirects (Next.js 308).
  assert.equal(response.status, 308);
  assert.equal(new URL(response.headers.get("location")).pathname, "/starostlivost/ako-vybrat-granule-bez-marketingovych-mytov");
});

renderedTest("renders portal sections and the functional directory on stable URLs", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("portal-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const events = await worker.fetch(new Request("http://localhost/podujatia", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(events.status, 200);
  const eventsHtml = await events.text();
  assert.match(eventsHtml, /Kalendár podujatí/);
  assert.match(eventsHtml, /href="\/podujatia\/vystavy"/);
  assert.match(eventsHtml, /Výstavy/);

  const calendar = await worker.fetch(new Request("http://localhost/podujatia/kalendar", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(calendar.status, 200);
  const calendarAliasHtml = await calendar.text();
  assert.match(calendarAliasHtml, /Čo sa deje|Kalendár podujatí/);
  assert.doesNotMatch(calendarAliasHtml, /event-calendar-hero--photo|section-hero-photo/);

  const trainers = await worker.fetch(new Request("http://localhost/adresar/treneri", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(trainers.status, 200);
  const trainersHtml = await trainers.text();
  assert.match(trainersHtml, /Služby pre psov|Psí tréneri/);
  assert.match(trainersHtml, /Psí tréneri a psie školy/);
  // SERVICES-V2 uses a single accessible search above the navigable filters/results.
  assert.match(trainersHtml, /data-unified-hero-portal-search/);
  assert.match(trainersHtml, /data-public-search-form="services"/);
  assert.match(trainersHtml, /Hľadať.*alebo mesto/);
  assert.match(trainersHtml, /data-directory-filter-form/);
  assert.match(trainersHtml, /data-directory-results/);
  assert.match(trainersHtml, /Mesto\/obec/);
  assert.match(trainersHtml, /Zoradenie/);
  assert.doesNotMatch(trainersHtml, /Koho hľadáš/);

  const directory = await worker.fetch(new Request("http://localhost/adresar", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(directory.status, 200);
  const directoryHtml = await directory.text();
  assert.match(directoryHtml, /Služby pre psov/);
  assert.match(directoryHtml, /Veterinári/);
  assert.match(directoryHtml, /Hotely a opatrovanie/);
  assert.match(directoryHtml, /Adresár služieb/);
  assert.doesNotMatch(directoryHtml, /Služby pre psov na jednom mieste/);
  // SERVICES-V2 has one shared category navigator, one main search and filterable results.
  assert.match(directoryHtml, /data-directory-category-navigation/);
  assert.match(directoryHtml, /href="\/adresar\/veterinari"/);
  assert.match(directoryHtml, /data-unified-hero-portal-search/);
  assert.match(directoryHtml, /data-public-search-form="services"/);
  assert.match(directoryHtml, /Hľadať veterinára, trénera, salón alebo mesto/);
  assert.match(directoryHtml, /data-directory-filter-form/);
  // Clean landing shows five real published profiles per category; filtered
  // requests and category URLs retain the existing full DirectoryResults list.
  assert.match(directoryHtml, /data-directory-category-previews/);
  assert.match(directoryHtml, /Zobraziť kategóriu/);
  assert.match(directoryHtml, /data-directory-map-cta/);
  assert.match(directoryHtml, /data-directory-provider-cta/);
  assert.match(directoryHtml, /Poskytuješ služby pre psov/);
  assert.match(directoryHtml, /Fyzioterapia/);
  assert.doesNotMatch(directoryHtml, /data-directory-category-overview|Hlavné kategórie|Ďalšie kategórie služieb|Rýchly výber/);
  assert.doesNotMatch(directoryHtml, /directory-hero--photo/);
  assert.doesNotMatch(directoryHtml, /Profily v adresári/);

  const legacySchools = await worker.fetch(new Request("http://localhost/adresar/psie-skoly", { headers: { accept: "text/html" }, redirect: "manual" }), bindings, context);
  assert.equal(legacySchools.status, 301);
  assert.equal(new URL(legacySchools.headers.get("location")).pathname, "/adresar/treneri");

  for (const category of ["veterinari", "treneri", "kynologicke-kluby", "chovatelske-kluby", "chovatelske-stanice", "salony-a-sluzby", "hotely-a-opatrovanie", "vencenie", "fyzioterapia", "dalsie-sluzby"]) {
    const response = await worker.fetch(new Request(`http://localhost/adresar/${category}`, { headers: { accept: "text/html" } }), bindings, context);
    assert.equal(response.status, 200, category);
    const html = await response.text();
    assert.match(html, /Kraj/);
    assert.match(html, /Okres/);
    assert.match(html, /Mesto\/obec/);
    assert.doesNotMatch(html, /source_data_json|import_key|Overené Psipediou|Stav overenia/);
  }
});

renderedTest("renders the care hub, urgent guidance and topic-specific articles", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("care-portal-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const hub = await worker.fetch(new Request("http://localhost/starostlivost", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(hub.status, 200);
  const hubHtml = await hub.text();
  assert.match(hubHtml, /Zdravie a starostlivosť/);
  assert.match(hubHtml, /Má pes akútny problém/);
  assert.match(hubHtml, /Čo riešiš/);
  assert.match(hubHtml, /Užitočné služby a pokračovanie/);
  assert.match(hubHtml, /Nájsť veterinára/);
  assert.doesNotMatch(hubHtml, /portal-hero--photo/);
  assert.doesNotMatch(hubHtml, /portal-hero-photo/);

  const nutrition = await worker.fetch(new Request("http://localhost/starostlivost/vyziva", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(nutrition.status, 200);
  const nutritionHtml = await nutrition.text();
  // Care topic pages show only topic-scoped articles below a compact category selector.
  assert.match(nutritionHtml, /data-section-public-topic-body/);
  assert.match(nutritionHtml, /data-section-content-list/);
  assert.match(nutritionHtml, /Články v oblasti/);
  assert.match(nutritionHtml, /Ako vybrať granule bez marketingových mýtov/);
  assert.doesNotMatch(nutritionHtml, /Chôdza pri nohe bez ťahania/);

  const editorSource = readFileSync(new URL("../components/admin-section-editor.tsx", import.meta.url), "utf8");
  assert.match(editorSource, /Najčastejšie otázky/);
  assert.match(editorSource, /Pripnuté články/);
  assert.match(editorSource, /Meta description/);
  const articleEditorSource = readFileSync(new URL("../components/admin-article-editor.tsx", import.meta.url), "utf8");
  assert.match(articleEditorSource, /article-portal-area/);
  assert.match(articleEditorSource, /managedSections/);
  assert.match(articleEditorSource, /areasFor/);
});

renderedTest("renders the activities hub, safe-start guidance and activity admin fields", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("activities-portal-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const hub = await worker.fetch(new Request("http://localhost/aktivity", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(hub.status, 200);
  const hubHtml = await hub.text();
  assert.match(hubHtml, /Výcvik a aktivity/);
  assert.match(hubHtml, /data-section-topic-groups/);
  assert.match(hubHtml, /Hľadať v sekcii/);
  assert.match(hubHtml, /Užitočné služby a pokračovanie/);
  assert.match(hubHtml, /Kynologické kluby/);

  const sports = await worker.fetch(new Request("http://localhost/aktivity/psie-sporty", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(sports.status, 200);
  const sportsHtml = await sports.text();
  assert.match(sportsHtml, /data-section-public-topic-body/);
  assert.match(sportsHtml, /Články v oblasti/);
  assert.match(sportsHtml, /Bezpečný pohyb/);
  assert.match(sportsHtml, /Aport: od naháňačky k spoľahlivému odovzdaniu do ruky/);

  const editorSource = readFileSync(new URL("../components/admin-section-editor.tsx", import.meta.url), "utf8");
  assert.match(editorSource, /Obsah oblasti výcviku a aktivít/);
  assert.match(editorSource, /Kontakty a súvisiace služby/);
  const articleEditorSource = readFileSync(new URL("../components/admin-article-editor.tsx", import.meta.url), "utf8");
  assert.match(articleEditorSource, /article-portal-area/);
  assert.match(articleEditorSource, /managedSections/);
  const portalSource = readFileSync(new URL("../lib/portal.ts", import.meta.url), "utf8");
  assert.match(portalSource, /slug: "trening", label: "Tréning"/);
  const articleStoreSource = readFileSync(new URL("../lib/article-store.ts", import.meta.url), "utf8");
  assert.match(articleStoreSource, /Vyber oblasť v sekcii Výcvik a aktivity/);
});

renderedTest("renders the puppy journey, practical topic guidance and puppy admin fields", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("puppy-portal-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const hub = await worker.fetch(new Request("http://localhost/steniatka", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(hub.status, 200);
  const hubHtml = await hub.text();
  assert.match(hubHtml, /data-section-topic-groups/);
  assert.match(hubHtml, /Všetky články z oblasti/);
  assert.match(hubHtml, /Prvé dni doma/);
  assert.match(hubHtml, /Rast a vývoj/);
  assert.match(hubHtml, /Hľadať v sprievodcovi/);
  assert.match(hubHtml, /Výber plemena/);

  const firstDays = await worker.fetch(new Request("http://localhost/steniatka/prve-dni", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(firstDays.status, 200);
  const firstDaysHtml = await firstDays.text();
  // Puppy topic pages also display scoped article lists rather than duplicate guides.
  assert.match(firstDaysHtml, /data-section-public-topic-body/);
  assert.match(firstDaysHtml, /data-section-content-list/);
  assert.match(firstDaysHtml, /Články v oblasti/);

  const editorSource = readFileSync(new URL("../components/admin-section-editor.tsx", import.meta.url), "utf8");
  assert.match(editorSource, /Obsah oblasti Šteniatok/);
  assert.match(editorSource, /Témy tejto fázy/);
  assert.match(editorSource, /Dôležité pre túto fázu/);
  const articleEditorSource = readFileSync(new URL("../components/admin-article-editor.tsx", import.meta.url), "utf8");
  assert.match(articleEditorSource, /article-portal-area/);
  assert.match(articleEditorSource, /managedSections/);
});

renderedTest("filters a directory category on the server and keeps verification data private", async () => {
  const database = createAdminMockDatabase();
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  const previousRuntimeEnv = { ...runtimeEnv };
  Object.assign(runtimeEnv, { DB: database });
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("directory-filter-test", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);
    const bindings = { DB: database, ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
    const context = { waitUntil() {}, passThroughOnException() {} };

    const list = await worker.fetch(new Request("http://localhost/adresar/kynologicke-kluby?q=zlate+moravce", { headers: { accept: "text/html" } }), bindings, context);
    assert.equal(list.status, 200);
    const listHtml = await list.text();
    assert.match(listHtml, /Testovací kynologický klub/);
    assert.match(listHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/adresar\/kynologicke-kluby"/);
    assert.doesNotMatch(listHtml, /rel="canonical"[^>]+(?:\?|&amp;)q=/);
    assert.doesNotMatch(listHtml, /Koho hľadáš/);
    assert.doesNotMatch(listHtml, /Overený profil/);
    const filteredQuery = database.queries.find(({ sql, bindings: values }) => /search_text LIKE/i.test(sql) && /LIMIT \? OFFSET \?/i.test(sql) && values.includes("%zlate moravce%"));
    assert.ok(filteredQuery);
    assert.doesNotMatch(filteredQuery.sql, /SELECT\s+\*/i);
    assert.match(filteredQuery.sql, /LIMIT \? OFFSET \?/i);

    const detail = await worker.fetch(new Request("http://localhost/adresar/kynologicke-kluby/testovaci-klub", { headers: { accept: "text/html" } }), bindings, context);
    assert.equal(detail.status, 200);
    const detailHtml = await detail.text();
    assert.doesNotMatch(detailHtml, /Overenie údajov|Dátum overenia|Zobraziť zdroj|Overený profil|Stav overenia|Čiastočne overené|interný test|source_data_json|import_key/);
    assert.match(detailHtml, /Bratislava I/);
    assert.match(detailHtml, /tel:\+421900111222/);
    assert.match(detailHtml, /mailto:klub@example.com/);
    // Textová verejná adresa sama o sebe nesmie vytvoriť exact navigáciu.
    assert.doesNotMatch(detailHtml, />Navigovať<\/a>/);
    assert.doesNotMatch(detailHtml, /href="\/adresar\/kynologicke-kluby\?region=/);
    assert.doesNotMatch(detailHtml, /href="\/adresar\/kynologicke-kluby\/kraj\/bratislavsky"/); // one mock profile stays below the clean-landing index threshold
    assert.match(detailHtml, /Bratislavský kraj/);
    assert.match(detailHtml, /Spravujete tento profil\?/);
    // Since public correction form retirement (step 1/10), only Partner
    // management is available; anonymous edits must not be offered.
    assert.doesNotMatch(detailHtml, /Navrhnúť opravu údajov|partner-profile-correction-heading/);
    assert.match(detailHtml, /Spravovať tento profil/);
    assert.match(detailHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/adresar\/kynologicke-kluby\/testovaci-klub"/);
    assert.match(detailHtml, /"BreadcrumbList"/);
    assert.match(detailHtml, /"@type":"Organization"/);
    assert.doesNotMatch(detailHtml, /\| Psipedia(?:\.sk)? \| Psipedia\.sk/);
    assert.doesNotMatch(detailHtml, /Ste majiteľom tohto profilu/);
  } finally {
    for (const key of Object.keys(runtimeEnv)) delete runtimeEnv[key];
    Object.assign(runtimeEnv, previousRuntimeEnv);
  }
});

renderedTest("renders the functional event calendar and type view", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("events-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const calendar = await worker.fetch(new Request("http://localhost/podujatia/kalendar", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(calendar.status, 200);
  const calendarHtml = await calendar.text();
  assert.match(calendarHtml, /Kalendár podujatí/);
  // The local event search is now owned by the main Events landing, not the calendar alias.
  const landing = await worker.fetch(new Request("http://localhost/podujatia", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Názov podujatia, mesto, miesto alebo organizátor/);
  assert.match(calendarHtml, /<a[^>]*href="\/podujatia\?termin=ukoncene"[^>]*>\s*<span>Ukončené<\/span>\s*<\/a>/);
  assert.match(calendarHtml, /<a[^>]*href="\/podujatia\?termin=vsetky"[^>]*>\s*<span>Všetky<\/span>\s*<\/a>/);
  assert.match(calendarHtml, /Nenašli sme zhodu/);

  const shows = await worker.fetch(new Request("http://localhost/podujatia/vystavy", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(shows.status, 200);
  assert.match(await shows.text(), /Výstavy psov/);

  const pastShows = await worker.fetch(new Request("http://localhost/podujatia/vystavy?termin=ukoncene", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(pastShows.status, 200);
  const pastShowsHtml = await pastShows.text();
  assert.match(pastShowsHtml, /<meta name="robots" content="noindex, follow"/);
  assert.match(pastShowsHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/podujatia\/vystavy"/);
  assert.match(pastShowsHtml, /<a[^>]*href="\/podujatia\/vystavy\?termin=ukoncene"[^>]*aria-current="page"[^>]*>\s*<span>Ukončené<\/span>\s*<\/a>/);
  assert.match(pastShowsHtml, /<a[^>]*href="\/podujatia\/vystavy\?termin=vsetky"[^>]*>\s*<span>Všetky<\/span>\s*<\/a>/);
});

renderedTest("renders the help portal, stable category URL and emergency guide", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("help-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const help = await worker.fetch(new Request("http://localhost/pomoc-psom", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(help.status, 200);
  const helpHtml = await help.text();
  assert.doesNotMatch(helpHtml, /Pomoc psom · tam, kde ju treba/);
  // Check user-facing copy, not generated JS/CSS asset hashes (e.g. DiWIPHA7).
  const helpVisibleText = helpHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(helpVisibleText, /Rýchle vstupy používajú existujúce verejné kategórie|synchronizované|\b(?:WIP|TODO)\b/i);
  assert.match(helpHtml, /Kategórie pomoci/);
  assert.match(helpHtml, /Zapoj sa do pomoci psom/);
  assert.match(helpHtml, /Postup krok za krokom/);
  assert.match(helpHtml, /<h1 data-section-hero-title[^>]*>Pomoc psom<\/h1>/);
  assert.match(helpHtml, /Zbierky a výzvy/);
  assert.match(helpHtml, /Vyberte, čo chcete riešiť/);
  assert.match(helpHtml, /Adopcie, útulky, stratené a nájdené psy, dočasná opatera a zbierky na jednom mieste\./);
  assert.doesNotMatch(helpHtml, /Hlavný prehľad ukazuje len výber aktuálnych možností/);
  assert.match(helpHtml, /Ďalšie prípady a organizácie nájdeš v úplnom prehľade kategórie\./);
  assert.doesNotMatch(helpHtml, /V tejto kategórii momentálne nemáme nový publikovaný záznam\./);
  assert.match(helpHtml, /"CollectionPage"/);
  assert.match(helpHtml, /"BreadcrumbList"/);
  assert.doesNotMatch(helpHtml, /"verified"/i);
  assert.doesNotMatch(helpHtml, /help-hero--photo/);

  const cleanHelpCategory = await worker.fetch(new Request("http://localhost/pomoc-psom/zbierky", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(cleanHelpCategory.status, 200);
  const cleanHelpCategoryHtml = await cleanHelpCategory.text();
  assert.match(cleanHelpCategoryHtml, /<meta name="robots" content="noindex, follow"/);
  assert.doesNotMatch(cleanHelpCategoryHtml, /"CollectionPage"/);
  assert.match(cleanHelpCategoryHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/pomoc-psom\/zbierky"/);

  const archivedHelpCategory = await worker.fetch(new Request("http://localhost/pomoc-psom/zbierky?stav=vsetky", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(archivedHelpCategory.status, 200);
  const archivedHelpCategoryHtml = await archivedHelpCategory.text();
  assert.match(archivedHelpCategoryHtml, /<meta name="robots" content="noindex, follow"/);
  assert.match(archivedHelpCategoryHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/pomoc-psom\/zbierky"/);
  assert.doesNotMatch(archivedHelpCategoryHtml, /rel="canonical"[^>]+stav=vsetky/);

  const adoption = await worker.fetch(new Request("http://localhost/pomoc-psom/adopcia", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(adoption.status, 200);
  assert.match(await adoption.text(), /Psy na adopciu/);

  const guide = await worker.fetch(new Request("http://localhost/pomoc-psom/nahlasit-psa-v-nudzi", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(guide.status, 200);
  const guideHtml = await guide.text();
  assert.match(guideHtml, /Našiel si psa v núdzi/);
  assert.match(guideHtml, /Najprv bezpečnosť/);
  assert.match(guideHtml, /Nájsť útulok alebo organizáciu/);
});

renderedTest("renders the breed comparison with two distinct defaults", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("comparison-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/porovnat-plemena", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Porovnávač plemien/);
  assert.match(html, /Labradorský retriever/);
  assert.match(html, /Border kólia/);
  assert.match(html, /FCI skupina/);
  assert.match(html, /Vymeniť poradie plemien/);
});

renderedTest("renders the atlas in all ten FCI groups with breed photos", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("atlas-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/plemena?fciGroup=1&fciSection=1", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /rel="canonical" href="https:\/\/psipedia\.sk\/plemena"/);
  assert.doesNotMatch(html, /rel="canonical"[^>]+fci(?:Group|Section)=/);
  assert.match(html, /Atlas FCI/);
  assert.match(html, /FCI skupina 1/);
  assert.match(html, /FCI skupina 10/);
  assert.match(html, /Austrálsky ovčiak/);
  assert.match(html, /Bernský salašnícky pes/);
  assert.match(html, /Bígl/);
  assert.match(html, /Whippet/);
  assert.match(html, /\/images\/breeds\/whippet\.webp/);
  assert.match(html, /Oficiálna nomenklatúra FCI/);
});

renderedTest("renders the public legal centre and privacy controls", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("legal-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const legal = await worker.fetch(new Request("http://localhost/pravne-informacie", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(legal.status, 200);
  const legalHtml = await legal.text();
  assert.match(legalHtml, /Právne informácie/);
  assert.match(legalHtml, /Ako funguje portál/);
  assert.match(legalHtml, /Partner účet slúži na správu profilov a podujatí/);
  assert.match(legalHtml, /Prevádzkovateľ/);

  const privacy = await worker.fetch(new Request("http://localhost/sukromie", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(privacy.status, 200);
  const privacyHtml = await privacy.text();
  assert.match(privacyHtml, /Ochrana osobných údajov/);
  assert.match(privacyHtml, /Aké údaje a prečo spracúvame/);
  assert.match(privacyHtml, /Partner účet a správa profilov/);
  assert.match(privacyHtml, /Prihlásenie cez Google/);
  assert.match(privacyHtml, /Google heslo Psipedia nedostáva/);
  assert.match(privacyHtml, /Cloudflare Turnstile/);
  assert.match(privacyHtml, /E-maily Partner účtu/);
  assert.doesNotMatch(privacyHtml, /zatiaľ nie je verejne spustená/i);
  assert.match(privacyHtml, /Cookies a lokálne úložisko/);

  const cookies = await worker.fetch(new Request("http://localhost/cookies", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(cookies.status, 200);
  const cookiesHtml = await cookies.text();
  assert.match(cookiesHtml, /Cookies a lokálne úložisko/);
  assert.match(cookiesHtml, /Bez tvojho súhlasu sa služba nenačíta/i);

  const terms = await worker.fetch(new Request("http://localhost/podmienky-pouzivania", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(terms.status, 200);
  const termsHtml = await terms.text();
  assert.match(termsHtml, /Podmienky používania/);
  assert.match(termsHtml, /Partner účet/);
  assert.match(termsHtml, /jednorazovým odkazom zaslaným e-mailom/);
  assert.match(termsHtml, /heslom alebo jednorazovým odkazom zaslaným/);
  assert.match(termsHtml, /prihlásenie cez Google/);
  assert.match(termsHtml, /samo osebe nezakladá právo spravovať konkrétny profil/);
  assert.match(termsHtml, /Deaktivácia Partner účtu/);
  assert.doesNotMatch(termsHtml, /zatiaľ nie je verejne spustená/i);

  const corrections = await worker.fetch(new Request("http://localhost/opravy-a-podnety", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(corrections.status, 200);
  assert.match(await corrections.text(), /Opravy a podnety/);
});

renderedTest("publishes search-engine and ChatGPT discovery endpoints", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("seo-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const bindings = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };

  const robots = await worker.fetch(new Request("http://localhost/robots.txt"), bindings, context);
  assert.equal(robots.status, 200);
  const robotsText = await robots.text();
  assert.match(robotsText, /User-Agent: OAI-SearchBot/i);
  assert.match(robotsText, /User-Agent: ChatGPT-User/i);
  assert.match(robotsText, /User-Agent: GPTBot/i);
  assert.match(robotsText, /User-Agent: Googlebot/i);
  const oaiBlock = robotsText.split(/User-Agent:/i).find((block) => /OAI-SearchBot/i.test(block)) ?? "";
  assert.match(oaiBlock, /Disallow: \/admin\//i);
  assert.match(oaiBlock, /Disallow: \/api\//i);
  assert.match(oaiBlock, /Disallow: \/hladat/i);
  assert.match(oaiBlock, /Disallow: \/oblubene/i);
  assert.match(robotsText, /Sitemap: https:\/\/psipedia\.sk\/sitemap\.xml/i);
  assert.match(robotsText, /Sitemap: https:\/\/psipedia\.sk\/news-sitemap\.xml/i);

  const { urls, documents } = await readPublicSitemap({
    requireIndex: true,
    getXml: async (path) => {
      const response = await worker.fetch(new Request(`http://localhost${path}`), bindings, context);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type") ?? "", /xml/i);
      return response.text();
    },
  });
  assert.equal(new Set(urls).size, urls.length);
  assert.match(documents.get("/sitemap-breeds.xml") ?? "", /border-kolia/);
  assert.match(documents.get("/sitemap-articles.xml") ?? "", /ako-vybrat-granule-bez-marketingovych-mytov/);
  const sitemapText = [...documents.values()].join("\n");
  assert.match(sitemapText, /https:\/\/psipedia\.sk\/plemena\/ovciarske-a-pastierske\/border-kolia/);
  assert.match(sitemapText, /https:\/\/psipedia\.sk\/starostlivost\/ako-vybrat-granule-bez-marketingovych-mytov/);
  assert.match(sitemapText, /https:\/\/psipedia\.sk\/adresar\/treneri/);
  assert.doesNotMatch(sitemapText, /https:\/\/psipedia\.sk\/adresar\/psie-skoly/);
  assert.doesNotMatch(sitemapText, /<loc>[^<]*\?/i);
  assert.doesNotMatch(sitemapText, /<loc>https:\/\/psipedia\.sk\/(?:admin|api|hladat|oblubene)(?:\/|<)/i);

  const feed = await worker.fetch(new Request("http://localhost/feed.xml"), bindings, context);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type") ?? "", /application\/rss\+xml/i);
  const feedText = await feed.text();
  assert.match(feedText, /<rss version="2\.0"/);
  assert.match(feedText, /xmlns:media="http:\/\/search\.yahoo\.com\/mrss\/"/);
  assert.match(feedText, /<media:content url="https:\/\//);
  assert.doesNotMatch(feedText, /<enclosure\b/);
  assert.match(feedText, /Prvý rok labradora/);
  assert.match(feedText, /https:\/\/psipedia\.sk\/steniatka\/prvy-rok-labradora-mesiac-po-mesiaci/);

  const article = await worker.fetch(new Request("http://localhost/starostlivost/ako-vybrat-granule-bez-marketingovych-mytov", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(article.status, 200);
  const articleHtml = await article.text();
  assert.match(articleHtml, /rel="canonical" href="https:\/\/psipedia\.sk\/starostlivost\/ako-vybrat-granule-bez-marketingovych-mytov"/);
  assert.match(articleHtml, /"mainEntityOfPage"/);
  assert.match(articleHtml, /"BreadcrumbList"/);
  assert.match(articleHtml, /max-image-preview:large/i);
  assert.doesNotMatch(articleHtml, /\| Psipedia(?:\.sk)? \| Psipedia\.sk/);

  const missing = await worker.fetch(new Request("http://localhost/seo-2-definitely-missing", { headers: { accept: "text/html" } }), bindings, context);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /<meta(?=[^>]*\bname=["']robots["'])(?=[^>]*\bcontent=["'][^"']*\bnoindex\b[^"']*["'])[^>]*>/i);
});

renderedTest("reviewer auth document shell carries the RSC route without invalid referrer metadata", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("reviewer-auth-render-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const context = { waitUntil() {}, passThroughOnException() {} };
  const bindings = {
    TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  };
  const path = "http://localhost/recenzia/prihlasenie?returnTo=" + encodeURIComponent(
    "/recenzia/napisat?resourceId=render-reviewer-auth",
  );

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await worker.fetch(
      new Request(path, { headers: { accept: "text/html" } }),
      bindings,
      context,
    );
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /__VINEXT_RSC_NAV__/);
    assert.ok(html.includes('"pathname":"/recenzia/prihlasenie"'));
    assert.match(html, /<title>Prístup k profilovej recenzii \| Psipedia\.sk<\/title>/i);
    assert.match(html, /<meta[^>]+name="robots"[^>]+content="noindex, nofollow"/i);
    assert.doesNotMatch(html, /name="referrer"[^>]+content="Redakcia Psipedia"/i);
  }
});

renderedTest("public media URL supports faithful HEAD through compiled Worker routing", async () => {
  const calls = [];
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 42, 43]);
  const key = "articles/media-head-fixture.png";
  const metadata = {
    size: bytes.length,
    httpEtag: '"rendered-public-image"',
    writeHttpMetadata(headers) { headers.set("Content-Type", "image/png"); },
  };
  const bucket = {
    async head(found) { calls.push(["head", found]); return found === key ? metadata : null; },
    async get(found) {
      calls.push(["get", found]);
      return found === key ? { ...metadata, body: new Blob([bytes]).stream() } : null;
    },
  };
  const runtimeEnv = (globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {});
  const previousRuntimeEnv = { ...runtimeEnv };
  Object.assign(runtimeEnv, { BUCKET: bucket });
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("public-media-head", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);
    const bindings = { BUCKET: bucket, ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
    const context = { waitUntil() {}, passThroughOnException() {} };
    const fetch = (path, method) => worker.fetch(new Request("http://localhost" + path, { method, headers: { accept: "image/png" } }), bindings, context);

    const head = await fetch("/media/" + key, "HEAD");
    assert.equal(head.status, 200);
    assert.deepEqual(calls, [["head", key]]);
    assert.equal(await head.text(), "");
    const get = await fetch("/media/" + key, "GET");
    assert.equal(get.status, 200);
    assert.deepEqual(new Uint8Array(await get.arrayBuffer()), bytes);
    for (const [name, value] of [
      ["content-type", "image/png"], ["content-length", String(bytes.length)],
      ["etag", '"rendered-public-image"'], ["x-content-type-options", "nosniff"],
      ["cache-control", "public, max-age=31536000, immutable"],
    ]) {
      assert.equal(head.headers.get(name), value, name);
      assert.equal(get.headers.get(name), value, name);
    }

    calls.length = 0;
    for (const path of ["/media/safe/private.png", "/media/quarantine%2Fprivate.png", "/media/quality-missing-candidates%2Fprivate.png"]) {
      for (const method of ["HEAD", "GET"]) assert.equal((await fetch(path, method)).status, 404, method + " " + path);
    }
    assert.deepEqual(calls, [], "the routed response must reject private prefixes before bucket access");
    assert.equal((await fetch("/media/articles/missing.png", "HEAD")).status, 404);
    assert.deepEqual(calls, [["head", "articles/missing.png"]]);
  } finally {
    for (const name of Object.keys(runtimeEnv)) delete runtimeEnv[name];
    Object.assign(runtimeEnv, previousRuntimeEnv);
  }
});
