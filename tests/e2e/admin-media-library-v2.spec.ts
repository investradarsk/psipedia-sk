import {test,expect,type Page} from "@playwright/test";

const photos=Array.from({length:50},(_,i)=>({object_key:"articles/2026/e2e-"+i+".webp",image_url:"/media/articles/2026/e2e-"+i+".webp",filename:"e2e-"+i+".webp",title:"Test foto "+String(i+1).padStart(2,"0"),alt_text:"Testovací obrázok",credit:"",credit_url:"",mime_type:"image/webp",byte_size:12000+i,uploaded_at:"2026-01-01T00:00:00Z",width:800,height:600,archived_at:null,sha256:null,favorite:0}));
const galleries=[{id:"articles",name:"Články",count:50,bytes:600000,source_prefix:"articles"},{id:"breeds",name:"Plemená",count:0,bytes:0,source_prefix:"breeds"}];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#b9d1c1"/><circle cx="80" cy="60" r="32" fill="#235743"/></svg>';

async function fixture(page:Page){
 const operations:string[]=[];
 await page.addInitScript(()=>localStorage.setItem("psipedia-cookie-consent","necessary"));
 await page.route("**/media/articles/2026/e2e-*.webp*",route=>route.fulfill({contentType:"image/svg+xml",body:svg}));
 await page.route("**/api/admin/media-library/targets?*",route=>route.fulfill({json:{items:[{id:973061,title:"Testovací článok",detail:"Články",path:"/admin/clanky/973061",roles:["cover","og"]}]}}));
 await page.route("**/api/admin/media-library**",async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname!=="/api/admin/media-library")return route.fallback();
  if(request.method()==="POST"){
   const input=request.postDataJSON();operations.push(input.action);
   if(input.action==="select")return route.fulfill({json:{imageKey:input.key,imageUrl:"/media/"+input.key,filename:"photo.webp",storedBytes:12000}});
   return route.fulfill({status:403,json:{error:"Unexpected fixture mutation"}});
  }
  if(url.searchParams.has("storage"))return route.fulfill({json:{items:51,bytes:612000,trash_items:1,trash_bytes:12000,unhashed:50,duplicates:{groups:0,copies:0,potential_bytes:0},purgeEnabled:false}});
  const offset=Number(url.searchParams.get("offset")||0);
  const items=url.searchParams.get("archived")==="1"?[{...photos[0],title:"Test kôš",archived_at:"2026-01-01T00:00:00Z"}]:photos;
  return route.fulfill({json:{items:items.slice(offset,offset+48),galleries,total:items.length,offset,limit:48}});
 });
 return operations;
}

test.beforeEach(({baseURL})=>test.skip(!baseURL||!["localhost","127.0.0.1","::1"].includes(new URL(baseURL).hostname),"Only isolated local fixture"));

test("library grid, filters, incremental loading and detail fit desktop and mobile; purge disabled outside maintenance",async({page},info)=>{
 const operations=await fixture(page);
 await page.goto("/admin/media",{waitUntil:"domcontentloaded"});
 const library=page.locator("[data-media-library-v2]");
 await expect(library).toBeVisible();
 const first=library.getByRole("button",{name:"Vybrať Test foto 01",exact:true});
 await expect(first).toBeEnabled();
 await library.getByRole("button",{name:"Zoznam",exact:true}).click();
 await expect(library.locator('[data-view="list"]')).toBeVisible();
 await library.getByRole("button",{name:"Mriežka",exact:true}).click();
 await library.getByRole("button",{name:"Filtre",exact:true}).click();
 await expect(library.getByLabel("Orientácia")).toBeVisible();
 await library.getByRole("button",{name:"Filtre",exact:true}).click();
 await library.getByLabel("Veľkosť náhľadov").selectOption("large");
 await library.getByRole("button",{name:"Načítať ďalších 48"}).click();
 await expect(library.getByRole("button",{name:"Vybrať Test foto 50",exact:true})).toBeEnabled();
 await first.click();
 await expect(library.getByRole("region",{name:"Akcie výberu"})).toContainText("1 vybraných");
 await library.getByRole("button",{name:"Vybrať Test foto 02",exact:true}).click();
 await expect(library.getByRole("region",{name:"Akcie výberu"})).toContainText("2 vybraných");
 await library.getByRole("button",{name:"Zrušiť výber"}).click();
 await library.getByRole("button",{name:"Detail: Test foto 01",exact:true}).click();
 const drawer=page.getByRole("dialog",{name:"Detail fotografie"});
 await expect(drawer).toBeVisible();
 await drawer.getByRole("button",{name:"Zavrieť panel"}).click();
 await expect(drawer).toBeHidden();
 if(info.project.name==="mobile-chromium")await page.setViewportSize({width:320,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual((await page.viewportSize())!.width+1);
 await library.getByRole("button",{name:/^Kôš/}).click();
 await expect(library.getByRole("button",{name:"Vybrať Test kôš"})).toBeEnabled();
 await expect(library.getByRole("button",{name:/Vyprázdniť najviac/})).toBeDisabled();
 expect(operations).toEqual([]);
});

test("article target selection preserves role and image in a same-tab handoff without saving",async({page})=>{
 const operations=await fixture(page);
 // Destination document stub: test the exact navigation and transfer payload,
 // not a real article write or a production request.
 await page.route("**/admin/clanky/973061?mediaTransfer=*",route=>route.fulfill({contentType:"text/html",body:"<html><title>Local destination</title><body>Local destination</body></html>"}));
 await page.goto("/admin/media",{waitUntil:"domcontentloaded"});
 const library=page.locator("[data-media-library-v2]");
 await library.getByRole("button",{name:"Vybrať Test foto 01",exact:true}).click();
 await library.getByRole("button",{name:"Priradiť k obsahu",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Priradiť fotografie k obsahu"});
 await dialog.getByLabel("Agenda").selectOption("articles");
 await dialog.getByLabel("Názov alebo ID záznamu").fill("Testovací");
 await dialog.getByRole("button",{name:/Testovací článok/}).click();
 await dialog.getByRole("radio",{name:"OG obrázok"}).check();
 await dialog.getByRole("button",{name:"Otvoriť editor s výberom"}).click();
 await expect(page).toHaveURL(/\/admin\/clanky\/973061\?mediaTransfer=/);
 const handoff=await page.evaluate(()=>{const token=new URL(location.href).searchParams.get("mediaTransfer");return JSON.parse(sessionStorage.getItem("psipedia-media-transfer:"+token)||"null");});
 expect(handoff.role).toBe("og");expect(handoff.path).toBe("/admin/clanky/973061");expect(handoff.images.map((image:{key:string})=>image.key)).toEqual([photos[0].object_key]);expect(operations).toEqual([]);
});

test("Facebook handoff prepares ordered unsaved gallery in real local editor without publishing",async({page})=>{
 const operations=await fixture(page);
 const writes:string[]=[];
 await page.route("**/api/admin/facebook-images**",route=>{
  if(route.request().method()==="GET")return route.continue();
  writes.push(route.request().method()+" "+route.request().url());return route.fulfill({status:403,json:{error:"No real writes in fixture"}});
 });
 await page.goto("/admin/media",{waitUntil:"domcontentloaded"});
 const library=page.locator("[data-media-library-v2]");
 await library.getByRole("button",{name:"Vybrať Test foto 01",exact:true}).click();
 await library.getByRole("button",{name:"Vybrať Test foto 02",exact:true}).click();
 await library.getByRole("button",{name:"Facebook príspevok",exact:true}).click();
 await expect(page).toHaveURL(/\/admin\/facebook-obrazky\?mediaTransfer=/);
 const banner=page.locator("[data-media-transfer-banner]");
 await expect(banner).toBeVisible();
 await banner.getByRole("button",{name:"Otvoriť nový príspevok alebo grafiku"}).click();
 const editor=page.getByRole("dialog",{name:"Nový Facebook príspevok"});
 await expect(editor).toBeVisible();
 const gallery=editor.getByRole("region",{name:"Galéria príspevku"});
 await expect(gallery).toBeVisible();
 await expect(gallery.locator('img[src*="e2e-0.webp"]')).toHaveCount(1);
 await expect(gallery.locator('img[src*="e2e-1.webp"]')).toHaveCount(1);
 expect(operations).toEqual(["select","select"]);expect(writes).toEqual([]);
 await expect(page).not.toHaveURL(/mediaTransfer=/);
});
