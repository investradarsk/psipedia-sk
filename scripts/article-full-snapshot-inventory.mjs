/**
 * Step 3/6: read-only canonical D1 inventory for the article schema cutover.
 * Run from an authenticated checkout: node scripts/article-full-snapshot-inventory.mjs --remote --out /private/path/article-inventory.json
 * For local fixture testing, use --local instead. No Notion writes or D1 mutations.
 * Output contains editorial content; never commit or upload it publicly.
 */
import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SQL = Object.freeze({
  articles: "SELECT * FROM managed_articles ORDER BY id",
  mapping: "SELECT article_id, notion_page_id FROM article_notion_sync ORDER BY article_id, notion_page_id",
  topics: "SELECT id, slug, label, is_active FROM article_topics ORDER BY id",
  topicAssignments: "SELECT article_id, topic_id FROM article_topic_assignments ORDER BY article_id, topic_id",
  breedAssignments: "SELECT article_id, breed_id FROM breed_article_relations ORDER BY article_id, breed_id",
  authors: "SELECT id, slug, display_name, is_active, is_default FROM editorial_author_profiles ORDER BY id",
  sections: "SELECT slug, label, subpages_json, visible FROM portal_section_settings ORDER BY position, slug",
});

export function parseRows(stdout) {
  const decoded = JSON.parse(stdout.trim());
  const batches = Array.isArray(decoded) ? decoded : [decoded];
  if (batches.length !== 1 || batches[0]?.success !== true || !Array.isArray(batches[0].results)) {
    throw Error("D1_INVENTORY_READ_FAILED");
  }
  return batches[0].results;
}

export function summarize(data) {
  const states = {};
  const ids = new Set(data.articles.map(row => row.id));
  const countsByArticle = new Map(), countsByPage = new Map();
  let missingArticles = 0;
  for (const row of data.mapping) {
    if (!ids.has(row.article_id)) missingArticles++;
    countsByArticle.set(row.article_id, (countsByArticle.get(row.article_id) ?? 0) + 1);
    const page = String(row.notion_page_id).replaceAll("-", "").toLowerCase();
    countsByPage.set(page, (countsByPage.get(page) ?? 0) + 1);
  }
  for (const row of data.articles) states[row.status] = (states[row.status] ?? 0) + 1;
  return {
    articles: data.articles.length, mappingRows: data.mapping.length, states,
    unmappedArticles: data.articles.filter(row => !countsByArticle.has(row.id)).length,
    missingArticles, duplicateArticleIds: [...countsByArticle.values()].filter(n => n > 1).length,
    duplicateNotionPageIds: [...countsByPage.values()].filter(n => n > 1).length,
    topics: data.topics.length, authors: data.authors.length, sections: data.sections.length,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const remote = args.includes("--remote"), local = args.includes("--local");
  const outIndex = args.indexOf("--out");
  if (remote === local || outIndex < 0 || !args[outIndex + 1] || args[outIndex + 1].startsWith("--")) {
    throw Error("Specify exactly one of --remote/--local and --out <private output path>");
  }
  const output = resolve(args[outIndex + 1]);
  if (output === root || output.startsWith(root + (process.platform === "win32" ? "\\" : "/"))) {
    throw Error("Inventory must be stored outside the repository");
  }
  const resources = JSON.parse(await readFile(join(root, "config/cloudflare-resources.json"), "utf8"));
  const db = resources.d1;
  if (db.database_name !== "psipedia-sk-db" || db.binding !== "DB" || !db.database_id) {
    throw Error("D1_IDENTITY_MISMATCH");
  }
  const temp = await mkdtemp(join(tmpdir(), "psipedia-article-inventory-"));
  try {
    const config = join(temp, "wrangler.json");
    await writeFile(config, JSON.stringify({
      name: "psipedia-sk", compatibility_date: "2026-08-23",
      d1_databases: [{ binding: "DB", database_name: db.database_name, database_id: db.database_id }],
    }), { mode: 0o600 });
    const data = {};
    for (const [key, sql] of Object.entries(SQL)) {
      // Only fixed SELECT statements, no input interpolation.
      const invocation = ["--no-install", "wrangler", "d1", "execute", db.database_name,
        remote ? "--remote" : "--local", "--config", config, "--command", sql, "--json"];
      if (local) invocation.push("--persist-to", join(root, ".wrangler/state"));
      const result = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", invocation, {
        cwd: root, encoding: "utf8", maxBuffer: 128 * 1024 * 1024,
        env: { ...process.env, WRANGLER_SEND_METRICS: "false", NO_UPDATE_NOTIFIER: "1" },
      });
      if (result.error || result.status !== 0) throw Error("D1_READ_FAILED:" + key);
      data[key] = parseRows(result.stdout ?? "");
    }
    const summary = summarize(data);
    await writeFile(output, JSON.stringify({ generatedAt: new Date().toISOString(),
      source: remote ? "production" : "local", summary, ...data }, null, 2) + "\n",
      { mode: 0o600, flag: "wx" });
    console.log(JSON.stringify(summary, null, 2));
  } finally { await rm(temp, { recursive: true, force: true }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
