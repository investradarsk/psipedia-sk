import { env } from "cloudflare:workers";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { ADMIN_MEDIA_PREFIXES, adminMediaIdentity, importAdminMediaPage, inventoryMediaObject, registerAdminMediaObject, findAdminMediaUsage, type AdminMediaPrefix } from "@/lib/admin-media-library";
import { inspectMediaRemoval, permanentlyRemoveMedia, hashLegacyMediaPage, mediaStorageStats, mediaPurgeEnabled, setMediaArchived } from "@/lib/admin-media-maintenance";
export const dynamic = "force-dynamic";
type Bindings = { DB?: D1Database; BUCKET?: R2Bucket; ADMIN_MEDIA_PURGE_ENABLED?: string };
const bindings = () => env as unknown as Bindings;
const reply = (data: unknown, status=200) => Response.json(data,{status,headers:{"cache-control":"private, no-store"}});
class InputError extends Error { constructor(message:string, readonly status=400){super(message);} }
async function database(){
  const db=bindings().DB;
  if(!db) throw new InputError("Databáza nie je dostupná.",503);
  try { await db.prepare("SELECT object_key FROM admin_media_library_items LIMIT 0").all(); }
  catch { throw new InputError("Knižnica médií čaká na migráciu 0186.",503); }
  return db;
}
function failure(error:unknown){
  if(error instanceof InputError)return reply({error:error.message},error.status);
  console.error("admin_media_library_operation_failed",error);
  return reply({error:"Operácia s médiami zlyhala."},500);
}
function value(input:unknown,max:number,required=false){
  if(typeof input!=="string"||input.length>max|| (required&&!input.trim())) throw new InputError("Neplatná hodnota.");
  return input.trim();
}
function mediaKey(input:unknown){
  const key=value(input,500,true);
  if(!adminMediaIdentity(key))throw new InputError("Neplatný kľúč fotografie.");
  return key;
}
async function galleryExists(db:D1Database,id:string){
  if(!await db.prepare("SELECT id FROM admin_media_library_galleries WHERE id=?").bind(id).first())throw new InputError("Galéria neexistuje.",404);
}
async function itemExists(db:D1Database,key:string){
  if(!await db.prepare("SELECT object_key FROM admin_media_library_items WHERE object_key=?").bind(key).first())throw new InputError("Fotografia neexistuje.",404);
}
async function addMembership(db:D1Database,id:string,key:string){
  await db.prepare(`INSERT INTO admin_media_library_members(gallery_id,object_key,sort_order)
    VALUES (?,?,COALESCE((SELECT MAX(sort_order)+1 FROM admin_media_library_members WHERE gallery_id=?),0))
    ON CONFLICT(gallery_id,object_key) DO NOTHING`).bind(id,key,id).run();
}
export async function GET(request:Request){
  if(!await getAdminApiUser())return unauthorizedAdminResponse();
  try{
    const db=await database();const p=new URL(request.url).searchParams;
    if(p.has("storage"))return reply({...await mediaStorageStats(db),purgeEnabled:mediaPurgeEnabled(bindings().ADMIN_MEDIA_PURGE_ENABLED)});
    if(p.has("removal")){const bucket=bindings().BUCKET;if(!bucket)throw new InputError("Úložisko nie je dostupné.",503);const result=await inspectMediaRemoval(db,bucket,mediaKey(p.get("removal")));const enabled=mediaPurgeEnabled(bindings().ADMIN_MEDIA_PURGE_ENABLED);return reply({...result,canDelete:enabled&&result.canDelete,purgeEnabled:enabled});}
    if(p.has("usage")){const key=mediaKey(p.get("usage"));await itemExists(db,key);return reply(await findAdminMediaUsage(db,key));}
    const gallery=p.get("gallery")||"";const q=(p.get("q")||"").trim().slice(0,160);
    const shape=p.get("shape")||"";const mime=p.get("mime")||"";const archived=p.get("archived")==="1";
    const offset=Math.min(100000,Math.max(0,Math.floor(Number(p.get("offset"))||0)));
    const from=p.get("from")||"";const to=p.get("to")||"";
    const conditions=[archived?"i.archived_at IS NOT NULL":"i.archived_at IS NULL"];
    const args:string[]=[];
    if(gallery){conditions.push("EXISTS (SELECT 1 FROM admin_media_library_members m WHERE m.object_key=i.object_key AND m.gallery_id=?)");args.push(gallery);}
    if(q){conditions.push("(instr(lower(i.filename),lower(?))>0 OR instr(lower(i.title),lower(?))>0 OR instr(lower(i.alt_text),lower(?))>0)");args.push(q,q,q);}
    if(mime){conditions.push("i.mime_type=?");args.push(mime);}
    if(shape==="landscape")conditions.push("i.width>i.height");
    else if(shape==="portrait")conditions.push("i.height>i.width");
    else if(shape==="square")conditions.push("i.width=i.height");
    else if(shape==="unknown")conditions.push("(i.width IS NULL OR i.height IS NULL)");
    if(/^\d{4}-\d{2}-\d{2}$/.test(from)){conditions.push("i.uploaded_at>=?");args.push(from);}
    if(/^\d{4}-\d{2}-\d{2}$/.test(to)){conditions.push("substr(i.uploaded_at,1,10)<=?");args.push(to);}
    if(p.get("duplicates")==="1")conditions.push("i.sha256 IS NOT NULL AND EXISTS (SELECT 1 FROM admin_media_library_items d WHERE d.sha256=i.sha256 AND d.byte_size=i.byte_size AND d.object_key<>i.object_key)");
    const sort=p.get("sort")||"";
    const customOrder=!!gallery&&sort===""&&p.get("duplicates")!=="1";
    const order=sort==="size"?"i.byte_size DESC,i.object_key":p.get("duplicates")==="1"?"i.sha256,i.byte_size,i.object_key":sort==="oldest"?"i.uploaded_at ASC,i.object_key":sort==="recent"?"i.uploaded_at DESC,i.object_key":(customOrder?"(SELECT sort_order FROM admin_media_library_members WHERE gallery_id=? AND object_key=i.object_key),":"")+"i.uploaded_at DESC,i.object_key";
    const where=conditions.join(" AND ");
    const [items,galleries,total]=await Promise.all([
      db.prepare(`SELECT i.*, EXISTS(SELECT 1 FROM admin_media_library_members f WHERE f.gallery_id='favorites' AND f.object_key=i.object_key) AS favorite, '/media/'||i.object_key AS image_url FROM admin_media_library_items i WHERE ${where}
        ORDER BY ${order} LIMIT 48 OFFSET ?`).bind(...args,...(customOrder?[gallery]:[]),offset).all(),
      // Include parent_id when migration 0190 is present. Older databases still list root galleries.
      db.prepare(`SELECT g.*,COUNT(i.object_key) AS count,COALESCE(SUM(i.byte_size),0) AS bytes FROM admin_media_library_galleries g
        LEFT JOIN admin_media_library_members m ON m.gallery_id=g.id
        LEFT JOIN admin_media_library_items i ON i.object_key=m.object_key AND i.archived_at IS NULL
        GROUP BY g.id ORDER BY g.name COLLATE NOCASE`).all(),
      db.prepare(`SELECT COUNT(*) AS count FROM admin_media_library_items i WHERE ${where}`).bind(...args).first<{count:number}>(),
    ]);
    return reply({items:items.results,galleries:galleries.results,total:total?.count??0,offset,limit:48});
  }catch(error){return failure(error);}
}
export async function POST(request:Request){
  const auth=await requireAdminMutation(request,{strictProvenance:true});
  if(auth.response||!auth.user)return auth.response??unauthorizedAdminResponse();
  try{
    const db=await database();
    const raw=await request.text();if(raw.length>16000)throw new InputError("Príliš veľká požiadavka.",413);
    let b:Record<string,unknown>;try{b=JSON.parse(raw);}catch{throw new InputError("Neplatná požiadavka.");}
    if(!b||typeof b!=="object"||Array.isArray(b))throw new InputError("Neplatná požiadavka.");
    switch(b.action){
      case "hash-legacy":{
        const bucket=bindings().BUCKET;if(!bucket)throw new InputError("Úložisko nie je dostupné.",503);
        return reply(await hashLegacyMediaPage(db,bucket,b.after?mediaKey(b.after):""));
      }
      case "purge":{
        if(!mediaPurgeEnabled(bindings().ADMIN_MEDIA_PURGE_ENABLED))throw new InputError("Trvalé mazanie R2 je vypnuté. Vyžaduje režim údržby.",409);
        const key=mediaKey(b.key);if(b.confirmation!=="DELETE-R2"||b.maintenance!==true)throw new InputError("Potvrď trvalé vymazanie a ukonči ostatné úpravy.",400);
        const bucket=bindings().BUCKET;if(!bucket)throw new InputError("Úložisko nie je dostupné.",503);
        return reply(await permanentlyRemoveMedia(db,bucket,key));
      }
      case "create-gallery":{
        const id=crypto.randomUUID();const name=value(b.name,120,true);
        const parentId = b.parentId == null ? null : value(b.parentId, 100, true);
        if (parentId) {
          if (parentId === "favorites") throw new InputError("Obľúbené je systémová galéria.");
          const parent = await db.prepare("SELECT * FROM admin_media_library_galleries WHERE id=?")
            .bind(parentId).first<{ id: string; parent_id?: string | null }>();
          if (!parent) throw new InputError("Nadradená galéria neexistuje.", 404);
          if (!Object.hasOwn(parent, "parent_id")) {
            throw new InputError("Podpriečinky čakajú na migráciu 0190.", 503);
          }
          const created = await db.prepare(`INSERT INTO admin_media_library_galleries(id,name,parent_id)
            SELECT ?,?,id FROM admin_media_library_galleries WHERE id=?`)
            .bind(id, name, parentId).run();
          if (!created.meta.changes) throw new InputError("Nadradená galéria neexistuje.", 404);
        } else {
          await db.prepare("INSERT INTO admin_media_library_galleries(id,name) VALUES (?,?)").bind(id,name).run();
        }
        return reply({ id, name, parent_id: parentId }, 201);
      }
      case "rename-gallery":{
        const id=value(b.id,100,true);if(id==="favorites")throw new InputError("Obľúbené je systémová galéria.");await galleryExists(db,id);
        await db.prepare("UPDATE admin_media_library_galleries SET name=? WHERE id=?").bind(value(b.name,120,true),id).run();break;
      }
      case "delete-gallery":{
        const id=value(b.id,100,true);if(id==="favorites")throw new InputError("Obľúbené je systémová galéria.");await galleryExists(db,id);
        try {
          await db.prepare("DELETE FROM admin_media_library_galleries WHERE id=?").bind(id).run();
        } catch (error) {
          if (error instanceof Error && error.message.includes("FOREIGN KEY constraint failed")) {
            throw new InputError("Najprv odstráň podpriečinky tejto galérie.", 409);
          }
          throw error;
        }
        break;
      }
      case "import":{
        const prefix=value(b.prefix,50,true) as AdminMediaPrefix;
        if(!ADMIN_MEDIA_PREFIXES.includes(prefix))throw new InputError("Neplatný priečinok.");
        const bucket=bindings().BUCKET;if(!bucket)throw new InputError("Úložisko nie je dostupné.",503);
        return reply(await importAdminMediaPage(db,bucket,prefix,b.cursor?value(b.cursor,4096,true):undefined));
      }
      case "select":{
        const key=mediaKey(b.key);const row=await db.prepare("SELECT object_key,filename FROM admin_media_library_items WHERE object_key=? AND archived_at IS NULL").bind(key).first<{object_key:string;filename:string}>();
        if(!row)throw new InputError("Fotografia nie je v aktívnej knižnici.",404);
        const bucket=bindings().BUCKET;if(!bucket)throw new InputError("Úložisko nie je dostupné.",503);
        const source=await bucket.head(key);const item=source&&inventoryMediaObject(source);
        if(!item)throw new InputError("Fotografia v úložisku chýba.",404);
        const folder=b.folder?value(b.folder,50,true):"";
        if(folder&&!ADMIN_MEDIA_PREFIXES.includes(folder as AdminMediaPrefix))throw new InputError("Neplatný cieľ.");
        if(folder==="facebook-images"&&(!["image/jpeg","image/png","image/webp"].includes(item.mime)||item.size>8*1024*1024))
          throw new InputError("Facebook vyžaduje JPG, PNG alebo WebP do 8 MB.");
        // Preserve pre-existing folder-specific validation contracts.
        let target=key;
        const strict=["directory","help","breeds","section-visuals","facebook-images"];
        const nativeId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|avif)$/i;
        if(strict.includes(folder)&&(item.prefix!==folder||!/^20\d{2}$/.test(key.split("/")[1])||!nativeId.test(key.split("/").pop()??""))){
          if(item.size>8*1024*1024)throw new InputError("Fotografia presahuje 8 MB.");
          const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key)));
          const hex=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
          const id=hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20,32);
          const ext=item.mime==="image/jpeg"?"jpg":item.mime.split("/")[1];
          target=folder+"/"+new Date(item.uploadedAt).getUTCFullYear()+"/"+id+"."+ext;
          const existing=await bucket.head(target);
          if(existing&&(existing.customMetadata?.librarySourceKey!==key||existing.size!==item.size))throw new InputError("Konflikt odvodeného obrázka.",409);
          if(!existing){
            const original=await bucket.get(key);if(!original)throw new InputError("Fotografia v úložisku chýba.",404);
            await bucket.put(target,original.body,{httpMetadata:{contentType:item.mime,cacheControl:"public, max-age=31536000, immutable"},customMetadata:{originalName:row.filename,librarySourceKey:key}});
          }
        }
        const active=await db.prepare("SELECT object_key FROM admin_media_library_items WHERE object_key=? AND archived_at IS NULL").bind(key).first();
        if(!active)throw new InputError("Fotografia už nie je aktívna.",409);
        const verified=await bucket.head(target);
        if(!verified||verified.size!==item.size)throw new InputError("Fotografia v úložisku chýba alebo sa zmenila.",409);
        return reply({imageKey:target,imageUrl:"/media/"+target,filename:row.filename,storedBytes:item.size});
      }
      case "register":{
        const key=mediaKey(b.key);const gallery=b.gallery?value(b.gallery,100,true):"";
        if(gallery)await galleryExists(db,gallery);
        const object=await bindings().BUCKET?.head(key);const item=object&&inventoryMediaObject(object);
        if(!item)throw new InputError("Obrázok sa v úložisku nenašiel.",404);
        await registerAdminMediaObject(db,item);
        if(gallery)await addMembership(db,gallery,key);break;
      }
      case "move": {
        const source = value(b.source, 100, true);
        const destination = value(b.gallery, 100, true);
        if (source === destination || source === "favorites" || destination === "favorites") {
          throw new InputError("Vyber dve rozdielne galérie mimo Obľúbených.");
        }
        await Promise.all([galleryExists(db, source), galleryExists(db, destination)]);
        if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 48) {
          throw new InputError("Vyber 1 až 48 fotografií.");
        }
        const keys = [...new Set(b.keys.map(mediaKey))];
        const placeholders = keys.map(() => "?").join(",");
        const eligible = `SELECT i.object_key FROM admin_media_library_items i
          WHERE i.archived_at IS NULL AND i.object_key IN (${placeholders})
            AND EXISTS (SELECT 1 FROM admin_media_library_members m
              WHERE m.gallery_id IN (?,?) AND m.object_key=i.object_key)`;
        const eligibilityArgs = [...keys, source, destination];
        // D1 batches commit together. Eligibility includes completed moves so retries are safe.
        const [verified] = await db.batch<{ count: number }>([
          db.prepare(`SELECT COUNT(*) AS count FROM (${eligible})`).bind(...eligibilityArgs),
          db.prepare(`WITH eligible AS (${eligible})
            INSERT INTO admin_media_library_members(gallery_id,object_key,sort_order)
            SELECT ?,m.object_key,
              COALESCE((SELECT MAX(sort_order) FROM admin_media_library_members WHERE gallery_id=?),-1)
              + ROW_NUMBER() OVER (ORDER BY m.sort_order,m.object_key)
            FROM admin_media_library_members m
            WHERE m.gallery_id=? AND m.object_key IN (SELECT object_key FROM eligible)
              AND (SELECT COUNT(*) FROM eligible)=?
            ON CONFLICT(gallery_id,object_key) DO NOTHING`)
            .bind(...eligibilityArgs, destination, destination, source, keys.length),
          db.prepare(`WITH eligible AS MATERIALIZED (${eligible})
            DELETE FROM admin_media_library_members
            WHERE gallery_id=? AND object_key IN (SELECT object_key FROM eligible)
              AND (SELECT COUNT(*) FROM eligible)=?
              AND EXISTS (SELECT 1 FROM admin_media_library_members target
                WHERE target.gallery_id=? AND target.object_key=admin_media_library_members.object_key)`)
            .bind(...eligibilityArgs, source, keys.length, destination),
        ]);
        if (verified.results[0]?.count !== keys.length) {
          throw new InputError("Niektoré fotografie už nie sú vo vybranej galérii alebo nie sú aktívne.", 409);
        }
        break;
      }
      case "add":
      case "remove":{
        const id=value(b.gallery,100,true);await galleryExists(db,id);
        if(!Array.isArray(b.keys)||!b.keys.length||b.keys.length>48)throw new InputError("Vyber 1 až 48 fotografií.");
        const keys=[...new Set(b.keys.map(mediaKey))];
        const found=await db.prepare("SELECT COUNT(*) AS count FROM admin_media_library_items WHERE "+(b.action==="add"?"archived_at IS NULL AND ":"")+"object_key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).first<{count:number}>();
        if(found?.count!==keys.length)throw new InputError("Niektoré fotografie neexistujú.",404);
        if(b.action==="add"){
          // Preserve existing memberships; append in selection order.
          const statements=keys.map(key=>db.prepare(`INSERT INTO admin_media_library_members(gallery_id,object_key,sort_order)
            VALUES (?,?,COALESCE((SELECT MAX(sort_order)+1 FROM admin_media_library_members WHERE gallery_id=?),0))
            ON CONFLICT(gallery_id,object_key) DO NOTHING`).bind(id,key,id));
          await db.batch(statements);
        }else await db.batch(keys.map(key=>db.prepare("DELETE FROM admin_media_library_members WHERE gallery_id=? AND object_key=?").bind(id,key)));
        break;
      }
      case "favorite":{
        if(!Array.isArray(b.keys)||!b.keys.length||b.keys.length>48||typeof b.enabled!=="boolean")throw new InputError("Vyber 1 až 48 fotografií.");
        const keys=[...new Set(b.keys.map(mediaKey))];
        const count=await db.prepare("SELECT COUNT(*) AS count FROM admin_media_library_items WHERE archived_at IS NULL AND object_key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).first<{count:number}>();
        if(count?.count!==keys.length)throw new InputError("Niektoré fotografie nie sú aktívne.",409);
        const create=db.prepare("INSERT INTO admin_media_library_galleries(id,name) VALUES ('favorites','Obľúbené') ON CONFLICT(id) DO NOTHING");
        await db.batch([create,...keys.map(key=>b.enabled?db.prepare("INSERT INTO admin_media_library_members(gallery_id,object_key) VALUES ('favorites',?) ON CONFLICT(gallery_id,object_key) DO NOTHING").bind(key):db.prepare("DELETE FROM admin_media_library_members WHERE gallery_id='favorites' AND object_key=?").bind(key))]);break;
      }
      case "bulk-edit":{
        if(!Array.isArray(b.keys)||!b.keys.length||b.keys.length>48)throw new InputError("Vyber 1 až 48 fotografií.");
        const keys=[...new Set(b.keys.map(mediaKey))];
        const fields={title:200,alt_text:500,credit:500,credit_url:2048} as const;
        const field=value(b.field,30,true) as keyof typeof fields;
        if(!Object.hasOwn(fields,field))throw new InputError("Neplatné pole.");
        const next=value(b.value,fields[field]);
        if(field==="credit_url"&&next){try{if(!["http:","https:"].includes(new URL(next).protocol))throw Error();}catch{throw new InputError("Zdroj musí byť platná HTTP(S) URL.");}}
        const found=await db.prepare("SELECT COUNT(*) AS count FROM admin_media_library_items WHERE archived_at IS NULL AND object_key IN ("+keys.map(()=>"?").join(",")+")").bind(...keys).first<{count:number}>();
        if(found?.count!==keys.length)throw new InputError("Niektoré fotografie nie sú aktívne.",409);
        await db.prepare("UPDATE admin_media_library_items SET "+field+"=? WHERE archived_at IS NULL AND object_key IN ("+keys.map(()=>"?").join(",")+")").bind(next,...keys).run();break;
      }
      case "reorder":{
        const id=value(b.gallery,100,true);await galleryExists(db,id);
        const key=mediaKey(b.key);const other=mediaKey(b.other);
        if(key===other)throw new InputError("Vyber dve rozdielne fotografie.");
        const members=await db.prepare("SELECT object_key,sort_order FROM admin_media_library_members WHERE gallery_id=? AND object_key IN (?,?)").bind(id,key,other).all<{object_key:string;sort_order:number}>();
        if(members.results.length!==2)throw new InputError("Fotografie nie sú v galérii.",404);
        const first=members.results.find(x=>x.object_key===key)!;const second=members.results.find(x=>x.object_key===other)!;
        if(first.sort_order===second.sort_order)throw new InputError("Najprv nastav poradie galérie.",409);
        await db.prepare("UPDATE admin_media_library_members SET sort_order=CASE WHEN object_key=? THEN ? ELSE ? END WHERE gallery_id=? AND object_key IN (?,?)").bind(key,second.sort_order,first.sort_order,id,key,other).run();break;
      }
      case "normalize-order":{
        const id=value(b.gallery,100,true);await galleryExists(db,id);
        await db.prepare("WITH ranked AS (SELECT m.object_key,ROW_NUMBER() OVER (ORDER BY m.sort_order,i.uploaded_at DESC,m.object_key)-1 AS position FROM admin_media_library_members m JOIN admin_media_library_items i ON i.object_key=m.object_key WHERE m.gallery_id=?) UPDATE admin_media_library_members SET sort_order=(SELECT position FROM ranked WHERE ranked.object_key=admin_media_library_members.object_key) WHERE gallery_id=?").bind(id,id).run();break;
      }
      case "dimensions":{
        const key=mediaKey(b.key);await itemExists(db,key);
        const width=Number(b.width),height=Number(b.height);
        if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>100000||height>100000)throw new InputError("Neplatné rozmery.");
        await db.prepare("UPDATE admin_media_library_items SET width=?,height=? WHERE object_key=?").bind(width,height,key).run();break;
      }
      case "edit":{
        const key=mediaKey(b.key);await itemExists(db,key);
        const creditUrl=value(b.credit_url,2048);
        if(creditUrl){try{if(!["http:","https:"].includes(new URL(creditUrl).protocol))throw new Error();}catch{throw new InputError("Zdroj musí byť platná HTTP(S) URL.");}}
        await db.prepare("UPDATE admin_media_library_items SET title=?,alt_text=?,credit=?,credit_url=? WHERE object_key=?")
          .bind(value(b.title,200),value(b.alt_text,500),value(b.credit,500),creditUrl,key).run();break;
      }
      case "archive":
      case "restore":{
        const key=mediaKey(b.key);await itemExists(db,key);
        try{await setMediaArchived(db,bindings().BUCKET,key,b.action==="archive");}catch{throw new InputError("Stav fotografie sa zmenil, originál chýba alebo prebieha trvalé mazanie.",409);}break;
      }
      default:throw new InputError("Neznáma operácia.");
    }
    return reply({ok:true});
  }catch(error){return failure(error);}
}
