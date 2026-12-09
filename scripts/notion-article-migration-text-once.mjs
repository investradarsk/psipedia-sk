import {createHash} from "node:crypto";
import {readFileSync,appendFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {bindArticleMigrationText} from "./notion-article-migration-apply.mjs";
import {makeReadOnlyArticleBodyRequest} from "./notion-article-migration-inventory-once.mjs";
import {read,reader,uuid} from "./notion-profile-readonly-content-audit.mjs";

const repo="investradarsk/psipedia-sk";
const requestMarker=new URL("../.github/operations/psipedia-article-missing-text-pilot-20261208.json",import.meta.url);
const requestHash="9c0489696966d37a0aa42c9a1262eb279f861cf83a7fbc900b88fab74868149b";
const fields=Object.freeze(["excerpt","seoTitle","metaDescription","focusKeyword","ogTitle","ogDescription"]);
const source="ae042534-c878-427e-bc76-ef587a8c61cf";
const permittedSkip=new Set(["ARTICLE_APPLY_D1_IDENTITY_OR_QUEUE_UNVERIFIED","ARTICLE_APPLY_SOURCE_REVISION_OR_SLUG_CHANGED",
 "ARTICLE_APPLY_SOURCE_BEHIND_RECEIPT","ARTICLE_APPLY_NOTION_IDENTITY_UNVERIFIED","ARTICLE_APPLY_SOURCE_LIFECYCLE_NOT_APPROVED",
 "ARTICLE_APPLY_FIELD_UNVERIFIED","ARTICLE_APPLY_CANONICAL_SEO_MISMATCH","ARTICLE_APPLY_PLAN_CHANGED","ARTICLE_APPLY_SOURCE_CHANGED_BEFORE_WRITE",
 "ARTICLE_APPLY_CAS_REJECTED"]);
const selectCandidates=`SELECT a.id, m.notion_page_id FROM managed_articles a JOIN article_notion_sync m ON m.article_id=a.id
 WHERE a.status='published' AND a.published_at IS NOT NULL AND a.published_at<=?
 AND (trim(coalesce(a.excerpt,''))='' OR trim(coalesce(a.seo_title,''))='' OR trim(coalesce(a.meta_description,''))=''
   OR trim(coalesce(a.focus_keyword,''))='' OR trim(coalesce(a.og_title,''))='' OR trim(coalesce(a.og_description,''))='')
 AND NOT EXISTS (SELECT 1 FROM admin_record_tombstones t WHERE t.kind='articles' AND t.record_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM article_notion_editorial_outbox o WHERE o.article_id=a.id)
 ORDER BY a.updated_at DESC,a.id LIMIT ?`;

export function verifyRequest(env, now=Date.now(), readFile=readFileSync) {
 if(env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="push"||
    env.GITHUB_RUN_ATTEMPT!=="1"||!Number.isFinite(now)||now>=Date.parse("2026-12-09T05:30:00Z"))throw Error("ARTICLE_PILOT_TRIGGER_REJECTED");
 const data=readFile(requestMarker);
 if(createHash("sha256").update(data).digest("hex")!==requestHash)throw Error("ARTICLE_PILOT_TRIGGER_REJECTED");
 return JSON.parse(data);
}
export function makeBinding(select,d1Url,d1token,fetcher=fetch){
 return {prepare(sql){return {bind(...params){return {async all(){
   if(/^SELECT /i.test(sql))return {success:true,results:await select(sql,params)};
   if(!/^UPDATE managed_articles AS target SET (?:excerpt|seo_title|meta_description|focus_keyword|og_title|og_description)=\?/.test(sql)||
      !sql.endsWith("RETURNING id, updated_at")||/[;]|--|\/\*/.test(sql))throw Error("ARTICLE_PILOT_UNEXPECTED_WRITE");
   // One documented single guarded SQL update. Never retry transport failures.
   const response=await fetcher(d1Url,{method:"POST",headers:{authorization:"Bearer "+d1token,"content-type":"application/json"},
     body:JSON.stringify({sql,params}),redirect:"error",signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw Error("ARTICLE_PILOT_WRITE_OUTCOME_UNKNOWN_STOP");
   const payload=await response.json();
   if(payload?.success!==true||payload.result?.length!==1||payload.result[0]?.success!==true||
      !Array.isArray(payload.result[0].results))throw Error("ARTICLE_PILOT_WRITE_OUTCOME_UNKNOWN_STOP");
   return payload.result[0];
 }}}}}};
}
export async function executeMissingArticleTextBatch(config,{api,adapter,clock=Date.now,report=()=>{}}){
 const counts={candidates:0,planned:0,verifiedArticles:0,verifiedFields:0,unchanged:0,skipped:{}};
 try{
   const candidates=await api.select(selectCandidates,[new Date(clock()).toISOString(),config.maxCandidates]);
   if(!Array.isArray(candidates)||candidates.length>config.maxCandidates)throw Error("ARTICLE_PILOT_INVALID_INVENTORY");
   counts.candidates=candidates.length;
   for(const c of candidates){
     if(counts.verifiedArticles>=config.maxVerifiedArticles)break;
     if(!Number.isSafeInteger(c.id)||c.id<1||!uuid(c.notion_page_id))throw Error("ARTICLE_PILOT_INVALID_INVENTORY");
     const input={id:c.id,pageId:c.notion_page_id,fields,fillsOnly:true};
     let plan;
     try {plan=await adapter.plan(input);}
     catch(error){if(!permittedSkip.has(error?.message))throw error;counts.skipped[error.message]=(counts.skipped[error.message]??0)+1;continue;}
     if(!plan.fields.length){counts.unchanged++;continue;}
     counts.planned++;
     try{
       const done=await adapter.apply(input,plan.digest);
       if(done.outcome!=="verified"||!Number.isSafeInteger(done.verified)||done.verified<1||done.verified>fields.length)
         throw Error("ARTICLE_PILOT_WRITE_OUTCOME_UNKNOWN_STOP");
       counts.verifiedArticles++;counts.verifiedFields+=done.verified;
     }catch(error){if(!permittedSkip.has(error?.message))throw error;counts.skipped[error.message]=(counts.skipped[error.message]??0)+1;}
   }
 }finally{report(counts);}
 return counts;
}
async function main(){
 const env=process.env, config=verifyRequest(env), cfg=read("config/cloudflare-resources.json");
 if(cfg.d1?.database_name!=="psipedia-sk-db"||cfg.d1?.binding!=="DB"||!uuid(cfg.d1.database_id)||!/^[a-f0-9]{32}$/i.test(cfg.account_id))
   throw Error("ARTICLE_PILOT_WRONG_DATABASE");
 const tokens=[...new Set([env.NOTION_SCHEMA_TOKEN,env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
 if(!tokens.length||!env.CLOUDFLARE_API_TOKEN)throw Error("ARTICLE_PILOT_MISSING_CREDENTIALS");
 const api=reader(cfg,tokens,env.CLOUDFLARE_API_TOKEN);
 const get=makeReadOnlyArticleBodyRequest(tokens);
 const database=makeBinding(api.select,"https://api.cloudflare.com/client/v4/accounts/"+cfg.account_id+"/d1/database/"+cfg.d1.database_id+"/query",env.CLOUDFLARE_API_TOKEN);
 const adapter=bindArticleMigrationText({database,requestNotion:(path,input)=>{
   if(input.method==="GET"&&/^\/pages\/[0-9a-f-]{36}$/.test(path))return get(path);
   if(input.method==="POST"&&path==="/data_sources/"+source+"/query")return api.notion(path,input.body);
   throw Error("ARTICLE_PILOT_UNEXPECTED_NOTION_ROUTE");
 }});
 await executeMissingArticleTextBatch(config,{api,adapter,report:counts=>{
   const line="ARTICLE_MISSING_TEXT_PILOT "+JSON.stringify(counts);
   console.log(line);
   if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,"\n"+line+"\n");
 }});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 main().catch(error=>{const code=error?.message;console.error(typeof code==="string"&&/^[A-Z_]{4,90}$/.test(code)?code:"ARTICLE_PILOT_STOP");process.exitCode=1;});
