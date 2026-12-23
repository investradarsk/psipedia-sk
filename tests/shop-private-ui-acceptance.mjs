import {chromium} from "playwright";
import assert from "node:assert/strict";
import {createServer} from "vite";
import {resolve} from "node:path";
const root=resolve(import.meta.dirname,"..");
const server=await createServer({configFile:false,root,resolve:{alias:{"@":root,"next/link":resolve(root,"tests/fixtures/private-shop-ui/link.tsx")}},optimizeDeps:{entries:["tests/fixtures/private-shop-ui/index.html"],include:["react","react-dom/client","react/jsx-dev-runtime"]},server:{host:"127.0.0.1",port:5197,strictPort:true}});
await server.listen();
let browser;
try {
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  for(const width of [320,390,1440]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    page.on("pageerror",error=>console.error(error.message));
    try {
    await page.goto("http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html");
    await page.getByRole("button",{name:"Tričká",exact:true}).click();
    assert.equal(await page.locator("main article").count(),1);
    await page.getByRole("button",{name:"Zobraziť produkt Testovacie tričko"}).click();
    const dialog=page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel("Farba",{exact:true}).inputValue(),"Black");
    assert.equal(await dialog.getByLabel("Veľkosť",{exact:true}).inputValue(),"M");
    await dialog.getByLabel("Farba",{exact:true}).selectOption("Forest Green");
    assert.equal(await dialog.getByLabel("Veľkosť",{exact:true}).inputValue(),"L");
    await dialog.getByLabel("Veľkosť",{exact:true}).locator('option[value="M"][disabled]').waitFor({state:"attached"});
    assert.equal(await dialog.getByLabel("Veľkosť",{exact:true}).locator('option[value="M"]').evaluate(el=>el.disabled),true);
    assert.ok((await dialog.getByRole("img").first().getAttribute("src")).endsWith("green.svg"));
    await dialog.getByLabel("Tvoje meno (voliteľné)").fill("Martin");
    await dialog.getByLabel("Meno psa").fill("Neo");
    await dialog.getByLabel("Počet kusov").fill("2");
    const dimensions=await page.evaluate(()=>({page:document.documentElement.scrollWidth-innerWidth,dialog:(()=>{const d=document.querySelector("dialog");return d.scrollWidth-d.clientWidth})()}));
    assert.ok(dimensions.page<=1&&dimensions.dialog<=1,JSON.stringify(dimensions));
    await dialog.getByRole("button",{name:"Do testovacieho košíka"}).click();
    await dialog.getByRole("button",{name:/Upraviť položku/}).click();
    assert.equal(await dialog.getByLabel("Tvoje meno (voliteľné)").inputValue(),"Martin");
    assert.equal(await dialog.getByLabel("Meno psa").inputValue(),"Neo");
    assert.equal(await dialog.getByLabel("Variant",{exact:true}).inputValue(),"id:4");
    await dialog.getByLabel("Meno psa").fill("Darcy");
    await dialog.getByRole("button",{name:"Uložiť úpravu"}).click();
    await dialog.getByRole("button",{name:/Zvýšiť počet/}).click();
    assert.match(await dialog.innerText(),/74,70/);
    await dialog.getByRole("button",{name:"Prejsť na kontrolu objednávky"}).click();
    assert.match(await dialog.innerText(),/Darcy/);assert.match(await dialog.innerText(),/Martin/);assert.match(await dialog.innerText(),/Forest Green \/ L/);
    await dialog.getByRole("button",{name:"Simulovať dokončenie · bez platby"}).click();
    assert.match(await dialog.innerText(),/Simulácia dokončená/);
    assert.ok((await page.evaluate(()=>{const d=document.querySelector("dialog");return d.scrollWidth-d.clientWidth}))<=1);
    await dialog.getByRole("button",{name:"Ukončiť ukážku"}).click();
    await page.getByRole("button",{name:"Hrnčeky",exact:true}).click();
    await page.getByRole("button",{name:"Zobraziť produkt Testovací hrnček"}).click();
    assert.match(await dialog.innerText(),/Všeobecná fotografia produktu/);
    assert.equal(await dialog.getByRole("group",{name:"Fotografie produktu"}).count(),0);
    console.log("PASS",width,"gallery+variant+cart+demo+no-overflow");
    } catch(e) {
      console.error("Shop fixture failed at width",width,await page.locator("body").innerText().catch(()=>"unavailable"));
      throw e;
    } finally {await page.close();}
  }
} finally {if(browser)await browser.close();await server.close();}
