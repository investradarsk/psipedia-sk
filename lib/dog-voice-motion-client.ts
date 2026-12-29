import { seekVideo } from "./dog-voice-analysis-client";
import type { BodyFrame } from "./dog-voice-body-client";
import { motionScores, motionVector, type Wrists } from "./dog-voice-motion";

const root="/models/dog-lab/";
export async function estimateMotion(frames:BodyFrame[], signal:AbortSignal, wrists?:Wrists[]){
  const name=wrists?"interaction":"behavior";
  const response=await fetch(root+"motion/"+name+"-v3.bin",{signal});
  if(!response.ok || !response.body) throw Error("Missing model");
  const stream=response.body.pipeThrough(new DecompressionStream("gzip"));
  const model=await new Response(stream).json();
  signal.throwIfAborted();
  const [first,second]=motionScores(model,motionVector(frames,wrists));
  // Exploratory display threshold, not a calibrated probability.
  return first.score>=.5 && first.score-second.score>=.15 ? first.label : null;
}

function people(frame:BodyFrame){
  return frame.scene?.filter(s=>s.kind==="person" && s.score>=.55) ?? [];
}
export async function observeWrists(frames:BodyFrame[],url:string,signal:AbortSignal){
  if(frames.some(f=>people(f).length!==1)) return null;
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
    const result:Wrists[]=[];
    for(const frame of frames){
      signal.throwIfAborted();
      await seekVideo(video,frame.at,signal);
      const detected=pose.detect(video);
      try{
        if(detected.landmarks.length!==1) return null;
        const wrist=(id:number):[number,number]=>{
          const p=detected.landmarks[0][id];
          return p && p.visibility>=.6 && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1
            ? [p.x,p.y] : [NaN,NaN];
        };
        result.push([wrist(15),wrist(16)]);
      } finally { detected.close(); }
    }
    const complete=[0,1].map(w=>result.every(pair=>pair[w].every(Number.isFinite)));
    if (!complete.some(Boolean)) return null;
    // Do not let a briefly visible second wrist win the nearest-hand vote.
    for(const pair of result) for(const w of [0,1]) if(!complete[w]) pair[w]=[NaN,NaN];
    return result;
  } finally {
    video.removeAttribute("src");
    video.load();
    pose.close();
  }
}
