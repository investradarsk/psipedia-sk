import {readFile} from "node:fs/promises";
import {notionQuery,d1Ids,validateIdentityReadConfig} from "./notion-profile-v4-record-identity-read.mjs";
import {planIdentityLinks} from "../lib/notion-profile-v4-identity.mjs";
// Only existing verified identity links, never content or Notion mutations.
// Run after the separately approved manual migration, with V4 disabled.
const read=async p=>JSON.parse(await readFile(new URL("../"+p,import.meta.url),"utf8"));
const config=await read("config/cloudflare-resources.json");
const snapshot=await read("docs/notion-profile-sync-v4-step-3-schema-snapshot.json");
const apply=process.env.V4_IDENTITY_APPLY==="INITIALIZE VERIFIED LINKS";
if(process.env.GITHUB_EVENT_NAME!=="workflow_dispatch"||process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_REPOSITORY!=="investradarsk/psipedia-sk")throw Error("MANUAL_MAIN_ONLY");
validateIdentityReadConfig();
if(config.d1.database_name!=="psipedia-sk-db")throw Error("INVALID_D1_CONFIG");
const url="https://api.cloudflare.com/client/v4/accounts/"+config.account_id+"/d1/database/"+config.d1.database_id+"/query";
async function query(sql,params=[]){
 const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({sql,params}),redirect:"error",signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error("D1_HTTP_"+r.status);
 const j=await r.json();if(!j.success||!j.result?.[0]?.success)throw Error("D1_QUERY_FAILED");
 return j.result[0].results??[];
}
const table="notion_profile_v4_identity_links";
const plans=[],all=[],pages=new Set();
for(const a of snapshot.agendas){
 const agenda=a.agenda==="help"?"other-help":a.agenda;
 const [remote,ids]=await Promise.all([notionQuery(a),d1Ids(a.agenda)]);
 const plan=planIdentityLinks(agenda,remote,ids);
 for(const link of plan.links){
  if(pages.has(link.notion_page_id))throw Error("DUPLICATE_PAGE_ACROSS_AGENDAS");
  pages.add(link.notion_page_id);all.push(link);
 }
 plans.push({agenda,paired:plan.links.length,blank:plan.blank,unpairedNotion:plan.unpairedNotion,unpairedAdmin:plan.unpairedAdmin});
}
const key=r=>r.agenda+":"+r.profile_id;
const expected=new Map(all.map(r=>[key(r),r.notion_page_id]));
async function readRegistry(){
 const rows=[];let offset=0;
 for(;;){
  const batch=await query("SELECT agenda,profile_id,notion_page_id FROM "+table+" ORDER BY agenda,profile_id LIMIT 500 OFFSET ?",[offset]);
  rows.push(...batch);if(batch.length<500)return rows;offset+=batch.length;
 }
}
const existing=await readRegistry();
// A prior partially successful run is safe to resume, but a conflicting
// pre-existing link must never be replaced automatically.
for(const row of existing)if(expected.get(key(row))!==row.notion_page_id.toLowerCase())throw Error("V4_EXISTING_IDENTITY_CONFLICT");
console.log(JSON.stringify({mode:apply?"apply":"preview",agendas:plans,verifiedLinks:all.length,alreadyLinked:existing.length}));
if(apply){
 const current=new Set(existing.map(key)),pending=all.filter(r=>!current.has(key(r)));
 for(let offset=0;offset<pending.length;offset+=25){
  const batch=pending.slice(offset,offset+25);
  await query("INSERT INTO "+table+"(agenda,profile_id,notion_page_id) VALUES "+batch.map(()=>"(?,?,?)").join(",")+" ON CONFLICT DO NOTHING",batch.flatMap(r=>[r.agenda,r.profile_id,r.notion_page_id]));
 }
 const verified=await readRegistry();
 if(verified.length!==all.length||verified.some(r=>expected.get(key(r))!==r.notion_page_id.toLowerCase()))throw Error("V4_IDENTITY_READBACK_MISMATCH");
 console.log(JSON.stringify({verified:verified.length,inserted:pending.length}));
}
