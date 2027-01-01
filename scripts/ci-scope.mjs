import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { planDistinctPackageSuites } from "./ci-test-groups.mjs";

export const CI_SCOPE_VERSION = 9;

const RULES = {
  ADMIN: [
    /^app\/admin\//,
    /^app\/api\/admin\//,
    /^components\/admin-/,
    /^lib\/admin-/,
  ],
  MAPS: [
    /^app\/mapa\//,
    /^app\/admin\/mapy\//,
    /^app\/api\/map\//,
    /^app\/api\/admin\/geo\//,
    /^components\/map\//,
    /^components\/admin-(?:geo|google-place|profile-google-maps)/,
    /^lib\/(?:geo|map-|public-map-runtime|google-place|organization-google-maps)/,
    /^scripts\/map-/,
    /^tests\/(?:map|geo|google-place|profile-google-unified|public-location-map)/,
    /^drizzle\/(?:0064|0074|0077|0090)_/,
    /^\.github\/workflows\/map-/,
  ],
  ORGANIZATION_PROFILES: [
    /^app\/organizacie\//,
    /^app\/admin\/organizacie\//,
    /^app\/api\/admin\/organizations\//,
    /^components\/(?:organization-profile|admin-organization)/,
    /^lib\/(?:help-organization|organization-)/,
    /^tests\/(?:organization-|help-organization)/,
    /^drizzle\/(?:0034|0036|0038|0039|0040|0041|0042)_/,
  ],
  DIRECTORY_SERVICES: [
    /^app\/adresar\//,
    /^app\/admin\/adresar\//,
    /^app\/api\/admin\/directory\//,
    /^components\/directory-/,
    /^lib\/directory-/,
    /^tests\/directory-/,
    /^tests\/e2e\/(?:admin-directory-filters|services-detail-shell|services-search-layout)\.spec\.ts$/,
    /^tests\/fixtures\/directory-admin-e2e\.sql$/,
    /^drizzle\/(?:0019|0031|0074|0077|0098)_/,
  ],
  EVENTS: [
    /^app\/podujatia\//,
    /^app\/admin\/podujatia\//,
    /^app\/admin\/events\//,
    /^app\/api\/admin\/events\//,
    /^components\/(?:events-|event-)/,
    /^lib\/(?:event|notion-event)/,
    /^tests\/(?:event|admin-events|notion-event)/,
  ],
  HELP: [
    /^app\/pomoc-psom\//,
    /^components\/(?:help-|adoption-|lost-found)/,
    /^lib\/(?:help-|adoption|lost-found)/,
    /^tests\/(?:help-|adoption|lost-found)/,
  ],
  ARTICLES: [
    /^app\/clanky\//,
    /^app\/admin\/clanky\//,
    /^app\/admin\/novy\//,
    /^app\/api\/admin\/articles\//,
    /^components\/(?:article-|editorial-|admin-article-|admin-rich-text-editor)/,
    /^lib\/(?:article-|editorial-)/,
    /^tests\/(?:article-|editorial-|admin-article)/,
  ],
  BREEDS: [
    /^app\/plemena\//,
    /^app\/admin\/plemena\//,
    /^app\/api\/admin\/breeds\//,
    /^components\/admin-breed-/,
    /^lib\/(?:breed-|admin-breeds)/,
    /^tests\/(?:breed-|breeds-)/,
  ],
  SEARCH: [
    /^app\/hladat\//,
    /^lib\/portal-search/,
    /^tests\/portal-search/,
    /^tests\/e2e\/search\.spec\.ts$/,
  ],
  REVIEWS: [
    /^app\/recenz/,
    /^app\/admin\/recenzie/,
    /^app\/api\/review-author\//,
    /^app\/api\/admin\/profile-reviews\//,
    /^components\/(?:profile-review|review-author)/,
    /^lib\/(?:profile-review|review-author)/,
    /^tests\/(?:profile-review|review-author|reviews-)/,
    /^drizzle\/0062_/,
  ],
  PARTNER: [
    /^app\/partner\//,
    /^app\/api\/partner\//,
    /^app\/admin\/partners\//,
    /^app\/api\/admin\/partners\//,
    /^components\/(?:partner-|admin-partner-)/,
    /^lib\/partner-/,
    /^tests\/partner-/,
    /^drizzle\/(?:0059|0060|0061|0063|0065|0066|0067|0068|0069|0070|0072)_/,
  ],
  NOTION: [
    /(^|\/)notion-/,
    /^app\/api\/admin\/notion/,
    /^tests\/notion-/,
    /^drizzle\/(?:0044|0045|0047|0098|0102|0108|0115)_/,
  ],
  AUTOMATION: [
    /(^|\/)automation-/,
    /(^|\/)data-automation/,
    /^app\/admin\/automatizacie\//,
    /^app\/api\/admin\/automation/,
    /^tests\/(?:automation-|data-automation)/,
    /^drizzle\/(?:0050|0052|0055|0056|0057|0073|0075|0076|0078|0079|0080|0081|0082|0083|0084|0085|0086|0087|0088|0089|0091|0092|0093|0094|0095|0096|0097)_/,
  ],
  GEMINI_AUTOMATION: [
    /^lib\/gemini-(direct|canonical|external)-.*\.ts$/,
    /^scripts\/gemini-direct-.*\.mjs$/,
    /^app\/api\/internal\/gemini-agent\//,
    /^components\/admin-gemini-/,
    /^tests\/gemini-.*\.test\.mjs$/,
    /^lib\/gemini-notion-.*\.ts$/,
    /^scripts\/gemini-notion-.*\.mjs$/,
    /^components\/admin-gemini-notion-.*\.tsx$/,
    /^tests\/gemini-notion-.*\.(test|mjs)/,
    /^drizzle\/0124_gemini_notion_review_locks\.sql$/,
    /^app\/admin\/automatizacie-gemini\//,
    /^app\/api\/admin\/gemini-automation\//,
    /^components\/admin-gemini-automation/,
    /^lib\/admin-navigation\.ts$/,
    /^components\/admin-navigation\.tsx$/,
    /^lib\/gemini-automation-.*\.ts$/,
    /^tests\/gemini-automation-.*\.test\.mjs$/,
    /^tests\/gemini-events-.*\.test\.mjs$/,
    /^drizzle\/0117_gemini_events_rejections\.sql$/,
    /^components\/admin-gemini-event-concept-review\.tsx$/,
    /^drizzle\/0113_gemini_automation_foundation\.sql$/,
    /^drizzle\/0114_gemini_dedupe\.sql$/,
    /^drizzle\/0115_gemini_notion_bridge\.sql$/,
  ],
  PWA: [
    /^app\/manifest\.ts$/,
    /^public\/(?:sw\.js|pwa\/)/,
    /^components\/admin-pwa/,
    /^lib\/admin-(?:push|web-push)/,
    /^tests\/admin-pwa/,
    /^drizzle\/0054_/,
  ],
  SUBMISSIONS: [
    /submission/,
    /^app\/api\/admin\/moderation\//,
    /^lib\/(?:moderation-|private-media|resource-access|turnstile|rate-limit|pii-crypto)/,
    /^tests\/submission-/,
    /^drizzle\/0029_/,
  ],
  DATABASE_MIGRATIONS: [
    /^drizzle\//,
    /^db\//,
    /^scripts\/(?:check-migration-safety|validate-clean-d1|production-d1-migrate)\.mjs$/,
    /^tests\/(?:migration-safety|production-d1-)/,
    /^migration-safety\.baseline\.json$/,
    /^\.github\/workflows\/(?:clean-d1-migration-validation|production-d1-migrate)\.yml$/,
  ],
  VISUAL: [
    // Shared public shell needs visual contracts, not every domain integration suite.
    /^app\/(?:layout\.tsx|globals\.css|design-system\.css|premium-foundation\.css)$/,
    /^components\/public-visual-system\//,
    /^components\/admin-section-visuals/,
    /^lib\/section-(?:visual|store)/,
    /^tests\/(?:unified-section-hero|section-hero-v2)/,
    /^tests\/e2e\/unified-section-hero\.spec\.ts$/,
    /^\.github\/workflows\/(?:unified-section-hero-ci|section-hero-v2-ci)\.yml$/,
  ],
  AI_DISCOVERY: [
    /^app\/sitemap\.ts$/,
    /^app\/plemena\/\[slug\]\/page\.tsx$/,
    /^app\/adresar\/(?:\[category\]\/(?:mesto|okres|kraj)\/\[locationSlug\]|chovatelske-stanice\/(?:kraj\/\[regionSlug\]|plemeno\/\[breedSlug\](?:\/kraj\/\[regionSlug\])?))\/page\.tsx$/,
    /^components\/(?:article-detail|directory-profile-detail|organization-profile-detail|event-detail|adoption-detail|lost-found-dog-detail|related-entity-list)(?:\.|\/)/,
    /^components\/help-details\//,
    /^lib\/(?:internal-discovery|slovak-location-landings|breeding-station-landings|breeding-station-sitemap|directory-location-landings|directory-location-sitemap|directory-profile-schema|directory-profile-metadata|directory-sitemap|article-discovery|entity-sitemap|sitemap-parity|sitemap-runtime|sitemap-seo|ai-referral)\.ts$/,
    /^scripts\/bootstrap-internal-discovery-e2e\.mjs$/,
    /^tests\/(?:internal-discovery|breeding-station-ai-landings|directory-ai-landings-scale|article-discovery|seo-structured-data-2|sitemap-seo|rendered-html|ai-referral)\.test\.mjs$/,
    /^tests\/e2e\/(?:internal-discovery|ai-discovery-hardening)\.spec\.ts$/,
    /^\.github\/workflows\/ai-internal-discovery-click-value-ci\.yml$/,
  ],
  ENTITY_SURFACES: [
    /^app\/sitemap\.ts$/,
    /^app\/\[section\]\/\[slug\]\/page\.tsx$/,
    /^app\/plemena\/\[slug\]\/page\.tsx$/,
    /^app\/pomoc-psom\/(?:adopcia\/\[slug\]|\[category\]\/\[slug\])\/page\.tsx$/,
    /^app\/adresar\/\[category\]\/\[slug\]\/page\.tsx$/,
    /^app\/organizacie\/\[slug\]\/page\.tsx$/,
    /^components\/(?:article-detail|event-detail|organization-profile-detail|adoption-detail|lost-found-dog-detail|directory-profile-detail|structured-data)(?:\.|\/)/,
    /^components\/help-details\//,
    /^components\/detail-primitives\//,
    /^lib\/(?:event-schema|organization-profile-presentation|organization-seo|adoption-detail|directory-detail-presentation|directory-profile-metadata|directory-profile-schema|article-seo|content-seo|seo|canonical-resource|sitemap-parity|sitemap-runtime|sitemap-seo|entity-sitemap|organization-sitemap|adoption-sitemap)\.ts$/,
    /^tests\/(?:sitewide-ai-entity-surface|events-phase4|adoption-detail|organization-profile-presentation|organization-seo|seo-structured-data-2|directory-detail-presentation|sitemap-seo|rendered-html|social-metadata|social-metadata-rendered)\.test\.mjs$/,
    /^tests\/e2e\/(?:event-detail-phase4|adoption|breed-profile|lost-found-dogs|help-detail-primitives)\.spec\.ts$/,
    /^\.github\/workflows\/sitewide-ai-entity-surface-ci\.yml$/,
  ],
  HOME: [
    /^app\/page\.tsx$/,
    /^components\/(?:home-|homepage-|name-day)/,
    /^lib\/(?:homepage-|home-|dog-name-day|name-day)/,
    /^tests\/(?:homepage-|home-|name-day)/,
  ],
  PUBLIC_CONTENT: [
    /^app\/(?:steniatka|starostlivost|aktivity|novinky|zdravie|vycvik)\//,
    /^app\/\[section\]\//,
  ],
  SEO_PERFORMANCE: [
    /^app\/(?:sitemap|robots)\.ts$/,
    /^lib\/(?:seo|sitemap|public-html-cache|public-anonymous-html-cache|public-read-retry|performance-|web-perf)/,
    /^tests\/(?:seo-|sitemap-|performance-|public-html-cache|web-perf)/,
    /^scripts\/start-public-regression-ci\.sh$/,
    /^tests\/fixtures\/public-regression-ci\.sql$/,
  ],
  FACEBOOK: [
    /^(?:lib|components|tests|scripts)\/(?:admin-)?(?:notion-)?facebook-/,
    /^app\/(?:api\/)?admin\/facebook\//,
  ],
  SHARED_CORE: [
    /^lib\/(?:auth|admin-auth|admin-mutation-origin|partner-auth(?:-store)?|partner-origin|pii-crypto|private-media|resource-access(?:-store)?|turnstile|rate-limit)\.ts$/,
    /^worker\/index\.ts$/,
    /^db\/index\.ts$/,
    /^config\/(?:runtime-env|public-site)\.ts$/,
    /^config\/cloudflare-resources\.json$/,
    /^build\//,
    /^\.openai\/hosting\.json$/,
    /^(?:vite\.config\.ts|playwright\.config\.ts|tsconfig\.json|eslint\.config\.mjs|wrangler\.jsonc)$/,
    /^scripts\/(?:build-verified\.sh|check-config-contract\.mjs|validate-artifact\.sh|validate-deploy-artifact\.mjs|sites-env\.sh)$/,
  ],
};

const DOC_RE = /^(?:README(?:\.[^/]+)?|docs\/|\.github\/(?:ISSUE_TEMPLATE|PULL_REQUEST_TEMPLATE)\/)|\.(?:md|mdx|txt)$/i;

function normalizeFiles(files) {
  return [...new Set(files.map((file) => file.trim().replaceAll("\\", "/")).filter(Boolean))].sort();
}

function isDocsOnlyFile(file) {
  // Served text and executable MDX routes are product changes, not documentation.
  if (file.startsWith("public/") || (/^(?:app|components|lib|worker|config|db|build)\//.test(file) && !/\/README\.md$/i.test(file))) return false;
  return DOC_RE.test(file) || /\.(?:md|mdx|txt)$/i.test(file);
}

const CI_CONTROL_RE = /^(?:\.github\/workflows\/|\.github\/ci\/(?:offline-suites|notion-quality-suites)\.json$|scripts\/(?:ci-scope(?:-conditions)?|ci-offline-scope|check-ci-scope|ci-test-groups|ci-build-artifact|ci-result-gate|ci-v2-inventory)\.mjs$|tests\/(?:ci-v2-[^/]+|ci-two-stage-guards)\.test\.mjs$)/;

// Deliberately a superset of DS-0B's internal selection so we may cheaply skip
// the whole job for unrelated PRs without losing relevant visual regressions.
const PUBLIC_DS0B_RE = [
  /^(?:app\/info-premium\.module\.css|app\/novinky\/poslat-tip\/page\.tsx|components\/news-tip-form\.tsx|tests\/(?:e2e\/(?:premium-information|news-tip-form)\.spec\.ts|public-premium-information\.test\.mjs))$/,
  /^\.github\/workflows\/playwright-e2e\.yml$/,
  /^app\/(?:layout\.tsx|globals\.css|design-system\.css|premium-foundation\.css)$/,
  /^app\/(?:adresar|pomoc-psom|podujatia|recenzie|steniatka|starostlivost|aktivity|\[section\])\//,
  /^components\/(?:public-visual-system\/|detail-primitives\/|directory-|help-|events?-|reviews-hub\.tsx$|editorial-|home-portal-search\.tsx$|public-filter-disclosure\.tsx$|page-system\.tsx$|site-header|site-footer|cookie-consent)/,
  /^lib\/navigation-store\.ts$/,
  /^lib\/(?:directory-|events?(?:-|\.ts$)|editorial-|help-|section-(?:visual|store))/,
  /^scripts\/start-public-regression-ci\.sh$/,
  /^tests\/fixtures\/public-regression-ci\.sql$/,
  /^tests\/(?:global-design-unification|public-search-simplify|public-landing-alignment|public-unification-completion|public-design-tokens)\.test\.mjs$/,
  /^tests\/(?:e2e\/directory-unified-layout\.spec\.ts|public-details-v2-ui\.test\.mjs)$/,
];

const AUTOMATION_BROAD_RE = /^(?:lib\/(?:data-automation(?:\.ts|-apply\.ts|-canonical-apply\.ts|-store\.ts|-runner\.ts|-governance\.ts|-identity\.ts|-dynamic-identity\.ts|-matching\.ts|-clustering\.ts|-capability-registry\.ts|-draft-mapper\.ts|-enrichment-normalize\.ts|-enrichment-template\.ts|-http-policy\.ts|-source-store\.ts|-source-provisioning\.ts|-source-scoped-extraction\.ts|-generic-source-extractor\.ts|-ingestion-receipts\.ts|-lifecycle(?:-apply|-store)?\.ts)|automation-record-suppressions\.ts|canonical-draft-delete\.ts)|drizzle\/(?:0050|0052|0055|0056|0057|0073|0075|0076|0078|0079|0080|0081|0082|0083|0084|0085|0086|0087|0088|0089|0091|0092|0093|0094|0095|0096|0097)_|tests\/fixtures\/data-automation\/|\.github\/workflows\/data-automation-(?:ci|v2-ci)\.yml$)/;

const AUTOMATION_ADMIN_E2E_RE = /^(?:app\/admin\/(?:operations\/automation|automatizacie)\/|app\/api\/admin\/(?:automation-sources|automation-source-candidates|automation-lifecycle|canonical-drafts)\/|components\/admin-automation-(?:source|lifecycle)-|components\/admin-canonical-draft-delete\.tsx$|lib\/(?:admin-automation-api|data-automation-(?:source-admin|source-activation|source-matching|source-presets|update-review|address-review(?:-store)?|cluster-admin|match-review))\.ts$|tests\/e2e\/(?:data-automation-v2|canonical-draft-delete)\.spec\.ts$|tests\/fixtures\/canonical-draft-delete-e2e\.sql$)/;


const REVIEW_AUTH_PATHS = [
  "app/recenzia/**",
  "app/api/review-author/**",
  "components/review-author-*",
  "components/profile-review-section.tsx",
  "components/profile-review-section.module.css",
  "components/cookie-consent.tsx",
  "components/programmatic-ad-loader.tsx",
  "lib/review-author-*",
  "lib/resource-access.ts",
  "lib/resource-access-store.ts",
  "lib/pii-crypto.ts",
  "lib/rate-limit.ts",
  "lib/turnstile.ts",
  "tests/review-author-auth.test.mjs",
  "tests/e2e/review-author-auth.spec.ts",
  "tests/fixtures/review-author-auth-e2e.sql",
  ".github/workflows/review-author-auth-ci.yml",
];
const REVIEW_SUBMISSION_PATHS = [
  "app/recenzia/**",
  "app/api/review-author/reviews/**",
  "components/profile-review-section.tsx",
  "components/profile-review-submission-form.tsx",
  "components/profile-review-submission-form.module.css",
  "lib/profile-review-domain.ts",
  "lib/profile-review-read.ts",
  "lib/profile-review-submission.ts",
  "lib/review-author-auth.ts",
  "lib/review-author-auth-store.ts",
  "lib/review-author-return-to.ts",
  "lib/review-author-security.ts",
  "lib/submission-feature-flags.ts",
  "lib/submission-security.ts",
  "lib/turnstile.ts",
  "lib/rate-limit.ts",
  "tests/profile-review-submission.test.mjs",
  "tests/review-author-auth.test.mjs",
  "tests/profile-review-read.test.mjs",
  "tests/e2e/profile-review-submission.spec.ts",
  "tests/e2e/review-author-auth.spec.ts",
  "tests/fixtures/profile-review-submission-e2e.sql",
  ".github/workflows/profile-review-submission-ci.yml",
];
const REVIEW_SHARED_PATHS = [
  "scripts/ci-build-artifact.mjs",
  "tests/ci-v2-shared-build.test.mjs",
  "package.json",
  "package-lock.json",
  "vite.config.ts",
  "scripts/build-verified.sh",
  "scripts/validate-deploy-artifact.mjs",
  "scripts/ci-scope.mjs",
  "tests/ci-v2-scope.test.mjs",
  "scripts/review-e2e-local.sh",
  "tests/ci-v2-review-e2e.test.mjs",
  "tests/ci-v2-result-gate.test.mjs",
  "scripts/ci-result-gate.mjs",
  "db/isolated/directory_admin_sql_completion.sql",
  "tests/fixtures/directory-admin-e2e.sql",
];

export const REVIEW_PR_PATHS = Object.freeze([
  ...new Set([...REVIEW_AUTH_PATHS, ...REVIEW_SUBMISSION_PATHS, ...REVIEW_SHARED_PATHS]),
]);

// Only the positive, simple GitHub globs listed above are accepted. Brackets
// are literal route names, not regex character classes.
function reviewPathMatches(file, pattern) {
  const regex = pattern.split(/(\*\*|\*)/).map((part) => {
    if (part === "**") return ".*";
    if (part === "*") return "[^/]*";
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  return new RegExp("^" + regex + "$").test(file);
}

export function reviewPrSelection(inputFiles, { eventName = "pull_request", trusted = true } = {}) {
  if (eventName === "workflow_dispatch") return { auth: false, submission: true };
  const files = normalizeFiles(inputFiles);
  const matches = (patterns) => files.some((file) => patterns.some((pattern) => reviewPathMatches(file, pattern)));
  if (!trusted || !files.length || matches(REVIEW_SHARED_PATHS)) return { auth: true, submission: true };
  const auth = matches(REVIEW_AUTH_PATHS);
  const submission = matches(REVIEW_SUBMISSION_PATHS);
  // If a triggered workflow cannot establish its ownership, keep both suites.
  return auth || submission ? { auth, submission } : { auth: true, submission: true };
}

const TEST_GROUPS = Object.freeze(["code-quality", "build", "database", "public", "admin", "partner", "integrations", "seo-performance"]);
const SCOPE_GROUPS = {
  ADMIN: ["admin"], MAPS: ["public", "integrations"],
  ORGANIZATION_PROFILES: ["public", "database"], DIRECTORY_SERVICES: ["public", "database", "seo-performance"],
  EVENTS: ["public", "admin"], HELP: ["public", "admin", "database"],
  ARTICLES: ["public", "seo-performance"], BREEDS: ["public", "seo-performance"],
  SEARCH: ["public"], REVIEWS: ["partner"], PARTNER: ["partner", "admin"],
  NOTION: ["integrations"], AUTOMATION: ["integrations", "admin"],
  GEMINI_AUTOMATION: ["integrations", "admin"], PWA: ["admin"],
  SUBMISSIONS: ["partner", "public"], DATABASE_MIGRATIONS: ["database"],
  VISUAL: ["public"], AI_DISCOVERY: ["seo-performance"], ENTITY_SURFACES: ["public", "seo-performance"],
  HOME: ["public"], PUBLIC_CONTENT: ["public", "seo-performance"],
  SEO_PERFORMANCE: ["seo-performance"], FACEBOOK: ["integrations"], SHARED_CORE: TEST_GROUPS,
};

// Reporting/transition plan only. Legacy required and domain gates remain the
// authority until the complete workflow-only test inventory has parity.
export function plannedTestGroups(result) {
  if (result.fullCore) return [...TEST_GROUPS];
  if (result.docsOnly || result.ciControlOnly) return ["code-quality"];
  const groups = new Set(["code-quality", "build"]);
  for (const name of result.scopes) for (const group of SCOPE_GROUPS[name] ?? TEST_GROUPS) groups.add(group);
  return TEST_GROUPS.filter((name) => groups.has(name));
}

function isCiControlFile(file) {
  return CI_CONTROL_RE.test(file);
}

// Only explicitly test-prefixed npm scripts may bypass dependency-level regression.
// Any other package change (including install/build/lifecycle scripts) remains fail-closed.
export function isTestScriptOnlyPackageChange(baseManifest, headManifest) {
  try {
    const before = typeof baseManifest === "string" ? JSON.parse(baseManifest) : baseManifest;
    const after = typeof headManifest === "string" ? JSON.parse(headManifest) : headManifest;
    if (!before || !after || typeof before !== "object" || typeof after !== "object" ||
        Array.isArray(before) || Array.isArray(after)) return false;

    const { scripts: beforeScripts = {}, ...beforeRest } = before;
    const { scripts: afterScripts = {}, ...afterRest } = after;
    if (JSON.stringify(beforeRest) !== JSON.stringify(afterRest)) return false;
    if (!beforeScripts || !afterScripts || typeof beforeScripts !== "object" ||
        typeof afterScripts !== "object" || Array.isArray(beforeScripts) || Array.isArray(afterScripts)) return false;

    const keys = new Set([...Object.keys(beforeScripts), ...Object.keys(afterScripts)]);
    const changed = [...keys].filter((key) => beforeScripts[key] !== afterScripts[key]);
    return changed.length > 0 && changed.every((key) =>
      key.startsWith("test:") && typeof afterScripts[key] === "string"
    );
  } catch {
    return false;
  }
}

export function changedPackageTestScriptNames(baseManifest, headManifest) {
  if (!isTestScriptOnlyPackageChange(baseManifest, headManifest)) return [];
  const before = typeof baseManifest === "string" ? JSON.parse(baseManifest) : baseManifest;
  const after = typeof headManifest === "string" ? JSON.parse(headManifest) : headManifest;
  return Object.keys(after.scripts).filter((key) =>
    key.startsWith("test:") && before.scripts?.[key] !== after.scripts[key]
  ).sort();
}

export function packageTestScriptsOnlyBetweenGit({
  baseSha = process.env.CI_SCOPE_BASE_SHA,
  headSha = process.env.CI_SCOPE_HEAD_SHA,
} = {}) {
  if (!baseSha || !headSha) return false;
  try {
    const before = execFileSync("git", ["show", `${baseSha}:package.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const after = execFileSync("git", ["show", `${headSha}:package.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return isTestScriptOnlyPackageChange(before, after);
  } catch {
    return false; // Missing revisions or invalid JSON must trigger full regression.
  }
}

export function classifyChangedFiles(inputFiles, { packageTestScriptsOnly = false } = {}) {
  const files = normalizeFiles(inputFiles);
  const docsOnly = files.length > 0 && files.every(isDocsOnlyFile);
  const dependency = files.some((file) =>
    (file === "package.json" && !packageTestScriptsOnly) ||
    file === "package-lock.json" ||
    file === ".nvmrc" ||
    file === ".node-version" ||
    file.startsWith(".github/actions/"),
  );

  const scopes = [];
  for (const [scope, patterns] of Object.entries(RULES)) {
    if (files.some((file) => patterns.some((pattern) => pattern.test(file)))) scopes.push(scope);
  }

  const workflowOnly = files.length > 0 && files.every((file) => file.startsWith(".github/workflows/"));
  const ciControl = files.some(isCiControlFile);
  const ciControlOnly = files.length > 0 && files.every((file) => isCiControlFile(file) || isDocsOnlyFile(file));
  const runtimeChanged = files.length === 0 || files.some((file) => !isDocsOnlyFile(file) && !isCiControlFile(file));
  const sharedCore = scopes.includes("SHARED_CORE");
  const migration = scopes.includes("DATABASE_MIGRATIONS");
  // CI-only changes are validated by the required policy gate and their own
  // scoped workflows. Editing a migration workflow must not trigger npm test
  // for the entire application when no runtime or schema file changed.
  // Check ownership per file: a known Admin edit must not conceal an unknown
  // shared module in the same commit. Test-only package changes have a separate gate.
  const unknownFiles = files.filter((file) =>
    !isDocsOnlyFile(file) && !isCiControlFile(file) &&
    !(file === "package.json" && packageTestScriptsOnly) &&
    !Object.values(RULES).some((patterns) => patterns.some((pattern) => pattern.test(file)))
  );
  const fullCore = files.length === 0 || (!ciControlOnly && !docsOnly &&
    (dependency || sharedCore || migration || unknownFiles.length > 0));
  const boundedCore = runtimeChanged && !fullCore && !docsOnly;
  const core = runtimeChanged && !docsOnly;
  const automationBroad = scopes.includes("AUTOMATION") && files.some((file) => AUTOMATION_BROAD_RE.test(file));
  const automationAdminE2e = scopes.includes("AUTOMATION") && (
    automationBroad ||
    files.some((file) => AUTOMATION_ADMIN_E2E_RE.test(file))
  );

  return {
    version: CI_SCOPE_VERSION,
    files,
    unknownFiles,
    core,
    fullCore,
    boundedCore,
    runtimeChanged,
    docsOnly,
    dependency,
    packageTestScriptsOnly: files.includes("package.json") && packageTestScriptsOnly,
    workflowOnly,
    ciControl,
    ciControlOnly,
    sharedCore,
    publicDs0b: files.length === 0 || files.some((file) => PUBLIC_DS0B_RE.some((pattern) => pattern.test(file))),
    automationBroad,
    automationAdminE2e,
    scopes,
    validationMode: fullCore ? "full" : boundedCore ? "bounded" : ciControl ? "ci-control" : "fast",
    packageMetadataOnly: files.length > 0 && files.every((file) => file === "package.json"),
  };
}

/** Resolve the event's complete range; missing/non-ancestor PUSH history fails closed. */
export function resolveChangedFiles({
  eventName = process.env.CI_SCOPE_EVENT_NAME || process.env.GITHUB_EVENT_NAME,
  baseSha = process.env.CI_SCOPE_BASE_SHA,
  headSha = process.env.CI_SCOPE_HEAD_SHA,
  git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
} = {}) {
  const broad = (reason) => ({ files: [], trusted: false, reason, eventName, baseSha, headSha });
  if (["workflow_dispatch", "schedule"].includes(eventName)) return broad("explicit-full-validation");
  if (eventName && !["push", "pull_request"].includes(eventName)) return broad("unsupported-event");
  const valid = (sha) => typeof sha === "string" && /^[a-f0-9]{40,64}$/i.test(sha) && !/^0+$/.test(sha);
  if (!valid(baseSha) || !valid(headSha)) return broad("missing-or-invalid-revision");
  try {
    git(["cat-file", "-e", `${baseSha}^{commit}`]);
    git(["cat-file", "-e", `${headSha}^{commit}`]);
    if (eventName === "push") git(["merge-base", "--is-ancestor", baseSha, headSha]);
    const output = git(["diff", "--no-renames", "--name-only", "-z", baseSha, headSha]);
    const files = normalizeFiles(output.split("\0"));
    // An empty diff is not evidence for skipping checks (reruns/ambiguous events).
    if (!files.length) return broad("empty-range");
    return { files, trusted: true, reason: "complete-event-range", eventName, baseSha, headSha };
  } catch {
    return broad("unavailable-or-non-ancestor-history");
  }
}

export function changedFilesFromGit(options = {}) {
  return resolveChangedFiles(options).files;
}

export function productionSmokeRequired(result, {
  eventName = process.env.CI_SCOPE_EVENT_NAME || process.env.GITHUB_EVENT_NAME,
  ref = process.env.GITHUB_REF,
} = {}) {
  if (["workflow_dispatch", "schedule"].includes(eventName)) return true;
  if (eventName !== "push" || ref !== "refs/heads/main") return false;
  if (result.docsOnly) return false;
  if (!result.files.length) return true; // Unknown range: never skip production smoke.
  return result.files.some((file) =>
    /^(?:app|components|lib|public|config|db|worker|drizzle)\//.test(file) ||
    /^(?:package-lock\.json|\.nvmrc|\.node-version|wrangler\.jsonc|vite\.config\.ts)$/.test(file) ||
    (file === "package.json" && !result.packageTestScriptsOnly) ||
    /^scripts\/(?:build-verified\.sh|sites-env\.sh|production-d1-migrate\.mjs)$/.test(file)
  );
}

// Focused legacy suites follow changed source files, never historical branch names.
// Production sitemap diagnostics deliberately have narrower scope than preview checks.
const SEO_RECOVERY_RE = /^(?:scripts\/start-public-regression-ci\.sh$|tests\/fixtures\/public-regression-ci\.sql$|app\/(?:sitemap|robots)\.ts$|lib\/(?:[a-z-]*sitemap[a-z-]*|seo[a-z-]*|article-seo|content-seo|directory-profile-metadata)\.ts$|tests\/(?:seo-|sitemap-|rendered-html)[^/]*\.test\.mjs$|tests\/e2e\/(?:seo-recovery|events-public-v2)\.spec\.ts$)/;
const SITEMAP_DIAGNOSTIC_RE = /^(?:app\/(?:sitemap|robots)\.ts$|lib\/[a-z-]*sitemap[a-z-]*\.ts$|tests\/(?:sitemap-|seo-recovery)[^/]*\.test\.mjs$|tests\/e2e\/seo-recovery\.spec\.ts$)/;
const LOST_FOUND_PR_RE = /^(?:app\/pomoc-psom\/(?:stratene-psy|najdene-psy)\/|app\/api\/(?:lost-found|public\/lost-found)\/|components\/lost-found|lib\/lost-found|tests\/(?:lost-found|e2e\/lost-found-dogs\.spec\.ts)|scripts\/(?:bootstrap|audit)-lost-found)/;

export function focusedPrE2eFlags(result, files = result.files) {
  return {
    adminInteraction: files.some((file) => /^(?:components\/admin-interaction-system(?:\.module\.css|\.tsx)|tests\/e2e\/admin-interaction-system\.spec\.ts|tests\/admin-button-system\.test\.mjs)$/.test(file)),
    adminEvents: files.some((file) =>
      /^(app\/admin\/events\/|app\/api\/admin\/events\/|components\/admin-events|lib\/admin-events|scripts\/bootstrap-admin-events-e2e\.mjs$|scripts\/check-admin-events-local\.mjs$|tests\/e2e\/admin-events\.spec\.ts$|tests\/admin-events)/.test(file),
    ),
    search: result.scopes.includes("SEARCH"),
    directory: result.scopes.includes("DIRECTORY_SERVICES"),
    seoRecovery: files.some((file) => SEO_RECOVERY_RE.test(file)),
    sitemapDiagnostic: files.some((file) => SITEMAP_DIAGNOSTIC_RE.test(file)),
    lostFound: files.some((file) => LOST_FOUND_PR_RE.test(file)),
  };
}

function writeGithubOutput(result, files, range) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) throw new Error("GITHUB_OUTPUT is required with --github-output");

  const { adminInteraction, adminEvents, search, directory, seoRecovery, sitemapDiagnostic, lostFound } = focusedPrE2eFlags(result, files);

  const review = reviewPrSelection(files, { eventName: range?.eventName ?? process.env.GITHUB_EVENT_NAME ?? "pull_request", trusted: range?.trusted ?? true });
  appendFileSync(output, [
    `review_auth=${review.auth}`,
    `review_submission=${review.submission}`,
    `test_groups=${plannedTestGroups(result).join(",")}`,
    `unknown_count=${result.unknownFiles.length}`,
    `core=${result.core}`,
    `full_core=${result.fullCore}`,
    `bounded_core=${result.boundedCore}`,
    `runtime_changed=${result.runtimeChanged}`,
    `dependency=${result.dependency}`,
    `package_test_scripts_only=${result.packageTestScriptsOnly}`,
    `ci_control=${result.ciControl}`,
    `automation_broad=${result.automationBroad}`,
    `automation_admin_e2e=${result.automationAdminE2e}`,
    `gemini_automation=${result.scopes.includes("GEMINI_AUTOMATION")}`,
    `ai_discovery=${result.scopes.includes("AI_DISCOVERY")}`,
    `entity_surfaces=${result.scopes.includes("ENTITY_SURFACES")}`,
    `admin_interaction=${adminInteraction}`,
    `admin_events=${adminEvents}`,
    `search=${search}`,
    `directory=${directory}`,
    `seo_recovery=${seoRecovery}`,
    `sitemap_diagnostic=${sitemapDiagnostic}`,
    `lost_found=${lostFound}`,
    `scopes=${result.scopes.join(",")}`,
    `public_ds0b=${result.publicDs0b}`,
    `docs_only=${result.docsOnly}`,
    `production_smoke=${productionSmokeRequired(result)}`,
    `validation_mode=${result.validationMode}`,
    "",
  ].join("\n"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const githubOutput = args.includes("--github-output");
  const filesIndex = args.indexOf("--files");
  const range = filesIndex >= 0 ? null : resolveChangedFiles();
  const files = filesIndex >= 0 ? args.slice(filesIndex + 1) : range.files;
  if (range && !range.trusted) process.stderr.write(`CI scope: full safety fallback (${range.reason})\n`);
  const packageTestScriptsOnly = files.includes("package.json") && filesIndex < 0 && packageTestScriptsOnlyBetweenGit();
  const result = classifyChangedFiles(files, { packageTestScriptsOnly });

  if (args.includes("--run-changed-package-tests")) {
    const baseSha = process.env.CI_SCOPE_BASE_SHA;
    const headSha = process.env.CI_SCOPE_HEAD_SHA;
    if (!baseSha || !headSha) throw new Error("Base and head SHA required to run changed test scripts");
    const before = execFileSync("git", ["show", `${baseSha}:package.json`], { encoding: "utf8" });
    const after = execFileSync("git", ["show", `${headSha}:package.json`], { encoding: "utf8" });
    const changed = changedPackageTestScriptNames(before, after);
    if (!changed.length) throw new Error("No safe changed test scripts detected; refusing to skip full validation");
    const plan = planDistinctPackageSuites(changed, JSON.parse(after).scripts);
    for (const name of plan.skipped) {
      process.stdout.write(`Skipping already covered pure npm test suite: ${name}\n`);
    }
    for (const name of plan.run) {
      process.stdout.write(`Running changed npm test command: ${name}\n`);
      execFileSync("npm", ["run", name], { stdio: "inherit" });
    }
  } else if (githubOutput) writeGithubOutput(result, result.files, range);
  else process.stdout.write(JSON.stringify({ ...result, testGroups: plannedTestGroups(result) }, null, 2) + "\n");
}
