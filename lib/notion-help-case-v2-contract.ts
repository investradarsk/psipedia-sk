import type { ManagedHelpCaseInput } from "./help-store.ts";
import { notionSeoPropertyNames } from "./notion-seo-contract.ts";

/** Existing generic Help mirror; category, publication and explicit closure
 * remain Admin-owned. Organization is a text field, not an organization FK. */
export const HELP_CASE_V2_FIELDS={
  "Názov":["title","title"],"Perex":["excerpt","excerpt"],"Popis":["description","description"],
  "Organizácia":["organization","organization"],"Pes":["dog_name","dogName"],"Plemeno":["breed","breed"],
  "Vek":["age_note","ageNote"],"Mesto":["city","city"],"Kraj":["region","region"],"Miesto":["location_note","locationNote"],
  "Dátum hlásenia":["reported_date","reportedDate"],"Deadline":["deadline_date","deadlineDate"],
  "CTA text":["action_label","actionLabel"],"CTA URL":["action_url","actionUrl"],"Kontakt":["contact_note","contactNote"],
  "Cieľ":["goal_amount","goalAmount"],"Vyzbierané":["raised_amount","raisedAmount"],"Obrázok":["image_url","imageUrl"],
  "Urgentné":["urgent","urgent"],
} as const satisfies Record<string,readonly [string,keyof ManagedHelpCaseInput]>;
export type HelpCaseV2Field=keyof typeof HELP_CASE_V2_FIELDS;
export const HELP_CASE_V2_SEO=Object.fromEntries(Object.entries(notionSeoPropertyNames["help-cases"])
  .filter(([key])=>key!=="noindex").map(([key,field])=>[field,key])) as Record<string,string>;
export const HELP_CASE_V2_PROTECTED=new Set(["Slug","Kategória","Psipedia stav","Vyriešené","Noindex"]);
export function isHelpCaseV2Field(field:string):field is HelpCaseV2Field{return Object.hasOwn(HELP_CASE_V2_FIELDS,field);}
export function isHelpCaseV2SeoField(field:string){return Object.hasOwn(HELP_CASE_V2_SEO,field);}
export function helpCaseV2Kind(field:string):"text"|"number"|"date"|"checkbox"|undefined{
  if(field==="Cieľ"||field==="Vyzbierané")return "number";
  if(field==="Dátum hlásenia"||field==="Deadline")return "date";
  if(field==="Urgentné"||field==="Vyriešené"||field==="Noindex")return "checkbox";
  return isHelpCaseV2Field(field)||isHelpCaseV2SeoField(field)||HELP_CASE_V2_PROTECTED.has(field)?"text":undefined;
}
export function helpCaseV2Value(field:string,value:unknown):unknown{
  if(field==="Cieľ"||field==="Vyzbierané")return value==null||value===""?null:Number(value);
  if(field==="Urgentné"||field==="Vyriešené"||field==="Noindex")return value===true||value===1;
  const text=typeof value==="string"?value.trim():"";
  return (field==="Obrázok"||field==="OG obrázok")&&text.startsWith("/")?"https://psipedia.sk"+text:text;
}
