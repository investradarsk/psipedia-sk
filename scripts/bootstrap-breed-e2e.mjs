#!/usr/bin/env node
import { readPublicSitemap } from "./read-public-sitemap.mjs";

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';
import { BREED_V2_BACKFILL_STATEMENTS } from '../lib/breed-sql-v2-backfill.mjs';

const REQUIRED_FLAG = 'PSIPEDIA_E2E_LOCAL_BOOTSTRAP';
const DEFAULT_BASE_URL = 'http://localhost:5173';
const EXPECTED_SOURCE_SHA256 = 'bce5188a91e39627997140006fa922ff627348c013f5c97a600525c4da72488b';
const EXPECTED_PROJECTION_SHA256 = '9389a248568f39189ac7e5228807805efe5839a9eb127845c23cc281713e8d4a';
const EXPECTED_IDENTITIES = 344;
const EXPECTED_PUBLISHED = 343;
const DRAFT_FCI = 5;
const DRAFT_SLUG = 'anglicky-kokerspaniel';
const WHITE_SWISS_FCI = 347;
const WHITE_SWISS_SLUG = 'biely-svajciarsky-ovciak';
const LOCAL_IMAGE_PATH = '/images/e2e-biely-svajciarsky-ovciak.png';
const REQUIRED_FULL_SLUGS = [
  WHITE_SWISS_SLUG,
  'burgosky-stavac',
  'jazvecik',
  'anglicky-mastif',
  'dansko-svedsky-farmarsky-pes',
].sort();
const FIXTURE_PARTS = Array.from({ length: 3 }, (_, index) =>
  `tests/fixtures/breeds-ci-source.lean.br.b64.part${String(index + 1).padStart(2, '0')}`,
);
const AUDIT_PATH = 'docs/audits/breeds-2026-09-07.csv';
const PAYLOAD_PATH = '.e2e-artifacts/breed-import.json';
const META_PATH = '.e2e-artifacts/breed-seed-meta.json';

function fail(message) {
  throw new Error(`[breed-e2e-bootstrap] CI fixture/bootstrap failure: ${message}`);
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function requireLocalEnvironment() {
  if (process.env[REQUIRED_FLAG] !== '1') fail(`Refusing to run without ${REQUIRED_FLAG}=1.`);
  if (process.env.NODE_ENV === 'production') fail('Refusing to run with NODE_ENV=production.');
  const url = new URL(process.env.E2E_BASE_URL || DEFAULT_BASE_URL);
  if (url.protocol !== 'http:' || url.hostname !== 'localhost' || url.port !== '5173') {
    fail(`Refusing non-local target ${url.origin}; expected http://localhost:5173.`);
  }
  return url.origin;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell.replace(/\r$/, ''));
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted) fail(`${AUDIT_PATH} contains an unterminated quoted field.`);
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ''));
    if (row.some((value) => value !== '')) rows.push(row);
  }
  if (!rows.length) fail(`${AUDIT_PATH} is empty.`);
  const header = rows[0].map((value) => value.trim());
  return rows.slice(1)
    .map((values) => Object.fromEntries(header.map((key, index) => [key, values[index]?.trim() ?? ''])))
    .filter((record) => record.FCI || record.slug || record.nazov)
    .map((record, index) => ({ ...record, __row: index + 2 }));
}

function sitemapBreedPaths(xml, baseUrl) {
  const raw = [...xml.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc>/gi)]
    .map((match) => match[1].trim())
    .map((value) => {
      try {
        return new URL(value.replaceAll('&amp;', '&'), baseUrl).pathname.replace(/\/$/, '') || '/';
      } catch {
        return '';
      }
    })
    .filter((pathname) => /^\/plemena\/[^/]+\/[^/]+$/.test(pathname));
  const unique = [...new Set(raw)].sort();
  if (raw.length !== unique.length) fail(`Local sitemap contains duplicate breed URLs (${raw.length} entries / ${unique.length} unique).`);
  return unique;
}

async function loadProjection() {
  const parts = await Promise.all(FIXTURE_PARTS.map((path) => readFile(path, 'utf8')));
  const compressed = Buffer.from(parts.join('').replace(/\s+/g, ''), 'base64');
  const jsonBuffer = brotliDecompressSync(compressed);
  const projectionSha = sha256(jsonBuffer);
  if (projectionSha !== EXPECTED_PROJECTION_SHA256) {
    fail(`Projected fixture SHA-256 ${projectionSha} != ${EXPECTED_PROJECTION_SHA256}.`);
  }
  const fixture = JSON.parse(jsonBuffer.toString('utf8'));
  if (fixture.source_file !== 'psipedia_plemena_MASTER_V2_344_READY.json') {
    fail(`Unexpected source file ${JSON.stringify(fixture.source_file)}.`);
  }
  if (fixture.source_sha256 !== EXPECTED_SOURCE_SHA256) {
    fail(`Fixture source SHA-256 ${fixture.source_sha256} != ${EXPECTED_SOURCE_SHA256}.`);
  }
  if (!Array.isArray(fixture.breeds) || fixture.breeds.length !== EXPECTED_IDENTITIES) {
    fail(`Projected fixture has ${fixture.breeds?.length ?? 0} identities; expected ${EXPECTED_IDENTITIES}.`);
  }
  const fullSlugs = [...(fixture.full_record_slugs || [])].sort();
  if (JSON.stringify(fullSlugs) !== JSON.stringify(REQUIRED_FULL_SLUGS)) {
    fail(`Full-record breeds ${JSON.stringify(fullSlugs)} != ${JSON.stringify(REQUIRED_FULL_SLUGS)}.`);
  }
  for (const slug of REQUIRED_FULL_SLUGS) {
    const breed = fixture.breeds.find((item) => item.slug === slug);
    if (!breed?.redakcny_profil || Object.keys(breed).length < 30) {
      fail(`${slug} is not preserved as a full real master record.`);
    }
  }
  return fixture;
}

async function loadPublishedAudit() {
  const records = parseCsv(await readFile(AUDIT_PATH, 'utf8'));
  if (records.length !== EXPECTED_PUBLISHED) {
    fail(`${AUDIT_PATH} has ${records.length} canonical rows; expected ${EXPECTED_PUBLISHED}.`);
  }
  const byFci = new Map();
  const slugs = new Set();
  for (const row of records) {
    const fci = Number(row.FCI);
    if (!Number.isSafeInteger(fci) || fci <= 0) fail(`Invalid FCI at audit row ${row.__row}: ${row.FCI}.`);
    if (!row.slug) fail(`Missing slug at audit row ${row.__row}.`);
    if (byFci.has(fci)) fail(`Duplicate audit FCI ${fci}.`);
    if (slugs.has(row.slug)) fail(`Duplicate audit slug ${row.slug}.`);
    byFci.set(fci, row);
    slugs.add(row.slug);
  }
  if (byFci.has(DRAFT_FCI) || slugs.has(DRAFT_SLUG)) {
    fail(`Draft FCI ${DRAFT_FCI} / ${DRAFT_SLUG} unexpectedly appears in the published audit.`);
  }
  return { records, byFci };
}

async function fetchWhiteSwissImage(auditByFci) {
  const row = auditByFci.get(WHITE_SWISS_FCI);
  if (!row || row.slug !== WHITE_SWISS_SLUG || !row.image_url) {
    fail('White Swiss audit row does not contain the expected published image URL.');
  }
  const sourceUrl = new URL(row.image_url, 'https://psipedia.sk');
  if (sourceUrl.origin !== 'https://psipedia.sk' || !sourceUrl.pathname.startsWith('/media/')) {
    fail(`White Swiss image is not an owned Psipedia media URL: ${sourceUrl}.`);
  }

  let response = null;
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      response = await fetch(sourceUrl, { signal: AbortSignal.timeout(15_000) });
      if (response.ok) break;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 750));
  }
  if (!response?.ok) fail(`Read-only White Swiss image fetch failed after 3 attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}.`);

  const contentType = response.headers.get('content-type') || '';
  if (!/^image\//i.test(contentType)) fail(`White Swiss image returned ${contentType || 'no content-type'}.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) fail('White Swiss image download is empty.');
  await mkdir('public/images', { recursive: true });
  await mkdir('dist/client/images', { recursive: true });
  await writeFile(`public${LOCAL_IMAGE_PATH}`, bytes);
  await writeFile(`dist/client${LOCAL_IMAGE_PATH}`, bytes);
  return { sourceUrl: sourceUrl.toString(), contentType, bytes: bytes.length, sha256: sha256(bytes) };
}

async function prepare() {
  requireLocalEnvironment();
  const fixture = await loadProjection();
  const audit = await loadPublishedAudit();
  const identities = new Map();
  const fciNumbers = new Set();
  const slugs = new Set();

  for (const breed of fixture.breeds) {
    const fci = Number(breed.fci_cislo);
    if (!Number.isSafeInteger(fci) || fci <= 0 || !breed.slug) fail(`Invalid projected identity ${JSON.stringify(breed.slug)} / ${breed.fci_cislo}.`);
    if (fciNumbers.has(fci)) fail(`Duplicate projected FCI ${fci}.`);
    if (slugs.has(breed.slug)) fail(`Duplicate projected slug ${breed.slug}.`);
    fciNumbers.add(fci);
    slugs.add(breed.slug);
    const key = `${fci}:${breed.slug}`;
    identities.set(key, breed);
    const auditRow = audit.byFci.get(fci);
    breed.status = auditRow && auditRow.slug === breed.slug ? 'published' : 'draft';
  }

  const published = fixture.breeds.filter((breed) => breed.status === 'published');
  const draft = fixture.breeds.filter((breed) => breed.status !== 'published');
  if (published.length !== EXPECTED_PUBLISHED) fail(`Prepared ${published.length} published breeds; expected ${EXPECTED_PUBLISHED}.`);
  if (draft.length !== 1 || Number(draft[0].fci_cislo) !== DRAFT_FCI || draft[0].slug !== DRAFT_SLUG) {
    fail(`Unexpected draft projection: ${draft.map((breed) => `${breed.fci_cislo}:${breed.slug}`).join(', ')}.`);
  }
  for (const row of audit.records) {
    const breed = identities.get(`${Number(row.FCI)}:${row.slug}`);
    if (!breed || breed.status !== 'published') fail(`Published audit identity ${row.FCI}:${row.slug} is missing from projected source.`);
  }

  const image = await fetchWhiteSwissImage(audit.byFci);
  const payload = { breeds: fixture.breeds };
  await mkdir('.e2e-artifacts', { recursive: true });
  await writeFile(PAYLOAD_PATH, `${JSON.stringify(payload)}\n`);
  await writeFile(META_PATH, `${JSON.stringify({
    sourceFile: fixture.source_file,
    sourceSha256: fixture.source_sha256,
    projectionSha256: EXPECTED_PROJECTION_SHA256,
    identities: fixture.breeds.length,
    published: published.length,
    publishedSlugs: published.map((breed) => breed.slug).sort(),
    draft: { fci: DRAFT_FCI, slug: DRAFT_SLUG },
    fullRecordSlugs: REQUIRED_FULL_SLUGS,
    image,
  }, null, 2)}\n`);
  console.log(`[breed-e2e-bootstrap] Prepare PASS: ${EXPECTED_IDENTITIES} real source identities, ${EXPECTED_PUBLISHED} published canonical, FCI ${DRAFT_FCI} ${DRAFT_SLUG} draft.`);
  console.log(`[breed-e2e-bootstrap] Source SHA-256 ${EXPECTED_SOURCE_SHA256}; projection SHA-256 ${EXPECTED_PROJECTION_SHA256}.`);
  console.log(`[breed-e2e-bootstrap] White Swiss image PASS: ${image.sourceUrl} -> ${LOCAL_IMAGE_PATH} (${image.bytes} bytes, ${image.contentType}).`);
}

async function requestJson(baseUrl, pathname, init = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
  });
  const body = await response.text();
  if (!response.ok) fail(`${init.method || 'GET'} ${pathname} returned ${response.status}: ${body.slice(0, 800)}`);
  try {
    return JSON.parse(body);
  } catch {
    fail(`${pathname} did not return JSON.`);
  }
}

function runLocalD1(sql) {
  const result = spawnSync('npx', [
    'wrangler', 'd1', 'execute', 'DB', '--local', '--config', 'dist/server/wrangler.json',
    '--persist-to', '.wrangler/state', '--command', sql,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) fail(`Local D1 command failed: ${(result.stderr || result.stdout).slice(0, 1200)}`);
}

async function verifyLocalSitemap(baseUrl, expectedSlugs) {
  const sitemap = await readPublicSitemap({ baseUrl, only: ["/sitemap-breeds.xml"] });
  const routes = sitemapBreedPaths([...sitemap.documents.values()].join("\n"), baseUrl);
  if (routes.length !== EXPECTED_PUBLISHED) {
    fail(`Local sitemap exposes ${routes.length} published breed URLs; expected exactly ${EXPECTED_PUBLISHED}.`);
  }
  if (routes.some((path) => path.endsWith(`/${DRAFT_SLUG}`))) {
    fail(`Draft FCI ${DRAFT_FCI} / ${DRAFT_SLUG} appears in the local sitemap.`);
  }
  const actualSlugs = routes.map((route) => route.split('/').at(-1)).sort();
  const expected = [...expectedSlugs].sort();
  if (JSON.stringify(actualSlugs) !== JSON.stringify(expected)) {
    const actualSet = new Set(actualSlugs);
    const expectedSet = new Set(expected);
    const missing = expected.filter((slug) => !actualSet.has(slug));
    const extra = actualSlugs.filter((slug) => !expectedSet.has(slug));
    fail(`Local sitemap breed set mismatch; missing=${JSON.stringify(missing.slice(0, 20))}, extra=${JSON.stringify(extra.slice(0, 20))}.`);
  }
  console.log(`[breed-e2e-bootstrap] Local sitemap PASS: ${routes.length} published breed URLs; FCI ${DRAFT_FCI} ${DRAFT_SLUG} excluded.`);
}

async function seed() {
  const baseUrl = requireLocalEnvironment();
  const payload = JSON.parse(await readFile(PAYLOAD_PATH, 'utf8'));
  const meta = JSON.parse(await readFile(META_PATH, 'utf8'));

  if (meta.sourceSha256 !== EXPECTED_SOURCE_SHA256) fail(`Prepared source SHA-256 ${meta.sourceSha256} != ${EXPECTED_SOURCE_SHA256}.`);
  if (meta.projectionSha256 !== EXPECTED_PROJECTION_SHA256) fail(`Prepared projection SHA-256 ${meta.projectionSha256} != ${EXPECTED_PROJECTION_SHA256}.`);
  if (!Array.isArray(payload.breeds) || payload.breeds.length !== EXPECTED_IDENTITIES) fail(`Prepared import payload has ${payload.breeds?.length ?? 0} identities; expected ${EXPECTED_IDENTITIES}.`);
  if (!Array.isArray(meta.publishedSlugs) || meta.publishedSlugs.length !== EXPECTED_PUBLISHED) fail(`Prepared metadata has ${meta.publishedSlugs?.length ?? 0} published slugs; expected ${EXPECTED_PUBLISHED}.`);
  if (meta.draft?.fci !== DRAFT_FCI || meta.draft?.slug !== DRAFT_SLUG) fail(`Prepared draft metadata is invalid: ${JSON.stringify(meta.draft)}.`);

  const result = await requestJson(baseUrl, '/api/admin/import', { method: 'POST', body: JSON.stringify(payload) });
  const imported = result.imported?.breeds ?? result.preview;
  if (!result.success || imported?.total !== EXPECTED_IDENTITIES || imported?.published !== EXPECTED_PUBLISHED || imported?.draft !== 1) {
    fail(`Import result mismatch: ${JSON.stringify(imported).slice(0, 1200)}.`);
  }

  // This disposable local bootstrap imports the historical fixture through
  // the legacy bulk importer. Mirror the production 0174 SQL backfill so the
  // public SQL-primary reader sees genuine structured FCI/editorial/SEO data.
  // The script is guarded by PSIPEDIA_E2E_LOCAL_BOOTSTRAP and localhost only.
  for (const statement of BREED_V2_BACKFILL_STATEMENTS) runLocalD1(statement);
  // The historical import has no active Notion link for this local fixture.
  // Populate the canonical facts narrowly for the rich profile; the sparse
  // Burgos profile deliberately still has no canonical numeric ranges.
  runLocalD1(`
    INSERT INTO breed_public_facts
      (breed_id,height_min_cm,height_max_cm,weight_min_kg,weight_max_kg,lifespan_min_years,lifespan_max_years)
    SELECT id,53,66,25,40,12,14 FROM managed_breeds
    WHERE fci_number=${WHITE_SWISS_FCI} AND slug='${WHITE_SWISS_SLUG}'
    ON CONFLICT(breed_id) DO UPDATE SET
      height_min_cm=excluded.height_min_cm,height_max_cm=excluded.height_max_cm,
      weight_min_kg=excluded.weight_min_kg,weight_max_kg=excluded.weight_max_kg,
      lifespan_min_years=excluded.lifespan_min_years,lifespan_max_years=excluded.lifespan_max_years;
  `);


  runLocalD1(`UPDATE managed_breeds SET image_url='${LOCAL_IMAGE_PATH}' WHERE fci_number=${WHITE_SWISS_FCI} AND slug='${WHITE_SWISS_SLUG}';`);

  // Give the public hero regression an identical name and a distinct translation.
  runLocalD1("UPDATE managed_breeds SET official_fci_name='BASENJI' WHERE fci_number=43 AND slug='basenji';");
  runLocalD1(`UPDATE managed_breeds SET official_fci_name='BERGER BLANC SUISSE' WHERE fci_number=${WHITE_SWISS_FCI} AND slug='${WHITE_SWISS_SLUG}';`);

  const admin = await requestJson(baseUrl, '/api/admin/breeds');
  const breeds = admin.breeds || [];
  if (breeds.length !== EXPECTED_IDENTITIES) fail(`Local D1 exposes ${breeds.length} breed identities; expected ${EXPECTED_IDENTITIES}.`);
  const published = breeds.filter((breed) => breed.status === 'published');
  const drafts = breeds.filter((breed) => breed.status !== 'published');
  if (published.length !== EXPECTED_PUBLISHED) fail(`Local D1 exposes ${published.length} published breeds; expected ${EXPECTED_PUBLISHED}.`);
  if (drafts.length !== 1 || drafts[0].fciNumber !== DRAFT_FCI || drafts[0].slug !== DRAFT_SLUG || drafts[0].status !== 'draft') {
    fail(`Local D1 draft invariant failed: ${JSON.stringify(drafts)}.`);
  }
  for (const slug of REQUIRED_FULL_SLUGS) {
    const breed = breeds.find((item) => item.slug === slug);
    if (!breed || breed.status !== 'published') fail(`${slug} is not published after local CI seed.`);
  }

  const detail = await fetch(`${baseUrl}/plemena/ovciarske-a-pastierske/${WHITE_SWISS_SLUG}`);
  const html = await detail.text();
  if (!detail.ok || !html.includes('data-testid="breed-hero-image"') || !html.includes(LOCAL_IMAGE_PATH)) {
    fail(`White Swiss SSR did not expose the local real image fixture (HTTP ${detail.status}).`);
  }

  await verifyLocalSitemap(baseUrl, meta.publishedSlugs);

  console.log(`[breed-e2e-bootstrap] Seed PASS: ${breeds.length} identities in local D1, ${published.length} published canonical, exactly 1 draft: FCI ${DRAFT_FCI} ${DRAFT_SLUG}.`);
  console.log(`[breed-e2e-bootstrap] White Swiss SSR real-image fixture PASS: ${LOCAL_IMAGE_PATH}.`);
}

const command = process.argv[2];
if (command === 'prepare') await prepare();
else if (command === 'seed') await seed();
else fail('Usage: node scripts/bootstrap-breed-e2e.mjs <prepare|seed>.');
