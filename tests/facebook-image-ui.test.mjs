import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';import path from 'node:path';
import {build} from 'esbuild';import {chromium,expect} from '@playwright/test';
import {updateScheduledFacebookArticleContent} from '../lib/facebook-image-store.ts';
import {fixture,png} from './facebook-image-test-fixture.mjs';
import "./facebook-photo-overlay.test.mjs";
import {GET,POST} from '../app/api/admin/facebook-images/route.ts';
import {GET as detail,PUT} from '../app/api/admin/facebook-images/[id]/route.ts';
import {POST as upload} from '../app/api/admin/uploads/route.ts';
import {GET as getPublisher,PUT as putPublisher} from '../app/api/admin/facebook-images/publisher/route.ts';
import {PUT as putApproval} from '../app/api/admin/facebook-images/[id]/approval/route.ts';
import {DELETE as permanentDelete} from '../app/api/admin/facebook-images/[id]/trash/route.ts';

async function verifyArticlePicker(page, dialog, width, dir) {
 const calls=[];
 let marked=false;
 await page.route('**/api/admin/facebook-images/article-picker?**',route=>{
  assert.equal(route.request().method(),'GET');
  const params=new URL(route.request().url()).searchParams;
  const filters={section:params.get('section'),shared:params.get('shared'),query:params.get('query'),
   from:params.get('from'),to:params.get('to')};
  calls.push(filters);
  if(params.get('status')==='draft') {
   assert.equal(filters.from,null);assert.equal(filters.to,null);
   return route.fulfill({json:{articles:[{id:103,title:'Súkromný koncept',detail:'Výcvik',
    imageUrl:'/favicon.svg',url:'',draftVersion:'v103',editHref:'/admin/clanky/103?facebookDraft=1#article-publish'},
    {id:104,title:'Koncept bez fotky',detail:'Výcvik',imageUrl:'',url:'',draftVersion:'v104',editHref:'/admin/clanky/104?facebookDraft=1#article-publish'}],page:1,totalPages:1,total:2,markingAvailable:true}});
  }
  const articles=[
   {id:101,title:'Test článku o výcviku',detail:'Výcvik',section:'aktivity',publishedDate:'2026-10-22',sharedToFacebook:marked},
   {id:102,title:'Test novinky',detail:'Novinky',section:'novinky',publishedDate:'2026-10-08',sharedToFacebook:true},
  ].filter(row=>(!filters.section||filters.section===row.section)
   &&(!filters.query||row.title.toLowerCase().includes(filters.query.toLowerCase()))
   &&(!filters.shared||row.sharedToFacebook===(filters.shared==='marked'))
   &&(!filters.from||row.publishedDate>=filters.from)&&(!filters.to||row.publishedDate<=filters.to));
  return route.fulfill({json:{articles:articles.map(row=>({...row,imageUrl:'',url:'https://psipedia.sk/clanky/test-'+row.id})),
   page:1,totalPages:1,total:articles.length,markingAvailable:true}});
 });
 // Intercept the checkbox write locally. No real Facebook post is saved or sent.
 await page.route('**/api/admin/facebook-images/content-share-marker',route=>{
  assert.deepEqual(route.request().postDataJSON(),{group:'article',category:'',entityId:101,sharedToFacebook:true});
  marked=true;
  return route.fulfill({json:{sharedToFacebook:true}});
 });
 const articlesTab=dialog.getByRole('button',{name:'Články',exact:true});
 await articlesTab.click();
 const picker=dialog.getByRole('region',{name:'Výber obsahu z Psipedia'});
 const choice=picker.getByRole('button',{name:/Test článku o výcviku/});
 await expect(choice).toBeVisible();
 await expect(picker.getByRole('button',{name:/Test novinky/})).toBeVisible();
 await picker.getByLabel('Rubrika').selectOption('aktivity');
 await picker.getByLabel('Ručná značka na Facebooku').selectOption('unmarked');
 await picker.getByLabel('Vyhľadať článok').fill('výcviku');
 await picker.getByLabel('Zverejnené od').fill('2026-10-21');
 await picker.getByLabel('Zverejnené do').fill('2026-10-23');
 await expect.poll(()=>calls.at(-1)).toEqual({section:'aktivity',shared:'unmarked',query:'výcviku',from:'2026-10-21',to:'2026-10-23'});
 await expect(choice).toBeVisible();
 await expect(picker.getByRole('button',{name:/Test novinky/})).toHaveCount(0);
 for(const label of ['Rubrika','Ručná značka na Facebooku']){
  const control=picker.getByLabel(label);
  await expect(control).toBeVisible();
  const bounds=await control.boundingBox();
  assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width,label+' overflows at '+width+'px');
 }
 await picker.screenshot({path:path.join(dir,`article-filters-${width}.png`)});
 await picker.getByRole('checkbox',{name:'Už na Facebooku: Test článku o výcviku'}).click();
 await expect(picker.getByText('Žiadne publikované záznamy podľa výberu.')).toBeVisible();
 await picker.getByLabel('Ručná značka na Facebooku').selectOption('marked');
 await expect(picker.getByRole('checkbox',{name:'Už na Facebooku: Test článku o výcviku'})).toBeChecked();
 await expect(dialog.getByLabel('Názov',{exact:true})).toHaveValue('Nový príspevok');
 await picker.getByLabel('Stav článku').selectOption('draft');
 await expect(picker.getByLabel('Zverejnené od')).toHaveCount(0);
 const draft=picker.getByRole('button',{name:/Súkromný koncept/});
 await expect(draft).toBeVisible();
 const thumb=draft.locator('img');
 await expect(thumb).toBeVisible();
 await expect(thumb).toHaveAttribute('src','/favicon.svg');
 const bounds=await thumb.boundingBox();
 assert.ok(bounds && bounds.width >= 40 && bounds.width <= 48 && bounds.height >= 40 && bounds.height <= 48);
 await expect(picker.getByRole('button',{name:/Koncept bez fotky/}).getByText('Bez foto')).toBeVisible();
 let scheduleCalls=0, draftSaves=0;
 const linked={id:'fb-103',articleId:103,status:'draft',scheduledAt:null,approvalStatus:'UNREVIEWED',
  version:1,title:'Súkromný koncept',caption:'Pôvodný popis',imageKey:'',imageUrl:''};
 await page.route('**/api/admin/facebook-articles/103',route=>{
  if(route.request().method()==='POST')return route.fulfill({status:201,json:{post:linked}});
  if(route.request().method()==='PUT'){
   draftSaves++;
   assert.deepEqual(route.request().postDataJSON(),{editUnscheduledDraft:true,expectedVersion:1,
    title:linked.title,caption:'Upravený popis konceptu',imageKey:''});
   return route.fulfill({json:{post:{...linked,version:2,caption:'Upravený popis konceptu'}}});
  }
  assert.equal(route.request().method(),'PATCH');scheduleCalls++;
  assert.deepEqual(route.request().postDataJSON(),{confirmWebsiteAndFacebook:true,expectedUpdatedAt:'v103',date:'2099-12-19',time:'18:00',repeatedHour:''});
  // Confirm the dispatch contract while simulating a stale revision. No live write.
  return route.fulfill({status:409,json:{error:'Simulovaný konflikt verzie.'}});
 });
 await draft.click();
 const planner=dialog.getByRole('region',{name:'Plán konceptu'});
 await expect(planner.getByRole('heading',{name:'Súkromný koncept'})).toBeVisible();
 await expect(planner.getByLabel('Plánovaný čas na Facebooku (Bratislava)')).toHaveValue(/^2026-10-25T/);
 await planner.getByLabel('Plánovaný čas na Facebooku (Bratislava)').fill('2099-12-19T18:00');
 await expect(planner.getByText('Web 2099-12-19, 17:55 · Facebook 2099-12-19, 18:00 (Bratislava)')).toBeVisible();
 await expect(planner.getByRole('checkbox')).toHaveCount(0);
 await planner.getByRole('button',{name:'Upraviť grafiku a popis'}).click();
 const draftCaption=dialog.getByLabel('Popis na Facebook',{exact:true});
 await expect(draftCaption).toHaveValue('Pôvodný popis');
 await draftCaption.fill('Upravený popis konceptu');
 await dialog.getByRole('button',{name:'Otvoriť editor grafiky'}).click();
 const draftGraphic=dialog.getByRole('region',{name:'Grafický editor Facebook obrázkov'});
 await expect(draftGraphic).toBeVisible();
 await dialog.getByRole('button',{name:'Zavrieť',exact:true}).click();
 await expect(draftCaption).toHaveValue('Upravený popis konceptu');
 await dialog.getByRole('button',{name:'Uložiť koncept',exact:true}).click();
 await expect(planner.getByLabel('Plánovaný čas na Facebooku (Bratislava)')).toHaveValue('2099-12-19T18:00');
 assert.equal(draftSaves,1);
 assert.equal(scheduleCalls,0);
 await planner.getByRole('button',{name:'Naplánovať',exact:true}).click();
 await expect(planner.getByRole('alert')).toHaveText('Simulovaný konflikt verzie.');
 assert.equal(scheduleCalls,1);
 await planner.getByRole('button',{name:'Späť na výber'}).click();
 await picker.getByLabel('Stav článku').selectOption('published');
 await expect(choice).toBeVisible();
 await page.route('**/api/admin/facebook-images/article-picker',route=>{
  assert.equal(route.request().method(),'POST');
  assert.deepEqual(route.request().postDataJSON(),{articleId:101});
  return route.fulfill({json:{article:{id:101,title:'Postroj alebo obojok pre psa',excerpt:'Výbava na prechádzky a výcvik.',category:'Výbava',url:'https://psipedia.sk/clanky/test-101'}}});
 });
 const caption=dialog.getByLabel('Popis na Facebook',{exact:true});
 await caption.fill('Môj vlastný popis.');
 await choice.click();
 const untouched='Môj vlastný popis.\n\nCelý článok: https://psipedia.sk/clanky/test-101';
 await expect(caption).toHaveValue(untouched);
 await dialog.getByRole('button',{name:'Navrhnúť hashtagy'}).click();
 const tags=dialog.getByRole('group',{name:'Navrhnuté hashtagy'});
 await expect(tags.getByRole('checkbox',{name:'#ObojokPrePsa'})).toBeChecked();
 const rect=await tags.boundingBox();
 assert.ok(rect.x>=0&&rect.x+rect.width<=width,'Hashtag controls overflow at '+width+'px');
 await expect(caption).toHaveValue(untouched);
 await tags.getByRole('checkbox',{name:'#ObojokPrePsa'}).uncheck();
 await tags.getByRole('button',{name:'Pridať vybrané do popisu'}).click();
 await expect(caption).toHaveValue(/^Môj vlastný popis\.\n\nCelý článok: https:\/\/psipedia\.sk\/clanky\/test-101\n\n#Psipedia #PostrojPrePsa /);
 await expect(caption).not.toHaveValue(/#ObojokPrePsa/);
 await expect(tags.getByRole('button',{name:'Pridať vybrané do popisu'})).toBeDisabled();
 await caption.fill('');
}

async function verifyPhotoOverlay(page, dialog, width, dir) {
  await dialog.getByRole("button", { name: "Otvoriť editor grafiky" }).click();
  const graphic = dialog.getByRole("region", { name: "Grafický editor Facebook obrázkov" });
  await graphic.getByRole("button", { name: "Fotografia", exact: true }).click();
  const testPhoto = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#e9e3ce";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await graphic.locator('[data-panel="photo"] input[type="file"]').setInputFiles({
    name: "pozadie.png", mimeType: "image/png", buffer: Buffer.from(testPhoto, "base64"),
  });
  await expect(graphic.getByRole("button", { name: "Stiahnuť PNG" })).toBeEnabled();
  const background = graphic.getByRole("button", { name: "Pozadie", exact: true });
  await expect(background).toBeEnabled();
  await background.click();

  const intensity = dialog.getByRole("slider", { name: /Intenzita stmavenia/ });
  const start = dialog.getByRole("slider", { name: /Začiatok prechodu/ });
  const color = dialog.getByLabel("Farba prechodu", { exact: true });
  const designCanvas = dialog.getByLabel(/Živý náhľad grafiky, potiahni/).locator("canvas").nth(1);
  const pixel = (percent) => designCanvas.evaluate((canvas, y) => Array.from(
    canvas.getContext("2d").getImageData(20, Math.round(canvas.height * y), 1, 1).data,
  ), percent);

  await expect(intensity).toHaveValue("70");
  await expect(start).toHaveValue("27");
  await expect(color).toHaveValue("#02231a");
  await expect.poll(async () => (await pixel(0.9))[3]).toBeGreaterThan(0);

  await color.fill("#a03020");
  await start.press("End");
  await expect(start).toHaveValue("95");
  await expect(intensity).toHaveValue("70");
  await expect.poll(async () => (await pixel(0.9))[3]).toBe(0);
  await expect.poll(async () => (await pixel(0.98))[0]).toBeGreaterThan(100);

  await intensity.press("Home");
  await expect.poll(async () => (await pixel(0.98))[3]).toBe(0);
  await intensity.fill("70");
  await expect.poll(async () => (await pixel(0.98))[3]).toBeGreaterThan(0);
  await start.fill("65");
  await expect(start).toHaveValue("65");
  for (const control of [intensity, start, color]) {
    const rect = await control.boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1);
  }
  await start.scrollIntoViewIfNeeded();
  await page.screenshot({path: path.join(dir, `photo-overlay-${width}.png`)});

  if (width === 1440) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("button", {name: "Stiahnuť PNG"}).click(),
    ]);
    const png = readFileSync(await download.path()).toString("base64");
    const { upper, lower } = await page.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], {type: "image/png"}));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const at = (y) => Array.from(ctx.getImageData(20, Math.round(canvas.height * y), 1, 1).data);
      return {upper: at(0.6), lower: at(0.98)};
    }, png);
    assert.ok(lower[0] - lower[1] > upper[0] - upper[1] + 30, "PNG retains the chosen gradient");
  }
  await dialog.getByRole("button", {name: "Späť k príspevku"}).click();
  await expect(dialog.getByRole("button", {name: "Otvoriť editor grafiky"})).toBeVisible();
}

test('desktop/mobile real component + SQLite/API fixture: popup, upload, scheduling, reload, unsaved changes and conflict',async t=>{
 const {sqlite,images}=fixture(t);sqlite.exec(readFileSync(new URL('../drizzle/0187_facebook_image_galleries.sql',import.meta.url),'utf8'));const dir=path.resolve('outputs/facebook-image-ui');mkdirSync(dir,{recursive:true});
 writeFileSync(path.join(dir,'entry.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{AdminFacebookImages}from'../../components/admin-facebook-images';import{AdminFacebookArticleWebSchedule}from'../../components/admin-facebook-article-web-schedule';import'../../app/globals.css';import'../../app/admin/admin-legacy-scoped.css';import'../../app/admin/admin-workspace.css';createRoot(document.getElementById('root')!).render(location.pathname==='/manual-schedule-fixture'?<AdminFacebookArticleWebSchedule articleId={101} version='v1' disabled={false} onScheduled={article=>{document.title=article.publishedAt}}/>:<div data-admin-workspace><main className="admin-root" style={{padding:12,fontFamily:"Arial, sans-serif"}}><h1>Facebook obrázky · testovacia fixture</h1><AdminFacebookImages initial={{items:[],calendar:[],page:1,pages:1,total:0}} initialMonth={location.pathname==="/admin/facebook-obrazky"?"2099-12":"2026-10"}/></main></div>);`);
 await build({entryPoints:[path.join(dir,'entry.tsx')],outfile:path.join(dir,'entry.js'),bundle:true,format:'esm',platform:'browser',jsx:'automatic',conditions:['style'],external:['/images/*','/fonts/*','/media/*','/pwa/*']});
 let deleteCalls=0;let failNextDelete=false;
 const server=createServer(async(req,res)=>{try{
  const base=`http://localhost:${server.address().port}`;const url=new URL(req.url,base);let response;
  if(url.pathname.startsWith('/api/')){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const request=new Request(url,{method:req.method,headers:req.headers,...(req.method==='GET'?{}:{body:Buffer.concat(chunks)})});
   if(url.pathname==='/api/admin/uploads')response=await upload(request);
   else if(url.pathname==='/api/admin/facebook-images')response=req.method==='GET'?await GET(request):await POST(request);
   else if(url.pathname==='/api/admin/facebook-images/publisher')response=req.method==='GET'?await getPublisher():await putPublisher(request);
   else if(url.pathname.endsWith('/approval'))response=await putApproval(request,{params:Promise.resolve({id:url.pathname.split('/').at(-2)})});
   else if(url.pathname.endsWith('/trash')){deleteCalls++;response=failNextDelete
     ?Response.json({error:"Simulované zlyhanie API."},{status:503})
     :await permanentDelete(request,{params:Promise.resolve({id:url.pathname.split('/').at(-2)})});}
   else{const params=Promise.resolve({id:url.pathname.split('/').at(-1)});response=req.method==='GET'?await detail(request,{params}):await PUT(request,{params});}
  }else if(url.pathname.startsWith('/media/')){const obj=images.get(url.pathname.slice(7));response=obj?new Response(obj.body,{headers:{'content-type':obj.httpMetadata.contentType}}):new Response('',{status:404});}
  else if(url.pathname==='/entry.js'||url.pathname==='/entry.css')response=new Response(readFileSync(path.join(dir,url.pathname.slice(1))),{headers:{'content-type':url.pathname.endsWith('.css')?'text/css':'text/javascript'}});
  else response=new Response('<!doctype html><html lang="sk"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/entry.css"></head><body><div id="root"></div><script type="module" src="/entry.js"></script></body></html>',{headers:{'content-type':'text/html'}});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(String(error));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});t.after(()=>browser.close());
 const manual=await browser.newPage({viewport:{width:390,height:900}});
 let manualCalls=0;
 await manual.route('**/api/admin/facebook-articles/101',route=>{
  assert.equal(route.request().method(),'PATCH');manualCalls++;
  assert.deepEqual(route.request().postDataJSON(),{confirmWebsiteAndFacebook:true,expectedUpdatedAt:'v1',
   date:'2099-12-19',time:'18:00',repeatedHour:''});
  return route.fulfill({json:{article:{id:101,status:'scheduled',updatedAt:'v2',publishedAt:'2099-12-19T16:55:00.000Z'},
   facebookAt:'2099-12-19T17:00:00.000Z',post:{id:'fb-101',status:'scheduled',approvalStatus:'APPROVED'}}});
 });
 await manual.goto(`http://localhost:${server.address().port}/manual-schedule-fixture`);
 await manual.getByLabel('Plánovaný čas na Facebooku (Bratislava)').fill('2099-12-19T18:00');
 await expect(manual.getByText('Psipedia: 2099-12-19, 17:55 (Bratislava)')).toBeVisible();
 const schedule=manual.getByRole('button',{name:'Naplánovať web a Facebook'});
 await expect(schedule).toBeDisabled();assert.equal(manualCalls,0);
 await manual.getByRole('checkbox',{name:/Potvrdzujem naplánovanie/}).check();
 await schedule.click();
 await expect(manual).toHaveTitle('2099-12-19T16:55:00.000Z');
 assert.equal(manualCalls,1);
 await manual.close();
 const articlePage=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const articleKey='facebook-images/2099/12345678-1234-1234-1234-123456789abc.png';
 images.set(articleKey,{body:Buffer.from(png),httpMetadata:{contentType:'image/png'}});
 const articlePostId='12345678-1234-1234-1234-123456789abc';
 const articleInitial={
  id:articlePostId,article_id:2814,title:'Psia škôlka TopDog',image_url:'/media/'+articleKey,image_key:articleKey,
  caption:'Pôvodný popis',scheduled_at:'2099-12-19T12:30:00.000Z',status:'scheduled',
  approval_status:'APPROVED',version:1,created_at:'2099-12-18T12:00:00.000Z',updated_at:'2099-12-18T12:01:00.000Z',
  created_by:'fixture',updated_by:'fixture',approved_at:'2099-12-18T12:01:00.000Z',approved_by:'fixture',
  article_publication_required:1,article_include_link:1,
 };
 sqlite.exec(readFileSync(new URL('../drizzle/0194_facebook_article_publication_dependency.sql',import.meta.url),'utf8'));
 sqlite.prepare('INSERT INTO managed_articles (id) VALUES (?)').run(articleInitial.article_id);
 const fields=Object.keys(articleInitial);
 sqlite.prepare('INSERT INTO facebook_image_posts ('+fields.join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')').run(...Object.values(articleInitial));
 let articleSaves=0;
 const scheduledArticleWrite={title:articleInitial.title,caption:'Upravený popis TopDog',imageKey:articleKey,expectedVersion:1};
 await articlePage.route('**/api/admin/facebook-articles/2814',async route=>{
  assert.equal(route.request().method(),'PUT');articleSaves++;
  assert.deepEqual(route.request().postDataJSON(),{editScheduledContent:true,postId:articlePostId,...scheduledArticleWrite});
  const post=await updateScheduledFacebookArticleContent(articlePostId,2814,scheduledArticleWrite,'fixture');
  return route.fulfill({json:{post}});
 });
 await articlePage.goto(`http://localhost:${server.address().port}/admin/facebook-obrazky`);
 const articleCalendar=articlePage.getByRole('region',{name:'Kalendár Facebook obrázkov'});
 await articleCalendar.getByRole('button',{name:'Zobraziť príspevky 2099-12-19',exact:true}).click();
 await articleCalendar.getByRole('button').filter({hasText:'Článok · Psia škôlka TopDog'}).click();
 const articleDialog=articlePage.getByRole('dialog',{name:'Upraviť príspevok'});
 await expect(articleDialog.getByRole('link',{name:'Otvoriť editor článku'})).toHaveAttribute('href','/admin/clanky/2814');
 await expect(articleDialog.getByText('Naplánované:',{exact:false}).filter({hasText:'schválené'})).toBeVisible();
 await expect(articleDialog.getByLabel('Čas (Bratislava)',{exact:true})).toHaveCount(0);
 await expect(articleDialog.getByRole('button',{name:'Odvolať povolenie publikovania'})).toHaveCount(0);
 await articleDialog.getByRole('button',{name:'Otvoriť editor grafiky'}).click();
 await expect(articleDialog.getByRole('region',{name:'Grafický editor Facebook obrázkov'})).toBeVisible();
 await articleDialog.getByRole('button',{name:'Späť k príspevku'}).click();
 await articleDialog.getByLabel('Popis na Facebook',{exact:true}).fill('Upravený popis TopDog');
 await articleDialog.getByRole('button',{name:'Uložiť grafiku a popis',exact:true}).click();
 await expect(articleDialog).not.toBeVisible();
 assert.equal(articleSaves,1);
 const articleRow=sqlite.prepare('SELECT * FROM facebook_image_posts WHERE id=?').get(articlePostId);
 for(const key of ['article_id','scheduled_at','status','approval_status','approved_at','approved_by','article_publication_required','article_include_link'])
  assert.equal(articleRow[key],articleInitial[key],key+' changed during content edit');
 assert.equal(articleRow.caption,'Upravený popis TopDog');
 assert.equal(articleRow.version,2);
 await assert.rejects(updateScheduledFacebookArticleContent(articlePostId,2814,scheduledArticleWrite,'fixture'),/medzičasom/);
 sqlite.prepare("INSERT INTO facebook_image_publish_attempts (post_id,snapshot_version,state,started_at) VALUES (?,2,'SENDING',?)").run(articlePostId,new Date().toISOString());
 await assert.rejects(updateScheduledFacebookArticleContent(articlePostId,2814,{...scheduledArticleWrite,expectedVersion:2},'fixture'),/medzičasom/);
 await articlePage.close();
 for(const width of [1440,390,320]){
  const context=await browser.newContext({viewport:{width,height:900},timezoneId:'America/Los_Angeles'});const page=await context.newPage();
  await page.goto(`http://localhost:${server.address().port}`);await expect(page.getByRole('button',{name:'Vytvoriť príspevok',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Vytvoriť príspevok 2026-10-25',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  await verifyArticlePicker(page,dialog,width,dir);
  await expect(dialog.getByLabel('Dátum',{exact:true})).toHaveValue('2026-10-25');
  await dialog.getByLabel('Názov',{exact:true}).fill(`Príspevok ${width}`);await dialog.getByLabel('Popis na Facebook',{exact:true}).fill('Uložený popis');
  if(width===390){
    // Calling the local API directly must still reject mismatched declared type.
    const rejected=await page.evaluate(async data=>{
      const response=await fetch('/api/admin/uploads',{method:'POST',
       headers:{'content-type':'image/jpeg','x-upload-folder':'facebook-images','x-file-name':'direct.jpg'},
       body:Uint8Array.from(atob(data),c=>c.charCodeAt(0))});
      return {status:response.status,body:await response.json()};
    },Buffer.from(png).toString('base64'));
    assert.equal(rejected.status,415);
    assert.match(rejected.body.error,/Obsah súboru nezodpovedá/);
  }
  // Simulate file picker metadata disagreeing with genuine PNG bytes.
  await dialog.getByLabel(/Obrázok \(JPG/).setInputFiles({name:'test.jpg',mimeType:'image/jpeg',buffer:Buffer.from(png)});
  await expect(dialog.getByAltText('Náhľad Facebook obrázka')).toBeVisible();
  await expect.poll(()=>dialog.getByAltText('Náhľad Facebook obrázka').evaluate(e=>e.naturalWidth)).toBeGreaterThan(0);
  if (width !== 320) await verifyPhotoOverlay(page, dialog, width, dir);
  if(width===1440){
    const first=await dialog.getByAltText('Náhľad Facebook obrázka').getAttribute('src');
    await dialog.getByLabel(/Pridať fotografie do galérie/).setInputFiles({name:'second.png',mimeType:'application/octet-stream',buffer:Buffer.from(png)});
    await expect(dialog.getByAltText('Fotografia 2')).toBeVisible();
    const second=await dialog.getByAltText('Fotografia 2').getAttribute('src');
    assert.notEqual(first,second);
    await dialog.getByRole('button',{name:'Posunúť fotografiu 2 doľava'}).click();
    await expect(dialog.getByAltText('Náhľad Facebook obrázka')).toHaveAttribute('src',second);
    await expect(dialog.getByAltText('Fotografia 2')).toHaveAttribute('src',first);
  }
  await dialog.getByLabel('Čas (Bratislava)',{exact:true}).fill('02:30');await dialog.getByLabel(/Ak sa hodina/).selectOption('later');
  await page.screenshot({path:path.join(dir,`editor-${width}.png`)});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await dialog.getByRole('button',{name:'Uložiť naplánovanie',exact:true}).click();await expect(dialog).not.toBeVisible();
  const row=sqlite.prepare('SELECT * FROM facebook_image_posts WHERE title=?').get(`Príspevok ${width}`);assert.equal(row.scheduled_at,'2026-10-25T01:30:00.000Z');assert.equal(row.status,'scheduled');
  if(width===1440){const keys=JSON.parse(row.gallery_keys_json);assert.equal(keys.length,2);assert.equal(keys[0],row.image_key);}
  const calendar=page.getByRole('region',{name:'Kalendár Facebook obrázkov'});
  const dateControl=calendar.getByRole('button',{name:'Zobraziť príspevky 2026-10-25',exact:true});
  await expect(dateControl).toBeVisible();
  const cellHeight=await dateControl.evaluate(button=>button.parentElement.getBoundingClientRect().height);
  assert.ok(cellHeight<=(width>600?95:60),`Calendar too tall at ${width}px: ${cellHeight}px`);
  if(width<=600)await dateControl.click();
  await expect(calendar.getByRole('button').filter({hasText:`Príspevok ${width}`})).toBeVisible();
  await expect(page.locator('article button').filter({hasText:`Príspevok ${width}`})).toBeEnabled();await page.locator('article button').filter({hasText:`Príspevok ${width}`}).click();await expect(dialog).toBeVisible();
  if(width===1440)await expect(dialog.getByAltText('Fotografia 2')).toBeVisible();
  await expect(dialog.getByLabel('Popis na Facebook',{exact:true})).toHaveValue('Uložený popis');await expect(dialog.getByLabel('Čas (Bratislava)',{exact:true})).toHaveValue('02:30');
  await expect(dialog.getByRole('button',{name:'Povoliť publikovanie',exact:true})).toBeEnabled();
  await dialog.getByRole('button',{name:'Povoliť publikovanie',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'Odvolať povolenie publikovania'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Udeliť súhlas majiteľa'})).toBeEnabled();
  await dialog.getByRole('button',{name:'Udeliť súhlas majiteľa'}).click();
  assert.equal(sqlite.prepare('SELECT approval_status FROM facebook_image_posts WHERE id=?').get(row.id).approval_status,'APPROVED');
  await expect.poll(()=>sqlite.prepare('SELECT direct_publish_consent FROM facebook_image_posts WHERE id=?').get(row.id).direct_publish_consent).toBe(1);
  await page.screenshot({path:path.join(dir,`controls-${width}.png`)});
  const editorDelete=dialog.getByRole('button',{name:'Natrvalo odstrániť z Psipedie',exact:true});
  await expect(editorDelete).toBeEnabled();await editorDelete.click();
  const confirmDialog=page.getByRole('dialog',{name:'Natrvalo odstrániť príspevok?'});
  await expect(confirmDialog).toBeVisible();await expect(confirmDialog).toContainText('plánovanej publikačnej fronty');
  const safeCancel=confirmDialog.getByRole('button',{name:'Zrušiť',exact:true});
  const destructiveConfirm=confirmDialog.getByRole('button',{name:'Natrvalo odstrániť',exact:true});
  await expect(safeCancel).toBeFocused();
  // Both dialogs remain modal: the Facebook editor underneath, confirmation on top.
  assert.equal(await page.locator('dialog[open]').count(),2,'Confirmation should overlay the open editor');
  // Use rendered browser geometry: getComputedStyle resolves auto margins to pixel lengths.
  const bounds=await confirmDialog.evaluate(element=>{
    const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
    return {
      x:rect.x,y:rect.y,width:rect.width,height:rect.height,
      centerX:rect.x+rect.width/2,centerY:rect.y+rect.height/2,
      viewportWidth:document.documentElement.clientWidth,viewportHeight:window.innerHeight,
      position:style.position,
      inset:style.inset,scrollHeight:element.scrollHeight,clientHeight:element.clientHeight,
    };
  });
  console.info(`Facebook delete-confirm ${width}px computed styles + rect: ${JSON.stringify(bounds)}`);
  assert.equal(bounds.position,'fixed',`Modal must be viewport-positioned at ${width}px`);
  assert.ok(Math.abs(bounds.centerX-bounds.viewportWidth/2)<=3,
    `Modal not horizontally centered at ${width}px: ${JSON.stringify(bounds)}`);
  assert.ok(Math.abs(bounds.centerY-bounds.viewportHeight/2)<=3,
    `Modal not vertically centered at ${width}px: ${JSON.stringify(bounds)}`);
  assert.ok(bounds.x>=6&&bounds.x+bounds.width<=bounds.viewportWidth-6,
    `Modal lacks horizontal viewport margin at ${width}px: ${JSON.stringify(bounds)}`);
  assert.ok(bounds.y>=6&&bounds.y+bounds.height<=bounds.viewportHeight-6,
    `Modal lacks vertical viewport margin at ${width}px: ${JSON.stringify(bounds)}`);
  assert.ok(bounds.clientHeight>=Math.min(bounds.scrollHeight,bounds.viewportHeight-32),
    `Modal content area clipped at ${width}px: ${JSON.stringify(bounds)}`);
  // Capture the real browser document.activeElement, not just React props or markup.
  await expect.poll(()=>page.evaluate(()=>({
    tag:document.activeElement?.tagName,
    text:document.activeElement?.textContent?.trim(),
    marked:document.activeElement?.getAttribute('data-admin-autofocus'),
  })),{message:`Actual document.activeElement when deletion modal opens at ${width}px`})
    .toEqual({tag:'BUTTON',text:'Zrušiť',marked:'true'});
  await page.keyboard.press('Tab');await expect(destructiveConfirm).toBeFocused();
  await page.keyboard.press('Shift+Tab');await expect(safeCancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(confirmDialog.getByRole('button',{name:'Zavrieť dialóg'})).toBeFocused();
  await page.keyboard.press('Tab');await expect(safeCancel).toBeFocused();
  for(const action of [safeCancel,destructiveConfirm]){
    const rect=await action.evaluate(el=>{const r=el.getBoundingClientRect();return{
      left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,
      viewportWidth:window.innerWidth,viewportHeight:window.innerHeight};});
    assert.ok(rect.width>=44&&rect.height>=44,`Confirmation action too small at ${width}px: ${JSON.stringify(rect)}`);
    assert.ok(rect.left>=0&&rect.right<=rect.viewportWidth&&rect.top>=0&&rect.bottom<=rect.viewportHeight,
      `Confirmation action outside viewport at ${width}px: ${JSON.stringify(rect)}`);
  }
  await page.screenshot({path:path.join(dir,`delete-confirm-${width}.png`)});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await page.keyboard.press('Escape');await expect(confirmDialog).not.toBeVisible();
  await expect(editorDelete).toBeFocused();
  assert.equal(sqlite.prepare('SELECT deleted_at FROM facebook_image_posts WHERE id=?').get(row.id).deleted_at,null);
  await dialog.getByLabel('Popis na Facebook',{exact:true}).fill('Neuložený popis');
  await expect(editorDelete).toBeDisabled();
  await expect(dialog).toContainText('Najprv ulož alebo zahoď neuložené zmeny.');
  page.once('dialog',d=>d.dismiss());await dialog.getByRole('button',{name:'Zavrieť',exact:true}).click();await expect(dialog).toBeVisible();
  page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  sqlite.prepare('UPDATE facebook_image_posts SET version=version+1,caption=? WHERE id=?').run('Novšia úprava',row.id);
  await dialog.getByRole('button',{name:'Uložiť koncept',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('medzičasom');await expect(dialog.getByLabel('Popis na Facebook',{exact:true})).toHaveValue('Neuložený popis');
  page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'Zavrieť',exact:true}).click();await expect(dialog).not.toBeVisible();
  await page.locator('article button').filter({hasText:`Príspevok ${width}`}).click();await expect(dialog).toBeVisible();await expect(dialog.getByLabel('Popis na Facebook',{exact:true})).toHaveValue('Novšia úprava');
  await dialog.getByRole('button',{name:'Zrušiť naplánovanie',exact:true}).click();await expect(dialog).not.toBeVisible();
  assert.equal(sqlite.prepare('SELECT scheduled_at FROM facebook_image_posts WHERE id=?').get(row.id).scheduled_at,null);
  assert.equal(sqlite.prepare('SELECT direct_publish_consent FROM facebook_image_posts WHERE id=?').get(row.id).direct_publish_consent,0);
  assert.equal(sqlite.prepare('SELECT approval_status FROM facebook_image_posts WHERE id=?').get(row.id).approval_status,'UNREVIEWED');
  await page.screenshot({path:path.join(dir,`calendar-${width}.png`)});
  const permanent=page.locator('article [data-admin-action="destructive"]').last();
  await expect(permanent).toBeVisible();
  assert.ok(await permanent.evaluate(el=>el.getBoundingClientRect().height)>=44);
  await permanent.click();
  await expect(confirmDialog).toBeVisible();await expect(confirmDialog).toContainText('Koncept sa odstráni');
  await expect(confirmDialog.getByRole('button',{name:'Zrušiť',exact:true})).toBeFocused();
  await confirmDialog.getByRole('button',{name:'Zrušiť',exact:true}).click();
  await expect(confirmDialog).not.toBeVisible();await expect(permanent).toBeFocused();
  assert.equal(sqlite.prepare('SELECT deleted_at FROM facebook_image_posts WHERE id=?').get(row.id).deleted_at,null);
  await permanent.click();
  if(width===390){
    failNextDelete=true;
    await confirmDialog.getByRole('button',{name:'Natrvalo odstrániť',exact:true}).click();
    await expect(confirmDialog.getByRole('alert')).toContainText('Simulované zlyhanie API');
    assert.equal(sqlite.prepare('SELECT deleted_at FROM facebook_image_posts WHERE id=?').get(row.id).deleted_at,null);
    failNextDelete=false;
  }
  const before=deleteCalls;
  await confirmDialog.getByRole('button',{name:'Natrvalo odstrániť',exact:true})
    .evaluate(button=>{button.click();button.click();});
  await expect.poll(()=>sqlite.prepare('SELECT deleted_at FROM facebook_image_posts WHERE id=?').get(row.id).deleted_at).not.toBeNull();
  assert.equal(deleteCalls,before+1,'Double click must submit only one DELETE');
  await expect(page.locator('article button').filter({hasText:`Príspevok ${width}`})).toHaveCount(0);
  await expect(page.getByRole('status').filter({hasText:'natrvalo odstránený'})).toBeVisible();
  await context.close();
 }
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM facebook_image_posts WHERE facebook_post_id IS NOT NULL OR published_at IS NOT NULL').get().n,0);
});
