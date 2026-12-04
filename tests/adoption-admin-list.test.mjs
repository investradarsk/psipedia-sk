import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findActiveAdminNavigationItem } from "../lib/admin-navigation.ts";
import { adminProfileTypes } from "../lib/admin-profile-workspace.ts";
import { buildAdoptionAdminListQuery, listAdoptionAdminDashboard } from "../lib/adoption-admin-store.ts";
const read=(path)=>readFileSync(new URL(path,import.meta.url),"utf8"); const now=new Date("2026-09-14T12:00:00.000Z");
function row(id){return{id,name:`Pes ${id}`,slug:`pes-${id}`,status:"ACTIVE",breed_name:"Labradorský retriever",organization_name:"OZ Test",city:"Nitra",district:"Nitra",region:"Nitriansky kraj",main_image:"/images/pes.webp",description:"Dostatočne dlhý overený opis psa na adopciu, ktorý spĺňa kvalitatívne podmienky verejného indexovateľného profilu.",last_verified_at:"2026-09-10T08:00:00.000Z",published_at:"2026-09-01T08:00:00.000Z",updated_at:"2026-09-12T08:00:00.000Z"};}
function adminDatabase(filteredCount = 85){const calls=[];const lifecycle=[{status:"DRAFT",count:11,staleCount:0},{status:"ACTIVE",count:52,staleCount:6},{status:"RESERVED",count:8,staleCount:1},{status:"ADOPTED",count:24,staleCount:0},{status:"ARCHIVED",count:10,staleCount:0}];return{calls,prepare(query){const statement={bindings:[],bind(...values){this.bindings=values;calls.push({query,bindings:values});return this;},async first(){if(/status IN \('ACTIVE','RESERVED'\).*last_verified_at/.test(query))return{count:7};if(/SELECT COUNT\(\*\) AS count FROM adoption_dogs/.test(query))return{count:filteredCount};return null;},async all(){if(/GROUP BY status/.test(query))return{results:lifecycle};if(/SELECT id, name, slug, status, breed_name/.test(query)){const [limit,offset]=this.bindings.slice(-2);return{results:Array.from({length:Math.max(0,Math.min(limit,filteredCount-offset))},(_,index)=>row(offset+index+1))};}return{results:[]};},async run(){return{};}};return statement;}};}
test("admin query supports search, lifecycle filter and pagination",()=>{const query=buildAdoptionAdminListQuery({q:"Žltý Ben",status:"ACTIVE",page:2},now);assert.match(query.where,/search_text LIKE \?/);assert.match(query.where,/status = \?/);assert.deepEqual(query.bindings,["%zlty ben%","ACTIVE"]);assert.equal(query.pageSize,40);assert.equal(query.offset,40);});
test("admin query supports stale and fresh filtering",()=>{const stale=buildAdoptionAdminListQuery({freshness:"stale"},now);assert.match(stale.where,/last_verified_at IS NULL OR last_verified_at < \?/);assert.equal(stale.bindings.length,1);const fresh=buildAdoptionAdminListQuery({freshness:"fresh"},now);assert.match(fresh.where,/last_verified_at IS NOT NULL AND last_verified_at >= \?/);assert.equal(fresh.bindings[0],stale.bindings[0]);});
test("admin query combines breed, region, locality and sorting server-side",()=>{const query=buildAdoptionAdminListQuery({breed:"Labrador",region:"Nitriansky kraj",locality:"Nitra",sort:"name-asc"},now);assert.match(query.where,/breed_name LIKE \?/);assert.match(query.where,/region = \?/);assert.match(query.where,/city LIKE \?.*district LIKE \?/);assert.deepEqual(query.bindings,["%Labrador%","Nitriansky kraj","%Nitra%","%Nitra%"]);assert.equal(query.orderBy,"name COLLATE NOCASE ASC, id ASC");});
test("admin list paginates filtered results while global counts stay independent of the current page",async()=>{const db=adminDatabase();const result=await listAdoptionAdminDashboard({q:"Ben",page:2},db,now);assert.equal(result.pagination.page,2);assert.equal(result.pagination.pageSize,40);assert.equal(result.pagination.total,85);assert.equal(result.pagination.totalPages,3);assert.equal(result.items.length,40);assert.equal(result.counts.total,105);assert.equal(result.counts.DRAFT,11);assert.equal(result.counts.ACTIVE,52);assert.equal(result.counts.RESERVED,8);assert.equal(result.counts.ADOPTED,24);assert.equal(result.counts.ARCHIVED,10);assert.equal(result.counts.stale,7);assert.notEqual(result.counts.total,result.pagination.total);});
test("admin aggregation is three D1 reads, with stale counts summed from lifecycle groups",async()=>{
 const db=adminDatabase();
 const result=await listAdoptionAdminDashboard({page:1},db,now);
 assert.equal(result.counts.stale,7);
 const queries=db.calls.map(entry=>entry.query);
 assert.equal(queries.filter(q=>/GROUP BY status/.test(q)).length,1);
 assert.equal(queries.filter(q=>/last_verified_at.*FROM adoption_dogs WHERE status IN/.test(q)).length,0);
 assert.equal(queries.filter(q=>/COUNT\(\*\) AS count FROM adoption_dogs/.test(q)).length,1);
 assert.equal(queries.filter(q=>/SELECT id, name, slug, status/.test(q)).length,1);
});
test("admin list stays GET-filtered and canonical admin navigation exposes adoption without losing core links",()=>{const route=read("../app/admin/adopcie/page.tsx");const component=read("../components/admin-adoption-dashboard.tsx");const shell=read("../components/admin-shell.tsx");const navigation=read("../lib/admin-navigation.ts");const navigationComponent=read("../components/admin-navigation.tsx");assert.match(route,/requireAdminPageUser\("\/admin\/adopcie"\)/);assert.match(route,/listAdoptionAdminDashboard\(filters\)/);assert.match(route,/<AdminShell/);assert.match(component,/method="get"/);assert.doesNotMatch(component,/method="post"/);assert.match(component,/fetch\("\/api\/admin\/adoptions\/" \+ draft.id/);assert.match(component,/method: "PATCH"/);for(const [label,href] of [["Upozornenia","/admin/operations"],["Mapy","/admin/mapy"],["Nástroje","/admin/nastroje"]]){assert.equal(findActiveAdminNavigationItem(href)?.label,label);assert.equal(findActiveAdminNavigationItem(href)?.href,href);}for(const path of ["/admin/pomoc-psom","/admin/pomoc","/admin/adopcie","/admin/stratene-najdene","/admin/organizacie"]){assert.equal(findActiveAdminNavigationItem(path)?.href,"/admin/adresar",path);}assert.equal(adminProfileTypes.find(item=>item.id==="adopcia")?.href,"/admin/adopcie");assert.doesNotMatch(navigation,/label: "Operácie"/);assert.match(shell,/<AdminNavigation\s+[\s\S]*?stickyClassName=\{styles\.stickyNav\}[\s\S]*?\/>/);assert.match(shell,/signOutHref=\{chatGPTSignOutPath\("\/", user\.authProvider\)\}/);assert.match(shell,/userDisplayName=\{user\.displayName\}/);assert.match(navigationComponent,/admin-section-nav/);assert.match(navigationComponent,/aria-current=\{current \? "page" : undefined\}/);const bell=read("../components/admin-notification-preview.tsx");assert.match(shell,/<AdminNotificationPreview/);assert.match(bell,/data-testid="admin-notification-bell"/);assert.match(bell, /<Link ref=\{trigger\} href="\/admin\/operations"/);});

test("mobile adoption cards keep actions readable without horizontal table scrolling", () => {
  const ui = read("../components/admin-adoption-dashboard.tsx");
  const css = read("../components/admin-lost-found.module.css");
  assert.match(ui, /className=\{styles\.adoptionCards\}/);
  assert.match(ui, /className=\{styles\.adoptionCard\}/);
  assert.match(ui, /className=\{styles\.adoptionTableRegion\}/);
  assert.match(ui, /className=\{styles\.tableWrap\}/);
  assert.match(ui, /<AdminRecordTable/);
  assert.match(ui, /mobileCardSelect/);
  assert.match(ui, /<AdminReviewCheckbox entityType="ADOPTION"/);
  assert.match(ui, /adoptionStatusLabels\[item\.status\]/);
  assert.match(ui, /item\.organizationName/);
  assert.match(ui, /item\.stale/);
  assert.match(css, /\.adoptionCards \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /\.adoptionTableRegion \{ display: none; \}/);
  assert.match(css, /\.adoptionCards \{[\s\S]*?display: grid;/);
  assert.match(css, /\.adoptionCardActions :is\(a, button, label\) \{ min-height: 44px; \}/);
});

test("stale adoption links retain the filtered last page", async () => {
  const filtered = await listAdoptionAdminDashboard({ q: "Ben", page: 999 }, adminDatabase(), now);
  assert.deepEqual(filtered.pagination, { page: 3, pageSize: 40, total: 85, totalPages: 3 });
  assert.deepEqual(filtered.items.map((item) => item.id), [81, 82, 83, 84, 85]);

  const empty = await listAdoptionAdminDashboard({ q: "Ben", page: 999 }, adminDatabase(0), now);
  assert.deepEqual(empty.pagination, { page: 1, pageSize: 40, total: 0, totalPages: 1 });
  assert.deepEqual(empty.items, []);
});
