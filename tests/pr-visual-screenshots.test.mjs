import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isGatedShopFixture,
  parseVisualReviewRoutes,
  parseVisualAcceptanceRoutes,
  validatePreviewBase,
  screenshotFolder,
  VIEWPORTS,
  acceptsCaptureStatus,
  isNewStaticRouteOnHead,
} from "../scripts/pr-visual-screenshots.mjs";

test("PR description selects concrete changed routes, never production", () => {
  assert.deepEqual(
    parseVisualReviewRoutes("## Screenshots\nVISUAL_REVIEW_ROUTES: /,/admin/nastavenia"),
    ["/", "/admin/nastavenia"],
  );
  assert.deepEqual(parseVisualReviewRoutes("VISUAL_REVIEW_ROUTES: /plemena,/adresar"), [
    "/plemena",
    "/adresar",
  ]);
  for (const routes of [
    "",
    "VISUAL_REVIEW_ROUTES: ",
    "VISUAL_REVIEW_ROUTES: https://psipedia.sk",
    "VISUAL_REVIEW_ROUTES: //evil.example",
    "VISUAL_REVIEW_ROUTES: /../admin",
    "VISUAL_REVIEW_ROUTES: /admin?delete=true",
    "VISUAL_REVIEW_ROUTES: /,/",
    "VISUAL_REVIEW_ROUTES: /,/a,/b,/c,/d",
    "VISUAL_REVIEW_ROUTES: /a,/a",
  ])
    assert.throws(() => parseVisualReviewRoutes(routes), routes);
});

test("secondary acceptance routes cover seeded details without relaxing URL safety", () => {
  assert.deepEqual(parseVisualAcceptanceRoutes("VISUAL_REVIEW_ROUTES: /plemena"), []);
  assert.deepEqual(
    parseVisualAcceptanceRoutes(
      "VISUAL_REVIEW_ROUTES: /plemena\nVISUAL_ACCEPTANCE_ROUTES: /plemena/biely-svajciarsky-ovciak,/novinky",
    ),
    ["/plemena/biely-svajciarsky-ovciak", "/novinky"],
  );
  assert.throws(
    () => parseVisualAcceptanceRoutes("VISUAL_ACCEPTANCE_ROUTES: https://psipedia.sk"),
    /Unsafe/,
  );
});

test("base URL is loopback-only HTTP", () => {
  assert.equal(validatePreviewBase("http://localhost:5173"), "http://localhost:5173");
  assert.equal(validatePreviewBase("http://127.0.0.1:5173"), "http://127.0.0.1:5173");
  // Construct suspicious URL userinfo separately so the test cannot be mistaken for a credential in source control.
  const credentialStyleUrl = new URL("http://evil.test");
  credentialStyleUrl.username = "localhost";
  credentialStyleUrl.password = "5173";
  for (const url of [
    "https://psipedia.sk",
    "http://psipedia.sk",
    "https://localhost:5173",
    "http://localhost:5173/?q=1",
    credentialStyleUrl.href,
  ]) {
    assert.throws(() => validatePreviewBase(url), url);
  }
  assert.equal(screenshotFolder("/"), "homepage");
  assert.equal(screenshotFolder("/admin/nastavenia"), "admin__nastavenia");
  assert.deepEqual(
    VIEWPORTS.map((x) => x.width),
    [1440, 390, 320],
  );
});

test("workflow checks out the PR head with local-only data and uploads artifacts", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/pr-visual-evidence.yml", import.meta.url),
    "utf8",
  );
  const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /\n    paths:/);
  assert.match(workflow, /Select changed visual routes/);
  assert.match(workflow, /pr-visual-route-selection\.mjs/);
  assert.match(workflow, /head\.repo\.full_name == github\.repository/);
  assert.match(workflow, /pull_request\.head\.sha/);
  assert.match(workflow, /Select changed visual routes/);
  assert.match(workflow, /pr-visual-route-selection\.mjs/);
  assert.match(workflow, /PSIPEDIA_E2E_LOCAL_BOOTSTRAP/);
  assert.match(workflow, /--local/);
  assert.match(workflow, /node scripts\/bootstrap-breed-e2e\.mjs prepare/);
  assert.match(workflow, /node scripts\/bootstrap-breed-e2e\.mjs seed/);
  assert.match(workflow, /node scripts\/bootstrap-phase5-e2e\.mjs full/);
  assert.match(workflow, /upload-artifact@v4/);
  assert.match(agents, /screenshot evidence from the exact PR revision/i);
  assert.doesNotMatch(workflow, /wrangler deploy|--remote/);
});

test("visual preview initializes managed sections after readiness and before screenshots", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/pr-visual-evidence.yml", import.meta.url),
    "utf8",
  );
  const bootstrap = readFileSync(
    new URL("../scripts/bootstrap-phase5-e2e.mjs", import.meta.url),
    "utf8",
  );
  const start = workflow.indexOf("- name: Start isolated local app");
  const initialize = workflow.indexOf("- name: Initialize local managed sections");
  const capture = workflow.indexOf("- name: Capture exact PR code screenshots");
  assert.ok(start >= 0 && initialize > start && capture > initialize);
  const step = workflow.slice(initialize, capture);
  assert.match(step, /E2E_BASE_URL: http:\/\/localhost:5173/);
  assert.match(step, /run: node scripts\/bootstrap-phase5-e2e\.mjs sections-only/);
  assert.doesNotMatch(step, /continue-on-error|--remote/);
  assert.match(bootstrap, /process\.env\[REQUIRED_FLAG\] !== "1"/);
  assert.match(bootstrap, /url\.hostname !== "localhost"/);
  assert.match(bootstrap, /materializeReviewSection\(baseUrl\)/);
});

test("selected breeder route is seeded in both PR and ancestor before screenshots", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/pr-visual-evidence.yml", import.meta.url),
    "utf8",
  );
  const baseline = readFileSync(
    new URL("../scripts/pr-visual-capture-base.sh", import.meta.url),
    "utf8",
  );
  const fixture = readFileSync(
    new URL("./fixtures/pr-visual-breeder-e2e.sql", import.meta.url),
    "utf8",
  );
  const seed = workflow.indexOf("- name: Seed breeder visual fixture in isolated D1");
  const capture = workflow.indexOf("- name: Capture exact PR code screenshots");
  assert.ok(seed > 0 && capture > seed, "breeder must be present before screenshots");
  assert.match(workflow.slice(seed, capture), /--local/);
  assert.match(workflow, /--file tests\/fixtures\/pr-visual-breeder-e2e\.sql/);
  assert.match(baseline, /\$GITHUB_WORKSPACE\/tests\/fixtures\/pr-visual-breeder-e2e\.sql/);
  assert.match(baseline, /--local/);
  assert.match(fixture, /'malkia-garden'/);
  assert.match(fixture, /'chovatelske-stanice'/);
  assert.match(fixture, /'published'/);
  assert.match(fixture, /'\/images\/hero-labrador\.webp'/);
  assert.match(fixture, /INSERT OR IGNORE INTO breed_directory_relations/);
  assert.doesNotMatch(fixture, /--remote|https:\/\/psipedia\.sk/);
});

test("Only the two known gated catalogue pages may request shop fixture evidence", () => {
  const opt = "VISUAL_GATED_SHOP_FIXTURE: true";
  assert.equal(isGatedShopFixture(opt, "/obchod"), true);
  assert.equal(isGatedShopFixture(opt, "/obchod/kategoria/tricka"), true);
  assert.equal(isGatedShopFixture(opt, "/obchod/pokladna"), true);
  assert.equal(isGatedShopFixture("", "/obchod/pokladna"), false);
  assert.equal(isGatedShopFixture("", "/obchod"), false);
  for (const path of ["/", "/obchod/kosik", "/admin/eshop", "/obchod/kategoria/ines"])
    assert.equal(isGatedShopFixture(opt, path), false);
});

test("new static routes may capture a real ancestor 404; PR head and all other failures fail closed", () => {
  assert.equal(acceptsCaptureStatus(200, false), true);
  assert.equal(acceptsCaptureStatus(404, false), false);
  assert.equal(acceptsCaptureStatus(404, true), true);
  for (const status of [null, 401, 403, 429, 500, 503])
    assert.equal(acceptsCaptureStatus(status, true), false);
  // Same SHA strings are insufficient without a real Git ancestor/workspace.
  assert.equal(
    isNewStaticRouteOnHead("/autorizacia/psi-hlas", {
      baselineSha: "a".repeat(40),
      captureSha: "a".repeat(40),
      workspace: "/nonexistent",
      captureDirectory: "/nonexistent",
    }),
    false,
  );
  assert.equal(
    isNewStaticRouteOnHead("/autorizacia/psi-hlas", {
      baselineSha: "a".repeat(40),
      captureSha: "b".repeat(40),
      workspace: ".",
      captureDirectory: ".",
    }),
    false,
  );
});
