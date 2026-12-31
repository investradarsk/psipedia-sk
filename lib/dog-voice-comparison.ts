import {comparisonWeights} from "./dog-voice-av6-weights.ts";
import * as original from "./dog-voice-esc-weights.ts";

function score(f:number[],w:typeof comparisonWeights){
  const x=f.map((a,i)=>(a-w.mean[i])/w.scale[i]);
  let z=w.intercept[0];
  for(let i=0;i<w.bias.length;i++){
    let h=w.bias[i];
    for(let k=0;k<x.length;k++)h+=x[k]*w.hidden[i*x.length+k];
    z+=Math.tanh(h)*w.output[i];
  }
  return 1/(1+Math.exp(-z));
}
// Diagnostic only. Both networks see the exact same original spectral window.
export function compareSpectrum(f:number[]|null){
  if(f?.length!==48 || !f.every(Number.isFinite))return;
  return {original:score(f,original),candidate:score(f,comparisonWeights)};
}

import {av8} from "./dog-voice-av8-weights.ts";
const names:Record<string,string>={
  "alerting to sounds":"reakcia na zvuk","begging for food":"pýtanie jedla",
  "playing with human":"hra s človekom","playing with other animals":"hra so zvieraťom",
  "playing with toy":"hra s hračkou",rest:"odpočinok","seeking attention":"pýtanie pozornosti",
  "taking shower":"kúpanie",bathroom:"kúpeľňa","indoor (general)":"interiér",
  "near door":"pri dverách","near other animals":"pri zvieratách","near window":"pri okne",
  "on grass":"na tráve",other:"iné prostredie","vehicle interior":"vo vozidle",
};
// Balanced class weights deliberately change label priors. Scores are not
// calibrated probabilities. Never forward a ranking to public captions.
export function compareContext(f:number[]|null){
  if(!f || f.length!==48 || !f.every(Number.isFinite))return;
  function best(model:typeof av8.activity,values:number[]){
    const scores=model.weights.map((row,i)=>row.reduce((sum,w,k)=>sum+w*values[k],model.bias[i]));
    const i=scores.indexOf(Math.max(...scores));
    return names[model.labels[i]];
  }
  return {activity:best(av8.activity,f),environment:best(av8.environment,f)};
}
