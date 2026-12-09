// Guards access to the existing, read-only audit from main only.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const repo="investradarsk/psipedia-sk";
const marker=new URL("../.github/operations/psipedia-post-import-profile-readback-20261209.json",import.meta.url);
const digest="5d87b1a0a29f6d3e6d3f2b22112f25c989884ba0a7f96afe189f9c529ca2d540";
const expires=Date.parse("2026-12-09T14:00:00Z");
export function assertMigrationAuditTrigger(scope, env=process.env, now=Date.now(), read=readFileSync) {
  if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_REPOSITORY!==repo)
    throw Error("MANUAL_MAIN_ONLY");
  if(env.GITHUB_EVENT_NAME==="workflow_dispatch")return;
  if(env.GITHUB_EVENT_NAME!=="push"||env.GITHUB_RUN_ATTEMPT!=="1"||
    !Number.isFinite(now)||now>=expires||scope!=="profiles"||
    env.PSIPEDIA_MIGRATION_AUDIT_SCOPE!==scope)
    throw Error("MIGRATION_AUDIT_TRIGGER_REJECTED");
  if(createHash("sha256").update(read(marker)).digest("hex")!==digest)
    throw Error("MIGRATION_AUDIT_TRIGGER_REJECTED");
}
