import type { ArticleFullSnapshot } from "./article-full-snapshot.ts";
import { encodeNotionArticleScalars, type ArticleNotionScalarOptions } from "./notion-article-full-snapshot-properties.ts";
import { encodeSnapshotBody } from "./notion-article-full-snapshot-body.ts";

/** Single canonical template for a brand-new article; never apply to an
 * existing article. The stage-5 migration installs this in Notion after
 * pausing the old article writers. No production changes are made here. */
export function newNotionArticleTemplate(options:ArticleNotionScalarOptions,authorId:number) {
  const author=options.authors.find(a=>a.id===authorId);
  if(!author)throw Error("ARTICLE_SNAPSHOT_DEFAULT_AUTHOR_UNKNOWN");
  const emptyDoc={version:2 as const,type:"doc" as const,content:[]};
  const snapshot:ArticleFullSnapshot={
    title:"",slug:"",excerpt:"",category:"Výcvik",portalSection:"clanky",
    portalSubpage:null,newsCategory:null,status:"draft",accent:"forest",
    author:author.name,authorProfileId:author.id,intro:"",introRichText:emptyDoc,
    takeaway:"",takeawayRichText:emptyDoc,sections:[],blocks:[],sources:[],
    imageUrl:null,imageKey:null,imageDisplay:"auto",imageFocusX:null,imageFocusY:null,
    thumbnailImageDisplay:null,detailImageDisplay:null,imageAlt:null,imageCaption:null,
    imageCredit:null,imageCreditUrl:null,readingMinutes:5,publishedAt:null,
    contentUpdatedAt:null,showUpdated:false,socialCaption:"",seoTitle:"",
    metaDescription:"",canonicalUrl:"",noindex:false,focusKeyword:"",
    ogTitle:"",ogDescription:"",ogImageUrl:null,ogImageKey:null,relatedBreedIds:[],topicIds:[],
  };
  return {
    snapshot,
    properties:{...encodeNotionArticleScalars(snapshot,options),
      "Psipedia ID":{rich_text:[]},"Prepojené plemená":{relation:[]},"Témy článku":{multi_select:[]}},
    children:[{object:"block",type:"toggle",toggle:{
      rich_text:[{type:"text",text:{content:"Psipedia | článok v1"}}],
      children:encodeSnapshotBody(snapshot,options.siteUrl),
    }}],
  };
}
