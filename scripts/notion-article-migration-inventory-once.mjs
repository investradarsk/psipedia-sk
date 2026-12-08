import {appendFileSync,mkdirSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {articleInventoryScopes,inspectArticleMigrationReadOnly} from "./notion-article-migration-preflight-adapter.mjs";
import {read,reader,request,uuid} from "./notion-profile-readonly-content-audit.mjs";

import {assertMigrationAuditTrigger} from "./notion-full-migration-audit-trigger.mjs";

const sourceId="ae042534-c878-427e-bc76-ef587a8c61cf";
const boundedKey=/^[A-Z_\d]{3,80}$/;
const {metadata:metaScope,text:textScope}=articleInventoryScopes;
const modes=new Set([metaScope,textScope]);
export function makeReadOnlyArticleBodyRequest(tokens,requestImpl=request){
  return async path=>{
    const clean=/^\/(?:pages|blocks)\/([a-fA-F0-9-]+)(?:(\/children)\?([^#]*))?$/.exec(path);
    if(!clean||!uuid(clean[1])||
      (path.startsWith("/blocks/")&&!clean[2])||(path.startsWith("/pages/")&&clean[2]))
      throw Error("NOTION_ARTICLE_BODY_PATH_BLOCKED");
    if(clean[2]){
      const q=new URLSearchParams(clean[3]);
      if(q.getAll("page_size").length!==1||q.get("page_size")!=="100"||q.getAll("start_cursor").length>1||
         [...q.keys()].some(k=>!["page_size","start_cursor"].includes(k)))throw Error("NOTION_ARTICLE_BODY_PATH_BLOCKED");
    }
    let r;
    for(const token of tokens){
      r=await requestImpl("https://api.notion.com/v1"+path,token,"GET",undefined,true);
      if(r.ok||![401,403,404].includes(r.status))break;
    }
    if(!r?.ok)throw Error("NOTION_ARTICLE_BODY_READ_FAILED");
    return r.json();
  };
}

export function articleInventoryMarkdown(report) {
  if(!modes.has(report?.scope)||report.readOnly!==true||report.fullParityVerified!==false||!report.comparison)
    throw Error("INVALID_ARTICLE_INVENTORY_REPORT");
  const c=report.comparison;
  const measures={
    "Aktívne články v Notione":c.activeNotion,
    "Riadky článkov v D1":c.admin,
    "Presne spárované":c.paired,
    "Kandidáti chýbajúci v D1":c.missingAdminCandidates,
    "Kandidáti iba v D1 (bez mazania)":c.adminOnlyCandidates,
    "Nevyriešená identita v Notione":c.unresolvedNotion,
    "Nevyriešená identita v D1":c.unresolvedAdmin,
    "Porovnané dostupné hodnoty":c.totals.compared,
    "Zhodné hodnoty v tejto vzorke":c.totals.matched,
    "Rozdiely v tejto vzorke":c.totals.different,
    "Neoverené hodnoty":c.totals.unknown,
  };
  if(report.scope===textScope){
    measures["Textové kontroly – pokusy"]=report.bodyEvidence?.attempted;
    measures["Porovnateľné textové telá"]=report.bodyEvidence?.bodyComparable;
    measures["Porovnateľné perexy"]=report.bodyEvidence?.perexComparable;
  }
  if(Object.values(measures).some(n=>!Number.isSafeInteger(n)||n<0))throw Error("INVALID_ARTICLE_INVENTORY_COUNTS");
  return "# Články: read-only inventár pred migráciou\n\n"+
    (report.scope===metaScope
      ?"Porovnávajú sa identity, dostupné SEO a fotografické metadáta a porovnateľný účinný publikačný stav. Telo nie je overené. "
      :"Porovnávajú sa identity, dostupné SEO a fotografické metadáta, účinný publikačný stav a úplne prečítané podporované textové telá/perexy. Zložité alebo zmenené telá zostali neoverené. ")+
    "Umiestnenie, samotné fotografie a prepojenia nie sú overené. Nie je to dôkaz plnej zhody ani opravy. Do produkcie sa nezapisovalo.\n\n"+
    Object.entries(measures).map(([k,n])=>"- "+k+": "+n).join("\n")+"\n";
}

async function main(){
  const env=process.env;
  assertMigrationAuditTrigger(env.ARTICLE_AUDIT_BODY_ENABLED==="true"?"article_full_text":"article_inventory",env);
  const cfg=read("config/cloudflare-resources.json");
  if(cfg.d1?.database_name!=="psipedia-sk-db"||cfg.d1?.binding!=="DB"||!uuid(cfg.d1.database_id)||!/^[a-f0-9]{32}$/i.test(cfg.account_id))
    throw Error("INVALID_D1_CONFIG");
  const tokens=[...new Set([env.NOTION_SCHEMA_TOKEN,env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  if(!tokens.length||!env.CLOUDFLARE_API_TOKEN)throw Error("MISSING_EXISTING_SECRETS");
  const api=reader(cfg,tokens,env.CLOUDFLARE_API_TOKEN);
  const target="/data_sources/"+sourceId+"/query";
  let projectBody;
  if(env.ARTICLE_AUDIT_BODY_ENABLED==="true"){
    const [{loadCanonicalArticleBody},{inspectOneArticleBody}]=await Promise.all([
      import("./notion-article-migration-canonical-loader.mjs"),
      import("./notion-article-migration-body-reader.mjs"),
    ]);
    const canonical=await loadCanonicalArticleBody();
    const deps={canonical,requestNotion:makeReadOnlyArticleBodyRequest(tokens),readD1:(sql,params)=>api.select(sql,params)};
    projectBody=pair=>inspectOneArticleBody(pair,deps);
  }
  const report={...(await inspectArticleMigrationReadOnly({dataSourceId:sourceId,asOf:new Date().toISOString(),projectBody,
    requestNotion:(path,input)=>{
      if(path!==target||input?.method!=="POST")throw Error("NON_QUERY_NOTION_POST_BLOCKED");
      return api.notion(path,input.body);
    },readD1:(sql,params)=>api.select(sql,params)
  })),readOnly:true,fullParityVerified:false};
  const summary=articleInventoryMarkdown(report),dir="notion-profile-audit-report";
  mkdirSync(dir,{mode:0o700});
  writeFileSync(dir+"/report.json",JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
  writeFileSync(dir+"/summary.md",summary,{flag:"wx",mode:0o600});
  if(env.GITHUB_STEP_SUMMARY)appendFileSync(env.GITHUB_STEP_SUMMARY,summary);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(e=>{console.error(boundedKey.test(e?.message??"")?e.message:"ARTICLE_MIGRATION_AUDIT_FAILED");process.exitCode=1;});

