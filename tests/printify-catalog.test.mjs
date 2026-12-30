import { test } from "node:test";
import { readPrintfulCatalogue, printfulPreviewPhoto } from "../lib/printful-catalog.ts";
import { buildSupplierShopPreview } from "../lib/shop-supplier-preview.ts";
import { applyShopCatalog, initialShopCatalog } from "../lib/shop-catalog-settings.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPrintifyCatalogue, normalizePrintifyProduct, readPrintifyProductMockups } from "../lib/printify-catalog.ts";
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
  assert.match(page,/await requireAdminPageUser\("\/admin\/eshop"\)/);
  assert.doesNotMatch(page,/readPrivateSupplierProducts|readSharedSupplierShopCatalogue/);
  const api=readFileSync("app/api/admin/eshop/workspace-data/route.ts","utf8");
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("await readSharedSupplierShopCatalogue()"));
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("readPrivateSupplierProducts({"));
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
  assert.match(page,/await requireAdminPageUser\("\/admin\/eshop"\)/);
  assert.doesNotMatch(page,/readPrivateSupplierProducts|readSharedSupplierShopCatalogue/);
  const api=readFileSync("app/api/admin/eshop/workspace-data/route.ts","utf8");
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("await readSharedSupplierShopCatalogue()"));
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("readPrivateSupplierProducts({"));
  const helper=readFileSync("lib/private-supplier-products.ts","utf8");
  assert.match(helper,/catalogue.status === "connected" && catalogue.currency === "USD"\s*\? await readEcbUsdRate\(\)\s*:\s*null/);
  const publicServer=readFileSync("lib/shop-public-server.ts","utf8");
  assert.match(publicServer,/readSupplierShopCatalogue/);
  assert.doesNotMatch(publicServer,/readPrivateSupplierProducts|readEcbUsdRate/);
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
 assert.equal(buildSupplierShopPreview(live,"INVALID")[0].priceCents,1490);
 const invalid=JSON.stringify({printify:[{id:product.id,image:"https://evil.example/x",priceCents:-12}],printful:[{id:"123",title:"Bogus",image:"https://evil.example/x"}]});
 const safe=buildSupplierShopPreview(live,invalid);assert.equal(safe.length,1);assert.equal(safe[0].image,null);assert.equal(safe[0].priceCents,1490);assert.equal(safe[0].priceCurrency,null);
 const page=readFileSync("app/admin/eshop/eshop-client.tsx","utf8");assert.match(page,/<AdminShopCatalogWorkspace\s+products=\{products\}/);assert.doesNotMatch(page,/<ShopStorefrontPreview/);
 const source=readFileSync("components/admin-real-shop-preview.tsx","utf8");assert.doesNotMatch(source,/<Mockup\b|BEER_PRINT_PREVIEW|https:\/\/api\.printify\.com|fetch\(/);assert.match(source,/Testovací košík/);
});

const pfPhoto="https://files.cdn.printful.com/upload/product-templates/ab/abcdefabcdefabcdefabcdefabcdefab_t";
const pfPhotoNew="https://files.cdn.printful.com/upload/product-templates/ab/bcdefabcdefabcdefabcdefabcdefabc_t";
const pfTemplate={id:123,product_id:8,title:"Taška – nový názov",mockup_file_url:pfPhotoNew,available_variant_ids:[10,11],external_product_id:"external-123"};
const pfBlank={product:{id:8},variants:[{id:10,product_id:8,color:"Black",size:"L"},{id:11,product_id:8,color:"White",size:"M"},{id:12,product_id:8,color:"Blue",size:"XL"}]};
const pfPage=(items,total=items.length,offset=0)=>json({code:200,result:{items},paging:{total,offset,limit:50}});
test("Printful no credential does not fetch; verified templates and variant names automatically update while no stock is inferred",async()=>{
 const absent=await readPrintfulCatalogue({},async()=>{throw Error("must not fetch")});assert.equal(absent.templates.status,"unconfigured");
 const calls=[];
 const live=await readPrintfulCatalogue({PRINTFUL_API_TOKEN:"private-pf"},async(url,init)=>{
   calls.push(url);assert.equal(init.method,"GET");assert.equal(init.credentials,"omit");assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");
   assert.equal(init.signal instanceof AbortSignal,true);assert.ok(url.startsWith("https://api.printful.com/"));assert.equal(init.headers["X-PF-Store-Id"],undefined);
   if(url.includes("/product-templates?")){assert.equal(init.headers.Authorization,"Bearer private-pf");return pfPage([pfTemplate]);}
   assert.equal(url,"https://api.printful.com/products/8");assert.equal(init.headers.Authorization,undefined);return json({code:200,result:pfBlank});
 });
 assert.equal(live.templates.status,"connected");assert.equal(live.store.status,"unconfigured");
 assert.deepEqual(live.templates.products[0].variants,[{id:"10",label:"Black / L",available:null},{id:"11",label:"White / M",available:null}]);
 assert.equal(live.templates.products[0].image,pfPhotoNew);assert.equal(calls.length,2);
 assert.doesNotMatch(JSON.stringify(live),/private-pf/);
});
test("Printful snapshots are fallback only; live names/photos and new products win, removed templates do not return",async()=>{
 const raw=JSON.stringify({printful:[{id:"123",title:"Old name",image:pfPhoto,variants:["Old"],priceCents:2290,category:"Doplnky"},{id:"99",title:"Removed",image:pfPhoto,variants:[]}]});
 const offline=buildSupplierShopPreview({status:"unconfigured"},raw,{templates:{status:"unavailable"},store:{status:"unconfigured"}});
 assert.equal(offline.length,2);assert.equal(offline[0].live,false);
 const live=await readPrintfulCatalogue({PRINTFUL_API_TOKEN:"secret"},async url=>url.includes("/product-templates?")?pfPage([pfTemplate,{...pfTemplate,id:124,title:"New",external_product_id:"new"}]):json({code:200,result:pfBlank}));
 const merged=buildSupplierShopPreview({status:"unconfigured"},raw,live);
 assert.deepEqual(merged.map(p=>p.id),["123","124"]);assert.equal(merged[0].title,pfTemplate.title);assert.equal(merged[0].image,pfPhotoNew);assert.equal(merged[0].priceCents,2290);assert.equal(merged[1].priceCents,null);assert.equal(merged[0].live,true);
 const empty=buildSupplierShopPreview({status:"unconfigured"},raw,{templates:{status:"connected",products:[]},store:{status:"unconfigured"}});assert.equal(empty.length,0);
});
test("Printful pagination, malformed payloads, duplicate identities and unexpected URL fail safely",async()=>{
 const rows=Array.from({length:51},(_,i)=>({...pfTemplate,id:i+1,available_variant_ids:[]}));
 const log=[];const opts={PRINTFUL_API_TOKEN:"secret"};
 const live=await readPrintfulCatalogue(opts,async url=>{
   if(url.includes("/products/8"))return json({code:200,result:pfBlank});
   const offset=Number(new URL(url).searchParams.get("offset"));log.push(offset);return pfPage(rows.slice(offset,offset+50),51,offset);
 });assert.equal(live.templates.status,"connected");assert.equal(live.templates.products.length,51);assert.deepEqual(log,[0,50]);
 for(const [response,status] of [[json({},401),"unauthorized"],[json({},403),"unauthorized"],[json({},429),"unavailable"],[pfPage([pfTemplate,pfTemplate]),"incomplete"],[pfPage([pfTemplate],2),"incomplete"]]){
   const bad=await readPrintfulCatalogue(opts,async()=>response.clone());assert.equal(bad.templates.status,status);
 }
 assert.equal(printfulPreviewPhoto(pfPhoto),pfPhoto);
 assert.equal(printfulPreviewPhoto("https://files.cdn.printful.com/files/ea4/ea44330b887dfec278dbc4626a759547_preview.png"),"https://files.cdn.printful.com/files/ea4/ea44330b887dfec278dbc4626a759547_preview.png");
 for(const u of ["https://evil.example/x","https://files.cdn.printful.com.evil.example/a",pfPhoto+"?secret=1",pfPhoto+"#x","http://files.cdn.printful.com/upload/product-templates/ab/abcdefabcdefabcdefabcdefabcdefab_t","https://files.cdn.printful.com/products/8/blank.jpg"]) assert.equal(printfulPreviewPhoto(u),null);
});
test("Printful optional store uses explicit verified ID only, actual sync variants and no raw provider price relabeling",async()=>{
 const opts={PRINTFUL_API_TOKEN:"secret",PRINTFUL_STORE_ID:"42"};
 const storeProduct={id:101,external_id:"store-101",name:"New store shirt",thumbnail_url:pfPhoto};
 const live=await readPrintfulCatalogue(opts,async(url,init)=>{
   if(url.includes("/product-templates?")){assert.equal(init.headers["X-PF-Store-Id"],"42");assert.ok(!url.includes("status="));return pfPage([]);}
   assert.equal(init.headers["X-PF-Store-Id"],"42");
   if(url.includes("/store/products?"))return json({code:200,result:[storeProduct],paging:{total:1,offset:0,limit:50}});
   assert.equal(url,"https://api.printful.com/store/products/101");return json({code:200,result:{sync_product:storeProduct,sync_variants:[{id:21,sync_product_id:101,synced:true,name:"Shirt L",size:"L",currency:"USD",retail_price:"29.99",availability_status:"out_of_stock"}]}});
 });
 assert.equal(live.store.status,"connected");const products=buildSupplierShopPreview({status:"unconfigured"},undefined,live);
 assert.equal(products[0].id,"store:42:101");assert.equal(products[0].priceCents,null);assert.equal(products[0].variants[0].available,false);
 const invalid=await readPrintfulCatalogue({...opts,PRINTFUL_STORE_ID:"evil"},async url=>{assert.ok(url.includes("/product-templates?"));return pfPage([]);});assert.equal(invalid.store.status,"incomplete");
});
test("Printful failures carry the HTTP status for admin diagnostics, never the token",async()=>{
 const opts={PRINTFUL_API_TOKEN:"pf-secret-token",PRINTFUL_STORE_ID:"42"};
 const out=await readPrintfulCatalogue(opts,async url=>
   url.includes("/product-templates?")?json({code:400,result:"bad"},400):json({code:404,result:"missing"},404));
 assert.deepEqual(out.templates,{status:"unavailable",httpStatus:400});
 assert.deepEqual(out.store,{status:"unavailable",httpStatus:404});
 assert.doesNotMatch(JSON.stringify(out),/pf-secret-token/);
 const denied=await readPrintfulCatalogue(opts,async()=>json({code:401},401));
 assert.deepEqual(denied.templates,{status:"unauthorized",httpStatus:401});
 assert.deepEqual(denied.store,{status:"unauthorized",httpStatus:401});
 const network=await readPrintfulCatalogue(opts,async()=>{throw Error("offline");});
 assert.deepEqual(network.templates,{status:"unavailable"});
 assert.deepEqual(network.store,{status:"unavailable"});
});
test("Printful private server reads are behind Admin auth; no credentials in client",()=>{
 const page=readFileSync("app/admin/eshop/page.tsx","utf8"),helper=readFileSync("lib/private-supplier-products.ts","utf8"),component=readFileSync("components/admin-real-shop-preview.tsx","utf8");
 assert.match(page,/await requireAdminPageUser\("\/admin\/eshop"\)/);
  assert.doesNotMatch(page,/readPrivateSupplierProducts|readSharedSupplierShopCatalogue/);
  const api=readFileSync("app/api/admin/eshop/workspace-data/route.ts","utf8");
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("await readSharedSupplierShopCatalogue()"));
  assert.ok(api.indexOf("await getAdminApiUser()")<api.indexOf("readPrivateSupplierProducts({"));assert.match(helper,/readPrintfulCatalogue\(bindings\)/);assert.doesNotMatch(component,/PRINTFUL_API_TOKEN|Authorization:|readPrintfulCatalogue|fetch\(/);
});

test("Printify gallery preserves real associations, default ordering and deduplicates URLs",async()=>{
 const front="https://images.printify.com/mockup/"+product.id+"/12/123/front.jpg";
 const rear="https://images.printify.com/mockup/"+product.id+"/13/123/back.jpg";
 const hidden="https://images.printify.com/mockup/"+product.id+"/14/123/hidden.jpg";
 const item={...product,variants:[
  {...product.variants[0],id:12,is_available:true},
  {...product.variants[0],id:13,title:"Blue / M",is_available:true},
  {...product.variants[0],id:14,title:"Disabled",is_enabled:false}
 ],images:[
  {src:rear,variant_ids:[13],position:"back"},
  {src:front,variant_ids:[12,999],is_default:true,position:"front"},
  {src:front,variant_ids:[13,12]},
  {src:hidden,variant_ids:[14]},
  {src:"https://images.printify.com/mockup/5d39b159e7c48c000728c890/wrong.jpg",variant_ids:[12]},
  {src:"https://images.printify.com.evil.example/mockup/"+product.id+"/wrong.jpg"},
 ]};
 const calls=[];const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  calls.push(url);return url.endsWith("/shops.json")?json([shop]):json({current_page:1,last_page:1,data:[item]});
 });
 assert.equal(calls.length,2,"complete list must not request product detail");
 const [p]=buildSupplierShopPreview(live,undefined);
 assert.equal(p.image,front);
 assert.deepEqual(p.gallery,[
  {url:front,label:"Predná strana",variantIds:["12","13"]},
  {url:rear,label:"Zadná strana",variantIds:["13"]},
 ]);
 const settings=initialShopCatalog();settings.edits=[{key:"Printify:"+p.id,title:p.title,description:"",categoryId:"hrnceky",priceCents:1000,variantIds:["12"],sizeGuide:"",hidden:false}];
 const [filtered]=applyShopCatalog(settings,[p]);assert.equal(filtered.image,front);assert.deepEqual(filtered.gallery,[{url:front,label:"Predná strana",variantIds:["12"]}]);
});
test("missing Printify list images only use bounded product detail GET or explicit selected mockups",async()=>{
 const image="https://images.printify.com/mockup/"+product.id+"/12/123/front.jpg";
 const second="https://images.printify.com/mockup/"+product.id+"/12/124/back.jpg";
 const calls=[];
 const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async(url,init)=>{
   calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"manual");
   if(url.endsWith("/shops.json"))return json([shop]);
   if(url.includes("products.json?"))return json({current_page:1,last_page:1,data:[{...product,images:null}]});
   assert.ok(url.endsWith(product.id+"/mockup-selection.json"));
   return json([
    {src:image,selected:true,type:"GENERATED",variant_ids:[12]},
    {src:second,selected:true,type:"GENERATED",variant_ids:[12]},
    {src:"https://images.printify.com/mockup/"+product.id+"/12/125/unselected.jpg",selected:false,type:"GENERATED",variant_ids:[12]},
    {src:"https://evil.example/third-party.jpg",selected:true,type:"UPLOADED"},
    {src:"https://images.printify.com/mockup/5d39b159e7c48c000728c890/other.jpg",selected:true,type:"GENERATED",variant_ids:[12]},
   ]);
 });
 assert.equal(live.status,"connected");assert.equal(calls.length,3);
 assert.deepEqual(buildSupplierShopPreview(live)[0].gallery,[image,second].map(url=>({url,variantIds:["12"]})));
 const fallback=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
   if(url.endsWith("/shops.json"))return json([shop]);
   if(url.includes("products.json?"))return json({current_page:1,last_page:1,data:[{...product,images:[]}]});
   if(url.endsWith("/mockup-selection.json"))return json({},404);
   return json({...product,images:[{src:image,variant_ids:[12]}]});
 });
 assert.equal(buildSupplierShopPreview(fallback)[0].image,image);
 const failed=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?"))return json({current_page:1,last_page:1,data:[{...product,images:[]}]});
  return json({},403);
 });
 assert.equal(failed.status,"connected");
 const snapshot=JSON.stringify({printify:[{id:product.id,image}]});
 assert.deepEqual(buildSupplierShopPreview(failed,snapshot)[0].gallery,[{url:image,variantIds:[]}]);
});
test("Printify restores covers for all 25 draft products, not just the first twelve",async()=>{
 const rows=Array.from({length:25},(_,i)=>({...product,id:i.toString(16).padStart(24,"0"),images:[]}));
 let details=0;let selections=0;
 const connected=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
  assert.equal(init.method,"GET");
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?")){
   const page=Number(new URL(url).searchParams.get("page"));
   return json({current_page:page,last_page:1,total:25,per_page:50,data:page===1?rows:[]});
  }
  if(url.endsWith("mockup-selection.json")){
   selections++;
   const id=url.match(/products\/([a-f0-9]{24})\//)[1];
   return json([{src:"https://images.printify.com/mockup/"+id+"/12/123/front.jpg",selected:true,type:"GENERATED",variant_ids:[12]}]);
  }
  details++;
  return json({},404);
 });
 assert.equal(connected.status,"connected");assert.equal(connected.products.length,25);
 assert.equal(selections,25);assert.equal(details,0);
 assert.equal(buildSupplierShopPreview(connected).filter(p=>p.image).length,25);
});
test("cover-first enrichment remains bounded and does not starve older products",async()=>{
 const rows=Array.from({length:25},(_,i)=>({...product,id:i.toString(16).padStart(24,"0"),images:[]}));
 const calls=[];
 const connected=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
  assert.equal(init.method,"GET");
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?")){
   const page=Number(new URL(url).searchParams.get("page"));
   return json({current_page:page,last_page:1,total:25,per_page:50,data:page===1?rows:[]});
  }
  calls.push(url);
  return json({},404);
 });
 assert.equal(connected.status,"connected");assert.equal(calls.length,36);
 assert.ok(calls.some(url=>url.endsWith("/mockup-selection.json")));
 assert.ok(calls.some(url=>url.endsWith(".json")&&!url.endsWith("/mockup-selection.json")));
});
test("Printful shows an honest template cover or explicit synced variant previews only",async()=>{
 const preview="https://files.cdn.printful.com/files/ea4/ea44330b887dfec278dbc4626a759547_preview.png";
 const design="https://files.cdn.printful.com/files/abc/abcdefabcdefabcdefabcdefabcdefab_preview.png";
 const row={id:101,external_id:"store-101",name:"New shirt",thumbnail_url:pfPhoto};
 const live=await readPrintfulCatalogue({PRINTFUL_API_TOKEN:"secret",PRINTFUL_STORE_ID:"42"},async url=>{
  if(url.includes("/product-templates?"))return pfPage([pfTemplate]);
  if(url.endsWith("/products/8"))return json({code:200,result:pfBlank});
  if(url.includes("/store/products?"))return json({code:200,result:[row],paging:{total:1,offset:0,limit:50}});
  return json({code:200,result:{sync_product:row,sync_variants:[
   {id:21,sync_product_id:101,synced:true,name:"Shirt L",files:[
    {type:"preview",status:"ok",preview_url:preview},
    {type:"default",status:"ok",preview_url:design},
    {type:"preview",status:"waiting",preview_url:design},
    {type:"preview",status:"ok",is_temporary:true,preview_url:design},
    {type:"preview",status:"ok",preview_url:"https://evil.example/x"},
   ]},
   {id:22,sync_product_id:101,synced:true,name:"Shirt M",files:[{type:"preview",status:"ok",preview_url:preview}]},
  ]}});
 });
 const [template,store]=buildSupplierShopPreview({status:"unconfigured"},undefined,live);
 assert.deepEqual(template.gallery,[{url:pfPhotoNew,variantIds:[]}]);
 assert.deepEqual(store.gallery,[{url:pfPhoto,variantIds:[]},{url:preview,variantIds:["21","22"]}]);
 assert.doesNotMatch(JSON.stringify(store),/evil\.example|abcdefabcdefabcdefabcdefabcdefab_preview/);
});

test("a single list cover can be supplemented by selected supplier photos",async()=>{
 const front="https://images.printify.com/mockup/"+product.id+"/12/123/front.jpg";
 const back="https://images.printify.com/mockup/"+product.id+"/12/124/back.jpg";
 const row={...product,images:[{src:front,variant_ids:[12],is_default:true,position:"front"}]};
 const calls=[];
 const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  calls.push(url);
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?"))return json({current_page:1,last_page:1,data:[row]});
  if(url.endsWith(product.id+".json"))return json(row);
  return json([{src:back,type:"GENERATED",selected:true,variant_ids:[12],position:"back"}]);
 });
 assert.equal(calls.length,4);
 assert.deepEqual(buildSupplierShopPreview(live)[0].gallery.map(x=>x.url),[front,back]);
});

test("new Printify products import plain supplier descriptions before Admin overrides",()=>{
 const row=normalizePrintifyProduct({...product,description:"<p>Vlastný hrnček &amp; pes</p><script>doNotUse()</script>"},8);
 assert.equal(row.description,"Vlastný hrnček & pes");
 const live={status:"connected",shop,currency:"EUR",products:[row]};
 assert.equal(buildSupplierShopPreview(live)[0].description,row.description);
 const settings=initialShopCatalog();settings.edits=[{key:"Printify:"+row.id,title:row.title,description:"Redakčný popis",categoryId:"hrnceky",priceCents:1000,variantIds:null,sizeGuide:"",hidden:false}];
 assert.equal(applyShopCatalog(settings,buildSupplierShopPreview(live))[0].description,"Redakčný popis");
});

const scalableRows = count=>Array.from({length:count},(_,i)=>({...product,id:(i+1).toString(16).padStart(24,"0"),images:[]}));
const fixedListResponse=(rows,page,limit=50)=>({current_page:page,last_page:Math.max(1,Math.ceil(rows.length/limit)),total:rows.length,per_page:limit,data:rows.slice((page-1)*limit,page*limit)});
test("Printify pages enumerate 26, 50, 100, and 101 products with exact IDs and every variant",async()=>{
 for(const count of [26,50,100,101]){
  const rows=scalableRows(count).map(p=>({...p,variants:Array.from({length:60},(_,i)=>({...product.variants[0],id:i+1,title:"Variant "+(i+1)}))}));
  const calls=[];
  const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
   assert.equal(init.method,"GET");assert.equal(new URL(url).hostname,"api.printify.com");
   if(url.endsWith("/shops.json"))return json([shop]);
   const query=new URL(url).searchParams;
   calls.push(query.get("page"));
   assert.equal(query.get("limit"),"50");
   return json(fixedListResponse(rows,Number(query.get("page"))));
  },{enrichMockups:false});
  assert.equal(live.status,"connected",JSON.stringify(live));
  assert.deepEqual(live.products.map(p=>p.id),rows.map(p=>p.id));
  assert.ok(live.products.every(p=>p.variants.length===60));
  assert.equal(calls.length,Math.floor(count/50)+1);
 }
});
test("legacy full 25 row pages are probed even if the vendor understates the total and last page",async()=>{
 const rows=scalableRows(26);const visited=[];
 const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  const page=Number(new URL(url).searchParams.get("page"));visited.push(page);
  return json({current_page:page,last_page:1,total:25,per_page:50,data:rows.slice((page-1)*25,page*25)});
 },{enrichMockups:false});
 assert.equal(live.status,"connected");assert.equal(live.products.length,26);assert.deepEqual(visited,[1,2]);
});
test("catalogues of 1000 and exactly 1500 products complete in bounded parallel page batches",async()=>{
 for(const count of [1000,1500]){
  const rows=scalableRows(count);let listCalls=0,inFlight=0,maxInFlight=0;
  const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
   if(url.endsWith("/shops.json"))return json([shop]);
   listCalls++;inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);
   assert.ok(init.signal instanceof AbortSignal);
   await new Promise(resolve=>setTimeout(resolve,0));
   inFlight--;
   const query=new URL(url).searchParams;
   assert.equal(query.get("limit"),"50");
   return json(fixedListResponse(rows,Number(query.get("page"))));
  },{enrichMockups:false});
  assert.equal(live.status,"connected",JSON.stringify(live));
  assert.deepEqual(live.products.map(p=>p.id),rows.map(p=>p.id));
  // Full last page is probed once past the reported end to confirm exhaustion.
  assert.equal(listCalls,count/50+1);
  assert.ok(maxInFlight>1&&maxInFlight<=5,`maxInFlight=${maxInFlight}`);
 }
});
test("exactly 1500 products also complete at the legacy 25 rows per page",async()=>{
 const rows=scalableRows(1500);
 for(const understated of [false,true]){
  let listCalls=0;
  const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
   if(url.endsWith("/shops.json"))return json([shop]);
   listCalls++;
   const page=Number(new URL(url).searchParams.get("page"));
   return understated
    ? json({current_page:page,last_page:1,total:25,per_page:50,data:rows.slice((page-1)*25,page*25)})
    : json(fixedListResponse(rows,page,25));
  },{enrichMockups:false});
  assert.equal(live.status,"connected",JSON.stringify(live));
  assert.deepEqual(live.products.map(p=>p.id),rows.map(p=>p.id));
  assert.equal(listCalls,61);
 }
});
test("catalogues past the 1500 product cap fail closed instead of truncating",async()=>{
 const rows=scalableRows(1550);
 // A reported total past the cap is rejected from page 1 alone.
 let listCalls=0;
 const reported=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  listCalls++;
  return json({current_page:1,last_page:31,total:1501,per_page:50,data:rows.slice(0,50)});
 },{enrichMockups:false});
 assert.deepEqual(reported,{status:"incomplete",diagnostic:"products: pagination safety limit"});
 assert.equal(listCalls,1);
 // An understated total cannot smuggle extra rows past the cap either.
 const understated=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  const page=Number(new URL(url).searchParams.get("page"));
  return json({current_page:page,last_page:1,total:50,per_page:50,data:rows.slice((page-1)*50,page*50)});
 },{enrichMockups:false});
 assert.deepEqual(understated,{status:"incomplete",diagnostic:"products: pagination safety limit"});
});
test("a batch page error past an invalid earlier page does not mask the invalid page",async()=>{
 const rows=scalableRows(101);
 const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  const page=Number(new URL(url).searchParams.get("page"));
  if(page===1)return json(fixedListResponse(rows,page));
  if(page===2)return json({...fixedListResponse(rows,page),data:[rows[0]]});
  return json({},429);
 },{enrichMockups:false});
 assert.equal(live.status,"incomplete");
});
test("missing, malformed, duplicate or rate-limited pagination never claims a complete catalog",async()=>{
 const rows=scalableRows(101);
 for(const mode of ["missing","duplicate","malformed","rate","network"]){
  const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
   if(url.endsWith("/shops.json"))return json([shop]);
   const page=Number(new URL(url).searchParams.get("page"));
   if(page===1)return json(fixedListResponse(rows,page));
   if(mode==="missing")return json({current_page:page,last_page:3,total:101,per_page:50,data:[]});
   if(mode==="duplicate")return json({...fixedListResponse(rows,page),data:[rows[0]]});
   if(mode==="malformed")return json({...fixedListResponse(rows,page),per_page:-1});
   if(mode==="rate")return json({},429);
   throw new TypeError("private-network-detail");
  },{enrichMockups:false});
  assert.equal(live.status,["rate","network"].includes(mode)?"unavailable":"incomplete");
  assert.doesNotMatch(JSON.stringify(live),/secret|private-network-detail/);
 }
});
test("large lists are complete with no 100 synchronous photo reads; uncached items remain lazy",async()=>{
 const rows=scalableRows(101);
 let listCalls=0,photoCalls=0;
 const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
  assert.equal(init.method,"GET");
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?")){
   listCalls++;return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
  }
  photoCalls++;
  const id=url.match(/products\/([a-f0-9]{24})\//)[1];
  return json([{src:"https://images.printify.com/mockup/"+id+"/12/123/front.jpg",variant_ids:[12],selected:true,type:"GENERATED"}]);
 });
 assert.equal(live.status,"connected");assert.equal(live.products.length,101);
 assert.equal(listCalls,3);assert.equal(photoCalls,12);
 const preview=buildSupplierShopPreview(live);
 assert.equal(preview.filter(p=>p.image).length,12);assert.equal(preview.length,101);
});
test("lazy authenticated product mockups preserve supplier identity and cache only genuine photos",async()=>{
 const id=product.id,src="https://images.printify.com/mockup/"+id+"/12/123/front.jpg";
 const cached=new Map(),key=(s,p)=>s+":"+p;
 const cache={get:async(s,p)=>cached.get(key(s,p)),set:async(s,p,images)=>cached.set(key(s,p),images)};
 let reads=0;
 const get=async(url,init)=>{
  reads++;assert.equal(init.method,"GET");assert.equal(init.redirect,"manual");
  assert.equal(url,"https://api.printify.com/v1/shops/8/products/"+id+"/mockup-selection.json");
  return json([
   {src,variant_ids:[12],is_default:true,selected:true,type:"GENERATED"},
   {src:"https://evil.example/x",variant_ids:[12],selected:true,type:"GENERATED"},
   {src:"https://images.printify.com/mockup/"+id+"/bad.jpg",variant_ids:[12],selected:false,type:"GENERATED"},
   {src:"https://images.printify.com/mockup/"+rowsOtherId+"/bad.jpg",variant_ids:[12],selected:true,type:"GENERATED"}
  ]);
 };
 const rowsOtherId="f".repeat(24);
 const result=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},id,get,cache);
 assert.equal(result.status,"connected");assert.deepEqual(result.images.map(i=>i.src),[src]);
 assert.equal(reads,1);
 const reused=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},id,get,cache);
 assert.deepEqual(reused,result);assert.equal(reads,1);
 const invalid=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},"../../unsafe",get,cache);
 assert.equal(invalid.status,"not_found");assert.equal(reads,1);
});
test("lazy mockup fallback uses detail read; auth/rate limits do not trigger extra supplier requests",async()=>{
 const src="https://images.printify.com/mockup/"+product.id+"/12/123/front.jpg";
 let count=0;
 const fallback=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},product.id,async(url)=>{
  count++;
  if(url.endsWith("/mockup-selection.json"))return json([]);
  return json({...product,images:[{src,variant_ids:[12]}]});
 });
 assert.equal(count,2);assert.equal(fallback.status,"connected");assert.equal(fallback.images[0].src,src);
 for(const status of [401,403,429,503]){
  let calls=0;
  const limited=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},product.id,async()=>{calls++;return json({},status);});
  assert.equal(calls,1);
  assert.equal(limited.status,status===429?"rate_limited":status===503?"unavailable":"unauthorized");
 }
 const wrong=await readPrintifyProductMockups({PRINTIFY_API_TOKEN:"secret",PRINTIFY_SHOP_ID:"8"},product.id,async url=>url.endsWith("/mockup-selection.json")?json([]):json({...product,shop_id:9,images:[{src,variant_ids:[12]}]}));
 assert.equal(wrong.status,"not_found");
});
test("lazy mockup endpoint is authenticated and cache internals never enter the response",()=>{
 const route=readFileSync("app/api/admin/eshop/printify-mockups/[id]/route.ts","utf8");
 assert.ok(route.indexOf("await getAdminApiUser()")<route.indexOf("await readPrintifyProductMockups("));
 assert.match(route,/private, no-store/);assert.doesNotMatch(route,/export async function (PUT|POST|DELETE)/);
 const cache=readFileSync("lib/printify-mockup-cache.ts","utf8");
 assert.match(cache,/caches.open\(CACHE_NAME\)/);assert.match(cache,/TTL_SECONDS = 300/);
 assert.doesNotMatch(cache,/PRINTIFY_API_TOKEN/);
});

test("shared or Admin cached catalogue reuses genuine mockups across 89- and 101-product production-shaped drafts without increasing provider budget",async()=>{
 for(const size of [89,101]){
  const rows=scalableRows(size);
  const known=Object.fromEntries(rows.slice(12).map(row=>[row.id,[{src:"https://images.printify.com/mockup/"+row.id+"/12/123/front.jpg?camera_label=front",variantIds:[12],isDefault:true,position:"front"}]]));
  let photoReads=0,listReads=0,snapshotReads=0,snapshotWrites=0,individualWrites=0;
  const cache={get:async()=>null,set:async()=>{individualWrites++;},getCatalogue:async s=>{assert.equal(s,shop.id);snapshotReads++;return known;},setCatalogue:async (s,updates)=>{assert.equal(s,shop.id);snapshotWrites++;assert.equal(Object.keys(updates).length,12);}};
  const live=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async (url,init)=>{
   assert.equal(init.method,"GET");
   if(url.endsWith("/shops.json"))return json([shop]);
   if(url.includes("products.json?")){
    listReads++;return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
   }
   photoReads++;
   const id=url.match(/products\/([a-f0-9]{24})\//)[1];
   assert.ok(rows.slice(0,12).some(row=>row.id===id));
   return json([{src:"https://images.printify.com/mockup/"+id+"/12/123/front.jpg",variant_ids:[12],selected:true,type:"GENERATED"}]);
  },{mockupCache:cache});
  assert.equal(live.status,"connected");assert.equal(live.products.length,size);
  assert.equal(listReads,Math.ceil(size/50));assert.equal(photoReads,12);
  assert.equal(snapshotReads,1);assert.equal(snapshotWrites,1);assert.equal(individualWrites,0);
  const preview=buildSupplierShopPreview(live);
  assert.equal(preview.filter(p=>p.image).length,size);
 }
});

test("deliberate Admin refresh primes all 89/101 drafts in six-product batches; guest reads zero mockup endpoints",async()=>{
 for(const size of [89,101]){
  const rows=scalableRows(size);
  const stored={};
  let photoReads=0,listReads=0,snapshotWrites=0;
  const cache={get:async()=>null,set:async()=>{throw Error("unexpected per-product cache write")},getCatalogue:async()=>stored,setCatalogue:async(_shop,updates)=>{snapshotWrites++;Object.assign(stored,updates);}};
  const fetcher=async(url,init)=>{
   assert.equal(init.method,"GET");
   if(url.endsWith("/shops.json"))return json([shop]);
   if(url.includes("products.json?")){
    listReads++;return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
   }
   photoReads++;
   const id=url.match(/products\/([a-f0-9]{24})\//)[1];
   return json([{src:"https://images.printify.com/mockup/"+id+"/12/123/front.jpg",variant_ids:[12],selected:true,type:"GENERATED"}]);
  };
  for(let offset=0;offset<size;offset+=6){
   const before=photoReads;
   const admin=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},fetcher,{mockupCache:cache,refreshRange:{offset,include:()=>true}});
   assert.equal(admin.status,"connected");assert.equal(admin.refreshError,undefined);
   assert.ok(photoReads-before<=12);
  }
  assert.equal(photoReads,size);assert.equal(Object.keys(stored).length,size);
  assert.equal(snapshotWrites,Math.ceil(size/6));
  const before=photoReads;
  const guest=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},fetcher,{mockupCache:cache,enrichMockups:false});
  assert.equal(guest.status,"connected");assert.equal(photoReads,before);
  assert.equal(listReads,(Math.ceil(size/6)+1)*Math.ceil(size/50));
  assert.equal(buildSupplierShopPreview(guest).filter(p=>p.image).length,size);
 }
});

test("Admin refresh stops optional reads on upstream throttling instead of running later batches",async()=>{
 const rows=scalableRows(89);
 let photo=0;
 const result=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
   if(url.endsWith("/shops.json"))return json([shop]);
   if(url.includes("products.json?"))return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
   photo++;return json({},429);
 },{refreshRange:{offset:0,include:()=>true}});
 assert.equal(result.status,"connected");assert.equal(result.refreshError,true);
 assert.equal(photo,6);
});

test("new Printify tee outside snapshot gets variant price and Tričká category",()=>{
 const catalogue={status:"connected",shop:{id:8,title:"Test",channel:"custom"},currency:"USD",products:[{
   id:"6b2edb266c3f943bd308347d",title:"Jazvečík učí nás trpezlivosti – kriedová tabuľa",blueprintId:6,
   visible:false,locked:false,description:"",
   variants:[{id:1,title:"White / S",priceCents:2490,costCents:900,enabled:true,available:true,isDefault:true},
             {id:2,title:"White / M",priceCents:2490,costCents:900,enabled:true,available:true,isDefault:false}],
   images:[]}]};
 const [preview]=buildSupplierShopPreview(catalogue,undefined);
 assert.equal(preview.priceCents,2490);assert.equal(preview.priceCurrency,"USD");assert.equal(preview.blueprintId,6);
 const [applied]=applyShopCatalog(initialShopCatalog(),[preview]);
 assert.equal(applied.category,"Tričká");assert.equal(applied.priceCents,2490);assert.equal(applied.priceCurrency,"USD");
});

test("reported catalogue pages are prefetched in bounded batches without changing order", async()=>{
 const rows=scalableRows(460);let inFlight=0,peak=0,calls=0;
 const result=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  const page=Number(new URL(url).searchParams.get("page"));calls++;
  inFlight++;peak=Math.max(peak,inFlight);
  await new Promise(resolve=>setTimeout(resolve,5));inFlight--;
  return json(fixedListResponse(rows,page));
 },{enrichMockups:false});
 assert.equal(result.status,"connected");
 assert.deepEqual(result.products.map(p=>p.id),rows.map(p=>p.id));
 assert.equal(peak,3);assert.equal(calls,10);
});

test("private catalogue supports more than 500 products without truncation",async()=>{
 const rows=scalableRows(620);let reads=0;
 const result=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},async url=>{
  if(url.endsWith("/shops.json"))return json([shop]);
  reads++;return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
 },{enrichMockups:false});
 assert.equal(result.status,"connected");assert.equal(result.products.length,620);assert.equal(reads,13);
});

test("bounded warm refresh rotates past unresolved or hidden draft products using only genuine mockups",async()=>{
 const rows=scalableRows(31),stored={},seen=[];
 const cache={get:async()=>null,set:async()=>{throw Error("unexpected per-product cache write")},getCatalogue:async()=>stored,setCatalogue:async(_shop,updates)=>Object.assign(stored,updates)};
 const fetcher=async(url,init)=>{
  assert.equal(init.method,"GET");
  if(url.endsWith("/shops.json"))return json([shop]);
  if(url.includes("products.json?"))return json(fixedListResponse(rows,Number(new URL(url).searchParams.get("page"))));
  const id=url.match(/products\/([a-f0-9]{24})/)[1];seen.push(id);
  assert.notEqual(id,rows[0].id);
  return json([{src:"https://images.printify.com/mockup/"+id+"/12/123/front.jpg",variant_ids:[12],selected:true,type:"GENERATED"}]);
 };
 for(let slot=0;slot<5;slot++){
  const first=seen.length;
  const result=await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},fetcher,{mockupCache:cache,refreshMissing:{slot,include:p=>p.id!==rows[0].id}});
  assert.equal(result.status,"connected");assert.ok(seen.length-first<=12);
 }
 assert.equal(Object.keys(stored).length,30);
 assert.equal(new Set(seen).size,30);
 const count=seen.length;
 await readPrintifyCatalogue({PRINTIFY_API_TOKEN:"secret"},fetcher,{mockupCache:cache,enrichMockups:false});
 assert.equal(seen.length,count);
});

test("Printful store paging follows Printful's own page size, not the requested limit",async()=>{
 const opts={PRINTFUL_API_TOKEN:"pf-secret-token",PRINTFUL_STORE_ID:"42"};
 const rows=[1,2,3].map(id=>({id,external_id:"s"+id,name:"Store "+id,thumbnail_url:pfPhoto}));
 const offsets=[];
 const live=await readPrintfulCatalogue(opts,async url=>{
   if(url.includes("/product-templates?"))return pfPage([]);
   if(url.includes("/store/products?")){
     const offset=Number(new URL(url).searchParams.get("offset"));offsets.push(offset);
     // Printful pages sync products at its own default (here 2), ignoring limit=50.
     return json({code:200,result:rows.slice(offset,offset+2),paging:{total:3,offset,limit:2}});
   }
   const id=Number(url.split("/").pop());
   return json({code:200,result:{sync_product:rows[id-1],sync_variants:[]}});
 });
 assert.equal(live.store.status,"connected");assert.equal(live.store.products.length,3);
 assert.deepEqual(offsets,[0,2]);
});
test("Printful template with over 100 variants and duplicate variant ids still loads",async()=>{
 const ids=Array.from({length:150},(_,i)=>i+1);
 const live=await readPrintfulCatalogue({PRINTFUL_API_TOKEN:"pf-secret-token"},async url=>
   url.includes("/product-templates?")
     ? pfPage([{...pfTemplate,available_variant_ids:[...ids,1,2]}])
     : json({code:200,result:{product:{id:8},variants:[]}}));
 assert.equal(live.templates.status,"connected");
 assert.equal(live.templates.products[0].variants.length,150);
});
test("Printful scope and store-context errors are classified without echoing the message",async()=>{
 const opts={PRINTFUL_API_TOKEN:"pf-secret-token",PRINTFUL_STORE_ID:"42"};
 const out=await readPrintfulCatalogue(opts,async url=>url.includes("/product-templates?")
   ? json({code:403,result:"Scope product_templates/read is not allowed for this token",error:{reason:"Forbidden",message:"Scope product_templates/read is not allowed"}},403)
   : json({code:403,result:"This endpoint requires store_id",error:{reason:"Forbidden",message:"This endpoint requires store_id"}},403));
 // Templates retry once without the store header, then surface the scope reason.
 assert.deepEqual(out.templates,{status:"unauthorized",httpStatus:403,reason:"missing_scope"});
 assert.deepEqual(out.store,{status:"unauthorized",httpStatus:403,reason:"store_context"});
 assert.doesNotMatch(JSON.stringify(out),/not allowed|requires store_id|pf-secret-token/);
});
test("Printful templates fall back to no store header when the configured store is rejected",async()=>{
 const opts={PRINTFUL_API_TOKEN:"pf-secret-token",PRINTFUL_STORE_ID:"42"};
 const seen=[];
 const live=await readPrintfulCatalogue(opts,async(url,init)=>{
   if(url.includes("/product-templates?")){
     seen.push(init.headers["X-PF-Store-Id"]??null);
     if(init.headers["X-PF-Store-Id"])return json({code:403,result:"Unknown store_id"},403);
     return pfPage([pfTemplate]);
   }
   if(url.includes("/store/products?"))return json({code:403,result:"Unknown store_id"},403);
   return json({code:200,result:pfBlank});
 });
 assert.deepEqual(seen,["42",null]);
 assert.equal(live.templates.status,"connected");
 assert.equal(live.store.status,"unauthorized");
});
test("ephemeral mockup cache holds the full 1,500-product catalogue and degrades gallery size instead of dropping products", async () => {
  const store = new Map();
  const previous = globalThis.caches;
  globalThis.caches = {
    open: async () => ({
      match: async (request) =>
        store.has(request.url) ? new Response(store.get(request.url)) : undefined,
      put: async (request, response) => store.set(request.url, await response.text()),
    }),
  };
  try {
    const { printifyMockupCache, PRINTIFY_MOCKUP_CACHE_MAX_ENTRIES } = await import(
      "../lib/printify-mockup-cache.ts"
    );
    assert.equal(PRINTIFY_MOCKUP_CACHE_MAX_ENTRIES, 1500);
    const cache = printifyMockupCache();
    const id = (i) => i.toString(16).padStart(24, "0");
    const updates = {};
    for (let i = 0; i < 1500; i++)
      updates[id(i)] = Array.from({ length: 12 }, (_, j) => ({
        src: "https://images.printify.com/mockup/" + id(i) + "/12/123/view" + j + ".jpg",
        variantIds: [12, 13, 14, 15, 16, 17, 18, 19],
        isDefault: j === 3,
        position: "front",
      }));
    await cache.setCatalogue(8, updates);
    const got = await cache.getCatalogue(8);
    const rows = Object.values(got);
    assert.equal(rows.length, 1500);
    assert.ok(rows.every((row) => row.length >= 1 && row.some((image) => image.isDefault)));
  } finally {
    if (previous === undefined) delete globalThis.caches;
    else globalThis.caches = previous;
  }
});
