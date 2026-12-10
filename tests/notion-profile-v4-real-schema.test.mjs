import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {buildProfileContract,encodeNotion,notionToAdmin,equivalentProfileValue} from '../lib/notion-profile-v4-values.mjs';
import {roots,readProfileValues} from '../lib/notion-profile-v4-d1.mjs';
import {createV4Runtime} from '../lib/notion-profile-v4-ports.mjs';
import {propertyId,pushProfile,pullProfile} from '../lib/notion-profile-v4-sync.mjs';
import {writeAdminProfileFields,createAdminProfileFromNotion} from '../lib/notion-profile-v4-admin-write.ts';
const read=p=>JSON.parse(readFileSync(new URL('../docs/'+p,import.meta.url),'utf8'));
const catalog=read('notion-profile-field-catalog-v4.json'),mapping=read('notion-profile-v4-step-4-mapping.json'),snapshot=read('notion-profile-sync-v4-step-3-schema-snapshot.json');
const contract=buildProfileContract(catalog,mapping,snapshot);
const definitions=contract.filter(m=>m.field.optionId).map(m=>({id:m.field.optionId,categories:m.field.categories,status:'ACTIVE'}));
const ID=987654321, TARGET=987654322, NOW='2026-12-01T10:00:00.000Z';
const sqlId=s=>'"'+s.replaceAll('"','""')+'"';
function localDatabase(){
 const root='.tmp/clean-d1/state';
 for(const file of readdirSync(root,{recursive:true}).filter(s=>s.endsWith('.sqlite'))){
  const db=new DatabaseSync(join(root,file));
  if(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('managed_breeds','notion_profile_v4_service_columns')").get().n===2)return db;
  db.close();
 }
 throw Error('Fresh local migrated D1 SQLite not found; run db:validate-clean first');
}
function port(sqlite){
 return {prepare(sql){
  const numbered=[...sql.matchAll(/\?(\d+)/g)].map(m=>Number(m[1])-1);
  const stmt=sqlite.prepare(sql.replace(/\?\d+/g,'?'));
  const make=args=>{const values=numbered.length?numbered.map(i=>args[i]):args;
   const execute=()=>{if(stmt.columns().length){const results=stmt.all(...values);return {success:true,results,meta:{changes:sqlite.prepare('SELECT changes() n').get().n}};}return {success:true,results:[],meta:((r)=>({...r,last_row_id:Number(r.lastInsertRowid)}))(stmt.run(...values))};};
   return {all:async()=>execute(),first:async(col)=>{const row=stmt.get(...values)??null;return col&&row?row[col]:row;},run:async()=>execute(),exec:execute};
  };
  return {...make([]),bind:(...args)=>make(args)};
 },async batch(stmts){sqlite.exec('SAVEPOINT v4_batch');try{const results=stmts.map(s=>s.exec());sqlite.exec('RELEASE v4_batch');return results;}catch(e){sqlite.exec('ROLLBACK TO v4_batch; RELEASE v4_batch');throw e;}}};
}
function seed(sqlite,table,id,overrides){
 const columns=sqlite.prepare('PRAGMA table_info('+sqlId(table)+')').all();
 const values={id,...overrides};
 for(const c of columns){
  if(Object.hasOwn(values,c.name)||!c.notnull||c.dflt_value!=null||c.pk)continue;
  values[c.name]=c.name.endsWith('_at')?NOW:c.name.endsWith('_by')?'v4-ci@example.test':c.name.endsWith('_json')?(c.name==='seo_json'?'{}':'[]'):/INT|REAL|NUM/i.test(c.type)?0:'';
 }
 const keys=Object.keys(values).filter(k=>columns.some(c=>c.name===k));
 sqlite.prepare('INSERT INTO '+sqlId(table)+' ('+keys.map(sqlId).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...keys.map(k=>values[k]));
}
function fixture(sqlite){
 // The Directory completion SQL is intentionally outside the generic migration
 // ledger. Reuse the same deployed-schema fixture as the existing Admin CI;
 // it is applied only inside each test's local rollback savepoint.
 sqlite.exec(readFileSync(new URL('../db/isolated/directory_admin_sql_completion.sql',import.meta.url),'utf8'));
 for(const m of contract.filter(m=>/^(svc|attr)\.admin\./.test(m.field.optionId??''))){
  const id=m.field.optionId,cats=m.field.categories;
  sqlite.prepare("INSERT OR IGNORE INTO service_catalog_admin_options(id,kind,label,normalized_label,group_name,meaning,primary_category,categories_json,value_kind,status,notion_mirror_status,version,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,'tri_state','ACTIVE','PENDING',1,?,?,?,?)").run(id,id.startsWith('svc.')?'service':'attribute',m.name,id,'Test',m.name,cats[0],JSON.stringify(cats),NOW,NOW,'v4-ci@example.test','v4-ci@example.test');
 }
 const base={name:'V4 local test',slug:'v4-local-test',created_at:NOW,updated_at:NOW,created_by:'v4-ci@example.test',updated_by:'v4-ci@example.test'};
 seed(sqlite,'directory_profiles',ID,{...base,category:'veterinari',status:'draft',internal_email:'private@example.test'});
 seed(sqlite,'directory_profiles',TARGET,{...base,slug:'v4-local-club',category:'chovatelske-kluby',status:'published'});
 seed(sqlite,'managed_breeds',ID,{...base,status:'draft',fci_number:null});
 // The canonical existing breed editor expects the already-backfilled SQL
 // sidecars for an existing breed; mirror the deployed schema in the fixture.
 for(const table of ['breed_public_facts','breed_editorial_text','breed_fci_standard'])
  sqlite.prepare('INSERT OR IGNORE INTO '+table+'(breed_id) VALUES (?)').run(ID);
 seed(sqlite,'managed_breeds',TARGET,{...base,slug:'v4-local-breed',status:'published',fci_number:null});
 seed(sqlite,'managed_events',ID,{...base,title:'V4 local event',event_type:'Výstava',status:'draft',start_date:'2026-12-01',end_date:null,region:'Nitriansky kraj',internal_notes:'Unmapped private notes'});
 seed(sqlite,'help_organizations',TARGET,{...base,status:'PUBLISHED',type:'CIVIC_ASSOCIATION'});
 seed(sqlite,'help_organizations',ID,{...base,slug:'v4-local-organization',status:'DRAFT',type:'CIVIC_ASSOCIATION'});
 seed(sqlite,'organization_locations',ID,{organization_id:ID,role:'SITE',label:'V4 local',country_code:'SK',is_primary:1,sort_order:0});
 seed(sqlite,'adoption_dogs',ID,{...base,status:'DRAFT',sex:'UNKNOWN',size:'UNKNOWN',birth_date:null,approximate_age_months:null});
 seed(sqlite,'lost_found_dog_reports',ID,{...base,type:'LOST',status:'DRAFT',dog_name:'V4 local dog',event_date:'2026-12-01',breed_id:null,breed_unknown:0,public_latitude:48,public_longitude:18,source:'ADMIN'});
 seed(sqlite,'help_cases',ID,{...base,title:'V4 local help',category:'zbierky',status:'draft',goal_amount:null,raised_amount:null,region:'Nitriansky kraj'});
 seed(sqlite,'managed_eshops',ID,{...base,status:'draft',website_url:'https://example.test',source_url:'https://example.test/source'});
}
const ctx={helpCategory:'zbierky',defaultHelpActionLabel:()=>'Prispieť',idToPage:(_a,id)=>'00000000-0000-0000-0000-'+String(id).padStart(12,'0'),pageToId:(_a,id)=>Number(id.slice(-12))};
function sample(m){
 const id=m.adminFieldId;
 if(m.field.optionId)return 'yes';
 if(id==='directory.category')return 'treneri';
 if(id==='directory.additionalCategories')return ['treneri'];
 if(id.endsWith('.canonicalUrl'))return 'https://psipedia.sk/v4-local-test';
 // Some URL-valued Admin fields intentionally use Notion rich_text.
 if(m.field.adminType==='url'||/HTTP\(S\)|HTTPS/.test(m.field.format??''))return 'https://example.test/v4';
 if(id.endsWith('.countryCode'))return 'CZ';
 if(/email/i.test(id))return 'v4@example.test';
 if(/phone/i.test(id))return '+421900000000';
 if(id==='breeds.height')return '45 cm';
 if(id==='breeds.weight')return '25 kg';
 if(id==='breeds.lifespan')return '12 rokov';
 if(/\.(vyska_|hmotnost_)/.test(id))return '45';
 if(id==='breeds.fciNumber')return 987654;
 switch(m.actualType){
  case 'title':return 'V4 edited title';
  case 'rich_text':return id.endsWith('.gallery')?['https://psipedia.sk/media/a.webp','https://psipedia.sk/images/b.webp']:m.field.adminType==='text_list'?['Prvý','Druhý']:m.field.adminType==='time'?'09:30':'V4 edited text';
  case 'url':return 'https://example.test/v4';
  case 'number':return 3;
  case 'checkbox':return 1;
  case 'date':return m.field.adminType==='datetime'?'2026-12-02T10:00:00.000Z':'2026-12-02';
  case 'relation':return m.field.empty?.sqlRows===0?[TARGET]:TARGET;
  case 'select':return m.options.find(o=>o.value!==null&&o.value!==0&&o.value!=='UNKNOWN')?.value??m.options[0].value;
  case 'multi_select':return m.options.slice(0,1).map(o=>o.value);
  default:throw Error('Missing fixture value '+id);
 }
}
// Every fixture sends the full applicable mapped profile, not a single-field
// SQL patch. Track all fields independently, including shared category options.
function applicable(m,agenda,category,additional=[]){
 if(m.agenda!==agenda)return false;
 if(agenda!=='directory')return true;
 if(m.field.optionId)return m.field.categories.some(c=>c===category||additional.includes(c));
 return (!m.field.category||m.field.category===category)&&(!m.field.categories||m.field.categories.includes(category));
}
function validSample(m,category,variant){
 const id=m.adminFieldId;
 if(id==='directory.category')return category;
 if(id==='directory.additionalCategories')return variant==='secondary'?['treneri']:[];
 if(id==='directory.region')return 'Nitriansky kraj';
 if(id==='directory.postalCode')return '95301';
 if(id==='directory.houseNumber')return '12';
 if(id==='adoptions.birthDate'&&variant==='age')return null;
 if(id==='adoptions.approximateAgeMonths')return variant==='age'?12:null;
 if(id==='lost-found.breedUnknown')return variant==='unknown';
 if(id==='lost-found.breedId'&&variant==='unknown')return null;
 if(id==='lost-found.publicLatitude')return 48;
 if(id==='lost-found.publicLongitude')return 18;
 if(id==='other-help.category')return 'zbierky';
 if(id==='other-help.resolved')return false;
 if(id.endsWith('.reportedDate')||id.endsWith('.deadlineDate'))return '2027-01-02';
 return sample(m);
}
test('all 472 mapped fields round-trip as full profiles through canonical Admin writers on migrated D1',async()=>{
 const sqlite=localDatabase(),db=port(sqlite),failures=[],passed=new Set();
 Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={}, {DB:db,PII_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url'),PII_HASH_KEY:Buffer.alloc(32,2).toString('base64url')});
 sqlite.exec('SAVEPOINT v4_all');
 try{
  fixture(sqlite);
  const categories=contract.find(m=>m.adminFieldId==='directory.category').options.map(o=>o.value);
  const cases=[...categories.map(category=>['directory',category]),...Object.keys(roots).filter(a=>a!=='directory').map(a=>[a,null]),['directory','veterinari','secondary'],['adoptions',null,'age'],['lost-found',null,'unknown']];
  for(const [agenda,category,variant] of cases){
   sqlite.exec('SAVEPOINT v4_profile');
   const fields=contract.filter(m=>applicable(m,agenda,category,variant==='secondary'?['treneri']:[]));
   try{
    if(agenda==='directory')sqlite.prepare('UPDATE directory_profiles SET category=? WHERE id=?').run(category,ID);
    const before=await readProfileValues(db,agenda,ID,fields);
    const page={id:'fixture'},remote=Object.fromEntries(fields.map(m=>[m.notionPropertyId,encodeNotion(m,validSample(m,category,variant),ctx)]));
    let calls=0;
    const port={readProperty:async(_page,m)=>remote[m.notionPropertyId],patchPage:async(_page,properties)=>Object.assign(remote,properties),
     writeFields:async updates=>{assert.equal(updates.length,fields.length);calls++;await writeAdminProfileFields(db,agenda,ID,updates);}};
    assert.equal((await pullProfile({fields,page,port,ctx,adminValues:before.values})).written,fields.length);
    assert.equal(calls,1);
    const after=await readProfileValues(db,agenda,ID,fields);
    for(const m of fields){
     try{assert.ok(equivalentProfileValue(m,after.values[m.adminFieldId],remote[m.notionPropertyId],ctx),'readback');passed.add(m.adminFieldId);}
     catch(error){failures.push([m.adminFieldId,error.message,after.values[m.adminFieldId],validSample(m,category,variant)]);}
    }
    // Force an outgoing change and verify the full profile was mirrored.
    const name=fields.find(m=>m.actualType==='title'||m.adminFieldId==='lost-found.dogName');
    remote[name.notionPropertyId]=encodeNotion(name,'Old Notion name',ctx);
    const mirrored=await pushProfile({fields,page,port,ctx,adminValues:after.values});
    assert.equal(mirrored.written,fields.length);
    assert.equal((await pullProfile({fields,page,port,ctx,adminValues:after.values})).written,0);
    if(agenda==='events')assert.equal(after.root.internal_notes,before.root.internal_notes);
    if(agenda==='directory')assert.equal(after.root.internal_email,before.root.internal_email);
   }catch(error){failures.push([agenda,category,variant??null,error.message,error.stack]);}
   finally{sqlite.exec('ROLLBACK TO v4_profile; RELEASE v4_profile');}
  }
  console.log(JSON.stringify({passed:passed.size,failures,missing:contract.filter(m=>!passed.has(m.adminFieldId)).map(m=>m.adminFieldId)}));
  assert.deepEqual(failures,[]);assert.equal(passed.size,472);
 }finally{sqlite.exec('ROLLBACK TO v4_all; RELEASE v4_all');sqlite.close();}
});
test("legacy single-digit event hours do not block a full profile push", async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  sqlite.exec("SAVEPOINT v4_event_time");
  try {
    fixture(sqlite);
    sqlite.prepare("UPDATE managed_events SET start_time=?, end_time=? WHERE id=?")
      .run("6:00", "9:45", ID);
    const fields = contract.filter(m => m.agenda === "events");
    const { values } = await readProfileValues(db, "events", ID, fields);
    const start = fields.find(m => m.adminFieldId === "events.startTime");
    const end = fields.find(m => m.adminFieldId === "events.endTime");
    const remote = Object.fromEntries(fields.map(m => [
      m.notionPropertyId,
      encodeNotion(m, m === start || m === end ? null : values[m.adminFieldId]),
    ]));
    const notionPort = {
      readProperty: async (_page, m) => remote[m.notionPropertyId],
      patchPage: async (_page, properties) => Object.assign(remote, properties),
    };
    const args = { fields, adminValues: values, page: { id: "fixture" }, port: notionPort };
    assert.equal((await pushProfile(args)).written, fields.length);
    assert.equal(notionToAdmin(start, remote[start.notionPropertyId]), "06:00");
    assert.equal(notionToAdmin(end, remote[end.notionPropertyId]), "09:45");
    assert.equal((await pushProfile(args)).written, 0);
    assert.equal(notionToAdmin(start, { rich_text: [{ plain_text: "7:30" }] }), "07:30");
    assert.throws(() => encodeNotion(start, "24:00"), /INVALID_TIME/);
    assert.throws(() => encodeNotion(end, "9:60"), /INVALID_TIME/);
  } finally {
    sqlite.exec("ROLLBACK TO v4_event_time; RELEASE v4_event_time");
    sqlite.close();
  }
});

test('Directory focus follows the existing Admin projection and metadata writer, including explicit clears',async()=>{
 const sqlite=localDatabase(),db=port(sqlite);
 Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={}, {DB:db,PII_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url'),PII_HASH_KEY:Buffer.alloc(32,2).toString('base64url')});
 sqlite.exec('SAVEPOINT v4_focus');
 try{
  fixture(sqlite);
  const {getManagedDirectoryProfileById}=await import('../lib/directory-store.ts');
  const focus=contract.find(m=>m.adminFieldId==='directory.focus');
  assert.ok(focus);
  sqlite.prepare("UPDATE directory_profiles SET category='kynologicke-kluby' WHERE id=?").run(ID);
  const extra=()=>sqlite.prepare("SELECT text_value FROM directory_profile_extra_fields WHERE profile_id=? AND field_key='Zameranie'").get(ID)?.text_value;
  const fact=()=>sqlite.prepare("SELECT value_text FROM directory_profile_public_facts WHERE profile_id=? AND field_key='Zameranie'").get(ID)?.value_text;
  const expectFocus=async(expected)=>{
   const admin=await getManagedDirectoryProfileById(ID,db);
   const displayed=admin.importData?.Zameranie;
   assert.equal(typeof displayed==='string'?displayed:'',expected);
   const actual=(await readProfileValues(db,'directory',ID,[focus])).values[focus.adminFieldId];
   assert.equal(actual,expected);
   assert.ok(equivalentProfileValue(focus,actual,encodeNotion(focus,expected,ctx),ctx));
  };
  const write=value=>writeAdminProfileFields(db,'directory',ID,[{mapping:focus,value}]);
  await expectFocus('');
  const original='Výcvik poslušnosti, socializácia, agility, rally obedience, dogdance';
  sqlite.prepare("INSERT INTO directory_profile_extra_fields(profile_id,field_key,value_kind,text_value,updated_at,updated_by) VALUES(?,'Zameranie','text',?,?,?)").run(ID,original,NOW,'v4-ci@example.test');
  await expectFocus(original);
  assert.equal(fact(),undefined);
  await write(original);
  assert.equal(fact(),undefined,'unchanged existing value does not create a fact');
  await expectFocus(original);
  await write('  Športová kynológia  ');
  assert.equal(fact(),'Športová kynológia');
  assert.equal(extra(),original);
  await expectFocus('Športová kynológia');
  await write(null);
  assert.equal(fact(),'','explicit empty fact must not resurrect the extra');
  assert.equal(extra(),original);
  await expectFocus('');
  // A different category ignores a fact not approved for that category.
  sqlite.prepare("UPDATE directory_profiles SET category='veterinari' WHERE id=?").run(ID);
  await expectFocus(original);
  await write('Veterinárna starostlivosť');
  assert.equal(extra(),'Veterinárna starostlivosť');
  await expectFocus('Veterinárna starostlivosť');
  await write(null);
  assert.equal(extra(),'');
  await expectFocus('');
 }finally{sqlite.exec('ROLLBACK TO v4_focus; RELEASE v4_focus');sqlite.close();}
});
test('real Admin service endpoint queues and mirrors the full profile; equal webhook makes no extra save',async()=>{
 const sqlite=localDatabase(),db=port(sqlite);sqlite.exec('SAVEPOINT v4_route');
 try{
  fixture(sqlite);
  const fields=contract.filter(f=>applicable(f,'directory','veterinari')),a=fields.find(f=>f.field.optionId==='svc.vet.preventive_exam');
  const source=snapshot.agendas.find(a=>a.agenda==='directory');
  const page={id:'00000000-0000-0000-0000-000000000003',parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{identity:{id:source.identityPropertyId,type:'rich_text',rich_text:[{plain_text:String(ID)}]}}};
  const before=await readProfileValues(db,'directory',ID,fields);
  for(const f of fields)page.properties[f.notionPropertyId]={id:f.notionPropertyId,type:f.actualType,...encodeNotion(f,before.values[f.adminFieldId],ctx)};
  let patches=0,saves=0;
  const request=async(path,method='GET',body)=>{
   if(path.endsWith('/query'))return {results:[structuredClone(page)],has_more:false};
   if(method==='PATCH'){
    assert.equal(path,'/pages/'+page.id);
    assert.equal(Object.keys(body.properties).length,fields.length);
    for(const [id,p] of Object.entries(body.properties)){const m=fields.find(f=>f.notionPropertyId===id);page.properties[id]={id,type:m.actualType,...p};}
    patches++;
   }
   return structuredClone(page);
  };
  const runtime=createV4Runtime({db,request,catalog,mapping,snapshot,loadDefinitions:async()=>definitions,defaultHelpActionLabel:ctx.defaultHelpActionLabel,writeAdminFields:async(agenda,id,updates)=>{saves++;await writeAdminProfileFields(db,agenda,id,updates);}});
  Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={}, {DB:db,NOTION_PROFILE_V4_ENABLED:'true',SERVICE_CATALOG_ADMIN_WRITES_ENABLED:'true'});
  globalThis.__V4_TEST_RUNTIME__=runtime;
  const {PATCH}=await import('../app/api/admin/directory/[id]/service-options/route.ts');
  const response=await PATCH(new Request('https://local.test/api/admin/directory/'+ID+'/service-options',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({optionId:a.field.optionId,choice:'yes',expectedVersion:0})}),{params:Promise.resolve({id:String(ID)})});
  assert.equal(response.status,200);assert.equal(patches,0);
  const queued=sqlite.prepare("SELECT status,changed_properties_json FROM notion_webhook_inbox WHERE page_id=?").all("v4-admin:directory:"+ID);
  assert.equal(queued.length,1);assert.equal(queued[0].status,"PENDING");
  assert.deepEqual(JSON.parse(queued[0].changed_properties_json),{version:4,agenda:"directory",id:ID,create:false});
  const {runNotionWebhookInboxSweep}=await import("../lib/notion-webhook-inbox.ts");
  const {processV4AdminPush}=await import("../lib/notion-profile-v4-outbound.ts");
  const summary=await runNotionWebhookInboxSweep({database:db,process:async()=>{throw Error("unexpected inbound job");},processAdminPush:(job,receipt)=>processV4AdminPush({DB:db,NOTION_PROFILE_V4_ENABLED:"true"},job,receipt)});
  assert.equal(summary.done,1);assert.equal(patches,1);
  assert.equal(notionToAdmin(a,page.properties[a.notionPropertyId]),'yes');
  assert.equal((await runtime.pullNotion(structuredClone(page),{type:'page.properties_updated',data:{}})).written,0);
  assert.equal(saves,0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM notion_webhook_inbox WHERE page_id=? AND status='PENDING'").get("v4-admin:directory:"+ID).n,0);
 }finally{delete globalThis.__V4_TEST_RUNTIME__;globalThis.__CLOUDFLARE_WORKERS_ENV__.NOTION_PROFILE_V4_ENABLED="false";sqlite.exec('ROLLBACK TO v4_route; RELEASE v4_route');sqlite.close();}
});

test("delayed Notion echo waits for a newer coalesced Admin edit and retries from the current page", async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  sqlite.exec("SAVEPOINT v4_stale_echo");
  try {
    fixture(sqlite);
    const fields = contract.filter(field => applicable(field, "directory", "veterinari"));
    const excerpt = fields.find(field => field.adminFieldId === "directory.excerpt");
    const source = snapshot.agendas.find(agenda => agenda.agenda === "directory");
    const page = {
      id: "00000000-0000-0000-0000-000000000038",
      parent: { type: "data_source_id", data_source_id: source.dataSourceId },
      properties: { identity: { id: source.identityPropertyId, type: "rich_text", rich_text: [{ plain_text: String(ID) }] } },
    };
    const setProperty = (field, value) => {
      page.properties[field.notionPropertyId] = {
        id: field.notionPropertyId, type: field.actualType, ...encodeNotion(field, value, ctx),
      };
    };
    const before = await readProfileValues(db, "directory", ID, fields);
    for (const field of fields) setProperty(field, before.values[field.adminFieldId]);
    setProperty(excerpt, "Prvá úprava z Adminu");

    const { enqueueAdminProfilePush } = await import("../lib/notion-webhook-inbox.ts");
    const adminJob = { agenda: "directory", id: ID, create: false };
    const queueKey = "v4-admin:directory:" + ID;
    const event = { type: "page.properties_updated", timestamp: "2026-12-05T21:15:15.953Z" };
    await enqueueAdminProfilePush(db, adminJob, false, true);
    sqlite.prepare("UPDATE notion_webhook_inbox SET received_at = unixepoch('2026-12-05T21:15:00Z') WHERE page_id = ?").run(queueKey);
    sqlite.prepare("UPDATE directory_profiles SET excerpt = ?, updated_at = ? WHERE id = ?")
      .run("Druhá úprava z Adminu", "2026-12-05T21:15:28.000Z", ID);
    await enqueueAdminProfilePush(db, adminJob, false, true);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM notion_webhook_inbox WHERE page_id = ?").get(queueKey).n, 1);

    let writes = 0;
    let completeDuringRead = false;
    const finishJob = (status, completedAt) => sqlite.prepare(
      "UPDATE notion_webhook_inbox SET status = ?, updated_at = ?, outcome = ? WHERE page_id = ?",
    ).run(status, completedAt, status === "DONE" ? "processed" : null, queueKey);
    const runtime = createV4Runtime({
      db, catalog, mapping, snapshot, loadDefinitions: async () => definitions,
      defaultHelpActionLabel: ctx.defaultHelpActionLabel,
      request: async (path, method, body) => {
        if (method === "PATCH") {
          for (const [id, value] of Object.entries(body.properties)) {
            page.properties[id] = { ...page.properties[id], ...value };
          }
        }
        const read = structuredClone(page);
        if (completeDuringRead) {
          finishJob("DONE", Math.floor(Date.now() / 1000));
          completeDuringRead = false;
        }
        return path.endsWith("/query") ? { results: [read], has_more: false } : read;
      },
      writeAdminFields: async (agenda, id, updates) => {
        writes++;
        await writeAdminProfileFields(db, agenda, id, updates);
      },
    });
    const readAdmin = () => sqlite.prepare("SELECT excerpt, internal_email FROM directory_profiles WHERE id = ?").get(ID);
    const pull = currentEvent => runtime.pullNotion(structuredClone(page), currentEvent);

    assert.deepEqual(await pull(event), { deferred: true });
    const inProgressAt = Math.floor(Date.now() / 1000);
    finishJob("REVIEW", inProgressAt);
    assert.deepEqual(await pull(event), { deferred: true });
    finishJob("PROCESSING", inProgressAt);
    completeDuringRead = true;
    assert.deepEqual(await pull(event), { deferred: true });
    assert.equal(writes, 0);
    assert.equal(readAdmin().excerpt, "Druhá úprava z Adminu");

    await runtime.pushAdmin("directory", ID);
    finishJob("DONE", Math.floor(Date.now() / 1000) - 2);
    assert.equal(notionToAdmin(excerpt, page.properties[excerpt.notionPropertyId]), "Druhá úprava z Adminu");
    assert.deepEqual(await pull(event), { written: 0 });
    assert.equal(writes, 0);

    finishJob("PENDING", inProgressAt);
    setProperty(excerpt, "");
    const laterEdit = { ...event, timestamp: "2026-12-05T21:15:30.000Z" };
    assert.ok((await pull(laterEdit)).written > 0);
    assert.equal(writes, 1);
    assert.equal(readAdmin().excerpt ?? "", "");
    assert.equal(readAdmin().internal_email, "private@example.test");
  } finally {
    sqlite.exec("ROLLBACK TO v4_stale_echo; RELEASE v4_stale_echo");
    sqlite.close();
  }
});

test('native creation and identity acknowledgement retry for each agenda on migrated local D1',async()=>{
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const sqlite=localDatabase(),db=port(sqlite),failures=[];
 Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={}, {DB:db,PII_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url'),PII_HASH_KEY:Buffer.alloc(32,2).toString('base64url'),NOTION_PROFILE_V4_ENABLED:'false'});
 sqlite.exec('SAVEPOINT v4_create_all');
 try{
  fixture(sqlite);
  const registry=createIdentityRegistry(db);
  for(const [index,agenda] of Object.keys(roots).entries()){
   sqlite.exec('SAVEPOINT v4_create_case');
   try{
    const category=agenda==='directory'?'veterinari':null,fields=contract.filter(m=>applicable(m,agenda,category));
    const source=snapshot.agendas.find(a=>a.agenda===(agenda==='other-help'?'help':agenda));
    const page={id:'00000000-0000-0000-0000-'+String(index+100).padStart(12,'0'),parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{identity:{id:source.identityPropertyId,type:'rich_text',rich_text:[]}}};
    const relationPage=(a,id)=>({breeds:'10000000',directory:'20000000',organizations:'30000000'}[a]??'40000000')+'-0000-0000-0000-'+String(id).padStart(12,'0');
    const createCtx={...ctx,idToPage:relationPage};
    for(const m of fields)page.properties[m.notionPropertyId]={id:m.notionPropertyId,type:m.actualType,...encodeNotion(m,validSample(m,category),createCtx)};
    let fail=true,creates=0;
    const request=async(path,method='GET',body)=>{
     if(path.endsWith('/query')){
      const identity=page.properties.identity.rich_text.map(t=>t.plain_text??t.text?.content??'').join('');
      return {results:identity===body.filter.rich_text.equals?[structuredClone(page)]:[],has_more:false};
     }
     if(method==='PATCH'){
      assert.equal(path,'/pages/'+page.id);
      if(fail){fail=false;throw Error('TEMPORARY_ID_WRITEBACK');}
      page.properties.identity.rich_text=body.properties[source.identityPropertyId].rich_text;
      return structuredClone(page);
     }
     if(path==='/pages/'+page.id)return structuredClone(page);
     const relatedId=path.split('/').at(-1),id=Number(relatedId.slice(-12));
     const targetAgenda=relatedId.startsWith('30000000')?'organizations':relatedId.startsWith('20000000')?'directory':'breeds';
     const target=snapshot.agendas.find(a=>a.agenda===targetAgenda);
     return {id:relatedId,parent:{type:'data_source_id',data_source_id:target.dataSourceId},properties:{identity:{id:target.identityPropertyId,type:'rich_text',rich_text:[{plain_text:String(id)}]}}};
    };
    const rt=createV4Runtime({db,request,catalog,mapping,snapshot,identityRegistry:registry,loadDefinitions:async()=>definitions,defaultHelpActionLabel:ctx.defaultHelpActionLabel,
      createAdminProfile:async(a,p,u,expected)=>{creates++;return createAdminProfileFromNotion(db,a,p,u,expected);},writeAdminFields:(a,i,u)=>writeAdminProfileFields(db,a,i,u)});
    const before=sqlite.prepare('SELECT COUNT(*) n FROM '+roots[agenda]).get().n;
    await assert.rejects(rt.pullNotion(structuredClone(page),{type:'page.created'}),/TEMPORARY_ID_WRITEBACK/);
    const link=await registry.byPage(page.id);assert.ok(link);
    const replay=await rt.pullNotion(structuredClone(page),{type:'page.properties_updated'});
    assert.equal(replay.created,link.profile_id);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM '+roots[agenda]).get().n,before+1);
    assert.equal(String(sqlite.prepare('SELECT status FROM '+roots[agenda]+' WHERE id=?').get(link.profile_id).status).toLowerCase(),'draft');
    if(agenda==='breeds'){
     const stored=sqlite.prepare('SELECT gallery_json FROM managed_breeds WHERE id=?').get(link.profile_id);
     assert.deepEqual(JSON.parse(stored.gallery_json).map(image=>image.imageUrl),['https://psipedia.sk/media/a.webp','https://psipedia.sk/images/b.webp']);
    }
    assert.equal((await rt.pullNotion(structuredClone(page),{type:'page.properties_updated'})).written,0);
    assert.equal(creates,2); // second call recovered the existing native draft
   }catch(error){failures.push([agenda,error.message,error.stack]);}
   finally{sqlite.exec('ROLLBACK TO v4_create_case; RELEASE v4_create_case');}
  }
  console.log(JSON.stringify({creationAgendas:8-failures.length,failures}));assert.deepEqual(failures,[]);
 }finally{sqlite.exec('ROLLBACK TO v4_create_all; RELEASE v4_create_all');sqlite.close();}
});

test('publication request needs explicit Admin approval; edited term and rejection preserve the profile',async()=>{
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const {receiveV4PublicationRequest,getV4Publication,decideV4Publication}=await import('../lib/notion-profile-v4-publication.ts');
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_publication');
 try{
  fixture(sqlite);
  const pageId='00000000-0000-0000-0000-000000000057';
  await createIdentityRegistry(db).link('events',ID,pageId);
  const req=(date)=>({id:pageId,properties:{'Publikované Psipedia':{type:'date',date:{start:'2026-01-01'}},'Naplánovať publikovanie':{type:'date',date:date?{start:date}:null}}});
  await receiveV4PublicationRequest(db,{id:pageId,properties:{'Publikované Psipedia':{type:'date',date:{start:'2026-01-01'}}}});
  assert.equal((await getV4Publication(db,'events',ID)).request,null);
  const proposed=new Date(Date.now()+3600000).toISOString(),edited=new Date(Date.now()+7200000).toISOString();
  await receiveV4PublicationRequest(db,req(proposed));
  let view=await getV4Publication(db,'events',ID);
  assert.equal(view.request.requestedDate,proposed);assert.equal(view.schedule,null);
  const token=view.request.token;
  await receiveV4PublicationRequest(db,req(proposed));
  assert.equal((await getV4Publication(db,'events',ID)).request.token,token);
  await assert.rejects(decideV4Publication(db,'events',ID,{token:'stale',approve:true,scheduledAt:edited,actor:'admin@example.test'}),/V4_PUBLICATION_REQUEST_CHANGED/);
  view=await decideV4Publication(db,'events',ID,{token,approve:true,scheduledAt:edited,actor:'admin@example.test'});
  assert.equal(view.request,null);assert.equal(view.schedule.scheduledAt,edited);
  assert.equal(sqlite.prepare("SELECT status FROM managed_events WHERE id=?").get(ID).status,'draft');
  await receiveV4PublicationRequest(db,req(proposed));
  assert.equal((await getV4Publication(db,'events',ID)).request,null);
  await receiveV4PublicationRequest(db,req(new Date(Date.now()+10800000).toISOString()));
  view=await getV4Publication(db,'events',ID);
  assert.equal(view.schedule.scheduledAt,edited);
  view=await decideV4Publication(db,'events',ID,{token:view.request.token,approve:false,actor:'admin@example.test'});
  assert.equal(view.request,null);assert.equal(view.schedule.scheduledAt,edited);
  assert.equal(sqlite.prepare("SELECT status FROM managed_events WHERE id=?").get(ID).status,'draft');
 }finally{sqlite.exec('ROLLBACK TO v4_publication; RELEASE v4_publication');sqlite.close();}
});

test('due V4 execution invokes the canonical Directory publisher without changing the perex',async()=>{
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const {processV4Publication}=await import('../lib/notion-profile-v4-publish.ts');
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_publication_execution');
 try{
  fixture(sqlite);
  const pageId='00000000-0000-0000-0000-000000000058';
  const binding={DB:db,NOTION_PROFILE_V4_ENABLED:'true'};
  const job={version:4,agenda:'directory',id:ID,pageId,actor:'admin@example.test',
   scheduledAt:new Date(Date.now()+3600_000).toISOString()};
  const read=()=>sqlite.prepare('SELECT status,excerpt FROM directory_profiles WHERE id=?').get(ID);
  const before=read();
  assert.equal(before.status,'draft');
  assert.equal(await processV4Publication(binding,job),'deferred');
  assert.deepEqual(read(),before);
  const due={...job,scheduledAt:new Date(Date.now()-1000).toISOString()};
  assert.equal(await processV4Publication(binding,due),'ignored');
  assert.deepEqual(read(),before);
  await createIdentityRegistry(db).link('directory',ID,pageId);
  assert.equal(await processV4Publication(binding,due),'processed');
  assert.equal(read().status,'published');
  assert.equal(read().excerpt,before.excerpt);
  assert.ok(sqlite.prepare("SELECT 1 FROM notion_webhook_inbox WHERE event_key LIKE 'v4-admin:%'").get());
 }finally{sqlite.exec('ROLLBACK TO v4_publication_execution; RELEASE v4_publication_execution');sqlite.close();}
});

test('manual Admin retry recovers an enqueue failure without changing the saved profile or resetting ambiguous create receipts',async()=>{
 const {requeueV4AdminProfile}=await import('../lib/notion-profile-v4-requeue.ts');
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_requeue');
 try{
  fixture(sqlite);
  const bindings={DB:db,NOTION_PROFILE_V4_ENABLED:'true'};
  const failing={...db,prepare(sql){if(sql.startsWith('INSERT INTO notion_webhook_inbox'))throw Error('TEMPORARY_D1_FAILURE');return db.prepare(sql);}};
  const before=sqlite.prepare('SELECT * FROM managed_events WHERE id=?').get(ID);
  await assert.rejects(requeueV4AdminProfile({...bindings,DB:failing},'events',ID),/TEMPORARY_D1_FAILURE/);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM notion_webhook_inbox WHERE event_key LIKE 'v4-admin:%'").get().n,0);
  await assert.rejects(requeueV4AdminProfile({...bindings,NOTION_PROFILE_V4_ENABLED:'false'},'events',ID),/V4_DISABLED/);
  await requeueV4AdminProfile(bindings,'events',ID);
  await requeueV4AdminProfile(bindings,'events',ID);
  const key='v4-admin:create:events:'+ID;
  let row=sqlite.prepare('SELECT * FROM notion_webhook_inbox WHERE event_key=?').get(key);
  assert.equal(row.status,'PENDING');assert.equal(JSON.parse(row.changed_properties_json).create,true);
  sqlite.prepare("UPDATE notion_webhook_inbox SET status='REVIEW', attempts=12, changed_properties_json=json_set(changed_properties_json,'$.createStarted',json('true')) WHERE event_key=?").run(key);
  await requeueV4AdminProfile(bindings,'events',ID);
  row=sqlite.prepare('SELECT * FROM notion_webhook_inbox WHERE event_key=?').get(key);
  assert.equal(row.status,'PENDING');assert.equal(row.attempts,0);assert.equal(JSON.parse(row.changed_properties_json).createStarted,true);
  await createIdentityRegistry(db).link('events',ID,'00000000-0000-0000-0000-000000000081');
  await requeueV4AdminProfile(bindings,'events',ID);
  const rows=sqlite.prepare("SELECT changed_properties_json FROM notion_webhook_inbox WHERE event_key LIKE 'v4-admin:%'").all();
  assert.equal(rows.length,2);assert.ok(rows.some(r=>JSON.parse(r.changed_properties_json).create===false));
  assert.deepEqual(sqlite.prepare('SELECT * FROM managed_events WHERE id=?').get(ID),before);
 }finally{sqlite.exec('ROLLBACK TO v4_requeue; RELEASE v4_requeue');sqlite.close();}
});

test('authenticated retry endpoint works even when Notion is unavailable, denies disabled and unauthorized requests',async()=>{
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_retry_route');
 try{
  fixture(sqlite);
  const {GET,POST}=await import('../app/api/admin/record-lifecycle/[kind]/[id]/route.ts');
  const env=globalThis.__CLOUDFLARE_WORKERS_ENV__??={};
  Object.assign(env,{DB:db,NOTION_PROFILE_V4_ENABLED:'true'});
  globalThis.__V4_TEST_RUNTIME__={findNotionTarget:async()=>{throw Error('NOTION_UNAVAILABLE');}};
  const context={params:Promise.resolve({kind:'events',id:String(ID)})};
  const url='https://local.test/api/admin/record-lifecycle/events/'+ID;
  const post=()=>new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'retry-notion-profile'})});
  const failedPreview=await GET(new Request(url),context);
  assert.equal(failedPreview.status,503);assert.equal((await failedPreview.json()).notionRetryAvailable,true);
  const denied=post();denied.headers.set('x-v4-test-deny','true');
  assert.equal((await POST(denied,context)).status,401);
  env.NOTION_PROFILE_V4_ENABLED='false';
  assert.equal((await POST(post(),context)).status,409);
  env.NOTION_PROFILE_V4_ENABLED='true';
  const accepted=await POST(post(),context);
  assert.equal(accepted.status,202);assert.deepEqual(await accepted.json(),{queued:true});
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM notion_webhook_inbox WHERE event_key=?").get('v4-admin:create:events:'+ID).n,1);
 }finally{delete globalThis.__V4_TEST_RUNTIME__;sqlite.exec('ROLLBACK TO v4_retry_route; RELEASE v4_retry_route');sqlite.close();}
});

test('remote deletion notifications for all eight registered profiles never change canonical data',async()=>{
 const {notifyV4RemoteDeletion}=await import('../lib/notion-profile-v4-notifications.ts');
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_remote_delete');
 try{
  fixture(sqlite);
  for(const [index,agenda] of Object.keys(roots).entries()){
   const pageId='00000000-0000-0000-0000-'+String(index+200).padStart(12,'0');
   await createIdentityRegistry(db).link(agenda,ID,pageId);
   const before=sqlite.prepare('SELECT * FROM '+roots[agenda]+' WHERE id=?').get(ID);
   assert.equal(await notifyV4RemoteDeletion(db,pageId),true);
   assert.equal(await notifyV4RemoteDeletion(db,pageId),true);
   assert.deepEqual(sqlite.prepare('SELECT * FROM '+roots[agenda]+' WHERE id=?').get(ID),before);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM admin_notification_events WHERE dedupe_key=?').get('notion-v4/deleted/'+pageId).n,1);
  }
  assert.equal(await notifyV4RemoteDeletion(db,'00000000-0000-0000-0000-000000000999'),false);
 }finally{sqlite.exec('ROLLBACK TO v4_remote_delete; RELEASE v4_remote_delete');sqlite.close();}
});

test('Admin-to-Notion creation reconciles an ambiguous POST using the original numeric identity',async()=>{
 const {createIdentityRegistry}=await import('../lib/notion-profile-v4-identity.mjs');
 const sqlite=localDatabase(),db=port(sqlite);
 sqlite.exec('SAVEPOINT v4_outbound_create');
 try{
  fixture(sqlite);
  const source=snapshot.agendas.find(a=>a.agenda==='events'),registry=createIdentityRegistry(db);
  let page=null,posts=0,started=false;
  const request=async(path,method='GET',body)=>{
   if(path.endsWith('/query'))return {results:page?[structuredClone(page)]:[],has_more:false};
   if(method==='POST'&&path==='/pages'){
    posts++;assert.equal(body.parent.data_source_id,source.dataSourceId);
    const properties={};
    for(const [id,p] of Object.entries(body.properties))properties[id]={id,type:id===source.identityPropertyId?'rich_text':contract.find(m=>m.notionPropertyId===id&&m.agenda==='events').actualType,...p};
    page={id:'00000000-0000-0000-0000-000000000301',parent:body.parent,properties};
    throw Error('AMBIGUOUS_TRANSPORT');
   }
   if(method==='PATCH'){for(const [id,p] of Object.entries(body.properties))page.properties[id]={...page.properties[id],...p};return structuredClone(page);}
   return structuredClone(page);
  };
  const runtime=createV4Runtime({db,request,catalog,mapping,snapshot,identityRegistry:registry,loadDefinitions:async()=>definitions,defaultHelpActionLabel:ctx.defaultHelpActionLabel,writeAdminFields:()=>{throw Error('OUTBOUND_MUST_NOT_WRITE_ADMIN');}});
  await assert.rejects(runtime.pushAdmin('events',ID,true,async value=>{started=value;}),/AMBIGUOUS_TRANSPORT/);
  assert.equal(started,true);assert.equal(posts,1);
  sqlite.prepare('UPDATE managed_events SET title=? WHERE id=?').run('Latest saved title',ID);
  await runtime.pushAdmin('events',ID,!started);
  assert.equal(posts,1);assert.equal((await registry.byProfile('events',ID)).notion_page_id,page.id);
  const title=contract.find(m=>m.adminFieldId==='events.title');
  assert.equal(notionToAdmin(title,page.properties[title.notionPropertyId]),'Latest saved title');
  assert.equal((await runtime.pushAdmin('events',ID,false)).written,0);
 }finally{sqlite.exec('ROLLBACK TO v4_outbound_create; RELEASE v4_outbound_create');sqlite.close();}
});

test('breed gallery keeps retained metadata and order; only an explicit receipt may clear a linked gallery', async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {}, { DB: db });
  sqlite.exec('SAVEPOINT v4_breed_gallery');
  try {
    fixture(sqlite);
    const gallery = contract.find(m => m.adminFieldId === 'breeds.gallery');
    const intro = contract.find(m => m.adminFieldId === 'breeds.intro');
    const source = snapshot.agendas.find(a => a.agenda === 'breeds');
    const fields = contract.filter(m => m.agenda === 'breeds');
    const a = { imageUrl: '/media/a.webp', imageKey: 'key-a', alt: 'ALT A', caption: 'Caption A', credit: 'Credit A' };
    const b = { imageUrl: '/migrated-media/b.webp', imageKey: 'key-b', alt: 'ALT B', caption: 'Caption B', credit: 'Credit B' };
    const duplicate = { ...a, imageKey: 'key-a-2', alt: 'ALT A2', caption: 'Caption A2', credit: 'Credit A2' };
    const fresh = { imageUrl: 'https://psipedia.sk/images/c.webp', imageKey: null, alt: '', caption: '', credit: '' };
    const initial = [a, b, duplicate];
    sqlite.prepare('UPDATE managed_breeds SET gallery_json=? WHERE id=?').run(JSON.stringify(initial), ID);
    const readGallery = () => JSON.parse(sqlite.prepare('SELECT gallery_json FROM managed_breeds WHERE id=?').get(ID).gallery_json);
    const page = {
      id: '00000000-0000-0000-0000-000000000323',
      parent: { type: 'data_source_id', data_source_id: source.dataSourceId },
      properties: {},
    };
    const storeProperty = (m, raw) => {
      page.properties[m.notionPropertyId] = {
        id: m.notionPropertyId, type: m.actualType, ...encodeNotion(m, raw, ctx),
      };
    };
    const before = await readProfileValues(db, 'breeds', ID, fields);
    for (const m of fields) storeProperty(m, before.values[m.adminFieldId]);
    page.properties[source.identityPropertyId] = {
      id: source.identityPropertyId, type: 'rich_text', rich_text: [{ plain_text: String(ID) }],
    };
    const request = async (path, method, body) => {
      if (path.endsWith('/query')) return { results: [structuredClone(page)], has_more: false };
      if (method === 'PATCH') {
        for (const [id, value] of Object.entries(body.properties)) Object.assign(page.properties[id], value);
      }
      return structuredClone(page);
    };
    const runtime = createV4Runtime({
      db, request, catalog, mapping, snapshot, loadDefinitions: async () => definitions,
      defaultHelpActionLabel: ctx.defaultHelpActionLabel,
      writeAdminFields: (agenda, id, updates, mark) => writeAdminProfileFields(db, agenda, id, updates, mark),
    });
    const receipt = (...changed) => ({
      type: 'page.properties_updated', completeProperties: true, data: { updated_properties: changed },
    });

    storeProperty(gallery, []);
    storeProperty(intro, 'A legitimate edit to an unrelated field');
    await runtime.pullNotion(page, receipt(intro.notionPropertyId));
    assert.deepEqual(readGallery(), initial, 'a stale blank cannot clear an existing Admin collection');
    assert.equal(sqlite.prepare('SELECT intro FROM managed_breeds WHERE id=?').get(ID).intro,
      'A legitimate edit to an unrelated field');

    // Receipt arrays stored before completeness provenance must not delete.
    await runtime.pullNotion(page, { ...receipt(gallery.notionPropertyId), completeProperties: undefined });
    assert.deepEqual(readGallery(), initial);

    // Old malformed Notion text must not block a canonical Admin push.
    page.properties[gallery.notionPropertyId].rich_text = [{ text: { content: '[legacy JSON]' } }];
    await runtime.pushAdmin('breeds', ID);
    assert.deepEqual(notionToAdmin(gallery, page.properties[gallery.notionPropertyId]),
      ['https://psipedia.sk/media/a.webp', 'https://psipedia.sk/migrated-media/b.webp', 'https://psipedia.sk/media/a.webp']);

    storeProperty(intro, 'Stale text that is not part of this receipt');
    storeProperty(gallery, [b.imageUrl, a.imageUrl, fresh.imageUrl, duplicate.imageUrl]);
    assert.equal((await runtime.pullNotion(page, receipt(propertyId(gallery.notionPropertyId)))).written, 1);
    assert.deepEqual(readGallery(), [b, a, fresh, duplicate]);
    assert.equal(sqlite.prepare('SELECT intro FROM managed_breeds WHERE id=?').get(ID).intro,
      'A legitimate edit to an unrelated field');

    page.properties[gallery.notionPropertyId].rich_text = [{ text: { content: 'https://psipedia.sk/images/good.webp\ninvalid url' } }];
    await assert.rejects(runtime.pullNotion(page, receipt(gallery.notionPropertyId)), /INVALID_IMAGE_URL/);
    assert.deepEqual(readGallery(), [b, a, fresh, duplicate], 'never writes a partial list');

    storeProperty(gallery, [duplicate.imageUrl, b.imageUrl]);
    assert.equal((await runtime.pullNotion(page, receipt(gallery.notionPropertyId))).written, 1);
    assert.deepEqual(readGallery(), [a, b], 'removal retains the first existing occurrence of a repeated URL');

    storeProperty(gallery, []);
    assert.equal((await runtime.pullNotion(page, receipt(gallery.notionPropertyId))).written, 1);
    assert.deepEqual(readGallery(), [], 'an explicit Notion clear deletes all gallery rows');
    assert.equal((await runtime.pullNotion(page, receipt(gallery.notionPropertyId))).written, 0);

    const { getManagedBreed, saveManagedBreedCombined } = await import('../lib/breed-store.ts');
    const saveAdminGallery = async images => {
      const before = await getManagedBreed(ID);
      await saveManagedBreedCombined({
        database: db, before, patch: { gallery: images }, fields: ['gallery'],
        actor: 'editor@example.test', expectedRevision: before.updatedAt, controlledStatements: () => [],
      });
      await runtime.pushAdmin('breeds', ID);
    };
    await saveAdminGallery([b, a]);
    assert.deepEqual(notionToAdmin(gallery, page.properties[gallery.notionPropertyId]),
      ['https://psipedia.sk/migrated-media/b.webp', 'https://psipedia.sk/media/a.webp']);
    await saveAdminGallery([]);
    assert.deepEqual(notionToAdmin(gallery, page.properties[gallery.notionPropertyId]), []);

    // A native historical external URL may remain and retain metadata, but
    // Notion cannot create a new URL the existing public renderer will drop.
    const legacy = { ...a, imageUrl: 'https://legacy.example/images/a.webp', credit: 'Legacy credit' };
    await saveAdminGallery([legacy, a]);
    assert.deepEqual(notionToAdmin(gallery, page.properties[gallery.notionPropertyId]), [
      'https://legacy.example/images/a.webp', 'https://psipedia.sk/media/a.webp',
    ]);
    storeProperty(gallery, [a.imageUrl, legacy.imageUrl]);
    await runtime.pullNotion(page, receipt(gallery.notionPropertyId));
    assert.deepEqual(readGallery(), [a, legacy]);
    storeProperty(gallery, [a.imageUrl, 'https://other.example/images/new.webp']);
    await assert.rejects(runtime.pullNotion(page, receipt(gallery.notionPropertyId)), /V4_BREED_GALLERY_IMAGE_NOT_OWNED/);
    assert.deepEqual(readGallery(), [a, legacy]);

    // Old malformed Admin galleries are left alone, never cleared or silently
    // rewritten, while legitimate unrelated content continues to synchronize.
    storeProperty(gallery, [a.imageUrl, legacy.imageUrl]);
    const oldNotionGallery = structuredClone(page.properties[gallery.notionPropertyId]);
    const malformed = { ...legacy, imageUrl: 'malformed historical reference' };
    await saveAdminGallery([malformed]);
    storeProperty(intro, 'Stale content to force a normal outbound patch');
    await runtime.pushAdmin('breeds', ID);
    assert.deepEqual(readGallery(), [malformed]);
    assert.deepEqual(page.properties[gallery.notionPropertyId], oldNotionGallery);
    assert.equal(notionToAdmin(intro, page.properties[intro.notionPropertyId]),
      'A legitimate edit to an unrelated field');
  } finally {
    sqlite.exec('ROLLBACK TO v4_breed_gallery; RELEASE v4_breed_gallery');
    sqlite.close();
  }
});

test('existing published breed classification saves preserve missing legacy ratings without bypassing publication rules', async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  Object.assign((globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {}), { DB: db });
  sqlite.exec('SAVEPOINT v4_breed_legacy_ratings');
  try {
    fixture(sqlite);
    const { getManagedBreed, saveManagedBreedCombined } = await import('../lib/breed-store.ts');
    const beforeValues = [0, 3, 0, 0, 0];
    const setRatings = (id, status, values) => sqlite.prepare(
      'UPDATE managed_breeds SET status=?, fci_group=0, fci_section_number=?, energy=?, trainability=?, children=?, family=?, prey_drive=? WHERE id=?',
    ).run(status, '1.1', ...values, id);
    const read = id => sqlite.prepare(
      'SELECT status,fci_group,fci_section_number,energy,trainability,children,family,prey_drive FROM managed_breeds WHERE id=?',
    ).get(id);
    const save = async (id, patch, fields = Object.keys(patch)) => {
      const before = await getManagedBreed(id);
      return saveManagedBreedCombined({
        database: db, before, patch, fields, actor: 'editor@example.test',
        expectedRevision: before.updatedAt, reviewOnSave: false, controlledStatements: () => [],
      });
    };
    setRatings(ID, 'published', beforeValues);
    await save(ID, { fciGroup: 6 });
    assert.deepEqual({ ...read(ID) }, {
      status: 'published', fci_group: 6, fci_section_number: '1.1',
      energy: 0, trainability: 3, children: 0, family: 0, prey_drive: 0,
    });
    const fciGroup = contract.find(m => m.adminFieldId === 'breeds.controlled.fciGroupSelect');
    await writeAdminProfileFields(db, 'breeds', ID, [{ mapping: fciGroup, value: 7 }]);
    assert.deepEqual({ ...read(ID) }, {
      status: 'published', fci_group: 7, fci_section_number: '1.1',
      energy: 0, trainability: 3, children: 0, family: 0, prey_drive: 0,
    });

    const rejected = [
      { status: 'published' },
      { status: 'published', fciGroup: 6 },
      { energy: 0 },
      { trainability: 0 },
      { children: null },
    ];
    const saved = read(ID);
    for (const patch of rejected) {
      await assert.rejects(save(ID, patch), /BREED_DRAFT_REQUIRED_RATINGS/);
      assert.deepEqual(read(ID), saved);
    }
    const trainability = contract.find(m => m.field.adminKey === 'trainability' && m.agenda === 'breeds');
    await assert.rejects(
      writeAdminProfileFields(db, 'breeds', ID, [{ mapping: trainability, value: null }]),
      /BREED_DRAFT_REQUIRED_RATINGS/,
    );
    assert.deepEqual(read(ID), saved);

    await save(ID, { trainability: 4 });
    assert.equal(read(ID).trainability, 4);
    setRatings(ID, 'published', [4, 3, 2, 5, 4]);
    await assert.rejects(save(ID, { children: null }), /BREED_DRAFT_REQUIRED_RATINGS/);
    assert.equal(read(ID).children, 2);
    assert.equal(read(ID).family, 5, 'the legacy family alias is not used to conceal a clear');

    setRatings(ID, 'draft', beforeValues);
    await save(ID, { fciGroup: 6 });
    assert.equal(read(ID).status, 'draft');
    assert.equal(read(ID).energy, 0);
    await assert.rejects(save(ID, { status: 'published' }), /BREED_DRAFT_REQUIRED_RATINGS/);
    assert.equal(read(ID).status, 'draft');
  } finally {
    sqlite.exec('ROLLBACK TO v4_breed_legacy_ratings; RELEASE v4_breed_legacy_ratings');
    sqlite.close();
  }
});

test('published breed Notion pull preserves untouched required ratings, but rejects an explicit clear', async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  Object.assign((globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {}), { DB: db });
  sqlite.exec('SAVEPOINT v4_breed_sparse_page');
  try {
    fixture(sqlite);
    const source = snapshot.agendas.find(a => a.agenda === 'breeds');
    const pageId = '00000000-0000-0000-0000-000000000033';
    const fields = contract.filter(m => m.agenda === 'breeds');
    const field = key => fields.find(m => m.adminFieldId === 'breeds.' + key);
    const history = field('history'), training = field('training'), summary = field('fciStandard.historicky_suhrn'), energy = field('energy');
    const editedPropertyIds = [history, training, summary].map(m => m.notionPropertyId);
    const ratings = fields.filter(m => m.field.empty?.condition?.startsWith('draft combined edit'));
    assert.equal(ratings.length, 8);
    sqlite.prepare(`UPDATE managed_breeds SET status='published',fci_group=2,fci_section_number='2.2',
      energy=0,trainability=0,children=0,family=3,other_dogs=0,apartment=0,grooming=0,shedding=0,prey_drive=0 WHERE id=?`).run(ID);
    const before = await readProfileValues(db, 'breeds', ID, fields);
    const page = { id: pageId, parent: { type: 'data_source_id', data_source_id: source.dataSourceId }, properties: {
      [source.identityPropertyId]: { id: source.identityPropertyId, type: 'rich_text', rich_text: [{ plain_text: String(ID) }] },
    } };
    const storeProperty = (m, value) => {
      page.properties[m.notionPropertyId] = { id: m.notionPropertyId, type: m.actualType, ...encodeNotion(m, value) };
    };
    for (const m of fields) storeProperty(m, before.values[m.adminFieldId]);
    for (const m of ratings) storeProperty(m, null);
    storeProperty(history, 'New breed history from Notion.');
    storeProperty(training, 'New training guidance from Notion.');
    storeProperty(summary, 'New FCI history from Notion.');

    // Reproduce the original full-profile handoff against the unchanged
    // canonical Admin writer: the draft sentinel is not a valid published edit.
    const rejectedFullProfile = fields.map(m => ({ mapping: m, value: notionToAdmin(m, page.properties[m.notionPropertyId]) }));
    await assert.rejects(writeAdminProfileFields(db, 'breeds', ID, rejectedFullProfile), /BREED_DRAFT_REQUIRED_RATINGS/);
    const untouched = await readProfileValues(db, 'breeds', ID, fields);
    assert.deepEqual(untouched.values, before.values);

    let writes = 0;
    const runtime = createV4Runtime({
      db, request: async path => {
        assert.match(path, /\/query$/);
        return { results: [structuredClone(page)], has_more: false };
      },
      catalog, mapping, snapshot, loadDefinitions: async () => definitions,
      defaultHelpActionLabel: ctx.defaultHelpActionLabel,
      writeAdminFields: (agenda, id, updates, mark) => {
        writes++;
        return writeAdminProfileFields(db, agenda, id, updates, mark);
      },
    });
    const receipt = (...changed) => ({
      type: 'page.properties_updated', completeProperties: true, data: { updated_properties: changed },
    });
    // An already failed durable receipt is not removed or acknowledged
    // optimistically: the next normal sweep writes, then clears its error.
    const { runNotionWebhookInboxSweep } = await import('../lib/notion-webhook-inbox.ts');
    const eventId = '00000000-0000-0000-0000-000000000034';
    const due = Math.floor(Date.now() / 1000);
    sqlite.prepare(`INSERT INTO notion_webhook_inbox
      (event_key,page_id,event_type,changed_properties_json,status,attempts,next_attempt_at,last_error_code)
      VALUES (?,?,'page.properties_updated',?,'PENDING',1,?,'DISPATCH_FAILED')`).run(
      eventId, page.id,
      JSON.stringify({ version: 2, properties: editedPropertyIds, completeProperties: true }), due,
    );
    const sweep = await runNotionWebhookInboxSweep({ database: db, now: due * 1000, limit: 1, process: async event => {
      await runtime.pullNotion(page, event);
      return 'processed';
    } });
    assert.deepEqual(sweep, { claimed: 1, done: 1, review: 0, retried: 0 });
    const job = sqlite.prepare('SELECT status, outcome, attempts, last_error_code FROM notion_webhook_inbox WHERE event_key=?').get(eventId);
    assert.deepEqual({ ...job }, { status: 'DONE', outcome: 'processed', attempts: 2, last_error_code: null });

    const after = await readProfileValues(db, 'breeds', ID, fields);
    assert.equal(after.values[history.adminFieldId], 'New breed history from Notion.');
    assert.equal(after.values[training.adminFieldId], 'New training guidance from Notion.');
    assert.equal(after.values[summary.adminFieldId], 'New FCI history from Notion.');
    for (const m of ratings) assert.equal(after.values[m.adminFieldId], 0);
    assert.equal(after.root.family, 3, 'retain the legacy visual fallback without creating persisted scores');
    assert.equal((await runtime.pullNotion(page, receipt(...editedPropertyIds))).written, 0);
    assert.equal(writes, 1, 'replaying the same event does not rewrite the profile');

    // With an exact property receipt, clearing a required rating must stay
    // visible as a failure, even if another field was edited in the same event.
    storeProperty(history, 'Do not write while the requested clear is invalid.');
    const trace = [];
    await assert.rejects(runtime.pullNotion(page, receipt(history.notionPropertyId, propertyId(energy.notionPropertyId)),
      (phase, key, context) => trace.push({ phase, key, context })), /BREED_DRAFT_REQUIRED_RATINGS/);
    assert.deepEqual(trace.at(-1), {
      phase: 'validate_breed_rating', key: 'breeds.energy', context: { agenda: 'breeds', profileId: ID },
    });
    assert.equal(writes, 1);

    // Resolving the same event with a legitimate rating writes both changes,
    // with no special record IDs and no bypass of the existing retry path.
    storeProperty(energy, 4);
    await runtime.pullNotion(page, receipt(history.notionPropertyId, energy.notionPropertyId));
    const fixed = await readProfileValues(db, 'breeds', ID, fields);
    assert.equal(fixed.values[energy.adminFieldId], 4);
    assert.equal(fixed.values[history.adminFieldId], 'Do not write while the requested clear is invalid.');
    assert.equal(writes, 2);

    sqlite.prepare("UPDATE managed_breeds SET status='draft' WHERE id=?").run(ID);
    storeProperty(energy, null);
    await runtime.pullNotion(page, receipt(energy.notionPropertyId));
    const draft = await readProfileValues(db, 'breeds', ID, fields);
    assert.equal(draft.values[energy.adminFieldId], 0, 'draft clears remain supported');
  } finally {
    sqlite.exec('ROLLBACK TO v4_breed_sparse_page; RELEASE v4_breed_sparse_page');
    sqlite.close();
  }
});

test("adoption pulls accept legacy age estimates alongside an exact birth date", async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  sqlite.exec("SAVEPOINT v4_adoption_age");
  try {
    fixture(sqlite);
    const agenda = "adoptions";
    const dateField = "adoptions.birthDate";
    const ageField = "adoptions.approximateAgeMonths";
    const descriptionField = "adoptions.shortDescription";
    const birthDate = "2024-10-02";
    sqlite.prepare("UPDATE adoption_dogs SET birth_date=?, approximate_age_months=? WHERE id=?")
      .run(birthDate, 23, ID);
    const fields = contract.filter(m => m.agenda === agenda);
    const readValues = async () => (await readProfileValues(db, agenda, ID, fields)).values;
    const values = await readValues();
    const remote = Object.fromEntries(fields.map(m => [
      m.notionPropertyId, encodeNotion(m, values[m.adminFieldId], ctx),
    ]));
    const setRemote = (name, value) => {
      const m = fields.find(field => field.adminFieldId === name);
      remote[m.notionPropertyId] = encodeNotion(m, value, ctx);
    };
    const notionPort = {
      readProperty: async (_page, m) => remote[m.notionPropertyId],
      writeFields: updates => writeAdminProfileFields(db, agenda, ID, updates),
    };
    const pull = async (selected = fields) => pullProfile({
      fields: selected,
      page: { id: "fixture" },
      ctx,
      port: notionPort,
      adminValues: await readValues(),
      readAdminAfterWrite: readValues,
    });

    setRemote(descriptionField, "Upravený opis z Notionu.");
    assert.equal((await pull()).written, fields.length);
    let saved = await readValues();
    assert.equal(saved[descriptionField], "Upravený opis z Notionu.");
    assert.equal(saved[dateField], birthDate);
    assert.equal(saved[ageField], null);
    assert.equal((await pull()).written, 0);

    setRemote(dateField, null);
    assert.equal((await pull()).written, fields.length);
    saved = await readValues();
    assert.equal(saved[dateField], null);
    assert.equal(saved[ageField], 23);

    sqlite.prepare("UPDATE adoption_dogs SET birth_date=? WHERE id=?").run(birthDate, ID);
    setRemote(descriptionField, "Samostatná úprava opisu.");
    assert.equal((await pull(fields.filter(m => m.adminFieldId === descriptionField))).written, 1);
    saved = await readValues();
    assert.equal(saved[dateField], birthDate);
    assert.equal(saved[ageField], null);
  } finally {
    sqlite.exec("ROLLBACK TO v4_adoption_age; RELEASE v4_adoption_age");
    sqlite.close();
  }
});

test('Notion breed origin Taliansko reaches the canonical Admin writer', async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  Object.assign((globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {}), { DB: db });
  sqlite.exec('SAVEPOINT v4_breed_italian_origin');
  try {
    fixture(sqlite);
    const origin = contract.find(m => m.adminFieldId === 'breeds.controlled.originCountries');
    const decoded = notionToAdmin(origin, {
      multi_select: [{ id: '0084be7c-be1f-4f56-9436-1256078356d7', name: 'Taliansko' }],
    });
    const readOrigin = () => JSON.parse(sqlite.prepare(
      'SELECT origin_countries_json FROM breed_public_facts WHERE breed_id=?',
    ).get(ID).origin_countries_json);
    assert.equal(readOrigin(), null);
    await writeAdminProfileFields(db, 'breeds', ID, [{ mapping: origin, value: decoded }]);
    assert.deepEqual(readOrigin(), ['Taliansko']);
    await assert.rejects(
      writeAdminProfileFields(db, 'breeds', ID, [{ mapping: origin, value: ['Neexistujúca krajina'] }]),
      /BREED_CONTROLLED_MULTI_SELECT_INVALID/,
    );
    assert.deepEqual(readOrigin(), ['Taliansko']);
  } finally {
    sqlite.exec('ROLLBACK TO v4_breed_italian_origin; RELEASE v4_breed_italian_origin');
    sqlite.close();
  }
});

test('complete independent editorial receipts isolate unrelated invalid properties in all eight agendas', async () => {
 const sqlite=localDatabase(),db=port(sqlite);
 Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={},{
  DB:db,PII_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url'),PII_HASH_KEY:Buffer.alloc(32,2).toString('base64url')
 });
 sqlite.exec('SAVEPOINT v4_scoped_editorial');
 try {
  fixture(sqlite);
  const keys={
   directory:'directory.excerpt',breeds:'breeds.intro',events:'events.excerpt',
   adoptions:'adoptions.shortDescription','lost-found':'lost-found.shortDescription',
   organizations:'organizations.shortDescription','other-help':'other-help.excerpt',
   eshops:'eshops.description'
  };
  const cases = [...Object.entries(keys), ...["city", "venue", "organizer", "admissionFee"].map(key => ["events", "events." + key])];
  for(const [agenda,key] of cases){
   const category=agenda==='directory'?'veterinari':null;
   const fields=contract.filter(m=>applicable(m,agenda,category));
   const target=fields.find(m=>m.adminFieldId===key);
   const other=fields.find(m=>m.actualType==='title'||m.adminFieldId==='lost-found.dogName');
   assert.ok(target&&other&&target!==other);
   await writeAdminProfileFields(db,agenda,ID,fields.map(mapping=>({mapping,value:validSample(mapping,category)})));
   const before=await readProfileValues(db,agenda,ID,fields);
   const source=snapshot.agendas.find(a=>(a.agenda==='help'?'other-help':a.agenda)===agenda);
   const page={id:'00000000-0000-0000-0000-000000000033',parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{
    [source.identityPropertyId]:{id:source.identityPropertyId,type:'rich_text',rich_text:[{plain_text:String(ID)}]},
    [other.notionPropertyId]:{id:other.notionPropertyId,type:other.actualType,[other.actualType]:null}
   }};
   const setTarget=value=>{page.properties[target.notionPropertyId]={id:target.notionPropertyId,type:target.actualType,...encodeNotion(target,value,ctx)};};
   const writes=[];
   const runtime=createV4Runtime({db,catalog,mapping,snapshot,loadDefinitions:async()=>definitions,
    defaultHelpActionLabel:ctx.defaultHelpActionLabel,
    request:async(path,method)=>{
     assert.equal(path,'/data_sources/'+source.dataSourceId+'/query');assert.equal(method,'POST');
     return {results:[structuredClone(page)],has_more:false};
    },
    writeAdminFields:async(a,id,updates,mark)=>{
     writes.push(updates.map(x=>x.mapping.adminFieldId));
     await writeAdminProfileFields(db,a,id,updates,mark);
    }
   });
   const receipt={type:'page.properties_updated',completeProperties:true,data:{updated_properties:[propertyId(target.notionPropertyId)]}};
   setTarget('New editorial text from a verified independent receipt.');
   assert.equal((await runtime.pullNotion(page,receipt)).written,1,agenda);
   let after=await readProfileValues(db,agenda,ID,fields);
   assert.equal(after.values[key],'New editorial text from a verified independent receipt.',agenda);
   assert.deepEqual(after.values[other.adminFieldId],before.values[other.adminFieldId],agenda);
   assert.equal((await runtime.pullNotion(page,receipt)).written,0,agenda);
   setTarget('');
   assert.equal((await runtime.pullNotion(page,receipt)).written,1,agenda);
   after=await readProfileValues(db,agenda,ID,fields);
   assert.equal(after.values[key],'',agenda);
   assert.deepEqual(writes,[[key],[key]],agenda);
   // A legacy or ambiguous receipt must not silently narrow the existing
   // full-profile validation and may not acknowledge missing values.
   setTarget('Must not write from an incomplete receipt.');
   await assert.rejects(runtime.pullNotion(page,{...receipt,completeProperties:undefined}));
   assert.deepEqual(writes,[[key],[key]],agenda);
   assert.equal((await readProfileValues(db,agenda,ID,fields)).values[key],'',agenda);
  }
 }finally{sqlite.exec('ROLLBACK TO v4_scoped_editorial; RELEASE v4_scoped_editorial');sqlite.close();}
});

test('complete breed range receipts update only the named numbers through the canonical Admin writer', async () => {
  const sqlite = localDatabase();
  const db = port(sqlite);
  Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__ ??= {}, { DB: db });
  sqlite.exec('SAVEPOINT v4_breed_ranges');
  try {
    fixture(sqlite);
    const fields = contract.filter(m => m.agenda === 'breeds');
    const source = snapshot.agendas.find(a => a.agenda === 'breeds');
    const before = await readProfileValues(db, 'breeds', ID, fields);
    const page = {
      id: '00000000-0000-0000-0000-000000000398',
      parent: { type: 'data_source_id', data_source_id: source.dataSourceId },
      properties: {},
    };
    const set = (m, value) => {
      page.properties[m.notionPropertyId] = {
        id: m.notionPropertyId, type: m.actualType, ...encodeNotion(m, value, ctx),
      };
    };
    for (const m of fields) set(m, before.values[m.adminFieldId]);
    page.properties[source.identityPropertyId] = {
      id: source.identityPropertyId, type: 'rich_text', rich_text: [{ plain_text: String(ID) }],
    };
    const request = async (path, method) => {
      assert.notEqual(method, 'PATCH', 'the inbound update must not be sent back to Notion');
      if (path.endsWith('/query')) return { results: [structuredClone(page)], has_more: false };
      return structuredClone(page);
    };
    const runtime = createV4Runtime({
      db, request, catalog, mapping, snapshot, loadDefinitions: async () => definitions,
      defaultHelpActionLabel: ctx.defaultHelpActionLabel,
      writeAdminFields: (agenda, id, updates, mark) => writeAdminProfileFields(db, agenda, id, updates, mark),
    });
    const intro = fields.find(m => m.adminFieldId === 'breeds.intro');
    const origin = fields.find(m => m.adminFieldId === 'breeds.controlled.originCountries');
    set(intro, 'Unrelated Notion draft text');
    page.properties[origin.notionPropertyId].multi_select = [{ id: 'unknown', name: 'Unknown' }];
    const changes = [['weightMinKg', 23], ['weightMaxKg', 32], ['lifespanMinYears', 11], ['lifespanMaxYears', 14]];
    const ranges = changes.map(([suffix, value]) => {
      const field = fields.find(m => m.adminFieldId === 'breeds.controlled.' + suffix);
      set(field, value);
      return field;
    });
    const receipt = (...changed) => ({
      type: 'page.properties_updated', completeProperties: true, data: { updated_properties: changed },
    });
    const currentRanges = () => Object.values(sqlite.prepare(
      'SELECT weight_min_kg,weight_max_kg,lifespan_min_years,lifespan_max_years FROM breed_public_facts WHERE breed_id=?'
    ).get(ID));
    const ids = ranges.map((m, i) => i % 2 ? propertyId(m.notionPropertyId) : m.notionPropertyId);
    await assert.rejects(runtime.pullNotion(page, { ...receipt(...ids), completeProperties: false }), /UNKNOWN_NOTION_OPTION/);
    await assert.rejects(runtime.pullNotion(page, receipt(...ids, origin.notionPropertyId)), /UNKNOWN_NOTION_OPTION/);
    assert.deepEqual(currentRanges(), [null, null, null, null]);
    assert.deepEqual(await runtime.pullNotion(page, receipt(...ids)), { written: 4 });
    assert.deepEqual(currentRanges(), [23, 32, 11, 14]);
    assert.equal(sqlite.prepare('SELECT intro FROM managed_breeds WHERE id=?').get(ID).intro, before.values[intro.adminFieldId]);
    assert.deepEqual(await runtime.pullNotion(page, receipt(...ids)), { written: 0 });
    set(ranges[0], 24);
    set(ranges[1], 33);
    assert.deepEqual(await runtime.pullNotion(page, receipt(ids[0])), { written: 1 });
    assert.deepEqual(currentRanges(), [24, 32, 11, 14], 'do not write the unnamed endpoint');
    set(ranges[0], null);
    assert.deepEqual(await runtime.pullNotion(page, receipt(ids[0])), { written: 1 });
    assert.deepEqual(currentRanges(), [null, 32, 11, 14], 'preserve an intentional clear of the named endpoint');
    set(intro, 'A verified mixed editorial and range edit');
    set(ranges[0], 25);
    assert.deepEqual(await runtime.pullNotion(page, receipt(ids[0], intro.notionPropertyId)), { written: 2 });
    assert.deepEqual(currentRanges(), [25, 32, 11, 14]);
    assert.equal(sqlite.prepare('SELECT intro FROM managed_breeds WHERE id=?').get(ID).intro, 'A verified mixed editorial and range edit');
    const coat = fields.find(m => m.adminFieldId === 'breeds.controlled.coatTypes');
    const use = fields.find(m => m.adminFieldId === 'breeds.controlled.useTypes');
    const name = fields.find(m => m.adminFieldId === 'breeds.name');
    page.properties[name.notionPropertyId].title = null;
    set(origin, ['Taliansko']);
    set(coat, ['Krátka']);
    set(use, ['Spoločenský']);
    const choiceIds = [origin, coat, use].map(m=>m.notionPropertyId);
    assert.deepEqual(await runtime.pullNotion(page, receipt(...choiceIds)), { written: 3 });
    let after = await readProfileValues(db, 'breeds', ID, fields);
    for(const [field, expected] of [[origin,['Taliansko']],[coat,['Krátka']],[use,['Spoločenský']]]) {
      assert.deepEqual(apiList(after.values[field.adminFieldId]), expected);
    }
    function apiList(value){return typeof value==='string'?JSON.parse(value):value;}
    assert.deepEqual(await runtime.pullNotion(page, receipt(...choiceIds)), { written: 0 });
    set(origin, []);
    assert.deepEqual(await runtime.pullNotion(page, receipt(origin.notionPropertyId)), { written: 1 });
    after = await readProfileValues(db, 'breeds', ID, fields);
    assert.ok(equivalentProfileValue(origin,after.values[origin.adminFieldId],page.properties[origin.notionPropertyId],ctx));
    assert.deepEqual(apiList(after.values[coat.adminFieldId]), ['Krátka']);

  } finally {
    sqlite.exec('ROLLBACK TO v4_breed_ranges; RELEASE v4_breed_ranges');
    sqlite.close();
  }
});

test('verified organization address edits retain all omitted location inputs and confirm explicit clears',async()=>{
 const sqlite=localDatabase(),db=port(sqlite);
 Object.assign(globalThis.__CLOUDFLARE_WORKERS_ENV__??={}, {DB:db});
 sqlite.exec('SAVEPOINT v4_sparse_location');
 try {
  fixture(sqlite);
  const fields=contract.filter(m=>m.agenda==='organizations');
  const source=snapshot.agendas.find(a=>a.agenda==='organizations');
  const city=fields.find(m=>m.adminFieldId==='organizations.location.city');
  const address=fields.find(m=>m.adminFieldId==='organizations.location.address');
  const name=fields.find(m=>m.adminFieldId==='organizations.name');
  sqlite.prepare('UPDATE organization_locations SET address=?,city=?,district=?,region=?,country_code=? WHERE id=?')
   .run('Original street 10','Original city','Original district','Original region','CZ',ID);
  const readLocation=()=>({...sqlite.prepare('SELECT * FROM organization_locations WHERE id=?').get(ID)});
  const before=readLocation();
  const page={id:'00000000-0000-0000-0000-000000000033',parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{
   [source.identityPropertyId]:{id:source.identityPropertyId,type:'rich_text',rich_text:[{plain_text:String(ID)}]},
   [name.notionPropertyId]:{id:name.notionPropertyId,type:name.actualType,[name.actualType]:null},
  }};
  const set=(m,value)=>{page.properties[m.notionPropertyId]={id:m.notionPropertyId,type:m.actualType,...encodeNotion(m,value,ctx)};};
  const receipt=m=>({type:'page.properties_updated',completeProperties:true,data:{updated_properties:[propertyId(m.notionPropertyId)]}});
  const rt=createV4Runtime({db,catalog,mapping,snapshot,loadDefinitions:async()=>definitions,
   request:async(path,method)=>{
    assert.equal(path,'/data_sources/'+source.dataSourceId+'/query');assert.equal(method,'POST');
    return {results:[structuredClone(page)],has_more:false};
   },
   writeAdminFields:(agenda,id,updates,mark)=>writeAdminProfileFields(db,agenda,id,updates,mark)
  });
  set(city,'New city');
  assert.deepEqual(await rt.pullNotion(page,receipt(city)),{written:1});
  assert.deepEqual(await rt.pullNotion(page,receipt(city)),{written:0});
  set(address,'');
  assert.deepEqual(await rt.pullNotion(page,receipt(address)),{written:1});
  const after=readLocation();
  for(const key of ['id','organization_id','role','label','is_primary','sort_order','district','region','country_code'])
   assert.deepEqual(after[key],before[key],key);
  assert.equal(after.city,'New city');
  assert.equal(after.address,'');
 }finally{sqlite.exec('ROLLBACK TO v4_sparse_location; RELEASE v4_sparse_location');sqlite.close();}
});
