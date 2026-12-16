/**
 * Exact, standalone, schema-only rollout contracts for analytics 0167, 0168, 0192 and 0193.
 * Kept OUT of the automatic/sequential production migration target registry.
 * No data reads, visitor identities, destructive DDL, or ledger changes.
 */
export const ANALYTICS_D1_TARGETS = Object.freeze({
  "0167": Object.freeze({
    filename: "0167_content_analytics_profile_views.sql",
    gitBlobSha: "6f214d76c3940407f150f2a3fe8c51622d4abf82",
    objects: Object.freeze([
      "directory_profile_view_hourly",
      "directory_profile_view_hourly_window_idx",
      "content_qualified_views_hourly",
      "profile_view_rate_expiry_idx",
    ]),
    dependencies: Object.freeze([
      "d1_migrations", "directory_profiles", "article_read_hourly", "security_rate_limits",
    ]),
  }),
  "0168": Object.freeze({
    filename: "0168_sitewide_first_party_analytics.sql",
    gitBlobSha: "dd62381985dea0967ebc7c23dba161e34c427bfb",
    objects: Object.freeze([
      "site_analytics_hourly", "site_analytics_pages_hourly",
    ]),
    dependencies: Object.freeze(["d1_migrations"]),
  }),
  "0192": Object.freeze({
    filename: "0192_site_analytics_entry_channels.sql",
    gitBlobSha: "43f8797e9d31c08f88b4ea83bd7981eb3da86e86",
    objects: Object.freeze(["site_analytics_entry_channels_hourly"]),
    dependencies: Object.freeze(["d1_migrations", "site_analytics_hourly", "site_analytics_pages_hourly"]),
    tableOnly: true,
  }),
  "0193": Object.freeze({
    filename: "0193_site_analytics_actions.sql",
    gitBlobSha: "f0a3262c744e75d4b2ef2cb9f64af3b5d4e62352",
    objects: Object.freeze(["site_analytics_actions_hourly"]),
    dependencies: Object.freeze(["d1_migrations", "site_analytics_hourly", "site_analytics_pages_hourly"]),
    tableOnly: true,
  }),
});

const must = (condition, code) => {
  if (!condition) throw new Error("ANALYTICS_D1_" + code);
};

export function pinnedAnalyticsDdlStatements(sql) {
  const noComments = sql.split("\n")
    .filter(line => !line.trimStart().startsWith("--")).join("\n");
  const statements = noComments.split(";").map(value => value.trim()).filter(Boolean);
  must(statements.length > 0, "EMPTY_MIGRATION");
  for (const statement of statements)
    must(/^CREATE\s+(?:TABLE|INDEX|VIEW)\s+[a-z_][a-z0-9_]*\b/i.test(statement),
      "NON_ADDITIVE_DDL");
  return statements;
}

export function normalizeAnalyticsDdl(sql) {
  return String(sql ?? "").trim().replace(/;\s*$/, "").replace(/\s+/g, " ");
}

export function assertAnalyticsPinnedDdl(target, sql) {
  const config = ANALYTICS_D1_TARGETS[target];
  must(Boolean(config), "UNKNOWN_TARGET");
  const statements = pinnedAnalyticsDdlStatements(sql);
  const parsed = statements.map(statement => {
    const match = /^CREATE\s+(TABLE|INDEX|VIEW)\s+([a-z_][a-z0-9_]*)\b/i.exec(statement);
    must(Boolean(match), "UNEXPECTED_DDL");
    return { type: match[1].toLowerCase(), name: match[2], sql: normalizeAnalyticsDdl(statement) };
  });
  if (config.tableOnly) must(parsed.every(item => item.type === "table"), "EXPECTED_TABLE_ONLY");
  must(parsed.length === config.objects.length, "UNEXPECTED_DDL_COUNT");
  must(new Set(parsed.map(entry => entry.name)).size === parsed.length, "DUPLICATE_OBJECT");
  must(config.objects.every(name => parsed.some(entry => entry.name === name)), "UNEXPECTED_DDL_OBJECT");
  return parsed;
}

/**
 * Inspect SQLite catalog/ledger only; reject any partial or divergent install.
 * rows: SELECT type,name,sql FROM sqlite_master ...
 * historyNames: SELECT name FROM d1_migrations ...
 */
export function assertAnalyticsD1State({ target, sql, rows, historyNames }) {
  const config = ANALYTICS_D1_TARGETS[target];
  must(Boolean(config), "UNKNOWN_TARGET");
  must(Array.isArray(rows) && Array.isArray(historyNames), "INVALID_AUDIT");
  const expected = assertAnalyticsPinnedDdl(target, sql);
  const byName = new Map(rows.map(row => [row.name, row]));
  for (const name of config.dependencies)
    must(byName.get(name)?.type === "table", "DEPENDENCY_MISSING_" + name);
  must(historyNames.includes("0157_facebook_weekly_plan_marks.sql"),
    "LEDGER_0157_MISSING");
  if (config.tableOnly)
    must(!historyNames.some(name => name.startsWith(target + "_") && name !== config.filename),
      "LEDGER_TARGET_CONFLICT");
  const present = expected.filter(item => byName.has(item.name));
  must(present.length === 0 || present.length === expected.length, "PARTIAL_SCHEMA_REFUSED");
  for (const item of present) {
    const actual = byName.get(item.name);
    must(actual.type === item.type &&
      normalizeAnalyticsDdl(actual.sql) === item.sql,
    "INCOMPATIBLE_SCHEMA_" + item.name);
  }
  const installed = present.length === expected.length;
  must(installed || !historyNames.includes(config.filename),
    "LEDGER_CLAIMS_MISSING_SCHEMA");
  return { target, installed, readyToApply: !installed, objects: expected.map(item => item.name) };
}

export function analyticsDependencyColumns(target) {
  must(Boolean(ANALYTICS_D1_TARGETS[target]), "UNKNOWN_TARGET");
  if (target === "0168") return {};
  if (ANALYTICS_D1_TARGETS[target].tableOnly) return {
    site_analytics_hourly: ["bucket_hour", "pageviews"],
    site_analytics_pages_hourly: ["bucket_hour", "path", "pageviews"],
  };
  return {
    directory_profiles: ["id"],
    article_read_hourly: ["article_id", "bucket_hour", "qualified_reads"],
    security_rate_limits: ["bucket_key", "expires_at"],
  };
}

export function assertAnalyticsDependencyColumns(target, byTable) {
  for (const [table, columns] of Object.entries(analyticsDependencyColumns(target))) {
    const present = new Set(byTable[table] ?? []);
    for (const column of columns)
      must(present.has(column), "DEPENDENCY_COLUMN_MISSING_" + table + "_" + column);
  }
}
