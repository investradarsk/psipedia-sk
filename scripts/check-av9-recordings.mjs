// FSD50K, Fonseca et al., CC BY 4.0, https://doi.org/10.5281/zenodo.4060432
// Individual credits in av9-recordings.json. WAVs are not redistributed.
// External clip-level audit. Labels describe entire recordings, not every frame.
// Run with Node 24, ffmpeg and the local directory of original FSD50K WAVs.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {rankSound,growlMargin} from "../lib/dog-voice-av9.ts";
import {canineSpectrum} from "../lib/dog-voice-spectrum.ts";
import {prepareDogAudioWindow} from "../lib/dog-voice-lab.ts";
const dir=process.argv[2];
const panel=JSON.parse(readFileSync(new URL("./av9-recordings.json",import.meta.url),"utf8"));
const samples=[];
for(const {id,kind,author} of panel){
  const buf=execFileSync("ffmpeg",["-v","error","-i",join(dir,id+".wav"),"-ac","1","-ar","16000","-f","f32le","pipe:1"],{maxBuffer:8000000});
  const audio=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
  const votes=[];
  for(let i=0;i+15600<=audio.length;i+=7800)
    votes.push(rankSound(canineSpectrum(prepareDogAudioWindow(audio.subarray(i,i+15600)).clean)));
  // A candidate in the UI requires at least two consecutive measurements.
  if(votes.length<2)continue;
  samples.push({kind,author,votes});
}
for(const kind of new Set(panel.map(x=>x.kind))){
  const clips=samples.filter(x=>x.kind===kind);
  const hits=(id,cut)=>clips.filter(({votes})=>votes.some((v,i)=>v?.id===id && v.margin>=cut &&
    votes[i-1]?.id===id && votes[i-1].margin>=cut)).length;
  console.log(kind,{total:panel.filter(x=>x.kind===kind).length,eligible:clips.length,
    uploaders:new Set(clips.map(x=>x.author)).size,growl:hits(0,.5),filteredGrowl:hits(0,growlMargin),whine:hits(1,.5)});
}
