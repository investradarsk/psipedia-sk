import {competingSounds} from "./dog-communication-sound.ts";
import {vocalFromScores, type SoundScore, type Vocal} from "./dog-voice-lab.ts";

type Result={vocal:Vocal|null;score:number};
function hint(scores:SoundScore[],minimum=.1){
  const value=(label:string)=>Math.max(0,...scores.filter(s=>s.categoryName.toLowerCase()===label &&
    Number.isFinite(s.score) && s.score<=1).map(s=>s.score));
  const growl=value("growling"),whimper=value("whimper (dog)");
  const other=Math.max(value("bark"),value("howl"),value("bow-wow"),value("yip"));
  if(value("dog")<.18 || competingSounds(scores).length ||
     Math.max(growl,whimper)<minimum || Math.max(growl,whimper)<2*Math.max(other,Math.min(growl,whimper)))return;
  return growl>whimper?"growl":"whimper";
}

// Overlapping views are correlated. Never combine scores as independent votes.
// A retry cannot invent a dog in silence or overwrite a specific accepted sound.
export function checkSoftCall(current:Result,original:SoundScore[],shifted:()=>SoundScore[]){
  if(current.vocal!==null && current.vocal!=="dog")return current;
  const kind=hint(original) ?? (current.vocal==="dog" && hint(original,.035)==="growl"?"growl":undefined);
  if(!kind)return current;
  const second=shifted();
  if(hint(second)!==kind)return current;
  const match=vocalFromScores(second);
  if(match.vocal!==kind || match.score<.35)return current;
  return {vocal:kind,score:match.score};
}

export function supportedWhimper(scores:SoundScore[]){
  const second=vocalFromScores(scores);
  return second.vocal==="whimper" && second.score>=.35 && !competingSounds(scores).length;
}
