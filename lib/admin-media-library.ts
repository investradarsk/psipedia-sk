/** Central catalogue foundation. Call only from authenticated Admin operations.
 * Inventory only established public image namespaces; never list private buckets,
 * candidate objects, raw partner uploads, or videos. R2 remains the byte store.
 */
export const ADMIN_MEDIA_PREFIXES = [
  "articles", "authors", "breeds", "events", "directory", "help", "lost-found",
  "eshops", "section-visuals", "facebook-images", "media-library",
] as const;
export type AdminMediaPrefix = typeof ADMIN_MEDIA_PREFIXES[number];
const extensions: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif",
};
export function adminMediaIdentity(key: string) {
  const segments = key.split("/");
  if (!ADMIN_MEDIA_PREFIXES.some(prefix => prefix === segments[0]) ||
      segments.length < 2 || segments.length > 8 || key.length > 390 ||
      segments.slice(1).some(segment => !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(segment) || /^(?:private|safe|quarantine|candidates|quality-missing-candidates|raw)$/i.test(segment))) return null;
  const extension=segments.at(-1)!.split(".").pop()?.toLowerCase()??"";
  const mime = Object.hasOwn(extensions,extension)?extensions[extension]:undefined;
  if (!mime || !segments.at(-1)!.includes(".")) return null;
  return { key, prefix: segments[0] as AdminMediaPrefix, mime, url: "/media/" + key };
}

export function inventoryMediaObject(object: R2Object) {
  const identity = adminMediaIdentity(object.key);
  // Compatibility copies are not independent library assets.
  if(object.customMetadata?.librarySourceKey) return null;
  if (!identity || !Number.isSafeInteger(object.size) || object.size <= 0 ||
      !Number.isFinite(object.uploaded.getTime())) return null;
  const declared = object.httpMetadata?.contentType?.toLowerCase().split(";")[0].trim();
  if (declared && declared !== identity.mime) return null;
  const filename = object.customMetadata?.originalName?.replace(/[\r\n]/g, "").trim().slice(0,160)
    || object.key.split("/").pop()!;
  const sha256=object.customMetadata?.sha256;
  return { ...identity, filename, size: object.size, uploadedAt: object.uploaded.toISOString(), ...(sha256&&/^[a-f0-9]{64}$/.test(sha256)?{sha256}:{}) };
}

/** A bounded, resumable import. Existing metadata, archived state and gallery
 * choices are preserved on repeat import. Never put/delete/get image bytes.
 * Caller controls pagination and authorization. No automatic production scan.
 */
export async function importAdminMediaPage(db: D1Database, bucket: R2Bucket, prefix: AdminMediaPrefix, cursor?: string) {
  if (!ADMIN_MEDIA_PREFIXES.includes(prefix)) throw new Error("Unsupported media prefix");
  const options = {prefix: prefix + "/", limit: 40, cursor,
    include: ["httpMetadata", "customMetadata"]};
  const page = await bucket.list(options);
  let eligible = 0;
  let inserted = 0;
  for (const object of page.objects) {
    const item = inventoryMediaObject(object);
    if (!item || item.prefix !== prefix) continue;
    eligible++;
    if (await registerAdminMediaObject(db,item)) inserted++;
  }
  return { scanned: page.objects.length, eligible, inserted,
    nextCursor: page.truncated ? page.cursor : null };
}

export async function registerAdminMediaObject(db: D1Database, item: NonNullable<ReturnType<typeof inventoryMediaObject>> & {sha256?:string}) {
  const results = await db.batch([
    db.prepare(`INSERT INTO admin_media_library_items
      (object_key,filename,mime_type,byte_size,uploaded_at,sha256) VALUES (?,?,?,?,?,?)
      ON CONFLICT(object_key) DO NOTHING`).bind(item.key,item.filename,item.mime,item.size,item.uploadedAt,item.sha256??null),
    db.prepare(`INSERT INTO admin_media_library_members(gallery_id,object_key)
      SELECT id,? FROM admin_media_library_galleries
      WHERE source_prefix=? AND changes()=1
      ON CONFLICT(gallery_id,object_key) DO NOTHING`).bind(item.key,item.prefix),
  ]);
  if(results.length!==2||results.some(result=>!result.success && result.success!==undefined))throw Error("Catalogue registration incomplete");
  return results[0]?.meta.changes === 1;
}

/** Register a newly stored public asset in its native gallery. Retry a
 * transient catalogue failure once, never re-upload the object or restore
 * archived/removed memberships. Report deferred registration to the caller.
 */
export async function registerUploadedAdminMedia(db:D1Database|undefined,bucket:R2Bucket,key:string):Promise<boolean>{
  if(!db||!adminMediaIdentity(key))return false;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const object=await bucket.head(key);
      const item=object&&inventoryMediaObject(object);
      if(!item||item.key!==key)throw Error("Uploaded asset not verified");
      await registerAdminMediaObject(db,item);
      // A repeated registration is valid: the original transaction may have
      // succeeded before a lost response. Preserve manual gallery changes.
      const saved=await db.prepare("SELECT object_key FROM admin_media_library_items WHERE object_key=? AND archived_at IS NULL").bind(key).first();
      if(saved)return true;
    }catch{ /* A second attempt is safe and idempotent. */ }
  }
  console.warn("admin_media_catalogue_registration_deferred",key);
  return false;
}

export async function mediaContentHash(body:ArrayBuffer){
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",body));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}
/** Bounded, read-only usage candidates from canonical content, never private media tables.
 * Literal key/URL matching avoids SQL injection and false matches of a longer filename.
 * Text/JSON matches are reported as candidates, not permission to delete.
 */
const usageSpecs = [
  ["managed_articles","id","title"],["managed_breeds","id","name"],["directory_profiles","id","name"],
  ["managed_events","id","title"],["help_cases","id","title"],["adoption_dogs","id","name"],
  ["lost_found_dog_reports","id","dog_name"],["help_organizations","id","name"],["managed_eshops","id","name"],
  ["facebook_image_posts","id","title"],["directory_profile_media","profile_id","profile_id"],
  ["directory_profile_seo","profile_id","profile_id"],["section_visuals","visual_key","visual_key"],
  ["editorial_author_profiles","id","display_name"],["editorial_authors","id","display_name"],
] as const;
export async function findAdminMediaUsage(db:D1Database,key:string){
  const identity=adminMediaIdentity(key);if(!identity)throw Error("Invalid media key");
  const schemas=await db.batch<{name:string}>(usageSpecs.map(([table])=>db.prepare("SELECT name FROM pragma_table_info(?)").bind(table)));
  const statements:D1PreparedStatement[]=[];
  const selectedTables:string[]=[];
  for(let i=0;i<usageSpecs.length;i++){
    const [table,id,title]=usageSpecs[i];
    const cols=new Set((schemas[i]?.results??[]).map(row=>String(row.name)));
    if(!cols.has(id))continue;
    const media=[...cols].filter(c=>/^[a-z_][a-z0-9_]*$/i.test(c)&&/(?:image|gallery|photo|logo|avatar|media|blocks|sections_json)/i.test(c));
    if(!media.length)continue;
    const conditions=media.map(c=>"("+c+"=? OR "+c+"=? OR "+c+"=? OR instr(CAST("+c+" AS TEXT),?)>0 OR instr(CAST("+c+" AS TEXT),?)>0)");
    const params=media.flatMap(()=>[key,identity.url,"https://psipedia.sk"+identity.url,JSON.stringify(key),JSON.stringify(identity.url)]);
    // Split to respect the D1 100-bound-variable ceiling.
    for(let start=0;start<media.length;start+=18){
      const end=start+18;
      statements.push(db.prepare("SELECT CAST("+id+" AS TEXT) AS id, CAST("+(cols.has(title)?title:id)+" AS TEXT) AS title FROM "+table+" WHERE "+conditions.slice(start,end).join(" OR ")+" LIMIT 51").bind(...params.slice(start*5,end*5)));
      selectedTables.push(table);
    }
  }
  const matches=statements.length?await db.batch<{id:string;title:string}>(statements):[];
  const seen=new Set<string>();const usage:{table:string;id:string;title:string}[]=[];
  for(let i=0;i<matches.length;i++)for(const row of matches[i].results??[]){
    const table=selectedTables[i],id=String(row.id),token=table+":"+id;
    if(!seen.has(token)){seen.add(token);usage.push({table,id,title:String(row.title??id)});}
  }
  return {items:usage.slice(0,100),truncated:usage.length>100||matches.some(r=>(r.results??[]).length>50),scope:"canonical-content-direct-references"};
}
