import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as api from '../lib/notion-profile-v4-values.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../docs/'+p,import.meta.url),'utf8'));
const c=read('notion-profile-field-catalog-v4.json'),m=read('notion-profile-v4-step-4-mapping.json'),s=read('notion-profile-sync-v4-step-3-schema-snapshot.json');
function runChecks(c,m,s,api){
 const {buildProfileContract,canonicalAdmin,encodeNotion,notionToAdmin,equivalentProfileValue,serviceBindings,planServiceColumns,serviceChoiceOperation}=api;
 const eq=(a,b,msg)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg+": "+JSON.stringify(a)+" != "+JSON.stringify(b));};
 const yes=(v,msg)=>{if(!v)throw Error(msg);};
 const rejects=(fn,msg)=>{let failed=false;try{fn()}catch{failed=true;}yes(failed,msg);};
 const contract=buildProfileContract(c,m,s), byId=id=>contract.find(x=>x.adminFieldId===id), ctx={idToPage:(_a,id)=>"00000000-0000-0000-0000-"+String(id).padStart(12,"0"),pageToId:(_a,id)=>Number(id.slice(-12)),helpCategory:"zbierky",defaultHelpActionLabel:category=>category==="zbierky"?"Prispieť":null};
 eq(contract.length,472,"count");eq(new Set(contract.map(x=>x.agenda)).size,8,"agendas");eq(serviceBindings(contract).length,163,"services");
 const failures=[];let passed=0,optionCases=0;
 for(const f of contract){
  try{
   let sample;
   switch(f.actualType){
   case "title": sample="Test";break;
   case "rich_text":sample=f.adminFieldId.endsWith(".gallery")?["/media/a.webp","https://example.com/b.jpg"]:f.field.adminType==="text_list"?["Prvý","Druhý"]:f.field.adminType==="time"?"09:30":"Prvý odsek\n\nDruhý odsek";break;
   case "url":sample="/media/test.webp";break;
   case "number":sample=3;break;
   case "checkbox":sample=0;break;
   case "date":sample=f.field.adminType==="datetime"?"2026-12-02T10:00:00+01:00":"2026-12-02";break;
   case "relation":sample=f.field.empty?.sqlRows===0?[2,1]:1;break;
   case "select":sample=f.options[0].value;break;
   case "multi_select":sample=f.options.slice(0,2).map(o=>o.value);break;
   default:throw Error("unsupported");
   }
   const round=(value)=>{const property=encodeNotion(f,value,ctx);yes(equivalentProfileValue(f,value,property,ctx),"comparison");const decoded=notionToAdmin(f,property,ctx);yes(equivalentProfileValue(f,decoded,property,ctx),"roundtrip");};
   round(sample);
   if(f.actualType==="select")for(const o of f.options){round(o.value);optionCases++;}
   if(f.actualType==="multi_select")for(const o of f.options){round([o.value]);optionCases++;}
   if(f.field.empty?.allowed!==false&&f.actualType!=="checkbox"){round(null);}
   passed++;
  }catch(e){failures.push([f.adminFieldId,e.message]);}
 }
 const f=byId("breeds.energy");yes(equivalentProfileValue(f,0,{number:null}),"rating zero");yes(!equivalentProfileValue(byId("other-help.goalAmount"),0,{number:null}),"amount zero");yes(!equivalentProfileValue(byId("directory.featured"),0,{checkbox:true}),"false stays false");yes(equivalentProfileValue(byId("adoptions.sex"),"UNKNOWN",{select:null}),"explicit UNKNOWN fallback");yes(!equivalentProfileValue(byId("lost-found.type"),"FOUND",{select:null}),"not all options empty");
 const gallery=byId("directory.gallery");yes(equivalentProfileValue(gallery,["/media/a","/images/b"],{rich_text:[{text:{content:"https://psipedia.sk/media/a\nhttps://psipedia.sk/images/b"}}]}),"gallery paths");yes(!equivalentProfileValue(gallery,["/media/a","/images/b"],{rich_text:[{text:{content:"https://psipedia.sk/images/b\nhttps://psipedia.sk/media/a"}}]}),"gallery order");
 const rich=byId("events.description"), markdown="**Tučné** a *kurzíva*\n\n[u](https://example.com)";
 const property=encodeNotion(rich,markdown);yes(property.rich_text.some(p=>p.annotations?.bold),"native bold");eq(notionToAdmin(rich,property),markdown,"format and paragraphs");
 rejects(()=>encodeNotion(byId("directory.name"),null),"required");rejects(()=>encodeNotion(byId("adoptions.approximateAgeMonths"),361),"range");rejects(()=>encodeNotion(byId("events.startDate"),"2026-02-31"),"date");rejects(()=>encodeNotion(byId("events.startTime"),"25:00"),"time");rejects(()=>encodeNotion(byId("adoptions.breedId"),2),"missing relation mapping");
 const bindings=serviceBindings(contract), props=bindings.map(b=>({id:b.propertyId,name:b.name,type:"select",select:{options:[{name:"Áno"},{name:"Nie"}]}})), defs=bindings.map(b=>({id:b.serviceId,label:b.name,status:"ACTIVE"}));
 eq(planServiceColumns(defs,bindings,props).filter(x=>x.action==="keep").length,163,"keep existing");
 const changed=defs.map((d,i)=>i===0?{...d,label:"Nové meno"}:i===1?{...d,status:"RETIRED"}:i===2?{...d,categories:["new"]}:d);
 changed.push({id:"svc.admin.new",label:"Nová služba",status:"ACTIVE"});
 const plan=planServiceColumns(changed,bindings,props);
 eq(plan.slice(0,3).map(x=>x.action),["rename","paused","keep"],"lifecycle");eq(plan.at(-1).action,"create","new");eq(plan.at(-1).schema.select.options.map(o=>o.name),["Áno","Nie"],"options");
 eq(serviceChoiceOperation(1,"svc.admin.new",null).action,"delete","missing row");eq(serviceChoiceOperation(1,"svc.admin.new","no").choice,"no","no row value");
 return {passed,optionCases,failures};
}
test('all 472 mapped fields and every configured select option round-trip; edge and catalog cases',()=>{const r=runChecks(c,m,s,api);assert.deepEqual(r.failures,[]);assert.equal(r.passed,472);console.log(JSON.stringify(r));});
test('new column ID survives restart, rename, retirement and reactivation',async()=>{const contract=api.buildProfileContract(c,m,s),seed=api.serviceBindings(contract);const props=seed.map(b=>({id:b.propertyId,name:b.name,type:'select',select:{options:[{name:'Áno'},{name:'Nie'}]}}));let saved=[];let creates=0,renames=0;const port={loadBindings:async()=>saved.slice(),readProperties:async()=>props.slice(),createProperty:async(name,schema)=>{creates++;const p={id:'new-property',name,type:'select',...schema};props.push(p);return p;},saveBinding:async b=>{saved.push(b);},renameProperty:async(id,name)=>{renames++;const p=props.find(p=>p.id===id);p.name=name;return p;}};let d={id:'svc.admin.test',label:'Nová služba',status:'ACTIVE'};await api.reconcileServiceColumns([d],seed,port);assert.equal(creates,1);await api.reconcileServiceColumns([{...d,label:'Premenovaná'}],seed,port);assert.equal(renames,1);await api.reconcileServiceColumns([{...d,label:'Premenovaná',status:'RETIRED'}],seed,port);await api.reconcileServiceColumns([{...d,label:'Premenovaná',categories:['new']}],seed,port);assert.equal(creates,1);assert.equal(renames,1);assert.equal(saved[0].propertyId,'new-property');});

test('new service uses the same codec without a static mapping or code change',()=>{const d={id:'svc.admin.test',label:'Nová služba',status:'ACTIVE'},b={serviceId:d.id,propertyId:'new-property'},p={id:b.propertyId,name:d.label,type:'select',select:{options:[{id:'y',name:'Áno'},{id:'n',name:'Nie'}]}};const f=api.dynamicServiceMapping(d,b,p,c,'directory-source');assert.deepEqual(api.encodeNotion(f,'no'),{select:{id:'n'}});assert.equal(api.notionToAdmin(f,{select:null}),null);assert.equal(api.notionToAdmin(f,{select:{id:'y',name:'Áno'}}),'yes');});


test('ordinary Admin text retains the visible text regardless of Notion presentation',()=>{
 const contract=api.buildProfileContract(c,m,s);
 const f=id=>contract.find(x=>x.adminFieldId===id);
 const p=(content,url,annotations={})=>({rich_text:[{type:'text',text:{content,...(url?{link:{url}}:{})},annotations}]});
 const checks=[
  ['directory.publicEmail','info@example.invalid','mailto:info@example.invalid'],
  ['directory.publicPhone','+421 900 123 456','tel:+421900123456'],
  ['directory.websiteUrl','https://example.invalid/path','https://example.invalid/path'],
  ['directory.imageAlt','Pes v parku','https://example.invalid'],
  ['directory.description','Prvý odsek\nDruhý odsek','https://example.invalid'],
  ['breeds.needs','Potreba pohybu',null],
  ['other-help.contactNote','Kontaktujte útulok',null],
  ['organizations.description','Verejný popis',null]
 ];
 for(const [id,content,url] of checks){
  const property=p(content,url,{bold:true,italic:true,underline:true,strikethrough:true,code:true,color:'red'});
  assert.equal(api.notionToAdmin(f(id),property),content);
  assert.equal(api.equivalentProfileValue(f(id),content,property),true);
 }
 assert.equal(api.notionToAdmin(f('directory.name'),{title:[{text:{content:'Test názov'},annotations:{bold:true,color:'blue'}}]}),'Test názov');
 assert.equal(api.notionToAdmin(f('directory.imageAlt'),{rich_text:[{type:'mention',plain_text:'Test'}]}),'Test');
 assert.equal(api.notionToAdmin(f('directory.publicPhone'),{rich_text:[]}), '');
 assert.equal(api.notionToAdmin(f('directory.websiteUrl'),{rich_text:[]}),null);
 assert.deepEqual(api.notionToAdmin(f('directory.gallery'),{rich_text:[]}),[]);
 assert.equal(api.notionToAdmin(f('directory.imageUrl'),{url:null}),null);
 const rich=f('events.description');
 assert.equal(api.notionToAdmin(rich,p('Odkaz','https://example.invalid',{bold:true,color:'red',underline:true})),'[**Odkaz**](https://example.invalid)');
 assert.equal(api.notionToAdmin(rich,p('Text',null,{color:'red',code:true,strikethrough:true,underline:true})),'Text');
 assert.equal(api.notionToAdmin(f('events.practicalInfo'),p('Text',null,{italic:true})),'*Text*');
 const plain=f('directory.description');
 const literal='**Existujúci text** a [odkaz](https://example.invalid)';
 assert.equal(api.notionToAdmin(plain,api.encodeNotion(plain,literal)),literal);
});

test('breed gallery codecs preserve ordered URL lines and reject invalid or oversized input', () => {
  const gallery = api.buildProfileContract(c,m,s).find(f => f.adminFieldId === 'breeds.gallery');
  const property = text => ({ rich_text: [{ text: { content: text } }] });
  const a = 'https://psipedia.sk/images/a.webp';
  const b = 'https://psipedia.sk/migrated-media/b.webp';
  assert.deepEqual(api.notionToAdmin(gallery, property(`  ${b}\r\n\r\n${a}\n${a}\n`)), [b, a, a]);
  assert.deepEqual(api.notionToAdmin(gallery, property('   \n')), []);
  assert.throws(() => api.notionToAdmin(gallery, property(a + '\nnot a URL')), /INVALID_IMAGE_URL/);
  assert.throws(() => api.notionToAdmin(gallery, property('https://user@psipedia.sk/images/a.webp')), /V4_INVALID_BREED_GALLERY_URL/);
  assert.throws(() => api.notionToAdmin(gallery, property(a + 'a'.repeat(701))), /V4_INVALID_BREED_GALLERY_URL/);
  assert.throws(() => api.notionToAdmin(gallery, property(Array(31).fill(a).join('\n'))), /V4_BREED_GALLERY_LIMIT/);
  assert.ok(api.equivalentProfileValue(gallery, JSON.stringify([{ imageUrl: '/images/a.webp', imageKey: 'keep', credit: 'keep' }]), property(a)));
});

test('breed origin Taliansko uses the real Notion option in both directions', () => {
  const field = api.buildProfileContract(c,m,s).find(f => f.adminFieldId === 'breeds.controlled.originCountries');
  const id = '0084be7c-be1f-4f56-9436-1256078356d7';
  assert.deepEqual(api.notionToAdmin(field,{multi_select:[{id,name:'Taliansko'}]}),['Taliansko']);
  assert.deepEqual(api.encodeNotion(field,['Taliansko']),{multi_select:[{id}]});
  assert.throws(() => api.notionToAdmin(field,{multi_select:[{id,name:'Iná krajina'}]}),/UNKNOWN_NOTION_OPTION/);
});

test('every mapped breed controlled choice is accepted by the canonical Admin validator, and vice versa', async () => {
 const {BREED_CONTROLLED_FIELDS,validateBreedControlledValue}=await import('../lib/breed-workcopy-controlled.mjs');
 const fields=api.buildProfileContract(c,m,s);
 for(const definition of BREED_CONTROLLED_FIELDS.filter(f=>Array.isArray(f.options))){
  const field=fields.find(f=>f.adminFieldId==='breeds.controlled.'+definition.key);
  assert.ok(field,definition.key);
  assert.deepEqual(field.options.map(o=>String(o.value)).sort(),[...definition.options].sort(),definition.key);
  for(const option of field.options){
   const cell={id:option.id,name:option.name};
   const decoded=api.notionToAdmin(field,field.actualType==='multi_select'?{multi_select:[cell]}:{select:cell});
   const writerValue=definition.type==='multi_select'?decoded:String(decoded);
   assert.deepEqual(validateBreedControlledValue(definition.key,writerValue),writerValue,definition.key+': '+option.name);
  }
  const empty=definition.type==='multi_select'?[]:null;
  assert.deepEqual(validateBreedControlledValue(definition.key,empty),empty);
 }
});

test('Madagaskar and Grónsko round-trip through the canonical breed origin mapping', async () => {
  const {validateBreedControlledValue}=await import('../lib/breed-workcopy-controlled.mjs');
  const field=api.buildProfileContract(c,m,s).find(f=>f.adminFieldId==='breeds.controlled.originCountries');
  for(const [name,id] of [
    ['Madagaskar','e95fc8bb-8e59-413f-a27a-05e09f8c1190'],
    ['Grónsko','14b01c29-02c0-4c84-aef6-c004b981bda1'],
  ]){
    assert.deepEqual(validateBreedControlledValue('originCountries',[name]),[name]);
    assert.deepEqual(api.notionToAdmin(field,{multi_select:[{id,name}]}),[name]);
    assert.deepEqual(api.encodeNotion(field,[name]),{multi_select:[{id}]});
  }
});
