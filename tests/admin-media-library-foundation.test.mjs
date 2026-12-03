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

test("legacy public image keys are accepted, private paths and compatibility copies excluded",()=>{
  assert.equal(adminMediaIdentity("articles/og/old.jpg")?.url,"/media/articles/og/old.jpg");
  assert.equal(adminMediaIdentity("breeds/old.webp")?.prefix,"breeds");
  for(const key of ["articles/private/photo.webp","help/raw/photo.webp","events/safe/2026/a.jpg","articles/a/../b.webp"])assert.equal(adminMediaIdentity(key),null);
  assert.equal(inventoryMediaObject({key:"directory/2026/derived.webp",size:5,uploaded:new Date(),customMetadata:{librarySourceKey:"articles/2026/a.webp"}}),null);
});
test("exact byte hashes are stable and distinguish different bytes",async()=>{
  const {mediaContentHash}=await import("../lib/admin-media-library.ts");
  const a=await mediaContentHash(new Uint8Array([1,2,3]).buffer);
  assert.match(a,/^[a-f0-9]{64}$/);assert.equal(a,await mediaContentHash(new Uint8Array([1,2,3]).buffer));
  assert.notEqual(a,await mediaContentHash(new Uint8Array([1,2,4]).buffer));
});
test("usage lookup detects direct references and excludes longer keys and private data",async()=>{
  const {findAdminMediaUsage}=await import("../lib/admin-media-library.ts");
  const db=new DatabaseSync(":memory:");db.exec("CREATE TABLE managed_articles(id INTEGER,title TEXT,image_key TEXT,blocks_json TEXT);CREATE TABLE media_assets(id TEXT,image_key TEXT)");
  const key="articles/2026/dog.webp";
  db.prepare("INSERT INTO managed_articles VALUES(?,?,?,?)").run(1,"Direct",key,"[]");
  db.prepare("INSERT INTO managed_articles VALUES(?,?,?,?)").run(2,"Gallery",null,JSON.stringify([{url:"/media/"+key}]));
  db.prepare("INSERT INTO managed_articles VALUES(?,?,?,?)").run(3,"Not equal",key+"x","[]");
  db.prepare("INSERT INTO media_assets VALUES(?,?)").run("private",key);
  const adapter={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(statements){return statements.map(({sql,args})=>({results:db.prepare(sql).all(...args)}));}};
  const result=await findAdminMediaUsage(adapter,key);
  assert.deepEqual(result.items.map(x=>x.id).sort(),["1","2"]);assert.equal(result.truncated,false);db.close();
});

test("media migration is owner-only and pins the exact additive file",async()=>{
  const {createHash}=await import("node:crypto");
  const bytes=readFileSync(new URL("../drizzle/0186_admin_media_library.sql",import.meta.url));
  const hash=createHash("sha1").update(Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes])).digest("hex");
  const script=readFileSync(new URL("../scripts/production-d1-media-0186.mjs",import.meta.url),"utf8");
  const workflow=readFileSync(new URL("../.github/workflows/production-d1-media-0186.yml",import.meta.url),"utf8");
  assert.ok(script.includes(hash));assert.match(script,/--file/);assert.doesNotMatch(script,/migrations","apply/);
  assert.match(workflow,/workflow_dispatch:/);assert.match(workflow,/environment: production/);assert.match(workflow,/refs\/heads\/main/);
});

test("every native Admin upload registers immediately in the matching gallery without uploading again",async()=>{
 const {registerUploadedAdminMedia,ADMIN_MEDIA_PREFIXES}=await import("../lib/admin-media-library.ts");
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 sql.exec(readFileSync(new URL("../drizzle/0186_admin_media_library.sql",import.meta.url),"utf8"));
 let failures=1,heads=0;
 const db={prepare(query){return {bind(...args){return {query,args,async first(){return sql.prepare(query).get(...args)??null;}}}}},async batch(stmts){
   if(failures-->0)throw Error("Transient D1 failure");
   sql.exec("BEGIN");try{const result=stmts.map(s=>({success:true,meta:sql.prepare(s.query).run(...s.args)}));sql.exec("COMMIT");return result;}catch(e){sql.exec("ROLLBACK");throw e;}
 }};
 const bucket={async head(key){heads++;return {key,size:15,uploaded:new Date("2026-12-02"),httpMetadata:{contentType:"image/webp"},customMetadata:{originalName:"photo.webp",sha256:"a".repeat(64)}};},async put(){assert.fail("Registration must never upload again");}};
 for(const prefix of ADMIN_MEDIA_PREFIXES){
   const key=prefix+"/2026/new.webp";assert.equal(await registerUploadedAdminMedia(db,bucket,key),true,prefix);
   assert.equal(sql.prepare("SELECT COUNT(*) n FROM admin_media_library_items WHERE object_key=?").get(key).n,1);
   if(prefix!=="media-library")assert.equal(sql.prepare("SELECT COUNT(*) n FROM admin_media_library_members WHERE object_key=? AND gallery_id=?").get(key,prefix).n,1,prefix);
 }
 assert.equal(heads,ADMIN_MEDIA_PREFIXES.length+1);
 const key="articles/2026/new.webp";
 sql.prepare("DELETE FROM admin_media_library_members WHERE object_key=?").run(key);
 assert.equal(await registerUploadedAdminMedia(db,bucket,key),true);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM admin_media_library_members WHERE object_key=?").get(key).n,0);
 assert.equal(await registerUploadedAdminMedia(undefined,bucket,key),false);
 assert.equal(await registerUploadedAdminMedia(db,bucket,"safe/private.webp"),false);
 assert.equal(await registerUploadedAdminMedia(db,{...bucket,head:async()=>null},key),false);
 sql.close();
});
test("shared upload and profile-to-Facebook copy call the registration helper for all public folders",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const upload=read("app/api/admin/uploads/route.ts");
 assert.match(upload,/const catalogueRegistered=await registerUploadedAdminMedia\(db,bucket,key\)/);
 assert.match(upload,/storedBytes: body.byteLength, catalogueRegistered/);
 assert.match(read("lib/facebook-profile-image.ts"),/registerUploadedAdminMedia\(bindings.DB,bucket,key\)/);
 assert.match(read("lib/admin-image-upload.ts"),/if\(catalogueRegistered===false\)/);
});

test("gallery hierarchy preserves existing root galleries and protects nested photos", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(
      readFileSync(new URL("../drizzle/0186_admin_media_library.sql", import.meta.url), "utf8"),
    );
    db.exec(
      readFileSync(
        new URL("../drizzle/0190_admin_media_gallery_parents.sql", import.meta.url),
        "utf8",
      ),
    );
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM admin_media_library_galleries WHERE parent_id IS NULL",
        )
        .get().count,
      11,
    );
    const insert = db.prepare(
      "INSERT INTO admin_media_library_galleries(id,name,parent_id) VALUES (?,?,?)",
    );
    insert.run("story", "Príbeh", "articles");
    insert.run("facebook-folder", "Facebook", "story");
    assert.throws(() => insert.run("missing", "Chýbajúci rodič", "unknown"), /FOREIGN KEY/);
    assert.throws(
      () => db.exec("DELETE FROM admin_media_library_galleries WHERE id='story'"),
      /FOREIGN KEY/,
    );
    db.exec(`INSERT INTO admin_media_library_items(object_key,filename,mime_type,byte_size,uploaded_at)
      VALUES ('articles/2026/dog.webp','dog.webp','image/webp',25,'2026-12-03');
      INSERT INTO admin_media_library_members(gallery_id,object_key) VALUES ('facebook-folder','articles/2026/dog.webp');
      DELETE FROM admin_media_library_galleries WHERE id='facebook-folder';`);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM admin_media_library_members").get().count,
      0,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM admin_media_library_items").get().count,
      1,
    );
  } finally {
    db.close();
  }
});
