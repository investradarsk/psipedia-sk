import {createHash} from "node:crypto";
import {appendFileSync,readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const repo="investradarsk/psipedia-sk";
const worker="psipedia-sk";
const expire=Date.parse("2026-12-09T05:30:00Z");
const req=new URL("../.github/operations/psipedia-notion-pause-verify-20261208.json",import.meta.url);
const sha="3009e391b217b3cb4b263ea13c3449fead78e755ecbb11a5e77ba97442651476";
const uuid=id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id??"");
export function assertVerificationEvent(env,now=Date.now(),read=readFileSync){
 if(env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="push"||
    env.GITHUB_RUN_ATTEMPT!=="1"||!Number.isFinite(now)||now>=expire||
    createHash("sha256").update(read(req)).digest("hex")!==sha)throw Error("PAUSE_VERIFICATION_TRIGGER_REJECTED");
}
function checkBinding(bindings,name){
 const matched=bindings.filter(b=>b.name===name);
 return matched.length===1&&matched[0].type==="plain_text"&&matched[0].text==="true";
}
export async function inspectProductionPause({getWorker,select,now=Date.now()}){
 const out={pauseFlag:"unverified",inboxConfigured:"unverified",processingActive:null,processingExpired:null,pending:null,agedDeployment:false,confirmed:false};
 let current;
 try{
   const deployments=await getWorker("/deployments");
   current=deployments?.deployments?.[0];
   if(!current||!Array.isArray(current.versions)||current.versions.length!==1||
     current.versions[0].percentage!==100||!uuid(current.versions[0].version_id)||!Number.isFinite(Date.parse(current.created_on)))
     throw Error("PAUSE_VERIFICATION_DEPLOYMENT_UNVERIFIED");
   const id=current.versions[0].version_id, version=await getWorker("/versions/"+id);
   if(version?.id!==id||!Array.isArray(version.resources?.bindings))throw Error("PAUSE_VERIFICATION_BINDINGS_UNVERIFIED");
   out.pauseFlag=checkBinding(version.resources.bindings,"NOTION_MIGRATION_PAUSED")?"active":"not_confirmed_active";
   out.inboxConfigured=checkBinding(version.resources.bindings,"NOTION_WEBHOOK_INBOX_ENABLED")&&
     checkBinding(version.resources.bindings,"NOTION_WEBHOOK_SYNC_ENABLED")?"enabled":"not_confirmed_enabled";
   out.agedDeployment=now-Date.parse(current.created_on)>=900000;
 }catch(error){out.workerVerification=String(error?.message??"").match(/^PAUSE_VERIFICATION_[A-Z_\d]{1,60}$/)?.[0]??"PAUSE_VERIFICATION_WORKER_UNAVAILABLE";}
 try{
   const nowSec=Math.floor(now/1000);
   const rows=await select("SELECT COALESCE(SUM(status='PROCESSING' AND (lease_until IS NULL OR lease_until>?)),0) AS active, "+
     "COALESCE(SUM(status='PROCESSING' AND lease_until IS NOT NULL AND lease_until<=?),0) AS expired, "+
     "COALESCE(SUM(status='PENDING'),0) AS pending FROM notion_webhook_inbox",[nowSec,nowSec]);
   const q=rows?.length===1?rows[0]:null;
   if(!q||![q.active,q.expired,q.pending].every(x=>Number.isSafeInteger(x)&&x>=0))
     throw Error("PAUSE_VERIFICATION_QUEUE_UNVERIFIED");
   out.processingActive=q.active;out.processingExpired=q.expired;out.pending=q.pending;
 }catch{out.queueVerification="PAUSE_VERIFICATION_QUEUE_UNVERIFIED";}
 if(current&&out.pauseFlag==="active"){
   try{
     const latest=(await getWorker("/deployments"))?.deployments?.[0];
     if(latest?.id!==current.id||latest?.versions?.length!==1||latest.versions[0].version_id!==current.versions[0].version_id||latest.versions[0].percentage!==100)
       throw Error("PAUSE_VERIFICATION_DEPLOYMENT_CHANGED");
   }catch{out.pauseFlag="unverified";out.workerVerification="PAUSE_VERIFICATION_DEPLOYMENT_CHANGED";}
 }
 out.confirmed=out.pauseFlag==="active"&&out.inboxConfigured==="enabled"&&out.agedDeployment&&out.processingActive===0;
 return out;
}
async function main(){
 const env=process.env;assertVerificationEvent(env);
 const cfg=JSON.parse(readFileSync(new URL("../config/cloudflare-resources.json",import.meta.url),"utf8"));
 if(!/^[a-f0-9]{32}$/i.test(cfg.account_id??"")||cfg.d1?.database_name!=="psipedia-sk-db"||
   cfg.d1.binding!=="DB"||!uuid(cfg.d1.database_id))throw Error("PAUSE_VERIFICATION_WRONG_PRODUCTION_TARGET");
 const d1Token=env.CLOUDFLARE_D1_API_TOKEN;
 const workerToken=env.CLOUDFLARE_WORKERS_READ_TOKEN||env.CLOUDFLARE_API_TOKEN||d1Token;
 const account="https://api.cloudflare.com/client/v4/accounts/"+cfg.account_id;
 async function call(path,token,body){
   if(!token)throw Error("PAUSE_VERIFICATION_CREDENTIAL_UNAVAILABLE");
   const r=await fetch(account+path,{method:body===undefined?"GET":"POST",
     headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),
     redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error("PAUSE_VERIFICATION_PROVIDER_HTTP_"+r.status);
   const j=await r.json();if(j?.success!==true)throw Error("PAUSE_VERIFICATION_PROVIDER_FAILED");
   return j.result;
 }
 const getWorker=async path=>{
   if(path!=="/deployments"&&!/^\/versions\/[a-f0-9-]{36}$/i.test(path))throw Error("PAUSE_VERIFICATION_UNEXPECTED_PATH");
   return call("/workers/scripts/"+worker+path,workerToken);
 };
 const select=async(sql,params)=>{
   if(!/^SELECT /i.test(sql)||/[;]|--|\/\*/.test(sql))throw Error("PAUSE_VERIFICATION_NOT_READ_ONLY");
   const result=await call("/d1/database/"+cfg.d1.database_id+"/query",d1Token,{sql,params});
   if(result?.length!==1||result[0]?.success!==true||!Array.isArray(result[0].results))throw Error("PAUSE_VERIFICATION_QUEUE_UNVERIFIED");
   return result[0].results;
 };
 const info=await inspectProductionPause({getWorker,select});
 const msg="NOTION_PAUSE_READ_ONLY "+JSON.stringify(info);
 console.log(msg);
 if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,msg+"\n");
 if(!info.confirmed)process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 main().catch(e=>{console.error(/^PAUSE_VERIFICATION_[A-Z_\d]{1,60}$/.test(e?.message??"")?e.message:"PAUSE_VERIFICATION_FAILED");process.exitCode=1;});
