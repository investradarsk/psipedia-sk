import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {ARTICLE_BODY_READ_SQL,projectArticleBodyPair} from "../scripts/notion-article-migration-body-preflight.mjs";
import {loadCanonicalArticleBody} from "../scripts/notion-article-migration-canonical-loader.mjs";
const require=createRequire(import.meta.url);
let available=true;
try {require.resolve("esbuild");} catch {available=false;}
if(!available&&process.env.ARTICLE_AUDIT_BODY_ENABLED==="true")throw Error("ARTICLE_CANONICAL_BUNDLE_DEPENDENCY_MISSING");
const root="1164041d-160c-0daf-cba0-000000000001";
const pid="1164041d-160c-0daf-cba0-000000000002";
const b1="1164041d-160c-0daf-cba0-000000000003";
const b2="1164041d-160c-0daf-cba0-000000000004";
const page={object:"page",id:pid,archived:false,in_trash:false,parent:{type:"data_source_id",data_source_id:root},
  properties:{"Psipedia ID":rich("10"),Slug:rich("priklad"),Perex:rich(" Krátky    perex "),
    Názov:{type:"title",title:[part("Testovací príklad")]},Kategória:{type:"select",select:{name:"Všeobecné články"}},
    "Kredit fotografie":rich(),"Zdroj obrázka":{type:"url",url:null}}};
function part(plain_text){return {type:"text",plain_text,text:{content:plain_text},annotations:{}};}
function rich(...s){return {type:"rich_text",rich_text:s.map(part)};}
const block=(id,type,content)=>({object:"block",id,type,has_children:false,[type]:{rich_text:[part(content)]}});
const blocks=[block(b1,"paragraph","Úvod."),block(b2,"to_do","Zbaliť vodu")];
const storage={id:10,notion_page_id:pid,slug:"priklad",category:"Život so psom",portal_section:"clanky",
  excerpt:"Krátky perex",intro:"Úvod.",intro_rich_text_json:null,image_credit:null,image_credit_url:null,
  blocks_json:JSON.stringify([{id:"admin-editor-id",type:"bullet-list",items:["Zbaliť vodu"]}])};

const canon=available?await loadCanonicalArticleBody():null;
const opts={skip:available?false:"locked esbuild dependencies not installed for metadata-only run"};
const input=(overrides={})=>({page,blocks,d1:storage,dataSourceId:root,bodyComplete:true,...overrides});
test("invokes actual Notion importer and canonical D1 render pipeline; Notion shortlist maps to existing checklist",opts,()=>{
  assert.match(ARTICLE_BODY_READ_SQL,/^SELECT /);
  assert.match(ARTICLE_BODY_READ_SQL,/JOIN article_notion_sync/);
  const x=projectArticleBodyPair(input(),canon);
  assert.equal(x.reason,null);
  assert.deepEqual(x.notion.excerpt,x.admin.excerpt);
  assert.deepEqual(x.notion.intro,x.admin.intro);
  assert.deepEqual(x.notion.introRichText,x.admin.introRichText);
  assert.deepEqual(x.notion.blocks,x.admin.blocks);
  assert.equal(x.notion.blocks.value[0].type,"bullet-list");
});
test("unsupported media or incomplete body does not become an empty overwrite; explicit Perex empty is separate",opts,()=>{
  const missing=projectArticleBodyPair(input({
    page:{...page,properties:{...page.properties,Perex:rich()}},
    blocks:[...blocks,block("1164041d-160c-0daf-cba0-000000000005","image","")],
  }),canon);
  assert.equal(missing.reason,"body_scope_or_completeness");
  assert.deepEqual(missing.notion.excerpt,{state:"empty"});
  assert.equal(missing.notion.blocks.state,"unknown");
  const incomplete=projectArticleBodyPair(input({bodyComplete:false}),canon);
  assert.equal(incomplete.notion.intro.state,"unknown");
  const corrupted=projectArticleBodyPair(input({d1:{...storage,blocks_json:"["}}),canon);
  assert.equal(corrupted.reason,"stored_body_scope_or_completeness");
});
test("bad identity cannot be rescued by matching slug or content",opts,()=>{
  const wrong=projectArticleBodyPair(input({d1:{...storage,id:11}}),canon);
  assert.equal(wrong.reason,"identity_unverified");
  assert.equal(wrong.notion.excerpt.state,"unknown");
});
