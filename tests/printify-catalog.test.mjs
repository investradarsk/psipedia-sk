import { test } from "node:test";
import { buildSupplierShopPreview } from "../lib/shop-supplier-preview.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPrintifyCatalogue, normalizePrintifyProduct } from "../lib/printify-catalog.ts";
import { parseEcbUsdRate, readEcbUsdRate } from "../lib/ecb-usd-rate.ts";
import { printifyPriceLabel, printifyPriceWithEstimate } from "../lib/printify-price.ts";
const shop = { id: 8, title: "Test", sales_channel: "custom_integration" };
const product = { id: "5d39b159e7c48c000728c89f", title: "Mug", shop_id: 8, visible: false,
  variants: [{ id: 12, title: "11oz", price: 1490, cost: 516, is_enabled: true, is_available: false, is_default: true }],
  images: [{ src: "https://images.printify.com/mockup/test.jpg", variant_ids: [12], is_default: true }] };
const json = (x, status=200) => Response.json(x, {status});
test("no token: no network request and no fake connected status", async () => {
  assert.deepEqual(await readPrintifyCatalogue({}, () => { throw Error("must not fetch"); }), {status:"unconfigured"});
});
test("authorized GET only, exact shop, all pages, variant metadata and no token output", async () => {
  const calls = [];
  const out = await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"super-secret",PRINTIFY_PRICE_CURRENCY:"EUR"}, async (url, init) => {
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"manual");assert.equal(init.cache,"no-store");
    assert.equal(init.headers.Authorization,"Bearer super-secret");
    if(url.endsWith("/shops.json")) return json([shop]);
    const page = Number(new URL(url).searchParams.get("page"));
    return json({current_page:page,last_page:2,data:[{...product,id:page===1?product.id:"5d39b159e7c48c000728c890"}],next_page_url:"https://evil.example/"});
  });
  assert.equal(out.status,"connected");assert.equal(out.products.length,2);assert.equal(out.currency,"EUR");
  assert.equal(out.products[0].variants[0].available,false);assert.equal(out.products[0].visible,false);
  assert.ok(calls.every(url=>url.startsWith("https://api.printify.com/v1/")));
  assert.doesNotMatch(JSON.stringify(out),/super-secret|evil\.example/);
});
test("multiple shops require explicit shop ID and never choose silently", async () => {
  const out=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"}, async()=>json([shop,{...shop,id:9,title:"Other"}]));
  assert.equal(out.status,"choose_shop");
});
test("authorization and malformed/partial responses fail closed", async () => {
  for(const [status,expected] of [[401,"unauthorized"],[403,"unauthorized"],[429,"unavailable"]]){
    const out=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"}, async()=>json({secret:"secret"},status));
    assert.deepEqual(out,status===429?{status:expected,diagnostic:"shops: HTTP 429"}:{status:expected});
  }
  const partial=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"}, async(url)=>url.endsWith("/shops.json")?json([shop]):json({current_page:1,last_page:2,data:[product]}));
  assert.equal(partial.status,"incomplete");
});
test("only first-party HTTPS mockups and no cross-shop products",()=>{
  const parsed=normalizePrintifyProduct({...product,images:[...product.images,{src:"https://evil.example/x",variant_ids:[12]},{src:"http://images.printify.com/a"},{src:"https://images.printify.com.evil.example/a"}]},8);
  assert.equal(parsed.images.length,1);assert.equal(normalizePrintifyProduct({...product,shop_id:9},8),null);
  assert.match(printifyPriceLabel(1490,null),/mena neoverená/);
  assert.match(printifyPriceLabel(1490,"EUR"),/€/);
});
test("Admin authentication precedes server fetch; no public route or API token in client",()=>{
  const page=readFileSync("app/admin/eshop/page.tsx","utf8");
  assert.ok(page.indexOf('await requireAdminPageUser("/admin/eshop")')<page.indexOf("await readPrintifyCatalogue"));
  const client=readFileSync("components/admin-printify-catalog.tsx","utf8");
  assert.doesNotMatch(client,/Authorization:|fetch\(|cloudflare:workers|readPrintifyCatalogue/);
});

test("network failure reports only safe stage and error category with no credentials", async()=>{
 const o=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"private-token"},async()=>{throw new TypeError("private-token details")});
 assert.deepEqual(o,{status:"unavailable",diagnostic:"shops: TypeError"});
 assert.doesNotMatch(JSON.stringify(o),/private-token/);
 const redirect=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"private-token"},async()=>new Response(null,{status:302,headers:{Location:"https://evil.example/"}}));
 assert.deepEqual(redirect,{status:"unavailable",diagnostic:"shops: HTTP 302"});
});

const rateNow = new Date("2026-12-23T12:00:00Z");
const ecbXml = (date = "2026-12-22", rates = "<Cube currency='USD' rate='1.0690'/><Cube currency='CZK' rate='24.435'/>") => `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<gesmes:subject>Reference rates</gesmes:subject>
<gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender>
<Cube><Cube time='${date}'>${rates}</Cube></Cube></gesmes:Envelope>`;
test("ECB parses a recent reference rate; rejects missing, stale, future, malformed and ambiguous values", () => {
  assert.deepEqual(parseEcbUsdRate(ecbXml(), rateNow), {date:"2026-12-22",usdPerEur:1.069});
  assert.ok(parseEcbUsdRate(ecbXml("2026-12-16"), rateNow)); // seven-day calendar window includes weekends/holidays
  for (const xml of [
    ecbXml("2026-12-15"), ecbXml("2026-12-24"), ecbXml("2026-02-31"),
    ecbXml("2026-12-22", "<Cube currency='USD' rate='0'/>"),
    ecbXml("2026-12-22", "<Cube currency='CZK' rate='24.435'/>"),
    ecbXml("2026-12-22", "<Cube currency='USD' rate='1.06'/><Cube currency='USD' rate='1.10'/>"),
    ecbXml("2026-12-22", "<Cube currency='USD' rate='NaN'/>"),
    ecbXml().replace("</Cube></Cube>", "</Cube>"),
    "<!DOCTYPE xml>" + ecbXml(), "<html>" + ecbXml() + "</html>",
    "x".repeat(32_769),
  ]) assert.equal(parseEcbUsdRate(xml, rateNow), null);
  assert.equal(parseEcbUsdRate(ecbXml(), new Date(NaN)), null);
});
test("ECB fetch sends only public GET with bounded timeout and no authorization or cookies", async () => {
  const rate = await readEcbUsdRate(async (url, init) => {
    assert.equal(url, "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml");
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.equal(init.signal instanceof AbortSignal, true);
    assert.deepEqual(init.headers, {Accept:"application/xml, text/xml"});
    return new Response(ecbXml(), {headers:{"Content-Type":"application/xml"}});
  }, rateNow);
  assert.deepEqual(rate, {date:"2026-12-22",usdPerEur:1.069});
  assert.equal(await readEcbUsdRate(async () => new Response(ecbXml(), {status:503,headers:{"Content-Type":"application/xml"}}), rateNow), null);
  assert.equal(await readEcbUsdRate(async () => new Response(ecbXml(), {headers:{"Content-Type":"text/html"}}), rateNow), null);
  assert.equal(await readEcbUsdRate(async () => { throw new Error("offline"); }, rateNow), null);
});
test("confirmed USD amounts retain source and show correctly divided EUR reference; unknown and EUR remain unchanged", () => {
  const rate = {date:"2026-12-22",usdPerEur:1.069};
  const source = printifyPriceLabel(588, "USD");
  assert.ok(printifyPriceWithEstimate(588,"USD",rate).startsWith(source));
  assert.match(printifyPriceWithEstimate(588,"USD",rate), /≈ 5,50\s*€/);
  assert.match(printifyPriceWithEstimate(735,"USD",rate), /≈ 6,88\s*€/);
  for (const currency of ["EUR", "GBP", null]) assert.equal(printifyPriceWithEstimate(735,currency,rate),printifyPriceLabel(735,currency));
  assert.equal(printifyPriceWithEstimate(735,"USD",null),printifyPriceLabel(735,"USD"));
  assert.equal(printifyPriceWithEstimate(null,"USD",rate),"Nezadané");
});
test("ECB reference read is authenticated Admin-only and only confirmed USD gets an estimate", () => {
  const page=readFileSync("app/admin/eshop/page.tsx","utf8");
  assert.ok(page.indexOf('await requireAdminPageUser("/admin/eshop")')<page.indexOf("await readEcbUsdRate"));
  assert.match(page,/catalogue.status === "connected" && catalogue.currency === "USD" \? await readEcbUsdRate\(\) : null/);
  const component=readFileSync("components/admin-printify-catalog.tsx","utf8");
  assert.match(component,/Nie je to fakturovaná suma ani konečná cena objednávky/);
});

test("real storefront uses verified supplier photos, not synthetic product fixtures", async()=>{
 const base={...product,images:[]};const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>url.endsWith("/shops.json")?json([shop]):json({current_page:1,last_page:1,data:[base]}));
 const mock="https://images.printify.com/mockup/"+product.id+"/123/456/mug.jpg?s=320";
 const pf="https://files.cdn.printful.com/upload/product-templates/ab/abcdefabcdefabcdefabcdefabcdefab_t";
 const raw=JSON.stringify({printify:[{id:product.id,image:mock,category:"Domov",priceCents:1490}],printful:[{id:"123",title:"Taška",image:pf,variants:["Black"],priceCents:2290,category:"Doplnky"}]});
 const all=buildSupplierShopPreview(live,raw);assert.equal(all.length,2);assert.equal(all[0].image,mock);assert.equal(all[0].priceCents,1490);assert.equal(all[0].title,"Mug");assert.equal(all[0].variants[0].available,false);assert.equal(all[1].image,pf);assert.equal(all[1].live,false);
 assert.equal(buildSupplierShopPreview({status:"unavailable"},raw).length,1);
 assert.equal(buildSupplierShopPreview(live,"INVALID")[0].priceCents,null);
 const invalid=JSON.stringify({printify:[{id:product.id,image:"https://evil.example/x",priceCents:-12}],printful:[{id:"123",title:"Bogus",image:"https://evil.example/x"}]});
 const safe=buildSupplierShopPreview(live,invalid);assert.equal(safe.length,1);assert.equal(safe[0].image,null);assert.equal(safe[0].priceCents,null);
 const page=readFileSync("app/admin/eshop/page.tsx","utf8");assert.match(page,/<AdminRealShopPreview products=\{products\}/);assert.doesNotMatch(page,/<ShopStorefrontPreview/);
 const source=readFileSync("components/admin-real-shop-preview.tsx","utf8");assert.doesNotMatch(source,/Mockup|BEER_PRINT_PREVIEW|fetch\(/);assert.match(source,/Testovací košík/);
});
