import {createIdentityRegistry,validateIdentity} from "@/lib/notion-profile-v4-identity.mjs";
import {enqueueAdminNotificationEvent} from "@/lib/admin-notifications";
import {roots} from "@/lib/notion-profile-v4-d1.mjs";
import {notionPageIsTombstoned} from "@/lib/admin-record-lifecycle";
const property="Naplánovať publikovanie";
const requestKey=(page:string)=>"v4-publication-request:"+page;
const scheduleKey=(page:string)=>"v4-publication-scheduled:"+page;
const scopeKey=(page:string)=>"v4-publication:"+page;
type Link={agenda:string;profile_id:number;notion_page_id:string};
type RequestData={version:4;agenda:string;id:number;pageId:string;requestedDate:string;token:string};
export type PublicationJob=RequestData&{scheduledAt:string;actor:string};
type Receipt={status:string;changed_properties_json:string;outcome:string|null};
const paths:Record<string,string>={directory:"adresar",breeds:"plemena",events:"podujatia",adoptions:"adopcie","lost-found":"stratene-najdene",organizations:"organizacie","other-help":"pomoc",eshops:"recenzie/eshopy"};
const agendaFor=(kind:string)=>kind==="help"?"other-help":kind;
const read=(db:D1Database,key:string)=>db.prepare("SELECT status,changed_properties_json,outcome FROM notion_webhook_inbox WHERE event_key=?").bind(key).first<Receipt>();
function data<T>(row:Receipt):T{return JSON.parse(row.changed_properties_json) as T;}
export function validPublicationDate(value:unknown){
 if(typeof value!=="string")return false;
 if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
  const ms=Date.parse(value);return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value;
 }
 return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
}
async function notify(db:D1Database,request:RequestData){
 await enqueueAdminNotificationEvent(db,{eventType:"notion_v4_publication_request",sourceType:"NOTION_PROFILE_V4",resourceType:request.agenda,resourceRef:request.id,actorType:"SYSTEM",targetUrl:"/admin/"+paths[request.agenda]+"/"+request.id,title:"Notion navrhuje publikovanie",body:"Navrhovaný termín: "+request.requestedDate+". Schváľte, upravte alebo zamietnite ho v profile.",tag:"notion-v4-publication-"+request.pageId,dedupeKey:"notion-v4/publication/"+request.token});
}
/** Only the dedicated request property; never read historical publication dates. */
export async function receiveV4PublicationRequest(db:D1Database,page:{id:string;properties?:Record<string,unknown>}){
 const link=await createIdentityRegistry(db).byPage(page.id) as Link|null;
 if(!link||await notionPageIsTombstoned(db,page.id))return;
 const p=page.properties?.[property] as {type?:string;date?:{start?:string;end?:string|null;time_zone?:string|null}|null}|undefined;
 if(!p)return; // schema provision is a separate, manual activation prerequisite
 if(p.type!=="date")throw Error("V4_PUBLICATION_PROPERTY_TYPE");
 const key=requestKey(link.notion_page_id),old=await read(db,key);
 if(!p.date){
  if(old)await db.prepare("DELETE FROM notion_webhook_inbox WHERE event_key=? AND changed_properties_json=?").bind(key,old.changed_properties_json).run();
  return;
 }
 if(p.date.end||p.date.time_zone||!validPublicationDate(p.date.start))throw Error("V4_PUBLICATION_DATE_INVALID");
 const requestedDate=p.date.start!;
 if(old&&data<RequestData>(old).requestedDate===requestedDate){
  if(old.status==="REVIEW")await notify(db,data<RequestData>(old));
  return;
 }
 const req:RequestData={version:4,agenda:link.agenda,id:link.profile_id,pageId:link.notion_page_id,requestedDate,token:crypto.randomUUID()};
 await db.prepare("INSERT INTO notion_webhook_inbox(event_key,page_id,event_type,changed_properties_json,status,outcome) VALUES(?,?, 'page.properties_updated',?,'REVIEW','review-required') ON CONFLICT(event_key) DO UPDATE SET changed_properties_json=excluded.changed_properties_json,status='REVIEW',outcome='review-required',updated_at=unixepoch()")
  .bind(key,scopeKey(req.pageId),JSON.stringify(req)).run();
 await notify(db,req);
}
export async function getV4Publication(db:D1Database,kind:string,id:number){
 if(!Object.hasOwn(roots,agendaFor(kind)))return null;
 const link=await createIdentityRegistry(db).byProfile(agendaFor(kind),id) as Link|null;
 if(!link)return null;
 const [req,scheduled]=await Promise.all([read(db,requestKey(link.notion_page_id)),read(db,scheduleKey(link.notion_page_id))]);
 const proposal=req?.status==="REVIEW"?data<RequestData>(req):null;
 return {request:proposal?{requestedDate:proposal.requestedDate,token:proposal.token}:null,schedule:scheduled&&scheduled.status!=="DONE"?{scheduledAt:data<PublicationJob>(scheduled).scheduledAt,status:scheduled.status}:null};
}
export async function decideV4Publication(db:D1Database,kind:string,id:number,input:{token:unknown;approve:boolean;scheduledAt:unknown;actor:string}){
 const agenda=agendaFor(kind);
 const link=await createIdentityRegistry(db).byProfile(agenda,id) as Link|null;
 if(!link||await notionPageIsTombstoned(db,link.notion_page_id))throw Error("V4_PUBLICATION_NO_LINK");
 const key=requestKey(link.notion_page_id),old=await read(db,key);
 if(!old||old.status!=="REVIEW")throw Error("V4_PUBLICATION_REQUEST_CHANGED");
 const req=data<RequestData>(old);
 if(req.token!==input.token)throw Error("V4_PUBLICATION_REQUEST_CHANGED");
 if(!input.approve){
  const res=await db.prepare("UPDATE notion_webhook_inbox SET status='DONE',outcome='rejected',updated_at=unixepoch() WHERE event_key=? AND status='REVIEW' AND changed_properties_json=?").bind(key,old.changed_properties_json).run();
  if(!res.meta.changes)throw Error("V4_PUBLICATION_REQUEST_CHANGED");
  return getV4Publication(db,kind,id);
 }
 if(!validPublicationDate(input.scheduledAt)||typeof input.scheduledAt!=="string"||!input.scheduledAt.includes("T")||Date.parse(input.scheduledAt)<=Date.now())throw Error("V4_PUBLICATION_DATE_INVALID");
 const table=(roots as Record<string,string>)[agenda];
 if(!table||!(await db.prepare("SELECT 1 FROM "+table+" WHERE id=? AND lower(status)='draft'").bind(id).first()))throw Error("V4_PUBLICATION_NOT_DRAFT");
 const scheduledAt=new Date(input.scheduledAt).toISOString(),job:PublicationJob={...req,scheduledAt,actor:input.actor};
 const encoded=JSON.stringify(job),skey=scheduleKey(req.pageId);
 const results=await db.batch([
  db.prepare("INSERT INTO notion_webhook_inbox(event_key,page_id,event_type,changed_properties_json,status,next_attempt_at) SELECT ?,?,'page.properties_updated',?,'PENDING',? FROM notion_webhook_inbox WHERE event_key=? AND status='REVIEW' AND changed_properties_json=? ON CONFLICT(event_key) DO UPDATE SET changed_properties_json=excluded.changed_properties_json,status='PENDING',next_attempt_at=excluded.next_attempt_at,attempts=0,outcome=NULL,last_error_code=NULL,lease_until=NULL,updated_at=unixepoch() WHERE notion_webhook_inbox.status!='PROCESSING'").bind(skey,scopeKey(req.pageId),encoded,Math.ceil(Date.parse(scheduledAt)/1000),key,old.changed_properties_json),
  db.prepare("UPDATE notion_webhook_inbox SET status='DONE',outcome='approved',updated_at=unixepoch() WHERE event_key=? AND status='REVIEW' AND changed_properties_json=? AND EXISTS(SELECT 1 FROM notion_webhook_inbox WHERE event_key=? AND status='PENDING' AND changed_properties_json=?)").bind(key,old.changed_properties_json,skey,encoded)
 ]);
 if(!results[0].meta.changes||!results[1].meta.changes)throw Error("V4_PUBLICATION_REQUEST_CHANGED");
 return getV4Publication(db,kind,id);
}
export function validatePublicationJob(job:PublicationJob){
 validateIdentity(job.agenda,job.id,job.pageId);
 if(job.version!==4||typeof job.actor!=="string"||!job.actor||!validPublicationDate(job.scheduledAt)||!job.scheduledAt.includes("T"))throw Error("V4_PUBLICATION_INVALID_JOB");
}
