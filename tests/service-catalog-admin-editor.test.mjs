import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
import {catalogEditorItems,eligibleProfileServiceItems} from "../lib/service-catalog-admin-editor-view.ts";
import {serviceCatalog} from "../lib/service-catalog-contract.ts";
const view=read("lib/service-catalog-admin-editor-view.ts");
const page=read("app/admin/sluzby-pre-psov/katalog/page.tsx");
const profile=read("components/admin-service-profile-values.tsx");
const catalog=read("components/admin-service-catalog-workspace.tsx");
const directory=read("app/admin/adresar/[id]/page.tsx");
test("catalog and profile are separate authenticated Admin V3 surfaces",()=>{
 assert.match(page,/requireAdminPageUser/);
 assert.match(page,/AdminShell/);
 assert.match(directory,/requireAdminPageUser/);
 assert.match(directory,/AdminServiceProfileValues/);
 assert.match(catalog,/EditorWorkspace/);
 assert.match(view,/source:"built_in"/);
 assert.match(view,/source:"admin"/);
});
test("canonical writes do not depend on Notion mirror activation",()=>{
 for(const p of [page,directory]){
  assert.match(p,/SERVICE_CATALOG_ADMIN_WRITES_ENABLED/);
  assert.match(p,/SERVICE_CATALOG_ADMIN_WRITES_ENABLED/);
  assert.match(p,/=== "true"|==="true"/);
 }
 for(const p of [page,directory,profile,catalog]){
  assert.doesNotMatch(p,/migrations apply|wrangler deploy|notion.*(push|write)|\bDELETE FROM\b/i);
 }
 assert.match(catalog,/disabled={!writeEnabled/);
 assert.match(profile,/disabled={!writeEnabled/);
});
test("unknown remains absent and can be reset only by the guarded CAS endpoint",()=>{
 assert.match(profile,/selectionForEditor\(savedValue\)/);
 assert.match(profile,/json\.selection!\.choice==="unknown"/);
 assert.match(profile,/<option value="unknown">Neznáme<\/option>/);
 assert.match(profile,/expectedVersion:saved\[item.id\]\?\.version\?\?0/);
});
test("active entries are selectable independently of Notion state",()=>{
 assert.match(view,/item.status==="ACTIVE"/);
 assert.match(profile,/x.kind==="service"/);
 assert.match(catalog,/item.status!=="RETIRED"/);
});

test("navigation and cancel do not silently discard draft values",()=>{
 const workspace=read("components/admin-editor-workspace.tsx");
 assert.match(catalog,/actions=\{\(requestClose\)=>\s*<EditorActionBar/);
 assert.match(catalog,/onClick=\{requestClose\}>Zrušiť/);
 assert.match(workspace,/if \(dirty\) setConfirmClose\(true\)/);
 assert.match(workspace,/EditorUnsavedChangesGuard/);
 assert.match(profile,/useAdminEditorNavigationGuard\(\{dirty:changed\.length>0\}\)/);
 assert.match(profile,/<EditorUnsavedChangesGuard active=\{changed\.length>0\}/);
});
test("Services profile delegates its single feedback status to shared EditorActionBar",()=>{const workspace=read("components/admin-editor-workspace.tsx");assert.doesNotMatch(profile,/<span role="status">|<span aria-live="polite" aria-atomic="true">/);assert.match(profile,/<EditorActionBar message=\{message\}/);assert.match(workspace,/\<AdminEditorFooter/);const footer=read("components/admin-editor-footer.tsx");assert.match(footer,/className=\{styles\.status\} role="status" aria-live="polite"/);});
test("simple catalog retains CAS, auth and multi-category inputs",()=>{
 const route=read("app/api/admin/service-catalog/options/[id]/route.ts");
 assert.match(catalog,/expectedVersion:editing!.version/);
 assert.match(catalog,/action:"edit"/);
 assert.match(catalog,/draft.categories/);
 assert.match(catalog,/Uložiť/);
 assert.doesNotMatch(catalog,/recordCatalogMirrorOutcome\(|service_catalog_admin_notion_receipts/);
 assert.match(route,/requireAdminMutation\(request\)/);
});
test("active options appear across all their categories",()=>{
 const dynamic=(id,status,mirror)=>({id:"attr.admin."+id.repeat(32),kind:"attribute",label:"Test "+id,
   group:"Audit",meaning:"Explicit",categories:["veterinari","treneri"],status,notionMirrorStatus:mirror,version:1});
 const options=catalogEditorItems([dynamic("a","ACTIVE","PENDING"),dynamic("b","ACTIVE","SYNCED"),dynamic("c","DRAFT","PENDING"),dynamic("d","RETIRED","SYNCED")]);
 for(const category of ["veterinari","treneri"]){
  const eligible=eligibleProfileServiceItems(options,category);
  assert.ok(eligible.some(x=>x.id===dynamic("a","ACTIVE","PENDING").id));
  assert.ok(eligible.some(x=>x.id===dynamic("b","ACTIVE","SYNCED").id));
  assert.ok(!eligible.some(x=>x.id===dynamic("c","DRAFT","PENDING").id));
  assert.ok(!eligible.some(x=>x.id===dynamic("d","RETIRED","SYNCED").id));
 }
});

test("runtime dynamic attribute eligibility requires ACTIVE but not Notion SYNCED",()=>{
 const dynamic=(id,status,mirror)=>({
  id:"attr.admin."+id.repeat(32),kind:"attribute",label:"Test attribute "+id,
  group:"Audit",meaning:"Explicit test-only tri-state property.",
  categories:["veterinari"],status,notionMirrorStatus:mirror,version:1,
 });
 const draft=dynamic("a","DRAFT","PENDING");
 const pending=dynamic("b","ACTIVE","PENDING");
 const approved=dynamic("c","ACTIVE","SYNCED");
 const retired=dynamic("d","RETIRED","SYNCED");
 const different={...dynamic("e","ACTIVE","SYNCED"),categories:["treneri"]};
 const eligible=eligibleProfileServiceItems(catalogEditorItems([draft,pending,approved,retired,different]),"veterinari");
 assert.equal(eligible.some(x=>x.id===draft.id),false);
 assert.equal(eligible.some(x=>x.id===pending.id),true);
 assert.equal(eligible.some(x=>x.id===approved.id),true);
 assert.equal(eligible.some(x=>x.id===retired.id),false);
 assert.equal(eligible.some(x=>x.id===different.id),false);
 assert.equal(eligible.find(x=>x.id===approved.id)?.valueKind,"tri_state");
 assert.ok(eligible.some(x=>x.source==="built_in"&&x.kind==="attribute"));
});

test("Services V3 catalog sync runs without routine Notion controls",()=>{
 const scheduler=read("worker/index.ts");
 assert.match(scheduler,/controller\.cron === ADMIN_PUSH_CRON && env\.SERVICE_CATALOG_NOTION_AUTO_ENABLED==="true"/);
 assert.match(scheduler,/runSimpleServiceCatalogSync\(\{/);
 assert.match(scheduler,/db:env\.DB,env,maxWrites:8/);
 assert.doesNotMatch(scheduler,/runServicesV3CatalogAutoSweep\(\{/);
 assert.doesNotMatch(catalog,/Skontrolovať Notion/);
 assert.doesNotMatch(catalog,/>Schváliť<\/AdminActionButton>/);
});

test("all catalog entries are editable while original IDs and kinds stay stable",()=>{
  const original=serviceCatalog[0];
  const overlay={id:original.id,label:"Upravený názov služby",categories:["veterinari","fyzioterapia"],
    group:original.group,meaning:original.meaning,version:3};
  const [item]=catalogEditorItems([], [overlay]).filter(x=>x.id===original.id);
  assert.equal(item.id,original.id);
  assert.equal(item.label,overlay.label);
  assert.deepEqual(item.categories,overlay.categories);
  assert.equal(item.version,3);
  assert.equal(item.source,"built_in");
  assert.ok(eligibleProfileServiceItems([item],"fyzioterapia").some(x=>x.id===original.id));
  assert.match(catalog,/item.source==="built_in"\?builtinOverridesEnabled:item.status==="ACTIVE"/);
  assert.match(catalog,/const mayInlineEdit=.*mayEdit\(item\)&&item.version!==null/);
  assert.match(catalog,/const mayRetire=/);
  assert.match(catalog,/const body=isEdit[\s\S]*?action:"edit",expectedVersion:editing!\.version/);
  assert.match(catalog,/: \{\.\.\.fields,kind:draft\.kind\}/);
  assert.match(catalog,/selected.source==="admin"&&\s*<AdminActionButton variant="destructive"/);
});

test("Admin resolves only the current club's linked breed names, independently of editable V3 choices",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec(`CREATE TABLE managed_breeds (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE breed_directory_relations (breed_id INTEGER, profile_id INTEGER);
    INSERT INTO managed_breeds VALUES (1,'Puli'),(2,'Komondor'),(3,'Briard');
    INSERT INTO breed_directory_relations VALUES (1,590),(2,590),(3,591),(2,590);`);
  const query=directory.match(/\x60(SELECT DISTINCT b\.name FROM breed_directory_relations[\s\S]*?)\x60/)?.[1];
  assert.ok(query);
  assert.deepEqual(db.prepare(query).all(590).map(row=>row.name),["Komondor","Puli"]);
  assert.deepEqual(db.prepare(query).all(591).map(row=>row.name),["Briard"]);
  assert.deepEqual(db.prepare(query).all(592),[]);
 } finally { db.close(); }
 assert.match(directory,/serviceEntries\.some\(item => item\.id === "attr\.breedclub\.breeds"\)/);
 assert.match(directory,/linkedBreedNames=\{linkedBreedNames\}/);
 assert.match(profile,/linkedBreedNames\.join\(", "\)/);
 assert.match(profile,/Žiadne prepojené plemená\./);
 assert.match(profile,/Prepojené plemená sa nepodarilo načítať\./);
 assert.doesNotMatch(profile.split("async function save()")[1].split("return <section")[0],/linkedBreedNames/);
});
