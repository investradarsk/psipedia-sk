import test from "node:test";
import assert from "node:assert/strict";
import { exactEditorialPublicSources, readNotionEditorialPublicSources, planFixtureSourceBlocks } from "../lib/article-editorial-fixture-sources.ts";

function block(id,type,label,url=null) {
  return {id,type,[type]:{rich_text:[{type:"text",plain_text:label,href:url,text:{content:label,link:url?{url}:null}}]}};
}
const heading=block("head","heading_2","Zdroje");
const a={label:"Prvý zdroj",url:"https://example.com/paper?full=1#notes"};
const b={label:"Druhý zdroj",url:"https://example.org/study"};
const list=[heading,block("a","bulleted_list_item",a.label,a.url),block("b","bulleted_list_item",b.label,b.url),
  block("private","heading_2","Psipedia bloky"),block("manifest","code","{}")];
test("public sources preserve native linked labels, order and URL, excluding private sections",()=>{
  assert.deepEqual(readNotionEditorialPublicSources(list),{values:[a,b],ids:["a","b"],headingId:"head"});
  assert.deepEqual(readNotionEditorialPublicSources([heading]),{values:[],ids:[],headingId:"head"});
  assert.equal(readNotionEditorialPublicSources([]),undefined);
  assert.equal(readNotionEditorialPublicSources([...list,{...heading,id:"second"}]),undefined);
});
test("does not flatten editorial metadata, links or ambiguous formats",()=>{
  assert.equal(exactEditorialPublicSources([{...a,accessedAt:"2026-01-01"}]),undefined);
  assert.equal(exactEditorialPublicSources([{...a,url:"https://u:p@example.com"}]),undefined);
  assert.equal(exactEditorialPublicSources([{...a,url:"javascript:void(0)"}]),undefined);
  assert.equal(readNotionEditorialPublicSources([heading,block("not-citation","paragraph","Body text")]),undefined);
  assert.equal(readNotionEditorialPublicSources([heading,{...list[1],has_children:true}]),undefined);
  assert.equal(readNotionEditorialPublicSources([heading,block("plain","bulleted_list_item","No link")]),undefined);
});
test("existing source slots can update safely while count changes need structural verification",()=>{
  const shape=(b)=>JSON.stringify(b[b.type]);
  const plan=planFixtureSourceBlocks(list,[{...a,label:"Nový názov"},b],shape);
  assert.equal(plan.ops.length,1);
  assert.equal(plan.ops[0].id,"a");
  assert.equal(plan.ops[0].payload.bulleted_list_item.rich_text[0].text.link.url,a.url);
  assert.equal(planFixtureSourceBlocks(list,[a],shape),undefined);
  assert.equal(planFixtureSourceBlocks(list,[],shape),undefined);
});
