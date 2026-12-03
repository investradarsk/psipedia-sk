/**
 * Services V3: present canonical D1 persistence and Notion reconciliation
 * independently. A successful D1 response must never be presented as a
 * verified Notion write when its mirror outcome is missing or uncertain.
 */
export type ServiceChoiceNotionFieldSync="disabled"|"unlinked"|"synced"|"unchanged"|"pending";
export type ServiceChoiceSyncOutcome=Readonly<{
  notionFieldSync?:ServiceChoiceNotionFieldSync;
  warning?:string;
}>;
export type ServiceChoiceSyncFeedback=Readonly<{
  savedCount:number;
  confirmedCount:number;
  unchangedCount:number;
  pendingCount:number;
  unverifiedCount:number;
  unlinkedCount:number;
  disabledCount:number;
  needsAttention:boolean;
  message:string;
}>;

export function summarizeServiceChoiceSync(outcomes:readonly ServiceChoiceSyncOutcome[]):ServiceChoiceSyncFeedback{
  let confirmedCount=0,unchangedCount=0,pendingCount=0,unverifiedCount=0,unlinkedCount=0,disabledCount=0;
  for(const outcome of outcomes){
    // A D1-only response does not tell us whether Notion is pending or synced.
    switch(outcome.notionFieldSync){
      case "synced":confirmedCount++;break;
      case "unchanged":unchangedCount++;break;
      case "unlinked":unlinkedCount++;break;
      case "disabled":disabledCount++;break;
      case "pending":pendingCount++;break;
      default:unverifiedCount++;
    }
  }
  const savedCount=outcomes.length;
  const notices:string[]=[];
  if(confirmedCount)notices.push(`potvrdené ${confirmedCount}`);
  if(unchangedCount)notices.push(`overené bez zmeny ${unchangedCount}`);
  if(pendingCount)notices.push(`čaká na kontrolu ${pendingCount}`);
  if(unverifiedCount)notices.push(`stav neoverený ${unverifiedCount}`);
  if(unlinkedCount)notices.push(`bez prepojenia ${unlinkedCount}`);
  if(disabledCount)notices.push(`synchronizácia vypnutá ${disabledCount}`);
  const warnings=[...new Set(outcomes.map(x=>x.warning).filter((x):x is string=>typeof x==="string"&&x.trim().length>0))];
  const needsAttention=pendingCount>0||unlinkedCount>0||disabledCount>0||warnings.length>0;
  return {
    savedCount,confirmedCount,unchangedCount,pendingCount,unverifiedCount,unlinkedCount,disabledCount,needsAttention,
    message:`V Psipedii uložené: ${savedCount}. ${savedCount?`Notion: ${notices.join(", ")}.`:""}`
      +(warnings.length?` ${warnings.join(" ")}`:"")
      +(needsAttention?" Skontroluj prepojenie alebo stav synchronizácie v Notione.":""),
  };
}
