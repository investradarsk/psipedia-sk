import { ADMIN_PUSH_PREFIX } from "./notion-admin-profile-queue.ts";
import { overlayDirectory0170EditorialFields } from "./directory-0170-editorial-read.ts";

export const roots=Object.freeze({directory:"directory_profiles",breeds:"managed_breeds",events:"managed_events",adoptions:"adoption_dogs","lost-found":"lost_found_dog_reports",organizations:"help_organizations","other-help":"help_cases",eshops:"managed_eshops"});
const owners=Object.freeze({...Object.fromEntries(Object.values(roots).map(t=>[t,"id"])),breed_public_facts:"breed_id",breed_editorial_text:"breed_id",breed_fci_standard:"breed_id",directory_profile_seo:"profile_id",directory_profile_additional_categories:"profile_id",directory_profile_service_texts:"profile_id",directory_profile_extra_fields:"profile_id",directory_profile_qualifications:"profile_id",directory_profile_opening_hours:"profile_id",directory_profile_filter_values:"profile_id",directory_profile_public_facts:"profile_id",service_profile_option_choices:"profile_id",directory_profile_media:"profile_id",organization_locations:"organization_id",breed_directory_relations:"profile_id",directory_breeder_club_relations:"station_profile_id"});
const lists=new Set(["directory_profile_additional_categories","directory_profile_service_texts","directory_profile_qualifications","directory_profile_media","breed_directory_relations","directory_breeder_club_relations"]);
const ordered=new Set(["directory_profile_service_texts","directory_profile_qualifications","directory_profile_media"]);
const idn=s=>{if(typeof s!=="string"||!/^[_a-z][_a-z0-9]*$/i.test(s))throw Error("INVALID_SQL_IDENTIFIER");return '"'+s+'"';};
const check=(v,code)=>{if(!v)throw Error(code);};
function whereFor(m,id){
 const s=m.field.sql,owner=owners[s.table];check(owner,"UNMAPPED_SQL_OWNER");
 const pairs=[[owner,id]];
 if(s.rowKey&&!Array.isArray(s.rowKey))for(const [k,v] of Object.entries(s.rowKey))if(k!==owner)pairs.push([k,v]);
 return pairs;
}
function selectRows(m,rows,id){
 const s=m.field.sql;
 let found=rows.filter(r=>whereFor(m,id).every(([k,v])=>r[k]===v));
 if(s.table==="organization_locations")found=found.sort((a,b)=>Number(b.role==="SITE")-Number(a.role==="SITE")||b.is_primary-a.is_primary||a.sort_order-b.sort_order||a.id-b.id).slice(0,1);
 if(ordered.has(s.table))found=found.sort((a,b)=>a.item_order-b.item_order);
 return found;
}
function readValue(m,rows,id){
 const s=m.field.sql,found=selectRows(m,rows,id);
 if(lists.has(s.table)){
  if(s.table==="directory_profile_media")return found.map(r=>r.image_url|| (r.image_key?"/media/"+r.image_key:null));
  return found.map(r=>r[s.column]);
 }
 check(found.length<=1,"AMBIGUOUS_SQL_FIELD");
 let v=found[0]?.[s.column];
 if(s.jsonPath&&v!==null&&v!==undefined){
  const obj=typeof v==="string"?JSON.parse(v):v;check(obj&&typeof obj==="object"&&!Array.isArray(obj),"INVALID_SQL_JSON");
  v=obj[s.jsonPath];
 }
 if(v===undefined||v===null){
  if(m.actualType==="checkbox")return s.jsonPath?false:0;
  if(m.field.empty?.sqlRows===0&&lists.has(s.table))return [];
  return null;
 }
 return v;
}
/** A ready outbound receipt can coalesce newer saves, so use the profile revision. */
export async function hasNewerAdminSave(db, agenda, id, eventTimestamp, readStartedAt) {
  const eventTime = typeof eventTimestamp === "string" ? Date.parse(eventTimestamp) : NaN;
  if (!Number.isFinite(eventTime)) return false;
  const row = await db.prepare(`
    SELECT 1 FROM ${idn(roots[agenda])} profile
    WHERE profile.id = ? AND julianday(profile.updated_at) > julianday(?)
      AND EXISTS (
        SELECT 1 FROM notion_webhook_inbox outbound
        WHERE outbound.page_id = ? AND (
          outbound.status IN ('PENDING', 'PROCESSING')
          OR (outbound.status = 'DONE' AND outbound.outcome = 'processed' AND outbound.updated_at >= ?)
          OR (outbound.status = 'REVIEW' AND outbound.updated_at >= ?
            AND NOT EXISTS (
              SELECT 1 FROM notion_webhook_inbox delivered
              WHERE delivered.page_id = outbound.page_id AND delivered.status = 'DONE'
                AND delivered.outcome = 'processed' AND delivered.updated_at >= outbound.updated_at
            ))
        )
      )
  `).bind(
    id,
    eventTimestamp,
    ADMIN_PUSH_PREFIX + agenda + ":" + id,
    Math.floor(readStartedAt / 1000),
    Math.floor(eventTime / 1000),
  ).first();
  return row !== null;
}

/** Select each table once, by the audited owner key. No legacy JSON/profile projection. */
export async function readProfileValues(db,agenda,id,fields){
 check(Number.isSafeInteger(id)&&id>0&&roots[agenda],"INVALID_PROFILE");
 const tables=[...new Set([roots[agenda],...fields.map(m=>m.field.sql.table),...(agenda==="directory"&&fields.some(m=>m.adminFieldId==="directory.focus")?["directory_profile_public_facts"]:[])])];
 const statements=tables.map(t=>{check(owners[t],"UNMAPPED_SQL_OWNER");return db.prepare("SELECT * FROM "+idn(t)+" WHERE "+idn(owners[t])+"=?").bind(id);});
 const result=await db.batch(statements);
 const rows=new Map(tables.map((t,i)=>[t,result[i].results??[]]));
 const root=rows.get(roots[agenda])[0];check(root,"PROFILE_NOT_FOUND");
 check(agenda!=="other-help"||!["adopcia","utulky","stratene-a-najdene"].includes(root.category),"WRONG_HELP_DOMAIN");
 const values={};
 for(const m of fields){
  if(m.adminFieldId==="directory.focus"){
   // Reuse the Admin projection: an approved fact row wins even when empty;
   // an absent fact leaves the existing extra value intact.
   const source=overlayDirectory0170EditorialFields({
    category:root.category,source:null,audience:"admin",filters:[],
    facts:rows.get("directory_profile_public_facts").filter(r=>r.field_key==="Zameranie"),
    extras:rows.get("directory_profile_extra_fields").filter(r=>r.field_key==="Zameranie"),
   });
   // The existing Admin focus input displays strings only.
   const focus=source?.["Zameranie"];
   values[m.adminFieldId]=typeof focus==="string"?focus:"";
  }else values[m.adminFieldId]=readValue(m,rows.get(m.field.sql.table),id);
 }
 return {values,rows,root};
}
