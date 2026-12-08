import {ARTICLE_BODY_READ_SQL,projectArticleBodyPair} from "./notion-article-migration-body-preflight.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const expiry=x=>typeof x==="string"&&x.includes("T")&&Number.isFinite(Date.parse(x));
const revisionSQL="SELECT a.updated_at, m.notion_page_id FROM managed_articles a JOIN article_notion_sync m ON m.article_id=a.id WHERE a.id=?";
const bodySQL=ARTICLE_BODY_READ_SQL.replace("a.slug,","a.slug, a.updated_at,");
const ids=x=>typeof x==="string"?x.toLowerCase().replaceAll("-",""):"";
/**
 * Receive a page already paired via the inventory; hydrate only its top-level
 * blocks. Page revision and canonical D1 revision are sampled again before
 * comparison; count/validation/revision failures stay unknown. No asset I/O.
 */
export async function inspectOneArticleBody({page,articleId,dataSourceId},{requestNotion,readD1,canonical}){
  if(!uuid.test(page?.id??"")||!expiry(page?.last_edited_time)||!Number.isSafeInteger(articleId)||articleId<1)
    return {reason:"source_revision_unverified"};
  try{
    const rows=await readD1(bodySQL,[articleId]);
    const d1=rows?.length===1?rows[0]:null;
    if(!expiry(d1?.updated_at)||ids(d1?.notion_page_id)!==ids(page.id))
      return {reason:"destination_revision_or_identity_unverified"};
    const blocks=[], seen=new Set(), blockIds=new Set();
    let cursor;
    do{
      const qs=new URLSearchParams({page_size:"100",...(cursor?{start_cursor:cursor}:{})});
      const packet=await requestNotion("/blocks/"+page.id+"/children?"+qs);
      if(packet?.object!=="list"||!Array.isArray(packet.results)||packet.results.length>100||
        typeof packet.has_more!=="boolean")return {reason:"invalid_body_page"};
      for(const b of packet.results){
        if(b?.object!=="block"||!uuid.test(b.id??"")||blockIds.has(ids(b.id))||
          b.parent?.type!=="page_id"||ids(b.parent.page_id)!==ids(page.id)||
          b.archived!==false||b.in_trash!==false)
          return {reason:"invalid_or_duplicate_body_block"};
        blockIds.add(ids(b.id)); blocks.push(b);
      }
      if(blocks.length>250)return {reason:"body_scope_or_completeness"};
      if(!packet.has_more){
        if(packet.next_cursor!==null)return {reason:"invalid_body_cursor"};
        break;
      }
      cursor=packet.next_cursor;
      if(typeof cursor!=="string"||!cursor.length||seen.has(cursor)||!packet.results.length||seen.size>=250)
        return {reason:"invalid_body_cursor"};
      seen.add(cursor);
    }while(true);
    const current=await requestNotion("/pages/"+page.id);
    if(current?.object!=="page"||ids(current.id)!==ids(page.id)||current.parent?.type!=="data_source_id"||
      ids(current.parent.data_source_id)!==ids(dataSourceId)||current.archived!==false||current.in_trash!==false||
      current.last_edited_time!==page.last_edited_time)return {reason:"source_revision_changed"};
    const final=await readD1(revisionSQL,[articleId]);
    if(final?.length!==1||final[0].updated_at!==d1.updated_at||ids(final[0].notion_page_id)!==ids(page.id))
      return {reason:"destination_revision_changed"};
    return projectArticleBodyPair({page,blocks,d1,dataSourceId,bodyComplete:true},canonical);
  }catch{return {reason:"canonical_body_read_failed"};}
}
