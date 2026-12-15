import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { hasHomepageRealImage, HOMEPAGE_REAL_IMAGE_SQL } from "../lib/homepage-media.ts";
import {
  directoryLegacyDistrictSql,
  directoryEffectiveDistrictSql,
} from "../lib/directory-public-source-contract.ts";

const repoFile = async (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const cases = [
  {
    id: 1,
    status: "published",
    image_url: "/media/events/2026/real.webp",
    image_key: "events/2026/real.webp",
  },
  { id: 2, status: "published", image_url: null, image_key: null },
  { id: 3, status: "published", image_url: "/images/hero-labrador.webp", image_key: null },
  {
    id: 4,
    status: "draft",
    image_url: "/media/events/2026/draft.webp",
    image_key: "events/2026/draft.webp",
  },
  {
    id: 5,
    status: "published",
    image_url: "/media/safe/secret.webp",
    image_key: "safe/secret.webp",
  },
  {
    id: 6,
    status: "published",
    image_url: "/media/quarantine/not-approved.webp",
    image_key: "quarantine/not-approved.webp",
  },
  { id: 7, status: "published", image_url: "https://remote.example/photo.webp", image_key: null },
  {
    id: 8,
    status: "published",
    image_url: "/media/events/2026/mismatch.webp",
    image_key: "events/2026/different.webp",
  },
  {
    id: 9,
    status: "published",
    image_url: "/media/events/2026/second.webp",
    image_key: "events/2026/second.webp",
  },
  {
    id: 10,
    status: "published",
    image_url: "/media/events/2026/third.webp",
    image_key: "events/2026/third.webp",
  },
  {
    id: 11,
    status: "published",
    image_url: "/media/events/2026/fourth.webp",
    image_key: "events/2026/fourth.webp",
  },
];

test("homepage canonical media admits only paired public R2 images, never fallback or restricted keys", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE fixtures (id INTEGER PRIMARY KEY, status TEXT, image_url TEXT, image_key TEXT)",
    );
    const insert = db.prepare(
      "INSERT INTO fixtures(id, status, image_url, image_key) VALUES (?, ?, ?, ?)",
    );
    for (const row of cases) insert.run(row.id, row.status, row.image_url, row.image_key);
    const selected = db.prepare(
      `SELECT id FROM fixtures WHERE status = 'published' AND ${HOMEPAGE_REAL_IMAGE_SQL} ORDER BY id LIMIT ?`,
    );
    assert.deepEqual(
      selected.all(3).map((row) => row.id),
      [1, 9, 10],
    );
    assert.deepEqual(
      selected.all(12).map((row) => row.id),
      [1, 9, 10, 11],
    );
    assert.deepEqual(
      db
        .prepare(`SELECT id FROM fixtures WHERE status = 'draft' AND ${HOMEPAGE_REAL_IMAGE_SQL}`)
        .all()
        .map((row) => row.id),
      [4],
    );
    const empty = db.prepare(
      `SELECT id FROM fixtures WHERE status = 'published' AND id BETWEEN 2 AND 8 AND ${HOMEPAGE_REAL_IMAGE_SQL}`,
    );
    assert.deepEqual(empty.all(), []);
    for (const row of cases) {
      const sqlEligible =
        db
          .prepare(`SELECT count(*) AS n FROM fixtures WHERE id = ? AND ${HOMEPAGE_REAL_IMAGE_SQL}`)
          .get(row.id).n === 1;
      assert.equal(
        hasHomepageRealImage({ imageUrl: row.image_url, imageKey: row.image_key }),
        sqlEligible,
        `JS/SQL disagreement on case ${row.id}`,
      );
    }
  } finally {
    db.close();
  }
});

test("homepage-only reads filter before bounded LIMIT and preserve publication policy", async () => {
  const [directory, events, help, page] = await Promise.all([
    repoFile("lib/directory-store.ts"),
    repoFile("lib/event-store.ts"),
    repoFile("lib/help-store.ts"),
    repoFile("app/page.tsx"),
  ]);
  for (const [source, functionName] of [
    [directory, "getHomepageDirectoryProfilesWithImages"],
    [help, "getHomepageHighlightedHelpCasesWithImages"],
  ]) {
    const segment = source
      .slice(source.indexOf(`export async function ${functionName}`))
      .split("\nexport async function ")[0];
    assert.match(segment, /status = 'published'/);
    assert.match(segment, /HOMEPAGE_REAL_IMAGE_SQL/);
    assert.match(segment, /Math\.min\(12, Math\.trunc\(limit\)\)/);
    assert.match(segment, /ORDER BY[\s\S]*LIMIT \?/);
    assert.doesNotMatch(segment, /fetch\(|\.filter\(\(.*imageUrl/);
    if (functionName === "getHomepageDirectoryProfilesWithImages") {
      // Kept for other consumers; homepage now uses one grouped D1 read.
      assert.match(
        directory,
        /export async function getHomepageDirectoryProfilesByCategoriesWithImages/,
      );
      assert.match(
        page,
        /getHomepageDirectoryProfilesByCategoriesWithImages\(\["veterinari", "treneri"\], 8\)/,
      );
    } else {
      assert.match(page, new RegExp(functionName));
    }
  }
  // The grouped homepage query must keep the old privacy and photo predicates,
  // but apply the per-category limit only after ranking eligible published rows.
  const groupedSql = await repoFile("lib/homepage-directory-query.ts");
  assert.match(groupedSql, /WHERE status = 'published' AND category IN/);
  assert.match(groupedSql, /HOMEPAGE_REAL_IMAGE_SQL/);
  assert.match(groupedSql, /PARTITION BY category/);
  assert.match(groupedSql, /WHERE card_rank <= \?/);
  // Rank only lightweight ordering columns; load profile display JSON after LIMIT.
  assert.match(groupedSql, /SELECT id, name, category, featured/);
  assert.match(groupedSql, /SELECT id, category, card_rank FROM ranked WHERE card_rank <= \?/);
  assert.match(
    groupedSql,
    /INNER JOIN directory_profiles AS profile ON profile\.id = selected\.id/,
  );
  assert.match(groupedSql, /directoryImageSqlExpression\("thumbnail","profile"\)/);
  assert.doesNotMatch(groupedSql, /profile\.thumbnail_display_json|profile\.source_data_json/);
  // The projection is composed by the canonical source contract, not inlined here.
  assert.match(groupedSql, /directoryLegacyDistrictSql\("profile"\)/);
  assert.match(groupedSql, /AS fallback_district/);
  // Upcoming events without uploaded photos remain visible; EventImage provides safe category artwork.
  const upcoming = events
    .slice(events.indexOf("export async function getHomepageUpcomingEventsWithImages"))
    .split("\nexport async function ")[0];
  assert.match(upcoming, /status = 'published'/);
  assert.match(upcoming, /cancelled = 0/);
  assert.match(upcoming, /ORDER BY start_date ASC, start_time ASC, id ASC LIMIT \?/);
  assert.doesNotMatch(upcoming, /HOMEPAGE_REAL_IMAGE_SQL/);
  assert.match(page, /getHomepageUpcomingEventsWithImages\(8\)/);
  assert.match(help, /getHomepageHighlightedHelpCasesWithImages[\s\S]*activeHelpSql/);
  assert.match(help, /getHomepageHighlightedHelpCasesWithImages[\s\S]*category NOT IN/);
  assert.match(page, /directoryProfileHref\(profile\)/);
  assert.match(page, /eventHref\(event\)/);
  assert.match(page, /helpCaseHref\(item\)/);
});

test("homepage breed cards read only presentation fields, not the editor's full JSON payload", async () => {
  const [store, page] = await Promise.all([
    repoFile("lib/breed-store.ts"),
    repoFile("app/page.tsx"),
  ]);
  const start = store.indexOf("export async function listHomepageFeaturedBreeds(");
  const end = store.indexOf("export async function getManagedBreed(", start);
  assert.ok(start >= 0 && end > start, "a dedicated homepage breed projection exists");
  const fn = store.slice(start, end);
  assert.match(fn, /SELECT slug,name,image_url,intro,fci_group FROM candidates/);
  assert.match(fn, /FROM managed_breeds/);
  assert.match(fn, /WHERE id IN \(\$\{canonicalBreedIdsForRuntime\}\)/);
  // Homepage rotates eligible breeds once per local calendar day, keeping projection small.
  assert.match(fn, /ROW_NUMBER\(\) OVER \(ORDER BY slug ASC\)/);
  assert.match(fn, /ORDER BY[\s\S]*rotation_index[\s\S]*LIMIT \?/);
  assert.doesNotMatch(fn, /ORDER BY RANDOM\(\)/);
  assert.match(fn, /image:\s*ownedBreedImage\(row\.image_url\)/);
  assert.doesNotMatch(fn, /withAvailableBreedImages|availableBreedImage\(/);
  assert.match(fn, /SELECT slug,name,image_url,intro/);
  const breedPhoto = await repoFile("components/breed-photo.tsx");
  assert.match(breedPhoto, /onError=\{\(\)\s*=>\s*setFailed\(String\(props\.src\)\)\}/);
  assert.doesNotMatch(fn, /\$\{select\}|fromRow\(|fci_standard_json|editorial_json|gallery_json/);
  assert.match(page, /listHomepageFeaturedBreeds\(8\)/);
});

test("homepage previews preserve safe fallbacks and truthful empty messages", async () => {
  const [page, editorial, css, articleSelection, publicStyles] = await Promise.all([
    repoFile("app/page.tsx"),
    repoFile("components/home-editorial.tsx"),
    repoFile("app/home-v2.module.css"),
    repoFile("lib/homepage-content.ts"),
    repoFile("components/public-visual-system/public-visual-system.module.css"),
  ]);
  for (const token of [
    "home-event-placeholder",
    "home-vet-mark",
    "home-help-placeholder",
    "Nové podujatia práve dopĺňame",
    "Momentálne tu nie je otvorená výzva",
  ])
    assert.doesNotMatch(page, new RegExp(token));
  for (const selector of [
    "data-home-events-empty",
    "data-home-veterinarians-empty",
    "data-home-help-empty",
  ])
    assert.match(page, new RegExp(selector));
  assert.match(editorial, /data-home-section-cta/);
  assert.match(editorial, /variant="featured" headingLevel=\{3\} omitMissingImage/);
  assert.match(
    articleSelection,
    /const ordered = \[\.\.\.articles\]\.sort\(comparePublishedArticles\)/,
  );
  assert.match(articleSelection, /const latest = ordered\.slice\(0, latestLimit\)/);
  assert.match(publicStyles, /\.articleListMedia\s*\{[^}]*aspect-ratio:\s*4 \/ 3/s);
  for (const selector of ["home-event-list", "home-vet-list", "home-help-grid"]) {
    assert.match(css, new RegExp(`\\.${selector}\\)[\\s\\S]*?repeat\\(auto-fit, minmax`));
  }
});

test("homepage cards use projected SQL rather than fetching full profile and event bodies", async () => {
  const specs = [
    [
      "lib/event-store.ts",
      "getHomepageUpcomingEventsWithImages",
      [
        "id",
        "slug",
        "title",
        "event_type",
        "start_date",
        "end_date",
        "city",
        "image_url",
        "image_display",
        "thumbnail_display_json",
      ],
      ["description", "practical_info", "seo_json", "website_url", "registration_url"],
    ],
    [
      "lib/help-store.ts",
      "getHomepageHighlightedHelpCasesWithImages",
      [
        "id",
        "slug",
        "title",
        "category",
        "status",
        "city",
        "image_url",
        "thumbnail_display_json",
        "urgent",
        "resolved",
      ],
      ["description", "contact_note", "seo_json", "action_url", "raised_amount"],
    ],
    [
      "lib/directory-store.ts",
      "getHomepageDirectoryProfilesWithImages",
      ["id", "slug", "name", "category", "city", "district", "image_url", "thumbnail_display_json"],
      ["description", "services_json", "internal_email", "qualifications_json", "seo_json"],
    ],
  ];
  for (const [file, fn, expected, excluded] of specs) {
    const source = await repoFile(file);
    const start = source.indexOf("export async function " + fn);
    assert.ok(start >= 0, fn + " exists");
    const part = source.slice(start).split("\nexport async function ")[0];
    const match = part.match(
      /SELECT ([\s\S]*?)\s+FROM (?:managed_events|help_cases|directory_profiles)/,
    );
    assert.ok(match, fn + " uses a direct SELECT projection");
    assert.doesNotMatch(match[1], /SELECT\s+\*|\bDIRECTORY_PROFILE_COLUMNS\b/);
    for (const field of expected)
      assert.match(match[1], new RegExp("\\b" + field + "\\b"), fn + " requires " + field);
    for (const field of excluded)
      assert.doesNotMatch(match[1], new RegExp("\\b" + field + "\\b"), fn + " excludes " + field);
    // The directory and help slots intentionally require approved photos, whereas
    // events remain eligible without a photo and display category fallback artwork.
    if (fn === "getHomepageUpcomingEventsWithImages")
      assert.doesNotMatch(part, /HOMEPAGE_REAL_IMAGE_SQL/);
    else assert.match(part, /HOMEPAGE_REAL_IMAGE_SQL/);
    assert.match(part, /status = 'published'/);
    assert.match(part, /LIMIT \?/);
  }
});

test("homepage directory cards preserve SQL district and do not restore retired JSON fallback", async () => {
  const source = await repoFile("lib/directory-store.ts");
  const start = source.indexOf("export async function getHomepageDirectoryProfilesWithImages");
  const part = source.slice(start).split("\nexport async function ")[0];
  assert.match(part, /directoryLegacyDistrictSql\(\)/);
  const sourceContract = await repoFile("lib/directory-public-source-contract.ts");
  assert.doesNotMatch(sourceContract, /function safeSourceJson\(|json_valid\(|json_type\(/);
  assert.match(sourceContract, /directoryEffectiveDistrictSql/);
  assert.match(part, /fallback_district/);
  assert.doesNotMatch(part, /rowToPublicProfile|safeImportData|SELECT\s+\*/);

  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE d (id INTEGER PRIMARY KEY, district TEXT, source_data_json TEXT)");
    const insert = db.prepare("INSERT INTO d (district,source_data_json) VALUES (?,?)");
    insert.run("Nitra", '{"Okres":"Starý okres"}');
    insert.run("", '{"Okres":"Starý okres"}');
    insert.run("Bratislava", "corrupt-json");
    // The obsolete JSON field must never rescue a blank SQL district.
    const sql = `SELECT ${directoryEffectiveDistrictSql("d")} AS district,
      ${directoryLegacyDistrictSql()} AS fallback_district FROM d ORDER BY id`;
    assert.deepEqual(
      db
        .prepare(sql)
        .all()
        .map((row) => ({
          district: row.district,
          fallback: row.fallback_district,
        })),
      [
        { district: "Nitra", fallback: null },
        { district: "", fallback: null },
        { district: "Bratislava", fallback: null },
      ],
    );
  } finally {
    db.close();
  }
});

test("homepage leading article shows its photo above a restrained mobile text gradient", async () => {
  const css = await repoFile("app/home-v2.module.css");
  const overrideStart = css.indexOf("/* Public magazine: news and");
  assert.ok(overrideStart >= 0, "final homepage magazine override exists");
  const finalOverrides = css.slice(overrideStart);
  assert.match(
    finalOverrides,
    /background:\s*linear-gradient\(\s*0deg,\s*rgba\(5, 25, 19, 0?\.88\) 0%/,
  );
  assert.match(finalOverrides, /rgba\(5, 25, 19, 0\) 100%/);
  assert.doesNotMatch(finalOverrides, /rgba\(5,25,19,\.97\)|rgba\(5,25,19,\.88\) 70%/);
  assert.match(finalOverrides, /font-size:\s*clamp\(1\.34rem, 5\.45vw, 1\.6rem\)/);
});


test("homepage latest uses actual publication time across same-day article sections", async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/portal" || specifier === "@/lib/news") {
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      return nextResolve(specifier, context);
    },
  });
  let selectHomepageArticles;
  try {
    ({ selectHomepageArticles } = await import("../lib/homepage-content.ts"));
  } finally {
    hooks.deregister();
  }

  const article = (slug, portalSection, publishedAtIso, dateIso = "2026-12-15") =>
    ({ slug, portalSection, publishedAtIso, dateIso });
  const fixtures = [
    article("a-skor", "novinky", "2026-12-15T08:00:00Z"),
    article("b-skor", "steniatka", "2026-12-15T09:00:00Z"),
    article("c-skor", "starostlivost", "2026-12-15T10:00:00Z"),
    article("d-skor", "aktivity", "2026-12-15T11:00:00Z"),
    article("e-skor", "recenzie", "2026-12-15T12:00:00Z"),
    article("f-skor", "novinky", "2026-12-15T13:00:00Z"),
    article("z-utulok", "clanky", "2026-12-15T16:20:00+01:00"),
    article("starsia-recenzia", "recenzie", "invalid", "2026-12-14"),
    article("starsia-novinka", "novinky", undefined, "2026-12-14"),
    article("starsi-rozhovor", "clanky", undefined, "2026-12-14"),
  ];

  const { latest, bySection } = selectHomepageArticles(fixtures, { latestLimit: 6 });
  assert.deepEqual(latest.map(({ slug }) => slug), ["z-utulok", "f-skor", "e-skor", "d-skor", "c-skor", "b-skor"]);
  assert.deepEqual(bySection.novinky.map(({ slug }) => slug), ["a-skor", "starsia-novinka"]);
  assert.deepEqual(bySection.recenzie.map(({ slug }) => slug), ["starsia-recenzia"]);
  assert.deepEqual(bySection.clanky.map(({ slug }) => slug), ["starsi-rozhovor"]);
  const allCards = [...latest, ...Object.values(bySection).flat()];
  assert.equal(new Set(allCards.map(({ slug }) => slug)).size, allCards.length);
});
