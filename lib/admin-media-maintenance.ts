import { adminMediaIdentity, mediaContentHash } from "./admin-media-library.ts";

export const MEDIA_TRASH_GRACE_MS=24*60*60*1000;
const MAX_HASH_BYTES=8*1024*1024;
const libraryTables=new Set(["admin_media_library_items","admin_media_library_galleries","admin_media_library_members"]);
type Row={object_key:string;filename:string;byte_size:number;uploaded_at:string;archived_at:string|null;sha256:string|null};
const quoted=(name:string)=>'"'+name.replaceAll('"','""')+'"';
const validKey=(key:string)=>{if(!adminMediaIdentity(key))throw Error("Invalid media key");return key;};
async function catalogueRow(db:D1Database,key:string){
  const row=await db.prepare("SELECT object_key,filename,byte_size,uploaded_at,archived_at,sha256 FROM admin_media_library_items WHERE object_key=?").bind(validKey(key)).first<Row>();
  if(!row)throw Error("Media item missing");
  return row;
}
/** Inspect every non-library D1 table and column, including drafts, queues
 * and history. Basename matches deliberately overprotect legacy/encoded URLs.
 * Missing schema/read errors are never interpreted as an unused item.
 */
export async function inspectMediaReferences(db:D1Database,key:string){
  validKey(key);
  const schema=await db.prepare("SELECT s.name AS table_name,p.name AS column_name FROM sqlite_master s JOIN pragma_table_info(s.name) p WHERE s.type='table' AND substr(s.name,1,7)<>'sqlite_' ORDER BY s.name,p.cid").all<{table_name:string;column_name:string}>();
  if(!schema.success||!schema.results?.length)throw Error("Reference schema unavailable");
  const groups=new Map<string,string[]>();
  for(const row of schema.results){
    if(libraryTables.has(row.table_name))continue;
    if(!row.table_name||!row.column_name)throw Error("Unknown reference schema");
    const columns=groups.get(row.table_name)??[];columns.push(row.column_name);groups.set(row.table_name,columns);
  }
  if(!groups.has("managed_articles")||!groups.has("facebook_image_posts")||!groups.has("directory_profiles"))throw Error("Canonical reference tables missing");
  if(groups.size>500||schema.results.length>10000)throw Error("Reference schema exceeds bounded scan");
  const basename=key.split("/").at(-1)!.toLowerCase();
  const statements:D1PreparedStatement[]=[];
  let batch:string[]=[];
  for(const [table,cols] of groups){
    if(cols.length>250)throw Error("Reference table too wide");
    const condition=cols.map(c=>"instr(lower(CAST("+quoted(c)+" AS TEXT)),?1)>0").join(" OR ");
    batch.push("SELECT "+ "'"+table.replaceAll("'","''")+"' AS table_name WHERE EXISTS (SELECT 1 FROM "+quoted(table)+" WHERE "+condition+")");
    if(batch.length===8){statements.push(db.prepare(batch.join(" UNION ALL ")).bind(basename));batch=[];}
  }
  if(batch.length)statements.push(db.prepare(batch.join(" UNION ALL ")).bind(basename));
  const result=await db.batch<{table_name:string}>(statements);
  if(result.length!==statements.length||result.some(r=>!r.success||!Array.isArray(r.results)))throw Error("Incomplete reference scan");
  return [...new Set(result.flatMap(r=>r.results.map(x=>x.table_name)))];
}
async function compatibilityCopies(bucket:R2Bucket,key:string,date:string,mime:string){
  const uploaded=new Date(date);if(!Number.isFinite(uploaded.getTime()))throw Error("Unknown upload date");
  const digest=await mediaContentHash(new TextEncoder().encode(key).buffer);
  const id=digest.slice(0,8)+"-"+digest.slice(8,12)+"-"+digest.slice(12,16)+"-"+digest.slice(16,20)+"-"+digest.slice(20,32);
  const ext=mime==="image/jpeg"?"jpg":mime.split("/")[1];
  const targets=["directory","help","breeds","section-visuals","facebook-images"].map(folder=>folder+"/"+uploaded.getUTCFullYear()+"/"+id+"."+ext).filter(k=>k!==key);
  const heads=await Promise.all(targets.map(k=>bucket.head(k)));
  return targets.filter((_,i)=>heads[i]!==null);
}
export async function inspectMediaRemoval(db:D1Database,bucket:R2Bucket,key:string,now=Date.now()){
  const row=await catalogueRow(db,key);
  const object=await bucket.head(key);
  if(object&&object.customMetadata?.librarySourceKey)throw Error("Compatibility asset cannot be deleted here");
  const references=await inspectMediaReferences(db,key);
  const aliases=await compatibilityCopies(bucket,key,object?.uploaded.toISOString()??row.uploaded_at,adminMediaIdentity(key)!.mime);
  const archiveTime=row.archived_at?Date.parse(row.archived_at):NaN;
  const eligibleAt=Number.isFinite(archiveTime)?new Date(archiveTime+MEDIA_TRASH_GRACE_MS).toISOString():null;
  const unused=references.length===0&&aliases.length===0;
  return {key,references,aliases,unused,eligibleAt,canDelete:unused&&eligibleAt!==null&&Date.parse(eligibleAt)<=now,exists:!!object,bytes:object?.size??0,scope:"persisted-D1-and-known-R2-compatibility-copies"};
}
/** Explicit maintenance action, one archived key per request. R2/D1 are
 * not transactional: concurrent editors/imports must be stopped first.
 * Archived images cannot be selected anew. No scheduled deletion.
 */
export async function permanentlyRemoveMedia(db:D1Database,bucket:R2Bucket,key:string){
  const initial=await catalogueRow(db,key);
  const original=await bucket.head(key);
  const check=await inspectMediaRemoval(db,bucket,key);
  if(!check.canDelete)return {deleted:false,...check};
  const current=await catalogueRow(db,key);
  if(current.archived_at!==initial.archived_at||!current.archived_at||!Number.isFinite(Date.parse(current.archived_at)))return {deleted:false,...check,canDelete:false};
  const latest=await bucket.head(key);
  if((latest?.etag??null)!==(original?.etag??null))throw Error("R2 object changed");
  if(latest)await bucket.delete(key);
  if(await bucket.head(key))throw Error("R2 deletion not confirmed");
  await db.batch([
    db.prepare("DELETE FROM admin_media_library_members WHERE object_key=? AND EXISTS (SELECT 1 FROM admin_media_library_items WHERE object_key=? AND archived_at=?)").bind(key,key,current.archived_at),
    db.prepare("DELETE FROM admin_media_library_items WHERE object_key=? AND archived_at=?").bind(key,current.archived_at),
  ]);
  if(await db.prepare("SELECT object_key FROM admin_media_library_items WHERE object_key=?").bind(key).first())throw Error("Catalogue deletion not confirmed");
  return {deleted:true,...check};
}
export async function hashLegacyMediaPage(db:D1Database,bucket:R2Bucket,after=""){
  const result=await db.prepare("SELECT object_key,byte_size FROM admin_media_library_items WHERE sha256 IS NULL AND object_key>? ORDER BY object_key LIMIT 3").bind(after).all<{object_key:string;byte_size:number}>();
  if(!result.success)throw Error("Hash candidates unavailable");
  let hashed=0,skipped=0;
  for(const row of result.results){
    if(!adminMediaIdentity(row.object_key)||row.byte_size<=0||row.byte_size>MAX_HASH_BYTES){skipped++;continue;}
    const head=await bucket.head(row.object_key);
    if(!head||head.size!==row.byte_size||head.size>MAX_HASH_BYTES){skipped++;continue;}
    const obj=await bucket.get(row.object_key);
    if(!obj||obj.size!==head.size||obj.etag!==head.etag){skipped++;continue;}
    const digest=await mediaContentHash(await obj.arrayBuffer());
    const latest=await bucket.head(row.object_key);
    if(!latest||latest.etag!==obj.etag||latest.size!==obj.size){skipped++;continue;}
    const updated=await db.prepare("UPDATE admin_media_library_items SET sha256=? WHERE object_key=? AND sha256 IS NULL AND byte_size=?").bind(digest,row.object_key,obj.size).run();
    if(updated.meta.changes===1)hashed++;
  }
  return {hashed,skipped,scanned:result.results.length,nextCursor:result.results.length===3?result.results.at(-1)!.object_key:null};
}
export async function mediaStorageStats(db:D1Database){
  const result=await db.prepare("SELECT COUNT(*) AS items,COALESCE(SUM(byte_size),0) AS bytes,COALESCE(SUM(CASE WHEN archived_at IS NOT NULL THEN byte_size ELSE 0 END),0) AS trash_bytes,COUNT(CASE WHEN archived_at IS NOT NULL THEN 1 END) AS trash_items,COUNT(CASE WHEN sha256 IS NULL THEN 1 END) AS unhashed FROM admin_media_library_items").first<{items:number;bytes:number;trash_bytes:number;trash_items:number;unhashed:number}>();
  const duplicates=await db.prepare("SELECT COUNT(*) AS groups,COALESCE(SUM(n-1),0) AS copies,COALESCE(SUM(total-largest),0) AS potential_bytes FROM (SELECT COUNT(*) AS n,SUM(byte_size) AS total,MAX(byte_size) AS largest FROM admin_media_library_items WHERE sha256 IS NOT NULL GROUP BY sha256,byte_size HAVING COUNT(*)>1)").first<{groups:number;copies:number;potential_bytes:number}>();
  return {...result,duplicates,scope:"catalogue-not-entire-R2-bucket"};
}
