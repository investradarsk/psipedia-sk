import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPrintifyCatalogue, normalizePrintifyProduct } from "../lib/printify-catalog.ts";
import { printifyPriceLabel } from "../lib/printify-price.ts";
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
