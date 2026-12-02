import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {inspectMediaReferences,inspectMediaRemoval,permanentlyRemoveMedia,hashLegacyMediaPage,mediaStorageStats,setMediaArchived,mediaPurgeEnabled} from "../lib/admin-media-maintenance.ts";
const key="articles/2026/unique-dog.webp";
function fixture(){
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 sql.exec(readFileSync(new URL("../drizzle/0186_admin_media_library.sql",import.meta.url),"utf8"));
 sql.exec("CREATE TABLE managed_articles(id INTEGER,blocks_json TEXT);CREATE TABLE facebook_image_posts(id TEXT,gallery_keys_json TEXT);CREATE TABLE directory_profiles(id INTEGER,image_url TEXT);CREATE TABLE arbitrary_legacy(payload TEXT);CREATE TABLE managed_breeds(id INTEGER,image_url TEXT);CREATE TABLE managed_events(id INTEGER,image_url TEXT);CREATE TABLE help_cases(id INTEGER,image_url TEXT);CREATE TABLE adoption_dogs(id INTEGER,main_image TEXT);CREATE TABLE lost_found_dog_reports(id INTEGER,main_image TEXT);CREATE TABLE help_organizations(id INTEGER,image_url TEXT);CREATE TABLE managed_eshops(id INTEGER,logo_url TEXT)");
 sql.prepare("INSERT INTO admin_media_library_items(object_key,filename,mime_type,byte_size,uploaded_at,archived_at) VALUES (?,?,?,?,?,?)").run(key,"dog.webp","image/webp",3,"2026-01-01",new Date(Date.now()-2*86400000).toISOString());
 sql.prepare("INSERT INTO admin_media_library_members(gallery_id,object_key) VALUES ('articles',?)").run(key);
 const db={prepare(query){let args=[];const named=query.includes("?1");const q=query.replaceAll("?1",":key");const bindArgs=()=>named?[{key:args[0]}]:args;const stmt={query,bind(...v){args=v;return stmt;},async first(){return sql.prepare(q).get(...bindArgs())??null;},async all(){return {success:true,results:sql.prepare(q).all(...bindArgs())};},async run(){return {success:true,meta:sql.prepare(q).run(...bindArgs())};}};return stmt;},async batch(stmts){return Promise.all(stmts.map(s=>s.query.startsWith("DELETE")?s.run():s.all()));}};
 let exists=true;let deletes=0;const obj={key,size:3,etag:"etag",uploaded:new Date("2026-01-01"),customMetadata:{},async arrayBuffer(){return new Uint8Array([1,2,3]).buffer;}};
 const bucket={async head(k){return k===key&&exists?obj:null;},async get(k){return this.head(k);},async delete(k){assert.equal(k,key);exists=false;deletes++;}};
 return {sql,db,bucket,deletes:()=>deletes};
}
test("checks legacy JSON and Facebook galleries; catalogue memberships do not prevent cleanup",async()=>{
 const f=fixture();assert.deepEqual(await inspectMediaReferences(f.db,key),[]);
 f.sql.prepare("INSERT INTO arbitrary_legacy VALUES (?)").run(JSON.stringify({old:"https://psipedia.sk/media/"+key}));
 f.sql.prepare("INSERT INTO facebook_image_posts VALUES (?,?)").run("draft",JSON.stringify([key]));
 const result=await inspectMediaRemoval(f.db,f.bucket,key);
 assert.equal(result.canDelete,false);assert.deepEqual(result.references.sort(),["arbitrary_legacy","facebook_image_posts"]);
 assert.equal((await permanentlyRemoveMedia(f.db,f.bucket,key)).deleted,false);assert.equal(f.deletes(),0);f.sql.close();
});
test("active and recent trash items cannot be deleted; missing canonical schema fails closed",async()=>{
 const f=fixture();f.sql.exec("UPDATE admin_media_library_items SET archived_at=NULL");
 assert.equal((await inspectMediaRemoval(f.db,f.bucket,key)).canDelete,false);
 f.sql.prepare("UPDATE admin_media_library_items SET archived_at=?").run(new Date().toISOString());
 assert.equal((await inspectMediaRemoval(f.db,f.bucket,key)).canDelete,false);
 f.sql.exec("DROP TABLE facebook_image_posts");await assert.rejects(inspectMediaRemoval(f.db,f.bucket,key),/Canonical reference tables missing/);assert.equal(f.deletes(),0);f.sql.close();
});
test("eligible archived source is removed only after reference verification; R2 absence and catalogue cleanup confirmed",async()=>{
 const f=fixture();const result=await permanentlyRemoveMedia(f.db,f.bucket,key);assert.equal(result.deleted,true);assert.equal(f.deletes(),1);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_media_library_items").get().n,0);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_media_library_members").get().n,0);f.sql.close();
});
test("legacy hashing reads bytes without replacing image and reports catalogue statistics",async()=>{
 const f=fixture();const r=await hashLegacyMediaPage(f.db,f.bucket);assert.equal(r.hashed,1);assert.equal(f.deletes(),0);assert.match(f.sql.prepare("SELECT sha256 FROM admin_media_library_items").get().sha256,/^[a-f0-9]{64}$/);const stats=await mediaStorageStats(f.db);assert.equal(stats.bytes,3);assert.equal(stats.trash_items,1);assert.equal(stats.unhashed,0);f.sql.close();
});

test("V2 photo workspace retains bounded selection, contextual operations and reserved favorites",()=>{
 const ui=readFileSync(new URL("../components/admin-media-library.tsx",import.meta.url),"utf8");
 const api=readFileSync(new URL("../app/api/admin/media-library/route.ts",import.meta.url),"utf8");
 const picker=readFileSync(new URL("../components/admin-media-picker.tsx",import.meta.url),"utf8");
 for(const token of ["data-media-library-v2","data-view={view}","data-fit={fit}","event.shiftKey","event.ctrlKey","onDragStart","onDrop","<AdminDrawer","<AdminModalDialog","selected.length>0","Načítať ďalších 48","reviewOnly"])assert.ok(ui.includes(token),token);
 assert.match(api,/case "favorite":/);assert.match(api,/case "bulk-edit":/);assert.match(api,/Object.hasOwn\(fields,field\)/);assert.match(api,/id==="favorites"/);assert.match(api,/b.keys.length>48/);
 assert.match(picker,/selectedStrip/);assert.match(picker,/facebookCompatible/);assert.match(picker,/Načítať ďalších 48/);
});

test("visual similarity is bounded, deterministic and separate from exact duplicates",async()=>{
 const {differenceHash,compareVisualHashes}=await import("../lib/admin-media-visual-similarity.ts");
 const pixels=new Uint8ClampedArray(9*8*4);
 for(let y=0;y<8;y++)for(let x=0;x<9;x++){const i=(y*9+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=240-x*20;pixels[i+3]=255;}
 const hash=differenceHash(pixels);assert.equal(hash,"1".repeat(64));
 const near="0"+"1".repeat(63),different="0".repeat(64);
 const result=compareVisualHashes([{key:"a",hash},{key:"b",hash:near},{key:"c",hash:different}]);
 assert.deepEqual(result.pairs,[{left:"a",right:"b",distance:1}]);
 assert.throws(()=>compareVisualHashes(Array.from({length:49},(_,i)=>({key:String(i),hash}))),/limit/);
 assert.equal(compareVisualHashes(Array.from({length:12},(_,i)=>({key:String(i),hash}))).truncated,true);
});

test("media assignment target roles match actual editors and require numeric same-origin paths",async()=>{
 const {rolesForTarget,validTransferDestination}=await import("../lib/admin-media-targets.ts");
 assert.deepEqual(rolesForTarget("directory","veterinari",1),["cover"]);
 assert.deepEqual(rolesForTarget("directory","chovatelske-stanice",3),["gallery"]);
 assert.deepEqual(rolesForTarget("articles","",2),[]);
 assert.deepEqual(rolesForTarget("articles","",1),["cover","og"]);
 assert.deepEqual(rolesForTarget("eshops","",1),["logo"]);
 assert.deepEqual(rolesForTarget("events","",1),["cover"]);
 assert.equal(validTransferDestination("/admin/clanky/2449","og"),true);
 for(const path of ["https://other.invalid/admin/clanky/2449","/admin/clanky/novy","/admin/clanky/2449?x=1","/admin/plemena/5","/admin/clanky/0"])assert.equal(validTransferDestination(path,"og"),false);
 assert.equal(validTransferDestination("/admin/facebook-obrazky","facebook"),true);
});
test("transfer is bound to the exact editor, expiring, ordered and validates media keys and count",async()=>{
 const {validateMediaTransfer,MEDIA_TRANSFER_TTL}=await import("../lib/admin-media-transfer.ts");
 const now=Date.now(),image={kind:"library",key:"articles/2026/dog.webp",url:"/media/articles/2026/dog.webp",name:"dog.webp",type:"image/webp",size:10,alt:"dog",credit:""};
 const second={...image,key:"articles/2026/dog2.webp",url:"/media/articles/2026/dog2.webp"};
 const transfer={token:"12345678-1234-1234-1234-123456789abc",path:"/admin/plemena/5",role:"gallery",images:[image,second],createdAt:now};
 assert.deepEqual(validateMediaTransfer(transfer,transfer.path,now)?.images,[image,second]);
 assert.equal(validateMediaTransfer(transfer,"/admin/plemena/6",now),null);
 assert.equal(validateMediaTransfer(transfer,transfer.path,now+MEDIA_TRANSFER_TTL+1),null);
 assert.equal(validateMediaTransfer({...transfer,role:"cover"},transfer.path,now),null);
 assert.equal(validateMediaTransfer({...transfer,images:[image,image]},transfer.path,now),null);
 assert.equal(validateMediaTransfer({...transfer,images:[{...image,url:"https://other.invalid/dog.webp"}]},transfer.path,now),null);
 assert.equal(validateMediaTransfer({...transfer,images:[{...image,key:"safe/a.webp"}]},transfer.path,now),null);
 assert.equal(validateMediaTransfer({...transfer,path:"/admin/facebook-obrazky",role:"facebook",images:[{...image,type:"image/avif"}]},"/admin/facebook-obrazky",now),null);
});
test("gallery append validates server receipts, preserves existing order and avoids duplicates",async()=>{
 const {prepareGalleryAppend}=await import("../lib/admin-media-append.ts");
 const original=globalThis.fetch;
 const image={kind:"library",key:"articles/2026/dog.webp",url:"/media/articles/2026/dog.webp",name:"dog.webp",type:"image/webp",size:10,alt:"dog",credit:""};
 const second={...image,key:"articles/2026/other.webp",url:"/media/articles/2026/other.webp"};
 const current=["/media/articles/2026/old.webp",image.url];
 try{globalThis.fetch=async(_url,options)=>{const body=JSON.parse(options.body);return Response.json({imageKey:body.key,imageUrl:"/media/"+body.key,filename:"photo.webp",storedBytes:10});};
 assert.deepEqual(await prepareGalleryAppend(current,[image,second],3),[...current,second.url]);
 assert.deepEqual(current,["/media/articles/2026/old.webp",image.url]);
 await assert.rejects(prepareGalleryAppend(current,[second],2),/limit/);
 globalThis.fetch=async()=>Response.json({error:"Missing"},{status:404});
 await assert.rejects(prepareGalleryAppend(current,[second],3),/Missing/);
 }finally{globalThis.fetch=original;}
});
test("media transfer is wired to all nine existing content editors and Facebook without direct publish",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 for(const n of ["directory","adoption","lost-found","breed","event","help","organization","eshop","article"]){
  const editor=read("components/admin-"+n+"-editor.tsx");assert.match(editor,/<AdminMediaHandoff/);assert.match(editor,/throwOnFailure/);
 }
 const fb=read("components/admin-facebook-images.tsx");assert.match(fb,/applyLibraryTransfer\(role,images,true\)/);assert.match(fb,/setGraphicOpen\(role==="graphic"\)/);
 const dialog=read("components/admin-media-assign-dialog.tsx");assert.match(dialog,/storeMediaTransfer/);
 const handoff=read("components/admin-media-handoff.tsx");assert.match(handoff,/await onApply\(current.role,current.images\)/);assert.doesNotMatch(handoff,/fetch\(|\/api\/admin\/articles|\/api\/admin\/facebook-images/);
});

test("permanent deletion requires explicit server opt-in; archive is idempotent and restore verifies R2",async()=>{
 assert.equal(mediaPurgeEnabled("1"),true);
 for(const value of [undefined,"true","0",true,1])assert.equal(mediaPurgeEnabled(value),false);
 const f=fixture();const original=f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at;
 await setMediaArchived(f.db,f.bucket,key,true);
 assert.equal(f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at,original);
 await assert.rejects(setMediaArchived(f.db,{...f.bucket,head:async()=>null},key,false),/Original media not verified/);
 await setMediaArchived(f.db,f.bucket,key,false);
 assert.equal(f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at,null);
 f.sql.close();
});
test("purge claim prevents concurrent restore and retains lock on ambiguous R2 response",async()=>{
 const f=fixture();const before=f.bucket.delete;
 f.bucket.delete=async(k)=>{await assert.rejects(setMediaArchived(f.db,f.bucket,key,false),/purge locked/);await before(k);throw Error("Lost R2 response");};
 await assert.rejects(permanentlyRemoveMedia(f.db,f.bucket,key),/Lost R2 response/);
 assert.equal(f.deletes(),1);
 assert.match(f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at,/^purge:/);
 assert.equal((await permanentlyRemoveMedia(f.db,f.bucket,key)).deleted,false);
 assert.equal(f.deletes(),1);await assert.rejects(setMediaArchived(f.db,f.bucket,key,false),/purge locked/);f.sql.close();
});
test("reference created during claim blocks deletion and releases original archive state",async()=>{
 const f=fixture();const original=f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at;
 const originalHead=f.bucket.head;let added=false;
 f.bucket.head=async(k)=>{if(!added&&f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at.startsWith("purge:")){added=true;f.sql.prepare("INSERT INTO managed_eshops VALUES (?,?)").run(1,"/media/"+key);}return originalHead(k);};
 const result=await permanentlyRemoveMedia(f.db,f.bucket,key);assert.equal(result.deleted,false);assert.deepEqual(result.references,["managed_eshops"]);assert.equal(f.deletes(),0);
 assert.equal(f.sql.prepare("SELECT archived_at FROM admin_media_library_items").get().archived_at,original);f.sql.close();
});
