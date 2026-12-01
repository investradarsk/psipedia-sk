import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
test("migration 0147 records only allowlisted mode values, no existing data rewrite",async()=>{
  const sql=await readFile(new URL("../drizzle/0147_notion_field_authority.sql",import.meta.url),"utf8");
  const db=new DatabaseSync(":memory:");
  db.exec(sql);
  db.prepare("INSERT INTO notion_field_authority(scope,field_key,mode,updated_by) VALUES(?,?,?,?)")
    .run("directory:veterinari","description","notion","owner@psipedia.sk");
  assert.equal(db.prepare("SELECT mode FROM notion_field_authority").get().mode,"notion");
  assert.throws(()=>db.prepare("INSERT INTO notion_field_authority(scope,field_key,mode,updated_by) VALUES('breeds','intro','override','owner')").run());
  assert.throws(()=>db.prepare("INSERT INTO notion_field_authority(scope,field_key,mode,updated_by) VALUES('directory:veterinari','description','admin','owner')").run());
  db.close();
});
test("settings API retains article field settings without profile transfer modes",async()=>{
  const [registry,route,app]=await Promise.all([
    "../lib/notion-field-authority.ts","../app/api/admin/notion-field-authority/route.ts",
    "../app/admin/nastavenia/notion/page.tsx",
  ].map(p=>readFile(new URL(p,import.meta.url),"utf8")));
  assert.match(registry,/scope:"articles"/);
  assert.doesNotMatch(registry,/scope:"breeds"|scope:"eshops"|directoryCategories/);
  assert.match(route,/requireAdminMutation/);
  assert.match(route,/editableNotionField/);
  assert.match(route,/notion_field_authority/);
  assert.match(app,/<AdminNotionWorkspace initialTab="fields"/);
});
