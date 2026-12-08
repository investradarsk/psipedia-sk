import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {makeReadOnlyArticleBodyRequest} from "../scripts/notion-article-migration-inventory-once.mjs";
const require=createRequire(import.meta.url);
let available=true;
try {require.resolve("esbuild");} catch {available=false;}
if(!available&&process.env.ARTICLE_AUDIT_BODY_ENABLED==="true")throw Error("ARTICLE_CANONICAL_BUNDLE_DEPENDENCY_MISSING");

const dataSourceId="ae042534-c878-427e-bc76-ef587a8c61cf";
const pageId="1164041d-160c-0daf-cba0-000000000002";
const update="2026-12-08T19:00:00Z";
const blockId=i=>"1164041d-160c-0daf-cba0-00000000000"+i;
const richParts=s=>[{type:"text",plain_text:s,text:{content:s},annotations:{}}];
const text=s=>({type:"rich_text",rich_text:s===null?[]:richParts(s)});
const page={object:"page",id:pageId,archived:false,in_trash:false,last_edited_time:update,parent:{type:"data_source_id",data_source_id:dataSourceId},
  properties:{"Psipedia ID":text("10"),Slug:text("priklad"),Perex:text("Krátky čerstvý perex"),Kategória:{type:"select",select:{name:"Všeobecné články"}},
    Názov:{type:"title",title:richParts("TEST ONLY private article")},Stav:{type:"select",select:{name:"Publikované"}},
    "Dátum publikácie":{type:"date",date:{start:update}},"Kredit fotografie":text(null),"Zdroj obrázka":{type:"url",url:null}}};
const block=(i,type,plain)=>({object:"block",id:blockId(i),archived:false,in_trash:false,has_children:false,type,
  parent:{type:"page_id",page_id:pageId},[type]:{rich_text:richParts(plain)}});
const admin={id:10,slug:"priklad",title:"TEST ONLY private article",status:"published",published_at:update,updated_at:update,
  excerpt:"Starý perex",intro:"Môj úvod.",intro_rich_text_json:null,blocks_json:JSON.stringify([{id:"editor",type:"bullet-list",items:["Voda"]}]),
  notion_page_id:pageId,category:"Život so psom",portal_section:"clanky",image_credit:null,image_credit_url:null};
async function runCLI(enabled,changed=false,push=false){
  const dir=await mkdtemp(join(tmpdir(),"psipedia-inventory-cli-"));
  const fixture=join(dir,"fetch.mjs");
  const script=fileURLToPath(new URL("../scripts/notion-article-migration-inventory-once.mjs",import.meta.url));
  try{
    await writeFile(fixture,`
      ${push?"Date.now=()=>Date.parse('2026-12-08T22:00:00Z');":""}
      const page=${JSON.stringify(page)}, admin=${JSON.stringify(admin)};
      const list=(results,next_cursor=null)=>Response.json({object:"list",results,next_cursor,has_more:next_cursor!==null});
      globalThis.fetch=async (href, opts)=>{
        const u=new URL(String(href)), method=opts.method;
        if(u.hostname==="api.notion.com"){
          if(u.pathname==="/v1/data_sources/${dataSourceId}/query"&&method==="POST")return list([page]);
          if(method==="GET"&&u.pathname==="/v1/pages/${pageId}")return Response.json(${changed?"{...page,last_edited_time:'2026-12-08T20:01:00Z'}":"page"});
          if(method==="GET"&&u.pathname==="/v1/blocks/${pageId}/children")
            return u.searchParams.has("start_cursor")?list([${JSON.stringify(block(4,"to_do","Voda"))}])
              :list([${JSON.stringify(block(3,"paragraph","Môj úvod."))}],"test cursor");
          throw Error("TEST_UNEXPECTED_NOTION_ROUTE");
        }
        if(u.hostname==="api.cloudflare.com"&&method==="POST"){
          const {sql,params}=JSON.parse(opts.body);
          if(!/^SELECT /.test(sql))throw Error("TEST_UNEXPECTED_SQL");
          const rows=sql.includes("COUNT(*)")?[{articles:1,registry:1}]:
            sql.includes("a.blocks_json")?[admin]:
            sql.includes("a.updated_at")?[{updated_at:admin.updated_at,notion_page_id:admin.notion_page_id}]:
            sql.includes("FROM managed_articles")?[admin]:[{notion_page_id:admin.notion_page_id,article_id:10}];
          return Response.json({success:true,result:[{success:true,results:rows}]});
        }
        throw Error("TEST_NETWORK_DISABLED");
      };`);
    const p=spawnSync(process.execPath,["--import",pathToFileURL(fixture).href,script],{
      cwd:dir,encoding:"utf8",env:{PATH:process.env.PATH,GITHUB_EVENT_NAME:push?"push":"workflow_dispatch",GITHUB_REF:"refs/heads/main",
        ...(push?{GITHUB_RUN_ATTEMPT:"1",PSIPEDIA_MIGRATION_AUDIT_SCOPE:"article_full_text"}:{}),
        GITHUB_REPOSITORY:"investradarsk/psipedia-sk",NOTION_SCHEMA_TOKEN:"mock-notion",CLOUDFLARE_API_TOKEN:"mock-cf",
        ...(enabled?{ARTICLE_AUDIT_BODY_ENABLED:"true"}:{})},timeout:30000,
    });
    assert.equal(p.status,0,p.stderr||String(p.error));
    const md=await readFile(join(dir,"notion-profile-audit-report","summary.md"),"utf8");
    const j=await readFile(join(dir,"notion-profile-audit-report","report.json"),"utf8");
    assert.doesNotMatch(md+j+p.stdout,/private article|Krátky čerstvý perex|Starý perex|mock-notion|mock-cf/);
    return {report:JSON.parse(j),md};
  }finally{await rm(dir,{recursive:true,force:true});}
}
test("metadata-only CLI accepts the real scope and writes a redacted report",async()=>{
  const {report,md}=await runCLI(false);
  assert.equal(report.scope,"article_identity_seo_metadata_and_effective_publication");
  assert.equal(report.comparison.paired,1);assert.equal(report.readOnly,true);assert.equal(report.fullParityVerified,false);
  assert.match(md,/Telo nie je overené/);
});
test("body mode CLI paginates exact Notion reads, uses real renderer and reports perex difference", {skip:!available}, async()=>{
  const {report,md}=await runCLI(true,false,true);
  assert.equal(report.bodyEvidence.attempted,1);
  assert.equal(report.bodyEvidence.bodyComparable,1);
  assert.equal(report.bodyEvidence.perexComparable,1);
  assert.equal(report.comparison.groups.content.different,1);
  assert.equal(report.fullParityVerified,false);
  assert.match(md,/Porovnateľné textové telá: 1/);
});
test("body mode CLI leaves a changed source revision unknown, not cleared", {skip:!available}, async()=>{
  const {report}=await runCLI(true,true);
  assert.equal(report.bodyEvidence.bodyComparable,0);
  assert.equal(report.bodyEvidence.unverifiedReasons.source_revision_changed,1);
  assert.equal(report.comparison.groups.content.sourceClears,0);
});
test("GET transport refuses all non-exact body and page paths before network", async()=>{
  let called=0;
  const get=makeReadOnlyArticleBodyRequest(["mock"],async()=>{called++;return Response.json({});});
  await assert.rejects(get("/blocks/"+pageId+"/children?page_size=100&abuse=1"),/PATH_BLOCKED/);
  await assert.rejects(get("/pages/"+pageId+"/children?page_size=100"),/PATH_BLOCKED/);
  await assert.rejects(get("/blocks/"+pageId),/PATH_BLOCKED/);
  await assert.rejects(get("/Pages/"+pageId+"/children?page_size=100"),/PATH_BLOCKED/);
  await assert.rejects(get("/blocks/"+pageId+"/children?page_size=100#fragment"),/PATH_BLOCKED/);
  assert.equal(called,0);
});
