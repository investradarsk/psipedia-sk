import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeNotionArticleScalars, decodeNotionArticleScalars } from "../lib/notion-article-full-snapshot-properties.ts";

const options = {siteUrl:"https://psipedia.sk",authors:[{id:1,name:"Redakcia Psipedia"},{id:2,name:"Martin"}]};
const scalar = {
  slug:"test",title:"Test",excerpt:"",category:"Výcvik",portalSection:"aktivity",portalSubpage:"trening",
  newsCategory:null,status:"scheduled",author:"Martin",authorProfileId:2,
  imageUrl:"/media/articles/example.webp",imageAlt:"Alt",imageCaption:null,imageCredit:"Autor",
  imageCreditUrl:"https://example.com/photo",readingMinutes:5,publishedAt:"2026-10-10T12:00:00.000Z",
  contentUpdatedAt:null,showUpdated:false,socialCaption:"",seoTitle:"Title",metaDescription:"",
  canonicalUrl:"",noindex:false,focusKeyword:"",ogTitle:"",ogDescription:"",ogImageUrl:null,
  thumbnailImageDisplay:{mode:"crop",x:0,y:50,zoom:1.5},detailImageDisplay:null,
};
test("roundtrip of the canonical fields, actual taxonomy and past scheduled date", () => {
  const props=encodeNotionArticleScalars(scalar,options);
  assert.deepEqual(props["Podsekcia"],{select:{name:"Tréning"}});
  assert.deepEqual(props["Hlavný obrázok URL"],{url:"https://psipedia.sk/media/articles/example.webp"});
  assert.deepEqual(decodeNotionArticleScalars(props,options),scalar);
});
test("explicit clears of scalar fields are preserved", () => {
  const cleared={...scalar,excerpt:"",imageUrl:null,imageAlt:null,imageCredit:null,imageCreditUrl:null,
    portalSubpage:null,publishedAt:null,status:"draft",seoTitle:"",ogTitle:"",thumbnailImageDisplay:null};
  const props=encodeNotionArticleScalars(cleared,options);
  assert.deepEqual(decodeNotionArticleScalars(props,options),cleared);
});
test("published article is not gated by legacy Stav or Odoslať na Psipedia", () => {
  const published={...scalar,status:"published",portalSection:"novinky",portalSubpage:null,newsCategory:"veda-a-zdravie"};
  const props=encodeNotionArticleScalars(published,options);
  props["Stav"]={select:{name:"Draft"}};
  props["Odoslať na Psipedia"]={checkbox:false};
  assert.deepEqual(decodeNotionArticleScalars(props,options),published);
});
test("missing property is technical failure; no partial replacement", () => {
  const props=encodeNotionArticleScalars(scalar,options);
  delete props["Perex"];
  assert.throws(()=>decodeNotionArticleScalars(props,options),/PROPERTY_UNREADABLE:Perex/);
});
test("historical podujatia placement with no area is carried intact", () => {
  const historical={...scalar,portalSection:"podujatia",portalSubpage:null,status:"published"};
  assert.deepEqual(decodeNotionArticleScalars(encodeNotionArticleScalars(historical,options),options),historical);
});
test("historical null author profile and exact legacy name survive transport", () => {
  const historic={...scalar,author:"Martin Zábranský",authorProfileId:null};
  assert.deepEqual(decodeNotionArticleScalars(encodeNotionArticleScalars(historic,options),options),historic);
});

test("clear publication date without silently changing selected status",()=>{
  for(const status of ["scheduled","published"]){
    const cleared={...scalar,status,publishedAt:null};
    assert.deepEqual(decodeNotionArticleScalars(encodeNotionArticleScalars(cleared,options),options),cleared);
  }
});
