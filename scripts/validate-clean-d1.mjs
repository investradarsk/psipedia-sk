import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { getReviewedAdoptionManifest } from "../tests/fixtures/adoption-sql-migration-fixture.mjs";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import * as schema from "../db/schema.ts";
import * as foundationSchema from "../db/foundation-schema.ts";
import * as lostFoundSchema from "../db/lost-found-dogs-schema.ts";
import * as adoptionSchema from "../db/adoption-schema.ts";
import * as helpOrganizationSchema from "../db/help-organization-schema.ts";
import * as geoSchema from "../db/geo-schema.ts";
import * as facebookImageSchema from "../db/facebook-image-schema.ts";
import * as partnerSchema from "../db/partner-schema.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hostingConfig = JSON.parse(await fs.readFile(path.join(root, ".openai", "hosting.json"), "utf8"));
const resourceConfig = JSON.parse(await fs.readFile(path.join(root, "config", "cloudflare-resources.json"), "utf8"));
const sourceWranglerConfig = JSON.parse(await fs.readFile(path.join(root, "wrangler.jsonc"), "utf8"));
const canonicalD1Binding = resourceConfig.d1?.binding;
assert.equal(typeof canonicalD1Binding, "string", "canonical Cloudflare resource config must declare the D1 binding");
assert.ok(canonicalD1Binding, "canonical D1 binding must not be empty");
assert.equal(hostingConfig.d1, canonicalD1Binding, ".openai/hosting.json must mirror the canonical D1 binding");
assert.equal(typeof sourceWranglerConfig.compatibility_date, "string", "wrangler.jsonc must declare compatibility_date");

const canonicalMigrationsDir = path.join(root, "drizzle");
const workDir = path.join(root, ".tmp", "clean-d1");
const stagedMigrationsDir = path.join(workDir, "migrations");
const stateDir = path.join(workDir, "state");
const configPath = path.join(workDir, "wrangler.json");
const bootstrapPath = path.join(workDir, "legacy-adoption-bootstrap.sql");
const adoptionBoundary = "0038_adoption_staging_data.sql";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env: process.env,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (options.capture) {
      process.stderr.write(result.stdout ?? "");
      process.stderr.write(result.stderr ?? "");
    }
    throw new Error(`${command} ${args.join(" ")} exited with ${result.status}`);
  }

  return result.stdout ?? "";
}

function wrangler(args, options) {
  return run(npx, ["wrangler", ...args], options);
}

function sql(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function listCanonicalMigrations() {
  return (await fs.readdir(canonicalMigrationsDir))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
}

async function stageMigrations(names) {
  await fs.mkdir(stagedMigrationsDir, { recursive: true });
  for (const name of names) {
    await fs.copyFile(path.join(canonicalMigrationsDir, name), path.join(stagedMigrationsDir, name));
  }
}

async function writeConfig() {
  const config = {
    name: "psipedia-clean-d1-validation",
    main: "../../worker/index.ts",
    compatibility_date: sourceWranglerConfig.compatibility_date,
    d1_databases: [
      {
        binding: canonicalD1Binding,
        database_name: "psipedia-clean-d1-validation",
        database_id: "00000000-0000-0000-0000-000000000000",
        migrations_dir: "./migrations",
      },
    ],
  };
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
}

function d1Args(...args) {
  return [
    "d1",
    ...args,
    "--local",
    "--config",
    configPath,
    "--persist-to",
    stateDir,
  ];
}

function applyMigrations() {
  wrangler(d1Args("migrations", "apply", canonicalD1Binding));
}

function executeSqlFile(filePath) {
  wrangler(d1Args("execute", canonicalD1Binding, "--file", filePath));
}

function query(sqlText) {
  const output = wrangler([...d1Args("execute", canonicalD1Binding, "--command", sqlText), "--json"], { capture: true });
  const parsed = JSON.parse(output);
  const envelopes = Array.isArray(parsed) ? parsed : [parsed];
  return envelopes.flatMap((entry) => entry.results ?? []);
}

async function writeLegacyAdoptionBootstrap() {
  const manifest = getReviewedAdoptionManifest();
  assert.equal(manifest.readyCount, 36, "adoption bootstrap manifest must declare 36 READY rows");
  assert.equal(manifest.ready.length, 36, "adoption bootstrap manifest must contain 36 READY rows");
  assert.equal(new Set(manifest.ready.map((row) => row.slug)).size, 36, "adoption bootstrap slugs must be unique");

  const slugs = manifest.ready.map((row) => sql(row.slug)).join(", ");
  const createdAt = "2026-09-13T00:00:00.000Z";
  const columns = [
    "slug", "title", "category", "status", "excerpt", "description", "organization", "dog_name", "breed",
    "city", "region", "action_label", "action_url", "contact_note", "image_url", "verified", "urgent", "resolved",
    "seo_json", "created_at", "updated_at", "published_at", "created_by", "updated_by",
  ];

  const values = manifest.ready.map((row) => [
    row.slug,
    row.title,
    "adopcia",
    "published",
    row.excerpt,
    row.description ?? "",
    row.organization,
    row.dogName ?? "",
    row.breed ?? "",
    row.city,
    row.region,
    "Adoptovať",
    row.actionUrl,
    row.contactNote ?? "",
    row.imageUrl,
    1,
    0,
    0,
    "{}",
    createdAt,
    createdAt,
    createdAt,
    "clean-d1-validation:legacy-fixture",
    "clean-d1-validation:legacy-fixture",
  ].map(sql).join(", "));

  const bootstrap = `-- Local validation fixture only. Never applied as a migration or to remote D1.\n` +
    `-- Reconstructs the exact legacy adoption precondition required by immutable migration 0038.\n` +
    `DELETE FROM help_cases WHERE category = 'adopcia' AND slug IN (${slugs});\n` +
    `INSERT INTO help_cases (${columns.join(", ")}) VALUES\n  (${values.join("),\n  (")});\n` +
    `DROP TABLE IF EXISTS __psipedia_clean_d1_fixture_guard;\n` +
    `CREATE TABLE __psipedia_clean_d1_fixture_guard (ok INTEGER NOT NULL CHECK (ok = 1));\n` +
    `INSERT INTO __psipedia_clean_d1_fixture_guard (ok)\n` +
    `SELECT CASE WHEN COUNT(*) = 36 THEN 1 ELSE 0 END\n` +
    `FROM help_cases WHERE category = 'adopcia' AND status = 'published' AND slug IN (${slugs});\n` +
    `DROP TABLE __psipedia_clean_d1_fixture_guard;\n`;

  await fs.writeFile(bootstrapPath, bootstrap);
}

function collectExpectedSchema() {
  const expected = new Map();
  const modules = [schema, foundationSchema, lostFoundSchema, adoptionSchema, helpOrganizationSchema, geoSchema, partnerSchema, facebookImageSchema];

  for (const schemaModule of modules) {
    for (const value of Object.values(schemaModule)) {
      try {
        const config = getTableConfig(value);
        if (!config?.name || !Array.isArray(config.columns)) continue;
        expected.set(config.name, config.columns.map((column) => column.name).sort());
      } catch {
        // Schema modules may export non-table helpers; only SQLite tables are part of this contract.
      }
    }
  }

  assert.ok(expected.size > 0, "expected Drizzle schema table set must not be empty");
  return expected;
}

function validateSchema() {
  const expected = collectExpectedSchema();
  const actualTables = new Set(
    query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
      .map((row) => row.name),
  );

  const missingTables = [...expected.keys()].filter((name) => !actualTables.has(name));
  assert.deepEqual(missingTables, [], `missing Drizzle tables after full migration chain: ${missingTables.join(", ")}`);

  for (const [table, expectedColumns] of expected) {
    const actualColumns = new Set(
      query(`PRAGMA table_info(${JSON.stringify(table)});`).map((row) => row.name),
    );
    const missingColumns = expectedColumns.filter((column) => !actualColumns.has(column));
    assert.deepEqual(
      missingColumns,
      [],
      `missing Drizzle columns after full migration chain for ${table}: ${missingColumns.join(", ")}`,
    );
  }

  return expected.size;
}

function validateMigrationMetadata(canonicalMigrations) {
  const applied = query("SELECT name FROM d1_migrations ORDER BY id;").map((row) => row.name);
  assert.deepEqual(applied, canonicalMigrations, "d1_migrations must exactly match the canonical SQL chain");
}

function validateCriticalState() {
  const [adoptions] = query(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active,
           COUNT(DISTINCT organization_id) AS organizations
    FROM adoption_dogs
    WHERE created_by = 'adoption-staging-import:v1';
  `);
  assert.equal(Number(adoptions.total), 36, "canonical adoption cohort must contain 36 rows");
  assert.equal(Number(adoptions.active), 36, "canonical adoption cohort must contain 36 ACTIVE rows");
  assert.equal(Number(adoptions.organizations), 4, "canonical adoption cohort must map to 4 organizations");

  const [fixture] = query(
    "SELECT COUNT(*) AS total FROM help_cases WHERE created_by = 'clean-d1-validation:legacy-fixture';",
  );
  assert.equal(Number(fixture.total), 36, "local legacy fixture must remain isolated to 36 rows");
}


/** Local-only rehearsal after the immutable historical chain has been checked.
 * Reproduce the reported 13-table cleanup and the six proposed removals,
 * then apply one synthetic future migration through the same local D1 ledger.
 * Never stage this probe into drizzle/ or invoke Wrangler with --remote.
 */
async function validateRetiredProfileMappings(canonicalMigrations) {
  const priorTables = ["notion_manual_transfer_field_results","notion_manual_transfer_items","notion_manual_transfer_runs","notion_directory_admin_edit_intent","notion_event_admin_edit_intent","notion_help_admin_edit_intent","notion_help_admin_writeback_outbox","notion_unified_admin_field_edits","notion_unified_field_state","notion_unified_manual_fence","notion_unified_recovery_cursor","notion_unified_scope_invalidation","notion_profile_field_baselines"];
  const candidates = ["directory_notion_sync","event_notion_sync","eshop_notion_sync","notion_agenda_sync","notion_agenda_targets","directory_service_notion_relation_sync"];
  const retiredTables = [...priorTables, ...candidates];
  const retiredTriggers = ["unified_scope_directory_notion_sync_insert","unified_scope_directory_notion_sync_delete","unified_scope_directory_notion_sync_update","unified_scope_event_notion_sync_insert","unified_scope_event_notion_sync_delete","unified_scope_event_notion_sync_update","unified_scope_eshop_notion_sync_insert","unified_scope_eshop_notion_sync_delete","unified_scope_eshop_notion_sync_update","unified_scope_breed_notion_workcopy_links_insert","unified_scope_breed_notion_workcopy_links_delete","unified_scope_breed_notion_workcopy_links_update","unified_scope_notion_agenda_sync_insert","unified_scope_notion_agenda_sync_delete","unified_scope_notion_agenda_sync_update","unified_scope_admin_review_insert","unified_scope_admin_review_delete","unified_scope_directory_review_insert","unified_scope_directory_review_delete","unified_scope_directory_review_update","notion_event_admin_field_receipt","breed_workonly_publish_requires_known_values"];
  const schemaObjects = () => query("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name;");
  const before = schemaObjects();
  const names = new Set(before.filter(row => row.type === "table").map(row => row.name));
  for (const table of retiredTables) assert.ok(names.has(table), "historical fixture missing " + table);
  const knownTriggers = new Set(before.filter(row => row.type === "trigger").map(row => row.name));
  for (const trigger of retiredTriggers) assert.ok(knownTriggers.has(trigger), "historical fixture missing " + trigger);
  const retained = ["directory_profiles","managed_events","managed_eshops","help_cases","help_organizations","adoption_dogs","lost_found_dog_reports","managed_breeds","managed_articles","article_notion_sync","article_notion_editorial_outbox","breed_notion_sync","breed_notion_workcopy_links","breed_article_relations","facebook_image_posts","service_catalog_admin_options","service_profile_option_choices","service_catalog_notion_auto_attempts","notion_webhook_inbox","notion_discovery_cursor","notion_transfer_audit","notion_field_authority","gemini_notion_review_locks","gemini_notion_created_pages","partner_resources","partner_memberships","admin_entity_reviews","directory_profile_review_state","admin_record_tombstones","admin_record_publication_guards"];
  // D1 imposes a much smaller compound-SELECT limit than desktop SQLite.
  // Use one result row with independent scalar counts, not 30 UNION terms.
  const countSql = "SELECT " + retained.map(name => "(SELECT COUNT(*) FROM " + name + ") AS " + name).join(", ");
  const countsBefore = query(countSql);
  const cleanup = path.join(workDir, "local-retired-profile-sync.sql");
  await fs.writeFile(cleanup, [...retiredTriggers.map(name => "DROP TRIGGER IF EXISTS " + name + ";"), ...retiredTables.map(name => "DROP TABLE IF EXISTS " + name + ";")].join("\n"));
  executeSqlFile(cleanup);
  const after = schemaObjects();
  const retired = new Set([...retiredTables,...retiredTriggers]);
  assert.deepEqual(after.filter(row => retired.has(row.name)), [], "retired objects must be absent");
  const missingRetained = before.filter(row => !retired.has(row.name) && !retired.has(row.tbl_name))
    .filter(row => !after.some(current => current.name === row.name && current.type === row.type));
  assert.deepEqual(missingRetained, [], "unrelated schema objects must survive");
  for (const row of after) {
    for (const table of retiredTables) {
      assert.ok(!new RegExp("\\b" + table + "\\b", "i").test(row.sql ?? ""), "remaining schema dependency: " + row.name + " -> " + table);
    }
  }
  assert.deepEqual(query(countSql), countsBefore, "retained row counts must be unchanged");
  validateMigrationMetadata(canonicalMigrations);
  const next = String(Number(canonicalMigrations.at(-1).slice(0,4))+1).padStart(4,"0");
  const probe = next + "_local_retirement_probe.sql";
  await fs.writeFile(path.join(stagedMigrationsDir,probe), "ALTER TABLE managed_events ADD COLUMN retirement_validation_note TEXT;\nUPDATE managed_events SET retirement_validation_note = NULL WHERE 0;\n");
  applyMigrations();
  validateMigrationMetadata([...canonicalMigrations,probe]);
  assert.ok(query("PRAGMA table_info('managed_events');").some(row => row.name === "retirement_validation_note"));
  assert.deepEqual(query(countSql), countsBefore, "future migration must preserve content and integrations");
  console.log("[clean-d1] RETIREMENT PASS — 22 old triggers, 13 previously removed tables, 6 candidate tables; retained data and next local migration verified");
}

async function main() {
  const canonicalMigrations = await listCanonicalMigrations();
  const boundaryIndex = canonicalMigrations.indexOf(adoptionBoundary);
  assert.ok(boundaryIndex > 0, `${adoptionBoundary} must exist in the canonical migration chain`);

  await fs.rm(workDir, { recursive: true, force: true });
  await fs.mkdir(workDir, { recursive: true });
  await writeConfig();
  await writeLegacyAdoptionBootstrap();

  const beforeDataMigration = canonicalMigrations.slice(0, boundaryIndex);
  const fromDataMigration = canonicalMigrations.slice(boundaryIndex);

  console.log(`[clean-d1] applying ${beforeDataMigration.length} canonical migrations to an empty local D1`);
  await stageMigrations(beforeDataMigration);
  applyMigrations();

  console.log("[clean-d1] restoring the historical local-only adoption precondition required by 0038");
  executeSqlFile(bootstrapPath);

  console.log(`[clean-d1] applying remaining ${fromDataMigration.length} canonical migrations unchanged`);
  await stageMigrations(fromDataMigration);
  applyMigrations();

  validateMigrationMetadata(canonicalMigrations);
  const tableCount = validateSchema();
  validateCriticalState();
  await validateRetiredProfileMappings(canonicalMigrations);

  console.log(`[clean-d1] PASS — ${canonicalMigrations.length} migrations, ${tableCount} Drizzle tables, schema and critical state verified`);
}

await main();
