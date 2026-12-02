import { readFile } from "node:fs/promises";
import {pathToFileURL} from "node:url";
// Read-only identity reconciliation. Notion POST /query and D1 POST /query are
// read endpoints. No page content, private contact values, INSERT/UPDATE/DELETE,
// schema mutations, publishing, synchronization or credential logging.
const sources = JSON.parse(await readFile(new URL("../docs/notion-profile-sync-v4-step-3-schema-snapshot.json",import.meta.url),"utf8"));
const config = JSON.parse(await readFile(new URL("../config/cloudflare-resources.json",import.meta.url),"utf8"));
const tables = Object.freeze({directory:"directory_profiles",breeds:"managed_breeds",events:"managed_events",adoptions:"adoption_dogs","lost-found":"lost_found_dog_reports",organizations:"help_organizations",help:"help_cases",eshops:"managed_eshops"});
const tokens=[process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean);
const d1Token=process.env.CLOUDFLARE_API_TOKEN;
const notionApi="https://api.notion.com/v1/";
const normalizeId=(v)=>{try{return decodeURIComponent(v)}catch{return v}};
const sleep=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(url,headers,body){
 for(let attempt=0;attempt<5;attempt++){
  const r=await fetch(url,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(30000)});
  if((r.status===429||r.status>=500)&&attempt<4){await sleep(Math.min(30000,Math.max(1000,1000*Number(r.headers.get("Retry-After")||attempt+1))));continue;}
  return r;
 }
 throw Error("READ_RETRY_EXHAUSTED");
}
export async function notionQuery(agenda){
 const url=new URL(notionApi+"data_sources/"+agenda.dataSourceId+"/query");
 // Only the record identity is requested. No other returned page values are persisted.
 url.searchParams.append("filter_properties",normalizeId(agenda.identityPropertyId));
 const pages=[];let cursor;
 do{
  let response;
  for(const token of tokens){
   response=await request(url,{Authorization:"Bearer "+token,"Notion-Version":"2025-09-03"},{page_size:100,...(cursor?{start_cursor:cursor}:{})});
   if(response.ok||![403,404].includes(response.status))break;
  }
  if(!response?.ok)throw Error("NOTION_QUERY_HTTP_"+(response?.status??"UNKNOWN"));
  const data=await response.json();
  if(!Array.isArray(data.results))throw Error("INVALID_NOTION_QUERY_RESULT");
  for(const page of data.results){
   if(page.object!=="page"||typeof page.id!=="string"||page.parent?.type!=="data_source_id"||page.parent.data_source_id!==agenda.dataSourceId||page.archived||page.in_trash)throw Error("INVALID_NOTION_PAGE");
   const prop=Object.values(page.properties??{}).find(p=>normalizeId(p.id)===normalizeId(agenda.identityPropertyId));
   if(!prop||prop.type!=="rich_text")throw Error("NOTION_ID_PROPERTY_NOT_RETURNED");
   const value=prop.rich_text.map(t=>t.plain_text??t.text?.content??"").join("");
   pages.push({pageId:page.id,value});
  }
  if(data.has_more&&!data.next_cursor)throw Error("NOTION_CURSOR_MISSING");
  if(data.has_more&&data.next_cursor===cursor)throw Error("NOTION_CURSOR_REPEATED");
  cursor=data.has_more?data.next_cursor:null;
 }while(cursor);
 return pages;
}
export async function d1Ids(agenda){
 const table=tables[agenda];
 if(!table)throw Error("UNKNOWN_AGENDA");
 const url="https://api.cloudflare.com/client/v4/accounts/"+config.account_id+"/d1/database/"+config.d1.database_id+"/query";
 const ids=[];let after=0;
 // Fixed allowlisted table names; ID-only keyset SELECT, no user-provided SQL.
 for(;;){
  const r=await request(url,{Authorization:"Bearer "+d1Token},{sql:"SELECT id FROM "+table+" WHERE id > ?"+(agenda==="help"?" AND category NOT IN ('adopcia','utulky','stratene-a-najdene')":"")+" ORDER BY id LIMIT 500",params:[after]});
  if(!r.ok)throw Error("D1_QUERY_HTTP_"+r.status);
  const j=await r.json();const rows=j.result?.[0]?.results;
  if(!j.success||!j.result?.[0]?.success||!Array.isArray(rows))throw Error("D1_QUERY_FAILED");
  for(const row of rows){const id=Number(row.id);if(!Number.isSafeInteger(id)||id<=after)throw Error("INVALID_D1_ID_ORDER");ids.push(id);after=id;}
  if(rows.length<500)break;
 }
 return ids;
}
function reconcile(pages,d1){
 const all=new Set(d1),seen=new Map(),blank=[],invalid=[],nonCanonical=[],orphanNotion=[];
 for(const p of pages){
  const v=p.value.trim();
  if(!v){blank.push(p.pageId);continue;}
  // Never emit arbitrary user-entered property content; only page ID and numeric ID.
  if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<=0){invalid.push(p.pageId);continue;}
  const id=Number(v);
  if(p.value!==String(id))nonCanonical.push({id,pageId:p.pageId});
  const list=seen.get(id)??[];list.push(p.pageId);seen.set(id,list);
  if(!all.has(id))orphanNotion.push({id,pageId:p.pageId});
 }
 return {notionRecords:pages.length,d1Records:d1.length,matchedUniqueIds:[...seen.keys()].filter(id=>all.has(id)).length,blankNotionIdPageIds:blank,invalidNotionIdPageIds:invalid,nonCanonicalNumericNotionIds:nonCanonical,duplicateNumericNotionIds:[...seen.entries()].filter(([,p])=>p.length>1).map(([id,pageIds])=>({id,pageIds})),notionIdsNotInD1:orphanNotion,d1IdsWithoutNotion:d1.filter(id=>!seen.has(id))};
}
export function validateIdentityReadConfig(){
 if(!tokens.length||!d1Token||!config.account_id||!config.d1?.database_id)throw Error("AUTHORIZED_READ_CREDENTIALS_OR_CANONICAL_CONFIG_MISSING");
 if(sources.agendas.length!==8||sources.agendas.some(a=>!a.identityPropertyId||!tables[a.agenda]))throw Error("INVALID_SNAPSHOT");
}
async function main(){
 validateIdentityReadConfig();
if(sources.agendas.length!==8||sources.agendas.some(a=>!a.identityPropertyId||!tables[a.agenda]))throw Error("INVALID_SNAPSHOT");
const result={status:"identity-read-only",observedAt:new Date().toISOString(),scope:"Active queryable Notion pages and positive D1 record IDs only. Missing counterpart is not automatically an error (draft/partner/direct Gemini exclusions may apply). No relations or content values read. No writes.",agendas:[],errors:[]};
for(const a of sources.agendas){
 try{
  const [pages,ids]=await Promise.all([notionQuery(a),d1Ids(a.agenda)]);
  result.agendas.push({agenda:a.agenda,dataSourceId:a.dataSourceId,identityPropertyId:a.identityPropertyId,d1Table:tables[a.agenda],...reconcile(pages,ids)});
 }catch(e){result.errors.push({agenda:a.agenda,error:/^(NOTION_|D1_|INVALID_|READ_)/.test(e.message)?e.message:"IDENTITY_READ_FAILED"});}
}
console.log(JSON.stringify(result,null,2));
if(result.errors.length||result.agendas.length!==8)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
