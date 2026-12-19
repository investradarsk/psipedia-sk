import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("homepage uses one quality priority metric without duplicate workspace links", () => {
  const page = read("app/admin/page.tsx");
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  const activity = read("components/admin-workspace-activity.tsx");
  const overview = read("lib/admin-workspace-feed.ts")
    .split("export async function loadAdminWorkspaceOverview(")[1]
    .split("export async function markAdminWorkspaceEventRead(")[0];

  assert.match(page, /const qualityPromise = loadWorkspaceQuality\(\)/);
  assert.match(page, /const workspaceFeedPromise = loadAdminWorkspaceOverview\(\)/);
  assert.match(dashboard, /const activity = await promise/);
  assert.match(dashboard, /<WorkspaceActivityPanel promise=\{activityPromise\} \/>/);
  assert.match(dashboard, /async function WorkspaceQualityMetric/);
  assert.doesNotMatch(dashboard, /qualityPending=\{/);
  assert.doesNotMatch(activity, /qualityPending/);
  assert.doesNotMatch(activity, /href="\/admin\/kvalita"/);

  assert.match(overview, /FROM gemini_automation_settings/);
  assert.doesNotMatch(overview, /quality_missing_proposals|admin_notification_events|SELECT COUNT\(/);
  assert.doesNotMatch(overview, /\b(?:INSERT|UPDATE|DELETE)\b/);
});

test("community links are available after exact counts, empty queues are collapsed", () => {
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  assert.match(dashboard, /function WorkspaceCommunityPending\(/);
  assert.match(dashboard, /href=\{`\/admin\/operations\?source=\$\{source\}`\}/);
  assert.match(dashboard, /<Suspense fallback=\{<WorkspaceCommunityPending \/>\}>/);
  assert.match(dashboard, /<WorkspaceCommunityCounts promise=\{promise\} \/>/);
  assert.match(dashboard, /<WorkspaceCommunity promise=\{attentionPromise\} \/>/);
  assert.match(dashboard, /const attention = await promise/);
  assert.match(dashboard, /data-admin-completed-queues/);
  assert.match(dashboard, /data-admin-actionable-queues/);
  assert.match(dashboard, /completed\.map/);
  assert.doesNotMatch(dashboard, /Načítavajú sa verejné podnety/);
});

test("priorities and their queues precede shortcuts, with a direct analytics link", () => {
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  const priorityHeading = dashboard.indexOf('id="admin-priority-title"');
  const queues = dashboard.indexOf('<WorkspaceCommunity promise={attentionPromise} />');
  const shortcutHeading = dashboard.indexOf('id="admin-shortcuts-title"');
  assert.ok(priorityHeading >= 0 && queues > priorityHeading && shortcutHeading > queues);
  assert.match(dashboard, /<h3 id="admin-community-title">Neprečítané podľa agendy<\/h3>/);
  assert.match(dashboard, /<Link prefetch=\{false\} href="\/admin\/nastavenia\/statistiky">Štatistiky<\/Link>/);
  assert.match(dashboard, /<Link prefetch=\{false\} href="\/admin\/clanky\/kalendar">Redakčný kalendár<\/Link>/);
  const css = read("components/admin-workspace-dashboard.module.css");
  assert.match(css, /\.sectionHeading > a\s*\{[^}]*min-height: 44px/);
  assert.match(css, /\.quickLinks > a:focus-visible/);
});

test("routine source review never crowds out editorial activity or inflates empty agendas", () => {
  const dashboard = read("components/admin-workspace-dashboard.tsx");
  const sourceMetric = dashboard.slice(dashboard.indexOf("function sourceMetric("), dashboard.indexOf("function MetricCard("));
  const sources = dashboard.slice(dashboard.indexOf("const communitySources:"), dashboard.indexOf("function WorkspaceCommunityPending("));
  const grouping = dashboard.slice(dashboard.indexOf("function groupCommunitySources("), dashboard.indexOf("async function WorkspaceCommunityCounts("));
  const counts = { availability: "PARTIAL", bySource: { HELP_SOURCE_REVIEW: 50, NEWS_TIP: 1, ARTICLE_FEEDBACK: 0 } };
  const labels = { HELP_SOURCE_REVIEW: "Overovanie zdrojov" };
  const evaluate = () => runInNewContext(stripTypeScriptTypes(sourceMetric + sources + grouping) + "\n({ ...groupCommunitySources(counts), routine: sourceMetric(counts, routineSource) });", {
    counts,
    adminAttentionQueueSourceTypes: Object.keys(counts.bySource),
    adminAttentionSourceLabels: labels,
  });
  const result = evaluate();
  assert.equal(result.actionable[0].source, "NEWS_TIP");
  assert.equal(result.actionable.some(({ source }) => source === "HELP_SOURCE_REVIEW"), false);
  assert.equal(result.completed.length, 1);
  assert.equal(result.completed[0].source, "ARTICLE_FEEDBACK");
  assert.equal(result.routine.value, 50);
  counts.bySource.HELP_SOURCE_REVIEW = null;
  assert.equal(evaluate().routine.status, "UNAVAILABLE");
  counts.bySource.HELP_SOURCE_REVIEW = 0;
  assert.equal(evaluate().routine.value, 0);
  assert.equal(evaluate().completed.length, 1);
  assert.match(dashboard, /<QueueLink title=\{adminAttentionSourceLabels\[routineSource\]\} source=\{routineSource\} summary=\{attention\} routine \/>/);
  assert.match(dashboard, /metric\.value === null \? "—" : metric\.value/);
});
