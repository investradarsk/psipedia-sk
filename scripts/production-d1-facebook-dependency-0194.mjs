#!/usr/bin/env node
// Explicit owner-dispatched, additive schema install. Never run the historic D1 chain.
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";
const MODE=process.argv[2],NAME="psipedia-sk-db",ACCOUNT="5ff902d3d80376478b9213b2b8ae8d6e",ID="8f7a0c3e-4d77-4a35-8192-a7bd57147950";
const FILE=resolve("drizzle/0194_facebook_article_publication_dependency.sql"),DIR=resolve(".production-d1-facebook-dependency-0194"),CONFIG=resolve(DIR,"wrangler.json");
const PIN="e0d2ee3895b19b7081b2c16993919940d4fa8b6e2949a5b18641cae28992b629";
const fail=(ok,code)=>{if(!ok)throw Error("FACEBOOK_DEPENDENCY_0194_"+code);};
let before=null,after=null,bookmark=null,writeAttempted=false;
const sha=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
function authorize(){
  fail(["audit","apply"].includes(MODE),"MODE");
  fail(process.env.GITHUB_EVENT_NAME==="workflow_dispatch"&&process.env.GITHUB_REF==="refs/heads/main"&&process.env.GITHUB_REPOSITORY==="investradarsk/psipedia-sk"&&!!process.env.GITHUB_SHA,"MAIN_DISPATCH_REQUIRED");
  fail(process.env.FACEBOOK_DEPENDENCY_0194_CONFIRMATION===MODE.toUpperCase()+"-0194-psipedia-sk-db","CONFIRMATION");
  const config=JSON.parse(readFileSync("config/cloudflare-resources.json","utf8"));
  fail(config.account_id===ACCOUNT&&config.d1?.database_name===NAME&&config.d1?.database_id===ID&&config.d1?.binding==="DB"&&process.env.CLOUDFLARE_ACCOUNT_ID===ACCOUNT&&!!process.env.CLOUDFLARE_API_TOKEN,"IDENTITY");
  const bytes=readFileSync(FILE);fail(createHash("sha256").update(bytes).digest("hex")===PIN,"SQL_CHANGED");
  mkdirSync(DIR,{recursive:true});writeFileSync(CONFIG,JSON.stringify({name:"psipedia-facebook-dependency-0194-isolated",compatibility_date:"2026-12-01",d1_databases:[{binding:"DB",database_name:NAME,database_id:ID}]}));
}
function wrangler(args){
  const p=spawnSync("npx",["--no-install","wrangler",...args],{encoding:"utf8",maxBuffer:16*1024*1024,env:{...process.env,NO_UPDATE_NOTIFIER:"1",WRANGLER_SEND_METRICS:"false"}});
  fail(!p.error&&p.status===0,"WRANGLER_FAILED");
  try{return JSON.parse(p.stdout.trim());}catch{throw Error("FACEBOOK_DEPENDENCY_0194_WRANGLER_JSON");}
}
function select(sql){
  fail(/^SELECT\s/i.test(sql)&&!sql.includes(";"),"READ_ONLY");
  const result=wrangler(["d1","execute",NAME,"--remote","--config",CONFIG,"--command",sql,"--json"]);
  const batches=Array.isArray(result)?result:[result];fail(batches.length&&batches.every(x=>x.success!==false&&Array.isArray(x.results)),"READ_FAILED");
  return batches.flatMap(x=>x.results);
}
const triggerCondition="type='trigger' AND name IN ('facebook_image_article_dependency_insert','facebook_image_article_dependency_update')";
function expectedObjects(){
  const local=new DatabaseSync(":memory:");
  try{
    local.exec("CREATE TABLE facebook_image_posts(id TEXT PRIMARY KEY,article_id INTEGER)");
    local.exec(readFileSync(FILE,"utf8"));
    return local.prepare("SELECT name,sql FROM sqlite_master WHERE "+triggerCondition+" ORDER BY name").all();
  }finally{local.close();}
}
const normalize=s=>String(s??"").replace(/\s+/g," ").trim().replace(/;$/,"");
function inspect(){
  const posts=select("SELECT name,type,[notnull] AS required,dflt_value FROM pragma_table_info('facebook_image_posts') ORDER BY cid");
  const articles=select("SELECT name FROM pragma_table_info('managed_articles')").map(r=>r.name);
  fail(["id","article_id","scheduled_at","approval_status","deleted_at"].every(name=>posts.some(r=>r.name===name))&&
    ["id","slug","portal_section","published_at","status"].every(name=>articles.includes(name)),"PREREQUISITE");
  const publisher=select("SELECT enabled FROM facebook_image_publisher_settings WHERE id=1")[0];
  fail(publisher&&(publisher.enabled===0||publisher.enabled===1),"PUBLISHER_CONFIG");
  const column=posts.find(x=>x.name==="article_publication_required");
  const actual=select("SELECT name,sql FROM sqlite_master WHERE "+triggerCondition+" ORDER BY name");
  const expected=expectedObjects();
  fail(column?actual.length===expected.length:actual.length===0,"PARTIAL_SCHEMA");
  if(column){
    fail(column.type==="INTEGER"&&column.required===1&&String(column.dflt_value)==="0","COLUMN_MISMATCH");
    for(let i=0;i<expected.length;i++)fail(actual[i].name===expected[i].name&&normalize(actual[i].sql)===normalize(expected[i].sql),"TRIGGER_MISMATCH");
    fail(select("SELECT COUNT(*) AS n FROM facebook_image_posts WHERE article_id IS NOT NULL AND article_publication_required<>1")[0]?.n===0,"MISSING_DEPENDENCY");
  }
  const inFlight=select("SELECT COUNT(*) AS n FROM facebook_image_publish_attempts WHERE state='SENDING'")[0]?.n;
  fail(typeof inFlight==="number","ATTEMPT_CHECK");
  const ledger=select("SELECT name FROM d1_migrations ORDER BY id").map(x=>x.name);
  fail(!ledger.some(x=>x.startsWith("0194_")&&x!=="0194_facebook_article_publication_dependency.sql"),"LEDGER_CONFLICT");
  fail(column||!ledger.includes("0194_facebook_article_publication_dependency.sql"),"LEDGER_WITHOUT_SCHEMA");
  return {installed:Boolean(column),stopped:publisher.enabled===0,inFlight,journalDigest:sha(ledger)};
}
function findBookmark(x){if(!x||typeof x!=="object")return null;if(typeof x.bookmark==="string"&&x.bookmark)return x.bookmark;for(const value of Object.values(x)){const b=findBookmark(value);if(b)return b;}return null;}
function report(state,error=null){
  mkdirSync(DIR,{recursive:true});
  const result={state,mode:MODE,commit:process.env.GITHUB_SHA,db:NAME,writeAttempted,before,after,bookmark,error,ledgerWritten:false,editorialContentUpdated:false};
  writeFileSync(resolve(DIR,"report.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({state,mode:MODE,installedBefore:before?.installed,installedAfter:after?.installed,writeAttempted,error}));
}
try{
  authorize();before=inspect();
  if(MODE==="audit"){report("AUDIT");}
  else if(before.installed){after=before;report("ALREADY_INSTALLED");}
  else{
    fail(before.stopped&&before.inFlight===0,"STOP_AND_WAIT_FOR_IN_FLIGHT");
    bookmark=findBookmark(wrangler(["d1","time-travel","info",NAME,"--config",CONFIG,"--json"]));fail(bookmark,"RECOVERY_BOOKMARK");
    const fresh=inspect();fail(!fresh.installed&&fresh.stopped&&fresh.inFlight===0&&fresh.journalDigest===before.journalDigest,"CONCURRENT_CHANGE");
    writeAttempted=true;
    const result=wrangler(["d1","execute",NAME,"--remote","--config",CONFIG,"--file",FILE,"--yes","--json"]);
    const blocks=Array.isArray(result)?result:[result];fail(blocks.length&&blocks.every(x=>x.success!==false),"APPLY_FAILED");
    after=inspect();fail(after.installed&&after.journalDigest===before.journalDigest,"POSTFLIGHT_SCHEMA_OR_LEDGER");
    fail(after.stopped&&after.inFlight===0,"PUBLISHER_STATE_CHANGED");
    report("POSTFLIGHT");
  }
}catch(e){if(writeAttempted&&!after){try{after=inspect();}catch{}}
  const error=e instanceof Error?e.message:"FACEBOOK_DEPENDENCY_0194_UNKNOWN";try{report("FAILED",error);}catch{}process.exitCode=1;
}
