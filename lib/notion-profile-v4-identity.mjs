import {roots} from "./notion-profile-v4-d1.mjs";
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function validateIdentity(agenda,id,pageId){
 if(!Object.hasOwn(roots,agenda)||!Number.isSafeInteger(id)||id<=0||typeof pageId!=="string"||!uuid.test(pageId))throw Error("V4_INVALID_IDENTITY");
 return {agenda,profile_id:id,notion_page_id:pageId.toLowerCase()};
}
export function createIdentityRegistry(db){
 const byProfile=(agenda,id)=>db.prepare("SELECT agenda,profile_id,notion_page_id FROM notion_profile_v4_identity_links WHERE agenda=? AND profile_id=?").bind(agenda,id).first();
 const byPage=page=>db.prepare("SELECT agenda,profile_id,notion_page_id FROM notion_profile_v4_identity_links WHERE notion_page_id=?").bind(page).first();
 async function link(agenda,id,page){
  const v=validateIdentity(agenda,id,page);
  await db.prepare("INSERT INTO notion_profile_v4_identity_links(agenda,profile_id,notion_page_id) VALUES(?,?,?) ON CONFLICT DO NOTHING").bind(v.agenda,v.profile_id,v.notion_page_id).run();
  const actual=await byProfile(agenda,id);
  if(!actual||actual.notion_page_id.toLowerCase()!==v.notion_page_id)throw Error("V4_IDENTITY_LINK_CONFLICT");
  return actual;
 }
 return {byProfile,byPage,link};
}
// Verify the entire scan before proposing any write. Blank pages and unpaired D1
// records are counted, never paired by name. Noncanonical and duplicate IDs fail.
export function planIdentityLinks(agenda,pages,ids){
 const available=new Set(ids),seenIds=new Set(),seenPages=new Set(),links=[];
 let blank=0,unpairedNotion=0;
 for(const p of pages){
  if(typeof p.pageId!=="string"||!uuid.test(p.pageId)||seenPages.has(p.pageId.toLowerCase()))throw Error("V4_INVALID_OR_DUPLICATE_PAGE");
  seenPages.add(p.pageId.toLowerCase());
  if(p.value===""){blank++;continue;}
  const id=Number(p.value);
  if(!Number.isSafeInteger(id)||id<=0||String(id)!==p.value||seenIds.has(id))throw Error("V4_INVALID_OR_DUPLICATE_PROFILE_ID");
  seenIds.add(id);
  if(!available.has(id)){unpairedNotion++;continue;}
  links.push(validateIdentity(agenda,id,p.pageId));
 }
 return {links,blank,unpairedNotion,unpairedAdmin:ids.length-links.length};
}
