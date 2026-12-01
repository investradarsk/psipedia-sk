import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { adminMediaIdentity, inventoryMediaObject, importAdminMediaPage } from "../lib/admin-media-library.ts";

test("public canonical image keys only", () => {
  assert.equal(adminMediaIdentity("articles/2026/example.webp").url,"/media/articles/2026/example.webp");
  for (const key of ["safe/articles/2026/a.webp","quarantine/2026/a.png","candidates/articles/2026/a.jpg","quality-missing-candidates/2026/a.webp","facebook-images/2026/a.mp4","articles/../a.webp","articles/2026/a.svg","articles/2026/a b.png","articles/2026/a.jpg?x"]) {
    assert.equal(adminMediaIdentity(key),null,key);
  }
  assert.equal(inventoryMediaObject({key:"articles/2026/a.jpg",size:5,uploaded:new Date(),httpMetadata:{contentType:"text/html"}}),null);
});

test("migration and retry preserve URLs, user metadata and membership", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(readFileSync(new URL("../drizzle/0186_admin_media_library.sql",import.meta.url),"utf8"));
  const adapter = {
    prepare(sql) {return {bind(...args){return {sql,args}}}},
    async batch(statements) {
      db.exec("BEGIN");
      try {const result=statements.map(({sql,args})=>({meta:db.prepare(sql).run(...args)})); db.exec("COMMIT"); return result;}
      catch(e){db.exec("ROLLBACK");throw e;}
    }
  };
  const key="articles/2026/a.webp";
  const bucket={async list(options){assert.equal(options.prefix,"articles/");assert.equal(options.limit,40);return {
    objects:[{key,size:10,uploaded:new Date("2026-01-01"),httpMetadata:{contentType:"image/webp"},customMetadata:{originalName:"dog.webp"}},
      {key:"articles/2026/a.svg",size:10,uploaded:new Date()}],truncated:false};}};
  assert.deepEqual(await importAdminMediaPage(adapter,bucket,"articles"),{scanned:2,eligible:1,inserted:1,nextCursor:null});
  db.prepare("UPDATE admin_media_library_items SET title=?, archived_at=? WHERE object_key=?").run("My title","2026-02-01",key);
  db.prepare("DELETE FROM admin_media_library_members WHERE object_key=?").run(key);
  assert.equal((await importAdminMediaPage(adapter,bucket,"articles")).inserted,0);
  assert.equal(db.prepare("SELECT title FROM admin_media_library_items WHERE object_key=?").get(key).title,"My title");
  assert.equal(db.prepare("SELECT count(*) n FROM admin_media_library_members").get().n,0);
  db.exec("INSERT INTO admin_media_library_galleries(id,name) VALUES ('custom','Custom')");
  db.prepare("INSERT INTO admin_media_library_members(gallery_id,object_key) VALUES ('custom',?)").run(key);
  db.exec("DELETE FROM admin_media_library_galleries WHERE id='custom'");
  assert.equal(db.prepare("SELECT count(*) n FROM admin_media_library_items").get().n,1);
  db.close();
});

test("library selection validates server receipt and never uploads bytes", async () => {
  const {reuseAdminLibraryImage}=await import("../lib/admin-media-selection.ts");
  const original=globalThis.fetch;
  try {
    let count=0;
    globalThis.fetch=async (url,options)=>{
      count++;
      assert.equal(url,"/api/admin/media-library");
      assert.equal(options.method,"POST");
      assert.deepEqual(JSON.parse(options.body),{action:"select",key:"media-library/2026/dog.webp",folder:"articles"});
      return Response.json({imageKey:"media-library/2026/dog.webp",imageUrl:"/media/media-library/2026/dog.webp",filename:"dog.webp",storedBytes:10});
    };
    const image={kind:"library",key:"media-library/2026/dog.webp",url:"/media/media-library/2026/dog.webp",name:"dog.webp",type:"image/webp",size:10,alt:"",credit:""};
    const result=await reuseAdminLibraryImage(image,"articles");
    assert.equal(result.imageKey,image.key);
    assert.equal(result.reused,true);
    assert.equal(count,1);
    globalThis.fetch=async()=>Response.json({error:"Fotografia nie je v knižnici."},{status:404});
    await assert.rejects(reuseAdminLibraryImage(image,"articles"),/Fotografia nie je v knižnici/);
    globalThis.fetch=async()=>Response.json({imageKey:image.key,imageUrl:"https://other.invalid/dog.webp",storedBytes:10});
    await assert.rejects(reuseAdminLibraryImage(image,"articles"),/Fotografia nie je dostupná/);
  } finally {globalThis.fetch=original;}
});
test("shared picker is integrated in common and special editors", () => {
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  assert.match(read("components/admin-single-image-upload.tsx"),/onLibraryFiles=/);
  assert.match(read("components/admin-gallery-dropzone.tsx"),/<AdminMediaPicker/);
  assert.match(read("components/admin-uppy-gallery-upload.tsx"),/<AdminMediaPicker/);
  for(const name of ["admin-article-block-editor","admin-breed-editor"])assert.match(read("components/"+name+".tsx"),/onLibraryFiles=/);
  for(const name of ["admin-facebook-images","admin-facebook-graphic-editor","admin-editorial-author-field","admin-section-visuals"])assert.match(read("components/"+name+".tsx"),/<AdminMediaPicker/);
  assert.match(read("app/api/admin/media-library/route.ts"),/case "select":/);
  assert.match(read("lib/admin-record-lifecycle.ts"),/adminMediaIdentity\(key\)\|\|await keyStillReferenced/);
});
