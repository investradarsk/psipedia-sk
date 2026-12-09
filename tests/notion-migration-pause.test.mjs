import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { notionMigrationPaused } from "../lib/notion-migration-pause.ts";
import { runServicesV3CatalogAutoSweep } from "../lib/service-catalog-notion-auto-sweep.ts";
import * as contract from "../lib/notion-webhook-contract.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const env = { NOTION_WEBHOOK_SYNC_ENABLED: "true", NOTION_WEBHOOK_INBOX_ENABLED: "true", NOTION_PROFILE_V4_ENABLED: "true",
  NOTION_API_TOKEN: "synthetic-token", NOTION_WEBHOOK_VERIFICATION_TOKEN: "synthetic-secret", NOTION_MIGRATION_PAUSED: "true", DB: {} };
const body = JSON.stringify({ type: "page.properties_updated", entity: { type: "page", id: "00000000-0000-4000-8000-000000000001" } });
function request(signed = true) {
  const headers = { "content-type": "application/json" };
  if (signed) headers["x-notion-signature"] = "sha256=" + createHmac("sha256", env.NOTION_WEBHOOK_VERIFICATION_TOKEN).update(body).digest("hex");
  return new Request("https://example.test/ignored", { method: "POST", headers, body });
}
function compiled(path, bindings, modules) {
  const exports = {};
  runInNewContext(ts.transpileModule(read(path), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, Response, console: { error() {} },
    require(name) {
      if (name.includes("notion-migration-pause")) return { notionMigrationPaused };
      if (name === "cloudflare:workers") return { env: bindings };
      assert.ok(Object.hasOwn(modules, name), "unexpected dependency " + name);
      return modules[name];
    },
  });
  return exports;
}
test("default off, explicit true and malformed setting fail closed", () => {
  for (const [value, expected] of [[undefined,false],["false",false],["true",true],["",true],["typo",true]]) {
    assert.equal(notionMigrationPaused({NOTION_MIGRATION_PAUSED:value}),expected);
  }
});
test("paused webhook verifies signature and acknowledges only a committed receipt, never inline", async () => {
  let commits = 0, dispatches=0;
  const bindings = {...env};
  const {POST} = compiled("app/api/integrations/notion/webhook/route.ts", bindings, {
    "@/lib/notion-webhook-contract": contract,
    "@/lib/notion-webhook-inbox": {async enqueueNotionWebhook(db, _, raw) { assert.equal(db, bindings.DB); assert.equal(raw,body); commits++; }},
    "@/lib/notion-webhook-dispatch": {async dispatchNotionPageChange(){dispatches++;},hasOnlyCanonicalDirectoryChoiceProperties(){return false;}},
  });
  assert.equal((await POST(request(false))).status,401);
  assert.equal(commits,0);
  const queued = await POST(request());
  assert.equal(queued.status,200);
  assert.equal((await queued.json()).result,"queued");
  assert.equal(commits,1);
  bindings.NOTION_WEBHOOK_INBOX_ENABLED="false";
  assert.equal((await POST(request())).status,503);
  assert.equal(commits,1);
  assert.equal(dispatches,0);
});
test("paused lifecycle retry neither claims nor reads a tombstone; normal path remains reachable", async () => {
  let scans=0;
  const {runRecordLifecycleRetrySweep} = compiled("lib/admin-record-lifecycle-retry.ts", env, {
    "./admin-record-lifecycle": {async lifecycleSchemaReady(){scans++;return false;}},
  });
  const held=await runRecordLifecycleRetrySweep({database:{},bindings:env});
  assert.equal(held.claimed,0);
  assert.equal(scans,0);
  await runRecordLifecycleRetrySweep({database:{},bindings:{NOTION_MIGRATION_PAUSED:"false"}});
  assert.equal(scans,1);
});
test("minute writer is fenced before claim, while both independent Facebook schedules stay wired", () => {
  const worker=read("worker/index.ts");
  assert.match(worker,/if \(!migrationPaused && pushTaskEnabled\(env\.NOTION_WEBHOOK_SYNC_ENABLED\) && pushTaskEnabled\(env\.NOTION_WEBHOOK_INBOX_ENABLED\)\) \{\s*_ctx\.waitUntil\(runNotionWebhookInboxSweep/);
  assert.match(worker,/try \{\s*const summary=await runFacebookImagePublishSweep/);
  assert.match(worker,/if \(controller\.cron === "\*\/5 \* \* \* \*" && pushTaskEnabled\(env\.NOTION_FACEBOOK_IMAGES_SYNC_ENABLED\)\) \{/);
  assert.match(worker,/active: !migrationPaused && pushTaskEnabled\(env\.NOTION_ARTICLE_SYNC_ENABLED\)/);
  const vars = JSON.parse(read("wrangler.jsonc")).vars;
  assert.equal(vars.NOTION_MIGRATION_PAUSED, "false");
  assert.equal(vars.NOTION_PROFILE_V4_ENABLED, "true");
  assert.equal(vars.NOTION_WEBHOOK_INBOX_ENABLED, "true");
  assert.equal(vars.NOTION_WEBHOOK_SYNC_ENABLED, "true");
  assert.equal(vars.NOTION_ARTICLE_SYNC_ENABLED, "false");
  assert.equal(vars.SERVICE_CATALOG_NOTION_AUTO_ENABLED, "false");
});

test("paused legacy service catalog has no query or remote action", async () => {
  const never = () => { throw Error("Unexpected catalog operation"); };
  const result = await runServicesV3CatalogAutoSweep({
    db: { prepare: never },
    bindings: {
      NOTION_MIGRATION_PAUSED: "true",
      SERVICE_CATALOG_NOTION_AUTO_ENABLED: "true",
      SERVICE_CATALOG_NOTION_MIRROR_READY: "true",
      SERVICE_CATALOG_NOTION_EXECUTOR_ENABLED: "true",
      SERVICE_CATALOG_ADMIN_WRITES_ENABLED: "true",
      NOTION_API_TOKEN: "synthetic-only",
    },
    run: never,
  });
  assert.equal(result.state, "DISABLED");
});
