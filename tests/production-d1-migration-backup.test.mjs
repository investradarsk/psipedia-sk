import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {checkedDownloadUrl,collectBackup,verifyInput} from "../scripts/production-d1-migration-backup.mjs";

const account="1".repeat(32);
const db="11111111-2222-3333-4444-555555555555", name="psipedia-sk-db";
const bookmark="00000001-00000002-00004e2f-0a83ea2fceebc654de0640c422be4653";
const exportBookmark="00000001-00000002-00004e30-0a83ea2fceebc654de0640c422be4653";
const config={account_id:account,d1:{database_name:name,database_id:db,binding:"DB"}};
const env={GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_REPOSITORY:"investradarsk/psipedia-sk",
  BACKUP_RECIPIENT:"age1"+"x".repeat(58),CLOUDFLARE_API_TOKEN:"fake"};
const meta={name,uuid:db,version:"production"};
const api=result=>Response.json({success:true,result});
const fixture=opts=>({mode:"bookmark",db,account,token:"fake",now:()=>"2026-12-08T19:00:00Z",...opts});

test("uses main, exact configured database binding, constrained recipient and explicit export confirmation",()=>{
  assert.equal(verifyInput({config,env}).mode,"bookmark");
  assert.throws(()=>verifyInput({config,env:{...env,GITHUB_REF:"refs/heads/topic"}}),/MANUAL_PRODUCTION_MAIN_ONLY/);
  assert.throws(()=>verifyInput({config:{...config,d1:{...config.d1,database_name:"other"}},env}),/UNEXPECTED_D1_CONFIG/);
  assert.throws(()=>verifyInput({config,env:{...env,BACKUP_RECIPIENT:"AGE-SECRET-KEY-..."}}),/INVALID_AGE_RECIPIENT/);
  assert.throws(()=>verifyInput({config,env:{...env,BACKUP_MODE:"export"}}),/EXPORT_MAINTENANCE_WINDOW_REQUIRED/);
  assert.equal(verifyInput({config,env:{...env,BACKUP_MODE:"export",BACKUP_MAINTENANCE_CONFIRMED:"true"}}).mode,"export");
});

test("bookmark is a verified two-GET Time Travel backup with no SQL operations",async()=>{
  const seen=[];
  const backup=await collectBackup(fixture({request:async(url,options)=>{
    seen.push([new URL(url).pathname,options.method,options.headers.authorization]);
    return api(seen.length===1?meta:{bookmark});
  }}));
  assert.deepEqual(seen,[
    [`/client/v4/accounts/${account}/d1/database/${db}`,"GET","Bearer fake"],
    [`/client/v4/accounts/${account}/d1/database/${db}/time_travel/bookmark`,"GET","Bearer fake"],
  ]);
  assert.equal(backup.manifest.bookmark,bookmark);
  assert.equal(backup.body,undefined);
});

test("unmatched identity and malformed restore point abort",async()=>{
  await assert.rejects(collectBackup(fixture({request:async()=>api({...meta,uuid:"other"})})),/D1_IDENTITY/);
  let n=0;
  await assert.rejects(collectBackup(fixture({request:async()=>api(++n===1?meta:{bookmark:"short"})})),/D1_BOOKMARK_UNVERIFIED/);
});

test("export requests entire importable SQL and polls the same bookmark; sends no token to signed URL",async()=>{
  const signed="https://test.r2.cloudflarestorage.com/dump.sql?X-Amz-Signature=synthetic";
  const seen=[];
  const backup=await collectBackup(fixture({mode:"export",sleep:async()=>{},request:async(url,options)=>{
    seen.push([String(url),options]);
    if(seen.length===1)return api(meta);
    if(seen.length===2)return api({bookmark});
    if(seen.length===3)return api({at_bookmark:exportBookmark});
    if(seen.length===4)return api({at_bookmark:exportBookmark,status:"complete",result:{signed_url:signed}});
    return new Response("CREATE TABLE example(x);");
  }}));
  assert.equal(seen.length,5);
  assert.deepEqual(JSON.parse(seen[2][1].body),{output_format:"polling",
    dump_options:{compatibility:"d1",no_data:false,no_schema:false,tables:[]}});
  assert.deepEqual(JSON.parse(seen[3][1].body),{output_format:"polling",current_bookmark:exportBookmark});
  assert.equal(seen[4][0],signed);
  assert.equal(seen[4][1].headers,undefined);
  assert.equal(seen[4][1].redirect,"error");
  assert.equal(backup.manifest.exportBookmark,exportBookmark);
  assert.equal(await new Response(backup.body).text(),"CREATE TABLE example(x);");
});

test("unsafe URL never leaves the trusted download path and API failures do not echo private messages",async()=>{
  for(const u of ["https://evil.example","https://r2.cloudflarestorage.com.evil.example","http://test.r2.cloudflarestorage.com",
    "https://foo@test.r2.cloudflarestorage.com","https://test.r2.cloudflarestorage.com:8443"]){
    assert.throws(()=>checkedDownloadUrl(u),/INVALID_EXPORT_DOWNLOAD/);
  }
  await assert.rejects(collectBackup(fixture({request:async()=>Response.json({success:false,errors:[{message:"DO NOT LOG"}]},{status:403})})),
    e=>e.message==="D1_API_REJECTED");
});

test("workflow requires the protected production environment and gates uploaded paths to encrypted files",async()=>{
  const y=await readFile(new URL("../.github/workflows/psipedia-d1-migration-backup.yml",import.meta.url),"utf8");
  assert.match(y,/github\.ref == 'refs\/heads\/main'/);
  assert.match(y,/environment: production/);
  assert.match(y,/group: psipedia-notion-one-time-content-import/);
  assert.match(y,/sha256sum --strict --check SHA256SUMS/);
  assert.match(y,/d1-migration-backup-artifact\/\*\.age/);
  assert.doesNotMatch(y,/path:\s*d1-migration-backup-artifact\/?\s*$/m);
});

test("protected main push consumes only the exact short-lived request and cannot export", async () => {
  const {readFile}=await import("node:fs/promises");
  const bytes=await readFile(new URL("../.github/operations/psipedia-d1-recovery-point-20261208.json",import.meta.url));
  const push={...env,GITHUB_EVENT_NAME:"push",BACKUP_MODE:"export",BACKUP_MAINTENANCE_CONFIRMED:"true"};
  const expected=verifyInput({config,env:push,pushRequestBytes:bytes,now:Date.parse("2026-12-08T20:20:00Z")});
  assert.equal(expected.mode,"bookmark");
  assert.throws(()=>verifyInput({config,env:push,pushRequestBytes:Buffer.concat([bytes,Buffer.from(" ")]),now:Date.parse("2026-12-08T20:20:00Z")}),/UNVERIFIED_PUSH_REQUEST/);
  assert.throws(()=>verifyInput({config,env:push,pushRequestBytes:bytes,now:Date.parse("2026-12-09T02:00:00Z")}),/PUSH_REQUEST_EXPIRED/);
  assert.throws(()=>verifyInput({config,env:{...push,GITHUB_REF:"refs/heads/other"},pushRequestBytes:bytes}),/MANUAL_PRODUCTION_MAIN_ONLY/);
});
