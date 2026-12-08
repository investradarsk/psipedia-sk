import {appendFileSync,mkdirSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {inspectArticleMigrationReadOnly} from "./notion-article-migration-preflight-adapter.mjs";
import {read,reader,uuid} from "./notion-profile-readonly-content-audit.mjs";

const sourceId="ae042534-c878-427e-bc76-ef587a8c61cf";
const repo="investradarsk/psipedia-sk";
const boundedKey=/^[A-Z_\d]{3,80}$/;
const modes=new Set(["article_identity_metadata_and_effective_publication"]);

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
  if(Object.values(measures).some(n=>!Number.isSafeInteger(n)||n<0))throw Error("INVALID_ARTICLE_INVENTORY_COUNTS");
  return "# Články: read-only inventár pred migráciou\n\n"+
    "Porovnávajú sa identity, dostupné SEO a fotografické metadáta a porovnateľný účinný publikačný stav. Telo, umiestnenie, samotné fotografie a prepojenia nie sú overené. Nie je to dôkaz plnej zhody ani opravy. Do produkcie sa nezapisovalo.\n\n"+
    Object.entries(measures).map(([k,n])=>"- "+k+": "+n).join("\n")+"\n";
}

async function main(){
  const env=process.env;
  if(env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_REPOSITORY!==repo)
    throw Error("MANUAL_MAIN_ONLY");
  const cfg=read("config/cloudflare-resources.json");
  if(cfg.d1?.database_name!=="psipedia-sk-db"||cfg.d1?.binding!=="DB"||!uuid(cfg.d1.database_id)||!/^[a-f0-9]{32}$/i.test(cfg.account_id))
    throw Error("INVALID_D1_CONFIG");
  const tokens=[...new Set([env.NOTION_SCHEMA_TOKEN,env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  if(!tokens.length||!env.CLOUDFLARE_API_TOKEN)throw Error("MISSING_EXISTING_SECRETS");
  const api=reader(cfg,tokens,env.CLOUDFLARE_API_TOKEN);
  const target="/data_sources/"+sourceId+"/query";
  const report={...(await inspectArticleMigrationReadOnly({dataSourceId:sourceId,asOf:new Date().toISOString(),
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
