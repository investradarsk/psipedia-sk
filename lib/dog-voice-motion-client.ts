import { seekVideo } from "./dog-voice-analysis-client";
import type { BodyFrame } from "./dog-voice-body-client";
import { motionScores, motionVector, motionSegments, type MotionReport, type Wrists } from "./dog-voice-motion";

const root="/models/dog-lab/";
async function loadModel(name:"behavior"|"interaction", signal:AbortSignal){
  const response=await fetch(root+"motion/"+name+"-v3.bin",{signal});
  if(!response.ok || !response.body) throw Error("Missing model");
  const stream=response.body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

export async function estimateMotion(frames:BodyFrame[], signal:AbortSignal, wrists?:Wrists[],
  modelPromise=loadModel(wrists?"interaction":"behavior",signal)){
  const model=await modelPromise;
  signal.throwIfAborted();
  const [first,second]=motionScores(model,motionVector(frames,wrists));
  // Exploratory display threshold, not a calibrated probability.
  return first.score>=.5 && first.score-second.score>=.15 ? first.label : null;
}

function people(frame:BodyFrame){
  return frame.scene?.filter(s=>s.kind==="person" && s.score>=.55) ?? [];
}
async function captureWrists(frames:BodyFrame[],url:string,signal:AbortSignal){
  const samples = new Map<number,Wrists>();
  const {FilesetResolver,PoseLandmarker}=await import("@mediapipe/tasks-vision");
  const vision=await FilesetResolver.forVisionTasks(root+"runtime/vision");
  signal.throwIfAborted();
  const pose=await PoseLandmarker.createFromOptions(vision,{
    baseOptions:{modelAssetPath:root+"motion/pose-v1.task",delegate:"CPU"},
    runningMode:"IMAGE",numPoses:2,
  });
  const video=document.createElement("video");
  try{
    signal.throwIfAborted();
    video.muted=true;
    video.playsInline=true;
    video.preload="auto";
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>finish(false),12000);
      const abort=()=>finish(false);
      function finish(ok:boolean){
        clearTimeout(timer);
        video.onloadeddata=null;
        video.onerror=null;
        signal.removeEventListener("abort",abort);
        if(ok) resolve(); else reject(Error("Video unavailable"));
      }
      video.onloadeddata=()=>finish(true);
      video.onerror=abort;
      signal.addEventListener("abort",abort,{once:true});
      video.src=url;
      video.load();
    });

    for(const frame of frames){
      signal.throwIfAborted();
      await seekVideo(video,frame.at,signal);
      const detected=pose.detect(video);
      try{
        if(detected.landmarks.length!==1) continue;
        const wrist=(id:number):[number,number]=>{
          const p=detected.landmarks[0][id];
          return p && p.visibility>=.6 && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1
            ? [p.x,p.y] : [NaN,NaN];
        };
        samples.set(frame.at,[wrist(15),wrist(16)]);
      } finally { detected.close(); }
    }
    return samples;
  } finally {
    video.removeAttribute("src");
    video.load();
    pose.close();
  }
}

function completeWrists(frames:BodyFrame[], samples:Map<number,Wrists>){
  const result:Wrists[]=[];
  for(const frame of frames){
    const pair=samples.get(frame.at);
    if(!pair) return null;
    result.push([pair[0],pair[1]]);
  }
  const complete=[0,1].map(w=>result.every(pair=>pair[w].every(Number.isFinite)));
  if (!complete.some(Boolean)) return null;
  for(const pair of result) for(const w of [0,1]) if(!complete[w]) pair[w]=[NaN,NaN];
  return result;
}

export async function observeWrists(frames:BodyFrame[],url:string,signal:AbortSignal){
  if(frames.some(f=>people(f).length!==1)) return null;
  return completeWrists(frames,await captureWrists(frames,url,signal));
}

// One set of models per clip. Keep completed activity windows when pose
// inference is unavailable, cancelled by the time budget or fails to load.
export async function analyzeMotion(frames:BodyFrame[],offset:number,url:string,outer:AbortSignal,
  onContact:()=>void):Promise<MotionReport>{
  const segments=motionSegments(frames,offset);
  const report:MotionReport={failed:false,windows:segments.map(s=>({
    start:s[0].at,end:s[s.length-1].at,track:s[0].dogs[0].trackId!,activity:null,contact:null,
  }))};
  if(!segments.length) return report;
  const controller=new AbortController();
  const signal=controller.signal;
  const abort=()=>controller.abort();
  outer.throwIfAborted();
  outer.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,20000);
  async function infer(){
    try{
      const model=loadModel("behavior",signal);
      for(const [i,s] of segments.entries())
        report.windows[i].activity=await estimateMotion(s,signal,undefined,model);
    } catch { report.failed=true; }
    signal.throwIfAborted();
    const eligible=segments.map((s,i)=>({s,i})).filter(({s})=>s.every(f=>people(f).length===1));
    if(!eligible.length) return;
    onContact();
    const samples=await captureWrists([...new Set(eligible.flatMap(({s})=>s))],url,signal);
    signal.throwIfAborted();
    let model:Promise<unknown>|undefined;
    for(const {s,i} of eligible){
      const wrists=completeWrists(s,samples);
      if(!wrists) continue;
      model ??= loadModel("interaction",signal);
      report.windows[i].contact=await estimateMotion(s,signal,wrists,model);
    }
  }
  try{
    await Promise.race([infer(),new Promise<void>(resolve=>{
      signal.addEventListener("abort",()=>resolve(),{once:true});
    })]);
  } catch { report.failed=true; }
  finally {
    clearTimeout(timer);
    outer.removeEventListener("abort",abort);
  }
  outer.throwIfAborted();
  return {failed:report.failed||signal.aborted,windows:report.windows.map(w=>({...w}))};
}
