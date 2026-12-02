import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {inspectMediaReferences,inspectMediaRemoval,permanentlyRemoveMedia,hashLegacyMediaPage,mediaStorageStats} from "../lib/admin-media-maintenance.ts";
const key="articles/2026/unique-dog.webp";
function fixture(){
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 sql.exec(readFileSync(new URL("../drizzle/0186_admin_media_library.sql",import.meta.url),"utf8"));
 sql.exec("CREATE TABLE managed_articles(id INTEGER,blocks_json TEXT);CREATE TABLE facebook_image_posts(id TEXT,gallery_keys_json TEXT);CREATE TABLE directory_profiles(id INTEGER,image_url TEXT);CREATE TABLE arbitrary_legacy(payload TEXT)");
 sql.prepare("INSERT INTO admin_media_library_items(object_key,filename,mime_type,byte_size,uploaded_at,archived_at) VALUES (?,?,?,?,?,?)").run(key,"dog.webp","image/webp",3,"2026-01-01",new Date(Date.now()-2*86400000).toISOString());
 sql.prepare("INSERT INTO admin_media_library_members(gallery_id,object_key) VALUES ('articles',?)").run(key);
 const db={prepare(query){let args=[];const named=query.includes("?1");const q=query.replaceAll("?1",":key");const bindArgs=()=>named?[{key:args[0]}]:args;const stmt={query,bind(...v){args=v;return stmt;},async first(){return sql.prepare(q).get(...bindArgs())??null;},async all(){return {success:true,results:sql.prepare(q).all(...bindArgs())};},async run(){return {success:true,meta:sql.prepare(q).run(...bindArgs())};}};return stmt;},async batch(stmts){return Promise.all(stmts.map(s=>s.query.startsWith("DELETE")?s.run():s.all()));}};
 let exists=true;let deletes=0;const obj={size:3,etag:"etag",uploaded:new Date("2026-01-01"),customMetadata:{},async arrayBuffer(){return new Uint8Array([1,2,3]).buffer;}};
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
