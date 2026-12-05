import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { env } from "cloudflare:workers";
import { getReviewedAdoptionManifest } from "./fixtures/adoption-sql-migration-fixture.mjs";
import { geminiAutomationCatalog } from "../lib/gemini-automation-catalog.ts";
import { createGeminiDirectDraft } from "../lib/gemini-direct-write.ts";
import { loadGeminiDirectContext } from "../lib/gemini-direct-context.ts";
import { listGeminiCanonicalConcepts, countGeminiCanonicalConcepts } from "../lib/gemini-canonical-concepts.ts";
import { geminiDirectAgenda, countGeminiDirectDrafts, isGeminiDirectOrigin } from "../lib/gemini-direct-origin.ts";

// Same historical adoption prerequisite as scripts/validate-clean-d1.mjs.
// No production binding, credentials or remote calls.
function bootstrapAdoptions(sqlite) {
  const manifest=getReviewedAdoptionManifest();
  const columns="slug,title,category,status,excerpt,description,organization,dog_name,breed,city,region,action_label,action_url,contact_note,image_url,verified,urgent,resolved,seo_json,created_at,updated_at,published_at,created_by,updated_by";
  const add=sqlite.prepare("INSERT INTO help_cases("+columns+") VALUES ("+columns.split(",").map(()=>"?").join(",")+")");
  const remove=sqlite.prepare("DELETE FROM help_cases WHERE category='adopcia' AND slug=?");
  const now="2026-09-13T00:00:00.000Z";
  for(const row of manifest.ready){
    remove.run(row.slug);
    add.run(row.slug,row.title,"adopcia","published",row.excerpt,row.description??"",row.organization,row.dogName??"",row.breed??"",row.city,row.region,"Adoptovať",row.actionUrl,row.contactNote??"",row.imageUrl,1,0,0,"{}",now,now,now,"clean-d1-validation:legacy-fixture","clean-d1-validation:legacy-fixture");
  }
}
function fixture() {
  const sqlite=new DatabaseSync(":memory:");
  for(const name of readdirSync("drizzle").filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort()){
    if(name==="0038_adoption_staging_data.sql")bootstrapAdoptions(sqlite);
    try { sqlite.exec(readFileSync("drizzle/"+name,"utf8")); }
    catch(error){throw new Error("Local migration "+name+": "+error.message,{cause:error});}
  }
  // The production Directory canonical completion was applied separately from the generic ledger.
  sqlite.exec(readFileSync("db/isolated/directory_admin_sql_completion.sql","utf8"));
  const db={
    prepare(sql){
      const stmt=sqlite.prepare(sql);
      const bound=args=>({
        bind(...values){return bound(values);},
        async first(column){const row=stmt.get(...args)??null;return column&&row?row[column]:row;},
        async all(){return {success:true,results:stmt.all(...args),meta:{changes:0}};},
        async run(){
          const before=sqlite.prepare("SELECT total_changes() n").get().n;
          const results=stmt.columns().length?stmt.all(...args):(stmt.run(...args),[]);
          const meta=sqlite.prepare("SELECT last_insert_rowid() id,total_changes() n").get();
          return {success:true,results,meta:{changes:meta.n-before,last_row_id:Number(meta.id)}};
        }
      });
      return bound([]);
    },
    async batch(statements){
      sqlite.exec("BEGIN");try{
        const results=[];
        for(const statement of statements)results.push(await statement.run());
        sqlite.exec("COMMIT");return results;
      }catch(error){sqlite.exec("ROLLBACK");throw error;}
    }
  };
  return {sqlite,db};
}
test("22 category native drafts, existing-record index and Admin overview on isolated canonical schema",async()=>{
  const {sqlite,db}=fixture();
  const savedFetch=globalThis.fetch;
  globalThis.fetch=async()=>{throw Error("OFFLINE_NETWORK_FORBIDDEN")};
  // Synthetic test-only key; no personal contact data is supplied.
  env.DB=db;
  env.PII_ENCRYPTION_KEY=Buffer.alloc(32,7).toString("base64");
  env.PII_HASH_KEY=Buffer.alloc(32,8).toString("base64");
  try{
    const before=await countGeminiCanonicalConcepts(db);
    for(const [index,item] of geminiAutomationCatalog.entries()){
      const job=900000+index;
      const name="Offline Gemini "+index;
      const raw={name,title:name,dogName:name,status:"published",id:123456,slug:"injected",
        ...(item.section==="directory"?{city:"Nitra"}:{}),
        ...(item.subcategory==="stratene-a-najdene"?{type:"LOST"}:{})};
      const draft=await createGeminiDirectDraft(db,item.stableKey,job,raw);
      assert.equal(draft.status,"created",item.stableKey);
      assert.equal(draft.agenda,geminiDirectAgenda(item.stableKey));
      assert.equal(await isGeminiDirectOrigin(db,draft.agenda,draft.id),true,item.stableKey);
      assert.equal(await countGeminiDirectDrafts(db,draft.agenda,job),1,item.stableKey);
      const rows=await listGeminiCanonicalConcepts(db,item.stableKey);
      const row=rows.find(r=>r.id===draft.id&&r.agenda===draft.agenda);
      assert.equal(row?.status,"DRAFT",item.stableKey);
      assert.equal(row?.name,name,item.stableKey);
      assert.match(row.editorUrl,/^\/admin\/.+\/\d+$/);
      const context=await loadGeminiDirectContext(db,item.stableKey);
      assert.ok(context.records.length>0,item.stableKey);
      assert.ok(context.records.every(record=>!Object.hasOwn(record,"status")),item.stableKey);
    }
    // Exercise the aggregate endpoint with a D1-style bounded SELECT adapter.
    const boundedDb={prepare(sql){
      assert.doesNotMatch(sql,/\bUNION\s+ALL\b/i,"canonical concepts must use independent agenda reads");
      return db.prepare(sql);
    }};
    assert.equal(await countGeminiCanonicalConcepts(boundedDb),before+22);
    const all=await listGeminiCanonicalConcepts(boundedDb);
    assert.equal(all.filter(row=>row.status==="DRAFT").length,before+22);
    for(const item of geminiAutomationCatalog){
      assert.ok(all.some(row=>row.stableKey===item.stableKey&&row.status==="DRAFT"),item.stableKey);
    }
    for(let i=1;i<all.length;i++){
      const a=all[i-1],b=all[i];
      assert.ok(a.updatedAt>b.updatedAt||(a.updatedAt===b.updatedAt&&a.id>=b.id),"global ordering");
    }
    const a=await createGeminiDirectDraft(db,"directory.veterinari",999999,{name:"Offline duplicate"});
    const b=await createGeminiDirectDraft(db,"directory.veterinari",999999,{name:"Offline duplicate"});
    assert.notEqual(a.id,b.id);
    assert.equal(await countGeminiDirectDrafts(db,"directory",999999),2);
  }finally{globalThis.fetch=savedFetch;delete env.DB;delete env.PII_ENCRYPTION_KEY;delete env.PII_HASH_KEY;sqlite.close();}
});
