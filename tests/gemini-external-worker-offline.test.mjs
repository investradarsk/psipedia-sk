import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {executeDirectWorker} from "../scripts/gemini-direct-agent.mjs";
const keys=[
  ...["veterinari","treneri","kynologicke-kluby","chovatelske-kluby","chovatelske-stanice","salony-a-sluzby","hotely-a-opatrovanie","vencenie","fyzioterapia","dalsie-sluzby"].map(s=>"directory."+s),
  ...["vystavy","preteky","seminare","treningy","stretnutia","dalsie"].map(s=>"events."+s),
  ...["utulky","adopcia","stratene-a-najdene","docasna-opatera","zbierky","dobrovolnictvo"].map(s=>"help."+s)
];
const env={GEMINI_AGENT_PAID_ENABLED:"true",AGENT_GEMINI_ACCESS_KEY:"offline",
  PSIPEDIA_AGENT_CALLBACK_SECRET:"offline-test",PSIPEDIA_AGENT_CALLBACK_URL:"https://psipedia.sk/api/internal/gemini-agent/callback",
  AGENT_JOB_ID:"7",AGENT_MAX_NEW_CONCEPTS:"1",AGENT_CATEGORY_PROMPT:"Testovací prompt"};
const reply=body=>({ok:true,json:async()=>body});
for(const key of keys)test("direct worker: "+key,async()=>{
  const requests=[];
  const ok=await executeDirectWorker({...env,AGENT_STABLE_KEY:key},async(url,options)=>{
    requests.push(url);
    const body=JSON.parse(options.body);
    if(url.startsWith("https://psipedia.sk/")){
      assert.equal(options.headers["X-Psipedia-Signature"],"sha256="+createHmac("sha256",env.PSIPEDIA_AGENT_CALLBACK_SECRET).update(options.body).digest("hex"));
      if(url.endsWith("/authorize"))return reply({ok:true,stableKey:key,fields:{name:{type:"string"}},records:[]});
      if(url.endsWith("/create-draft")){assert.equal(body.stable_key,key);return reply({status:"created",id:12});}
      if(url.endsWith("/callback")){assert.equal(body.direct,true);assert.equal(body.concept_count,1);assert.equal(body.status,"SUCCESS");return reply({ok:true});}
    }
    if(url.startsWith("https://generativelanguage.googleapis.com/"))return reply(body.previous_interaction_id?
      {id:"f",status:"requires_action",steps:[{type:"function_call",id:"a",name:"create_draft",arguments:{fields:{name:"Test"}}}]}:
      {id:"r",status:"completed",steps:[{type:"google_search_call"}]});
    throw Error("Unexpected URL");
  });
  assert.equal(ok,true);assert.equal(requests.length,5);
});
test("disabled paid switch makes no provider or create request",async()=>{
  const seen=[];
  const ok=await executeDirectWorker({...env,GEMINI_AGENT_PAID_ENABLED:"false",AGENT_STABLE_KEY:keys[0]},async(url)=>{
    seen.push(url);assert.ok(url.endsWith("/callback"));return reply({ok:true});
  });
  assert.equal(ok,false);assert.equal(seen.length,1);
});
