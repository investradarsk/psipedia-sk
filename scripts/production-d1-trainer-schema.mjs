#!/usr/bin/env node
// Main push is a read-only audit; only explicit owner dispatch can install the additive schema.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
const MODE = process.argv[2],
  NAME = "psipedia-sk-db",
  ACCOUNT = "5ff902d3d80376478b9213b2b8ae8d6e",
  ID = "8f7a0c3e-4d77-4a35-8192-a7bd57147950";
const FILE = resolve("docs/trainer/prepare.sql"),
  DIR = resolve(".production-d1-trainer-schema"),
  CONFIG = resolve(DIR, "wrangler.json");
const PIN = "964c3e223c73577e93777aac5825c9f203c24f56afd431a5cf37a91c773d4eee";
const fail = (ok, code) => {
  if (!ok) throw Error("TRAINER_SCHEMA_" + code);
};
let before = null,
  after = null,
  bookmark = null,
  writeAttempted = false;
const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
function authorize() {
  fail(["audit", "apply"].includes(MODE), "MODE");
  fail(
    (process.env.GITHUB_EVENT_NAME === "workflow_dispatch" ||
      (MODE === "audit" && process.env.GITHUB_EVENT_NAME === "push")) &&
      process.env.GITHUB_REF === "refs/heads/main" &&
      process.env.GITHUB_REPOSITORY === "investradarsk/psipedia-sk" &&
      !!process.env.GITHUB_SHA,
    "MAIN_DISPATCH_REQUIRED",
  );
  fail(
    process.env.TRAINER_SCHEMA_CONFIRMATION === MODE.toUpperCase() + "-TRAINER-psipedia-sk-db",
    "CONFIRMATION",
  );
  const config = JSON.parse(readFileSync("config/cloudflare-resources.json", "utf8"));
  fail(
    config.account_id === ACCOUNT &&
      config.d1?.database_name === NAME &&
      config.d1?.database_id === ID &&
      config.d1?.binding === "DB" &&
      process.env.CLOUDFLARE_ACCOUNT_ID === ACCOUNT &&
      !!process.env.CLOUDFLARE_API_TOKEN,
    "IDENTITY",
  );
  const bytes = readFileSync(FILE);
  fail(createHash("sha256").update(bytes).digest("hex") === PIN, "SQL_CHANGED");
  mkdirSync(DIR, { recursive: true });
  writeFileSync(
    CONFIG,
    JSON.stringify({
      name: "psipedia-trainer-schema-isolated",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: NAME, database_id: ID }],
    }),
  );
}
function wrangler(args) {
  const p = spawnSync("npx", ["--no-install", "wrangler", ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, NO_UPDATE_NOTIFIER: "1", WRANGLER_SEND_METRICS: "false" },
  });
  fail(!p.error && p.status === 0, "WRANGLER_FAILED");
  try {
    return JSON.parse(p.stdout.trim());
  } catch {
    throw Error("TRAINER_SCHEMA_WRANGLER_JSON");
  }
}
function select(sql) {
  fail(/^SELECT\s/i.test(sql) && !sql.includes(";"), "READ_ONLY");
  const result = wrangler([
    "d1",
    "execute",
    NAME,
    "--remote",
    "--config",
    CONFIG,
    "--command",
    sql,
    "--json",
  ]);
  const batches = Array.isArray(result) ? result : [result];
  fail(
    batches.length && batches.every((x) => x.success !== false && Array.isArray(x.results)),
    "READ_FAILED",
  );
  return batches.flatMap((x) => x.results);
}
function expectedObjects() {
  const local = new DatabaseSync(":memory:");
  try {
    local.exec("PRAGMA foreign_keys=ON; CREATE TABLE partner_accounts(id TEXT PRIMARY KEY);");
    local.exec(readFileSync(FILE, "utf8"));
    local.exec(readFileSync(FILE, "utf8"));
    return local
      .prepare(
        "SELECT name,type,sql FROM sqlite_master WHERE tbl_name IN ('trainer_versions','trainer_accounts','trainer_queue') ORDER BY name",
      )
      .all();
  } finally {
    local.close();
  }
}
const normalize = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/;$/, "");
function inspect() {
  const expected = expectedObjects();
  const actual = select(
    "SELECT name,type,sql FROM sqlite_master WHERE tbl_name IN ('trainer_versions','trainer_accounts','trainer_queue') ORDER BY name",
  );
  fail(actual.length === 0 || actual.length === expected.length, "PARTIAL_SCHEMA");
  const installed = actual.length > 0;
  if (installed)
    for (let i = 0; i < expected.length; i++)
      fail(
        actual[i].name === expected[i].name &&
          actual[i].type === expected[i].type &&
          normalize(actual[i].sql) === normalize(expected[i].sql),
        "SCHEMA_MISMATCH",
      );
  const partner = select("SELECT name,type,pk FROM pragma_table_info('partner_accounts') WHERE name='id'");
  fail(partner.length === 1 && partner[0].pk === 1 && /TEXT/i.test(partner[0].type), "PARTNER_FK_TARGET");
  const ledger = select("SELECT name FROM d1_migrations ORDER BY id").map((x) => x.name);
  const rows = installed
    ? Object.fromEntries(["trainer_versions", "trainer_accounts", "trainer_queue"].map(
        (table) => [table, select("SELECT COUNT(*) AS n FROM " + table)[0]?.n],
      ))
    : null;
  if (installed) fail(Object.values(rows).every((n) => typeof n === "number"), "COUNTS");
  return { installed, rows, journalDigest: sha(ledger) };
}
function findBookmark(x) {
  if (!x || typeof x !== "object") return null;
  if (typeof x.bookmark === "string" && x.bookmark) return x.bookmark;
  for (const value of Object.values(x)) {
    const b = findBookmark(value);
    if (b) return b;
  }
  return null;
}
function report(state, error = null) {
  mkdirSync(DIR, { recursive: true });
  const result = {
    state,
    mode: MODE,
    commit: process.env.GITHUB_SHA,
    db: NAME,
    writeAttempted,
    before,
    after,
    bookmark,
    error,
    ledgerWritten: false,
    contentUpdated: false,
  };
  writeFileSync(resolve(DIR, "report.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(
    JSON.stringify({
      state,
      mode: MODE,
      installedBefore: before?.installed,
      installedAfter: after?.installed,
      writeAttempted,
      error,
    }),
  );
}
if (MODE === "offline") {
  fail(createHash("sha256").update(readFileSync(FILE)).digest("hex") === PIN, "SQL_CHANGED");
  const actual = expectedObjects();
  fail(actual.filter((row) => row.type === "table").length === 3, "OFFLINE_TABLES");
  fail(actual.some((row) => row.name === "trainer_state" && row.type === "index"), "OFFLINE_INDEX");
  console.log("OFFLINE_DRY_RUN", actual.filter((row) => row.sql).map((row) => row.name).join(","));
  process.exit(0);
}
try {
  authorize();
  before = inspect();
  if (MODE === "audit") {
    report("AUDIT");
  } else if (before.installed) {
    after = before;
    report("ALREADY_INSTALLED");
  } else {
    bookmark = findBookmark(
      wrangler(["d1", "time-travel", "info", NAME, "--config", CONFIG, "--json"]),
    );
    fail(bookmark, "RECOVERY_BOOKMARK");
    const fresh = inspect();
    fail(!fresh.installed && fresh.journalDigest === before.journalDigest, "CONCURRENT_CHANGE");
    report("RECOVERY_POINT_READY");
    writeAttempted = true;
    const result = wrangler([
      "d1",
      "execute",
      NAME,
      "--remote",
      "--config",
      CONFIG,
      "--file",
      FILE,
      "--yes",
      "--json",
    ]);
    const blocks = Array.isArray(result) ? result : [result];
    fail(blocks.length && blocks.every((x) => x.success !== false), "APPLY_FAILED");
    after = inspect();
    fail(
      after.installed && after.journalDigest === before.journalDigest,
      "POSTFLIGHT_SCHEMA_OR_LEDGER",
    );
    // Live users and the cron may create valid rows after installation; report counts without modifying them.
    report("POSTFLIGHT");
  }
} catch (e) {
  if (writeAttempted && !after) {
    try {
      after = inspect();
    } catch {}
  }
  const error = e instanceof Error ? e.message : "TRAINER_SCHEMA_UNKNOWN";
  try {
    report("FAILED", error);
  } catch {}
  process.exitCode = 1;
}
