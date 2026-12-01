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
const compiled=ts.transpileModule(source.slice(start,end)+"\nexports.mappedTargets=mappedTargets;",{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
const exported={};
runInNewContext(compiled,{
  exports:exported, Map, Promise,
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
