import { encodeNotion, notionToAdmin, equivalentProfileValue } from "./notion-profile-v4-values.mjs";

export const propertyId=id=>decodeURIComponent(id);
export function profileProperty(page,m){
 const matches=Object.values(page.properties??{}).filter(p=>p.id&&propertyId(p.id)===propertyId(m.notionPropertyId));
 if(matches.length!==1)throw Error("V4_PROPERTY_MISSING:"+m.adminFieldId);
 return matches[0];
}

/** Compare current complete mapped profile. If different, send it all. */
export async function pushProfile({fields,adminValues,page,port,ctx={}}){
 const properties={};let different=false;
 for(const m of fields){
  const value=adminValues[m.adminFieldId],p=await port.readProperty(page,m);
  properties[m.notionPropertyId]=encodeNotion(m,value,ctx);
  if(!equivalentProfileValue(m,value,p,ctx))different=true;
 }
 if(!different)return {written:0};
 await port.patchPage(page,properties);
 for(const m of fields){
  const p=await port.readProperty(page,m);
  if(!equivalentProfileValue(m,adminValues[m.adminFieldId],p,ctx))throw Error("V4_REMOTE_VALUE_NOT_CONFIRMED:"+m.adminFieldId);
 }
 return {written:fields.length};
}

/** Decode every applicable property before calling the canonical Admin writer.
 * Webhook field IDs and previous values are deliberately not consulted. */
export async function pullProfile({fields,page,port,ctx={},adminValues}){
 const updates=[];let different=false;
 for(const m of fields){
  const p=await port.readProperty(page,m);
  const value=notionToAdmin(m,p,ctx);
  updates.push({mapping:m,value});
  if(!equivalentProfileValue(m,adminValues[m.adminFieldId],p,ctx))different=true;
 }
 if(!different)return {written:0};
 await port.writeFields(updates);
 return {written:updates.length};
}
