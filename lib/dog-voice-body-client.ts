import { followFeature, tailAxis } from "./dog-voice-tail";
import { focusTimes } from "./dog-voice-signals";
import { facialSampleTimes } from "./dog-voice-face-motion";
import { alignMuzzle } from "./dog-voice-timeline";
import { changedScene, patchDifference, trackDogs } from "./dog-communication-motion";
import { EXTENDED_CLIP_SECONDS } from "./dog-voice-lab";
import { seekVideo } from "./dog-voice-analysis-client";
import type { Box } from "./dog-voice-lab";
import { createCanineDetector, type SceneObject } from "./dog-voice-detector-client";
import { reconcileCanineAnatomy } from "./dog-voice-detector";
import { createAnatomyAnalyzer, type Anatomy } from "./dog-voice-anatomy-client";
import { createFaceAnalyzer, type FaceEstimate } from "./dog-voice-face-client";
export type BodyDetection = { box: Box; trackId?: number; score: number; anatomy?: Anatomy; face?: FaceEstimate };
export type BodyFrame = {
  at: number;
  /** Original image width/height; required for projected anatomical angles. */
  imageAspect?: number;
  cut?: boolean;
  tailAngle?: number;
  tip?: {x:number;y:number};
  tipSeed?: boolean;
  noseDelta?: number | null;
  deltaStart?: number;
  dogs: BodyDetection[];
  scene?: SceneObject[] | null;
};
export async function inspectBodyMedia(
  media: HTMLImageElement | HTMLVideoElement,
  signal: AbortSignal,
  progress: (value: number) => void,
  offset = 0,
  maxDuration = 30,
  soundTimes: readonly number[] = [],
  focus?: number,
  tipSeed?: {x:number;y:number},
): Promise<BodyFrame[]> {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const detector = await createCanineDetector(true);
  const result: BodyFrame[] = [];
  let anatomy: Awaited<ReturnType<typeof createAnatomyAnalyzer>> | null = null;
  let anatomyFailed = false;
  let facial: Awaited<ReturnType<typeof createFaceAnalyzer>> | null = null;
  let facialFailed = false;
  try {
    const isVideo = media instanceof HTMLVideoElement;
    const duration = isVideo
      ? Math.min(media.duration - offset, EXTENDED_CLIP_SECONDS, maxDuration)
      : 0;
    const width = isVideo ? media.videoWidth : media.naturalWidth;
    const height = isVideo ? media.videoHeight : media.naturalHeight;
    if (!width || !height || !Number.isFinite(duration))
      throw new Error("Záznam sa nepodarilo načítať.");
    const thumbnail = document.createElement("canvas");
    thumbnail.width = 32;
    thumbnail.height = 18;
    const context = thumbnail.getContext("2d", { willReadFrequently: true });
    let prior: Uint8ClampedArray | undefined;
    let previousPatch: Uint8ClampedArray | undefined;
    const patch = document.createElement("canvas");
    patch.width = 24;
    patch.height = 16;
    const pixelsNearNose = patch.getContext("2d", { willReadFrequently: true });
    const tracker=isVideo?document.createElement("canvas"):null;
    if(tracker){
      const factor=Math.min(1,420/Math.max(width,height));
      tracker.width=Math.round(width*factor);
      tracker.height=Math.round(height*factor);
    }
    const tipContext=tracker?.getContext("2d",{willReadFrequently:true});
    let feature:ReturnType<typeof followFeature>;
    const times = !isVideo ? [0] : focus === undefined ? facialSampleTimes(duration, soundTimes) : focusTimes(duration, focus);
    for (let i = 0; i < times.length; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const at = offset + times[i];
      if (isVideo) await seekVideo(media, at, signal);
      const dogs: BodyDetection[] = await detector.detect(media);
      const scene = detector.scene?.() ?? null;
      if (dogs.length && !anatomy && !anatomyFailed) {
        try {
          anatomy = await createAnatomyAnalyzer();
        } catch {
          anatomyFailed = true;
        }
      }
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      // Analyze each detected dog separately. No inferred identity between frames.
      if (anatomy)
        for (const dog of dogs) {
          if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
          try {
            dog.anatomy = await anatomy.analyze(media, dog.box);
          } catch {
            /* do not fabricate anatomy when inference fails */
          }
        }
      let cut = false;
      if (context && isVideo) {
        context.drawImage(media, 0, 0, 32, 18);
        const pixels = context.getImageData(0, 0, 32, 18).data;
        cut = changedScene(prior, pixels);
        prior = pixels;
      }
      // Crop rescue may find the same dog's head and torso independently.
      // Reconcile only when the localized anatomy agrees, before counts,
      // muzzle selection, identity tracks or intent inference consume it.
      const reconciled = reconcileCanineAnatomy(dogs, width / height);
      const eligible = reconciled.filter(dog => dog.score >= 0.45 && dog.anatomy?.points.some(p => p.id <= 2));
      if (eligible.length && !facial && !facialFailed) {
        try { facial = await createFaceAnalyzer(); } catch { facialFailed = true; }
      }
      if (facial) for (const dog of eligible.slice(0, 3)) {
        if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
        try { dog.face = await facial.analyze(media, dog.box, dog.score, dog.anatomy!.points) ?? undefined; }
        catch { /* Preserve body and sound when face inference is unavailable. */ }
      }
      const frame: BodyFrame = { at, imageAspect: width / height, dogs: reconciled, scene, cut };
      const nearSample=(i>0 && times[i]-times[i-1]<=.15) || times[i+1]-times[i]<=.15;
      if(tracker && tipContext && !tipSeed && nearSample && reconciled.length===1 && reconciled[0].score>=.6){
        const points=reconciled[0].anatomy?.points;
        const neck=points?.find(p=>p.id===3 && p.score>=.6),root=points?.find(p=>p.id===4 && p.score>=.6);
        if(neck && root && Math.abs(neck.x-root.x)*tracker.width>45){
          const {width:w,height:h}=tracker;
          try{
            tipContext.drawImage(media,0,0,w,h);
            frame.tailAngle=tailAxis(tipContext.getImageData(0,0,w,h).data,w,h,neck,root);
          }catch{ /* Optional visual evidence. */ }
        }
      }
      if(tracker && tipContext && tipSeed && focus!==undefined){
        const seed=Math.abs(times[i]-focus)<=.001;
        if(cut || reconciled.length!==1)feature=undefined;
        if(reconciled.length===1 && (seed || feature)){
          const {width:w,height:h}=tracker;
          try{
            tipContext.drawImage(media,0,0,w,h);
            feature=followFeature(tipContext.getImageData(0,0,w,h).data,w,h,seed?tipSeed:feature!.point,seed?undefined:feature!.pattern);
            if(feature){frame.tip=feature.point;frame.tipSeed=seed}
          }catch{feature=undefined}
        }
      }
      const roi = alignMuzzle({ at, dog: null, muzzle: null, motion: null }, frame).muzzle;
      if (roi && isVideo && pixelsNearNose && roi.w * width >= 24 && roi.h * height >= 16) {
        pixelsNearNose.drawImage(
          media,
          roi.x * width,
          roi.y * height,
          roi.w * width,
          roi.h * height,
          0,
          0,
          24,
          16,
        );
        const current = pixelsNearNose.getImageData(0, 0, 24, 16).data;
        if (previousPatch && !cut) {
          frame.noseDelta = patchDifference(previousPatch, current);
          frame.deltaStart = result.at(-1)?.at;
        }
        previousPatch = current;
      } else previousPatch = undefined;
      result.push(frame);
      progress(Math.round((100 * (i + 1)) / times.length));
    }
    const tracked = trackDogs(result);
    let tipTrack:number|undefined;
    for (const [index, frame] of tracked.entries()) {
      if(frame.tipSeed)tipTrack=frame.dogs[0]?.trackId;
      if(!tipTrack || frame.dogs[0]?.trackId!==tipTrack || !frame.tip || !(frame.dogs[0]?.score>=.55)){
        tipTrack=undefined;
        delete frame.tip;
      }
      if (frame.dogs[0]?.trackId !== tracked[index - 1]?.dogs[0]?.trackId) {
        delete frame.noseDelta;
        delete frame.deltaStart;
      }
    }
    return tracked;
  } finally {
    try { facial?.close(); } catch { /* released runtime */ }
    try {
      await anatomy?.close();
    } catch {
      /* released runtime */
    }
    try {
      detector.close();
    } catch {
      /* failed graphics context */
    }
  }
}

