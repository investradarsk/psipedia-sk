import type { BodyFrame, BodyDetection } from "./dog-voice-body-client";
import type { Box } from "./dog-voice-lab";
import type { FaceEstimate } from "./dog-voice-face-client";

/** Preserve the 2 Hz body grid; add bounded, genuinely decoded frames around calls.
 * This is a sampling schedule, not interpolated landmarks. */
export function facialSampleTimes(duration: number, anchors: readonly number[]) {
  const times = Array.from({length: Math.max(1, Math.ceil(duration * 2))}, (_, i) => i / 2);
  const centers = [...new Set(anchors.filter(t => Number.isFinite(t) && t >= 0 && t < duration))].sort((a,b)=>a-b);
  let added = 0;
  // Cover up to eight separate acoustic anchors across the clip, not just its start.
  const selected = centers.length <= 8 ? centers : Array.from({length:8},(_,i)=>centers[Math.round(i*(centers.length-1)/7)]);
  for (const delta of [0, -.125, .125, -.25, .25]) {
    for (const center of selected) {
      const t = Math.round((center+delta)*1000)/1000;
      if (added >= 24) break;
      if (t >= 0 && t < duration-.03 && times.every(at=>Math.abs(at-t)>=.075)) {
        times.push(t); added++;
      }
    }
  }
  // Use spare capacity near the first sound. Preserve the existing coverage
  // and cap the total detector cost even for a long sequence of barks.
  if(selected.length)for(const step of [0,-1,1,-2,2,-3,3,-4,4]){
    const t=Math.round((selected[0]+step*.04)*1000)/1000;
    if(added<24 && t>=0 && t<duration-.03 && times.every(at=>Math.abs(at-t)>=.03)){
      times.push(t); added++;
    }
  }
  // Silent clips have no acoustic anchors. Include one short burst in
  // the middle so alternating paws can be detected without a manual seek.
  if(!selected.length && duration>=1.5){
    const center=Math.round(duration)*.5;
    for(const delta of [-.4,-.3,-.2,-.1,.1,.2,.3,.4]){
      const t=Math.round((center+delta)*10)/10;
      if(t>=0 && t<duration-.03)times.push(t);
    }
  }
  return times.sort((a,b)=>a-b);
}

function reliablePoints(face: FaceEstimate, ids: readonly number[]) {
  const points = ids.map(id=>face.points.find(p=>p.id===id && p.agreement<=.06 && Number.isFinite(p.x) && Number.isFinite(p.y)));
  return points.every(p=>p !== undefined) ? points as NonNullable<typeof points[number]>[] : null;
}

/** Use the actual lower face contour instead of a rectangle centered on a nose.
 * It remains a projected region; it is not an inner-mouth segmentation. */
export function facialMuzzleRegion(face: FaceEstimate): Box | null {
  const mouth = face.points.filter(p=>p.id>=32 && p.id<46 && p.agreement<=.06 && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (mouth.length<10) return null;
  const left=Math.min(...mouth.map(p=>p.x)), right=Math.max(...mouth.map(p=>p.x));
  const top=Math.min(...mouth.map(p=>p.y)), bottom=Math.max(...mouth.map(p=>p.y));
  if (right-left<face.box.w*.1 || bottom-top<face.box.h*.05) return null;
  const padX=(right-left)*.18, padY=(bottom-top)*.22;
  const x=Math.max(0,face.box.x,left-padX), y=Math.max(0,face.box.y,top-padY);
  const r=Math.min(1,face.box.x+face.box.w,right+padX), b=Math.min(1,face.box.y+face.box.h,bottom+padY);
  return r>x && b>y ? {x,y,w:r-x,h:b-y} : null;
}

const eyesLeft=[16,18,20,22], eyesRight=[17,19,21,23];
const noseIds=[24,25,26,27,28,29,30,31];
const mouthIds=Array.from({length:14},(_,i)=>32+i);

type Projected = {x:number;y:number};
function center(ps: readonly Projected[]) {
  return {x:ps.reduce((s,p)=>s+p.x,0)/ps.length,y:ps.reduce((s,p)=>s+p.y,0)/ps.length};
}

/** Translation, in-plane roll and uniform zoom cancel in eye-relative coordinates.
 * Eyes and nose anchor the upper face independently of the lower contour. A turn in
 * depth is screened via the nose reference, not mistaken for jaw movement. */
export function faceMotionGeometry(dog: BodyDetection, aspect: number) {
  const face=dog.face;
  if (!face || !Number.isFinite(aspect) || aspect<=0) return null;
  const l=reliablePoints(face,eyesLeft), r=reliablePoints(face,eyesRight);
  const nose=reliablePoints(face,noseIds), mouth=reliablePoints(face,mouthIds);
  if (!l || !r || !nose) return null;
  const a=center(l), b=center(r);
  const dx=(b.x-a.x)*aspect, dy=b.y-a.y, scale=Math.hypot(dx,dy);
  if(scale<.025 || scale<face.box.w*aspect*.12) return null;
  const origin={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const local=(p:Projected)=>{
    const x=(p.x-origin.x)*aspect,y=p.y-origin.y;
    return {x:(x*dx+y*dy)/(scale*scale),y:(y*dx-x*dy)/(scale*scale)};
  };
  const n=nose.map(local), m=mouth?.map(local), nc=center(n);
  const span=(ps:Projected[],axis:"x"|"y")=>Math.max(...ps.map(p=>p[axis]))-Math.min(...ps.map(p=>p[axis]));
  // Eye label ordering may reverse the local vertical axis; compare distances.
  const ear=(side:number)=>{
    const points=reliablePoints(face,Array.from({length:7},(_,i)=>i*2+side));
    return points?{y:center(points.map(local)).y,left:center(points).x<origin.x}:null;
  };
  const first=ear(0),second=ear(1);
  return {leftFirst:a.x<b.x,eyeL:span(l.map(local),"y"),eyeR:span(r.map(local),"y"),
    earL:first?.y??null,earR:second?.y??null,firstEarLeft:first?.left,secondEarLeft:second?.left,warmPatch:face.warmPatch,noseX:nc.x,noseY:nc.y,noseWidth:span(n,"x"),
    mouthWidth:m?span(m,"x"):null,lowerSpan:m?span(m,"y"):null,lowerOffset:m?Math.abs(center(m).y-nc.y):null,scale};
}

export function faceMotionAtSound(frames: readonly BodyFrame[], start: number, end: number) {
  if (!Number.isFinite(start)||!Number.isFinite(end)||end<=start) return null;
  const local=frames.filter(f=>f.at>=start-.30 && f.at<=end+.30);
  const ids=new Set(local.flatMap(f=>f.dogs.flatMap(d=>d.trackId===undefined?[]:[d.trackId])));
  const ambiguous=local.some(f=>f.dogs.length!==1)||ids.size!==1;
  const tracks=[...ids].flatMap(id=>{
    const comparable:{start:number;end:number;delta:number;offsetDelta:number;overlap:boolean;eyes:number;ears:number|null;warm:boolean}[]=[];
    for(let i=1;i<local.length;i++){
      const left=local[i-1],right=local[i],dt=right.at-left.at;
      if(right.cut||dt<=0||dt>.28||!left.imageAspect||left.imageAspect!==right.imageAspect)continue;
      // Do not link across overlaps, missing detections or unresolved identities.
      const leftMatches=left.dogs.filter(d=>d.trackId===id),rightMatches=right.dogs.filter(d=>d.trackId===id);
      if(leftMatches.length!==1||rightMatches.length!==1)continue;
      const a=faceMotionGeometry(leftMatches[0],left.imageAspect),b=faceMotionGeometry(rightMatches[0],right.imageAspect);
      if(!a||!b||a.lowerSpan===null||b.lowerSpan===null||a.lowerOffset===null||b.lowerOffset===null)continue;
      if(Math.hypot(a.noseX-b.noseX,a.noseY-b.noseY)>.12 || Math.abs(a.noseWidth-b.noseWidth)>.12 ||
         Math.max(a.scale,b.scale)/Math.min(a.scale,b.scale)>1.35)continue;
      comparable.push({start:left.at,end:right.at,
        eyes:Math.max(Math.abs(a.eyeL-b.eyeL),Math.abs(a.eyeR-b.eyeR)),
        ears:a.earL!==null && a.earR!==null && b.earL!==null && b.earR!==null
          ?Math.max(Math.abs(a.earL-b.earL),Math.abs(a.earR-b.earR)):null,
        warm:a.warmPatch===true && b.warmPatch===true,delta:Math.abs(a.lowerSpan-b.lowerSpan),
        offsetDelta:Math.abs(a.lowerOffset-b.lowerOffset),overlap:left.at<end && right.at>start});
    }
    const during=comparable.filter(p=>p.overlap);
    if(!during.length)return [];
    // A single large jump can be detector noise. Require neighbouring comparable
    // intervals and lower contour displacement and span to agree.
    const strong=during.filter(p=>p.delta>=.10 && p.offsetDelta>=.045);
    const supported=strong.filter(p=>comparable.some(q=>q!==p && q.delta>=.035 &&
      (Math.abs(q.end-p.start)<.001 || Math.abs(q.start-p.end)<.001)));
    const strongest=supported.sort((a,b)=>b.delta-a.delta)[0];
    const earChanges=during.flatMap(x=>x.ears===null?[]:[x.ears]);
    return [{id,eyes:during.length>=2?Math.round(Math.max(...during.map(x=>x.eyes))*100):null,
      ears:earChanges.length>=2?Math.round(Math.max(...earChanges)*100):null,
      warm:during.some(x=>x.warm),intervals:during.length,change:Math.round(Math.max(...during.map(p=>p.delta))*100),
      observed:!!strongest,at:strongest ? (strongest.start+strongest.end)/2 : null,
      interval:strongest ? [strongest.start,strongest.end] as const : null}];
  });
  return tracks.length ? {tracks,ambiguous} : null;
}

export function faceMotionEvidence(result: ReturnType<typeof faceMotionAtSound>, mixed=false) {
  if(mixed)return "Súbežné zvuky: pohyb papule nepotvrdzuje pôvodcu.";
  if(!result)return "Chýbajú porovnateľné detailné snímky papule pri zvuku.";
  if(result.ambiguous){
    const candidates=result.tracks.filter(t=>t.observed).map(t=>"stopa "+t.id);
    return (candidates.length ? "Zmena kontúry v čase zvuku: "+candidates.join(", ")+". " : "") +
      "Sledovanie psa nie je jednoznačné; pohyb nemožno priradiť pôvodcovi zvuku.";
  }
  const t=result.tracks[0];
  const measurement = "Najväčšia zmena výšky obrysu: " + t.change + " % rozostupu očí. ";
  return t.observed
    ? "V čase zvuku sa mení obrys papule a brady (" + t.intervals + " porovnateľných intervalov). " + measurement + "Časová zhoda nie je potvrdenie pôvodcu."
    : "Porovnané intervaly papule: " + t.intervals + ". " + measurement + "Výrazná súvislá zmena sa nepotvrdila; zvuk môže vzniknúť aj bez nej.";
}

export function contourEvidence(result:ReturnType<typeof faceMotionAtSound>){
  if(!result || result.ambiguous || result.tracks.length!==1)return [];
  const t=result.tracks[0];
  const values=["papuľa a brada "+t.change+" %"];
  if(t.eyes!==null)values.push("výška obrysu oka "+t.eyes+" %");
  if(t.ears!==null)values.push("poloha stredu ušnice "+t.ears+" %");
  return ["Najväčšia zmena medzi blízkymi snímkami v pomere k rozostupu očí: "+values.join(", ")+".",
    ...(t.warm?["V dolnej časti papule je opakovane viditeľná ružovkastá plocha. Môže ísť o jazyk, ďasná alebo predmet."]:[])];
}
