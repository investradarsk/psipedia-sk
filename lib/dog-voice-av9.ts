import { av9 } from "./dog-voice-av9-weights.ts";
import { canineSpectrum } from "./dog-voice-spectrum.ts";
import { prepareDogAudioWindow, vocalNames, type SoundWindow } from "./dog-voice-lab.ts";

const labels=["Vrčanie","Kňučanie","Dychčanie","Iný zvuk"];
export function rankSound(features:number[]|null){
  if(!features || features.length!==48 || !features.every(Number.isFinite))return;
  const scores=av9.weights.map((row,i)=>row.reduce((s,w,k)=>s+w*features[k],av9.bias[i]));
  if(!scores.every(Number.isFinite))return;
  const [first,second]=scores.map((score,id)=>({score,id})).sort((a,b)=>b.score-a.score);
  return {id:first.id,margin:first.score-second.score};
}

type Vote={id:number; margin:number}|undefined;
// Chosen by grouped cross-validation in scripts/train-dog-av9.py.
// This is a logit gap and must not be shown as an intent probability.
export const growlMargin=1.25;
type Segment={start:number;end:number;label:string;count:number;primary:string[]};
// Overlapping windows are correlated. A stable run is a review candidate only.
export function groupVotes(votes:readonly Vote[],windows:readonly SoundWindow[]){
  const segments:Segment[]=[];
  for(let i=0;i<votes.length;){
    const vote=votes[i];
    const minimum=vote?.id===0?growlMargin:.5;
    if(!vote || vote.id===3 || !(vote.margin>=minimum)){i++;continue}
    const begin=i;
    while(votes[i]?.id===vote.id && votes[i]!.margin>=minimum)i++;
    if(i-begin<2)continue;
    const start=begin*.4875,end=(i-1)*.4875+.975;
    const overlap=windows.filter(w=>w.start<end && w.end>start);
    if(overlap.some(w=>w.background?.length))continue;
    const primary=[...new Set(overlap.flatMap(w=>w.vocal?[w.uncertainWhimper?"neisté kňučanie":vocalNames[w.vocal]]:[]))];
    segments.push({start,end,label:labels[vote.id],count:i-begin,primary});
  }
  return segments;
}
export async function inspectSounds(audio:Float32Array,windows:readonly SoundWindow[],signal:AbortSignal){
  const votes:Vote[]=[];
  for(let i=0;i+15600<=audio.length;i+=7800){
    if(signal.aborted)throw new DOMException("Cancelled","AbortError");
    const {clean}=prepareDogAudioWindow(audio.subarray(i,i+15600));
    votes.push(rankSound(canineSpectrum(clean)));
    if(votes.length%16===0)await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  return {segments:groupVotes(votes,windows),measured:votes.filter(Boolean).length,total:votes.length};
}
