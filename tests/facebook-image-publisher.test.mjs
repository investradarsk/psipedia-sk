import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {
  runFacebookImagePublishSweep,setPublisherEnabled,setIndividualApproval,publisherConfig,
  publishPhotoToMeta,publishGalleryToMeta,publisherConfigured,setDirectPublishConsent,
} from "../lib/facebook-image-publisher.ts";

const migration128=readFileSync(new URL("../drizzle/0128_facebook_image_posts.sql",import.meta.url),"utf8");
const migration129=readFileSync(new URL("../drizzle/0130_facebook_image_publisher.sql",import.meta.url),"utf8");
const migration131=readFileSync(new URL("../drizzle/0131_facebook_image_trash.sql",import.meta.url),"utf8");
const migration132=readFileSync(new URL("../drizzle/0132_facebook_image_direct_consent.sql",import.meta.url),"utf8");
const migration135=readFileSync(new URL("../drizzle/0135_facebook_image_safe_retry.sql",import.meta.url),"utf8");
const bindings={FB_PAGE_ID:"123456789012345",FB_PAGE_ACCESS_TOKEN:"FAKE_TEST_TOKEN_DO_NOT_USE_ABCDEF",FACEBOOK_IMAGE_PUBLISH_ENABLED:"true"};
const date="2030-02-10T12:00:00.000Z", now=new Date(date);
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
function fixture() {
 const sqlite=new DatabaseSync(":memory:");sqlite.exec("PRAGMA foreign_keys=ON");sqlite.exec(migration128);sqlite.exec(migration129);sqlite.exec(migration131);sqlite.exec(migration132);sqlite.exec(migration135);
 function wrap(statement,args=[]){return {
   bind(...params){return wrap(statement,params)},first(){return statement.get(...args)??null},
   all(){return {results:statement.all(...args)}},run(){return statement.run(...args)}
 }}
 const db={prepare(sql){return wrap(sqlite.prepare(sql))}};
 function add(n,approval="UNREVIEWED",scheduled_at="2030-02-10T11:59:00.000Z",status="scheduled"){
   sqlite.prepare("INSERT INTO facebook_image_posts(id,title,image_url,image_key,caption,scheduled_at,status,approval_status,approved_at,approved_by,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
     .run(id(n),"Test "+n,`/media/facebook-images/2030/${id(n)}.jpg`,`facebook-images/2030/${id(n)}.jpg`,
       "Toto je pôvodný popis "+n,scheduled_at,status,approval,approval==="APPROVED"?date:null,approval==="APPROVED"?"admin@test":null,date,date,"admin","admin");
 }
 const attempt=n=>sqlite.prepare("SELECT * FROM facebook_image_publish_attempts WHERE post_id=?").get(id(n));
 const post=n=>sqlite.prepare("SELECT * FROM facebook_image_posts WHERE id=?").get(id(n));
 return {sqlite,db,add,attempt,post,close:()=>sqlite.close()};
}
function fakeMeta(calls){
 return async(url,options)=>{
   calls.push({url,method:options.method,headers:options.headers,body:options.body});
   return Response.json({id:"99887766554433",post_id:"123456789012345_99887766554433"});
 };
}
test("prepared 0129 is additive, defaults global OFF, no credentials or publication",async()=>{
 const f=fixture();
 try {
   assert.equal((await publisherConfig(f.db,bindings)).enabled,false);
   assert.equal(publisherConfigured({}),false);
   assert.equal(publisherConfigured({...bindings,FACEBOOK_IMAGE_PUBLISH_ENABLED:"false"}),false);
   f.add(1);
   const calls=[];
   const disabled=await runFacebookImagePublishSweep({db:f.db,bindings:{},now,fetcher:fakeMeta(calls)});
   assert.deepEqual({claimed:disabled.claimed,published:disabled.published},{claimed:0,published:0});
   const summary=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(summary.claimed,0);assert.equal(calls.length,0);
   assert.equal(f.attempt(1),undefined);
 }finally{f.close();}
});
test("global STOP blocks approved post; global ON then sends it exactly once",async()=>{
 const f=fixture();try {
   f.add(1);f.add(2);
   const ok=await setIndividualApproval(f.db,id(1),1,true,"admin@example.test");
   assert.equal(ok.version,2);
   const calls=[];
   const blocked=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(blocked.published,0);assert.equal(calls.length,0);
   assert.equal(f.attempt(1),undefined);
   await setPublisherEnabled(f.db,true,"admin@example.test");
   const summary=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(summary.published,1);assert.equal(calls.length,1);
   assert.equal(calls[0].url,"https://graph.facebook.com/v26.0/123456789012345/photos");
   assert.equal(new URLSearchParams(calls[0].body).get("url"),`https://psipedia.sk/media/facebook-images/2030/${id(1)}.jpg`);
   assert.equal(new URLSearchParams(calls[0].body).get("caption"),"Toto je pôvodný popis 1");
   assert.equal(calls[0].url.includes(bindings.FB_PAGE_ACCESS_TOKEN),false);
   assert.equal(f.attempt(1).state,"PUBLISHED");assert.equal(f.post(1).status,"published");
   assert.equal(f.post(1).facebook_post_id,"123456789012345_99887766554433");
   assert.equal(f.attempt(2),undefined);
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)})).claimed,0);
   assert.equal(calls.length,1);
 }finally{f.close();}
});
test("global ON never publishes unapproved posts or not-yet-due posts",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");f.add(2);f.add(3,"APPROVED","2030-02-10T12:01:00.000Z");
   await setPublisherEnabled(f.db,true,"admin@example.test");
   const calls=[];
   const result=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(result.published,1);assert.equal(calls.length,1);
   assert.equal(f.attempt(2),undefined);
   assert.equal(f.attempt(3),undefined);
   assert.equal((await publisherConfig(f.db,bindings)).enabled,true);
 }finally{f.close();}
});
test("failed/ambiguous Meta call remains UNCERTAIN forever; automatic retries and concurrent duplicates are impossible",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");
   await setPublisherEnabled(f.db,true,"admin");
   const calls=[];
   const fail=async()=>{calls.push("called");throw new Error("NETWORK_TIMEOUT");};
   const first=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fail});
   assert.equal(first.uncertain,1);assert.equal(f.attempt(1).state,"UNCERTAIN");
   const parallel=await Promise.all([
     runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)}),
     runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)}),
   ]);
   assert.deepEqual(parallel.map(x=>x.claimed),[0,0]);
   assert.equal(calls.length,1);
   await assert.rejects(()=>setIndividualApproval(f.db,id(1),1,false,"admin@example.test"),/zmenil|odosiela/);
 }finally{f.close();}
});
test("concurrent publisher runs use a unique SQL claim, never two outbound API calls",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"admin@example.test");
   const calls=[],transport=fakeMeta(calls);
   const both=await Promise.all([
     runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:transport}),
     runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:transport}),
   ]);
   assert.equal(both.reduce((n,x)=>n+x.claimed,0),1);
   assert.equal(calls.length,1);
 }finally{f.close();}
});
test("invalid credentials or malicious image key never initiate Meta request",async()=>{
 let called=false;
 await assert.rejects(()=>publishPhotoToMeta({imageKey:"https://other.tld/x.png",caption:"x"},bindings,async()=>{called=true;return Response.json({id:"1"});}),/IMAGE_KEY_INVALID/);
 await assert.rejects(()=>publishPhotoToMeta({imageKey:"facebook-images/2030/aaa.jpg",caption:"x"},{},async()=>{called=true;return Response.json({id:"1"});}),/NOT_CONFIGURED/);
 assert.equal(called,false);
});

test("direct owner consent does NOT grant scheduled approval or bypass global STOP",async()=>{
 const f=fixture();try {
   f.add(1);
   const allowed=await setDirectPublishConsent(f.db,id(1),1,true,"owner@example.test");
   assert.equal(allowed.direct_publish_consent,1);
   assert.equal(f.post(1).approval_status,"UNREVIEWED");
   assert.equal(f.post(1).direct_publish_consent,1);
   const calls=[];
   await setPublisherEnabled(f.db,true,"owner@example.test");
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)})).published,0);
   assert.equal(calls.length,0);
   const withdrawn=await setDirectPublishConsent(f.db,id(1),2,false,"owner@example.test");
   assert.equal(withdrawn.direct_publish_consent,0);
   assert.equal(f.post(1).direct_consent_by,null);
 }finally{f.close();}
});
test("STOP toggled after SQL claim but before Meta call releases unsubmitted claim",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");
   await setPublisherEnabled(f.db,true,"owner");
   const original=f.db.prepare.bind(f.db);
   f.db.prepare=(sql)=>{
     const statement=original(sql);
     if(!sql.includes("INSERT OR IGNORE INTO facebook_image_publish_attempts"))return statement;
     return {bind(...a){const bound=statement.bind(...a);return {
       async first(){const result=await bound.first();
         f.sqlite.prepare("UPDATE facebook_image_publisher_settings SET enabled=0 WHERE id=1").run();
         return result;}
     };}};
   };
   const calls=[],result=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(result.published,0);assert.equal(calls.length,0);
   assert.equal(f.attempt(1),undefined);
   assert.equal(f.post(1).status,"scheduled");
 }finally{f.close();}
});

test("legacy Notion APPROVED without admin provenance cannot trigger Meta POST",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"admin");
   f.sqlite.prepare("UPDATE facebook_image_posts SET approved_at=NULL,approved_by=NULL WHERE id=?").run(id(1));
   const calls=[];
   const result=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:fakeMeta(calls)});
   assert.equal(result.claimed,0);assert.equal(calls.length,0);
 }finally{f.close();}
});

const safeBindings={...bindings,FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED:"true",
 BUCKET:{head:async()=>({httpMetadata:{contentType:"image/jpeg"}})}};

test("safe retry V2: explicit Graph throttle retries once after backoff, still one canonical claim",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   const calls=[];let first=true;
   const provider=async(...args)=>{
     calls.push(args);
     if(first){first=false;return Response.json({error:{code:4,message:"App throttled"}},{status:429});}
     return Response.json({id:"99887766554433",post_id:"123456789012345_99887766554433"});
   };
   const denied=await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider});
   assert.equal(denied.retryable,1);
   assert.equal(f.attempt(1).outcome_kind,"PROVEN_REJECTED");
   assert.equal(f.attempt(1).retry_count,0);
   assert.equal(f.attempt(1).retry_not_before,"2030-02-10T12:01:00.000Z");
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider})).claimed,0);
   assert.equal(calls.length,1);
   const recovered=await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,
     now:new Date("2030-02-10T12:01:01.000Z"),fetcher:provider});
   assert.equal(recovered.published,1);
   assert.equal(f.attempt(1).retry_count,1);
   assert.equal(f.attempt(1).state,"PUBLISHED");
   assert.equal(f.post(1).status,"published");
   assert.equal(calls.length,2);
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,
     now:new Date("2030-02-10T12:02:00.000Z"),fetcher:provider})).claimed,0);
 }finally{f.close();}
});

test("safe retry V2: missing R2 object never claims or contacts Meta",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   const failBindings={...safeBindings,BUCKET:{head:async()=>null}};
   const result=await runFacebookImagePublishSweep({db:f.db,bindings:failBindings,now,
     fetcher:async()=>{throw Error("Meta must not be called");}});
   assert.equal(result.preflightSkipped,1);
   assert.equal(result.claimed,0);
   assert.equal(f.attempt(1),undefined);
 }finally{f.close();}
});

test("safe retry V2: timeout and unverified Graph errors are never auto retried",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");f.add(2,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   const seen=[];
   const provider=async url=>{
     seen.push(url);
     if(seen.length===1)throw Error("timeout");
     return Response.json({error:{code:1}},{status:429});
   };
   const first=await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider});
   assert.equal(first.uncertain,2);
   assert.equal(f.attempt(1).outcome_kind,"AMBIGUOUS");
   assert.equal(f.attempt(2).outcome_kind,"AMBIGUOUS");
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,
     now:new Date("2030-02-10T13:00:00.000Z"),fetcher:provider})).claimed,0);
   assert.equal(seen.length,2);
 }finally{f.close();}
});

test("safe retry V2: missing additive migration fails closed before Meta POST",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   f.sqlite.exec("DROP INDEX facebook_image_publish_retry_idx");
   // Explicitly simulate missing column on an old schema by inspecting a
   // fresh fixture built without the opt-in migration.
   const sqlite=new DatabaseSync(":memory:");
   try{
     sqlite.exec(migration128);sqlite.exec(migration129);
     const db={prepare(sql){return {all(){return {results:sqlite.prepare(sql).all()}}}}};
     await assert.rejects(()=>runFacebookImagePublishSweep({db,bindings:safeBindings,now,
       fetcher:async()=>{throw Error("Meta must not be called");}}));
   }finally{sqlite.close();}
 }finally{f.close();}
});

test("safe retry V2: HTTP 500 and malformed success never trigger another POST",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");f.add(2,"APPROVED");
   await setPublisherEnabled(f.db,true,"owner");
   let calls=0;
   const provider=async()=>{
     calls++;
     return calls===1 ? Response.json({error:{code:1}},{status:500})
       :Response.json({success:true},{status:200});
   };
   const first=await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider});
   assert.equal(first.uncertain,2);
   assert.equal(f.attempt(1).outcome_kind,"AMBIGUOUS");
   assert.equal(f.attempt(2).outcome_kind,"AMBIGUOUS");
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,
     now:new Date("2030-02-11T12:00:00.000Z"),fetcher:provider})).claimed,0);
   assert.equal(calls,2);
 }finally{f.close();}
});
test("safe retry V2: global STOP keeps a proven rejection pending until re-enabled",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   let calls=0;
   const provider=async()=>{
     calls++;
     return calls===1?Response.json({error:{code:4}},{status:429})
       :Response.json({id:"99887766554433"});
   };
   await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider});
   assert.equal(f.attempt(1).outcome_kind,"PROVEN_REJECTED");
   await setPublisherEnabled(f.db,false,"owner");
   const later=new Date("2030-02-10T12:10:00.000Z");
   assert.equal((await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,
     now:later,fetcher:provider})).claimed,0);
   assert.equal(calls,1);
   await setPublisherEnabled(f.db,true,"owner");
   const result=await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now:later,fetcher:provider});
   assert.equal(result.published,1);
   assert.equal(calls,2);
 }finally{f.close();}
});
test("safe retry V2: simultaneous scheduler replays share one durable claim",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   let calls=0;
   const provider=async()=>{
     calls++;return calls===1?Response.json({error:{code:4}},{status:429})
       :Response.json({id:"99887766554433"});
   };
   await runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,fetcher:provider});
   const at=new Date("2030-02-10T12:01:01.000Z");
   const result=await Promise.all([runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now:at,fetcher:provider}),
     runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now:at,fetcher:provider})]);
   assert.equal(result.reduce((sum,v)=>sum+v.published,0),1);
   assert.equal(calls,2);
   assert.equal(f.attempt(1).state,"PUBLISHED");
 }finally{f.close();}
});
test("safe retry V2: missing 0135 audit trigger fails closed before any Meta POST",async()=>{
 const f=fixture();try{
   f.add(1,"APPROVED");await setPublisherEnabled(f.db,true,"owner");
   f.sqlite.exec("DROP TRIGGER facebook_image_retry_supersede_post_update");
   let calls=0;
   await assert.rejects(()=>runFacebookImagePublishSweep({db:f.db,bindings:safeBindings,now,
     fetcher:async()=>{calls++;return Response.json({id:"99887766554433"});}}),
     /FACEBOOK_SAFE_RETRY_SCHEMA_INVALID/);
   assert.equal(calls,0);
   assert.equal(f.attempt(1),undefined);
 }finally{f.close();}
});

test("Gallery stages ordered unpublished photos and creates one feed post",async()=>{
 const calls=[],keys=["facebook-images/2030/abc.jpg","facebook-images/2030/def.png"];
 const remote=await publishGalleryToMeta(keys,"Spoločný popis",bindings,async(url,options)=>{
   calls.push({url,body:new URLSearchParams(options.body)});
   return Response.json({id:calls.length===3?"123456789012345_12345":String(100+calls.length)});
 });
 assert.equal(remote,"123456789012345_12345");
 assert.equal(calls.length,3);
 assert.equal(calls[0].body.get("published"),"false");
 assert.equal(calls[1].body.get("url"),"https://psipedia.sk/media/"+keys[1]);
 assert.match(calls[2].url,/\/feed$/);
 assert.equal(calls[2].body.get("message"),"Spoločný popis");
 assert.deepEqual(JSON.parse(calls[2].body.get("attached_media[0]")),{media_fbid:"101"});
 assert.deepEqual(JSON.parse(calls[2].body.get("attached_media[1]")),{media_fbid:"102"});
});
test("Gallery staging failure never submits the feed",async()=>{
 let calls=0;
 await assert.rejects(publishGalleryToMeta(["facebook-images/2030/abc.jpg","facebook-images/2030/def.png"],"x",bindings,async()=>{
   calls++;return calls===1?Response.json({id:"101"}):new Response("",{status:429});
 }),/META_HTTP_429/);
 assert.equal(calls,2);
});

test("Scheduled gallery is claimed once and published as one feed post",async()=>{
 const f=fixture();
 try{
   f.sqlite.exec("ALTER TABLE facebook_image_posts ADD COLUMN gallery_keys_json TEXT NOT NULL DEFAULT '[]'");
   f.add(1,"APPROVED");
   const cover=f.post(1).image_key,second="facebook-images/2030/def.png";
   f.sqlite.prepare("UPDATE facebook_image_posts SET gallery_keys_json=? WHERE id=?").run(JSON.stringify([cover,second]),id(1));
   await setPublisherEnabled(f.db,true,"admin");
   const calls=[];
   const galleryBindings={...bindings,BUCKET:{head:async()=>({httpMetadata:{contentType:"image/png"}})}};
   const fetcher=async(url,options)=>{calls.push(url);return Response.json({id:calls.length===3?"123456789012345_12345":String(100+calls.length)});};
   const result=await runFacebookImagePublishSweep({db:f.db,bindings:galleryBindings,now,fetcher});
   assert.equal(result.published,1);
   assert.equal(calls.length,3);
   assert.equal(f.post(1).facebook_post_id,"123456789012345_12345");
   await runFacebookImagePublishSweep({db:f.db,bindings:galleryBindings,now,fetcher});
   assert.equal(calls.length,3);
 }finally{f.close();}
});

test("linked article requires exact live public page, survives dropped FK, and does not change ordinary posts",async()=>{
 const f=fixture();try{
   f.sqlite.exec("CREATE TABLE managed_articles(id INTEGER PRIMARY KEY,status TEXT,published_at TEXT,slug TEXT,portal_section TEXT)");
   f.sqlite.exec(readFileSync(new URL("../drizzle/0144_facebook_articles_shared_calendar.sql",import.meta.url),"utf8"));
   f.add(1,"APPROVED");
   f.add(2,"APPROVED");
   f.add(3,"APPROVED");
   f.add(4,"APPROVED");
   f.sqlite.exec(`INSERT INTO managed_articles(id,status,published_at,slug,portal_section) VALUES
     (10,'scheduled','2030-02-10T11:54:00.000Z','article-one','novinky'),
     (20,'draft',NULL,'article-two','clanky'), (30,'published','2030-02-10T11:54:00.000Z','article-three','clanky')`);
   const link=(n,article,href)=>f.sqlite.prepare("UPDATE facebook_image_posts SET article_id=?,caption=? WHERE id=?")
     .run(article,"Text "+href,id(n));
   const url="https://psipedia.sk/novinky/article-one";
   link(1,10,url);link(2,20,"https://psipedia.sk/clanky/article-two");
   f.sqlite.exec(readFileSync(new URL("../drizzle/0194_facebook_article_publication_dependency.sql",import.meta.url),"utf8"));
   link(3,30,"https://psipedia.sk/clanky/article-three");
   assert.equal(f.post(3).article_publication_required,1);
   f.sqlite.exec("DELETE FROM managed_articles WHERE id=30");
   assert.equal(f.post(3).article_id,null);
   assert.equal(f.post(3).article_publication_required,1);
   await setPublisherEnabled(f.db,true,"admin");
   const meta=[], reads=[];
   const success=fakeMeta(meta);
   let payload='<main data-public-managed-article="99"></main>', status=200;
   const fetcher=async(href,options)=>{
     if(options.method==="POST")return success(href,options);
     reads.push(href);assert.equal(href,url);assert.equal(options.redirect,"manual");
     return new Response(payload,{status,headers:{"content-type":"text/html"}});
   };
   const sweep=()=>runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher});
   assert.equal((await sweep()).published,1); // unlinked normal post only
   assert.equal(meta.length,1);
   assert.equal(f.attempt(1),undefined);
   status=404;assert.equal((await sweep()).published,0);
   status=200;payload='<main data-public-managed-article="10"></main>';
   assert.equal((await sweep()).published,1);
   assert.equal(meta.length,2);
   assert.equal(new URLSearchParams(meta[1].body).get("caption"),"Text "+url);
   assert.equal((await sweep()).published,0);
   assert.equal(f.attempt(2),undefined);
   assert.equal(f.attempt(3),undefined);
   assert.deepEqual(reads,[url,url,url]);
 }finally{f.close();}
});

test("global STOP after live article check prevents an external send",async()=>{
 const f=fixture();try{
   f.sqlite.exec("CREATE TABLE managed_articles(id INTEGER PRIMARY KEY,status TEXT,published_at TEXT,slug TEXT,portal_section TEXT)");
   f.sqlite.exec(readFileSync(new URL("../drizzle/0144_facebook_articles_shared_calendar.sql",import.meta.url),"utf8"));
   f.sqlite.exec(readFileSync(new URL("../drizzle/0194_facebook_article_publication_dependency.sql",import.meta.url),"utf8"));
   f.add(1,"APPROVED");
   f.sqlite.exec("INSERT INTO managed_articles(id,status,published_at,slug,portal_section) VALUES (10,'published','2030-02-10T11:54:00.000Z','article-one','novinky')");
   f.sqlite.prepare("UPDATE facebook_image_posts SET article_id=10,caption=? WHERE id=?").run("https://psipedia.sk/novinky/article-one",id(1));
   await setPublisherEnabled(f.db,true,"admin");
   const result=await runFacebookImagePublishSweep({db:f.db,bindings,now,fetcher:async(_url,options)=>{
     assert.equal(options.method,"GET");
     await setPublisherEnabled(f.db,false,"admin");
     return new Response('<main data-public-managed-article="10"></main>',{headers:{"content-type":"text/html"}});
   }});
   assert.equal(result.published,0);assert.equal(f.attempt(1),undefined);
 }finally{f.close();}
});

test("0194 production rollout pins one SQL file, requires owner dispatch, and refuses live sends",async()=>{
 const {createHash}=await import("node:crypto");
 const sql=readFileSync(new URL("../drizzle/0194_facebook_article_publication_dependency.sql",import.meta.url));
 const script=readFileSync(new URL("../scripts/production-d1-facebook-dependency-0194.mjs",import.meta.url),"utf8");
 const workflow=readFileSync(new URL("../.github/workflows/production-d1-facebook-dependency-0194.yml",import.meta.url),"utf8");
 assert.ok(script.includes(createHash("sha256").update(sql).digest("hex")));
 assert.match(script,/before\.stopped&&before\.inFlight===0/);
 assert.match(script,/fresh\.stopped&&fresh\.inFlight===0/);
 assert.match(script,/"time-travel","info"/);
 assert.match(script,/--file",FILE/);
 assert.doesNotMatch(script,/migrations","apply"|setPublisherEnabled|\bDROP TABLE\b/);
 assert.match(workflow,/workflow_dispatch:/);
 assert.match(workflow,/environment: production/);
 assert.match(workflow,/test "\$GITHUB_REF" = refs\/heads\/main/);
 assert.match(workflow,/git rev-parse origin\/main/);
});
