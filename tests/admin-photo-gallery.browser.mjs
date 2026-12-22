// Isolated browser regression; no application server, D1, R2 or external uploads.
// Run: node tests/admin-photo-gallery.browser.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
const bundle = await build({
  stdin: {contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AdminPhotoGallery}from'./components/admin-photo-gallery';import{uploadAdminImage}from'./lib/admin-image-upload';window.__uploadAdminImage=uploadAdminImage;function App(){const[v,setV]=useState(['/media/one.webp','/media/two.webp']);const[b,setB]=useState(false);return <><AdminPhotoGallery value={v} onChange={setV} folder="lost-found" limit={4} onBusyChange={setB}/><output id="value" hidden>{JSON.stringify(v)}</output><button id="save" disabled={b}>Uložiť</button></>}createRoot(document.getElementById('root')).render(<App/>);`, resolveDir:process.cwd(), loader:"tsx"},
  bundle:true, write:false, outdir:"/tmp/psipedia-gallery-browser", jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
});
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:320,height:800}});
  const uploads=[]; const uploadBodies=[];
  await page.route("http://gallery.test/**",async route=>{
    const request=route.request();
    if(request.url().endsWith('/api/admin/uploads')){
      uploads.push(request.headers()['x-upload-folder']);
      const name=decodeURIComponent(request.headers()['x-file-name']);
      const body=request.postDataBuffer();
      uploadBodies.push({name, type:request.headers()['content-type'], original:Number(request.headers()['x-original-size']), bytes:body?.length??0, signature:body?.subarray(0,12).toString('ascii')??''});
      if(name==='fail.png')return route.fulfill({status:400,json:{error:'Testované zlyhanie'}});
      if(name==='last.png')await new Promise(resolve=>setTimeout(resolve,500));
      return route.fulfill({status:200,json:{imageUrl:'/media/'+name,imageKey:name}});
    }
    if(request.resourceType()==='document') return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
    return route.fulfill({status:404,body:''});
  });
  await page.goto('http://gallery.test/');
  for(const output of bundle.outputFiles) {
    if(output.path.endsWith('.css'))await page.addStyleTag({content:output.text});
    else if(output.path.endsWith('.js'))await page.addScriptTag({content:output.text});
  }
  // Actual valid PNGs: byte-signature validation must stay enabled.
  const sample=async(width,height)=>Buffer.from(await page.evaluate(async ({width,height})=>{
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const context=canvas.getContext('2d');
    const gradient=context.createLinearGradient(0,0,width,height);
    gradient.addColorStop(0,'#213355');gradient.addColorStop(.4,'#e5af62');gradient.addColorStop(1,'#237151');
    context.fillStyle=gradient;context.fillRect(0,0,width,height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  },{width,height}));
  const smallPng=await sample(24,16), largePng=await sample(3000,1200);
  assert.ok(largePng.length<2.5*1024*1024,'wide but lightweight PNG must exercise dimension check');
  const values=async()=>JSON.parse(await page.locator('#value').textContent());
  await page.getByRole('button',{name:'Posunúť fotografiu 2 dopredu',exact:true}).click();
  assert.deepEqual(await values(),['/media/two.webp','/media/one.webp']);
  await page.getByRole('button',{name:'Odstrániť fotografiu 1 z galérie'}).click();
  assert.deepEqual(await values(),['/media/one.webp']);
  const input=page.getByLabel('Pridať fotografiu z URL');
  await input.fill('javascript:alert(1)');await input.press('Enter');
  assert.match(await page.getByRole('alert').textContent(),/platnú/);
  assert.deepEqual(await values(),['/media/one.webp']);
  await input.fill('/media/three.webp');await input.press('Enter');
  assert.deepEqual(await values(),['/media/one.webp','/media/three.webp']);
  // Uppy Dashboard replaces the old single file input. Use the visible
  // action and the actual standard (non-folder) picker in its modal.
  const openUppy=async()=>{
    await page.getByRole('button',{name:'Nahrať fotografie',exact:true}).click();
    await page.locator('.uppy-Dashboard-input:not([webkitdirectory])').waitFor({state:'attached'});
  };
  const chooseFiles=async(files)=>{
    await page.locator('.uppy-Dashboard-input:not([webkitdirectory])').setInputFiles(files);
  };
  await openUppy();
  // One successful upload must survive a later failure in the same batch.
  await chooseFiles([
    {name:'ok.png',mimeType:'image/png',buffer:largePng},
    {name:'fail.png',mimeType:'image/png',buffer:smallPng},
  ]);
  await page.locator('.uppy-StatusBar-actionBtn--upload').click();
  await page.getByRole('alert').filter({hasText:'Testované zlyhanie'}).waitFor();
  assert.deepEqual(await values(),['/media/one.webp','/media/three.webp','/media/ok.webp']);
  assert.deepEqual(uploads,['lost-found','lost-found']);
  const compressed=uploadBodies.find(item=>item.name==='ok.webp');
  const unchanged=uploadBodies.find(item=>item.name==='fail.png');
  assert.equal(compressed.type,'image/webp');
  assert.equal(compressed.original,largePng.length);
  assert.ok(compressed.bytes<largePng.length);
  assert.match(compressed.signature,/^RIFF....WEBP/s);
  assert.equal(unchanged.bytes,smallPng.length,'small valid photo preserved byte-for-byte size');
  assert.equal(await page.locator('#save').isEnabled(),true);
  await page.locator('.uppy-Dashboard-close').click();
  await openUppy();
  // With one remaining slot Uppy switches to a native single-file picker,
  // so the browser prevents selecting two files in the first place.
  assert.equal(await page.locator('.uppy-Dashboard-input:not([webkitdirectory])').getAttribute('multiple'), null);
  assert.equal(uploads.length,2);
  // Exercise the real Dashboard upload click after retry/error state.
  // The authenticated request is delayed so the visible busy state can be
  // inspected; a successful batch must close the modal and update the owner.
  await chooseFiles([{name:'last.png',mimeType:'image/png',buffer:smallPng}]);
  await page.locator('.uppy-StatusBar-actionBtn--upload').click();
  await page.waitForFunction(()=>document.querySelector('#save')?.hasAttribute('disabled'));
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#value').textContent).includes('/media/last.png'));
  await page.locator('.uppy-Dashboard-Modal').waitFor({state:'hidden'});
  assert.deepEqual(await values(),['/media/one.webp','/media/three.webp','/media/ok.webp','/media/last.png']);
  assert.deepEqual(uploads,['lost-found','lost-found','lost-found']);
  assert.equal(await page.locator('#save').isEnabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  // Safari-like decode fallback: force createImageBitmap unavailable. The
  // shared single-upload path still optimizes via HTMLImage and Uppy Compressor.
  const direct=await page.evaluate(async data=>{
    Object.defineProperty(window,'createImageBitmap',{value:undefined,configurable:true});
    const mislabeled=new File([new Uint8Array(data)],'iphone.jpg',{type:'image/jpeg'});
    return window.__uploadAdminImage(mislabeled,'facebook-images');
  },[...largePng]);
  assert.equal(direct.originalBytes,largePng.length);
  assert.equal(direct.optimized,true);
  const mobile=uploadBodies.at(-1);
  assert.equal(mobile.name,'iphone.webp');
  assert.equal(mobile.type,'image/webp');
  assert.ok(mobile.bytes<largePng.length);
  assert.equal(mobile.original,largePng.length);
  const beforeUnsupported=uploadBodies.length;
  const rejected=await page.evaluate(async()=>{
    try { await window.__uploadAdminImage(new File([new Uint8Array([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0])],'iphone.heic',{type:'image/heic'}),'articles');return null; }
    catch(error){return error.message;}
  });
  assert.match(rejected,/HEIC\/HEIF/);
  assert.equal(uploadBodies.length,beforeUnsupported,'invalid/unsupported file cannot reach API');
  console.log('PASS Uppy gallery and real compression: reorder, URL validation, preview, partial failure, upload click, visible busy, modal close, capacity, folder, 320px');
} finally { await browser.close(); }
