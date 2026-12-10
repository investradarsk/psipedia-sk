import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeSnapshotBody, decodeSnapshotBody, isSnapshotBodyRoot } from "../lib/notion-article-full-snapshot-body.ts";

const site="https://psipedia.sk";
const paragraph = text => ({version:2,type:"doc",content:[{type:"paragraph",content:[{type:"text",text}]}]});
const styled = {version:2,type:"doc",content:[{type:"paragraph",textAlign:"center",lineHeight:1.5,content:[{type:"text",text:"Špeciálny text",marks:[{type:"fontFamily",value:"Georgia"},{type:"color",color:"#123456"},{type:"superscript"}]}]}]};
const blocks=[
  {id:"1",type:"text",content:"Text",richText:paragraph("Text"),alignment:"left"},
  {id:"2",type:"h2",text:"Nadpis H2"},
  {id:"3",type:"h3",text:"Nadpis H3"},
  {id:"4",type:"image",url:"/media/articles/photo.webp",imageKey:"articles/photo.webp",alt:"Alt",caption:"Caption",credit:"Autor",widthPercent:50,alignment:"center"},
  {id:"5",type:"gallery",images:[{url:"https://example.com/1.jpg",alt:"One"},{url:"/media/articles/2.webp",alt:"Two",widthPercent:75}]},
  {id:"6",type:"bullet-list",items:["Prvý","Druhý"]},
  {id:"7",type:"numbered-list",items:["Jedna","Dva"]},
  {id:"8",type:"tip",content:"Tip"},
  {id:"9",type:"warning",content:"Pozor"},
  {id:"10",type:"quote",content:"Citát",attribution:"Autor"},
  {id:"11",type:"table",headers:["A","B"],rows:[["1","2"]]},
  {id:"12",type:"source",label:"Zdroj",url:"https://example.com/source",accessedAt:"2026-12-10",note:"Poznámka"},
  {id:"13",type:"related",title:"Iný článok",href:"/clanky/iny",description:"Popis"},
  {id:"14",type:"breed-banner",breedId:12,title:"Plemeno",href:"/plemena/test",image:"/images/test.webp"},
  {id:"15",type:"psipedia-promo",promoKey:"veterinari",variant:"auto"},
  {id:"16",type:"cta",text:"Produkt",buttonText:"Pozrieť",url:"https://example.com/product",newTab:true,sponsored:true},
  {id:"17",type:"embed",url:"https://www.youtube.com/watch?v=abc",title:"Video",caption:"Popis videa",provider:"youtube",videoId:"abc"},
];
const snapshot={intro:"Špeciálny text",introRichText:styled,takeaway:"Záver",takeawayRichText:paragraph("Záver"),blocks,sections:[],sources:[{label:"Zdroj",url:"https://example.com/source"}],accent:"forest",imageDisplay:"auto",imageFocusX:0,imageFocusY:null};

test("all 17 article block types roundtrip without losing IDs, order or custom formatting",()=>{
  const roots=encodeSnapshotBody(snapshot,site);
  assert.equal(roots.length,4);
  assert.deepEqual(decodeSnapshotBody(roots),snapshot);
});
test("editing native prose changes the source snapshot, not an old JSON duplicate",()=>{
  const roots=encodeSnapshotBody(snapshot,site);
  roots[2].toggle.children[0].toggle.children[0].paragraph.rich_text=[{type:"text",text:{content:"Nový text"}}];
  const result=decodeSnapshotBody(roots);
  assert.equal(result.blocks[0].content,"Nový text");
  assert.deepEqual(result.blocks[0].richText,paragraph("Nový text"));
});
test("clearing body and native intro/takeaway is explicit",()=>{
  const empty={...snapshot,blocks:[],intro:"",introRichText:{version:2,type:"doc",content:[]},takeaway:"",takeawayRichText:{version:2,type:"doc",content:[]},sources:[]};
  assert.deepEqual(decodeSnapshotBody(encodeSnapshotBody(empty,site)),empty);
});
test("new native Notion paragraph is read with an identity",()=>{
  const roots=encodeSnapshotBody(snapshot,site);
  roots[2].toggle.children.push({id:"notion-new",type:"paragraph",paragraph:{rich_text:[{type:"text",plain_text:"Doplnenie"}]}});
  const result=decodeSnapshotBody(roots);
  assert.equal(result.blocks.at(-1).id,"notion-notion-new");
  assert.equal(result.blocks.at(-1).content,"Doplnenie");
});
test("unknown private roots are not imported, missing managed roots are technical failures",()=>{
  const roots=encodeSnapshotBody(snapshot,site);
  const privateBlock={type:"paragraph",paragraph:{rich_text:[{type:"text",plain_text:"Súkromný brief"}]}};
  assert.equal(isSnapshotBodyRoot(privateBlock),false);
  assert.deepEqual(decodeSnapshotBody([privateBlock,...roots]),snapshot);
  assert.throws(()=>decodeSnapshotBody(roots.slice(1)),/CONTAINER_MISSING/);
});
test("incomplete child read and duplicate block identities do not erase content",()=>{
  const roots=encodeSnapshotBody(snapshot,site);
  delete roots[2].toggle.children;roots[2].has_children=true;
  assert.throws(()=>decodeSnapshotBody(roots),/CHILD_READ_INCOMPLETE/);
  const dup=encodeSnapshotBody({...snapshot,blocks:[blocks[0],blocks[0]]},site);
  assert.throws(()=>decodeSnapshotBody(dup),/BLOCK_ID_DUPLICATE/);
});

test("new Notion template uses Admin defaults and an explicitly empty complete body",async()=>{
  const {newNotionArticleTemplate}=await import("../lib/notion-article-full-snapshot-template.ts");
  const {decodeNotionArticleScalars}=await import("../lib/notion-article-full-snapshot-properties.ts");
  const {assertCompleteArticleSnapshot}=await import("../lib/article-full-snapshot.ts");
  const options={siteUrl:site,authors:[{id:1,name:"Redakcia Psipedia"}]};
  const template=newNotionArticleTemplate(options,1);
  assertCompleteArticleSnapshot(template.snapshot);
  assert.equal(template.snapshot.status,"draft");
  assert.equal(template.snapshot.category,"Výcvik");
  assert.equal(template.snapshot.portalSection,"clanky");
  assert.equal(template.snapshot.readingMinutes,5);
  assert.equal(template.snapshot.publishedAt,null);
  assert.deepEqual(template.properties["Psipedia ID"],{rich_text:[]});
  const body=decodeSnapshotBody(template.children[0].toggle.children);
  const fields=decodeNotionArticleScalars(template.properties,options);
  assert.deepEqual({...fields,...body,imageKey:null,ogImageKey:null,relatedBreedIds:[],topicIds:[]},template.snapshot);
});
