import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { loadContract, ROOTS, decode, planProfile, matchPages, scanNotion, batches } from '../scripts/notion-profile-one-time-content-import.mjs';

const contract=loadContract(),now='2026-12-01T00:00:00Z';
const rt=v=>v?[{plain_text:v}]:[];
function property(m,clear=false){
  const f=m.field;
  const empty=clear&&f.empty?.allowed!==false;
  let v;
  switch(m.actualType){
    case 'title':case 'rich_text':
      v=rt(empty?'':f.id==='events.startTime'||f.id==='events.endTime'?'09:30':
        f.id==='lost-found.source'?'EDITORIAL':f.id==='eshops.focusTags'?'Krmivo\nPomôcky':'Test text');
      break;
    case 'select':v=empty?null:m.options.find(o=>o.value!==null);break;
    case 'multi_select':v=empty?[]:[m.options[m.adminFieldId==='directory.additionalCategories'?1:0]];break;
    case 'checkbox':v=!clear;break;
    case 'number':v=empty?null:f.sql.type==='real'?12.5:2;break;
    case 'date':v=empty?null:{start:f.id==='lost-found.lastSeenDateTime'?'2026-03-01T10:00:00+01:00':'2026-03-01'};break;
    case 'url':v=empty?null:'https://example.test/';break;
    default:throw Error('Unsupported test field '+m.adminFieldId);
  }
  return {id:m.notionPropertyId,type:m.actualType,[m.actualType]:v};
}
const props=(a,clear=false)=>Object.fromEntries(a.fields.map(m=>[m.adminFieldId,property(m,clear)]));
const field=(agenda,id)=>contract[agenda].fields.find(m=>m.adminFieldId===id);
const get=(db,sql,...params)=>db.prepare(sql).get(...params);
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  // Root columns are generated from the audited SQL catalog; the child fixtures
  // reproduce the keys, required metadata and value columns of existing schemas.
  for(const [key,table] of Object.entries(ROOTS)){
    const mapped=contract[key].fields.filter(m=>m.field.sql.table===table);
    const cols=new Map(mapped.map(m=>[m.field.sql.column,m.field.sql.type.toUpperCase()]));
    for(const c of ['slug','status','image_url','image_key','image_alt','gallery_json','logo_url','partner_setting','notion_page_id','breed_id','organization_id','breed_unknown'])if(!cols.has(c))cols.set(c,'TEXT');
    db.exec('CREATE TABLE '+table+' (id INTEGER PRIMARY KEY,'+[...cols].map(([c,t])=>'"'+c+'" '+t).join(',')+')');
    db.exec("INSERT INTO "+table+" (id,slug,status,image_url,image_key,image_alt,gallery_json,logo_url,partner_setting,notion_page_id,breed_id,organization_id,breed_unknown) VALUES (1,'keep-slug','published','photo','key','alt','[\"photo\"]','logo','partner','notion',777,888,0)");
    if(cols.has('seo_json'))db.exec("UPDATE "+table+" SET seo_json='{\"ogImage\":\"keep-og\",\"unmapped\":\"keep\"}'");
  }
  const meta='updated_at TEXT NOT NULL,updated_by TEXT NOT NULL';
  db.exec('CREATE TABLE directory_profile_seo (profile_id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT \'\',description TEXT NOT NULL DEFAULT \'\',focus_keyword TEXT NOT NULL DEFAULT \'\',canonical_url TEXT NOT NULL DEFAULT \'\',og_title TEXT NOT NULL DEFAULT \'\',og_description TEXT NOT NULL DEFAULT \'\',og_image_url TEXT NOT NULL DEFAULT \'\',noindex INTEGER NOT NULL DEFAULT 0,'+meta+')');
  db.exec("INSERT INTO directory_profile_seo (profile_id,og_image_url,updated_at,updated_by) VALUES(1,'keep-og','old','old')");
  for(const [table,col] of [['directory_profile_service_texts','service_text'],['directory_profile_qualifications','qualification_text']]){
    db.exec('CREATE TABLE '+table+' (profile_id INTEGER NOT NULL,item_order INTEGER NOT NULL,'+col+' TEXT NOT NULL,'+meta+',PRIMARY KEY(profile_id,item_order))');
    db.exec("INSERT INTO "+table+" VALUES(1,0,'old','old','old')");
  }
  db.exec('CREATE TABLE directory_profile_opening_hours (profile_id INTEGER NOT NULL,day_of_week INTEGER NOT NULL,hours_text TEXT NOT NULL,'+meta+',PRIMARY KEY(profile_id,day_of_week))');
  db.exec("INSERT INTO directory_profile_opening_hours VALUES(1,1,'old','old','old')");
  db.exec('CREATE TABLE directory_profile_additional_categories (profile_id INTEGER NOT NULL,category TEXT NOT NULL,'+meta+',PRIMARY KEY(profile_id,category))');
  db.exec('CREATE TABLE directory_profile_public_facts (profile_id INTEGER NOT NULL,field_key TEXT NOT NULL,value_text TEXT NOT NULL,'+meta+',PRIMARY KEY(profile_id,field_key))');
  db.exec('CREATE TABLE directory_profile_extra_fields (profile_id INTEGER NOT NULL,field_key TEXT NOT NULL,value_kind TEXT NOT NULL,text_value TEXT,number_value REAL,'+meta+',PRIMARY KEY(profile_id,field_key))');
  db.exec("INSERT INTO directory_profile_extra_fields VALUES(1,'image_alt','text','keep-alt',NULL,'old','old')");
  db.exec('CREATE TABLE directory_profile_filter_values (profile_id INTEGER NOT NULL,category TEXT NOT NULL,filter_id TEXT NOT NULL,value_text TEXT NOT NULL,'+meta+',PRIMARY KEY(profile_id,filter_id))');
  db.exec("CREATE TABLE service_profile_option_choices (profile_id INTEGER NOT NULL,option_id TEXT NOT NULL,choice TEXT NOT NULL CHECK(choice IN ('yes','no')),version INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,created_by TEXT NOT NULL,updated_by TEXT NOT NULL,PRIMARY KEY(profile_id,option_id))");
  db.exec("CREATE TABLE service_catalog_admin_change_audit (entity_type TEXT,profile_id INTEGER,option_id TEXT,next_version INTEGER,prior_version INTEGER)");
  db.exec("INSERT INTO service_profile_option_choices VALUES(1,'unmapped-option','yes',4,'old','old','old','old')");
  db.exec("INSERT INTO service_catalog_admin_change_audit VALUES('choice',1,'svc.vet.preventive_exam',7,6)");
  for(const table of ['breed_public_facts','breed_editorial_text','breed_fci_standard']){
    const cols=contract.breeds.fields.filter(m=>m.field.sql.table===table).map(m=>'"'+m.field.sql.column+'" '+m.field.sql.type.toUpperCase());
    db.exec('CREATE TABLE '+table+' (breed_id INTEGER PRIMARY KEY,'+cols.join(',')+',unmapped TEXT)');
    db.exec("INSERT INTO "+table+"(breed_id,unmapped) VALUES(1,'keep')");
  }
  db.exec("CREATE TABLE organization_locations (id INTEGER PRIMARY KEY,organization_id INTEGER NOT NULL,role TEXT NOT NULL DEFAULT 'UNSPECIFIED',label TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',city TEXT NOT NULL DEFAULT '',district TEXT NOT NULL DEFAULT '',region TEXT NOT NULL DEFAULT '',country_code TEXT NOT NULL DEFAULT 'SK',is_primary INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0)");
  db.exec("INSERT INTO organization_locations(id,organization_id,role,label,address,is_primary,sort_order) VALUES(1,1,'SITE','keep-site','old-site',0,1),(2,1,'LEGAL_SEAT','keep-seat','old-seat',1,0)");
  return db;
}
function apply(db,p){
  assert.deepEqual(p.errors,[]);
  db.exec('BEGIN');
  try{for(const s of p.statements)db.prepare(s.sql).run(...s.params);db.exec('COMMIT');}
  catch(e){db.exec('ROLLBACK');throw Error('SQL fixture failure '+p.statements.map(s=>s.fields.join(',')).join(' | '),{cause:e});}
}

test('472 canonical mappings are partitioned exactly; eight agendas and all 163 V3 choices',()=>{
  const all=Object.values(contract).flatMap(a=>a.fields);
  assert.equal(Object.keys(contract).length,8);
  assert.equal(all.length,448);
  assert.equal(Object.values(contract).flatMap(a=>a.excluded).length,24);
  assert.equal(all.filter(m=>m.field.sql.table==='service_profile_option_choices').length,163);
  assert.equal(all.filter(m=>m.actualType==='relation').length,0);
  assert.equal(all.some(m=>/image|gallery|logo/i.test(m.adminFieldId)),false);
  assert.equal(all.some(m=>m.agenda==='articles'),false);
});
test('all eight planners execute against SQLite; empty values replace previous content and exceptions remain intact',()=>{
  const db=fixture();
  try{
    for(const [key,a] of Object.entries(contract)){
      const p=planProfile(a,1,props(a),now);
      assert.equal(p.written+p.cleared,a.fields.length,key);
      apply(db,p);
      const root=get(db,'SELECT * FROM '+ROOTS[key]+' WHERE id=1');
      assert.equal(root.slug,'keep-slug');assert.equal(root.status,'published');
      assert.equal(root.image_url,'photo');assert.equal(root.image_alt,'alt');assert.equal(root.gallery_json,'["photo"]');
      assert.equal(root.image_key,'key');assert.equal(root.logo_url,'logo');assert.equal(root.partner_setting,'partner');
      assert.equal(root.notion_page_id,'notion');assert.equal(root.breed_id,'777');assert.equal(root.organization_id,'888');
      if(root.seo_json){assert.equal(JSON.parse(root.seo_json).ogImage,'keep-og');assert.equal(JSON.parse(root.seo_json).unmapped,'keep');}
    }
    assert.equal(get(db,"SELECT choice,version FROM service_profile_option_choices WHERE option_id='svc.vet.preventive_exam'").version,8);
    assert.equal(get(db,"SELECT COUNT(*) AS n FROM service_profile_option_choices WHERE option_id<>'unmapped-option'").n,163);
    assert.equal(get(db,"SELECT address FROM organization_locations WHERE id=1").address,'Test text');
    assert.equal(get(db,"SELECT address FROM organization_locations WHERE id=2").address,'old-seat');
    assert.equal(get(db,"SELECT value_text FROM directory_profile_public_facts WHERE field_key='RTG'").value_text,'Test text');
    assert.equal(get(db,"SELECT og_image_url FROM directory_profile_seo WHERE profile_id=1").og_image_url,'keep-og');
    assert.equal(get(db,"SELECT text_value FROM directory_profile_extra_fields WHERE field_key='image_alt'").text_value,'keep-alt');
    assert.equal(get(db,"SELECT weight FROM adoption_dogs WHERE id=1").weight,12.5);
    assert.equal(get(db,"SELECT last_seen_date_time FROM lost_found_dog_reports WHERE id=1").last_seen_date_time,'2026-03-01T09:00:00.000Z');
    // Explicit no must be persisted as no; only absence means DELETE.
    const a=contract.directory,m=field('directory','directory.serviceChoice.svc.vet.preventive_exam');
    const changed=props(a);changed[m.adminFieldId].select=m.options.find(x=>x.value==='no');
    apply(db,planProfile(a,1,changed,now));
    assert.equal(get(db,"SELECT choice FROM service_profile_option_choices WHERE option_id='svc.vet.preventive_exam'").choice,'no');
    for(const a of Object.values(contract))apply(db,planProfile(a,1,props(a,true),now));
    assert.equal(get(db,"SELECT COUNT(*) AS n FROM service_profile_option_choices").n,1);
    assert.equal(get(db,"SELECT choice FROM service_profile_option_choices WHERE option_id='unmapped-option'").choice,'yes');
    for(const t of ['directory_profile_qualifications','directory_profile_service_texts','directory_profile_opening_hours','directory_profile_additional_categories','directory_profile_filter_values'])
      assert.equal(get(db,'SELECT COUNT(*) AS n FROM '+t).n,0,t);
    assert.equal(get(db,'SELECT description FROM directory_profiles WHERE id=1').description,'');
    assert.equal(get(db,'SELECT weight FROM adoption_dogs WHERE id=1').weight,null);
    assert.equal(get(db,'SELECT sex FROM adoption_dogs WHERE id=1').sex,'UNKNOWN');
    assert.equal(get(db,'SELECT apartment_suitable FROM adoption_dogs WHERE id=1').apartment_suitable,null);
    assert.equal(get(db,'SELECT fci_number FROM managed_breeds WHERE id=1').fci_number,null);
    assert.equal(get(db,'SELECT height_min_cm FROM breed_public_facts WHERE breed_id=1').height_min_cm,null);
    assert.equal(get(db,'SELECT coat_types_json FROM breed_public_facts WHERE breed_id=1').coat_types_json,'[]');
    assert.equal(get(db,'SELECT unmapped FROM breed_public_facts WHERE breed_id=1').unmapped,'keep');
    assert.equal(get(db,'SELECT focus_tags_json FROM managed_eshops WHERE id=1').focus_tags_json,'[]');
    assert.equal(get(db,"SELECT og_image_url FROM directory_profile_seo WHERE profile_id=1").og_image_url,'keep-og');
    assert.equal(JSON.parse(get(db,'SELECT seo_json FROM managed_events WHERE id=1').seo_json).ogImage,'keep-og');
    assert.equal(get(db,'SELECT address FROM organization_locations WHERE id=1').address,'');
    assert.equal(get(db,'SELECT address FROM organization_locations WHERE id=2').address,'old-seat');
  }finally{db.close();}
});
test('missing property, unknown option and required blank are errors, never implicit clears',()=>{
  const a=contract.adoptions,p=props(a);
  delete p['adoptions.weight'];
  const result=planProfile(a,1,p,now);
  assert.deepEqual(result.errors,[{field:'adoptions.weight',reason:'MISSING_OR_WRONG_NOTION_PROPERTY'}]);
  assert.equal(result.statements.length,0);
  const m=field('adoptions','adoptions.apartmentSuitable');
  assert.throws(()=>decode(m,{type:'select',select:{id:'fake',name:'Áno'}}),/UNKNOWN_SELECT_OPTION/);
  const name=field('adoptions','adoptions.name');
  assert.throws(()=>decode(name,{type:'title',title:[]}),/REQUIRED_VALUE_EMPTY/);
});
test('only existing unique Psipedia numeric IDs pair; blanks, invalids, duplicates and orphans do not',()=>{
  const a=contract.directory;
  const page=(id,value)=>({id,properties:{identity:{id:a.identityPropertyId,type:'rich_text',rich_text:rt(value)}}});
  const result=matchPages([page('a','1'),page('b','2'),page('c','2'),page('d',''),page('e','bad'),page('f','3')],a,[1,2]);
  assert.deepEqual(result.map(x=>x.reason),[null,'DUPLICATE_NOTION_ID','DUPLICATE_NOTION_ID','INVALID_OR_BLANK_ID','INVALID_OR_BLANK_ID','ID_NOT_IN_D1']);
});
test('Notion pagination exhausts cursors and rejects a repeated cursor',async()=>{
  const a=contract.eshops,seen=[];
  const page=id=>({id,object:'page',parent:{data_source_id:a.dataSourceId},properties:{}});
  const mock=async(_url,_token,body)=>{seen.push(body.start_cursor??null);return {ok:true,json:async()=>body.start_cursor?{results:[page('b')],has_more:false}:{results:[page('a')],has_more:true,next_cursor:'next'}};};
  assert.equal((await scanNotion(a,['token'],mock)).length,2);
  assert.deepEqual(seen,[null,'next']);
  await assert.rejects(scanNotion(a,['token'],async()=>({ok:true,json:async()=>({results:[],has_more:true,next_cursor:'same'})})),/INVALID_NOTION_CURSOR/);
});
test('batch grouping never splits a profile; 80 statements maximum for normal profiles',()=>{
  const plans=Array.from({length:31},(_,i)=>({id:i,statements:Array.from({length:12},()=>({sql:'SELECT 1',params:[]}))}));
  const groups=batches(plans);
  assert.equal(groups.flat().length,31);
  assert.ok(groups.every(g=>g.flatMap(p=>p.statements).length<=80));
});

test('explicit blank organization type or help category preserves the required column and updates the actual content', () => {
  const cases = [
    { agenda: 'organizations', fieldId: 'organizations.type', column: 'type', current: 'SHELTER', next: 'NONPROFIT', text: 'organizations.description' },
    { agenda: 'other-help', fieldId: 'other-help.category', column: 'category', current: 'zbierky', next: 'docasna-opatera', text: 'other-help.description' },
  ];
  for (const { agenda, fieldId, column, current, next, text } of cases) {
    const a = contract[agenda];
    const fields = [field(agenda, fieldId), field(agenda, text)];
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(`CREATE TABLE ${ROOTS[agenda]} (id INTEGER PRIMARY KEY, ${column} TEXT NOT NULL, description TEXT NOT NULL)`);
      db.prepare(`INSERT INTO ${ROOTS[agenda]} VALUES(1, ?, 'old')`).run(current);
      const subset = { ...a, fields };
      const properties = {
        classification: { ...property(fields[0]), select: null },
        body: { ...property(fields[1]), rich_text: rt('new') },
      };
      const p = planProfile(subset, 1, properties, now);
      assert.equal(p.preserved, 1, agenda);
      assert.equal(p.written, 1);
      assert.equal(p.cleared, 0);
      assert.equal(p.statements[0].fields.includes(fieldId), false);
      apply(db, p);
      assert.deepEqual({ ...get(db, `SELECT ${column}, description FROM ${ROOTS[agenda]}`) }, { [column]: current, description: 'new' });
      properties.body.rich_text = [];
      properties.classification.select = fields[0].options.find(o => o.value === next);
      const set = planProfile(subset, 1, properties, now);
      assert.equal(set.preserved, 0);
      assert.equal(set.cleared, 1);
      apply(db, set);
      assert.deepEqual({ ...get(db, `SELECT ${column}, description FROM ${ROOTS[agenda]}`) }, { [column]: next, description: '' });
      properties.classification.select = { id: 'foreign', name: 'foreign' };
      assert.equal(planProfile(subset, 1, properties, now).statements.length, 0);
      delete properties.classification;
      assert.deepEqual(planProfile(subset, 1, properties, now).errors, [{ field: fieldId, reason: 'MISSING_OR_WRONG_NOTION_PROPERTY' }]);
    } finally { db.close(); }
  }
});

test('retired other-help category is never newly assigned', () => {
  const a = contract['other-help'];
  const m = field('other-help', 'other-help.category');
  const properties = props(a);
  properties[m.adminFieldId].select = m.options.find(o => o.value === 'urgentne-pripady');
  const p = planProfile(a, 1, properties, now);
  assert.deepEqual(p.errors, []);
  assert.equal(p.preserved, 1);
  assert.equal(p.statements.some(x => x.fields.includes(m.adminFieldId)), false);
});
