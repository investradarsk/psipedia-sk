import {createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createReadStream} from "node:fs";
import {mkdir,readFile,rm,stat,writeFile} from "node:fs/promises";
import {Readable,Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {setTimeout as delay} from "node:timers/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const databaseName = "psipedia-sk-db";
const repo = "investradarsk/psipedia-sk";
const singleRequestFile = "../.github/operations/psipedia-d1-recovery-point-20261208.json";
const singleRequestDigest = "96db5c49de604170278df4ea606d301d670a3dbc9adf4fc8c7b7785c63f60b8e";
export function verifiedPushRequest(bytes, now = Date.now()) {
  need(Buffer.isBuffer(bytes)&&createHash("sha256").update(bytes).digest("hex")===singleRequestDigest,"UNVERIFIED_PUSH_REQUEST");
  const marker=JSON.parse(bytes.toString("utf8"));
  need(marker.request==="psipedia-d1-pre-migration-20261208"&&marker.mode==="bookmark"&&
      recipientPattern.test(marker.publicRecipient)&&Number.isFinite(now)&&now<Date.parse(marker.expiresAt),"PUSH_REQUEST_EXPIRED");
  return marker;
}
const bookmarkPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{8})?-[a-f0-9]{8}-[a-f0-9]{32}$/i;
const recipientPattern = /^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const need = (condition,code) => {if (!condition) throw new Error(code);};

export function verifyInput({config,env,pushRequestBytes,now}) {
  const push=env.GITHUB_EVENT_NAME==="push";
  need((env.GITHUB_EVENT_NAME==="workflow_dispatch"||push)&&env.GITHUB_REF==="refs/heads/main"&&
    env.GITHUB_REPOSITORY===repo,"MANUAL_PRODUCTION_MAIN_ONLY");
  const request=push?verifiedPushRequest(pushRequestBytes,now):null;
  need(config.d1?.database_name===databaseName&&config.d1.binding==="DB"&&
    uuidPattern.test(config.d1.database_id)&&/^[a-f0-9]{32}$/i.test(config.account_id),"UNEXPECTED_D1_CONFIG");
  const mode=push?"bookmark":(env.BACKUP_MODE??"bookmark");
  need(mode==="bookmark"||mode==="export","INVALID_MODE");
  need(mode!=="export"||env.BACKUP_MAINTENANCE_CONFIRMED==="true","EXPORT_MAINTENANCE_WINDOW_REQUIRED");
  const recipient=push?request.publicRecipient:env.BACKUP_RECIPIENT;
  need(recipientPattern.test(recipient??""),"INVALID_AGE_RECIPIENT");
  need(Boolean(env.CLOUDFLARE_API_TOKEN),"D1_TOKEN_NOT_CONFIGURED");
  return {mode,db:config.d1.database_id,account:config.account_id,recipient,token:env.CLOUDFLARE_API_TOKEN};
}

export function checkedDownloadUrl(raw) {
  let parsed;
  try {parsed=new URL(raw);} catch {throw new Error("INVALID_EXPORT_DOWNLOAD");}
  need(parsed.protocol==="https:"&&!parsed.username&&!parsed.password&&!parsed.port&&!parsed.hash&&
    (parsed.hostname==="r2.cloudflarestorage.com"||parsed.hostname.endsWith(".r2.cloudflarestorage.com")),"INVALID_EXPORT_DOWNLOAD");
  return parsed;
}

export async function collectBackup({mode,db,account,token,request=fetch,sleep=delay,maxPolls=440,now=()=>new Date().toISOString()}) {
  const root=`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${db}`;
  async function cf(suffix,body) {
    const headers={authorization:`Bearer ${token}`,accept:"application/json"};
    if(body)headers["content-type"]="application/json";
    let response,result;
    try {
      response=await request(root+suffix,{method:body?"POST":"GET",headers,
        ...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(30000)});
      result=await response.json();
    } catch {throw new Error("D1_API_UNAVAILABLE");}
    need(response.ok&&result?.success===true&&result.result,"D1_API_REJECTED");
    return result.result;
  }
  const meta=await cf("");
  need(meta.name===databaseName&&meta.uuid===db&&meta.version==="production","D1_IDENTITY_OR_VERSION_MISMATCH");
  const point=await cf("/time_travel/bookmark");
  need(bookmarkPattern.test(point.bookmark??""),"D1_BOOKMARK_UNVERIFIED");
  const manifest={database:databaseName,databaseUuid:db,backend:meta.version,mode,createdAt:now(),bookmark:point.bookmark};
  if(mode==="bookmark")return {manifest};
  let exportBookmark;
  for(let n=0;n<maxPolls;n++) {
    const reply=await cf("/export",exportBookmark?{output_format:"polling",current_bookmark:exportBookmark}:
      {output_format:"polling",dump_options:{compatibility:"d1",no_data:false,no_schema:false,tables:[]}});
    need(reply.status!=="error"&&reply.success!==false,"D1_EXPORT_FAILED");
    need(bookmarkPattern.test(reply.at_bookmark??"")&&(!exportBookmark||reply.at_bookmark===exportBookmark),"D1_EXPORT_BOOKMARK_UNVERIFIED");
    exportBookmark=reply.at_bookmark;
    if(reply.status==="complete"){
      let response;
      try{
        response=await request(checkedDownloadUrl(reply.result?.signed_url),{method:"GET",redirect:"error",
          credentials:"omit",signal:AbortSignal.timeout(360000)});
      }catch{throw new Error("D1_EXPORT_DOWNLOAD_FAILED");}
      need(response.ok&&response.body,"D1_EXPORT_DOWNLOAD_FAILED");
      return {manifest:{...manifest,exportBookmark},body:response.body};
    }
    await sleep(5000);
  }
  throw new Error("D1_EXPORT_TIMEOUT");
}

async function ageEncrypt(recipient,path,...stages){
  const child=spawn("age",["-r",recipient,"-o",path],{stdio:["pipe","ignore","ignore"]});
  const done=once(child,"close");
  try{
    const [[code]]=await Promise.all([done,pipeline(...stages,child.stdin)]);
    need(code===0&&(await stat(path)).size>200,"AGE_ENCRYPTION_FAILED");
  }catch{child.kill();throw new Error("AGE_ENCRYPTION_FAILED");}
}
async function sha256File(path){
  const hash=createHash("sha256");
  for await (const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest("hex");
}

async function main(){
  const cfg=JSON.parse(await readFile(new URL("../config/cloudflare-resources.json",import.meta.url),"utf8"));
  const pushRequestBytes=process.env.GITHUB_EVENT_NAME==="push"?await readFile(new URL(singleRequestFile,import.meta.url)):undefined;
  const input=verifyInput({config:cfg,env:process.env,pushRequestBytes});
  const out="d1-migration-backup-artifact";
  // A fresh job is required; never mix artifacts or delete a pre-existing directory.
  await mkdir(out,{mode:0o700});
  let good=false;
  try{
    // Prove the recipient is usable before opening an export that may interrupt serving.
    const probe=join(out,"recipient-check.age");
    await ageEncrypt(input.recipient,probe,Readable.from(["restore point recipient check"]));
    await rm(probe);
    const {manifest,body}=await collectBackup(input);
    const files=["restore-point.json.age"];
    if(body){
      const sqlHash=createHash("sha256");
      let bytes=0;
      const observe=new Transform({transform(chunk,_,cb){bytes+=chunk.length;sqlHash.update(chunk);cb(null,chunk);}});
      const sql="psipedia-sk-db.sql.age";
      await ageEncrypt(input.recipient,join(out,sql),Readable.fromWeb(body),observe);
      need(bytes>0,"D1_EXPORT_EMPTY");
      Object.assign(manifest,{sqlBytes:bytes,sqlSha256:sqlHash.digest("hex")});
      files.push(sql);
    }
    Object.assign(manifest,{commit:process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID});
    await ageEncrypt(input.recipient,join(out,files[0]),Readable.from([JSON.stringify(manifest,null,2)]));
    const sums=await Promise.all(files.map(async f=>`${await sha256File(join(out,f))}  ${f}`));
    await writeFile(join(out,"SHA256SUMS"),sums.join("\n")+"\n",{flag:"wx",mode:0o600});
    good=true;
    console.log(`D1_BACKUP_VERIFIED mode=${input.mode} encrypted_files=${files.length}`);
  }finally{if(!good)await rm(out,{recursive:true,force:true});}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(error=>{
    console.error(/^[A-Z_\d]{4,80}$/.test(error?.message)?error.message:"D1_BACKUP_FAILED");
    process.exitCode=1;
  });
