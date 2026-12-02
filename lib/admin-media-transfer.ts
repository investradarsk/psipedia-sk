import type { AdminLibraryImage } from "./admin-media-selection";
import {validTransferDestination,type TransferRole} from "./admin-media-targets.ts";
import {adminMediaIdentity} from "./admin-media-library.ts";
export const MEDIA_TRANSFER_TTL=30*60*1000;
const STORAGE_PREFIX="psipedia-media-transfer:";
export type MediaTransfer={token:string;path:string;role:TransferRole;images:AdminLibraryImage[];createdAt:number};
const validToken=(token:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(token);
export function validateMediaTransfer(input:unknown,path:string,now=Date.now()):MediaTransfer|null{
 if(!input||typeof input!=="object")return null;
 const t=input as MediaTransfer;
 if(typeof t.token!=="string"||!validToken(t.token)||t.path!==path||!validTransferDestination(path,t.role)||!Number.isFinite(t.createdAt)||t.createdAt>now||now-t.createdAt>MEDIA_TRANSFER_TTL||!Array.isArray(t.images)||!t.images.length||t.images.length>48)return null;
 if(t.role!=="gallery"&&t.role!=="facebook"&&t.images.length!==1)return null;
 if(t.role==="facebook"&&t.images.length>10)return null;
 const keys=new Set<string>();
 for(const image of t.images){
  if(!image||image.kind!=="library"||typeof image.key!=="string"||!adminMediaIdentity(image.key)||image.url!=="/media/"+image.key||keys.has(image.key)||typeof image.name!=="string"||image.name.length>200||typeof image.alt!=="string"||image.alt.length>500||typeof image.credit!=="string"||image.credit.length>500||!Number.isSafeInteger(image.size)||image.size<=0||typeof image.type!=="string"||image.type!==adminMediaIdentity(image.key)?.mime)return null;
  if((t.role==="facebook"||t.role==="graphic")&&(!["image/jpeg","image/png","image/webp"].includes(image.type)||image.size>8*1024*1024))return null;
  keys.add(image.key);
 }
 return t;
}
export function storeMediaTransfer(path:string,role:TransferRole,images:AdminLibraryImage[]){
 const token=crypto.randomUUID();const transfer={token,path,role,images,createdAt:Date.now()};
 if(!validateMediaTransfer(transfer,path))throw Error("Neplatný výber alebo cieľ.");
 // Same-tab, short-lived, only media descriptors. Never a D1 mutation.
 for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith(STORAGE_PREFIX))sessionStorage.removeItem(key);}
 sessionStorage.setItem(STORAGE_PREFIX+token,JSON.stringify(transfer));
 return path+"?mediaTransfer="+encodeURIComponent(token);
}
export function readMediaTransfer(){
 try{
  const token=new URL(window.location.href).searchParams.get("mediaTransfer")||"";
  if(!validToken(token))return null;
  const raw=sessionStorage.getItem(STORAGE_PREFIX+token);
  const t=raw?validateMediaTransfer(JSON.parse(raw),window.location.pathname):null;
  return t?.token===token?t:null;
 }catch{return null;}
}
export function clearMediaTransfer(token:string){
 sessionStorage.removeItem(STORAGE_PREFIX+token);
 if(new URL(window.location.href).searchParams.get("mediaTransfer")===token){
  const next=new URL(window.location.href);next.searchParams.delete("mediaTransfer");
  window.history.replaceState(window.history.state,"",next.pathname+next.search+next.hash);
 }
 window.dispatchEvent(new Event("psipedia-media-transfer-cleared"));
}
