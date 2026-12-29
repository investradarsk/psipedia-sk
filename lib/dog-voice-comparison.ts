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
