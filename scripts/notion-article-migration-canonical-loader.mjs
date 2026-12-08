import {createRequire} from "node:module";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const workspace=fileURLToPath(new URL("../",import.meta.url));
const require=createRequire(new URL("../package.json",import.meta.url));

/** Use pinned dependencies from this checkout; no CLI downloads or write-capable bindings. */
export async function loadCanonicalArticleBody(){
  let build;
  try {({build}=require("esbuild"));}
  catch {throw Error("ARTICLE_CANONICAL_BUNDLE_DEPENDENCY_MISSING");}
  const dir=await mkdtemp(join(tmpdir(),"psipedia-body-canonical-"));
  const file=join(dir,"bundle.mjs");
  try{
    await build({
      stdin:{contents:`
        export {notionPageToManagedArticleInput as convert} from "./lib/notion-article-sync.ts";
        export {normalizeArticleBlocks as normalizeBlocks,publicArticleBlocks as publicBlocks} from "./lib/article-blocks.ts";
        export {normalizeEditorialRichText as normalizeRichText,legacyRichTextToDocument as legacyRichText,
          editorialRichTextPlainText as richPlainText} from "./lib/editorial-content.ts";
        export {hasCompletePublicPhotoCredit as hasCompleteCredit} from "./lib/public-editorial-guard.ts";
      `,resolveDir:workspace},
      logLevel:"silent",bundle:true,platform:"node",format:"esm",outfile:file,tsconfig:join(workspace,"tsconfig.json"),
      plugins:[{name:"offline-worker-binding",setup(build){
        build.onResolve({filter:/^cloudflare:workers$/},()=>({path:"workers",namespace:"offline"}));
        build.onLoad({filter:/.*/,namespace:"offline"},()=>({contents:
          'export const env = new Proxy({}, {get(){throw Error("OFFLINE_SIDE_EFFECT")}});',
        }));
      }}],
    });
    return await import(pathToFileURL(file));
  }catch{throw Error("ARTICLE_CANONICAL_BUNDLE_FAILED");}
  finally {await rm(dir,{recursive:true,force:true});}
}
