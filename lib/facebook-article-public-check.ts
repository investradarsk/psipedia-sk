export type FacebookPublicArticle = {id:number; status:string; published_at:string|null; slug:string; portal_section:string|null};
const articleSections=new Set(["clanky","novinky","steniatka","starostlivost","aktivity","podujatia","adresar","pomoc-psom","recenzie"]);

export function facebookPublicArticleUrl(article:FacebookPublicArticle) {
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug))return null;
  const section=article.portal_section||"clanky";
  return articleSections.has(section)?`https://psipedia.sk/${section}/${article.slug}`:null;
}

export async function verifyFacebookArticlePublic(article:FacebookPublicArticle, fetcher:typeof fetch) {
  const url=facebookPublicArticleUrl(article);
  if(!url)return false;
  try {
    const response=await fetcher(url,{method:"GET",redirect:"manual",cache:"no-store",
      headers:{accept:"text/html"},signal:AbortSignal.timeout(6000)});
    if(response.status!==200||!response.headers.get("content-type")?.startsWith("text/html")||
       (response.url&&response.url!==url))return false;
    const markup=await response.text();
    return new RegExp(`<main\\b[^>]*\\sdata-public-managed-article="${article.id}"(?:\\s|>)`).test(markup);
  }catch{return false;}
}
