"use client";
import {useState,useRef,useEffect} from "react";
import styles from "./admin-media-library.module.css";
/** Edit a new variant, never mutate an immutable public R2 object. */
export function AdminMediaTransform({source,name,disabled,onSave}:{source:string;name:string;disabled:boolean;onSave:(file:File)=>Promise<void>}){
  const [open,setOpen]=useState(false);const [rotation,setRotation]=useState(0);const [crop,setCrop]=useState(100);
  const [maxSide,setMaxSide]=useState(1600);const [pending,setPending]=useState(false);const [error,setError]=useState("");
  const [preview,setPreview]=useState("");const generation=useRef(0);
  const canvasRef=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    if(!open)return;
    const generationId=++generation.current;let active=true;
    const image=new Image();image.src=source;
    void image.decode().then(()=>{
      if(!active||generationId!==generation.current)return;
      const canvas=canvasRef.current;if(!canvas)return;
      const sw=Math.max(1,Math.round(image.naturalWidth*crop/100)),sh=Math.max(1,Math.round(image.naturalHeight*crop/100));
      const scale=Math.min(1,maxSide/Math.max(sw,sh));const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
      const swap=rotation%180!==0;canvas.width=swap?h:w;canvas.height=swap?w:h;
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("Editor nie je dostupný.");
      ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);
      ctx.drawImage(image,(image.naturalWidth-sw)/2,(image.naturalHeight-sh)/2,sw,sh,-w/2,-h/2,w,h);
      setPreview(canvas.width+" × "+canvas.height+" px");setError("");
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:"Náhľad zlyhal.");});
    return()=>{active=false;};
  },[open,source,crop,rotation,maxSide]);
  async function save(){
    const canvas=canvasRef.current;if(!canvas||!preview||error||pending)return;
    setPending(true);
    try{
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("Export zlyhal.")),"image/webp",.9));
      const ext=blob.type==="image/webp"?"webp":"png";
      await onSave(new File([blob],name.replace(/\.[^.]+$/,"")+"-uprava."+ext,{type:blob.type}));
      setOpen(false);
    }catch(e){setError(e instanceof Error?e.message:"Uloženie zlyhalo.");}finally{setPending(false);}
  }
  return <div className={styles.transform}>
    <button type="button" disabled={disabled||pending} onClick={()=>{setOpen(v=>!v);setPreview("");setError("");}}>{open?"Zavrieť úpravy":"Orezať / otočiť / zmeniť rozmery"}</button>
    {open&&<><canvas ref={canvasRef} className={styles.transformPreview} aria-label="Náhľad upravenej fotografie"/>
      <small>{preview||"Pripravujem náhľad…"}</small>
      <label>Stredový výrez · {crop}%<input type="range" min="20" max="100" step="5" value={crop} disabled={pending} onChange={e=>{setPreview("");setCrop(Number(e.target.value));}}/></label>
      <label>Najdlhšia strana<select value={maxSide} disabled={pending} onChange={e=>{setPreview("");setMaxSide(Number(e.target.value));}}>{[320,640,1080,1350,1600,1920,2400].map(n=><option key={n} value={n}>{n} px</option>)}</select></label>
      <div className={styles.transformActions}><button type="button" disabled={pending} onClick={()=>{setPreview("");setRotation(v=>(v+90)%360);}}>Otočiť 90°</button><button type="button" disabled={pending||!preview||!!error} onClick={()=>void save()}>{pending?"Ukladám…":"Uložiť ako nový obrázok"}</button></div>
      {error&&<p role="alert">{error}</p>}
      <small>Originál ani jeho existujúce použitia sa nemenia.</small></>}
  </div>;
}
