import { rhythmCenters } from "./dog-voice-rhythm-weights.ts";
import { sceneNames } from "./dog-voice-body.ts";
import { vocalNames, type VocalEvent, type Vocal } from "./dog-voice-lab.ts";
import type { BodyFrame } from "./dog-voice-body-client";
import type { DetailedAcoustics } from "./dog-voice-acoustics";
type Detail = DetailedAcoustics["details"][number];
type Beat = Pick<Detail["strikes"][number],"start"|"end"|"db"|"boundary">;
export function rhythm(beats: readonly Beat[]) {
  const b = beats.slice(-4);
  if (b.length !== 4 || b.some(x=>x.boundary || !Number.isFinite(x.db))) return;
  const gaps = b.slice(1).map((x,i)=>x.start-b[i].start);
  if (gaps.some((g,i)=>g<.13 || g>2 || b[i].end>b[i+1].start)) return;
  const x = Math.log(gaps[2]/gaps[0]), y=(b[3].db-b[0].db)/10;
  if (!Number.isFinite(x+y) || Math.abs(x)>.95 || Math.abs(y)>1.8 ||
      Math.abs(Math.log(gaps[1]/Math.sqrt(gaps[0]*gaps[2])))>.3 ||
      b.some((v,i)=>Math.abs(v.db-b[0].db-i*y*10/3)>5)) return;
  const rank = rhythmCenters.map(([a,c],id)=>({id,d:(a-x)**2+(c-y)**2})).sort((a,b)=>a.d-b.d);
  if (rank[0].d>.38 || rank[1].d-rank[0].d<.04) return;
  const id = rank[0].id;
  return {id, tempo:["zrýchľuje","drží tempo","spomaľuje"][Math.floor(id/3)],
    volume:["slabne","má podobnú hlasitosť","silnie"][id%3],
    line:["Ešte rýchlejšie, ale potichšie!","Pridávam do tempa!","Rýchlejšie a hlasnejšie!",
      "Už trochu tichšie…","Hav, hav! Stále rovnako!","Pridám hlas!",
      "Už len pomaly a potichu…","Trochu spomalím…","Pomalšie, ale hlasnejšie!"][id]};
}

// A track is evidence of visibility only. Do not select a speaker by proximity.
export function sceneAt(frames: readonly BodyFrame[], start:number,end:number) {
  const near=frames.filter(f=>f.at>=start-.3 && f.at<=end+.3);
  const tracks = new Set(near.flatMap(f=>f.dogs.flatMap(d=>d.trackId===undefined?[]:[d.trackId])));
  const ambiguous = near.some(f=>f.cut || f.dogs.length>1) || tracks.size>1;
  const stable = !ambiguous && tracks.size===1 && near.length>=2 &&
    near.every((f,i)=>f.dogs.length===1 && f.dogs[0].trackId!==undefined && f.dogs[0].score>=.55 &&
      (!i || f.at-near[i-1].at<=.65));
  const objects = (Object.keys(sceneNames) as (keyof typeof sceneNames)[]).filter(kind=>
    near.filter(f=>f.scene?.some(o=>o.kind===kind && o.score>=.55)).length>=2);
  const before=frames.filter(f=>f.at>=start-2 && f.at<start-.3 && f.scene && !f.cut);
  const appeared = stable && before.length>=2 && before.every(f=>f.dogs.length===1 && f.dogs[0].trackId===[...tracks][0]) &&
    !frames.some(f=>f.cut && f.at>=start-2 && f.at<=end)
    ? objects.filter(k=>before.every(f=>!f.scene?.some(o=>o.kind===k))) : [];
  const visible=[...tracks].filter(id=>near.filter(f=>f.dogs.some(x=>x.trackId===id && x.score>=.55)).length>=2);
  return {appeared, visible, ambiguous,track:stable?[...tracks][0]:undefined,objects,
    body:ambiguous?"Viac psov alebo zmena záberu. Zdroj hlasu je neistý.":
      stable?"Jedna súvislá stopa psa v obraze.":"Bez súvislej stopy psa."};
}

const transitions:Partial<Record<Vocal,Partial<Record<Vocal,string>>>> = {
  bark:{whimper:"Hej… teraz už len kňučím.",growl:"Hav… grrr…",howl:"Hav… aúúú!",yip:"Hav! Jaj!"},
  whimper:{bark:"Hm… a teraz hav!",growl:"Hm… grrr…",howl:"Hm… aúúú!",yip:"Hm… jaj!"},
  growl:{bark:"Grrr… hav!",whimper:"Grrr… hm…",howl:"Grrr… aúúú!",yip:"Grrr… jaj!"},
  howl:{bark:"Aúúú… hav!",whimper:"Aúúú… hm…",growl:"Aúúú… grrr…",yip:"Aúúú… jaj!"},
  yip:{bark:"Jaj! Hav!",whimper:"Jaj… hm…",growl:"Jaj… grrr…",howl:"Jaj… aúúú!"},
};
export function recall(events:readonly VocalEvent[], details:readonly Detail[],
  frames:readonly BodyFrame[], offset:number, i:number) {
  const e=events[i], d=details[i];
  const scene=sceneAt(frames,offset+e.start,offset+e.end);
  const history: number[]=[];
  const clean=(j:number)=>events[j].vocal!=="dog" && events[j].score>=.5 &&
    details[j] && !details[j].mix.length;
  if (!scene.ambiguous && clean(i)) {
    for(let j=i-1;j>=0 && e.start-events[j].end<=30;j--){
      const v=events[j];
      if(!clean(j) || events[j+1].start-v.end>10) break;
      const between=frames.filter(f=>f.at>=offset+v.start && f.at<=offset+e.end);
      if(between.some(f=>f.cut || f.dogs.length>1) ||
        new Set(between.flatMap(f=>f.dogs.flatMap(d=>d.trackId===undefined?[]:[d.trackId]))).size>1) break;
      history.push(j);
    }
  }
  const counts=[5,10,30].map(t=>history.filter(j=>e.start-events[j].end<=t).length);
  // Extend only the evidence panel. Never use distant events to select a caption.
  let minute=0;
  if(scene.track && clean(i)){
    const window=frames.filter(f=>f.at>=offset+e.start-60 && f.at<=offset+e.end+.3);
    let first=offset+e.end+.3;
    for(let k=window.length-1;k>=0;k--){
      const f=window[k];
      if(first-f.at>.65 || f.dogs.length!==1 || f.dogs[0].trackId!==scene.track || !(f.dogs[0].score>=.55))break;
      first=f.at;
      if(f.cut)break;
    }
    for(let j=i-1;j>=0 && events[j].start+offset>=first;j--){
      if(!clean(j) || events[j].uncertainWhimper)break;
      minute++;
    }
  }
  const prior=events[history[0]];
  const gap=prior?e.start-prior.end:Infinity;
  let beats=d?.strikes??[];
  if (e.vocal==="bark" && beats.length && clean(i) && !scene.ambiguous) {
    for(const j of history){
      if(beats.length>=4 || events[j].vocal!=="bark" || !details[j].strikes.length ||
        events[j+1].start-events[j].end>2) break;
      beats=[...details[j].strikes,...beats];
    }
  }
  const pattern=e.vocal==="bark" && !scene.ambiguous && clean(i)?rhythm(beats):undefined;
  const change=prior && gap<=2 && prior.vocal!==e.vocal ? transitions[prior.vocal]?.[e.vocal]:undefined;
  const older=events[history[1]];
  const triplet=older && prior && gap<=2 && prior.start-older.end<=2
    ? [older.vocal,prior.vocal,e.vocal].join("/") : "";
  const passages: Record<string,string>={
    "bark/whimper/bark":"Hav… hm… ešte sa ozvem!",
    "bark/growl/bark":"Hav! Grrr… hav!",
    "whimper/bark/whimper":"Hm… hav! A znova kňučím.",
    "growl/bark/growl":"Grrr… hav! Grrr…",
    "bark/bark/howl":"Hav, hav… aúúú!",
    "bark/howl/bark":"Hav… aúúú! A znova hav!",
    "howl/whimper/howl":"Aúúú… hm… aúúú!",
    "whimper/yip/bark":"Hm… jaj! Hav!",
  };
  const chain=passages[triplet];
  const repeat=prior && prior.vocal===e.vocal && gap>3 && counts[1]?
    ({bark:"Po chvíli sa ozývam znova!",howl:"Aúúú! Ešte raz!",whimper:"Hm… zasa ja.",growl:"Znova vrčím…",yip:"Jaj! A zase!"} as Partial<Record<Vocal,string>>)[e.vocal]:undefined;
  const evidence=[scene.body];
  if(scene.objects.length) evidence.push("Opakovane v obraze pri zvuku: "+scene.objects.map(k=>sceneNames[k]).join(", ")+".");
  if(scene.appeared.length) evidence.push("Pred zvukom sa v predchádzajúcich snímkach nerozpoznali: "+scene.appeared.map(k=>sceneNames[k]).join(", ")+". Súvislosť nie je potvrdená.");
  if(scene.visible.length>1) evidence.push("Samostatne sledované psy: "+scene.visible.map(id=>"stopa "+id).join(", ")+".");
  if(history.length) evidence.push("Predchádzajúce prejavy za 5 / 10 / 30 s: "+counts.join(" / ")+".");
  if(minute)evidence.push("Za posledných 60 s pri súvislom sledovaní psa zaznelo "+minute+" skorších prejavov. Zdroj hlasu je neistý.");
  if(chain)evidence.push([older,prior,e].map(x=>vocalNames[x.vocal]).join(" → "));
  else if(change) evidence.push(vocalNames[prior.vocal]+" → "+vocalNames[e.vocal]+" po "+gap.toFixed(1)+" s.");
  if(pattern) evidence.push("Rytmus posledných štyroch impulzov "+pattern.tempo+", zvuk "+pattern.volume+".");
  // Compare only measured periodic components. A spectral peak is not pitch.
  let pitchLine:string|undefined;
  const measured=beats.slice(-4);
  if(e.vocal==="bark" && !scene.ambiguous && clean(i) && measured.length>=2 &&
     measured.every((x,j)=>!x.boundary && x.hz!==null && x.hz>0 && (!j || x.start-measured[j-1].end<=2))){
    const first=measured[0].hz!, last=measured.at(-1)!.hz!;
    const tones=measured.map(x=>12*Math.log2(x.hz!/first));
    const delta=12*Math.log2(last/first);
    const high=Math.max(...tones), low=Math.min(...tones);
    const trend=high-low<1.5?"stabilná": high>Math.max(0,delta)+2 && low>=Math.min(0,delta)-1?"najprv stúpa, potom klesá":
      low<Math.min(0,delta)-2 && high<=Math.max(0,delta)+1?"najprv klesá, potom stúpa":
      delta>=2?"stúpa":delta<=-2?"klesá":"kolíše";
    evidence.push("Periodicita v sérii "+trend+" ("+first+" → "+last+" Hz).");
    if(trend==="stúpa")pitchLine="Skúsim to vyššie!";
    if(trend==="klesá")pitchLine="A teraz o čosi nižšie…";
  }
  return {scene, counts, minute, evidence, pattern, line:chain??change??pattern?.line??pitchLine??repeat,
    previous:gap<=3?prior:undefined};
}
