import test from "node:test";
import assert from "node:assert/strict";
import { normalizePrintifyProduct } from "../lib/printify-catalog.ts";
import { normalizePrintifyShipping, readPrintifyShippingEstimates } from "../lib/printify-shipping.ts";

const variant = (id, opts={}) => ({id, title:"Size "+id, priceCents:2000, costCents:800, enabled:true, available:true, isDefault:false, ...opts});
const product = (opts={}) => ({id:"aaaaaaaaaaaaaaaaaaaaaaaa",title:"Tričko",blueprintId:21,printProviderId:5,visible:false,locked:false,images:[],variants:[variant(1),variant(2)],...opts});
const catalogue = (products=[product()]) => ({status:"connected",shop:{id:5,title:"Skúšobný",channel:"custom_integration"},products,currency:"EUR"});
const profile = (ids=[1,2], countries=["SK"], first=299, additional=149, currency="USD") => ({
  variant_ids:ids,countries,first_item:{cost:first,currency},additional_items:{cost:additional,currency},
});
const response = (...profiles) => ({handling_time:{value:10,unit:"day"},profiles});
const json = (body,status=200) => Response.json(body,{status});
const bound = {PRINTIFY_API_TOKEN:"never-return-this"};
const findVariant = (result,id) => result.variants.find(v=>v.variantId===String(id));

test("catalogue product preserves checked blueprint/provider IDs and never invents them",()=>{
  const base={id:"aaaaaaaaaaaaaaaaaaaaaaaa",title:"Tričko",images:[],variants:[]};
  const item=normalizePrintifyProduct({...base,blueprint_id:21,print_provider_id:5},5);
  assert.equal(item.blueprintId,21); assert.equal(item.printProviderId,5);
  const invalid=normalizePrintifyProduct({...base,blueprint_id:"21",print_provider_id:-1},5);
  assert.equal(invalid.blueprintId,undefined); assert.equal(invalid.printProviderId,undefined);
});
test("explicit Slovakia match wins, source currency preserved and zero additional fee valid",()=>{
  const result=normalizePrintifyShipping(response(profile([1,2],["REST_OF_THE_WORLD"],1299),profile([1],["CZ","SK"],650,0,"EUR")),product());
  assert.equal(result.status,"available"); assert.equal(result.handlingDays,10);
  assert.deepEqual(findVariant(result,1),{variantId:"1",label:"Size 1",match:"SK",firstItem:{currency:"EUR",minorUnits:650},additionalItem:{currency:"EUR",minorUnits:0}});
  assert.equal(findVariant(result,2).match,"REST_OF_THE_WORLD"); assert.equal(findVariant(result,2).firstItem.currency,"USD");
});
test("malformed explicit SK and conflicting prices never fall through to a generic rate",()=>{
  const broken=profile([1],["SK"],-10);
  const result=normalizePrintifyShipping(response(broken,profile([1,2],["REST_OF_THE_WORLD"]),profile([2],["SK"],400),profile([2],["SK"],500)),product());
  assert.equal(result.status,"unknown"); assert.equal(result.handlingDays,null); assert.deepEqual(result.variants,[]);
  const currencies=normalizePrintifyShipping(response({...profile(),additional_items:{cost:100,currency:"EUR"}},profile([1,2],["REST_OF_THE_WORLD"])),product());
  assert.deepEqual(currencies.variants,[]);
});
test("identical duplicate prices safe, variants without verified shipping are not invented",()=>{
  const p=product({variants:[variant(1),variant(2),variant(3,{enabled:false}),variant(4,{available:false})]});
  const result=normalizePrintifyShipping(response(profile([1,3,4],["SK"]),profile([1],["SK"])),p);
  assert.equal(result.status,"partial"); assert.deepEqual(result.variants.map(x=>x.variantId),["1"]);
});
test("unknown or malformed profiles cannot prove that rest-of-world includes Slovakia",()=>{
  for (const bad of [null,{profiles:null},response({variant_ids:[1],countries:null},profile([1],["REST_OF_THE_WORLD"])),
    response(profile([1,2],["EUROPE"]),profile([1],["REST_OF_THE_WORLD"])),
    response(profile([1],["US"]),profile([2],["CA"]))]) {
    const result=normalizePrintifyShipping(bad, product());
    assert.equal(result.status,"unknown"); assert.deepEqual(result.variants,[]);
  }
});
test("only authoritative day-based standard timeframe is exposed",()=>{
  for(const handling_time of [{value:7,unit:"hour"}, {value:"7",unit:"day"}, {value:-2,unit:"day"}, null]){
    const result=normalizePrintifyShipping({handling_time,profiles:[profile()]},product());
    assert.equal(result.status,"available");assert.equal(result.handlingDays,null);
  }
  assert.equal(normalizePrintifyShipping({...response(profile()),handling_time:{value:3,unit:"day"}},product()).handlingDays,3);
});
test("server helper fixed GET target, repeats same provider pair only once and ignores incomplete IDs",async()=>{
  const products=[product(),product({id:"bbbbbbbbbbbbbbbbbbbbbbbb",title:"Iné"}),product({id:"cccccccccccccccccccccccc",blueprintId:undefined})];
  const calls=[];
  const result=await readPrintifyShippingEstimates(bound,catalogue(products),async(url,init)=>{
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"manual");
    assert.equal(init.credentials,"omit");assert.equal(init.cache,"no-store");assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.headers.Authorization,"Bearer "+bound.PRINTIFY_API_TOKEN);
    return json(response(profile()));
  });
  assert.deepEqual(calls,["https://api.printify.com/v1/catalog/blueprints/21/print_providers/5/shipping.json"]);
  assert.equal(result.status,"partial"); assert.equal(result.country,"SK");assert.equal(result.kind,"supplier-catalog-estimate");
  assert.deepEqual(result.products.map(p=>p.status),["available","available","unknown"]);
  assert.doesNotMatch(JSON.stringify(result),/never-return-this|Bearer|api\.printify/);
});
test("401/403 do not broaden access or retry; later provider waves remain unknown/denied",async()=>{
  const products=Array.from({length:10},(_,i)=>product({id:String(i).padStart(24,"0"),blueprintId:i+1}));
  for(const status of [401,403]){
    let calls=0;
    const result=await readPrintifyShippingEstimates(bound,catalogue(products),async()=>{calls++;return json({rawToken:"never-return-this"},status)});
    assert.equal(result.status,"unauthorized"); assert.equal(calls,3);
    assert.ok(result.products.every(p=>p.status==="unauthorized"&&p.variants.length===0));
    assert.doesNotMatch(JSON.stringify(result),/never-return-this|rawToken/);
  }
});
test("bounded unique providers: cap 8, max concurrency 3; no rates asserted for skipped pairs",async()=>{
  const products=Array.from({length:10},(_,i)=>product({id:String(i).padStart(24,"0"),blueprintId:i+1}));
  let calls=0,active=0,peak=0;
  const result=await readPrintifyShippingEstimates(bound,catalogue(products),async()=>{
    calls++;active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;return json(response(profile()));
  });
  assert.equal(calls,8);assert.ok(peak<=3);assert.equal(result.status,"partial");
  assert.deepEqual(result.products.slice(8).map(p=>p.status),["unknown","unknown"]);
});
test("redirects, rate limits, oversized or non-JSON and exception data stay unavailable",async()=>{
  for(const fetcher of [
    async()=>new Response(null,{status:302,headers:{Location:"https://evil.example/secret"}}),
    async()=>json({next:"https://evil.example/secret"},429),
    async()=>new Response("x",{headers:{"content-type":"text/html"}}),
    async()=>new Response("x",{headers:{"content-type":"application/json","content-length":"2000001"}}),
    async()=>new Response("x".repeat(2000001),{headers:{"content-type":"application/json"}}),
    async()=>{throw Error("never-return-this")},
  ]){
    const result=await readPrintifyShippingEstimates(bound,catalogue(),fetcher);
    assert.equal(result.status,"unavailable");assert.equal(result.products[0].status,"unavailable");assert.deepEqual(result.products[0].variants,[]);
    assert.doesNotMatch(JSON.stringify(result),/never-return-this|evil\.example/);
  }
});
test("no token or unverified shop no network; connected empty shop has no made-up products",async()=>{
  const never=async()=>{throw Error("must not fetch")};
  assert.equal((await readPrintifyShippingEstimates({},catalogue(),never)).status,"unconfigured");
  assert.equal((await readPrintifyShippingEstimates(bound,{status:"choose_shop"},never)).status,"unavailable");
  const empty=await readPrintifyShippingEstimates(bound,catalogue([]),never);
  assert.equal(empty.status,"connected");assert.deepEqual(empty.products,[]);
});