// Guards access to the existing, read-only audit from main only.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const repo="investradarsk/psipedia-sk";
const marker=new URL("../.github/operations/psipedia-full-migration-audit-both-20261208.json",import.meta.url);
const digest="e41d3cda535f8cec1ca2cc756a56adbda44b58d9793a7c053e6d88c31b52f4db";
const expires=Date.parse("2026-12-09T04:00:00Z");
export function assertMigrationAuditTrigger(scope, env=process.env, now=Date.now(), read=readFileSync) {
  if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_REPOSITORY!==repo)
    throw Error("MANUAL_MAIN_ONLY");
  if(env.GITHUB_EVENT_NAME==="workflow_dispatch")return;
  if(env.GITHUB_EVENT_NAME!=="push"||env.GITHUB_RUN_ATTEMPT!=="1"||
    !Number.isFinite(now)||now>=expires||!["profiles","article_full_text"].includes(scope)||
    env.PSIPEDIA_MIGRATION_AUDIT_SCOPE!==scope)
    throw Error("MIGRATION_AUDIT_TRIGGER_REJECTED");
  if(createHash("sha256").update(read(marker)).digest("hex")!==digest)
    throw Error("MIGRATION_AUDIT_TRIGGER_REJECTED");
}
