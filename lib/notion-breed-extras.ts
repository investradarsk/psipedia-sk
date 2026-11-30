import { BREED_NOTION_SCHEMA } from "./notion-breed-property-registry.ts";

/** Existing local breed metadata; no remote Notion reads or writes. */
export const BREED_EXTRA_FIELDS = BREED_NOTION_SCHEMA.filter(e=>e.mode==="extra");
export type BreedExtraField = (typeof BREED_EXTRA_FIELDS)[number]["id"];

function extraField(field:string){
  return BREED_EXTRA_FIELDS.find(e=>e.id===field);
}
export function extraNotionPatch(field:string,value:unknown):Record<string,unknown> {
  const spec=extraField(field);
  if(!spec)throw new Error("BREED_EXTRA_UNSUPPORTED");
  if(spec.type==="checkbox"){
    if(typeof value!=="boolean")throw new Error("BREED_EXTRA_VALUE_INVALID");
    return {[spec.notion]:{checkbox:value}};
  }
  if(typeof value!=="string" || value.length>10000)throw new Error("BREED_EXTRA_VALUE_INVALID");
  if(spec.type==="url"){
    if(value && (!/^https:\/\//i.test(value) || value.length>700))
      throw new Error("BREED_EXTRA_URL_INVALID");
    return {[spec.notion]:{url:value||null}};
  }
  const chars=Array.from(value);
  const richText=[];
  for(let i=0;i<chars.length;i+=1800){
    richText.push({type:"text",text:{content:chars.slice(i,i+1800).join("")}});
  }
  return {[spec.notion]:{rich_text:richText}};
}
export async function readBreedExtraFields(db:D1Database,breedId:number):Promise<Record<string,unknown>> {
  const rows=await db.prepare("SELECT field_key,value_json FROM breed_notion_extra_fields WHERE breed_id=?")
    .bind(breedId).all<{field_key:string;value_json:string}>();
  const values:Record<string,unknown>={};
  for(const row of rows.results??[]){
    if(!extraField(row.field_key))continue;
    try{values[row.field_key]=JSON.parse(row.value_json);}catch{/* Invalid legacy value is absent. */}
  }
  return values;
}
export async function saveBreedExtraFields(db:D1Database,breedId:number,fields:Record<string,unknown>) {
  const keys=Object.keys(fields).filter(key=>extraField(key));
  if(!keys.length)return;
  const now=new Date().toISOString();
  await db.batch(keys.map(field=>db.prepare(
    "INSERT INTO breed_notion_extra_fields (breed_id,field_key,value_json,updated_at) "+
    "VALUES (?,?,?,?) ON CONFLICT(breed_id,field_key) DO UPDATE SET "+
    "value_json=excluded.value_json,updated_at=excluded.updated_at"
  ).bind(breedId,field,JSON.stringify(fields[field]),now)));
}
