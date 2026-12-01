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
