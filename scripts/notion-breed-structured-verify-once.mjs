import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {reader,read,uuid} from "./notion-profile-readonly-content-audit.mjs";
import {makeReadOnlyArticleBodyRequest} from "./notion-article-migration-inventory-once.mjs";
import {breedStructuredNotionReadPort,planBreedStructuredRepair} from "./notion-breed-structured-reconcile-once.mjs";

const actor="notion-v4@psipedia.sk";
const checkedStamp=(r,id)=>r?.id===id&&typeof r.updated_at==="string"&&Number.isFinite(Date.parse(r.updated_at));
const safeError=e=>/^(?:BREED|D1|NOTION|READ)_[A-Z0-9_]{2,90}$/.test(e?.message??"")?e.message:"BREED_VERIFY_UNVERIFIED";
export function classifyBreedSlot({op,before,after,plan}){
  const stamp=Date.parse(before?.updated_at);
  if(!checkedStamp(before,op.profileId)||!checkedStamp(after,op.profileId)||
    before.updated_at!==after.updated_at||before.updated_by!==after.updated_by)
    return {state:"unverified_target_changed",verified:0};
  if(before.updated_by!==actor||stamp<Date.parse(op.from)||stamp>=Date.parse(op.to))
    return {state:"no_slot_write_observed",verified:0};
  const known=new Set(plan?.unchanged??[]);
  const count=op.fields.filter(id=>known.has(id)).length;
  if(plan?.targetRevision!==before.updated_at||!Number.isFinite(Date.parse(plan?.sourceRevision))||
    Date.parse(plan.sourceRevision)>stamp||count!==op.fields.length)
    return {state:"slot_write_content_unverified",verified:0,matching:count};
  return {state:"slot_write_and_values_verified",verified:count};
}
const env=process.env;
async function main(){
  if(env.GITHUB_REPOSITORY!=="investradarsk/psipedia-sk"||env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="push"||env.GITHUB_RUN_ATTEMPT!=="1"||Date.now()<Date.parse("2026-12-08T23:41:00Z")||
    Date.now()>=Date.parse("2026-12-09T05:30:00Z"))throw Error("BREED_VERIFY_TRIGGER_REJECTED");
  const marker=readFileSync(".github/operations/psipedia-breed-2930-verify-20261208.json");
  if(createHash("sha256").update(marker).digest("hex")!=="c086d036a2151059f80223a2996428132ae8da623bd384c9d830c84333a8a32a")throw Error("BREED_VERIFY_TRIGGER_REJECTED");
  const op=JSON.parse(marker),cfg=read("config/cloudflare-resources.json");
  if(cfg.d1?.database_name!=="psipedia-sk-db"||cfg.d1?.binding!=="DB"||!uuid(cfg.d1.database_id)||!/^[a-f0-9]{32}$/i.test(cfg.account_id))
    throw Error("BREED_VERIFY_WRONG_DATABASE");
  const tokens=[...new Set([env.NOTION_SCHEMA_TOKEN,env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  if(!tokens.length||!env.CLOUDFLARE_API_TOKEN)throw Error("BREED_VERIFY_MISSING_CREDENTIALS");
  const api=reader(cfg,tokens,env.CLOUDFLARE_API_TOKEN);
  const stamp=async()=>{
    const rows=await api.select("SELECT id,updated_at,updated_by FROM managed_breeds WHERE id=? LIMIT 2",[op.profileId]);
    if(rows.length!==1)throw Error("BREED_VERIFY_TARGET_NOT_UNIQUE");
    return rows[0];
  };
  const before=await stamp();
  const ids=await api.select("SELECT notion_page_id FROM notion_profile_v4_identity_links WHERE agenda='breeds' AND profile_id=? LIMIT 2",[op.profileId]);
  if(ids.length!==1||!uuid(ids[0].notion_page_id))throw Error("BREED_VERIFY_LINK_NOT_UNIQUE");
  const get=makeReadOnlyArticleBodyRequest(tokens);
  const ports={
    readD1:({sql,params})=>api.select(sql,params),
    ...breedStructuredNotionReadPort((path,method,body)=>{
      if(method==="POST"&&/^\/data_sources\/[a-f0-9-]+\/query$/.test(path))return api.notion(path,body);
      if(method==="GET"&&/^\/pages\/[a-f0-9-]+$/.test(path))return get(path);
      throw Error("BREED_VERIFY_UNEXPECTED_READ_ROUTE");
    }),
  };
  let plan=null,reason;
  try {({plan}=await planBreedStructuredRepair({profileId:op.profileId,pageId:ids[0].notion_page_id,fields:op.fields,mode:"reconcile_exact"},ports));}
  catch(e){reason=safeError(e);}
  const after=await stamp();
  console.log("BREED_2930_READBACK "+JSON.stringify({profileId:op.profileId,expected:op.fields.length,
    ...(reason?{reason}:{}),...classifyBreedSlot({op,before,after,plan}),verificationWrites:0}));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(e=>{console.error(safeError(e));process.exitCode=1;});
