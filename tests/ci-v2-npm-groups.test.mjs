import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GROUPS, planGroup, runCli, planDistinctPackageSuites } from "../scripts/ci-test-groups.mjs";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const { scripts } = readJson("../package.json");
const { packageScripts: baseline } = readJson("../docs/ci-v2-inventory-baseline.json");

// Compare named file + exact Node flags, and all other commands. This lexical
// check is scoped to the existing && / npm run structure, not test execution.
function expand(map, name, stack = []) {
  assert.ok(!stack.includes(name), "recursive script: " + name);
  assert.equal(typeof map[name], "string", "missing script: " + name);
  return map[name].split(/\s*&&\s*/).flatMap((command) => {
    const child = command.match(/^npm run ([\w:-]+)$/);
    if (child) return expand(map, child[1], [...stack, name]);
    const files = command.match(/tests\/[\w./-]+\.test\.[cm]?[jt]s/g) ?? [];
    return files.length
      ? files.map((file) => command.split(/\s+tests\//)[0] + "|" + file)
      : ["COMMAND|" + command];
  });
}

// New tools are additive; preserve the exact historical command coverage while
// allowing only these explicitly reviewed new test invocations.
const addedPersonalToolEntries = [
  "puppy-equipment", "dog-health-calendar", "dog-calculators", "event-subscription",
].map(name => "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/" + name + ".test.mjs");

// New private-shop and read-only supplier catalogue contracts added to full CI.
const addedPrintifyEntries = [
  "node --experimental-strip-types --test|tests/printify-catalog.test.mjs",
  "node --experimental-strip-types --test|tests/shop-supplier-diagnostics.test.mjs",
  "node --experimental-strip-types --test|tests/shop-storefront-preview.test.mjs",
  "node --experimental-strip-types --test|tests/shop-share-preview.test.mjs",
  "node --experimental-strip-types --test|tests/shop-detail-selection.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-cart.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-checkout.test.mjs",
  "node --experimental-strip-types --test|tests/printify-shipping.test.mjs",
  "node --experimental-strip-types --test|tests/shop-shipping-admin.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-shipping.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-orders.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-customers.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-launch.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-personalization.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/cloudflare-loader.mjs --test|tests/shop-private-shipping-store.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/cloudflare-loader.mjs --test|tests/shop-private-test-store.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/cloudflare-loader.mjs --test|tests/shop-catalog-settings.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-coupons.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-catalog.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-filter.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-cart.test.mjs",
  "node --experimental-strip-types --test|tests/shop-margin.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-checkout.test.mjs",
  "node --experimental-strip-types --test|tests/shop-server-checkout.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-info.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-account.test.mjs",
  "node --experimental-strip-types --test|tests/shop-launch-readiness.test.mjs",
  "node --experimental-strip-types --test|tests/shop-product-reviews.test.mjs",
  "node --experimental-strip-types --test|tests/shop-gift-vouchers.test.mjs",
  "node --experimental-strip-types --test|tests/shop-order-tracking.test.mjs",
  "node --experimental-strip-types --test|tests/shop-order-lifecycle.test.mjs",
  "node --experimental-strip-types --test|tests/shop-content-links.test.mjs",
  "node --experimental-strip-types --test|tests/shop-size-guide.test.mjs",
  "node --experimental-strip-types --test|tests/shop-launch-notice.test.mjs",
  "node --experimental-strip-types --test|tests/shop-analytics-plan.test.mjs",
  "node --experimental-strip-types --test|tests/shop-email-templates.test.mjs",
  "node --experimental-strip-types --test|tests/shop-first-products.test.mjs",
  "node --experimental-strip-types --test|tests/shop-print-readiness.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-accessibility.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-design.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-product-detail.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-recently-viewed.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-images.test.mjs",
  "node --experimental-strip-types --test|tests/shop-admin-navigation.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-texts.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-errors.test.mjs",
  "node --experimental-strip-types --test|tests/shop-robots.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-security.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-photo.test.mjs",
  "node --experimental-strip-types --test|tests/shop-private-routes.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-price-breakdown.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-trust.test.mjs",
  "node --experimental-strip-types --test|tests/shop-admin-design.test.mjs",
  "node --experimental-strip-types --test|tests/shop-public-share.test.mjs",
];

// New focused regression included in the article UX suite and its aggregate.
const addedArticleAdoptionCardEntries = [
  "node --experimental-strip-types --test|tests/article-adoption-card.test.mjs",
];

// Explicitly retired profile-sync suites only; keep parity for every other test.
const retiredProfileSyncEntries = new Set([
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/directory-reviewed-sync-lock.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-events-help-bidirectional.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-geo-mirror.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-data-quality-recovery.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-events-help-runtime-integration.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/directory-notion-reviewed-sync.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-breeder-field-events.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-trainer-service-field-events.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-trainer-trust-training-facets.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/directory-notion-full-mirror.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/directory-field-sync-parity-contract.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-directory-runtime-atomicity.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-directory-apply-sql-r2-integration.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-identity-backfill.test.mjs",
  "node --experimental-strip-types --test|tests/breed-notion-field-delta.test.mjs",
  "node --experimental-strip-types --test|tests/notion-sync-reported-regressions.test.mjs",
  "node --experimental-strip-types --test|tests/breed-notion-compact-consolidation.test.mjs",
  "node --experimental-strip-types --test|tests/breed-notion-60-ui-fields.test.mjs",
  "node --experimental-strip-types --test|tests/breed-notion-stage-read.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-preflight.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-adapter.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-identity-plan.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-shadow-plan.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-compatible-page.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-field-patch.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-patch-bridge.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-value.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-activation-plan.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-receipt.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-workcopy-activation-sql.test.mjs",
  "node --experimental-strip-types --test|tests/breed-workcopy-controlled.test.mjs",
  "node --experimental-strip-types --test|tests/breed-notion-workcopy-74-field-contract.test.mjs",
  "node --experimental-strip-types --test|tests/notion-breed-breeder-style-field-events.test.mjs",
  "node --experimental-strip-types --test|tests/notion-data-quality-audit-v2.test.mjs",

  "node --experimental-strip-types --test|tests/notion-bulk-backfill.test.mjs",
  "node --test|tests/help-notion-outbox.test.mjs",
  ...["runtime-contract", "activation-route", "cutover-window", "rebaseline-step5", "id-only-transfer"]
    .map(name => "node --experimental-strip-types --test|tests/notion-breed-workcopy-" + name + ".test.mjs"),
  "node --test|tests/production-breed-workcopy-stage.test.mjs",
  "node --test|tests/production-breed-workcopy-baseline-step2.test.mjs",
  "node --experimental-strip-types --test|tests/production-breed-workcopy-step3-postflight.test.mjs",
  "node --experimental-strip-types --test|tests/production-breed-workcopy-step4-field-audit.test.mjs",
  "node --experimental-strip-types --experimental-loader ./tests/admin-events-loader.mjs --test|tests/notion-eshop-sync.test.mjs",
]);
test("legacy scripts retain static test and command parity", () => {
  for (const name of Object.keys(baseline)) {
    if (name === "test:notion-bulk-backfill") {
      assert.equal(scripts[name], undefined);
      continue;
    }
    assert.equal(typeof scripts[name], "string", name);
    if (name !== "test" && !name.startsWith("test:")) continue;
    assert.deepEqual(
      [...new Set(expand(scripts, name))].sort(),
      [...new Set([
        ...expand(baseline, name).filter((entry) => !retiredProfileSyncEntries.has(entry)),
        ...(name === "test" ? [...addedPersonalToolEntries, ...addedPrintifyEntries, "node --experimental-strip-types --test|tests/dog-voice-lab.test.mjs"] : []),
        ...(["test", "test:article-ux"].includes(name) ? addedArticleAdoptionCardEntries : []),
        ...(["test", "test:facebook-images-ui"].includes(name)
          ? ["node --experimental-strip-types --test|tests/facebook-community-template.test.mjs"]
          : []),
        ...(["test", "test:functional-audit"].includes(name)
          ? ["node --experimental-strip-types --test|tests/public-directory-content.test.mjs"]
          : []),
        ...(["test", "test:config"].includes(name)
          ? ["node --experimental-strip-types --test|tests/admin-profile-editor-href.test.mjs"]
          : []),
        ...(name === "test:notion-data-quality-audit"
          ? ["node --experimental-strip-types --test|tests/notion-sync-overview.test.mjs"]
          : []),
        ...(["test", "test:foundation", "test:article-promo"].includes(name)
          ? ["node --experimental-strip-types --experimental-loader ./tests/cloudflare-loader.mjs --test|tests/article-breed-banner.test.mjs"]
          : []),
      ])].sort(),
      name,
    );
  }
});

test("personal dog tools are explicitly included in the public group and aggregate", () => {
  assert.deepEqual(expand(scripts, "test:personal-dog-tools").sort(), [...addedPersonalToolEntries].sort());
  assert.ok(planGroup("public", scripts).includes("test:personal-dog-tools"));
});

test("confirmed identical duplicate invocations are removed from aggregates", () => {
  const cache = "node --experimental-strip-types --test|tests/public-html-cache.test.mjs";
  assert.equal(expand(scripts, "test").filter((entry) => entry === cache).length, 1);
  for (const name of [
    "admin-pwa.test.mjs",
    "admin-mobile-document-navigation.test.mjs",
    "admin-page-streaming-step4.test.mjs",
  ]) {
    const entry = "node --experimental-strip-types --test|tests/" + name;
    assert.equal(expand(scripts, "test:admin-pwa").filter((value) => value === entry).length, 1);
  }
});

test("eight explicit groups reference existing scripts only", () => {
  assert.equal(Object.keys(GROUPS).length, 8);
  for (const name of Object.keys(GROUPS)) {
    const plan = planGroup(name, scripts);
    assert.equal(new Set(plan).size, plan.length);
    assert.ok(!plan.includes("test:ci"), "recursive dispatcher");
    assert.ok(plan.every((entry) => !/^(deploy:|e2e:production|db:generate|audit:production)/.test(entry)));
  }
  assert.throws(() => planGroup("unknown", scripts), /Unknown test group/);
  assert.throws(() => planGroup("admin", {}), /Missing package script/);
});

test("list and plan are read-only; execution stops on first failure", () => {
  const calls = [];
  const print = () => {};
  const run = (...args) => { calls.push(args); return { status: 9 }; };
  const opts = { scripts, npmPath: "/fake/npm-cli.js", run, print, error: print };
  assert.equal(runCli([], opts), 0);
  assert.equal(runCli(["admin", "--plan"], opts), 0);
  assert.equal(runCli(["unknown"], opts), 2);
  assert.equal(runCli(["admin", "--unknown"], opts), 2);
  assert.equal(calls.length, 0);
  assert.equal(runCli(["admin"], opts), 9);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], ["/fake/npm-cli.js", "run", GROUPS.admin[0]]);
  assert.equal(runCli(["admin"], { ...opts, run: () => ({ status: null, signal: "SIGTERM" }) }), 1);
});

test("repeated pure nested npm suites run only once while distinct contexts remain", () => {
  const map = {
    "test:a": "node --test tests/a.test.mjs",
    "test:b": "node --experimental-strip-types --test tests/a.test.mjs",
    "test:all": "npm run test:a && npm run test:b",
    "test:other": "node --test tests/a.test.mjs",
    "test:mixed": "npm run test:a && npm run test:other",
  };
  assert.deepEqual(planDistinctPackageSuites(["test:all", "test:a", "test:b", "test:other"], map),
    { run: ["test:all", "test:other"], skipped: ["test:a", "test:b"] });
  assert.deepEqual(planDistinctPackageSuites(["test:a", "test:mixed"], map),
    { run: ["test:a", "test:mixed"], skipped: [] });
  assert.deepEqual(planDistinctPackageSuites(["test:all", "test:a"], {...map, "pretest:a": "echo setup"}),
    { run: ["test:all", "test:a"], skipped: [] });
  assert.deepEqual(planDistinctPackageSuites(["test:a", "test:opaque", "test:a"], {...map, "test:opaque": "echo other"}),
    { run: ["test:a", "test:opaque", "test:a"], skipped: [] });
  assert.deepEqual(planDistinctPackageSuites(["test:cycle"], {"test:cycle": "npm run test:cycle"}),
    { run: ["test:cycle"], skipped: [] });
  assert.throws(() => planDistinctPackageSuites(["test:missing"], map), /Missing package script/);
});

test("full shared-worker gate does not run the cache safety file twice", () => {
  const pair = "node --experimental-strip-types --test|tests/public-html-cache-safety.test.mjs";
  assert.equal(expand(scripts, "test").filter(entry => entry === pair).length, 1);
  const source = readFileSync(new URL("../.github/workflows/playwright-e2e.yml", import.meta.url), "utf8");
  const start = source.indexOf("      - name: Shared-worker cache and sitemap safety contracts");
  const end = source.indexOf("      - name:", start + 10);
  assert.ok(start >= 0 && end > start);
  const step = source.slice(start, end);
  assert.match(step, /full_core == 'true'/);
  assert.match(step, /tests\/sitemap-edge-cache\.test\.mjs tests\/sitemap-xml-hardening\.test\.mjs/);
  assert.doesNotMatch(step, /public-html-cache-safety\.test\.mjs/);
});
