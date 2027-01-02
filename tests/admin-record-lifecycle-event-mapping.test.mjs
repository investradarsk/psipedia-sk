import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Execute the production mapping resolver in isolation, not a rewrite.
const source=readFileSync(fileURLToPath(new URL("../lib/admin-record-lifecycle.ts",import.meta.url)),"utf8");
const start=source.indexOf("async function mappedTargets(");
const end=source.indexOf("\nasync function tombstone(",start);
assert.ok(start>=0 && end>start);
const helpers=[
  source.slice(source.indexOf("const NOTION_UUID="),source.indexOf("\n",source.indexOf("const NOTION_UUID="))),
  source.slice(source.indexOf("function notionPageIdVariants("),source.indexOf("\nexport async function lifecycleSchemaReady(")),
  source.slice(source.indexOf("function notionText("),source.indexOf("\nasync function requireOwnedNotionPage(")),
  source.slice(source.indexOf("export async function notionPageIsTombstoned("),source.indexOf("\n/** A remote deletion",source.indexOf("export async function notionPageIsTombstoned("))),
  readFileSync(fileURLToPath(new URL("../lib/notion-sync-page-ownership.ts",import.meta.url)),"utf8"),
].join("\n");
const compiled=ts.transpileModule(helpers+"\n"+source.slice(start,end)+"\nexports.mappedTargets=mappedTargets;",{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
let notionQuery=async()=>{throw Error("unexpected Notion request")};
const exported={};
runInNewContext(compiled,{
  exports:exported, Map, Promise, encodeURIComponent,
  notionRequest:(...args)=>notionQuery(...args),
  clean:(value)=>value==null?"":String(value).trim(),
  sameId:(a,b)=>a.replaceAll("-","").toLowerCase()===b.replaceAll("-","").toLowerCase(),
},{timeout:1200});
const mappedTargets=exported.mappedTargets;
const plainTargets=(targets)=>Array.from(targets,item=>({pageId:item.pageId,sourceId:item.sourceId}));
const pageId="1234567890abcdef1234567890abcdef";
const sourceId="0123456789abcdef0123456789abcdef";
test("profile removal has no remote targets even without a D1 mapping schema",async()=>{
  for(const kind of ["directory","events","help","breeds","adoptions","lost-found","organizations","eshops"]){
    const db={prepare(){throw Error("profile removal must not query a Notion mapping");}};
    assert.deepEqual(plainTargets(await mappedTargets(db,{},kind,15)),[]);
  }
});
test("article lifecycle retains the actual Notion mapping and first-copy guard",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try{
    sqlite.exec("CREATE TABLE article_notion_sync (article_id INTEGER,notion_page_id TEXT)");
    const db={prepare(sql){let params=[];return {bind(...values){params=values;return this;},async first(){return sqlite.prepare(sql).get(...params)??null;}};}};
    assert.deepEqual(plainTargets(await mappedTargets(db,{NOTION_ARTICLES_DATA_SOURCE_ID:sourceId},"articles",15)),[]);
    sqlite.prepare("INSERT INTO article_notion_sync VALUES(15,?)").run(pageId);
    assert.deepEqual(plainTargets(await mappedTargets(db,{NOTION_ARTICLES_DATA_SOURCE_ID:sourceId},"articles",15)),[{pageId,sourceId}]);
    sqlite.prepare("UPDATE article_notion_sync SET notion_page_id=? WHERE article_id=15").run("first-copy:15");
    await assert.rejects(mappedTargets(db,{NOTION_ARTICLES_DATA_SOURCE_ID:sourceId},"articles",15),/NOTION_ARTICLE_FIRST_COPY_PENDING/);
  }finally{sqlite.close();}
});


const slug="canicross-so-psom-test";
const property=value=>({type:"rich_text",rich_text:[{plain_text:value}]});
function remotePage(overrides={}){
  return {id:pageId,parent:{type:"data_source_id",data_source_id:sourceId},archived:false,in_trash:false,
    properties:{"Psipedia ID":property("15"),Slug:property(slug)},...overrides};
}
function pendingFixture(){
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE article_notion_sync (article_id INTEGER,notion_page_id TEXT);
    INSERT INTO article_notion_sync VALUES(15,'first-copy:15');
    CREATE TABLE admin_record_tombstones (notion_page_id TEXT, notion_targets_json TEXT);`);
  const db={prepare(sql){let params=[];return {bind(...values){params=values;return this;},async first(){return sqlite.prepare(sql).get(...params)??null;}};}};
  return {sqlite,db,resolve:()=>mappedTargets(db,{NOTION_ARTICLES_DATA_SOURCE_ID:sourceId},"articles",15,slug)};
}
test("deletion preview resolves one exact first-copy page without writing or creating anything",async()=>{
  const f=pendingFixture();
  try{
    const calls=[];
    notionQuery=async(_bindings,path,options)=>{calls.push({path,options});return {has_more:false,results:[remotePage()]};};
    assert.deepEqual(plainTargets(await f.resolve()),[{pageId,sourceId}]);
    assert.equal(calls.length,1);
    assert.equal(calls[0].path,"/data_sources/"+sourceId+"/query");
    assert.deepEqual(JSON.parse(calls[0].options.body),{filter:{or:[{property:"Psipedia ID",rich_text:{equals:"15"}},{property:"Slug",rich_text:{equals:slug}}]},page_size:3});
    assert.equal(f.sqlite.prepare("SELECT notion_page_id FROM article_notion_sync WHERE article_id=15").get().notion_page_id,"first-copy:15");
    assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM admin_record_tombstones").get().n,0);
  }finally{f.sqlite.close();}
});
test("first-copy recovery stops on missing, incomplete, duplicate, foreign or mismatched results",async()=>{
  const f=pendingFixture();
  try{
    for(const [response,error] of [
      [{has_more:false,results:[]},/NOTION_ARTICLE_FIRST_COPY_PENDING/],
      [{has_more:true,results:[remotePage()]},/NOTION_MAPPING_AMBIGUOUS/],
      [{has_more:false,results:[remotePage(),remotePage()]},/NOTION_MAPPING_AMBIGUOUS/],
      [{results:[remotePage()]},/NOTION_MAPPING_AMBIGUOUS/],
      [{has_more:false,results:[remotePage({id:"first-copy:15"})]},/NOTION_MAPPING_INVALID/],
      [{has_more:false,results:[remotePage({parent:{type:"data_source_id",data_source_id:pageId}})]},/NOTION_MAPPING_INVALID/],
      [{has_more:false,results:[remotePage({in_trash:true})]},/NOTION_MAPPING_INVALID/],
      [{has_more:false,results:[remotePage({properties:{"Psipedia ID":property("16"),Slug:property(slug)}})]},/NOTION_MAPPING_INVALID/],
      [{has_more:false,results:[remotePage({properties:{"Psipedia ID":property("15"),Slug:property("other")}})]},/NOTION_MAPPING_INVALID/],
    ]){notionQuery=async()=>response;await assert.rejects(f.resolve(),error);}
    notionQuery=async()=>({has_more:false,results:[remotePage()]});
    f.sqlite.prepare("INSERT INTO article_notion_sync VALUES(16,?)").run(pageId);
    await assert.rejects(f.resolve(),/NOTION_MAPPING_AMBIGUOUS/);
    f.sqlite.exec("DELETE FROM article_notion_sync WHERE article_id=16");
    f.sqlite.prepare("INSERT INTO admin_record_tombstones VALUES (?,?)").run(pageId,"[]");
    await assert.rejects(f.resolve(),/NOTION_MAPPING_AMBIGUOUS/);
  }finally{f.sqlite.close();}
});
