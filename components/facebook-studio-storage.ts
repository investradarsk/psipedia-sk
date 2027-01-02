"use client";
import type {GraphicSettings} from "./facebook-konva-canvas";

export type StudioProject={settings:GraphicSettings;photo:File|null};
export type StudioTemplate={id:string;name:string;settings:GraphicSettings};
const TEMPLATE_KEY="psipedia-facebook-studio-templates-v1";
export function readStudioTemplates():StudioTemplate[]{
  try{const data=JSON.parse(localStorage.getItem(TEMPLATE_KEY)??"[]");return Array.isArray(data)?data.filter(item=>item&&typeof item.id==="string"&&typeof item.name==="string"&&validSettings(item.settings)).slice(0,40):[];}catch{return [];}
}
function validSettings(value:unknown):value is GraphicSettings{
  if(!value||typeof value!=="object")return false;
  const s=value as GraphicSettings;
  return ["gradient","panel","editorial","clean","split","community"].includes(s.template)&&["portrait","square","story","landscape"].includes(s.format)&&typeof s.title==="string"&&Array.isArray(s.extraTexts)&&Array.isArray(s.layerOrder);
}
export function writeStudioTemplates(items:StudioTemplate[]){
  localStorage.setItem(TEMPLATE_KEY,JSON.stringify(items.slice(0,40)));
}
let database:Promise<IDBDatabase>|undefined;
function openProjects(){
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open("psipedia-facebook-studio",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("projects");
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  }).catch(error=>{database=undefined;throw error;});
  return database;
}
export async function readStudioProject(key:string):Promise<StudioProject|null>{
  const db=await openProjects();
  return new Promise((resolve,reject)=>{
    const request=db.transaction("projects","readonly").objectStore("projects").get(key);
    request.onsuccess=()=>{const value=request.result;resolve(validSettings(value?.settings)&&(value.photo===null||value.photo instanceof File)?value:null);};
    request.onerror=()=>reject(request.error);
  });
}
export async function writeStudioProject(key:string,project:StudioProject|null){
  const db=await openProjects();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("projects","readwrite"),store=tx.objectStore("projects");
    if(project)store.put(project,key);else store.delete(key);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
