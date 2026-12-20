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
   if(input.action==="register")return route.fulfill({json:{ok:true}});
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

test("nested media folders accept uploads and selected photos from their parent", async ({
  page,
}, info) => {
  await page.setViewportSize(
    info.project.name === "mobile-chromium"
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 },
  );
  await fixture(page);
  const galleryRows = [{ ...galleries[0], parent_id: null as string | null }];
  const folders = new Map<string, typeof photos>([["articles", [photos[0]]]]);
  const uploaded = { ...photos[1], title: "Nová fotka" };
  const writes: unknown[] = [];
  await page.route("**/api/admin/uploads", (route) =>
    route.fulfill({ json: { imageKey: uploaded.object_key, imageUrl: uploaded.image_url } }),
  );
  await page.route("**/api/admin/media-library**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname !== "/api/admin/media-library" || url.searchParams.has("storage")) {
      return route.fallback();
    }
    if (request.method() === "POST") {
      const input = request.postDataJSON();
      writes.push(input);
      if (input.action === "create-gallery") {
        const id = "folder-" + galleryRows.length;
        galleryRows.push({
          id,
          name: input.name,
          parent_id: input.parentId,
          count: 0,
          bytes: 0,
          source_prefix: "",
        });
        folders.set(id, []);
        return route.fulfill({ status: 201, json: { id } });
      }
      if (input.action === "move") {
        const source = folders.get(input.source) ?? [];
        folders
          .get(input.gallery)
          ?.push(...source.filter((photo) => input.keys.includes(photo.object_key)));
        folders.set(
          input.source,
          source.filter((photo) => !input.keys.includes(photo.object_key)),
        );
        return route.fulfill({ json: { ok: true } });
      }
      if (input.action === "register") {
        folders.get(input.gallery)?.push(uploaded);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ status: 400, json: { error: "Unexpected fixture mutation" } });
    }
    const items = folders.get(url.searchParams.get("gallery") ?? "") ?? [];
    return route.fulfill({
      json: { items, galleries: galleryRows, total: items.length, offset: 0, limit: 48 },
    });
  });

  await page.goto("/admin/media", { waitUntil: "domcontentloaded" });
  const library = page.getByRole("region", { name: "Knižnica médií" });
  await expect(library.getByRole("button", { name: "Nahrať fotografie", exact: true })).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  const mobileNav = library.getByRole("button", { name: "Knižnica a galérie" });
  if ((await mobileNav.isVisible()) && (await mobileNav.getAttribute("aria-expanded")) === "false") {
    await mobileNav.click();
  }
  await library.getByRole("button", { name: /^Články/ }).click();

  const reorder = library.getByRole("button", { name: "Upraviť poradie", exact: true });
  for (const name of ["Príbeh", "Facebook"]) {
    await library.getByRole("button", { name: "Nový priečinok" }).click();
    await library.getByLabel("Názov priečinka").fill(name);
    await library.getByRole("button", { name: "Vytvoriť priečinok" }).click();
    await expect(library.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(library.getByRole("heading", { name: "Žiadne fotografie", exact: true })).toBeVisible();
    await expect(reorder).toBeDisabled();
  }
  const path = library.getByRole("navigation", { name: "Cesta k priečinku" });
  await expect(path).toContainText("Príbeh");
  await path.getByRole("button", { name: "Články" }).click();
  const first = library.getByRole("button", { name: "Vybrať Test foto 01", exact: true });
  await first.click();
  await library
    .getByRole("combobox", { name: "Cieľová galéria" })
    .selectOption({ label: "Články / Príbeh / Facebook" });
  await library.getByRole("button", { name: "Presunúť", exact: true }).click();
  await expect(first).toHaveCount(0);

  await library.getByRole("button", { name: /^Príbeh/ }).click();
  await library
    .getByRole("group", { name: "Podpriečinky" })
    .getByRole("button", { name: /^Facebook/ })
    .click();
  await expect(first).toBeVisible();
  await expect(reorder).toBeDisabled();
  await expect(library.getByRole("button", { name: "Nahrať fotografie", exact: true })).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  await library.getByLabel("Nahrať fotografie – súborový vstup").setInputFiles({
    name: "nova.webp",
    mimeType: "image/webp",
    buffer: Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement("canvas");canvas.width=1;canvas.height=1;
      return canvas.toDataURL("image/webp").split(",")[1];
    }),"base64"),
  });
  await expect(
    library.getByRole("button", { name: "Vybrať Nová fotka", exact: true }),
  ).toBeVisible();
  await expect(reorder).toBeEnabled();
  await reorder.click();
  await expect(library.getByRole("button", { name: "Ukončiť zoradenie", exact: true })).toBeEnabled();
  await library.getByRole("button", { name: "Ukončiť zoradenie", exact: true }).click();
  await expect(reorder).toBeEnabled();
  await page.screenshot({ path: info.outputPath("media-subfolders.png"), fullPage: true });
  expect(writes).toEqual([
    { action: "create-gallery", name: "Príbeh", parentId: "articles" },
    { action: "create-gallery", name: "Facebook", parentId: "folder-1" },
    { action: "move", source: "articles", gallery: "folder-2", keys: [photos[0].object_key] },
    { action: "register", gallery: "folder-2", key: uploaded.object_key },
  ]);
});

test("Media Library uploads a real JPEG mislabeled PNG, including canvas PNG fallback",async({page})=>{
 const operations=await fixture(page);
 const uploaded:string[]=[];
 await page.route("**/api/admin/uploads",async route=>{
  const request=route.request(),headers=request.headers();
  expect(headers["x-upload-folder"]).toBe("media-library");
  expect(headers["content-type"]).toBe("image/jpeg");
  expect(decodeURIComponent(headers["x-file-name"])).toBe("iphone-photo.jpg");
  expect(request.postDataBuffer()?.subarray(0,3)).toEqual(Buffer.from([0xff,0xd8,0xff]));
  uploaded.push(headers["x-file-name"]);
  return route.fulfill({status:201,json:{imageKey:"media-library/2026/test.jpg",imageUrl:"/media/media-library/2026/test.jpg",filename:"iphone-photo.jpg",catalogueRegistered:true}});
 });
 await page.goto("/admin/media",{waitUntil:"domcontentloaded"});
 const library=page.locator("[data-media-library-v2]");
 await expect(library.getByRole("button",{name:"Nahrať fotografie",exact:true})).toBeEnabled();
 // Force the iPhone-style MIME/name disagreement and a real PNG fallback to requested WebP.
 const jpg=Buffer.from(await page.evaluate(()=>{
  const canvas=document.createElement("canvas");canvas.width=2500;canvas.height=12;
  const ctx=canvas.getContext("2d")!;
  for(let x=0;x<canvas.width;x++){ctx.fillStyle=x%2?"#eee":"#123";ctx.fillRect(x,0,1,12);}
  const data=canvas.toDataURL("image/jpeg").split(",")[1];
  const native=HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob=function(callback){
   const fallback=document.createElement("canvas");fallback.width=1;fallback.height=1;
   return native.call(fallback,callback,"image/png");
  };
  return data;
 }),"base64");
 const input=library.getByLabel("Nahrať fotografie – súborový vstup");
 await input.setInputFiles({name:"iphone-photo.png",mimeType:"image/png",buffer:jpg});
 await expect(library.getByText("Pridané fotografie: 1 z 1.")).toBeVisible();
 expect(uploaded).toHaveLength(1);
 expect(operations).toContain("register");
 await expect(library.getByRole("button",{name:"Nahrať fotografie",exact:true})).toHaveAttribute("aria-disabled","false");
 await expect(input).toBeEnabled();
 await input.setInputFiles({name:"fake.png",mimeType:"image/png",buffer:Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")});
 await expect(library.getByRole("alert")).toContainText("Použi súbor vo formáte JPG, PNG, WebP alebo AVIF.");
 expect(uploaded).toHaveLength(1);
});
