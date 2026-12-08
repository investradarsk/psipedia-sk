import test from "node:test";
import assert from "node:assert/strict";
import {ARTICLE_AUDIT_FIELDS,auditArticleMigration} from "../scripts/notion-article-migration-preflight.mjs";
const db="6c0123ae-b435-ef25-4722-00000000001a", p1="6c0123ae-b435-ef25-4722-00000000001b", p2="6c0123ae-b435-ef25-4722-00000000001c";
const value=(value)=>({state:"value",value});
const blank={state:"empty"};
const fields=()=>({
  ...Object.fromEntries(Object.values(ARTICLE_AUDIT_FIELDS).flat().map(k=>[k,blank])),
  title:value("Private source title"), slug:value("existing"), category:value("vycvik"), portalSection:value("aktivity"),
  status:value("published"), publishedAt:value("2026-12-08T18:00:00+01:00"),
  noindex:value(false), showUpdated:value(false),
  blocks:value([{type:"paragraph",text:"Private source content"}]),
});
const source=(fields)=>({dataSourceId:db,inventoryComplete:true,...fields});
const notion=(more)=>({id:p1,parentDataSourceId:db,psipediaId:value("42"),slug:"existing",fields:fields(),...more});
const admin=(more)=>({id:42,slug:"existing",fields:fields(),...more});
const registry=(more)=>({notion_page_id:p1.replaceAll("-","").toUpperCase(),article_id:42,...more});

test("exact independently projected content; no payload text or page IDs in summary",()=>{
  const result=auditArticleMigration(source({notion:[notion()],articles:[admin({
    fields:{...fields(),publishedAt:value("2026-12-08T17:00:00Z"),
      blocks:value([{text:"Private source content",type:"paragraph"}])},
  })],registry:[registry()]}));
  assert.equal(result.verifiedMappedParity,true);
  assert.equal(result.totals.compared,Object.values(ARTICLE_AUDIT_FIELDS).flat().length);
  assert.equal(result.totals.agreementPercent,100);
  assert.doesNotMatch(JSON.stringify(result),/Private source|6c0123ae|existing/);
});

test("unknown media and unrecognized editorial workflow state cannot count as authoritative empty",()=>{
  const f=fields();
  delete f.coverAssetIdentity;
  f.status=value("Ready");
  f.ogAssetIdentity=value("https://cdn.invalid/site/signed-photo");
  const result=auditArticleMigration(source({notion:[notion({fields:f})],articles:[admin()],registry:[registry()]}));
  assert.equal(result.groups.media.unknownNotion,2);
  assert.equal(result.groups.lifecycle.unknown,1);
  assert.equal(result.totals.agreementPercent,100);
  assert.equal(result.totals.unknown,3);
  assert.equal(result.verifiedMappedParity,false);
});

test("clear is an explicit distinct candidate; false is never silently replaced by blank",()=>{
  const target=fields();target.imageCaption=value("Old photo caption");target.noindex=value(true);
  const result=auditArticleMigration(source({notion:[notion()],articles:[admin({fields:target})],registry:[registry()]}));
  assert.equal(result.groups.media.sourceClears,1);
  assert.equal(result.groups.seo.sourceClears,0);
  assert.equal(result.totals.different,2);
  assert.equal(result.verifiedMappedParity,false);
});

test("registry and declarations must agree; same slug alone never pairs, creates, or confirms Admin-only",()=>{
  const result=auditArticleMigration(source({notion:[notion({psipediaId:blank})],articles:[admin()],registry:[]}));
  assert.equal(result.paired,0);
  assert.equal(result.issues.unmappedSlugConflictOrUnknown,1);
  assert.equal(result.adminOnlyCandidates,0);
  assert.equal(result.missingAdminCandidates,0);
  assert.equal(result.verifiedMappedParity,false);
  const conflict=auditArticleMigration(source({notion:[notion({psipediaId:value("45")})],articles:[admin()],registry:[registry()]}));
  assert.equal(conflict.issues.ownershipConflict,1);
  assert.equal(conflict.adminOnlyCandidates,0);
  assert.equal(conflict.unresolvedAdmin,1);
});

test("counts verified source scope, unique unlinked candidates, and retained Admin-only candidates",()=>{
  const result=auditArticleMigration(source({notion:[notion(),notion({id:p2,psipediaId:blank,slug:"new-story"}),
    notion({archived:true})],articles:[admin(),admin({id:99,slug:"admin-only"})],registry:[registry()]}));
  assert.equal(result.activeNotion,2);
  assert.equal(result.paired,1);
  assert.equal(result.missingAdminCandidates,1);
  assert.equal(result.adminOnlyCandidates,1);
  assert.equal(result.verifiedMappedParity,false);
});

test("duplicate registry target, duplicate declarations, and incomplete inventory are non-pass",()=>{
  const result=auditArticleMigration(source({notion:[notion(),notion({id:p2,slug:"duplicate"})],
    articles:[admin()],registry:[registry(),registry({notion_page_id:p2})]}));
  assert.equal(result.issues.duplicateNotionDeclaredIds,1);
  assert.equal(result.issues.duplicateRegistryArticleIds,1);
  assert.equal(result.paired,0);
  const incomplete=auditArticleMigration(source({notion:[notion()],articles:[admin()],registry:[registry()],inventoryComplete:false}));
  assert.equal(incomplete.paired,1);
  assert.equal(incomplete.verifiedMappedParity,false);
});
