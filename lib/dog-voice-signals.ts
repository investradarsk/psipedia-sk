import {pairSignals} from "./dog-voice-pair.ts";
import {oscillations} from "./dog-voice-tail.ts";
import type { BodyFrame, BodyDetection } from "./dog-voice-body-client";
import type { VocalEvent } from "./dog-voice-lab";
import {faceMotionGeometry} from "./dog-voice-face-motion.ts";
import {silentInvitation} from "./dog-voice-timeline.ts";

export type SignalKind="blink"|"ears"|"jaw"|"pause"|"bow"|"turn"|"head"|"tail"|"stance"|"front"|"hind"|"balance"|"approach"|"eyes"|"tongue"|"pace"|"social"|"withdraw"|"wag"|"lips"|"lids";
export type Signal={kind:SignalKind;start:number;end:number;track:number;source?:"bow";title:string;detail:string;interpretation:string};

// Preserve the normal half-second samples. Spend the extra detector budget on
// two seconds around a chosen instant. Sample targets are not a measured FPS.
export function focusTimes(duration:number,at:number){
  if(!(duration>0) || !Number.isFinite(duration+at))return [];
  // Round the origin once. Rounding each sum independently near a half
  // millisecond can turn identical targets into two different seeks.
  const start=Math.round(Math.max(0,Math.min(duration-2,at-1))*1000);
  const center=Math.round(Math.min(duration-.02,Math.max(0,at))*1000);
  const valid=(ms:number)=>ms>=0 && ms<duration*1000-18;
  const fine=Array.from({length:21},(_,i)=>center+(i-10)*40).filter(valid);
  const coarse=Array.from({length:20},(_,i)=>start+i*100).filter(valid)
    .filter(x=>fine.every(y=>Math.abs(x-y)>=30));
  return [...fine,...coarse].sort((a,b)=>a-b).map(x=>x/1000);
}

type Sample={at:number;dog:BodyDetection;frame:BodyFrame;aspect:number};
function runs(frames:readonly BodyFrame[]){
  const result:Sample[][]=[];
  let run:Sample[]=[];
  for(const frame of frames){
    const dog=frame.dogs[0],aspect=frame.imageAspect;
    if(frame.dogs.length!==1 || !dog.trackId || !(dog.score>=.55) || !aspect ||
       !Number.isFinite(aspect+frame.at) || aspect<=0){run=[];continue}
    const prev=run.at(-1);
    if(!prev || frame.cut || frame.at<=prev.at || frame.at-prev.at>.55 ||
      prev.aspect!==aspect || dog.trackId!==prev.dog.trackId){
      run=[];result.push(run);
    }
    run.push({at:frame.at,dog,frame,aspect});
  }
  return result;
}
function landmark(s:Sample,id:number){
  const pt=s.dog.anatomy?.points.find(p=>p.id===id && p.score>=.6 && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1);
  return pt?{x:pt.x*s.aspect,y:pt.y}:null;
}
type XY={x:number;y:number};
function distance(a:XY,b:XY){return Math.hypot(a.x-b.x,a.y-b.y)}
// Look for alternating limb excursions in dense side views. Work in a
// torso-fixed coordinate system, independent of pan, zoom and image roll.
function strideWindows(run:Sample[]){
  const poses=run.map(s=>{
    const a=landmark(s,3),b=landmark(s,4);
    if(!a || !b || s.dog.anatomy?.posture==="lie" || s.dog.anatomy?.posture==="sit")return;
    const dx=b.x-a.x,dy=b.y-a.y,len=distance(a,b);
    if(len<.12 || Math.abs(dx)<.8*len)return;
    const paws=[7,10,13,16].map(k=>{
      const p=landmark(s,k);
      return p?((p.x-a.x)*dx+(p.y-a.y)*dy)/(len*len):null;
    });
    return {paws,len,dir:Math.sign(dx)};
  });
  const spans:{start:number;end:number}[]=[];
  for(let i=5;i<run.length;i++){
    let j=i-5;
    while(j>0 && run[i].at-run[j].at<.4)j--;
    const duration=run[i].at-run[j].at;
    const first=poses[j];
    if(!first || duration<.32 || duration>.8)continue;
    const window=poses.slice(j,i+1);
    if(window.some((p,k)=>!p || first.dir!==p.dir || Math.abs(p.len/first.len-1)>.2 ||
      (k>0 && run[j+k].at-run[j+k-1].at>.15)))continue;
    const swings=first.paws.map((_,leg)=>{
      const xs=window.map(p=>p!.paws[leg]);
      if(xs.some(x=>x===null))return;
      const path=xs as number[];
      const deltas=path.slice(1).map((x,k)=>x-path[k]);
      if(deltas.some(x=>Math.abs(x)>.65) || Math.max(...path)-Math.min(...path)<.24)return;
      return deltas;
    });
    function alternate(a?:number[],b?:number[]){
      if(!a || !b)return false;
      const opposite=a.filter((x,k)=>x*b[k]<0 && Math.min(Math.abs(x),Math.abs(b[k]))>.025);
      return opposite.length>=2 && opposite.reduce((total,x)=>total+Math.abs(x),0)>.16;
    }
    if(!swings.slice(0,2).some(Boolean) || !swings.slice(2).some(Boolean) ||
      !(alternate(swings[0],swings[1]) || alternate(swings[2],swings[3])))continue;
    const last=spans.at(-1);
    if(last && last.end>=j)last.end=i;
    else spans.push({start:j,end:i});
  }
  return spans;
}
function bodyMotion(samples:Sample[],emit:(kind:SignalKind,title:string,detail:string,meaning:string)=>void){
  const people=samples.map(({frame,dog,aspect})=>{
    const candidates=frame.scene?.filter(o=>o.kind==="person" && o.score>=.6);
    if(candidates?.length!==1)return;
    const p=candidates[0].box,d=dog.box;
    const x=(p.x+p.w/2)*aspect,y=p.y+p.h;
    return {x,y,h:p.h,gap:Math.hypot((d.x+d.w/2)*aspect-x,d.y+d.h-y)};
  });
  const [a,b,c]=people;
  if(a && b && c && a.h>.12 && [b,c].every(p=>distance(a,p)<a.h*.06 && Math.abs(p.h/a.h-1)<.1) &&
    a.gap>b.gap && b.gap>c.gap && a.gap-c.gap>a.h*.22 && c.gap<a.h*.45)
    emit("approach","Priblíženie k človeku v obraze","Rozostup spodných stredov rámikov klesal pri stabilnej polohe človeka.",
      "Záber neukazuje skutočnú vzdialenosť ani úmysel psa.");
  const torso=samples.map(s=>{
    const neck=landmark(s,3),root=landmark(s,4);
    if(!neck || !root || s.dog.anatomy?.posture!=="stand")return;
    return {neck,root,len:distance(neck,root)};
  });
  const [u,v,w]=torso;
  if(!u || !v || !w || u.len<.12 || [v,w].some(p=>Math.abs(p.len/u.len-1)>.09 ||
    distance({x:p.neck.x-p.root.x,y:p.neck.y-p.root.y},{x:u.neck.x-u.root.x,y:u.neck.y-u.root.y})>.1*u.len))return;
  const paws=[7,10,13,16].map(id=>samples.map(s=>landmark(s,id)));
  const stable=paws.map(([p,q,r])=>!!(p && q && r && Math.max(distance(p,q),distance(p,r))<u.len*.05));
  if(stable.filter(Boolean).length<2)return;
  const names=["Ľavá predná","Pravá predná","Ľavá zadná","Pravá zadná"];
  paws.forEach(([p,q,r],j)=>{
    if(!p || !q || !r || stable[j] || distance(u.neck,w.neck)>.08*u.len || distance(u.root,w.root)>.08*u.len)return;
    const lift=(p.y-r.y)/u.len;
    if(lift>.13 && lift<.65 && p.y-q.y>.025*u.len && q.y-r.y>.025*u.len && Math.abs(p.x-r.x)<.22*u.len)
      emit(j<2?"front":"hind",names[j]+" labka sa dvíha",
        "Bod labky stúpol o "+Math.round(lift*100)+" % dĺžky trupu. Aspoň dve ďalšie labky zostali na mieste.",
        "Môže ísť o začiatok kroku. Pri prekrížení nôh sa môžu strany zameniť.");
  });
  if(!stable.slice(0,2).some(Boolean) || !stable.slice(2).some(Boolean) || Math.abs(u.neck.x-u.root.x)<.85*u.len)return;
  const dir=Math.sign(u.neck.x-u.root.x);
  const shift=(w.neck.x-u.neck.x)*dir/u.len;
  if(Math.abs(shift)>.12 && Math.abs(shift)<.4 && (v.neck.x-u.neck.x)*(w.neck.x-v.neck.x)>0 &&
     Math.abs((w.root.x-u.root.x)*dir/u.len-shift)<.06)
    emit("balance",shift>0?"Posun trupu dopredu":"Posun trupu dozadu",
      "Krk aj koreň chvosta sa posunuli voči stabilnej prednej a zadnej labke.",
      "Z polohy v obraze nevieme určiť zaťaženie jednotlivých labiek.");
}
function framePose(s:Sample,requireFeet=true){
  const neck=landmark(s,3),tail=landmark(s,4),nose=landmark(s,2);
  if(!neck || !tail || !nose)return;
  const length=distance(neck,tail);
  if(length<.075)return;
  const paws=[7,10,13,16].map(k=>landmark(s,k));
  if(requireFeet && (!paws.slice(0,2).some(Boolean) || !paws.slice(2).some(Boolean)))return;
  return {neck,tail,nose,length,paws};
}
// Require measured movement followed by stillness in both image and body
// coordinates. A static photograph, camera pan or a missing paw is not a stop.
function stillness(a:Sample,b:Sample){
  const u=framePose(a),v=framePose(b);
  if(!u || !v || Math.max(u.length,v.length)/Math.min(u.length,v.length)>1.16)return;
  const scale=(u.length+v.length)/2;
  const limbs=u.paws.map((p,i)=>p && v.paws[i] ? distance(p,v.paws[i])/scale:null);
  if(!limbs.slice(0,2).some(x=>x!==null) || !limbs.slice(2).some(x=>x!==null))return;
  const relative=(x:XY,y:XY)=>Math.hypot((x.x-u.neck.x)/u.length-(y.x-v.neck.x)/v.length,
    (x.y-u.neck.y)/u.length-(y.y-v.neck.y)/v.length);
  const local=u.paws.flatMap((p,i)=>p && v.paws[i]?[relative(p,v.paws[i])]:[]);
  const shift=Math.max(distance(u.neck,v.neck)/scale,distance(u.tail,v.tail)/scale,distance(u.nose,v.nose)/scale,
    ...limbs.map(x=>x??0));
  return {shift,flex:Math.max(...local,relative(u.nose,v.nose))};
}
type Face=NonNullable<ReturnType<typeof faceMotionGeometry>>;
function similar(a:Face,b:Face){
  return Math.hypot(a.noseX-b.noseX,a.noseY-b.noseY)<.09 && Math.abs(a.noseWidth-b.noseWidth)<.09 &&
    Math.max(a.scale,b.scale)/Math.min(a.scale,b.scale)<1.2;
}
export function readSignals(frames:readonly BodyFrame[],events:readonly VocalEvent[],offset=0,allEvents:readonly VocalEvent[]=events){
  const out:Signal[]=pairSignals(frames,events,offset,allEvents);
  let eyeWindows=0,bodyPairs=0;
  for(const run of runs(frames)){
    const track=run[0].dog.trackId!;
    function add(kind:SignalKind,a:number,b:number,title:string,detail:string,interpretation:string){
      const start=run[a].at-offset,end=run[b].at-offset;
      if(start<-.001 || !(end>start) || out.some(o=>o.kind===kind && o.track===track && start<o.end+.12))return;
      out.push({kind,start:Math.max(0,start),end,track,title,detail,interpretation});
    }
    for(const span of oscillations(run.map(s=>s.frame))){
      add("wag",span.start,span.end,"Možné kývanie chvosta",
        "Pri stabilnom trupe sa striedavo mení smer kontrastného obrysu za koreňom chvosta. Počet zmien smeru · "+span.changes+".",
        "Obrys môže patriť aj pozadiu. Špičku over ručným označením. Samotné kývanie nepotvrdzuje radosť.");
    }
    const strides=strideWindows(run);
    for(const {start,end} of strides){
      add("pace",start,end,"Striedanie labiek pri pohybe",
        "Predné aj zadné labky menia polohu voči trupu. Na jednom páre vidno opakovaný pohyb opačnými smermi počas "+(run[end].at-run[start].at).toFixed(2)+" s.",
        "Pohyb zodpovedá krokom. Z tohto záberu nevieme určiť presnú rýchlosť ani dôvod pohybu.");
    }
    const faces=run.map(s=>faceMotionGeometry(s.dog,s.aspect));
    let stop=-1;
    for(let i=1;i<run.length;i++){
      const a=run[i-1],b=run[i],dt=b.at-a.at;
      const delta=stillness(a,b);
      if(delta)bodyPairs++;
      if(delta && delta.shift>=.12 && delta.flex>=.1 && b.dog.anatomy?.posture==="stand")stop=i;
      else if(stop>=0){
        const reference=stillness(run[stop],b);
        if(!delta || !reference || delta.shift>.065 || reference.shift>.085 || reference.flex>.085 ||
          b.dog.anatomy?.posture!=="stand")stop=-1;
        else if(i-stop>=2 && b.at-run[stop].at>=.8){
          const from=run[stop].at-offset;
          const growl=events.some(e=>e.vocal==="growl" && e.score>=.5 && e.start<b.at-offset && e.end>from);
          const already=out.find(x=>x.kind==="pause" && x.track===track && Math.abs(x.start-from)<.001);
          const info=growl?"V rovnakom čase počuť aj možné vrčanie. Dopraj psovi priestor. Zdroj zvuku nie je istý.":
            "Môže ísť o sústredenie, čakanie alebo neistotu. Zo zastavenia nevieme určiť napätie svalov.";
          const detail="Po pohybe sa poloha nosa, krku, koreňa chvosta a labiek menila len málo počas "+(b.at-run[stop].at).toFixed(2)+" s.";
          if(already){already.end=b.at-offset;already.detail=detail;already.interpretation=info}
          else add("pause",stop,i,"Zastavenie počas pohybu",detail,info);
        }
      }
      if(i>=2){
        const f=run[i-2];
        const moving=strides.some(x=>x.start<=i-1 && x.end>=i-1);
        bodyMotion([f,a,b],(k,t,d,m)=>{
          if(!moving || k==="approach")add(k,i-2,i,t,d,m);
        });
        const pts=[f,a,b].map(x=>framePose(x,false));
        const [u,v,w]=pts;
        if(u && v && w){
          const stableScale=Math.max(u.length,v.length,w.length)/Math.min(u.length,v.length,w.length)<=1.2+1e-8;
          const lateral=pts.map(p=>(p!.nose.x-p!.neck.x)/p!.length);
          const axis=pts.map(p=>(p!.tail.x-p!.neck.x)/p!.length);
          if(stableScale && Math.max(...axis)-Math.min(...axis)<.08 && Math.abs(lateral[2]-lateral[0])>.2 &&
            (lateral[1]-lateral[0])*(lateral[2]-lateral[1])>0)
            add("turn",i-2,i,"Možné otočenie hlavy","Nos sa plynulo posunul do strany voči krku pri podobnom natočení trupu.",
              "Porovnaj pohyb s okolitým zvukom. Smer pohľadu ani zdroj zvuku sa takto určiť nedá.");
          const h=pts.map(p=>(p!.nose.y-p!.neck.y)/p!.length);
          if((stableScale || h[0]*h[2]<0) && Math.abs(h[2]-h[0])>.17 && (h[1]-h[0])*(h[2]-h[1])>0)
            add("head",i-2,i,h[2]>h[0]?"Skláňanie hlavy":"Dvíhanie hlavy","Nos mení výšku voči krku v troch vzorkách.",
              moving?"Hlava sa pohybuje počas krokov. Zmena výšky môže súvisieť s rytmom pohybu.":"Sleduj, čo je pri nose alebo kam sa pes následne otočí. Smer pohľadu z toho nepoznáme.");
          const posture=b.dog.anatomy?.posture;
          if(posture && pts.every(p=>p?.paws.slice(0,2).some(Boolean) && p.paws.slice(2).some(Boolean)) && a.dog.anatomy?.posture===posture && f.dog.anatomy?.posture && f.dog.anatomy.posture!==posture)
            add("stance",i-2,i,({sit:"Prechod do sedu",lie:"Prechod do ľahu",stand:"Prechod do stoja"})[posture],
              "Nový postoj sa zopakoval v dvoch vzorkách.","Zmenu postoja porovnaj s pokynom človeka a pohybom ďalšieho psa.");
          const invitation=silentInvitation([a.frame,b.frame]);
          if(invitation && !silentInvitation([f.frame,a.frame]))
            add("bow",i-1,i,"Predok nízko, panva hore",invitation.meaning,"Všímaj si, či po prestávke oba psy pokračujú v hre.");
          const base=[f,a,b].map((s,j)=>{
            const hip=landmark(s,11),other=landmark(s,14);
            return hip && other?(pts[j]!.tail.y-(hip.y+other.y)/2)/pts[j]!.length:null;
          });
          if(base.every(x=>x!==null) && Math.abs(base[2]!-base[0]!)>.1 && (base[1]!-base[0]!)*(base[2]!-base[1]!)>0)
            add("tail",i-2,i,"Zmena pri koreni chvosta","Poloha koreňa sa mení voči bedrám. Ide len o meranie pri koreni.",
              "Z tohto pohybu nemožno potvrdiť vrtenie ani radosť.");
        }
      }
      const fa=faces[i-1],fb=faces[i];
      if(!fa || !fb || dt>.26 || !similar(fa,fb))continue;
      if(i>=2){
        const prior=faces[i-2];
        if(prior && a.at-run[i-2].at<=.26 && similar(prior,fa) && similar(prior,fb)){
          const earChange=(key:"earL"|"earR")=>{
            const x=prior[key],y=fa[key],z=fb[key];
            return x!==null && y!==null && z!==null && Math.abs(y-x)>.1 && Math.abs(z-x)>.1 && (z-x)*(y-x)>0;
          };
          const left=earChange("earL"),right=earChange("earR");
          const earInfo=(key:"earL"|"earR")=>{
            const side=(key==="earL"?fb.firstEarLeft:fb.secondEarLeft)?"vľavo":"vpravo";
            const change=(fb[key]!-prior[key]!)*Math.sign(fb.noseY);
            return side+" v obraze "+(change>0?"nižšie":"vyššie")+" o "+Math.round(Math.abs(change)*100)+" % rozostupu očí";
          };
          if((left || right) && prior.leftFirst===fa.leftFirst && fa.leftFirst===fb.leftFirst && Math.abs(fb.noseY)>.12)add("ears",i-2,i,left&&right?"Zmena polohy oboch ušníc":"Zmena polohy jednej ušnice",
            "Posun ušnice pretrval v dvoch snímkach · "+[left && earInfo("earL"),right && earInfo("earR")].filter(Boolean).join(", ")+ ".",
            "Môže ísť o orientáciu na zvuk. Pri zvesených ušiach sleduj aj koreň ucha a pohyb hlavy.");
          if(prior.mouthWidth!==null && fa.mouthWidth!==null && fb.mouthWidth!==null &&
             prior.lowerSpan!==null && fa.lowerSpan!==null && fb.lowerSpan!==null &&
             Math.max(Math.abs(fa.lowerSpan-prior.lowerSpan),Math.abs(fb.lowerSpan-prior.lowerSpan))<.07 &&
             Math.abs(fa.mouthWidth-prior.mouthWidth)>.12 && Math.abs(fb.mouthWidth-fa.mouthWidth)<.05){
            add("lips",i-2,i,fb.mouthWidth>prior.mouthWidth?"Širší obrys papule":"Užší obrys papule",
              "Šírka dolného obrysu tváre sa zmenila pri podobnej výške a polohe nosa.",
              "Z obrysu nevieme určiť napätie pyskov ani viditeľnosť zubov.");
          }
          if(prior.lowerSpan!==null && fa.lowerSpan!==null && fb.lowerSpan!==null &&
             prior.lowerOffset!==null && fa.lowerOffset!==null && fb.lowerOffset!==null &&
             Math.min(fa.lowerSpan,fb.lowerSpan)>prior.lowerSpan+.12 &&
             Math.min(fa.lowerOffset,fb.lowerOffset)>prior.lowerOffset+.045)
            add("jaw",i-2,i,"Možné otvorenie papule","Spodný obrys tváre sa zväčšil a jeho stred sa vzdialil od nosa.",
              "Môže ísť o otvorenie papule pri dýchaní alebo vydávaní zvuku.");
          const last=faces[i+1];
          if(prior.lowerSpan!==null && fa.lowerSpan!==null && fb.lowerSpan!==null && last && last.lowerSpan!==null &&
             prior.warmPatch===false && fa.warmPatch && fb.warmPatch && last?.warmPatch===false &&
             run[i+1].at-run[i-2].at<=.6 && run[i+1].at-b.at<=.26 && similar(prior,last) &&
             Math.min(fa.lowerSpan,fb.lowerSpan)>Math.max(prior.lowerSpan,last.lowerSpan)+.05)
            add("tongue",i-2,i+1,"Krátka ružová plocha pri papuli",
              "Pri zväčšení obrysu papule sa plocha objavila na dvoch snímkach a potom zmizla.",
              "Môže ísť o jazyk, ďasná alebo predmet. Olíznutie nosa sa tým nepotvrdilo.");
          if(prior.lowerSpan!==null && fa.lowerSpan!==null && fb.lowerSpan!==null && prior.lowerSpan-fa.lowerSpan>.1 && prior.lowerSpan-fb.lowerSpan>.1)
            add("jaw",i-2,i,"Zmenšenie obrysu papule","Zmenšila sa výška dolného obrysu tváre.",
              "Skontroluj dychčanie alebo prerušenie hry. Presné zatvorenie čeľuste sa nedá potvrdiť.");
        }
      }
      if(fa.eyeL>=.09 && fa.eyeR>=.09 && fb.eyeL<fa.eyeL*.65 && fb.eyeR<fa.eyeR*.65){
        for(let j=i+1;j<run.length;j++){
          const sample=faces[j];
          if(!sample || !similar(fa,sample) || run[j].at-run[j-1].at>.15 ||
             sample.eyeL>fa.eyeL*.7 || sample.eyeR>fa.eyeR*.7)break;
          if(run[j].at-b.at>=.45){
            add("lids",i,j,"Dlhšie privretie oboch očí","Oba očné obrysy zostali zúžené aspoň 0,45 sekundy.",
              "Môže ísť aj o reakciu na svetlo alebo prekrytie očí. Z priebehu nevieme určiť príčinu.");
            break;
          }
        }
      }
      const next=faces[i+1];
      if(dt>.09 || !next || run[i+1].at-b.at>.09 || !similar(fa,next) || Math.min(fa.eyeL,fa.eyeR)<.07)continue;
      eyeWindows++;
      const oneLeft=fb.eyeL<=fa.eyeL*.55 && fb.eyeR>=fa.eyeR*.85;
      const oneRight=fb.eyeR<=fa.eyeR*.55 && fb.eyeL>=fa.eyeL*.85;
      if((oneLeft || oneRight) && next.eyeL>=fa.eyeL*.85 && next.eyeR>=fa.eyeR*.85 &&
         fa.leftFirst===fb.leftFirst && fb.leftFirst===next.leftFirst)
        add("eyes",i-1,i+1,"Krátke zúženie oka "+(oneLeft===fb.leftFirst?"vľavo":"vpravo")+" v obraze",
          "Jeden očný obrys sa zúžil a obnovil, druhý zostal otvorený.",
          "Výsledok môže ovplyvniť prekrytie oka. Smer pohľadu ani úmysel nepoznáme.");
      if(fb.eyeL>fa.eyeL*.55 || fb.eyeR>fa.eyeR*.55)continue;
      for(let j=i+1;j<run.length && run[j].at-a.at<=.42;j++){
        const reopened=faces[j];
        if(!reopened || !similar(fa,reopened) || run[j].at-run[j-1].at>.09)break;
        if(reopened.eyeL>=fa.eyeL*.8 && reopened.eyeR>=fa.eyeR*.8){
          add("blink",i-1,j,"Možné žmurknutie","Oba očné obrysy sa zúžili a znovu rozšírili v priebehu "+Math.round((run[j].at-a.at)*1000)+" ms.",
            "Môže ísť o bežné zvlhčenie oka. Samotné žmurknutie nepotvrdzuje stres ani zámer upokojiť druhého psa.");
          break;
        }
      }
    }
  }
  return {items:out.sort((a,b)=>a.start-b.start),eyeWindows,bodyPairs};
}
