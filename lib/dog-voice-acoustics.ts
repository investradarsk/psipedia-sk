import { acousticFeatures, type SoundWindow, type VocalEvent } from "./dog-voice-lab.ts";
import { acousticSummary, periodicHz, type AudioTrace } from "./dog-communication-sound.ts";

/** All measurements describe the original local mono recording, not an isolated dog. */
const sampleRate = 16000;
const envelopeStep = .01;
const envelopeSize = 160;
const minimumFloor = -100;
const peakThreshold = .995;
type Envelope = { start:number; end:number; db:number; clipping:number; n:number };
type Pulse = { start:number; end:number; boundary:boolean };
const rounded = (x:number,digits=2) => Number(x.toFixed(digits));

function quantile(values: readonly number[], p: number): number | null {
  const sorted = values.filter(Number.isFinite).sort((a,b)=>a-b);
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  return sorted[Math.floor(i)] + (sorted[Math.ceil(i)]-sorted[Math.floor(i)])*(i-Math.floor(i));
}
const median = (x:readonly number[])=>quantile(x,.5);
function amplitudeEnvelope(samples: Float32Array): Envelope[] {
  const result: Envelope[]=[];
  for(let i=0;i<samples.length;i+=envelopeSize){
    const frame=samples.subarray(i,i+envelopeSize);
    let sum=0,square=0,clipping=0;
    for(const raw of frame){
      const x=Number.isFinite(raw)?raw:0;
      sum+=x; square+=x*x;
      if(Math.abs(x)>=peakThreshold)clipping++;
    }
    const ac=Math.max(0,square/frame.length-(sum/frame.length)**2);
    result.push({start:i/sampleRate,end:(i+frame.length)/sampleRate,
      db:Math.max(minimumFloor,10*Math.log10(Math.max(1e-10,ac))),clipping,n:frame.length});
  }
  return result;
}
function pulseBoundaries(frames: readonly Envelope[],threshold:number,event:VocalEvent):Pulse[]{
  const groups:{start:number;end:number}[]=[];
  for(const frame of frames){
    if(frame.db<threshold)continue;
    const start=Math.max(event.start,frame.start),end=Math.min(event.end,frame.end);
    if(end<=start)continue;
    const previous=groups.at(-1);
    // Bridge short within-call amplitude troughs, not pauses longer than 30 ms.
    if(previous&&start-previous.end<=.030001)previous.end=end;
    else groups.push({start,end});
  }
  return groups.filter(g=>g.end-g.start>=.039999).map(g=>({
    start:rounded(g.start,3),end:rounded(g.end,3),
    boundary:g.start-event.start<envelopeStep+.001||event.end-g.end<envelopeStep+.001,
  }));
}
function range(values:readonly number[], digits=1){
  const lo=quantile(values,.1), mid=median(values), hi=quantile(values,.9);
  return lo===null||mid===null||hi===null?null:{low:rounded(lo,digits),median:rounded(mid,digits),high:rounded(hi,digits)};
}
function gaps(pulses:readonly Pulse[]){
  return pulses.slice(1).map((p,i)=>rounded(Math.max(0,p.start-pulses[i].end),3));
}
function cadence(pulses:readonly Pulse[]){
  const spacing=pulses.slice(1).map((p,i)=>p.start-pulses[i].start).filter(x=>x>0);
  const mid=median(spacing);
  return { pauses:gaps(pulses), medianPause:median(gaps(pulses)),
    medianOnsetSpacing:mid, ratePerMinute:mid===null?null:rounded(60/mid,1),
    rhythmSpread:spacing.length>=2?range(spacing,3):null };
}

/** Segmentation is an amplitude heuristic within positive classifier bins; it cannot
 * infer a call in a negative bin or separate concurrent animals. */
export function measureDetailedAcoustics(
  pcm: Float32Array, events:readonly VocalEvent[], windows:readonly SoundWindow[], trace:AudioTrace,
){
  const envelope=amplitudeEnvelope(pcm);
  const duration=pcm.length/sampleRate;
  const outside=envelope.filter(p=>events.every(e=>p.end<=e.start||p.start>=e.end));
  const baseline=outside.length>=10?median(outside.map(p=>p.db)):quantile(envelope.map(p=>p.db),.2);
  const baselineSource=outside.length>=10?"mimo detekcií":"dolná pätina nahrávky";
  const details=events.map(event=>{
    const candidates=envelope.filter(p=>p.start<event.end&&p.end>event.start);
    const levels=candidates.map(p=>p.db);
    const top=quantile(levels,.9);
    const contrast=top!==null&&baseline!==null?rounded(top-baseline,1):null;
    const mix=acousticSummary(event,windows,trace).mix;
    const clippingCount=candidates.reduce((sum,p)=>sum+p.clipping,0);
    const sampleCount=candidates.reduce((sum,p)=>sum+p.n,0);
    const clipping=sampleCount?rounded(clippingCount/sampleCount*100,3):null;
    const warnings:string[]=[];
    if(mix.length)warnings.push("Súbežný zvuk: "+mix.join(", ")+". Nemožno oddeliť hlas psa.");
    if(event.score<.5)warnings.push("Slabšie skóre rozpoznania druhu zvuku.");
    if(top!==null&&top< -50)warnings.push("Tichý záznam; zosilnenie mikrofónu môže meniť výsledok.");
    if(clipping!==null&&clipping>=.5)warnings.push("Časť vzoriek je blízko digitálneho maxima; možné skreslenie.");
    if(contrast===null||contrast<12)warnings.push("Nízky rozdiel oproti referenčnej úrovni; neoddeľujeme jednotlivé impulzy.");
    const canSegment=contrast!==null&&contrast>=12&&top!==null&&baseline!==null&&!mix.length&&event.score>=.5&&top>=-84&&(clipping===null||clipping<.5);
    const threshold=canSegment?Math.max(baseline!+10,top!-20):null;
    const pulses=threshold===null?[]:pulseBoundaries(candidates,threshold,event);
    if(canSegment&&!pulses.length)warnings.push("Nenašiel sa súvislý impulz dlhý aspoň 40 ms.");
    if(pulses.some(p=>p.boundary))warnings.push("Impulz siaha k hranici detekcie; jeho úplné trvanie nemusí byť zachytené.");
    const active=(at:number,end:number)=>pulses.length
      ?pulses.some(p=>at>=p.start-.001&&end<=p.end+.001)
      :at>=event.start-.001&&end<=Math.min(event.end,duration)+.001;
    const analysisFloor=threshold??Math.max(-84, (baseline??minimumFloor)+6);
    const samples=trace.filter(p=>active(p.at,p.at+.05)&&p.db!==null&&p.db>=analysisFloor)
      .map(p=>p.hz===null&&canSegment
        ? {...p,hz:periodicHz(pcm.subarray(Math.round(p.at*sampleRate),Math.round((p.at+.05)*sampleRate)))}
        : p);
    const tones=samples.filter(p=>p.hz!==null&&Number.isFinite(p.hz));
    const periodicCoverage=samples.length?rounded(100*tones.length/samples.length,1):null;
    const pitchReliable=!mix.length&&event.score>=.5&&(clipping===null||clipping<.5)&&
      tones.length>=3&&tones.length>=samples.length/2&&(contrast??0)>=12;
    const pitch=pitchReliable?range(tones.map(p=>p.hz!),0):null;
    // Do not join pitch across separated impulses; follow changes within each one.
    const pitchCurves=pitchReliable?pulses.flatMap(p=>{
      const values=tones.filter(t=>t.at>=p.start-.001&&t.at+.05<=p.end+.001);
      if(values.length<4||values.at(-1)!.at-values[0].at<.15||
        values.some((v,i)=>i>0&&v.at-values[i-1].at>.081))return [];
      const count=Math.max(2,Math.floor(values.length/3));
      const first=median(values.slice(0,count).map(x=>x.hz!))!;
      const last=median(values.slice(-count).map(x=>x.hz!))!;
      const semitones=rounded(12*Math.log2(last/first),1);
      return [{start:p.start,end:p.end,from:rounded(first,0),to:rounded(last,0),semitones,
      trend:Math.abs(semitones)<1?"približne stabilný":semitones>0?"stúpajúci":"klesajúci"}];
    }):[];
    const spectra=samples.flatMap(p=>{
      const slice=pcm.subarray(Math.round(p.at*sampleRate),Math.round((p.at+.05)*sampleRate));
      if(slice.length<640)return [];
      const features=acousticFeatures(slice,sampleRate);
      return features.dominantHz>0?[features]:[];
    });
    const envelopeActive=candidates.filter(p=>!pulses.length||pulses.some(g=>p.start>=g.start-.001&&p.end<=g.end+.001));
    const level=range(envelopeActive.map(p=>p.db),1);
    const durationDetected=rounded(event.end-event.start,3);
    return {
      start:event.start,end:event.end,vocal:event.vocal,score:event.score,mix,warnings,
      durationDetected,baseline,contrast,clipping,level,periodicCoverage,pitch,pitchCurves,pulses,
      strikes: pulses.map(p => {
        const part = pcm.subarray(Math.round(p.start*sampleRate), Math.round(p.end*sampleRate));
        const energy = Math.sqrt(part.reduce((sum,v)=>sum+v*v,0)/Math.max(1,part.length));
        const band = acousticFeatures(part, sampleRate);
        const local = tones.filter(t=>t.at>=p.start-.001 && t.at+.05<=p.end+.001);
        const hz = pitchReliable && local.length>=3 ? median(local.map(t=>t.hz!)) : null;
        return {...p, db:rounded(20*Math.log10(Math.max(energy,1e-5)),1),
          dominant:Math.round(band.dominantHz), hz:hz===null?null:Math.round(hz)};
      }),
      ...cadence(pulses),
      dominant:range(spectra.map(s=>s.dominantHz),0),
      centroid:range(spectra.map(s=>s.spectralCentroidHz),0),
      roughness:range(spectra.map(s=>s.roughness),2),
      tonality:range(spectra.map(s=>s.tonality),2),
      zeroCrossings:range(spectra.map(s=>s.zeroCrossingRate),3),
      crestFactor:range(spectra.map(s=>s.crestFactor),2),
      spectrumFrames:spectra.length,
    };
  });
  // Only consecutive events of the same subtype with measured pulses can be
  // chained. A mixed/unknown event interrupts the rhythm, never bridges it.
  const sequences: {vocal:VocalEvent["vocal"];pulses:Pulse[]}[]=[];
  let current:typeof sequences[number]|undefined;
  for(const detail of details){
    if(!detail.pulses.length||detail.vocal==="dog"){current=undefined;continue;}
    const first=detail.pulses[0],last=current?.pulses.at(-1);
    if(!current||current.vocal!==detail.vocal||!last||first.start-last.end>3||first.start<last.end){
      current={vocal:detail.vocal,pulses:[...detail.pulses]};sequences.push(current);
    }else current.pulses.push(...detail.pulses);
  }
  return { baseline, baselineSource, details, duration,
    sequences:sequences.filter(s=>s.pulses.length>=2).map(s=>({...s,...cadence(s.pulses)})) };
}
export type DetailedAcoustics = ReturnType<typeof measureDetailedAcoustics>;
