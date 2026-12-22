import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalGtin, exactComparisonPack, parseComparisonSources, parseComparisonFeed,
  validComparisonSnapshot, buildComparisonGroups, comparisonProductUrl, freshComparisonDate,
} from "../lib/product-comparison.ts";

// Synthetic test-only source configurations; NOT real merchants or approved feeds.
const now=Date.parse("2026-12-22T12:00:00Z");
const fetchedAt="2026-12-22T11:00:00.000Z";
const partners=[{id:"fixture-a",name:"Test A",href:"https://go.dognet.com/?chid=fixture&url=https%3A%2F%2Fshop-a.invalid%2F"},{id:"fixture-b",name:"Test B",href:"https://go.dognet.com/?chid=fixture&url=https%3A%2F%2Fshop-b.invalid%2F"}];
const policy=id=>({id,campaignActive:true,feedApproved:true,comparisonApproved:true,deeplinksApproved:true,currency:"EUR",format:"heureka",approvedUntil:"2027-01-01T00:00:00Z",categoryPrefixes:["Psy | Krmivo"],weightParamNames:["Hmotnosť balenia"],quantityParamNames:[]});
const [sourceA,sourceB]=parseComparisonSources(JSON.stringify([policy("fixture-a"),policy("fixture-b")]),partners,now);
function item(overrides={}){
  const v={gtin:"4006381333931",name:"Fixture krmivo",category:"Psy | Krmivo | Granule",price:"30.00",url:"https://shop-a.invalid/produkt/1",pack:"12 kg",extra:"",...overrides};
  return `<SHOPITEM><EAN>${v.gtin}</EAN><PRODUCTNAME><![CDATA[${v.name}]]></PRODUCTNAME><CATEGORYTEXT>${v.category}</CATEGORYTEXT><PRICE_VAT>${v.price}</PRICE_VAT><URL>${v.url}</URL>${v.pack===null?"":`<PARAM><PARAM_NAME>Hmotnosť balenia</PARAM_NAME><VAL>${v.pack}</VAL></PARAM>`}${v.extra}</SHOPITEM>`;
}
const shop=(...items)=>`<?xml version="1.0" encoding="UTF-8"?><SHOP>${items.join("")}</SHOP>`;
const parse=(source,xml)=>parseComparisonFeed(xml,source,fetchedAt,now);

test("canonical GS1 check digit and explicit net pack, not shipping or dog-size guesses",()=>{
  assert.equal(canonicalGtin("4006381333931"),"04006381333931");
  assert.equal(canonicalGtin("04006381333931"),"04006381333931");
  for(const item of ["4006381333932","A-1","00000000","12345",""])assert.equal(canonicalGtin(item),null);
  assert.deepEqual(exactComparisonPack("12,5 kg"),{key:"weight:12500g",grams:12500,label:"12.5 kg"});
  assert.deepEqual(exactComparisonPack("2 × 12 kg"),{key:"weight:2x12000g",grams:24000,label:"2 × 12 kg"});
  assert.equal(exactComparisonPack("24 kg").key,"weight:24000g");
  assert.equal(exactComparisonPack("2 ks").grams,null);
  for(const item of ["pes do 15 kg","0 kg","12kg / 15kg","12","1.5 ks"])assert.equal(exactComparisonPack(item),null);
});
test("source is disabled until all campaign, comparison, feed, deeplink and currency approvals exist",()=>{
  assert.deepEqual(parseComparisonSources("",partners,now),[]);
  for(const field of ["campaignActive","feedApproved","comparisonApproved","deeplinksApproved"]){
    assert.deepEqual(parseComparisonSources(JSON.stringify([{...policy("fixture-a"),[field]:false}]),partners,now),[]);
  }
  assert.deepEqual(parseComparisonSources(JSON.stringify([{...policy("fixture-a"),approvedUntil:"2026-12-20T00:00:00Z"}]),partners,now),[]);
  assert.deepEqual(parseComparisonSources(JSON.stringify([{...policy("fixture-a"),currency:"CZK"}]),partners,now),[]);
  assert.equal(comparisonProductUrl("https://shop-a.invalid.evil.invalid/product/1",sourceA),null);
  assert.equal(comparisonProductUrl("https://shop-a.invalid@evil.invalid/product/1",sourceA),null);
  assert.equal(comparisonProductUrl("https://shop-a.invalid/",sourceA),null);
  assert.equal(comparisonProductUrl("http://shop-a.invalid/product/1",sourceA),null);
});
test("valid Heureka XML entries preserve exact VAT-inclusive EUR cents and reject unsupported/ambiguous rows",()=>{
  const result=parse(sourceA,shop(item(),
    item({gtin:"4006381333932"}),
    item({category:"Mačky | Krmivo"}),
    item({url:"https://evil.invalid/product"}),
    item({pack:null,extra:"<SHIPPING_WEIGHT>12 kg</SHIPPING_WEIGHT>"}),
    item({pack:"12 kg",extra:"<CURRENCY>CZK</CURRENCY>"}),
    item({extra:"<AVAILABILITY>out of stock</AVAILABILITY>"}),
    item({price:"0"}),
    item({pack:"12 kg",extra:"<PACK_COUNT>1</PACK_COUNT>"})));
  assert.equal(result.products,9);assert.equal(result.accepted,1);
  assert.equal(result.snapshot.offers[0].cents,3000);
  assert.equal(result.snapshot.offers[0].pack.grams,12000);
  assert.equal(result.snapshot.offers[0].availability,"unknown");
});
test("Google RSS only accepts explicit EUR price and net pack; do not treat shipping weight as net weight",()=>{
  const [google]=parseComparisonSources(JSON.stringify([{...policy("fixture-a"),format:"google"}]),partners,now);
  const entry=(pack,price="24.99 EUR")=>`<item><g:gtin>4006381333931</g:gtin><title>Fixture</title><g:product_type>Psy | Krmivo</g:product_type><g:price>${price}</g:price><link>https://shop-a.invalid/produkt/1</link>${pack}<g:availability>in stock</g:availability></item>`;
  const rss=(...items)=>`<rss xmlns:g="http://base.google.com/ns/1.0"><channel>${items.join("")}</channel></rss>`;
  const result=parse(google,rss(entry("<g:net_weight>12 kg</g:net_weight>"),entry("<g:shipping_weight>12 kg</g:shipping_weight>"),entry("<g:net_weight>12 kg</g:net_weight>","23.99 CZK")));
  assert.equal(result.accepted,1);assert.equal(result.snapshot.offers[0].availability,"in-stock");assert.equal(result.snapshot.offers[0].cents,2499);
});
test("exact GTIN+pack group requires two distinct sources and compares per kg only for known net grams",()=>{
  const a=parse(sourceA,shop(item())).snapshot;
  const b=parse(sourceB,shop(item({price:"25.00",url:"https://shop-b.invalid/produkt/1"}))).snapshot;
  const groups=buildComparisonGroups([{source:sourceA,snapshot:a},{source:sourceB,snapshot:b}]);
  assert.equal(groups.length,1);assert.deepEqual(groups[0].offers.map(x=>x.merchant),["Test B","Test A"]);
  assert.deepEqual(groups[0].offers.map(x=>x.centsPerKg),[208,250]);
  const href=new URL(groups[0].offers[0].link);
  assert.equal(href.hostname,"go.dognet.com");assert.equal(href.searchParams.get("url"),"https://shop-b.invalid/produkt/1");
  const otherPack=parse(sourceB,shop(item({url:"https://shop-b.invalid/produkt/1",pack:"15 kg"}))).snapshot;
  assert.equal(buildComparisonGroups([{source:sourceA,snapshot:a},{source:sourceB,snapshot:otherPack}]).length,0);
  assert.equal(buildComparisonGroups([{source:sourceA,snapshot:a}]).length,0);
});
test("stale, invalid, conflicting, corrupt and wrong-policy snapshots fail closed",()=>{
  assert.equal(freshComparisonDate("2026-12-21T11:00:00Z",now),false);
  assert.equal(freshComparisonDate("2026-12-22T13:00:00Z",now),false);
  const snapshot=parse(sourceA,shop(item())).snapshot;
  assert.ok(validComparisonSnapshot(snapshot,sourceA,now));
  assert.equal(validComparisonSnapshot(snapshot,sourceA,now+86_400_000),null);
  assert.equal(validComparisonSnapshot({...snapshot,policy:"different"},sourceA,now),null);
  assert.equal(validComparisonSnapshot({...snapshot,offers:[{...snapshot.offers[0],productUrl:"https://evil.invalid/"}]},sourceA,now),null);
  const conflict=parse(sourceA,shop(item(),item({price:"22.00"})));
  assert.equal(conflict.accepted,0);
  assert.throws(()=>parse(sourceA,'<!DOCTYPE SHOP [<!ENTITY x SYSTEM "file:///etc/passwd">]><SHOP>&x;</SHOP>'),/DTD|entít/);
  assert.throws(()=>parse(sourceA,"<SHOP><SHOPITEM></SHOP>"),/XML/);
  assert.throws(()=>parse(sourceA,"<SHOP/>"),/žiadne/);
  assert.throws(()=>parseComparisonFeed(shop(item()),sourceA,"2026-12-21T11:00:00Z",now),/24 hodín/);
});

// Contracts for production entry points; no authenticated account or data writes.
test("public route remains off/noindex without real pairs and uploads are authenticated/private",async()=>{
  const {readFileSync}=await import("node:fs");
  const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const store=read("lib/product-comparison-store.ts"),route=read("app/api/admin/product-comparison/route.ts"),page=read("app/recenzie/porovnanie-cien/page.tsx"),media=read("app/media/[...key]/route.ts");
  assert.match(store,/PRODUCT_COMPARISON_PUBLIC_ENABLED==="true"/);
  assert.match(store,/if\(!comparisonPublicEnabled\(\)\)return \[\]/);
  assert.match(store,/safe\/product-comparison\/v1/);
  assert.match(media,/segments\[0\] === "safe"/);
  assert.match(store,/If-Match/);assert.match(store,/If-None-Match/);
  assert.match(route,/requireAdminMutation\(request,\{strictProvenance:true\}\)/);
  assert.match(page,/if\(!groups\.length\)notFound\(\)/);
  assert.match(page,/robots:\{index:false,follow:true\}/);
  assert.match(page,/rel="sponsored nofollow noopener"/);
});
