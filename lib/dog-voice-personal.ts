import type { VocalEvent } from "./dog-voice-lab.ts";
export const contexts = ["Hra","Čakanie na jedlo","Odchod von","Návšteva","Samota","Kontakt s iným psom","Pýtanie pozornosti","Reakcia na zvuk","Hra s človekom","Hra so zvieraťom","Hra s hračkou","Odpočinok","Kúpanie"];
export type Example = {dog:string; clip:string; kind:string; vector:number[]; label:number;signature?:number[];body?:string[]};
export function example(event:VocalEvent, pulses:number, mixed:boolean) {
  const a=event.acoustic;
  if (mixed || !a || event.vocal==="dog" || event.score<.5 || !(a.dominantHz>0)) return;
  const vector=[Math.log2(a.dominantHz),a.roughness*3,Math.min(1,a.tonality*8),
    Math.log1p(event.end-event.start), Math.log1p(pulses)];
  return vector.every(Number.isFinite)?vector:undefined;
}
export function readExamples(raw:string|null):Example[] {
  try {
    const value=JSON.parse(raw??"[]");
    return Array.isArray(value)?value.filter(x=>x && typeof x.dog==="string" && x.dog.length<=32 &&
      typeof x.clip==="string" && typeof x.kind==="string" && Array.isArray(x.vector) &&
      (x.body===undefined || (Array.isArray(x.body) && x.body.length<=bodyKeys.length && x.body.every((k:unknown)=>typeof k==="string" && bodyKeys.includes(k)))) &&
      (x.signature===undefined || validSignature(x.signature)) && x.vector.length===5 && x.vector.every(Number.isFinite) &&
      Number.isInteger(x.label) && contexts[x.label]).slice(-300):[];
  } catch {return []}
}
// Leave the current file out. Each other source contributes at most one neighbour.
export function matchExample(all:Example[], dog:string, clip:string, kind:string, vector:number[]) {
  const sources=new Set<string>();
  const near=all.filter(x=>x.dog===dog && x.clip!==clip && x.kind===kind)
    .map(x=>({...x,distance:Math.hypot(...x.vector.map((v,i)=>v-vector[i]))}))
    .sort((a,b)=>a.distance-b.distance).filter(x=>{
      if(x.distance>.85 || sources.has(x.clip)) return false;
      sources.add(x.clip);
      return true;
    }).slice(0,5);
  if(near.length<3) return;
  const tally=contexts.map((label,i)=>({label,n:near.filter(x=>x.label===i).length})).sort((a,b)=>b.n-a.n);
  if(tally[0].n>=3 && tally[0].n/near.length>=.75) return {...tally[0],total:near.length};
}

// Compare like-for-like sound types. Three distinct recordings per enrolled dog,
// never the query recording. The runner-up must be clearly farther away.
export function voiceMatch(all:Example[],clip:string,kind:string,query?:number[]){
  if (!query || !validSignature(query) || kind==="dog")return;
  const profiles=new Map<string,Map<string,number>>();
  for(const x of all){
    if(x.clip===clip || x.kind!==kind || !x.signature || !validSignature(x.signature))continue;
    const id=x.dog.trim().toLocaleLowerCase("sk");
    if(!id)continue;
    const samples=profiles.get(id)??new Map<string,number>();
    const distance=Math.hypot(...x.signature.map((v,i)=>v-query[i]));
    samples.set(x.clip,Math.min(distance,samples.get(x.clip)??Infinity));
    profiles.set(id,samples);
  }
  if(profiles.size<2 || [...profiles.values()].some(xs=>xs.size<3))return;
  const ranked=[...profiles].map(([id,xs])=>{
    const sorted=[...xs.values()].sort((a,b)=>a-b);
    return {id,d:(sorted[0]+sorted[1]+sorted[2])/3,third:sorted[2]};
  }).sort((a,b)=>a.d-b.d);
  const [first,second]=ranked;
  if(first.third>.64 || first.d>.52 || first.d+.09>=second.d || first.d>=second.d*.8)return;
  return all.find(x=>x.dog.trim().toLocaleLowerCase("sk")===first.id)?.dog;
}
function validSignature(x:unknown):x is number[]{
  return Array.isArray(x) && x.length===48 && x.every(Number.isFinite) &&
    Math.abs(Math.hypot(...x)-1)<.01;
}

export function signatureFromSpectrum(values:number[]|null){
  if(!values || values.length!==48)return;
  const mean=values.reduce((sum,v,i)=>sum+(i%2?0:v),0)/24;
  const centered=values.map((v,i)=>i%2?v*.5:v-mean);
  const norm=Math.hypot(...centered);
  if(norm<.001 || !Number.isFinite(norm))return;
  return centered.map(v=>Number((v/norm).toFixed(5)));
}

// Cross-check confirmed labels only. Remove the entire source recording,
// optionally also the entire dog's profile, before finding neighbours.
export function checkExamples(all: Example[],dog:string,kind:string,otherDogs=false){
  const tested=new Set<string>();
  let correct=0,wrong=0;
  const pool=otherDogs?all.filter(x=>x.dog!==dog).map(x=>({...x,dog})):all;
  for(const sample of all){
    if(sample.dog!==dog || sample.kind!==kind || tested.has(sample.clip))continue;
    tested.add(sample.clip);
    const match=matchExample(pool,dog,sample.clip,kind,sample.vector);
    if(!match)continue;
    if(match.label===contexts[sample.label])correct++;
    else wrong++;
  }
  return {correct,wrong,unknown:tested.size-correct-wrong};
}

const bodyKeys=["turn","head","pause","stance","bow","ears","blink","eyes","jaw","tail","balance","approach","front","hind","pace","lips","lids"];
export function bodyPattern(keys:string[]){
  return bodyKeys.filter(k=>keys.includes(k));
}
export function matchBody(all:Example[],dog:string,clip:string,kind:string,keys:string[]){
  const wanted=bodyPattern(keys);
  if(!dog || !wanted.length)return;
  const labels=new Map<string,number>();
  for(const x of all){
    if(x.dog===dog && x.clip!==clip && x.kind===kind && wanted.every(k=>x.body?.includes(k)))
      labels.set(x.clip,x.label);
  }
  if(labels.size<3)return;
  const best=contexts.map((label,i)=>({label,n:[...labels.values()].filter(v=>v===i).length})).sort((a,b)=>b.n-a.n)[0];
  if(best.n>=3 && best.n>=.75*labels.size)return {...best,total:labels.size};
}
