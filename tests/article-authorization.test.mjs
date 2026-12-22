import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, webcrypto } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const fixture = () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE managed_articles(id INTEGER PRIMARY KEY, updated_at TEXT NOT NULL, status TEXT NOT NULL)");
  sql.exec(read("drizzle/0191_article_authorizations.sql"));
  sql.prepare("INSERT INTO managed_articles VALUES(?,?,?)").run(42,"v1","draft");
  const adapter = {
    prepare(query) { return {bind(...args) {return {
      query,args,
      async first(){return sql.prepare(query).get(...args)??null;},
      async all(){return {success:true,results:sql.prepare(query).all(...args)};},
      async run(){return {success:true,meta:sql.prepare(query).run(...args)};}
    };}};},
    async batch(statements){
      sql.exec("BEGIN");
      try {const result=statements.map(({query,args})=>({success:true,meta:sql.prepare(query).run(...args)}));sql.exec("COMMIT");return result;}
      catch(e){sql.exec("ROLLBACK");throw e;}
    }
  };
  const getManagedArticleById=async id=>{
    const row=sql.prepare("SELECT * FROM managed_articles WHERE id=?").get(id);
    return row?{id:row.id,status:row.status,updatedAt:row.updated_at,title:"Test rozhovor",excerpt:"Úvod",
      blocks:[{type:"text",id:"one",content:"Odpoveď"}],takeaway:"",sections:[],sources:[],createdBy:"private@example.invalid",updatedBy:"private@example.invalid"}:null;
  };
  const code=ts.transpileModule(read("lib/article-authorization.ts"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const exports={};
  runInNewContext(code,{exports,crypto:webcrypto,TextEncoder,Uint8Array,Date,require(name){
    if(name==="cloudflare:workers")return {env:{DB:adapter}};
    if(name==="@/lib/article-store")return {getManagedArticleById};
    if(name==="@/lib/article-blocks")return {legacyArticleBlocks:()=>[]};
    throw Error("Unexpected module: "+name);
  }});
  return {sql,store:exports};
};
const tokenFrom = value => new URL(value.url).hash.slice(1);
test("capability is 256-bit, hash-only, private projection and one decision without publication", async()=>{
  const {sql,store}=fixture();
  try{
    const created=await store.createArticleAuthorization(42),token=tokenFrom(created);
    assert.match(token,/^[a-f0-9]{64}$/);
    const row=sql.prepare("SELECT * FROM article_authorizations").get();
    assert.equal(row.token_hash,createHash("sha256").update(token).digest("hex"));
    assert.notEqual(row.token_hash,token);
    assert.equal(new URL(created.url).pathname,"/autorizacia");
    assert.equal(new URL(created.url).search,"");
    assert.equal(await store.readArticleAuthorization("0".repeat(64)),null);
    const preview=await store.readArticleAuthorization(token);
    assert.equal(preview.article.title,"Test rozhovor");
    assert.ok(!JSON.stringify(preview).includes("private@example.invalid"));
    assert.equal(await store.respondToArticleAuthorization(token,"approved","OK"),true);
    assert.equal(await store.respondToArticleAuthorization(token,"changes_requested","No"),false);
    const receipts=await store.listArticleAuthorizations(42);
    assert.equal(receipts[0].status,"approved");assert.equal(receipts[0].feedback,"OK");
    assert.equal(sql.prepare("SELECT status FROM managed_articles WHERE id=42").get().status,"draft");
  }finally{sql.close();}
});
test("rotation, revocation, expired tokens and stale version fail closed",async()=>{
  const {sql,store}=fixture();
  try {
    const first=tokenFrom(await store.createArticleAuthorization(42));
    const second=tokenFrom(await store.createArticleAuthorization(42));
    assert.notEqual(first,second);
    assert.equal(await store.readArticleAuthorization(first),null);
    assert.equal(await store.respondToArticleAuthorization(first,"approved",""),false);
    const current=(await store.listArticleAuthorizations(42))[0];
    assert.equal(await store.revokeArticleAuthorization(999,current.id),false);
    assert.equal(await store.revokeArticleAuthorization(42,current.id),true);
    assert.equal(await store.readArticleAuthorization(second),null);
    const expired=tokenFrom(await store.createArticleAuthorization(42));
    sql.exec("UPDATE article_authorizations SET expires_at='2000-01-01' WHERE status='pending'");
    assert.equal(await store.readArticleAuthorization(expired),null);
    assert.equal(await store.respondToArticleAuthorization(expired,"approved",""),false);
    const stale=tokenFrom(await store.createArticleAuthorization(42));
    sql.exec("UPDATE managed_articles SET updated_at='v2' WHERE id=42");
    assert.equal(await store.readArticleAuthorization(stale),null);
    assert.equal(await store.respondToArticleAuthorization(stale,"approved",""),false);
    assert.equal((await store.listArticleAuthorizations(42))[0].status,"stale");
    sql.exec("UPDATE managed_articles SET status='published' WHERE id=42");
    assert.equal(await store.createArticleAuthorization(42),null);
    sql.exec("DELETE FROM managed_articles WHERE id=42");
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM article_authorizations").get().n,0);
  }finally{sql.close();}
});
test("privacy and admin mutation boundaries are connected to the existing site",()=>{
  assert.match(read("app/api/admin/articles/[id]/authorization/route.ts"),/requireAdminMutation\(request,\{strictProvenance:true\}\)/);
  assert.match(read("app/api/article-authorization/route.ts"),/request\.headers\.get\("origin"\)/);
  assert.match(read("app/api/article-authorization/route.ts"),/bytes > 32000/);
  assert.match(read("worker/index.ts"),/pathname === "\/autorizacia" \|\| pathname\.startsWith\("\/autorizacia\/"\)/);
  assert.match(read("lib/site-analytics-public.ts"),/"autorizacia"/);
  assert.match(read("components/cookie-consent.tsx"),/pathname === "\/autorizacia"/);
  assert.match(read("components/programmatic-ad-loader.tsx"),/pathname === "\/autorizacia"/);
  assert.match(read("lib/affiliate-banner-rotation.ts"),/"\/autorizacia"/);
  assert.match(read("app/admin/clanky/[id]/page.tsx"),/<AdminArticleAuthorization articleId=/);
  assert.match(read("components/article-authorization-view.tsx"),/<ArticleBlocks blocks=/);
});

test("authorization guidance refers to unsaved changes rather than draft status",()=>{
  const panel = read("components/admin-article-authorization.tsx");
  assert.doesNotMatch(panel, /Najprv ulož koncept/);
  assert.match(panel, /poslednú uloženú verziu na 14 dní\. Ak máš neuložené zmeny,/);
});
