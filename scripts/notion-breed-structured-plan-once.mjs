import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {reader,read,uuid} from "./notion-profile-readonly-content-audit.mjs";
import {makeReadOnlyArticleBodyRequest} from "./notion-article-migration-inventory-once.mjs";
import {breedStructuredNotionReadPort,planBreedStructuredRepair,supportedBreedStructuredFields} from "./notion-breed-structured-reconcile-once.mjs";

const safeError=e=>/^(?:BREED|D1|NOTION|READ)_[A-Z0-9_]{2,90}$/.test(e?.message??"")?e.message:"BREED_PLAN_UNVERIFIED";
const env=process.env;
async function main(){
  if(env.GITHUB_REPOSITORY!=="investradarsk/psipedia-sk"||env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="push"||env.GITHUB_RUN_ATTEMPT!=="1"||Date.now()>=Date.parse("2026-12-09T05:30:00Z"))throw Error("BREED_PLAN_TRIGGER_REJECTED");
  const marker=readFileSync(".github/operations/psipedia-breed-structured-plan-20261208.json");
  if(createHash("sha256").update(marker).digest("hex")!=="dd2d1aa0774cee7509a0336a31fc6c6461d5eb5f666e28067ff674891685a143")throw Error("BREED_PLAN_TRIGGER_REJECTED");
  const {profileIds}=JSON.parse(marker),cfg=read("config/cloudflare-resources.json");
  if(cfg.d1?.database_name!=="psipedia-sk-db"||cfg.d1?.binding!=="DB"||!uuid(cfg.d1.database_id)||!/^[a-f0-9]{32}$/i.test(cfg.account_id))
    throw Error("BREED_PLAN_WRONG_DATABASE");
  const tokens=[...new Set([env.NOTION_SCHEMA_TOKEN,env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  if(!tokens.length||!env.CLOUDFLARE_API_TOKEN)throw Error("BREED_PLAN_MISSING_CREDENTIALS");
  const api=reader(cfg,tokens,env.CLOUDFLARE_API_TOKEN);
  const get=makeReadOnlyArticleBodyRequest(tokens);
  const ports={
    readD1:({sql,params})=>api.select(sql,params),
    ...breedStructuredNotionReadPort((path,method,body)=>{
      if(method==="POST"&&/^\/data_sources\/[a-f0-9-]+\/query$/.test(path))return api.notion(path,body);
      if(method==="GET"&&/^\/pages\/[a-f0-9-]+$/.test(path))return get(path);
      throw Error("BREED_PLAN_UNEXPECTED_READ_ROUTE");
    }),
  };
  let candidates=0,proposed=0,excluded=0,blocked=0;
  for(const profileId of profileIds){
    try{
      const rows=await api.select("SELECT notion_page_id FROM notion_profile_v4_identity_links WHERE agenda='breeds' AND profile_id=? LIMIT 2",[profileId]);
      if(rows.length!==1||!uuid(rows[0].notion_page_id))throw Error("BREED_PLAN_IDENTITY_NOT_UNIQUE");
      const {plan,digest}=await planBreedStructuredRepair({profileId,pageId:rows[0].notion_page_id,
        fields:supportedBreedStructuredFields,mode:"fill_missing"},ports);
      const reasons={};
      for(const row of plan.excluded)reasons[row.reason]=(reasons[row.reason]??0)+1;
      candidates++;proposed+=plan.changes.length;excluded+=plan.excluded.length;
      console.log("BREED_PLAN_PROFILE "+JSON.stringify({profileId,compared:plan.fields.length,proposed:plan.changes.length,
        unchanged:plan.unchanged.length,excluded:reasons,digest}));
    }catch(error){blocked++;console.log("BREED_PLAN_PROFILE "+JSON.stringify({profileId,reason:safeError(error)}));}
  }
  console.log("BREED_PLAN_ONLY "+JSON.stringify({candidates,proposed,excluded,blocked,writes:0}));
}
main().catch(e=>{console.error(safeError(e));process.exitCode=1;});
