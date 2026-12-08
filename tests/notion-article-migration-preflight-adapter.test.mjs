import test from "node:test";
import assert from "node:assert/strict";
import {inspectArticleMigrationReadOnly} from "../scripts/notion-article-migration-preflight-adapter.mjs";
const source="1164041d-160c-0daf-cba0-000000000001";
const ids=["1164041d-160c-0daf-cba0-000000000002","1164041d-160c-0daf-cba0-000000000003"];
const rich=(...ss)=>({type:"rich_text",rich_text:ss.map(plain_text=>({type:"text",plain_text}))});
const status=name=>({type:"select",select:{name}});
const page=(i,props={},other={})=>({id:ids[i],object:"page",archived:false,in_trash:false,
  parent:{type:"data_source_id",data_source_id:source},
  properties:{"Psipedia ID":rich(String(i+1)),Slug:rich(i===0?"postroj":"novy"),Stav:status("Publikované"),
    "Dátum publikácie":{type:"date",date:{start:"2026-12-08T19:00:00+01:00"}},...props},...other});
const list=(results,next_cursor=null)=>({object:"list",has_more:next_cursor!==null,next_cursor,results});
const row={id:1,slug:"postroj",status:"scheduled",published_at:"2026-12-08T18:00:00Z"};
const reg={notion_page_id:ids[0],article_id:1};
const base=({notion=[list([page(0)])],articles=[row],registry=[reg],finalCounts,limit=5000}={})=>{
  const calls=[];
  let n=0,c=0;
  return {calls,input:{dataSourceId:source,asOf:"2026-12-08T19:30:00Z",limit,
    requestNotion:async(path,options)=>{calls.push([path,options]);return notion[n++];},
    readD1:async(statement,params)=>{
      assert.match(statement,/^SELECT /);
      if(statement.includes("COUNT(*)"))return [++c===2&&finalCounts?finalCounts:{articles:articles.length,registry:registry.length}];
      assert.deepEqual(params,[limit+1]);
      return statement.includes("FROM managed_articles")?articles:registry;
    },
  }};
};
test("pagination is unfiltered read-only and old scheduled row only compares as effectively published",async()=>{
  const {input,calls}=base({notion:[list([page(0)],"cursor"),list([page(1,{}, {archived:true})])]});
  const result=await inspectArticleMigrationReadOnly(input);
  assert.deepEqual(calls,[
    ["/data_sources/"+source+"/query",{method:"POST",body:{page_size:100}}],
    ["/data_sources/"+source+"/query",{method:"POST",body:{page_size:100,start_cursor:"cursor"}}],
  ]);
  assert.equal(result.comparison.activeNotion,1);
  assert.equal(result.comparison.paired,1);
  assert.equal(result.comparison.groups.lifecycle.matched,2);
  assert.equal(result.comparison.totals.compared,3);
  assert.equal(result.comparison.verifiedMappedParity,false);
  assert.doesNotMatch(JSON.stringify(result),/postroj|1164041d/);
});
test("explicit blank unlike malformed property; Ready/date-only not counted as canonical lifecycle",async()=>{
  const draft=base({notion:[list([page(0,{Stav:status("Ready"),"Dátum publikácie":{type:"date",date:null}})])]});
  let result=(await inspectArticleMigrationReadOnly(draft.input)).comparison;
  assert.equal(result.groups.lifecycle.unknownNotion,2);
  assert.equal(result.groups.lifecycle.sourceClears,0);
  const blank=base({notion:[list([page(0,{"Dátum publikácie":{type:"date",date:null}})])]});
  result=(await inspectArticleMigrationReadOnly(blank.input)).comparison;
  assert.equal(result.groups.lifecycle.sourceClears,1);
  const dateOnly=base({notion:[list([page(0,{"Dátum publikácie":{type:"date",date:{start:"2026-12-08"}}})])]});
  result=(await inspectArticleMigrationReadOnly(dateOnly.input)).comparison;
  assert.equal(result.groups.lifecycle.unknownNotion,1);
  const missing=base({notion:[list([page(1,{"Psipedia ID":undefined})])]});
  result=(await inspectArticleMigrationReadOnly(missing.input)).comparison;
  assert.equal(result.missingAdminCandidates,0);
  assert.equal(result.issues.unknownOrInvalidPsipediaId,1);
  const explicit=base({notion:[list([page(1,{"Psipedia ID":rich()})])]});
  assert.equal((await inspectArticleMigrationReadOnly(explicit.input)).comparison.missingAdminCandidates,1);
});
test("foreign source, duplicate cursor, changed D1 counts fail without returning a parity report",async()=>{
  const foreign=base({notion:[list([page(0,{}, {parent:{type:"data_source_id",data_source_id:ids[1]}})])]});
  await assert.rejects(inspectArticleMigrationReadOnly(foreign.input),/UNVERIFIED_PAGE/);
  const loop=base({notion:[list([page(0)],"cursor"),list([page(1)],"cursor")]});
  await assert.rejects(inspectArticleMigrationReadOnly(loop.input),/INVALID_CURSOR/);
  const changed=base({finalCounts:{articles:2,registry:1}});
  await assert.rejects(inspectArticleMigrationReadOnly(changed.input),/CHANGED_OR_TRUNCATED/);
});
test("established SEO and article metadata project conservatively; no text data leaves adapter",async()=>{
  const text=(...xs)=>rich(...xs), check=checkbox=>({type:"checkbox",checkbox}), url=url=>({type:"url",url});
  const props={
    Názov:{type:"title",title:rich(" Hidden fixture title ").rich_text},
    "Popis na sociálne siete":text("Popis"),
    "SEO title":text("  Správny nadpis  "),
    "Meta description":text("Dlhší predpis"),
    "Hlavné kľúčové slovo":text("postroj"),
    "Canonical URL":url("https://psipedia.sk/recenzie/postroj"),
    Noindex:check(false),
    "OG title":text("Titulok"),
    "OG popis":text("Popis pri zdieľaní"),
    "Alt text obrázka":text("Popis psa"),
    "Popis fotografie":text(),
    "Kredit fotografie":text("Autor"),
    "Zdroj obrázka":url("https://example.test/credits"),
    "Dátum poslednej aktualizácie":{type:"date",date:{start:"2026-12-01"}},
    "Zobraziť aktualizáciu":check(true),
  };
  const existing={...row,title:"Hidden fixture title",social_caption:"Popis",seo_title:"Správny nadpis",
    meta_description:"Dlhší predpis",focus_keyword:"postroj",canonical_url:"https://psipedia.sk/recenzie/postroj",noindex:1,
    og_title:"Titulok",og_description:"Popis pri zdieľaní",image_alt:"Popis psa",image_caption:"Starý popis",
    image_credit:"Autor",image_credit_url:"https://example.test/credits",content_updated_at:"2026-12-01T00:00:00.000Z",
    show_updated_label:1};
  const fixture=base({notion:[list([page(0,props)])],articles:[existing]});
  const report=await inspectArticleMigrationReadOnly(fixture.input), c=report.comparison;
  assert.equal(c.groups.seo.compared,7);
  assert.equal(c.groups.seo.different,1); // false compared to true
  assert.equal(c.groups.media.compared,4);
  assert.equal(c.groups.media.sourceClears,1);
  assert.equal(c.groups.media.unknown,2); // original/OG image assets not read
  assert.equal(c.groups.content.compared,5); // title, slug, social, updated date/label
  assert.equal(c.groups.content.different,0);
  assert.equal(c.totals.compared,18);
  assert.equal(c.verifiedMappedParity,false);
  assert.doesNotMatch(JSON.stringify(report),/Hidden fixture title|Správny nadpis|example.test/);
});
test("missing and unsafe URL, malformed false, truncated text and invalid calendar day remain unknown",async()=>{
  const fixture=base({notion:[list([page(0,{
    "Canonical URL":{type:"url",url:"https://psipedia.sk.attacker.example/"},
    "SEO title":{...rich("incomplete"),has_more:true},
    "OG title":rich("X".repeat(181)),
    Noindex:{type:"checkbox",checkbox:"false"},
    "Dátum poslednej aktualizácie":{type:"date",date:{start:"2026-02-30"}},
    "Zdroj obrázka":{type:"url"},
  })])],articles:[{...row,canonical_url:null,seo_title:"current",og_title:"current",noindex:0,
    content_updated_at:null,image_credit_url:null}]});
  const c=(await inspectArticleMigrationReadOnly(fixture.input)).comparison;
  assert.equal(c.groups.seo.compared,0);
  assert.equal(c.groups.seo.sourceClears,0);
  assert.equal(c.groups.media.sourceClears,0);
  assert.equal(c.groups.content.compared,1);
});
test("human report gives scope and counters, never calls a partial comparison full parity", async () => {
  const {articleInventoryMarkdown}=await import("../scripts/notion-article-migration-inventory-once.mjs");
  const comparison={activeNotion:1,admin:1,paired:1,missingAdminCandidates:0,adminOnlyCandidates:0,
    unresolvedNotion:0,unresolvedAdmin:0,totals:{compared:1,matched:1,different:0,unknown:28},
    rawPrivateBody:"do not print"};
  const report={scope:"article_identity_seo_metadata_and_effective_publication",readOnly:true,fullParityVerified:false,comparison};
  const formatted=articleInventoryMarkdown(report);
  assert.match(formatted,/Neoverené hodnoty: 28/);
  assert.match(formatted,/nie sú overené/i);
  assert.doesNotMatch(formatted,/do not print|100/);
  assert.throws(()=>articleInventoryMarkdown({...report,fullParityVerified:true}),/INVALID_ARTICLE_INVENTORY_REPORT/);
});

