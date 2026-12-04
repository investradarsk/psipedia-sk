import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  adminNavigationGroups,
  adminNavigationItems,
  findActiveAdminNavigationItem,
  getAdminBreadcrumbs,
} from "../lib/admin-navigation.ts";
import { inlineSaveMessage } from "../lib/admin-inline-save-status.ts";
import { adminProfileTypes, profileDetailedHref, profileQuickHref } from "../lib/admin-profile-workspace.ts";
import { adminDetailHref, adminReturnHref } from "../lib/admin-return-navigation.ts";
import { summarizeAdminAutomationReads } from "../lib/admin-automation-reliability.ts";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("admin skip link is inside a navigation landmark and targets the admin main region", () => {
  const layout = read("app/admin/layout.tsx");
  const shell = read("components/admin-shell.tsx");
  assert.match(layout, /<nav aria-label="Preskočenie na obsah">\s*<a className="admin-skip-link" href="#obsah">Preskočiť na obsah<\/a>\s*<\/nav>/);
  assert.match(shell, /<main id="obsah"/);
});

test("admin navigation has at most seven task-oriented groups and keeps all canonical agendas reachable", () => {
  assert.ok(adminNavigationGroups.length <= 7);
  assert.deepEqual(adminNavigationGroups.map((group) => group.label), [
    "Prehľad",
    "Redakcia",
    "Profily",
    "Partneri",
    "Kvalita a automatizácie",
    "Systém",
  ]);

  const hrefs = adminNavigationItems.map((item) => item.href);
  assert.equal(new Set(hrefs).size, hrefs.length, "primary admin navigation must not duplicate entries");
  for (const href of [
    "/admin",
    "/admin/operations",
    "/admin/clanky",
    "/admin/plemena",
    "/admin/sekcie",
    "/admin/meniny",
    "/admin/adresar",
    "/admin/sluzby-pre-psov/katalog",
    "/admin/podujatia",
    "/admin/mapy",
    "/admin/recenzie-profilov",
    "/admin/tipy",
    "/admin/hodnotenia",
    "/admin/podania",
    "/admin/partners",
    "/admin/automatizacie-gemini",
    "/admin/facebook-obrazky",
    "/admin/kvalita",
    "/admin/nastroje",
    "/admin/nastavenia",
    "/admin/navigacia",
    "/admin/monetizacia",
    "/admin/pravne",
  ]) {
    assert.ok(hrefs.includes(href), `missing admin agenda ${href}`);
  }
});

test("active state uses the most specific top-level owner for detail and legacy routes", () => {
  const cases = [
    ["/admin", "/admin"],
    ["/admin/clanky/123", "/admin/clanky"],
    ["/admin/novy", "/admin/clanky"],
    ["/admin/sluzby-pre-psov", "/admin/adresar"],
    ["/admin/adresar/42", "/admin/adresar"],
    ["/admin/pomoc-psom", "/admin/adresar"],
    ["/admin/pomoc/42", "/admin/adresar"],
    ["/admin/adopcie/42", "/admin/adresar"],
    ["/admin/stratene-najdene/42", "/admin/adresar"],
    ["/admin/organizacie/42", "/admin/adresar"],
    ["/admin/partners/claims/claim-1", "/admin/partners"],
    ["/admin/podania", "/admin/podania"],
    ["/admin/dopyty", "/admin/podania"],
    ["/admin/operations", "/admin/operations"],
    ["/admin/operations/automation/42", "/admin/automatizacie-gemini"],
    ["/admin/operations/outreach/42", "/admin/nastroje"],
    ["/admin/operations/possible-matches/1/2", "/admin/nastroje"],
    ["/admin/operations/geo", "/admin/mapy"],
  ];
  for (const [pathname, href] of cases) {
    assert.equal(findActiveAdminNavigationItem(pathname)?.href, href, pathname);
  }
});

test("breadcrumbs point back to the canonical list and identify details", () => {
  assert.deepEqual(getAdminBreadcrumbs("/admin"), [
    { label: "Pracovný prehľad", href: "/admin", current: true },
  ]);

  const article = getAdminBreadcrumbs("/admin/clanky/15");
  assert.deepEqual(article.map((item) => item.href), ["/admin", "/admin/clanky", "/admin/clanky/15"]);
  assert.equal(article.at(-1)?.current, true);

  const partner = getAdminBreadcrumbs("/admin/partners/claims/abc");
  assert.deepEqual(partner.map((item) => item.href), ["/admin", "/admin/partners", "/admin/partners/claims/abc"]);

  const newArticle = getAdminBreadcrumbs("/admin/novy");
  assert.deepEqual(newArticle.map((item) => item.href), ["/admin", "/admin/clanky", "/admin/novy"]);
  assert.equal(newArticle.at(-1)?.label, "Nový záznam");
});

test("admin shell renders shared active navigation, breadcrumbs, sticky positioning and existing attention bell", () => {
  const shell = read("components/admin-shell.tsx");
  const shellCss = read("components/admin-shell.module.css");
  const navigation = read("components/admin-navigation.tsx");
  const navigationCss = read("components/admin-navigation.module.css");

  assert.ok(shell.includes("<AdminNavigation"));
  assert.ok(shell.includes("stickyClassName={styles.stickyNav}"));
  assert.ok(shell.includes('signOutHref={chatGPTSignOutPath("/", user.authProvider)}'));
  assert.ok(shell.includes("userDisplayName={user.displayName}"));
  assert.ok(navigation.includes("<a href={signOutHref}>Odhlásiť</a>"));
  assert.match(shell, /<AdminBreadcrumbs \/>/);
  assert.match(shell, /loadRequestAdminAttentionSummary/);
  const attentionRequest = read("lib/admin-attention-request.ts");
  assert.match(attentionRequest, /cache\(\s*\(\) => loadExactAdminAttentionSummary\(\)/);
  const bell = read("components/admin-notification-preview.tsx");
  assert.match(shell, /<AdminNotificationPreview/);
  assert.match(bell, /<Link ref=\{trigger\} href="\/admin\/operations"/);
  assert.match(shell, /activeCount > 99 \? "99\+" : activeCount/);
  assert.match(shellCss, /\.stickyNav\s*\{[^}]*position:\s*sticky;[^}]*top:\s*var\(--admin-sticky-top,\s*76px\);/s);
  assert.match(shellCss, /@media \(max-width:\s*760px\)[\s\S]*\.stickyNav\s*\{[^}]*top:\s*var\(--admin-sticky-top,\s*68px\);/);
  assert.match(shellCss, /scroll-margin-top:\s*calc\(var\(--admin-sticky-stack,\s*178px\)/);
  const metrics = read("components/admin-sticky-metrics.tsx");
  assert.match(metrics, /new ResizeObserver\(update\)/);
  assert.match(metrics, /--admin-sticky-stack/);
  assert.match(navigation, /data-admin-sticky-nav/);
  assert.match(navigationCss, /overflow-y:\s*auto/);
  assert.match(navigation, /aria-current=\{current \? "page" : undefined\}/);
  assert.match(navigation, /aria-label="Drobečková navigácia"/);
  assert.match(navigationCss, /a\[aria-current="page"\]/);
});

test("sidebar links are mounted only for expanded groups and prefetched only on navigation intent", () => {
  const navigation = read("components/admin-navigation.tsx");
  const shell = read("components/admin-shell.tsx");
  assert.match(navigation, /\{expanded && group\.items\.map\(\(item, itemIndex\) =>/);
  assert.match(navigation, /hidden=\{!expanded\}/);
  assert.match(navigation, /prefetch=\{false\}/);
  assert.match(navigation, /onMouseEnter=\{\(\) => prefetchOnIntent\(item\.href\)\}/);
  assert.match(navigation, /onFocus=\{\(\) => prefetchOnIntent\(item\.href\)\}/);
  assert.match(navigation, /prefetched\.current\.has\(href\)/);
  assert.match(navigation, /router\.prefetch\(href\)/);
  assert.match(navigation, /prefetched\.current\.clear\(\)/);
  assert.doesNotMatch(navigation, /router\.prefetch\(href,\s*\{\s*onInvalidate/);
  assert.match(navigation, /aria-expanded=\{expanded\}/);
  assert.match(navigation, /aria-label="Prejsť na pracovný prehľad" onClick=\{handleAdminOverviewLink\}/);
  assert.match(navigation, /aria-current=\{current \? "page" : undefined\}/);
  assert.match(shell, /<AdminNavigation/);
  assert.match(navigation, /<NavigationGroups mobile \/>/);
});

test("mobile admin navigation has Escape close, focus trap and focus return without a second back-to-top control", () => {
  const navigation = read("components/admin-navigation.tsx");
  const navigationCss = read("components/admin-navigation.module.css");
  const layout = read("app/layout.tsx");
  const backToTop = read("components/back-to-top.tsx");

  assert.match(navigation, /event\.key === "Escape"/);
  assert.match(navigation, /event\.key !== "Tab"/);
  assert.match(navigation, /triggerRef\.current\?\.focus\(\)/);
  assert.match(navigation, /aria-modal="true"/);
  assert.match(navigation, /aria-expanded=\{open\}/);
  assert.match(navigationCss, /@media \(max-width:\s*390px\)/);
  assert.match(navigationCss, /grid-template-columns:\s*1fr/);
  assert.match(layout, /<LazyBackToTop \/>/);
  assert.match(backToTop, /aria-label="Späť hore"/);
  assert.doesNotMatch(navigation, /Späť hore/);
});

test("admin landing is the read-only workspace and old article filters redirect to the explicit list", () => {
  const landing = read("app/admin/page.tsx");
  const articles = read("app/admin/clanky/page.tsx");
  const articleDashboard = read("components/admin-dashboard.tsx");
  const articleEditor = read("components/admin-article-editor.tsx");

  assert.match(landing, /title="Pracovný prehľad"/);
  assert.match(landing, /const attentionPromise = loadRequestAdminAttentionSummary\(\)/);
  assert.match(landing, /attentionSummaryPromise=\{boundedAttentionPromise\}/);
  assert.match(landing, /attentionPromise=\{boundedAttentionPromise\}/);
  assert.match(landing, /readAdminAutomationData/);
  assert.match(read("components/admin-workspace-dashboard.tsx"), /summarizeAdminAutomationReads/);
  assert.match(landing, /loadAdminQualityPendingSummary/);
  assert.doesNotMatch(landing, /loadMissingQualityDashboard/);
  assert.match(landing, /loadAdminWorkspaceOverview/);
  assert.doesNotMatch(landing, /listManagedArticleSummaries/);
  assert.match(landing, /redirect\(legacyHref\)/);
  for (const key of ["query", "q", "status", "section", "sort", "direction", "page", "pageSize"]) {
    assert.match(landing, new RegExp(`"${key}"`));
  }

  assert.match(articles, /requireAdminPageUser\("\/admin\/clanky"\)/);
  assert.match(articles, /listManagedArticleSummaries/);
  assert.match(articles, /listPath="\/admin\/clanky"/);
  assert.match(articleDashboard, /const routePath = fixedPortalSection \? "\/admin\/steniatka" : listPath;/);
  assert.match(articleEditor, /router\.push\(returnHref\)/);
});

test("dashboard uses bounded existing summaries and never treats unavailable data as a successful zero", () => {
  const landing = read("app/admin/page.tsx");
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  const store = read("lib/admin-dashboard-store.ts");
  const reliability = read("lib/admin-automation-reliability.ts");

  assert.match(landing, /loadRequestAdminAttentionSummary/);
  assert.doesNotMatch(landing, /countOpenAutomationLifecycleSuggestions/);
  assert.match(store, /SELECT COUNT\(\*\) AS count[\s\S]*FROM directory_profiles/);
  assert.match(store, /SELECT COUNT\(\*\) AS count FROM media_source_monitors/);
  assert.doesNotMatch(landing, /loadDataQualityDashboard/);
  assert.match(dashboard, /status === "UNAVAILABLE" \|\| value === null[\s\S]*\? "—"/);
  assert.match(dashboard, /status === "PARTIAL"[\s\S]*\? `\$\{value\}\+`/);
  assert.match(reliability, /export async function readAdminAutomationData/);
  assert.match(reliability, /export function summarizeAdminAutomationReads/);
});


test("existing automation reliability contract distinguishes OK EMPTY PARTIAL and UNAVAILABLE", () => {
  const read = (key, status) => ({ key, status, data: 0, checkedAt: "2026-09-30T00:00:00.000Z", errorRef: status === "UNAVAILABLE" ? "AA-TEST" : null });
  assert.equal(summarizeAdminAutomationReads([]).status, "EMPTY");
  assert.equal(summarizeAdminAutomationReads([read("a", "EMPTY")]).status, "EMPTY");
  assert.equal(summarizeAdminAutomationReads([read("a", "OK"), read("b", "EMPTY")]).status, "OK");
  assert.equal(summarizeAdminAutomationReads([read("a", "OK"), read("b", "UNAVAILABLE")]).status, "PARTIAL");
  assert.equal(summarizeAdminAutomationReads([read("a", "UNAVAILABLE"), read("b", "UNAVAILABLE")]).status, "UNAVAILABLE");
});

test("dashboard count cards point to current canonical filtered work queues", () => {
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  for (const pair of [
    ["PARTNER_CLAIM_REVIEW", "PARTNER_CLAIM_REVIEW"],
    ["MODERATION_SUBMISSION", "MODERATION_SUBMISSION"],
    ["PROFILE_REVIEW_MODERATION", "PROFILE_REVIEW_MODERATION"],
    ["NEWS_TIP", "NEWS_TIP"],
    ["DIRECTORY_INQUIRY", "DIRECTORY_INQUIRY"],
    ["ARTICLE_FEEDBACK", "ARTICLE_FEEDBACK"],
  ]) {
    assert.match(dashboard, new RegExp(pair[1].replace(/[?]/g, "\\?")));
  }
  // The same canonical source is now rendered from the shared data-driven list.
  assert.match(dashboard, /\{ title: "Žiadosti o správu profilu", source: "PARTNER_CLAIM_REVIEW" \}/);
  assert.match(dashboard, /<QueueLink key=\{source\} title=\{title\} source=\{source\} summary=\{attention\}/);
  assert.match(dashboard, /href=\{\x60\/admin\/operations\?source=\$\{source\}\x60\}/);
  assert.match(dashboard, /href="\/admin\/kvalita#navrhy-na-schvalenie"/);
  assert.match(read("components/admin-workspace-activity.tsx"), /href="\/admin\/automatizacie-gemini"/);
  assert.match(dashboard, /href=\{ADMIN_PROFILE_HOME\}/);
});

test("all previous admin agendas and technical deep-link owners still exist", () => {
  for (const path of [
    "app/admin/adopcie/page.tsx",
    "app/admin/adresar/page.tsx",
    "app/admin/automatizacie/page.tsx",
    "app/admin/dopyty/page.tsx",
    "app/admin/hodnotenia/page.tsx",
    "app/admin/import/page.tsx",
    "app/admin/kvalita/page.tsx",
    "app/admin/mapy/page.tsx",
    "app/admin/meniny/page.tsx",
    "app/admin/monetizacia/page.tsx",
    "app/admin/nastavenia/page.tsx",
    "app/admin/nastroje/page.tsx",
    "app/admin/navigacia/page.tsx",
    "app/admin/operations/page.tsx",
    "app/admin/operations/automation/page.tsx",
    "app/admin/operations/outreach/page.tsx",
    "app/admin/operations/possible-matches/page.tsx",
    "app/admin/organizacie/page.tsx",
    "app/admin/partners/page.tsx",
    "app/admin/plemena/page.tsx",
    "app/admin/podujatia/page.tsx",
    "app/admin/pomoc/page.tsx",
    "app/admin/pravne/page.tsx",
    "app/admin/recenzie-profilov/page.tsx",
    "app/admin/sekcie/page.tsx",
    "app/admin/steniatka/page.tsx",
    "app/admin/stratene-najdene/page.tsx",
    "app/admin/tipy/page.tsx",
  ]) {
    assert.equal(existsSync(new URL("../" + path, import.meta.url)), true, path);
  }
});

test("IA workstream adds no admin mutation API and does not alter auth boundaries", () => {
  const landing = read("app/admin/page.tsx");
  const articles = read("app/admin/clanky/page.tsx");
  assert.match(landing, /requireAdminPageUser\("\/admin"\)/);
  assert.match(articles, /requireAdminPageUser\("\/admin\/clanky"\)/);
  assert.doesNotMatch(landing + articles, /fetch\(|method=["'](?:post|put|patch|delete)["']/i);
  assert.equal(existsSync(new URL("../app/api/admin/admin-ia-2", import.meta.url)), false);
});

test("ADMIN-NAVIGATION-V2 isolates chrome and uses semantic accessible menus", () => {
  const adminLayout = read("app/admin/layout.tsx");
  const chrome = read("app/admin/admin-workspace.css");
  const nav = read("components/admin-navigation.tsx");
  const navCss = read("components/admin-navigation.module.css");
  assert.match(adminLayout, /data-admin-workspace/);
  assert.match(chrome, /body:has\(\[data-admin-workspace\]\) > \.site-header/);
  assert.match(chrome, /body:has\(\[data-admin-workspace\]\) > \.site-footer/);
  assert.match(nav, /data-admin-sidebar/);
  assert.match(nav, /<NavigationGroups \/>/);
  assert.match(navCss, /overflow-y:\s*auto/);
  assert.doesNotMatch(navCss, /overflow-x:\s*auto/);
});

test("V3 shared shell exposes owner-approved sidebar, responsive drawer and preserves Gemini/Facebook navigation", () => {
  const shell = read("components/admin-shell.tsx");
  const shellCss = read("components/admin-shell.module.css");
  const nav = read("components/admin-navigation.tsx");
  const navCss = read("components/admin-navigation.module.css");
  const registry = read("lib/admin-navigation.ts");
  assert.match(shell, /data-admin-sidebar-shell/);
  assert.match(shell, /Psipedia Admin/);
  assert.match(shellCss, /#092d21/);
  assert.match(navCss, /groupButton/);
  assert.match(navCss, /max-width: 1100px/);
  assert.match(nav, /aria-label="Menu"/);
  assert.match(registry, /\/admin\/facebook-obrazky/);
  assert.match(registry, /\/admin\/automatizacie-gemini/);
});

test("admin logo uses a Next Link with a full document reload instead of a raw HTML anchor", () => {
  const shell = read("components/admin-shell.tsx");
  const brand = read("components/admin-home-brand-link.tsx");
  assert.match(shell, /<AdminHomeBrandLink className=\{styles\.sidebarBrand\}>/);
  assert.match(shell, /<AdminHomeBrandLink className=\{styles\.mobileBrand\}>/);
  assert.doesNotMatch(shell, /<a href="\/admin"/);
  assert.match(brand, /"use client"/);
  assert.match(brand, /<Link[\s\S]*?href="\/admin"/);
  assert.match(brand, /window\.location\.assign\("\/admin"\)/);
  assert.match(brand, /event\.preventDefault\(\)/);
});


test("V6-04 all five profile types share their canonical navigation and creation actions", () => {
  const group = adminNavigationGroups.find((entry) => entry.label === "Profily");
  assert.deepEqual(group.items.map((item) => item.href), ["/admin/adresar", "/admin/sluzby-pre-psov/katalog"]);
  assert.equal(adminProfileTypes.length, 5);
  for (const type of adminProfileTypes) {
    const segment = type.href.split("/").at(-1);
    const page = read("app/admin/" + segment + "/page.tsx");
    assert.ok(page.includes('profileWorkspace("' + type.id + '")'));
    assert.ok(page.includes('<AdminProfileTypeTabs active="' + type.id + '"'));
    assert.ok(page.includes('<AdminProfileActions active="' + type.id + '"'));
    assert.equal(type.createHref, type.href + "/novy");
    assert.equal(findActiveAdminNavigationItem(type.href + "/7")?.href, "/admin/adresar");
    assert.ok(getAdminBreadcrumbs(type.href + "/7").some((crumb) => crumb.href === type.href));
    const listing = type.href + "?q=pes&page=2";
    const detail = new URL(adminDetailHref(type.href + "/7", listing), "https://admin.invalid");
    assert.equal(adminReturnHref(detail.searchParams.get("returnTo"), type.href), listing);
  }
  assert.equal(profileDetailedHref("utulky", "Nitra"), "/admin/organizacie?q=Nitra&type=SHELTER");
  assert.equal(profileDetailedHref("zbierky", "pes"), "/admin/pomoc?q=pes&category=zbierky");
  assert.equal(profileQuickHref("utulky", "Nitra"), "/admin/pomoc-psom?category=utulky&q=Nitra");
});


test("V6-05 canonical saves never imply Notion sync success", () => {
  for (const [status, label] of [
    ["synced", "synchronizované"], ["unchanged", "bez potrebnej zmeny"],
    ["pending", "čaká na potvrdenie"], ["disabled", "vypnutá alebo zablokovaná"],
    ["unlinked", "nie je prepojený"], [undefined, "nepotvrdený"],
  ]) {
    assert.match(inlineSaveMessage(status), /^Zmeny uložené v databáze\./);
    assert.ok(inlineSaveMessage(status).includes(label));
  }
});

test("V6-05 all inline profile grids protect their drafts and reuse the shared save receipt", () => {
  for (const name of ["directory-dashboard", "adoption-dashboard", "lost-found-dashboard", "organization-publication-dashboard", "help-dashboard", "help-unified-table"]) {
    const source = read("components/admin-" + name + ".tsx");
    assert.match(source, /<AdminRecordTable/);
    assert.match(source, /<AdminInlineDraftGuard/);
    assert.match(source, /inlineSaveMessage\(\w+\.notionFieldSync\)/);
    assert.match(source, /expectedUpdatedAt/);
    assert.match(source, /Uloženie nepotvrdené/);
  }
  const guard = read("components/admin-inline-draft-guard.tsx");
  assert.match(guard, /useAdminEditorNavigationGuard\(\{ dirty: active \}\)/);
  assert.match(guard, /form\.method\.toLowerCase\(\) === "get"/);
  assert.match(guard, /if \(busy\) \{ navigation\.stay\(\); return; \}/);
  assert.match(guard, /EditorUnsavedChangesGuard/);
  const quick = read("components/admin-help-unified-table.tsx");
  assert.match(quick, /canInlineEditOrganizations = canInlineEditShelters \|\| category === "organizacie"/);
  assert.match(quick, /JSON\.stringify\(canInlineEditShelters \?/);
  assert.match(quick, /action: "set-inline-summary", expectedUpdatedAt: draft\.expectedUpdatedAt/);
  assert.match(quick, /row\.updatedAt === shelterDraft\.expectedUpdatedAt/);
  assert.match(quick, /if \(hasDraft \|\| !activeReview/);
  const api = read("app/api/admin/organizations/[id]/route.ts");
  assert.match(api, /requireAdminMutation\(request, \{ strictProvenance: true \}\)/);
  assert.match(api, /organizationInputWithShelterInlineChanges/);
});


test("V6-05 profile selections cannot cross filtered pages and native help edits retain category isolation", () => {
  const selection = read("components/admin-profile-page-selection.ts");
  assert.match(selection, /selection\.key === viewKey/);
  assert.match(selection, /visible\.has\(id\)/);
  for (const name of ["adoption-dashboard", "lost-found-dashboard", "help-dashboard"]) {
    assert.match(read("components/admin-" + name + ".tsx"), /useAdminProfilePageSelection\(/);
  }
  const help = read("components/admin-help-dashboard.tsx");
  assert.match(help, /isHelpAdminCreateCategory\(item.category\)/);
  assert.match(help, /expectedCategory: activeDraft.category/);
  assert.match(help, /bulkReviewState\?\.key === viewFingerprint/);
});
