"use client";
import {useEffect,useRef,useState} from "react";
import {createVoiceClassifier} from "@/lib/dog-voice-analysis-client";
import {createCanineDetector} from "@/lib/dog-voice-detector-client";
import {prepareDogAudioWindow, MIN_DOG_AUDIO_RMS, chooseDogAudioResult, acousticFeatures, vocalNames, type VocalEvent} from "@/lib/dog-voice-lab";
import {competingSounds} from "@/lib/dog-communication-sound";
import {automaticMoment,speechMoment} from "@/lib/dog-voice-automatic";
import {liveContext} from "@/lib/dog-voice-live-context";
import type {BodyFrame} from "@/lib/dog-voice-body-client";
import {sceneNames} from "@/lib/dog-voice-body";
import styles from "./admin-dog-voice-lab.module.css";

export function LiveVoice({disabled}:{disabled:boolean}){
  const [active,setActive]=useState(false);
  const [camera,setCamera]=useState(false);
  const [status,setStatus]=useState("");
  const [history,setHistory]=useState<{at:number;line:string}[]>([]);
  const [image,setImage]=useState("");
  const video=useRef<HTMLVideoElement>(null);
  const stop=useRef<null|(()=>void)>(null);
  useEffect(()=>()=>stop.current?.(),[]);
  useEffect(()=>{if(disabled)stop.current?.()},[disabled]);
  async function start(withVideo:boolean){
    if(stop.current || disabled)return;
    let stream:MediaStream|undefined, context:AudioContext|undefined;
    let classifier:Awaited<ReturnType<typeof createVoiceClassifier>>|undefined;
    let detector:Awaited<ReturnType<typeof createCanineDetector>>|undefined;
    let processor:ScriptProcessorNode|undefined;
    let closed=false, busy=false;
    const hidden=()=>{if(document.hidden)finish()};
    const finish=()=>{
      if(closed)return;
      closed=true;stop.current=null;
      document.removeEventListener("visibilitychange",hidden);
      window.removeEventListener("pagehide",finish);
      if(processor){processor.onaudioprocess=null;processor.disconnect()}
      stream?.getTracks().forEach(t=>t.stop());
      if(video.current)video.current.srcObject=null;
      void context?.close().catch(()=>{});
      classifier?.close();
      if(!busy)detector?.close();
      setActive(false);setCamera(false);setImage("");setStatus("Živá analýza je vypnutá.");
    };
    stop.current=finish;
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("pagehide",finish);
    setHistory([]);setActive(true);setCamera(withVideo);setStatus("Čakám na povolenie zariadenia…");
    try{
      context=new AudioContext();
      const ready=context.resume();
      void ready.catch(()=>{});
      stream=await navigator.mediaDevices.getUserMedia({audio:true,video:withVideo?{facingMode:{ideal:"environment"},width:{ideal:640}}:false});
      if(closed){stream.getTracks().forEach(t=>t.stop());return}
      for(const t of stream.getTracks())t.addEventListener("ended",finish,{once:true});
      await ready;
      if(closed)return;
      if(withVideo && video.current){video.current.srcObject=stream;await video.current.play()}
      if(closed)return;
      setStatus("Pripravujem rozpoznávanie zvuku…");
      classifier=await createVoiceClassifier();
      if(closed){classifier.close();return}
      if(withVideo){
        void createCanineDetector(true).then(d=>{
          if(closed)d.close();else detector=d;
        }).catch(()=>{if(!closed)setImage("Rozbor obrazu nie je dostupný.")});
      }
      const rate=context.sampleRate;
      const source=context.createMediaStreamSource(stream);
      processor=context.createScriptProcessor(4096,1,1);
      const muted=context.createGain();
      muted.gain.value=0;
      const ring=new Float32Array(Math.round(.975*rate));
      let filled=0, step=0, last=-5, nextFrame=0;
      const recent:VocalEvent[]=[];
      const views:BodyFrame[]=[];
      const shot=document.createElement("canvas");
      const inspect=async(at:number)=>{
        if(!video.current || !detector || busy || closed || video.current.readyState<2)return;
        busy=true;
        try{
          const el=video.current;
          if(!el.videoWidth || !el.videoHeight)return;
          shot.width=Math.min(640,el.videoWidth);
          shot.height=Math.max(1,Math.round(el.videoHeight*shot.width/el.videoWidth));
          const ctx=shot.getContext("2d");
          if(!ctx)return;
          ctx.drawImage(el,0,0,shot.width,shot.height);
          const dogs=await detector.detect(shot);
          if(!closed){
            const scene=detector.scene?.();
            views.push({at,dogs,scene});
            if(views.length>2)views.shift();
            const objects=[...new Set(scene?.map(o=>sceneNames[o.kind])??[])];
            setImage(["Psov v zábere: "+dogs.length,...objects].join(" · "));
          }
        }catch{views.length=0;if(!closed)setImage("Obraz sa nepodarilo rozpoznať.")}
        finally{busy=false;if(closed)detector.close()}
      };
      setStatus("Počúvam…");
      processor.onaudioprocess=e=>{
        if(closed || !classifier)return;
        try{
          const part=e.inputBuffer.getChannelData(0);
          ring.copyWithin(0,part.length);
          ring.set(part,ring.length-part.length);
          filled+=part.length;step+=part.length;
          if(filled<ring.length || step<rate*.45)return;
          step=0;
          const now=filled/rate;
          if(now>=nextFrame){nextFrame=now+.65;void inspect(now)}
          // Average each source interval into a 16 kHz sample.
          const pcm=new Float32Array(15600);
          for(let i=0;i<pcm.length;i++){
            const a=Math.floor(i*ring.length/pcm.length),b=Math.floor((i+1)*ring.length/pcm.length);
            for(let k=a;k<b;k++)pcm[i]+=ring[k]/(b-a);
          }
          const {clean,boosted,energy}=prepareDogAudioWindow(pcm);
          const classify=(input:Float32Array)=>classifier!.classify(input,16000)[0]?.classifications[0]?.categories??[];
          const raw=energy>=MIN_DOG_AUDIO_RMS?classify(clean):[];
          const result=chooseDogAudioResult(raw,boosted?classify(boosted):[]);
          if(!result.vocal){
            if(now-last>1.8)setStatus("Počúvam…");
            return;
          }
          const mix=competingSounds(raw);
          const event={...result,vocal:result.vocal,start:now-.49,end:now,energy,acoustic:acousticFeatures(clean)};
          if(now-last>3 || mix.length)recent.length=0;
          const previous=recent.at(-1);
          if(previous?.vocal===event.vocal && now-last<.8){
            previous.end=now;
            previous.score=Math.max(previous.score,event.score);
            last=now;
            return;
          }
          last=now;
          if(recent.length>=10)recent.shift();
          recent.push(event);
          const rawLine=automaticMoment(event,{events:recent,offset:0,frames:[],interference:mix});
          const line=speechMoment(event,rawLine,!!mix.length,{index:recent.length-1,previous});
          const visual=liveContext(views,event,!!mix.length);
          const text=visual ? "Štekot · „"+visual.line+"“ · odhad podľa obrazu ("+visual.object+")" : mix.length?"Zmiešaný zvuk · zdroj je neistý":vocalNames[event.vocal]+" · „"+line.caption+"“";
          setStatus(text);
          setHistory(entries=>[...entries.slice(-5),{at:now,line:text}]);
          if(mix.length)recent.length=0;
        }catch{finish();setStatus("Spracovanie sa prerušilo. Skús analýzu zo súboru.")}
      };
      source.connect(processor);processor.connect(muted);muted.connect(context.destination);
    }catch{
      if(!closed){finish();setStatus("Zariadenie alebo model nie je dostupný. Skontroluj povolenia alebo vyber súbor.")}
    }
  }
  return <section aria-label="Živý Psí hlas">
    <p>Živé titulky · experiment. Zvuk sa spracuje v zariadení. Pri opakovanom zábere jedného psa môže titulok zohľadniť aj predmety v jeho blízkosti. Pri skrytí stránky sa prenos zastaví.</p>
    <div className={styles.actions}>
      {active ? <button type="button" onClick={()=>stop.current?.()}>Zastaviť živú analýzu</button> : <>
        <button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void start(false)}>Zapnúť mikrofón</button>
        <button type="button" className={styles.secondary} disabled={disabled} onClick={()=>void start(true)}>Zapnúť kameru a mikrofón</button>
      </>}
    </div>
    {camera && <video ref={video} muted playsInline autoPlay style={{display:camera?"block":"none",width:"100%",maxHeight:320}}/>}
    <strong role="status">{status}</strong>
    {image && <p>{image}</p>}
    {history.length>0 && <details className={styles.moment}>
      <summary>Posledné živé titulky · {history.length}</summary>
      {history.map(x=><p key={x.at}>{x.at.toFixed(1)} s · {x.line}</p>)}
      <button type="button" className={styles.secondary} onClick={()=>setHistory([])}>Vymazať prepis</button>
    </details>}
  </section>;
}
