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
