import type { VocalEvent } from "./dog-voice-lab.ts";
export const contexts = ["Hra","Čakanie na jedlo","Odchod von","Návšteva","Samota","Kontakt s iným psom","Pýtanie pozornosti"];
export type Example = {dog:string; clip:string; kind:string; vector:number[]; label:number};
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
      x.vector.length===5 && x.vector.every(Number.isFinite) &&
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
