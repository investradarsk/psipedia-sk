import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "../config/public-site.ts";
import {
  CI_ONLY_ENV_NAMES,
  OPTIONAL_ENV_NAMES,
  PRODUCTION_AUTH_ENV_NAMES,
  SECRET_ENV_NAMES,
} from "../config/runtime-env.ts";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseEnvFile(source) {
  const entries = new Map();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    assert.ok(separator > 0, `.env.example contains an invalid line: ${rawLine}`);
    entries.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return entries;
}

async function auditTrackedSecretAssignments(root) {
  const output = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  const files = output.split("\0").filter(Boolean).filter((file) =>
    file.startsWith(".github/workflows/")
    || /^\.env/i.test(path.basename(file))
    || /^wrangler\.(jsonc?|toml)$/i.test(path.basename(file))
    || file.startsWith("config/"),
  );

  for (const file of files) {
    const source = await fs.readFile(path.join(root, file), "utf8");
    for (const secretName of SECRET_ENV_NAMES) {
      const shellAssignment = new RegExp(`^\\s*(?:export\\s+)?${secretName}=([^\\r\\n]*)$`, "m").exec(source)?.[1]?.trim();
      const yamlAssignment = new RegExp(`^\\s*${secretName}:\\s*([^#\\r\\n]+)$`, "m").exec(source)?.[1]?.trim();
      const jsonAssignment = new RegExp(`"${secretName}"\\s*:\\s*"([^"]+)"`).exec(source)?.[1]?.trim();
      const value = shellAssignment || yamlAssignment || jsonAssignment;
      if (!value) continue;

      const intentionalCiFixture = file.startsWith(".github/workflows/")
        && (secretName === "PII_ENCRYPTION_KEY" || secretName === "PII_HASH_KEY")
        && source.includes("Configure CI-only local PII keys");
      assert.equal(intentionalCiFixture, true, `${file} contains a tracked value for ${secretName}`);
    }
  }
}

export async function auditConfigurationContract(root = defaultRoot) {
  const read = (relativePath) => fs.readFile(path.join(root, relativePath), "utf8");
  const [
    wranglerText,
    resourcesText,
    hostingText,
    localToolingText,
    envExampleText,
    packageText,
    packageLockText,
    viteText,
    cleanD1Text,
    seoText,
  ] = await Promise.all([
    read("wrangler.jsonc"),
    read("config/cloudflare-resources.json"),
    read(".openai/hosting.json"),
    read("config/local-cloudflare-tooling.json"),
    read(".env.example"),
    read("package.json"),
    read("package-lock.json"),
    read("vite.config.ts"),
    read("scripts/validate-clean-d1.mjs"),
    read("lib/seo.ts"),
  ]);

  const wrangler = JSON.parse(wranglerText);
  const resources = JSON.parse(resourcesText);
  const hosting = JSON.parse(hostingText);
  const localTooling = JSON.parse(localToolingText);
  const packageLock = JSON.parse(packageLockText);
  const envExample = parseEnvFile(envExampleText);

  assert.equal(typeof wrangler.compatibility_date, "string", "wrangler.jsonc must own production compatibility_date");
  assert.match(wrangler.compatibility_date, /^\d{4}-\d{2}-\d{2}$/, "production compatibility_date must be YYYY-MM-DD");
  assert.equal(wrangler.d1_databases, undefined, "root wrangler.jsonc must not duplicate generated D1 bindings");
  assert.equal(wrangler.r2_buckets, undefined, "root wrangler.jsonc must not duplicate generated R2 bindings");

  assert.equal(typeof localTooling.compatibility_date, "string", "local Cloudflare tooling contract must declare compatibility_date");
  assert.match(localTooling.compatibility_date, /^\d{4}-\d{2}-\d{2}$/, "local tooling compatibility_date must be YYYY-MM-DD");
  assert.ok(
    localTooling.compatibility_date <= wrangler.compatibility_date,
    "local tooling compatibility target must not be newer than the production Worker contract",
  );

  const resolvedVitePlugin = packageLock.packages?.["node_modules/@cloudflare/vite-plugin"]?.version;
  const resolvedWrangler = packageLock.packages?.["node_modules/wrangler"]?.version;
  const resolvedMiniflare = packageLock.packages?.["node_modules/miniflare"]?.version;
  const resolvedWorkerd = packageLock.packages?.["node_modules/workerd"]?.version;
  for (const [name, version] of [
    ["@cloudflare/vite-plugin", resolvedVitePlugin],
    ["wrangler", resolvedWrangler],
    ["miniflare", resolvedMiniflare],
    ["workerd", resolvedWorkerd],
  ]) {
    assert.equal(typeof version, "string", `package-lock.json must resolve ${name}`);
    assert.ok(version, `package-lock.json resolved ${name} must not be empty`);
  }

  assert.match(resources.account_id ?? "", /^[a-f0-9]{32}$/, "canonical Cloudflare account_id must be a 32-character hex identifier");

  const d1 = resources.d1;
  assert.equal(typeof d1?.binding, "string", "canonical resource config must own D1 binding");
  assert.ok(d1.database_name && d1.database_id, "canonical D1 config must include database_name and database_id");
  assert.equal(d1.migrations_dir, "./drizzle", "canonical D1 migrations_dir must be ./drizzle");
  assert.equal(hosting.d1, d1.binding, ".openai/hosting.json must mirror the canonical D1 binding");

  const r2 = resources.r2;
  assert.equal(typeof r2?.binding, "string", "canonical resource config must own R2 binding");
  assert.ok(r2.bucket_name, "canonical R2 config must include bucket_name");
  assert.equal(hosting.r2, r2.binding, ".openai/hosting.json must mirror the canonical R2 binding");

  const submissionR2 = resources.submission_r2;
  assert.equal(typeof submissionR2?.binding, "string", "canonical resource config must own private submission R2 binding");
  assert.ok(submissionR2.bucket_name, "canonical private submission R2 config must include bucket_name");
  assert.notEqual(submissionR2.binding, r2.binding, "private submission R2 binding must be distinct from the public bucket binding");

  assert.equal(wrangler.assets?.binding, "ASSETS", "wrangler.jsonc must own ASSETS binding");
  assert.equal(wrangler.images?.binding, "IMAGES", "wrangler.jsonc must own IMAGES binding");
  assert.equal(wrangler.version_metadata?.binding, "CF_VERSION_METADATA", "wrangler.jsonc must own version metadata binding");
  assert.equal(wrangler.vars?.AUTH_MODE, "cloudflare-access", "production AUTH_MODE must fail closed to cloudflare-access");
  assert.ok(wrangler.vars?.ACCESS_TEAM_DOMAIN, "production ACCESS_TEAM_DOMAIN must be declared in wrangler.jsonc");
  assert.ok(wrangler.vars?.ACCESS_AUD, "production ACCESS_AUD must be declared in wrangler.jsonc");
  assert.equal(
    wrangler.vars?.PARTNER_FROM_EMAIL,
    "Psipedia.sk <recenzie@psipedia.sk>",
    "production PARTNER_FROM_EMAIL must stay deployment-persistent in wrangler.jsonc",
  );
  assert.equal(
    wrangler.vars?.PROFILE_REVIEW_SUBMISSIONS_ENABLED,
    "true",
    "production review submissions must stay enabled in canonical wrangler config",
  );
  assert.equal(
    wrangler.vars?.LOST_FOUND_SUBMISSIONS_ENABLED,
    "true",
    "production LOST/FOUND submissions must stay enabled in canonical wrangler config",
  );
  // Prevent Wrangler/Workers Builds from erasing the Services V3 release flags
  // the owner already enabled via Dashboard. These are non-secret, manually
  // operated gates. The *automatic* D1 -> Notion worker stays disabled.
  for (const name of [
    "SERVICE_CATALOG_ADMIN_WRITES_ENABLED",
    "SERVICE_CATALOG_NOTION_MIRROR_READY",
    "SERVICE_CATALOG_NOTION_EXECUTOR_ENABLED",
    "SERVICE_CATALOG_NOTION_PAGE_CREATES_ENABLED",
  ]) {
    assert.equal(wrangler.vars?.[name], "true", `Services V3 release flag ${name} must survive Wrangler deploys`);
  }
  // Keep the prepared V3 gates, but the owner resumed only profile sync.
  for (const name of [
    "SERVICE_CATALOG_NOTION_AUTO_PAGE_CREATES_ENABLED",
    "SERVICE_CATALOG_PUBLIC_FILTERS_ENABLED",
  ]) {
    assert.equal(wrangler.vars?.[name], "true", `Services V3 final release flag ${name} must remain enabled`);
  }
  assert.equal("NOTION_API_TOKEN" in (wrangler.vars ?? {}), false, "Notion API token must remain a Cloudflare secret");

  assert.equal(wrangler.vars?.NOTION_MIGRATION_PAUSED, "false", "the approved profile-only resume must enable the shared inbox");
  assert.equal(wrangler.vars?.NOTION_PROFILE_V4_ENABLED, "true", "V4 profiles must remain enabled");
  assert.equal(wrangler.vars?.NOTION_WEBHOOK_INBOX_ENABLED, "true", "the signed receipt inbox must remain enabled");
  assert.equal(wrangler.vars?.NOTION_ARTICLE_SYNC_ENABLED, "false", "articles remain excluded from the profile-only resume");
  assert.equal(wrangler.vars?.SERVICE_CATALOG_NOTION_AUTO_ENABLED, "false", "the separate catalog automation remains excluded from the profile-only resume");
  assert.equal(
    wrangler.vars?.NOTION_ARTICLES_DATA_SOURCE_ID,
    "ae042534-c878-427e-bc76-ef587a8c61cf",
    "production Notion article sync must stay pinned to the exact Články data source",
  );
  // Retired profile sync flags must not be reintroduced by deployments.
  for (const name of [
    "NOTION_BREED_SYNC_ENABLED",
    "NOTION_BREED_WORKCOPY_SYNC_ENABLED",
    "NOTION_MANUAL_TRANSFER_ENABLED",
    "NOTION_EVENT_SYNC_ENABLED",
    "NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED",
    "NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED",
    "NOTION_UNIFIED_FIELD_SYNC_ENABLED",
    "NOTION_EVENTS_NOTION_PRIORITY_A_ENABLED",
    "NOTION_GEMINI_22_PRIORITY_A_ENABLED",
    "NOTION_DIRECTORY_SYNC_ENABLED",
    "NOTION_ESHOP_SYNC_ENABLED",
    "NOTION_BREED_WORKCOPY_STAGE_ENABLED",
    "NOTION_BREED_WORKCOPY_BASELINE_ENABLED",
    "NOTION_BREED_WORKCOPY_REBASELINE_ENABLED",
    "NOTION_BREED_WORKCOPY_ACTIVATE_ENABLED"
  ]) {
    assert.equal(name in (wrangler.vars ?? {}), false, `Retired profile sync flag ${name} must not be configured`);
    assert.equal(envExample.has(name), false, `Retired profile sync flag ${name} must not be documented as active`);
  }

  for (const secretName of SECRET_ENV_NAMES) {
    assert.equal(secretName in (wrangler.vars ?? {}), false, `${secretName} must not be committed in wrangler vars`);
  }

  const documentedEnvNames = [
    ...SECRET_ENV_NAMES,
    ...OPTIONAL_ENV_NAMES,
    ...CI_ONLY_ENV_NAMES,
  ];
  for (const name of documentedEnvNames) {
    assert.ok(envExample.has(name), `.env.example must document ${name}`);
  }
  for (const name of SECRET_ENV_NAMES) {
    assert.equal(envExample.get(name), "", `.env.example must not contain a value for ${name}`);
  }

  for (const name of PRODUCTION_AUTH_ENV_NAMES) {
    assert.equal(envExample.has(name), false, `${name} is canonical wrangler config, not a local secret/example env`);
  }

  // E2E_BASE_URL is intentionally CI/test-specific: localhost jobs and the
  // read-only production smoke use different targets. It is not the site's
  // canonical URL source. The application/package production path uses SITE_URL.
  for (const [file, source] of [["package.json", packageText], ["lib/seo.ts", seoText]]) {
    assert.equal(source.includes(SITE_URL), false, `${file} must consume canonical SITE_URL instead of hard-coding it`);
  }

  assert.equal(viteText.includes(d1.database_id), false, "vite.config.ts must not duplicate the canonical D1 database_id");
  assert.equal(viteText.includes(d1.database_name), false, "vite.config.ts must not duplicate the canonical D1 database_name");
  assert.equal(viteText.includes(r2.bucket_name), false, "vite.config.ts must not duplicate the canonical R2 bucket_name");
  assert.equal(viteText.includes(submissionR2.bucket_name), false, "vite.config.ts must not duplicate the private submission R2 bucket_name");
  assert.ok(viteText.includes("resourceConfig.submission_r2"), "vite.config.ts must include the canonical private submission R2 binding");
  assert.equal(viteText.includes(wrangler.compatibility_date), false, "vite.config.ts must not hard-code the production compatibility date");
  assert.equal(viteText.includes(localTooling.compatibility_date), false, "vite.config.ts must not hard-code the local tooling compatibility date");
  assert.ok(viteText.includes("local-cloudflare-tooling.json"), "vite.config.ts must consume the explicit local tooling compatibility contract");
  assert.ok(viteText.includes("cloudflare-resources.json"), "vite.config.ts must consume the canonical resource contract");
  assert.equal(cleanD1Text.includes(`compatibility_date: \"${wrangler.compatibility_date}\"`), false, "clean-D1 config must derive production compatibility_date");
  assert.equal(cleanD1Text.includes(`binding: \"${d1.binding}\"`), false, "clean-D1 config must derive the D1 binding");

  await auditTrackedSecretAssignments(root);

  return Object.freeze({
    siteUrl: SITE_URL,
    compatibilityDate: wrangler.compatibility_date,
    localCompatibilityDate: localTooling.compatibility_date,
    localCloudflareToolchain: Object.freeze({
      vitePlugin: resolvedVitePlugin,
      wrangler: resolvedWrangler,
      miniflare: resolvedMiniflare,
      workerd: resolvedWorkerd,
    }),
    cloudflareAccountId: resources.account_id,
    d1Binding: d1.binding,
    r2Binding: r2.binding,
    submissionR2Binding: submissionR2.binding,
    secretEnvNames: [...SECRET_ENV_NAMES],
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await auditConfigurationContract();
  console.log(
    `[config] PASS — ${result.siteUrl}; D1=${result.d1Binding}; R2=${result.r2Binding}; productionCompatibility=${result.compatibilityDate}; localCompatibility=${result.localCompatibilityDate}; workerd=${result.localCloudflareToolchain.workerd}`,
  );
}
