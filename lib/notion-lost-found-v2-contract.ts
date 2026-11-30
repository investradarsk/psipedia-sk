
/** Only these public editorial cells can be imported. No private-details
 * column or exact-location/public-contact approval is in this allowlist. */
export const LOST_FOUND_V2_FIELDS={
  "Meno psa":["dog_name","dogName"], "Pohlavie":["sex","sex"],
  "Plemeno":["breed","breed"], "Farba":["color","color"], "Vek":["approximate_age","approximateAge"],
  "Veľkosť":["size","size"], "Krátky popis":["short_description","shortDescription"],
  "Popis":["description","description"], "Rozlišovacie znaky":["distinguishing_marks","distinguishingMarks"],
  "Obojok":["collar_description","collarDescription"], "Čip":["chipped","chipped"],
  "Hlavný obrázok":["main_image","mainImage"], "Dátum udalosti":["event_date","eventDate"],
  "Naposledy videný":["last_seen_date_time","lastSeenDateTime"],
  "Kraj":["region","region"], "Okres":["district","district"], "Mesto":["city","city"],
  "Zdroj URL":["source_url","sourceUrl"],
} as const;
export type LostFoundV2Field=keyof typeof LOST_FOUND_V2_FIELDS;
export function isLostFoundV2Field(field:string):field is LostFoundV2Field {
  return Object.hasOwn(LOST_FOUND_V2_FIELDS,field);
}
export const LOST_FOUND_V2_PROTECTED=new Set([
  "Názov","Slug","Typ","Psipedia stav","Latitude","Longitude","Presnosť lokality","Miesto",
  "Verejný kontakt","Verejný telefón","Verejný e-mail","Verejný web","Verejný Facebook","Verejný Instagram","Zdroj",
]);
export function lostFoundV2Kind(field:string):"text"|"number"|"date"|"instant"|undefined {
  if(field==="Latitude"||field==="Longitude")return "number";
  if(field==="Dátum udalosti")return "date";
  if(field==="Naposledy videný")return "instant";
  return isLostFoundV2Field(field)||LOST_FOUND_V2_PROTECTED.has(field)?"text":undefined;
}
export function lostFoundV2Value(field:LostFoundV2Field,value:unknown):string {
  const text=typeof value==="string"?value.trim():"";
  if(field==="Hlavný obrázok"&&text.startsWith("/"))return "https://psipedia.sk"+text;
  if(field==="Naposledy videný"&&text){
    const instant=new Date(text);
    return Number.isFinite(instant.getTime())?instant.toISOString():text;
  }
  return text;
}
