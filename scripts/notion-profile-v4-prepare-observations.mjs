// Explicit future rollout preparation. Remote connections are READ ONLY.
// Generates local SQL for the approved observation table; never executes it.
import { writeFileSync, renameSync, rmSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { contract as auditContract, read, reader, scanNotion, scanIds, reconcile, fullProperty } from './notion-profile-readonly-content-audit.mjs';
import { buildProfileContract, notionToAdmin } from '../lib/notion-profile-v4-values.mjs';
import { fingerprint, profileProperty, propertyId } from '../lib/notion-profile-v4-sync.mjs';
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
export const observationSql=({pageId,property,hash})=>{
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(pageId)||!/^[a-f0-9]{64}$/.test(hash))throw Error('INVALID_OBSERVATION');
 return 'INSERT INTO notion_profile_v4_observed(page_id,property_id,value_hash) VALUES ('+[pageId,propertyId(property),hash].map(quote).join(',')+') ON CONFLICT(page_id,property_id) DO UPDATE SET value_hash=excluded.value_hash;';
};
export async function prepareObservations({agendas,fields,api,emit,defaultHelpActionLabel}){
 const paired=[],relationIndex=new Map(),errors=[];let count=0,pages=0;
 for(const a of Object.values(agendas)){
  const r=reconcile(a,await scanNotion(a,api),await scanIds(a,api));
  if(r.issues.duplicates.length||r.issues.invalid.length||r.issues.noncanonical.length)throw Error('AMBIGUOUS_IDENTITY:'+a.agenda);
  for(const [pageId,id] of r.pageIndex)relationIndex.set(pageId.toLowerCase(),{agenda:a.agenda,id});
  paired.push({a,pairs:r.pairs});
 }
 for(const {a,pairs} of paired)for(const {page} of pairs){
  const scoped=fields.filter(m=>m.agenda===a.agenda);
  const ctx={pageToId:(agenda,id)=>{const entry=relationIndex.get(id.toLowerCase());return entry?.agenda===agenda?entry.id:undefined;},defaultHelpActionLabel};
  if(a.agenda==='other-help'){
   const category=scoped.find(m=>m.adminFieldId==='other-help.category');
   ctx.helpCategory=notionToAdmin(category,profileProperty(page,category),ctx);
  }
  for(const m of scoped){
   try{
    const p=await fullProperty(api,page,profileProperty(page,m));
    const hash=await fingerprint(m,p,ctx);
    await emit({pageId:page.id,property:m.notionPropertyId,hash});count++;
   }catch(error){errors.push({agenda:a.agenda,pageId:page.id,field:m.adminFieldId,error:String(error.message).slice(0,200)});}
  }
  pages++;
 }
 return {pages,count,errors};
}
async function main(){
 if(process.argv[2]!=='--prepare')throw Error('EXPLICIT_PREPARE_REQUIRED');
 const cfg=read('config/cloudflare-resources.json');
 if(cfg.d1?.database_name!=='psipedia-sk-db'||!cfg.d1.database_id||!cfg.account_id)throw Error('INVALID_D1_CONFIG');
 const tokens=[...new Set([process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
 if(!tokens.length||!process.env.CLOUDFLARE_API_TOKEN)throw Error('MISSING_EXISTING_SECRETS');
 const api=reader(cfg,tokens,process.env.CLOUDFLARE_API_TOKEN),agendas=auditContract();
 const fields=buildProfileContract(read('docs/notion-profile-field-catalog-v4.json'),read('docs/notion-profile-v4-step-4-mapping.json'),read('docs/notion-profile-sync-v4-step-3-schema-snapshot.json'));
 // Initial rollout only: static 163 bindings are included. Newly created
 // dynamic columns must be observed when they are first bound at runtime.
 const bindings=await api.select('SELECT COUNT(*) AS n FROM notion_profile_v4_service_columns');
 if(bindings[0]?.n!==0)throw Error('INITIAL_ROLLOUT_ONLY_DYNAMIC_BINDINGS_EXIST');
 const defaults={adopcia:'Mám záujem o adopciu',utulky:'Pomôcť organizácii','stratene-a-najdene':'Mám informáciu','urgentne-pripady':'Ako môžem pomôcť',zbierky:'Otvoriť zbierku alebo výzvu','docasna-opatera':'Ponúknuť dočasnú opateru',dobrovolnictvo:'Chcem pomôcť'};
 const out='notion-v4-observations.sql',tmp=out+'.tmp';let chunk=[];
 rmSync(out,{force:true});rmSync(tmp,{force:true});
 writeFileSync(tmp,'-- Prepared from Notion observations only. No content writes.\n',{mode:0o600});
 try{
  const flush=()=>{if(chunk.length){appendFileSync(tmp,chunk.join('\n')+'\n');chunk=[];}};
  const r=await prepareObservations({agendas,fields,api,emit:row=>{chunk.push(observationSql(row));if(chunk.length>=1000)flush();},defaultHelpActionLabel:category=>defaults[category]});
  if(r.errors.length){console.error(JSON.stringify({pages:r.pages,count:r.count,errors:r.errors}));throw Error('OBSERVATIONS_INCOMPLETE_NO_SQL_WRITTEN');}
  flush();renameSync(tmp,out);
  console.log(JSON.stringify({pages:r.pages,count:r.count,file:out,remoteWrites:0}));
 }finally{rmSync(tmp,{force:true});}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
