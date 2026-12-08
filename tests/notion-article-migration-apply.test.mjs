import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {articleSeoFromNotion} from "../lib/notion-article-seo-properties.ts";
import {planArticleMigrationText as plan,applyArticleMigrationText as apply} from "../scripts/notion-article-migration-apply.mjs";
const pageId="1164041d-160c-0daf-cba0-000000000002", source="ae042534-c878-427e-bc76-ef587a8c61cf";
const req={id:1,pageId,fields:["excerpt","seoTitle","ogTitle"]};
const old="2026-12-08T19:00:00.000Z";
const current="2026-12-08T20:00:00.000Z";
const rich=s=>({type:"rich_text",rich_text:s===null?[]:[{type:"text",plain_text:s,text:{content:s}}]});
function fixture(){
 const db=new DatabaseSync(":memory:"); let writes=0, hook=()=>{};
 db.exec(`CREATE TABLE managed_articles(id INTEGER PRIMARY KEY, slug,updated_at,updated_by, status,published_at,title,
   portal_section,portal_subpage,image_url,image_key,noindex,canonical_url,excerpt,seo_title,meta_description,
   focus_keyword,og_title,og_description,blocks_json);
 CREATE TABLE article_notion_sync(notion_page_id TEXT PRIMARY KEY, article_id UNIQUE, updated_at,last_synced_at,notion_last_edited_time,content_hash);
 CREATE TABLE admin_record_tombstones(kind,record_id);
 CREATE TABLE article_notion_editorial_outbox(article_id,notion_page_id);
 CREATE TABLE notion_webhook_inbox(page_id,status);
 INSERT INTO managed_articles VALUES(1,'sample','${old}','editor','published','${old}','unchanged',
    'clanky','','img','key',0,'https://psipedia.sk/clanky/sample','old perex','old title','keep meta','keep focus','old OG','keep OG','["untouched"]');
 INSERT INTO article_notion_sync VALUES('${pageId}',1,'${old}','${old}','${old}','old-hash');`);
 const p={object:"page",id:pageId,archived:false,in_trash:false,last_edited_time:current,
  parent:{type:"data_source_id",data_source_id:source},
  properties:{"Psipedia ID":rich("1"),Slug:rich("sample"),Stav:{type:"select",select:{name:"Publikované"}},
   Perex:rich("  fresh perex  "), "SEO title":rich("fresh SEO title"), "OG title":rich(null)}};
 const ports={convertSeo:articleSeoFromNotion,readD1:async(sql,bind)=>db.prepare(sql).all(...bind),
  readNotionPage:async()=>structuredClone(p),
  queryNotionByPsipediaId:async(sourceId,id)=>{assert.equal(sourceId,source);assert.equal(id,"1");return {object:"list",has_more:false,next_cursor:null,results:[structuredClone(p)]};},
  writeD1:async(sql,bind)=>{writes++;await hook("before");const ret=db.prepare(sql).all(...bind);await hook("after");return ret;}};
 return {db,p,ports,hook:x=>{hook=x;},writes:()=>writes,row:()=>db.prepare("SELECT * FROM managed_articles").get()};
}
test("real SQLite CAS with canonical SEO provider changes only confirmed values, including explicit clear",async()=>{
 const x=fixture(); const prior=x.row();
 const p=await plan(req,x.ports);
 assert.deepEqual(p.fields,["excerpt","ogTitle","seoTitle"]);
 assert.doesNotMatch(JSON.stringify(p),/fresh perex|old OG/);
 assert.deepEqual(await apply(req,p.digest,x.ports),{outcome:"verified",verified:3});
 const post=x.row();
 assert.equal(post.excerpt,"fresh perex"); assert.equal(post.seo_title,"fresh SEO title");assert.equal(post.og_title,"");
 for(const k of Object.keys(prior))if(!["excerpt","og_title","seo_title","updated_at","updated_by"].includes(k))assert.equal(post[k],prior[k],k);
 assert.match(x.db.prepare("SELECT content_hash FROM article_notion_sync").get().content_hash,/^old-hash$/);
 assert.equal(x.writes(),1);
});
test("missing and partial Notion properties stay unknown, never clear",async()=>{
 for(const bad of [undefined,{...rich(null),has_more:true},rich("a".repeat(181))]){
  const x=fixture();x.p.properties["SEO title"]=bad;
  await assert.rejects(plan(req,x.ports),/FIELD_UNVERIFIED/);
  assert.equal(x.writes(),0);
 }
});
test("new source revisions do not consume an old plan digest",async()=>{
 const x=fixture();let p=await plan(req,x.ports);
 x.p.last_edited_time="2026-12-08T20:01:00Z";
 await assert.rejects(apply(req,p.digest,x.ports),/PLAN_CHANGED/);
 assert.equal(x.writes(),0);
});
test("atomic UPDATE rejects concurrent local revision, queue, registry and tombstone changes",async()=>{
 for(const sql of [
  "UPDATE managed_articles SET updated_at='2026-12-08T20:02:00Z'",
  "UPDATE article_notion_sync SET content_hash='later'",
  `INSERT INTO notion_webhook_inbox VALUES('${pageId}','PENDING')`,
  `INSERT INTO article_notion_editorial_outbox VALUES(1,'${pageId}')`,
  "INSERT INTO admin_record_tombstones VALUES('articles',1)",
  "UPDATE managed_articles SET image_url='race'",
 ]){
  const x=fixture();const p=await plan(req,x.ports);
  x.hook(phase=>{if(phase==="before")x.db.exec(sql);});
  await assert.rejects(apply(req,p.digest,x.ports),/CAS_REJECTED/);
  assert.equal(x.row().excerpt,"old perex");
 }
});
test("same revision/different source projection immediately before write stops",async()=>{
 const x=fixture();const p=await plan(req,x.ports);let calls=0;
 x.ports.readNotionPage=async()=>{if(++calls===2)x.p.properties.Perex=rich("newer");return structuredClone(x.p);};
 await assert.rejects(apply(req,p.digest,x.ports),/SOURCE_CHANGED_BEFORE_WRITE/);
 assert.equal(x.writes(),0);
});
test("ambiguous response or later edit after commit is not automatically retried",async()=>{
 for(const uncertainty of ["response","later-edit"]){
  const x=fixture();const p=await plan(req,x.ports);
  x.hook(phase=>{if(phase!=="after")return;if(uncertainty==="response")throw Error("transport timeout");
    x.p.properties.Perex=rich("later Notion edit");});
  await assert.rejects(apply(req,p.digest,x.ports),/UN(VERIFIED|KNOWN)_STOP/);
  assert.equal(x.writes(),1);
 }
});
test("duplicate source ownership, out-of-scope publication, and withdrawn drafts fail closed",async()=>{
 const x=fixture();
 await assert.rejects(plan({...req,fields:["status"]},x.ports),/REQUEST_INVALID/);
 const single=x.ports.queryNotionByPsipediaId;
 x.ports.queryNotionByPsipediaId=async(...args)=>{const a=await single(...args);a.results.push(a.results[0]);return a;};
 await assert.rejects(plan(req,x.ports),/IDENTITY_UNVERIFIED/);
 x.ports.queryNotionByPsipediaId=single;
 x.db.exec("UPDATE managed_articles SET status='draft'");
 x.p.properties.Stav.select.name="Draft";
 await assert.rejects(plan(req,x.ports),/LIFECYCLE_NOT_APPROVED/);
});
test("approved published Perex clear follows canonical Notion same-status editorial exception",async()=>{
 const x=fixture();x.p.properties.Perex=rich(null);
 const only={...req,fields:["excerpt"]};
 const p=await plan(only,x.ports);
 const old=x.row();
 assert.deepEqual(await apply(only,p.digest,x.ports),{outcome:"verified",verified:1});
 assert.equal(x.row().excerpt,"");
 for(const c of ["status","published_at","slug","title","portal_section","image_url","image_key","noindex","canonical_url","blocks_json"])
  assert.equal(x.row()[c],old[c],c);
 // A previously empty published Perex can be migrated without a republish.
 const again=await plan(only,x.ports);
 assert.deepEqual(await apply(only,again.digest,x.ports),{outcome:"unchanged",verified:0});
 assert.equal(x.writes(),1);
});
test("D1/Notion binding uses only exact reads and the one guarded article UPDATE",async()=>{
 const {bindArticleMigrationText}=await import("../scripts/notion-article-migration-apply.mjs");
 const x=fixture();const http=[],writes=[];
 const adapter=bindArticleMigrationText({
  database:{prepare:sql=>({bind:(...args)=>({all:async()=>{
     if(sql.startsWith("UPDATE"))writes.push(sql);
     return {success:true,results:x.db.prepare(sql).all(...args)};
  }})})},
  requestNotion:async(path,req)=>{
   http.push({path,req});
   if(path.startsWith("/pages/"))return x.ports.readNotionPage(pageId);
   if(path.startsWith("/data_sources/"))return x.ports.queryNotionByPsipediaId(source,"1");
   assert.fail("unexpected route");
  },
 });
 const p=await adapter.plan(req);
 assert.deepEqual(await adapter.apply(req,p.digest),{outcome:"verified",verified:3});
 assert.equal(writes.length,1);
 assert.ok(http.every(({path,req})=>
  (path === "/pages/"+pageId&&req.method==="GET")||
  (path === "/data_sources/"+source+"/query"&&req.method==="POST"&&req.body.page_size===2&&req.body.filter.rich_text.equals==="1")));
});
test("missing-only mode fills exact blanks, skips other existing values and explicit source clears",async()=>{
 const x=fixture();x.db.exec("UPDATE managed_articles SET excerpt=''");
 const op={...req,fillsOnly:true};
 const p=await plan(op,x.ports);
 assert.deepEqual(p.fields,["excerpt"]);
 assert.deepEqual(await apply(op,p.digest,x.ports),{outcome:"verified",verified:1});
 assert.equal(x.row().excerpt,"fresh perex");
 assert.equal(x.row().seo_title,"old title");
 assert.equal(x.row().og_title,"old OG");
 x.db.exec("UPDATE managed_articles SET status='draft'");
 await assert.rejects(plan(op,x.ports),/D1_IDENTITY_OR_QUEUE_UNVERIFIED/);
});
