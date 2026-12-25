import test from "node:test";
import assert from "node:assert/strict";
import { initialShopVariant,shopColorSize,variantForColor,variantForSize,galleryPhotos,initialPhotoForVariant,isVariantPhoto } from "../lib/shop-detail-selection.ts";
const p={id:"p",supplier:"Printify",title:"Tričko",category:"Tričká",description:"Popis",priceCents:2490,image:"https://images.printify.com/cover",live:true,variants:[
 {id:"1",label:"Black / M",available:true},{id:"2",label:"Black / L",available:true},
 {id:"3",label:"Green / M",available:false},{id:"4",label:"Green / L",available:true}],
 gallery:[{url:"black-front",variantIds:["1","2"]},{url:"black-back",variantIds:["1","2"]},{url:"green-front",variantIds:["4"]},{url:"unknown",variantIds:[]}]};
test("changing color retains valid size, otherwise picks available variant",()=>{
 assert.equal(initialShopVariant(p),"1");assert.equal(variantForColor(p,"1","Green"),"4");
 assert.equal(variantForColor(p,"2","Green"),"4");assert.equal(variantForSize(p,"4","M"),"");
 assert.equal(variantForSize(p,"1","L"),"2");
 assert.deepEqual(shopColorSize(p,"4").sizes,[{label:"M",available:false},{label:"L",available:true}]);
});
test("gallery only uses exact provider variant IDs; no association is not a match",()=>{
 assert.equal(initialPhotoForVariant(p,"4"),"green-front");assert.equal(initialPhotoForVariant(p,"1"),"black-front");
 assert.equal(isVariantPhoto(p,"4",p.gallery[0]),false);assert.equal(isVariantPhoto(p,"4",p.gallery[2]),true);
 assert.equal(isVariantPhoto(p,"4",p.gallery[3]),false);
});
test("one-image fallback and non apparel variants remain truthful",()=>{
 const q={...p,gallery:undefined,variants:[{id:"5",label:"11oz",available:true}]};
 assert.equal(shopColorSize(q,"5"),null);assert.equal(initialPhotoForVariant(q,"5"),q.image);
 assert.equal(isVariantPhoto(q,"5",galleryPhotos(q)[0]),false);
 assert.deepEqual(galleryPhotos({...q,image:null}),[]);
});
test("unavailable variants cannot be selected and duplicate labels are not split",()=>{
 assert.equal(initialShopVariant({...p,variants:[{id:"x",label:"S",available:false}]}),"");
 assert.equal(shopColorSize({...p,variants:[{id:"a",label:"Black / M",available:true},{id:"b",label:"Black / M",available:true}]},"a"),null);
});

test("a hidden variant cannot win the automatic photo or reappear in the gallery",()=>{
 const q={...p,variants:[p.variants[0],p.variants[1]]};
 assert.deepEqual(galleryPhotos(q).map(f=>f.url),["black-front","black-back","unknown"]);
 assert.equal(initialPhotoForVariant(q,"1"),"black-front");
});

test("lazy gallery respects admin variant filter, verifies exact supplier product and preserves variants", async()=>{
 const {applyLazyPrintifyMockups}=await import("../lib/shop-lazy-mockups.ts");
 const id="a".repeat(24);
 const product={id,supplier:"Printify",image:null,gallery:[],variants:[{id:"1",label:"M",available:true}],title:"Test",description:"",category:"Tričká",priceCents:1900,live:true};
 const base="https://images.printify.com/mockup/"+id+"/";
 const chosen=applyLazyPrintifyMockups(product,{status:"ready",images:[
  {src:base+"1/123/back.jpg",variantIds:[1],position:"back"},
  {src:base+"1/123/front.jpg",variantIds:[1],position:"front",isDefault:true},
  {src:base+"2/123/hidden.jpg",variantIds:[2]},
  {src:"https://images.printify.com/mockup/"+"b".repeat(24)+"/1/bad.jpg",variantIds:[]},
  {src:"https://evil.example/false.jpg",variantIds:[1]},
 ]});
 assert.equal(chosen.image,base+"1/123/front.jpg");
 assert.equal(chosen.gallery.length,2);
 assert.deepEqual(chosen.variants,product.variants);
 assert.equal(chosen.priceCents,1900);
 assert.equal(initialPhotoForVariant(chosen,"1"),chosen.image);
});
test("lazy mockup queue deduplicates visible IDs, bounds concurrency, and retries transient failures once",async()=>{
 const {createLazyMockupQueue}=await import("../lib/shop-lazy-mockups.ts");
 const ids=Array.from({length:101},(_,i)=>(i+1).toString(16).padStart(24,"0"));
 const calls=new Map(),updates=new Map();
 let active=0,peak=0,done;
 const finished=new Promise(resolve=>{done=resolve;});
 const queue=createLazyMockupQueue(async id=>{
  active++;peak=Math.max(peak,active);calls.set(id,(calls.get(id)??0)+1);
  await new Promise(resolve=>setTimeout(resolve,2));active--;
  if(id===ids[0]&&calls.get(id)===1)return {status:"rate_limited"};
  if(id===ids[1])return {status:"unavailable"};
  return {status:"connected",images:[]};
 },(id,state)=>{
  updates.set(id,state.status);
  if(ids.slice(0,8).every(id=>updates.get(id)==="ready"||updates.get(id)==="unavailable"))done();
 },{retryDelayMs:1});
 // A 101-product catalogue only requests the eight actually intersecting;
 // duplicate category/card/detail visibility and invalid IDs add no requests.
 for(const id of ids.slice(0,8)){queue.request(id);queue.request(id);}
 queue.request("../../unsafe");
 await finished;
 assert.ok(peak<=4);assert.equal(calls.size,8);assert.equal(calls.get(ids[0]),2);
 assert.equal(calls.get(ids[1]),2);assert.equal(updates.get(ids[1]),"unavailable");
 assert.ok(ids.slice(2,8).every(id=>calls.get(id)===1));queue.close();
});
