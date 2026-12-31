import type { BodyFrame } from "./dog-voice-body-client";
import type { VocalEvent } from "./dog-voice-lab";
import type { Signal } from "./dog-voice-signals";

type Reading={evidence:string[];caption?:string;meaning?:string;priority:number};

// Track numbers are scoped to one detector pass. Never stitch a detail run
// onto the main scan, even if they happen to have identical numeric IDs.
export function situation(event:VocalEvent,events:readonly VocalEvent[],frames:readonly BodyFrame[],
  signals:readonly Signal[],offset:number,blocked:boolean):Reading{
  const empty={evidence:[],priority:0};
  if(blocked || event.uncertainWhimper || event.vocal==="dog" || !(event.score>=.5))return empty;
  const {start,end}=event;
  const samples=frames.filter(f=>f.at-offset>=start-1 && f.at-offset<=end+1);
  const track=samples[0]?.dogs[0]?.trackId;
  if(!track || samples.length<2 || !samples.some(f=>f.at-offset>=start-.2 && f.at-offset<=end+.2) ||
    samples.some((f,i)=>f.cut || f.dogs.length!==1 || f.dogs[0].trackId!==track || !(f.dogs[0].score>=.55)
      || (i>0 && (f.at<=samples[i-1].at || f.at-samples[i-1].at>.55))))return empty;
  const nearby=signals.filter(x=>x.track===track && x.end>=start-.7 && x.start<=end+.7);
  const during=nearby.filter(x=>x.start<end && x.end>start);
  const before=nearby.filter(x=>x.end<=start);
  const after=nearby.filter(x=>x.start>=end);
  // Head bobbing during steps is weak evidence for an attention shift.
  const isolatedHead=(s:Signal)=>(s.kind==="turn" || s.kind==="head") &&
    !nearby.some(p=>p.kind==="pace" && p.start<s.end && p.end>s.start);
  const evidence:string[]=[];
  for(const [phase,list] of [["Pred zvukom",before],["Pri zvuku",during],["Po zvuku",after]] as const){
    if(list.length)evidence.push(phase+" · "+[...new Set(list.map(s=>s.title))].join(", "));
  }
  if(event.vocal==="growl"){
    for(const [kind,name] of [["bowl","miska"],["sports ball","lopta"],["frisbee","lietajúci disk"]] as const){
      const close=samples.filter(f=>{
        if(f.at-offset<start-.2 || f.at-offset>end+.2)return false;
        const dog=f.dogs[0],nose=dog.anatomy?.points.find(p=>p.id===2 && p.score>=.6);
        return nose && f.scene?.some(({kind:k,score,box:b})=>k===kind && score>=.6 &&
          Math.hypot(Math.max(0,b.x-nose.x,nose.x-b.x-b.w)/dog.box.w,
            Math.max(0,b.y-nose.y,nose.y-b.y-b.h)/dog.box.h)<.2);
      });
      if(close.length>=2){
        evidence.push("Pri nose sa opakovane objavuje predmet v obraze · "+name+".");
        if(during.some(x=>x.kind==="pause" || x.kind==="balance"))
          return {evidence,priority:3,caption:"Daj mi chvíľu priestor.",
            meaning:"Pri možnom vrčaní sa zmenil pohyb trupu a pri nose je v obraze "+name+". Stráženie predmetu ani zdroj hlasu nemožno potvrdiť."};
      }
    }
  }
  if(event.vocal==="growl" && during.some(x=>x.kind==="pause"))
    return {evidence,priority:3,caption:"Daj mi chvíľu priestor.",
      meaning:"Pri možnom vrčaní pozorujeme zastavenie po pohybe. Zdroj hlasu ani príčina nie sú isté."};
  const caution=events.some(e=>e.vocal==="growl" && e.end>=start-1 && e.start<=end+1);
  if(event.vocal==="whimper" && !caution && !nearby.some(x=>x.kind==="pause")){
    const people=samples.filter(f=>Math.abs(f.at-offset-(start+end)/2)<=(end-start)/2+.2 &&
      f.scene?.filter(o=>o.kind==="person" && o.score>=.6).length===1);
    const repeated=events.some(e=>e.vocal==="whimper" && !e.uncertainWhimper && e.score>=.5 && e.end<=start && start-e.end<=1.5 &&
      e.start>=samples[0].at-offset);
    if(people.length>=2 && repeated && [...during,...after].some(x=>x.kind==="turn" && isolatedHead(x)))
      return {evidence:[...evidence,"Opakované kňučanie a človek na viacerých snímkach."],
        priority:2,caption:"Počuješ ma?",
        meaning:"Pri opakovanom kňučaní vidno človeka a pohyb hlavy psa. Môže ísť o snahu nadviazať kontakt. Príčinu kňučania nepoznáme."};
  }
  if(event.vocal==="bark" && !caution && !nearby.some(x=>x.kind==="pause")){
    const balls=samples.filter(f=>{
      const dog=f.dogs[0],nose=dog.anatomy?.points.find(p=>p.id===2 && p.score>=.6);
      return nose && f.scene?.some(o=>{
        if(o.kind!=="sports ball" || o.score<.6)return false;
        const b=o.box;
        return Math.hypot(Math.max(0,b.x-nose.x,nose.x-b.x-b.w)/dog.box.w,
          Math.max(0,b.y-nose.y,nose.y-b.y-b.h)/dog.box.h)<.2;
      });
    });
    if(balls.length>=2 && balls.some(f=>f.at-offset>=start-.2 && f.at-offset<=end+.2) &&
      !samples.some(f=>f.scene?.some(o=>o.kind==="bowl" && o.score>=.55)) &&
      [...before,...during].some(x=>x.kind==="bow")){
      return {evidence,priority:2,caption:"Zahráme sa s loptičkou?",
        meaning:"Tesne pred štekotom alebo počas neho vidno úklon a opakovane loptičku pri nose. Môže ísť aj o pretiahnutie."};
    }
    if([...before,...during].some(x=>x.kind==="approach") && [...during,...after].some(isolatedHead))
      return {evidence,priority:2,caption:"Všimneš si ma?",
        meaning:"Pri štekote sa pes v obraze priblížil k človeku a pohol hlavou. Môže ísť o kontakt alebo prechod okolo človeka."};
    const turn=after.some(isolatedHead);
    if(turn && [...during,...after].some(x=>x.kind==="ears") &&
      !events.some(e=>e!==event && e.start>=end && e.start<=end+.7)){
      return {evidence,priority:1,caption:"Čo sa to ozvalo?",
        meaning:"Po štekaní sa pohla hlava a v okolí zvuku sa zmenila poloha uší. Môže ísť o presun pozornosti. Podnet nepoznáme."};
    }
  }
  return {evidence,priority:0};
}
