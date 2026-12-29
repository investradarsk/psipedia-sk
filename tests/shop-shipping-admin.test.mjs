import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=path=>readFileSync(path,"utf8");
test("shipping estimates remain authenticated, read-only and no-store",()=>{
 const route=read("app/api/admin/eshop/shipping/route.ts");
 assert.ok(route.indexOf("await getAdminApiUser()")<route.indexOf("await readPrintifyCatalogue("));
 assert.match(route,/export async function GET/);
 assert.doesNotMatch(route,/export async function (?:POST|PUT|PATCH|DELETE)/);
 assert.match(route,/"Cache-Control":"no-store"/);
 assert.match(route,/readPrivateSupplierShipping\(catalogue\)/);
 assert.doesNotMatch(route,/readPrivateSupplierProducts|readPrintfulCatalogue|readEcbUsdRate/);
});
test("admin shipping inspection is manual, no address or checkout dispatch",()=>{
 const ui=read("components/admin-shop-shipping.tsx");
 assert.match(ui,/@tanstack\/react-query/);
 assert.match(ui,/enabled:false,retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false/);
 assert.match(ui,/method:"GET"/);
 assert.match(ui,/shipping\.refetch\(\)/);
 assert.match(ui,/Nejde o cenu dopravy pre zákazníka/);
 assert.doesNotMatch(ui,/localStorage|sessionStorage|method:"POST"|\/orders/);
 const page=read("app/admin/eshop/eshop-client.tsx");
 assert.match(page,/<AdminShopShipping\s*\/>/);
});
