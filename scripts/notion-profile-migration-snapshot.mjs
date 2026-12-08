// Pure, read-only snapshot bridge. Hydrators own reads; their unresolved values
// cannot be interpreted as clears. The returned plan contains private content.
import {canonicalAdmin,equivalentProfileValue,notionToAdmin} from '../lib/notion-profile-v4-values.mjs';
import {directoryApplicability,norm,reconcileStrict} from './notion-profile-readonly-content-audit.mjs';

const own=(o,k)=>o!=null&&Object.hasOwn(o,k);
const scoped=f=>!!(f.optionId||f.category||f.categories);
const readable=(p,m)=>p?.type===m.actualType&&own(p,p.type)&&p[p.type]!==undefined;
const stable=p=>p.toLowerCase();
function propertiesById(properties){
  const out=new Map();
  for(const p of Object.values(properties??{})){
    if(typeof p?.id!=='string')throw Error('INVALID_HYDRATED_PROPERTY_ID');
    const k=norm(p.id);
    if(out.has(k))throw Error('DUPLICATE_HYDRATED_PROPERTY_ID');
    out.set(k,p);
  }
  return out;
}
function categoryFromSource(a,props){
  const m=a.fields.find(m=>m.adminFieldId==='other-help.category');
  const p=m&&props.get(norm(m.notionPropertyId));
  if(!m||!readable(p,m))return null;
  try{return notionToAdmin(m.v4,p)??null;}catch{return null;}
}

/**
 * Data inputs:
 *   datasets: [{ agenda: contract()[key], notionPages: active, fully hydrated [],
 *                adminIds: canonical IDs [], adminValuesById: Map<id, logical field values object> }]
 *   registry: migrationIdentityIndex(...) from a verified independent read
 * Notion page properties must be fully hydrated. Admin read adapters must omit
 * unobserved values, not assign null. Partial/ambiguous results cannot be applied.
 */
export function buildProfileMigrationSnapshot(datasets,registry){
  const pageIndex=new Map(),seenAgendas=new Set();
  const linked=datasets.map(d=>{
    const a=d.agenda.agenda;
    if(seenAgendas.has(a))throw Error('DUPLICATE_MIGRATION_AGENDA');
    seenAgendas.add(a);
    const result=reconcileStrict(d.agenda,d.notionPages,d.adminIds,registry);
    for(const [page,id] of result.pageIndex){
      const k=stable(page);
      if(pageIndex.has(k))throw Error('DUPLICATE_MIGRATION_PAGE');
      pageIndex.set(k,{agenda:a,id});
    }
    return {d,result};
  });
  const snapshots=linked.map(({d,result})=>{
    const a=d.agenda,rows=[];
    const totals={compared:0,matched:0,different:0,unreadable:0,notApplicable:0};
    for(const {id,page} of result.pairs){
      const values=d.adminValuesById.get(id);
      const props=propertiesById(page.properties);
      const applicability=a.agenda==='directory'?directoryApplicability(a,props):null;
      const ctx={
        helpCategory:a.agenda==='other-help'?categoryFromSource(a,props):undefined,
        pageToId:(target,pageId)=>{
          const x=typeof pageId==='string'?pageIndex.get(stable(pageId)):null;
          return x?.agenda===target?x.id:undefined;
        },
      };
      const fields=[];
      function add(m,state,other={}){
        totals[state]++;
        fields.push({fieldId:m.adminFieldId,state,...other});
      }
      for(const m of a.fields){
        const id=m.adminFieldId,f=m.f,p=props.get(norm(m.notionPropertyId));
        if(a.agenda==='directory'&&scoped(f)){
          if(!applicability){add(m,'unreadable',{reason:'NOTION_CATEGORY_SCOPE_UNRESOLVED'});continue;}
          if(!applicability(f)){add(m,'notApplicable');continue;}
        }
        // Never allow codec defaults to turn an unread property/value into null.
        if(!readable(p,m)){add(m,'unreadable',{reason:'NOTION_PROPERTY_NOT_READ'});continue;}
        if(!own(values,id)||values[id]===undefined){add(m,'unreadable',{reason:'D1_VALUE_NOT_READ'});continue;}
        try{
          const before=canonicalAdmin(m.v4,values[id],ctx);
          const desired=notionToAdmin(m.v4,p,ctx);
          const equal=equivalentProfileValue(m.v4,values[id],p,ctx);
          totals.compared++;
          add(m,equal?'matched':'different',{before,desired});
        }catch{add(m,'unreadable',{reason:'PROFILE_VALUE_UNRESOLVED'});}
      }
      rows.push({id,pageId:page.id,notionRevision:page.last_edited_time??null,fields});
    }
    const coverageComplete=rows.length===d.notionPages.length&&totals.unreadable===0;
    return {agenda:a.agenda,activeNotion:d.notionPages.length,verifiedPairs:rows.length,
      identityIssues:result.issues,totals,coverageComplete,rows};
  });
  return {snapshots};
}

export function safeProfileMigrationSummary(snapshot){
  return snapshot.snapshots.map(({agenda,activeNotion,verifiedPairs,identityIssues,totals,coverageComplete})=>({
    agenda,activeNotion,verifiedPairs,totals,coverageComplete,
    identityCounts:Object.fromEntries(Object.entries(identityIssues).map(([k,rows])=>[k,rows.length])),
  }));
}
