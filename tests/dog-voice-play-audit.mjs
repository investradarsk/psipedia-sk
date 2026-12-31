// Reviewed WAVs are ephemeral CI inputs. Only aggregate counts go to logs.
import {chromium} from "playwright";
import {createServer} from "vite";
import {readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
const root=process.env.PLAY_TEST_DIRECTORY;
const server=await createServer({configFile:"tests/fixtures/dog-voice-lab/vite.config.mjs",server:{host:"127.0.0.1"}});
let browser;
try{
  await server.listen();
  browser=await chromium.launch({args:["--no-sandbox"]});
  const page=await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]+"tests/fixtures/dog-voice-lab/index.html");
  await page.evaluate(async()=>{
    const api=await import("/lib/dog-voice-analysis-client.ts");
    const {bandLimitDogAudio}=await import("/lib/dog-voice-lab.ts");
    const classifier=await api.createVoiceClassifier();
    window.audit=(payload,cases)=>{
      const audio=new Float32Array(Uint8Array.from(atob(payload),c=>c.charCodeAt(0)).buffer);
      const filtered=bandLimitDogAudio(audio);
      return cases.map(([label,i])=>{
        const {baseline,detected,uncertainWhimper}=api.classifyCallWindow(audio,i,
          x=>classifier.classify(x,16000)[0]?.classifications[0]?.categories??[],()=>filtered);
        return [label,baseline.vocal,detected.vocal,uncertainWhimper];
      });
    };
  });
  const stats={};
  for(const name of readdirSync(root).filter(n=>n.endsWith(".json"))){
    const cases=JSON.parse(readFileSync(join(root,name),"utf8"));
    const data=readFileSync(join(root,name.replace(".json",".pcm"))).toString("base64");
    for(const [label,old,current,uncertain] of await page.evaluate(([pcm,c])=>window.audit(pcm,c),[data,cases])){
      if(old && old!=="dog")assert.equal(current,old);
      const counts=stats[label]??={};
      const pair=String(old)+" -> "+String(current)+(uncertain?" uncertain":"");
      counts[pair]=(counts[pair]??0)+1;
    }
  }
  console.log("Paired audio results",JSON.stringify(stats));
  assert.ok(stats["dog growl"] && stats["dog whine"] && stats["noise only"]);
}finally{await browser?.close();await server.close()}
