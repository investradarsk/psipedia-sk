"use client";
import { AdminMediaPicker } from "@/components/admin-media-picker";
import { loadAdminLibraryFile } from "@/lib/admin-media-selection";

import {useCallback, useEffect, useRef, useState} from "react";
import {useDropzone} from "react-dropzone";
import {FacebookProfileIntroCanvas} from "./facebook-profile-intro-canvas";
import {removeEdgeWhite,suggestedLogoCrop} from "./facebook-profile-logo-processing";
import {
  DEFAULT_PROFILE_LAYOUT,DEFAULT_PROFILE_LOGO_OPTIONS,PROFILE_PARTS,constrainProfilePlacement,
  type ProfilePart,type ProfileLayout,type ProfileLogoOptions,type ProfilePlacement,
  type ProfileLogoShape,
} from "./facebook-profile-intro-layout";
import {FacebookKonvaCanvas, DEFAULT_TEXT_APPEARANCE, type TextAppearance, type GraphicCanvasHandle, type GraphicPart, type ExtraText, type ExtraTextId, type GraphicShape, type GraphicShapeId, type GraphicShapeKind, type GraphicSettings, type GraphicTemplate, type GraphicFormat} from "./facebook-konva-canvas";
import {
  MAX_PHOTO_OVERLAY_START,
  photoOverlayColor,
  photoOverlayStart,
} from "./facebook-photo-overlay";
import styles from "./admin-facebook-graphic-editor.module.css";
import {communityGraphicPreset} from "./facebook-community-template";
import {readStudioTemplates,writeStudioTemplates,readStudioProject,writeStudioProject,type StudioTemplate} from "./facebook-studio-storage";

type Template = GraphicTemplate | "profile";
type Format = GraphicFormat;
type Settings = GraphicSettings;
const TEMPLATES: { id: Template; name: string; description: string }[] = [
  {id:"gradient",name:"01 · Redakčná fotografia",description:"Jemný stmavovací prechod a čitateľný nadpis"},
  {id:"panel",name:"02 · Zelený titulok",description:"Výrazný tmavozelený panel na fotografii"},
  {id:"editorial",name:"03 · Krémový redakčný pás",description:"Svetlá karta s tehlovočerveným akcentom"},
  {id:"clean",name:"04 · Čistá kompozícia",description:"Minimalistická fotografia a svetlá textová karta"},
  {id:"split",name:"05 · Delená kompozícia",description:"Fotografia s oddelenou tmavozelenou spodnou sekciou"},
  {id:"profile",name:"06 · Predstavujeme profil",description:"Jednotná grafika s hlavným obrázkom profilu"},
  {id:"community",name:"07 · Komunitná výzva",description:"Veľký krémový nadpis, tehlová linka, fotografia a psipedia.sk dole"},
];
const SHAPE_OPTIONS: {kind:GraphicShapeKind;label:string;icon:string;width:number;height:number;radius:number}[]=[
  {kind:"rectangle",label:"Obdĺžnik",icon:"▰",width:540,height:260,radius:0},
  {kind:"band",label:"Farebný pás",icon:"▬",width:1080,height:160,radius:0},
  {kind:"ellipse",label:"Kruh / elipsa",icon:"●",width:280,height:280,radius:0},
  {kind:"line",label:"Čiara",icon:"━",width:500,height:10,radius:5},
  {kind:"triangle",label:"Trojuholník",icon:"▲",width:300,height:280,radius:0},
];
const BRAND_COLORS=["#36735e","#235743","#102f26","#b44939","#f7f2e9","#ffffff","#000000"];
const MAX_BYTES = 8 * 1024 * 1024;
const PROFILE_LAYOUT_KEY="psipedia-facebook-profile-intro-v3";
async function loadProfileImageFile(source:string,signal?:AbortSignal):Promise<File>{
  const url=new URL(source,window.location.origin);
  if(url.origin!==window.location.origin||!url.pathname.startsWith("/media/facebook-images/"))
    throw Error("Hlavný obrázok musí byť uložený na Psipedia.sk. Nahraj ho ručne.");
  const response=await fetch(url.pathname+url.search,{
    credentials:"same-origin",cache:"no-store",signal,
  });
  if(!response.ok)throw Error("Hlavný obrázok sa nepodarilo načítať. Nahraj ho ručne.");
  const blob=await response.blob();
  const mime=blob.type.split(";")[0].toLowerCase();
  if(!blob.size||blob.size>MAX_BYTES||!["image/jpeg","image/png","image/webp"].includes(mime))
    throw Error("Hlavný obrázok musí byť JPG, PNG alebo WebP do 8 MB.");
  return new File([blob],"hlavny-obrazok-profilu",{type:mime});
}


function TextAppearanceControls({value,onChange,allowTemplate=false}:{value:TextAppearance;onChange:(patch:Partial<TextAppearance>)=>void;allowTemplate?:boolean}){
  const ranges = [
    ["spacing","Medzery medzi písmenami",-5,30,0.5],
    ["lineHeight","Riadkovanie",0.8,2.5,0.05],
    ["opacity","Priehľadnosť textu (%)",0,100,1],
    ["strokeWidth","Hrúbka obrysu",0,16,1],
    ["shadowBlur","Rozmazanie tieňa",0,50,1],
    ["shadowOffset","Posun tieňa",-30,30,1],
    ["shadowOpacity","Priehľadnosť tieňa (%)",0,100,1],
  ] as const;
  const backgroundRanges = [
    ["backgroundOpacity","Priehľadnosť pozadia (%)",0,100],
    ["paddingX","Vodorovné odsadenie",0,100],
    ["paddingY","Zvislé odsadenie",0,100],
    ["radius","Zaoblenie rohov",0,100],
  ] as const;
  return <div className={styles.profileAdjust}>
    <strong>Efekty textu</strong>
    <div className={styles.dual}>
      {ranges.map(([key,label,min,max,step])=><label key={key}>{label} · {value[key]}<input type="range" min={min} max={max} step={step} value={value[key]} onChange={event=>onChange({[key]:Number(event.target.value)})}/></label>)}
      <label>Farba obrysu<input type="color" value={value.strokeColor} onChange={event=>onChange({strokeColor:event.target.value})}/></label>
      <label>Farba tieňa<input type="color" value={value.shadowColor} onChange={event=>onChange({shadowColor:event.target.value})}/></label>
      <label>Dekorácia<select value={value.decoration} onChange={event=>onChange({decoration:event.target.value as TextAppearance["decoration"]})}>
        <option value="">Bez dekorácie</option><option value="underline">Podčiarknutie</option><option value="line-through">Prečiarknutie</option>
      </select></label>
    </div>
    <strong>Pozadie za textom</strong>
    <label>Typ pozadia<select value={value.background} onChange={event=>onChange({background:event.target.value as TextAppearance["background"]})}>
      {allowTemplate&&<option value="template">Predvolené podľa šablóny</option>}
      <option value="none">Bez pozadia</option><option value="box">Obdĺžnik podľa textu</option><option value="band">Pás na šírku textového bloku</option>
    </select></label>
    {(value.background==="box"||value.background==="band")&&<div className={styles.dual}>
      <label>Farba pozadia<input type="color" value={value.backgroundColor} onChange={event=>onChange({backgroundColor:event.target.value})}/></label>
      {backgroundRanges.map(([key,label,min,max])=><label key={key}>{label} · {value[key]}<input type="range" min={min} max={max} value={value[key]} onChange={event=>onChange({[key]:Number(event.target.value)})}/></label>)}
    </div>}
  </div>;
}

export function AdminFacebookGraphicEditor({
  initialTitle,
  initialPhotoUrl,
  draftKey,
  initialProfileCategory,
  initialProfileImageUrl,
  onReloadProfileImage,
  onUse,
  onCancel,
}: {
  initialTitle: string;
  initialPhotoUrl?: string;
  draftKey?: string;
  initialProfileCategory?: string;
  initialProfileImageUrl?: string;
  onReloadProfileImage?: ()=>Promise<string>;
  onUse: (file: File, title: string) => Promise<boolean|string>;
  onCancel: () => void;
}) {
  const [settings, setSettings] = useState<Settings>({
    template: "gradient",
    extraTexts: [],
    shapes: [],
    layerOrder: ["headline","logo"],
    headlineDecoration: "",
    headlineHidden: false,
    headlineLocked: false,
    logoLocked: false,
    format: "portrait",
    title: initialTitle && initialTitle !== "Nový príspevok" ? initialTitle : "5 tipov, ako lepšie porozumieť svojmu psovi",
    emphasis: "",
    fontSize: 74,
    fontFamily: "Arial",
    fontStyle: "bold",
    textAlign: "left",
    lineHeight: 1.12,
    textColor: "",
    emphasisColor: "#c93624",
    logoOpacity: 100,
    headlineX: 50,
    headlineY: 75,
    zoom: 100,
    photoX: 0,
    photoY: 0,
    photoFit: "cover",
    overlay: 70,
    showBrand: true,
    logoStyle: "pill",
    logoX: 0,
    logoY: 0,
    logoScale: 100,
  });
  const [selectedTemplate,setSelectedTemplate]=useState<Template>("gradient");
  const [error, setError] = useState("");
  const [tool,setTool]=useState<"templates"|"photo"|"text"|"background"|"logo"|"layers"|"shapes">("templates");
  const [past,setPast]=useState<Settings[]>([]);
  const [future,setFuture]=useState<Settings[]>([]);
  const titleRef=useRef<HTMLTextAreaElement>(null);
  const [selectedExtra,setSelectedExtra]=useState<ExtraTextId|null>(null);
  const [selectedShape,setSelectedShape]=useState<GraphicShapeId|null>(null);
  const selectPart=useCallback((part:GraphicPart)=>{
    if(part==="headline"){setSelectedExtra(null);setTool("text");}
    else if(part==="logo")setTool("logo");
    else if(part==="photo")setTool("photo");
    else if(part.startsWith("shape:")){setSelectedShape(part as GraphicShapeId);setTool("shapes");}
    else{setSelectedExtra(part as ExtraTextId);setTool("text");}
  },[]);
  const [profileLayout,setProfileLayout]=useState<ProfileLayout>(DEFAULT_PROFILE_LAYOUT);
  const [profileOptions,setProfileOptions]=useState<ProfileLogoOptions>(DEFAULT_PROFILE_LOGO_OPTIONS);
  const [selectedProfilePart,setSelectedProfilePart]=useState<ProfilePart|null>(null);
  const [fullPreview,setFullPreview]=useState(false);
  const [imageReloading,setImageReloading]=useState(false);
  const [profileHistory,setProfileHistory]=useState<Array<{layout:ProfileLayout;options:ProfileLogoOptions}>>([]);
  const restoreReady=useRef(false);
  useEffect(()=>{
    const task=window.setTimeout(()=>{
      try{
        const stored=window.localStorage.getItem(PROFILE_LAYOUT_KEY);
        if(stored){
          const parsed=JSON.parse(stored) as {layout?:Partial<ProfileLayout>;options?:Partial<ProfileLogoOptions>};
          if(parsed.layout&&PROFILE_PARTS.every(part=>{
            const p=parsed.layout?.[part.id];
            return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.scale);
          })){
            const cleaned={} as ProfileLayout;
            for(const part of PROFILE_PARTS)cleaned[part.id]=constrainProfilePlacement(parsed.layout[part.id]!);
            setProfileLayout(cleaned);
          }
          if(parsed.options){
            const o=parsed.options;
            if(["circle","rounded","square","none"].includes(o.shape||""))setProfileOptions(old=>({
              ...old,...Object.fromEntries(Object.entries(o).filter(([key,value])=>
                key==="shape"?["circle","rounded","square","none"].includes(String(value))
                  :key==="removeWhite"?typeof value==="boolean"
                  :typeof value==="number"&&Number.isFinite(value)
              )),
            }));
          }
        }
      }catch{/* Corrupted preferences never stop the editor. */}
      restoreReady.current=true;
    },0);
    return()=>window.clearTimeout(task);
  },[]);
  useEffect(()=>{
    if(!restoreReady.current)return;
    try{window.localStorage.setItem(PROFILE_LAYOUT_KEY,JSON.stringify({layout:profileLayout,options:{shape:profileOptions.shape}}));}
    catch{/* Private browsers may deny local storage; editing still works. */}
  },[profileLayout,profileOptions]);
  const saveProfileHistory=()=>setProfileHistory(old=>[{
    layout:profileLayout,options:profileOptions,
  },...old].slice(0,20));
  const changeProfilePlacement=useCallback((part:ProfilePart,placement:ProfilePlacement)=>{
    setProfileHistory(old=>[{layout:profileLayout,options:profileOptions},...old].slice(0,20));
    setProfileLayout(old=>({...old,[part]:constrainProfilePlacement(placement)}));
  },[profileLayout,profileOptions]);
  const changeLogoInside=useCallback((values:Partial<Pick<ProfileLogoOptions,"offsetX"|"offsetY"|"zoom">>)=>{
    setProfileOptions(old=>({...old,...values}));
  },[]);
  const changeProfileOption=<K extends keyof ProfileLogoOptions>(key:K,value:ProfileLogoOptions[K])=>{
    saveProfileHistory();
    setProfileOptions(old=>({...old,[key]:value}));
  };
  function undoProfileChange(){
    const previous=profileHistory[0];if(!previous)return;
    setProfileLayout(previous.layout);setProfileOptions(previous.options);
    setProfileHistory(old=>old.slice(1));
  }
  function resetProfileLayout(){
    saveProfileHistory();
    setProfileLayout(DEFAULT_PROFILE_LAYOUT);setProfileOptions(DEFAULT_PROFILE_LOGO_OPTIONS);
    setSelectedProfilePart(null);
  }
  const [profileCategory,setProfileCategory]=useState(initialProfileCategory||"");
  const [profileImageFile,setProfileImageFile]=useState<File|null>(null);
  const [profileImageLoaded,setProfileImageLoaded]=useState<{file:File;bitmap:ImageBitmap}|null>(null);
  const profileImageBitmap=profileImageLoaded?.file===profileImageFile?profileImageLoaded.bitmap:null;
  const [cleanLogo,setCleanLogo]=useState<{source:ImageBitmap;bitmap:ImageBitmap}|null>(null);
  const displayLogoBitmap=profileOptions.removeWhite&&cleanLogo?.source===profileImageBitmap
    ?cleanLogo.bitmap:profileImageBitmap;
  const profileImageReady=!!profileImageBitmap&&(!profileOptions.removeWhite||cleanLogo?.source===profileImageBitmap);
  useEffect(()=>{
    if(!profileImageBitmap||!profileOptions.removeWhite)return;
    let active=true,processed:ImageBitmap|null=null;
    void removeEdgeWhite(profileImageBitmap).then(result=>{
      processed=result;
      if(active)setCleanLogo({source:profileImageBitmap,bitmap:result});
      else result.close();
    }).catch(()=>{if(active)setError("Pozadie obrázka sa nepodarilo odstrániť.");});
    return()=>{active=false;processed?.close();};
  },[profileImageBitmap,profileOptions.removeWhite]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [loaded, setLoaded] = useState<{ file: File; bitmap: ImageBitmap } | null>(null);
  const bitmap = loaded?.file === photo ? loaded.bitmap : null;
  const [busy, setBusy] = useState(false);
  const [projectReady,setProjectReady]=useState(false);
  const [storageNotice,setStorageNotice]=useState("");
  const [templates,setTemplates]=useState<StudioTemplate[]>([]);
  const [templateName,setTemplateName]=useState("");
  const projectKey=draftKey?"draft:"+draftKey:initialPhotoUrl?"draft:"+initialPhotoUrl:"draft:standalone";
  useEffect(()=>{
    const timer=window.setTimeout(()=>setTemplates(readStudioTemplates()),0);
    return()=>window.clearTimeout(timer);
  },[]);
  useEffect(()=>{
    if(!projectReady||selectedTemplate==="profile")return;
    void writeStudioProject(projectKey,{settings,photo}).catch(()=>setStorageNotice("Rozpracovanú grafiku sa nepodarilo lokálne uložiť."));
  },[projectReady,projectKey,settings,photo,selectedTemplate]);
  // Display the exact image selected in the Facebook post. Normally it is
  // staged under /media/facebook-images; allow older safe Psipedia assets too.
  // Do not silently open an empty template for a selected image.
  useEffect(() => {
    const photoUrl = initialPhotoUrl;
    const controller = new AbortController();
    async function loadSelectedPhoto() {
      let restored=null;
      try{restored=await readStudioProject(projectKey)??(photoUrl?await readStudioProject("image:"+photoUrl):null);}catch{/* Storage unavailable: normal source loading still works. */}
      if(controller.signal.aborted)return;
      if(restored){setSettings(restored.settings);setSelectedTemplate(restored.settings.template);if(restored.photo){setPhoto(restored.photo);return;}}
      if(!photoUrl)return;
      let localUrl: URL;
      try { localUrl = new URL(photoUrl, window.location.origin); }
      catch { throw Error("Adresa fotografie z vybraného článku nie je platná."); }
      if (localUrl.origin !== window.location.origin ||
          !/^\/(?:media\/(?!safe\/|quarantine\/|quality-missing-candidates\/)|images\/|migrated-media\/)/i.test(localUrl.pathname)) {
        throw Error("Fotografia musí byť dostupná na Psipedia.sk. Nahraj ju ručne.");
      }
      const response = await fetch(localUrl.pathname + localUrl.search, {
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw Error("Titulný obrázok sa nepodarilo načítať.");
      const blob = await response.blob();
      const mime = blob.type.split(";")[0].toLowerCase();
      if (!blob.size || blob.size > MAX_BYTES || !["image/jpeg", "image/png", "image/webp"].includes(mime))
        throw Error("Titulný obrázok musí byť JPG, PNG alebo WebP do 8 MB.");
      if (!controller.signal.aborted) {
        const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
        setPhoto(new File([blob], "vybrany-obsah." + ext, { type: mime }));
        setError("");
      }
    }
    // Validation and loading errors flow through the async callback, not a
    // synchronous state update in the effect setup (React effects lint rule).
    void loadSelectedPhoto().catch(failure => {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : "Obrázok sa nepodarilo načítať.");
    }).finally(()=>{if(!controller.signal.aborted)setProjectReady(true);});
    return () => controller.abort();
  }, [initialPhotoUrl,projectKey]);
  const previewRef = useRef<GraphicCanvasHandle>(null);
  const [qualityWarning,setQualityWarning] = useState("");
  const changeSettings=useCallback((next:Settings)=>{
    setPast(old=>[...old,settings].slice(-60));setFuture([]);setSettings(next);
  },[settings]);
  function saveTemplate(){
    const name=templateName.trim();if(!name)return;
    const next=[{id:crypto.randomUUID(),name,settings},...templates].slice(0,40);
    try{writeStudioTemplates(next);setTemplates(next);setTemplateName("");setStorageNotice("Šablóna uložená v tomto prehliadači.");}
    catch{setStorageNotice("Šablónu sa nepodarilo uložiť.");}
  }
  function removeTemplate(id:string){
    const next=templates.filter(item=>item.id!==id);
    try{writeStudioTemplates(next);setTemplates(next);}catch{setStorageNotice("Šablónu sa nepodarilo odstrániť.");}
  }
  function applyTemplate(item:StudioTemplate){
    changeSettings({...item.settings,title:settings.title,emphasis:"",zoom:settings.zoom,photoX:settings.photoX,photoY:settings.photoY});
    setSelectedTemplate(item.settings.template);setSelectedExtra(null);setSelectedShape(null);
  }
  const onMove = useCallback((part: GraphicPart,x:number,y:number,scale?:number)=>{
    changeSettings(part==="photo"?{...settings,photoX:x,photoY:y}
      :part==="logo"?{...settings,logoX:x,logoY:y,logoScale:scale??settings.logoScale}
      :part==="headline"?{...settings,headlineX:x,headlineY:y,fontSize:scale??settings.fontSize}
      :{...settings,extraTexts:settings.extraTexts.map(item=>item.id===part?{...item,x,y,size:scale??item.size}:item)});
  },[settings,changeSettings]);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    if(settings[key]!==value)changeSettings({...settings,[key]:value});
  };
  const editCanvasText=useCallback((part:"headline"|ExtraTextId,text:string)=>{
    changeSettings(part==="headline"?{...settings,title:text}:{...settings,extraTexts:settings.extraTexts.map(item=>item.id===part?{...item,text}:item)});
  },[settings,changeSettings]);
  const extra=settings.extraTexts.find(item=>item.id===selectedExtra);
  function updateExtra(id:ExtraTextId,patch:Partial<ExtraText>){
    changeSettings({...settings,extraTexts:settings.extraTexts.map(item=>item.id===id?{...item,...patch}:item)});
  }
  function addText(source?:ExtraText){
    const id:ExtraTextId=`text:${crypto.randomUUID()}`;
    const item:ExtraText=source?{...source,id,x:Math.min(100,source.x+4),y:Math.min(100,source.y+4),locked:false,hidden:false}
      :{id,text:"Nový text",x:50,y:35,size:54,color:"#ffffff",family:"Arial",style:"bold",align:"left",width:800,opacity:100,hidden:false,locked:false};
    changeSettings({...settings,extraTexts:[...settings.extraTexts,item],layerOrder:[...settings.layerOrder,id]});
    setSelectedExtra(id);setTool("text");
  }
  function removeText(id:ExtraTextId){
    changeSettings({...settings,extraTexts:settings.extraTexts.filter(item=>item.id!==id),layerOrder:settings.layerOrder.filter(part=>part!==id)});
    if(selectedExtra===id)setSelectedExtra(null);
  }
  const shape=(settings.shapes??[]).find(item=>item.id===selectedShape);
  const updateShape=useCallback((id:GraphicShapeId,patch:Partial<GraphicShape>)=>{
    changeSettings({...settings,shapes:(settings.shapes??[]).map(item=>item.id===id?{...item,...patch}:item)});
  },[settings,changeSettings]);
  function addShape(kind:GraphicShapeKind,source?:GraphicShape){
    const option=SHAPE_OPTIONS.find(item=>item.kind===kind)!;
    const id:GraphicShapeId=`shape:${crypto.randomUUID()}`;
    const item:GraphicShape=source?{...source,id,x:Math.min(100,source.x+3),y:Math.min(100,source.y+3),locked:false,hidden:false}
      :{id,kind,x:50,y:50,width:option.width,height:option.height,radius:option.radius,rotation:0,
        fill:"#235743",gradient:false,gradientColor:"#102f26",gradientAngle:90,opacity:100,
        stroke:"#ffffff",strokeWidth:0,shadowColor:"#000000",shadowBlur:0,shadowOffset:0,locked:false,hidden:false};
    changeSettings({...settings,shapes:[...(settings.shapes??[]),item],layerOrder:[...settings.layerOrder,id]});
    setSelectedShape(id);setTool("shapes");
  }
  function removeShape(id:GraphicShapeId){
    changeSettings({...settings,shapes:(settings.shapes??[]).filter(item=>item.id!==id),layerOrder:settings.layerOrder.filter(part=>part!==id)});
    if(selectedShape===id)setSelectedShape(null);
  }
  function moveLayer(part:GraphicPart,direction:number){
    const order=[...settings.layerOrder],from=order.indexOf(part),to=from+direction;
    if(from<0||to<0||to>=order.length)return;
    [order[from],order[to]]=[order[to],order[from]];
    set("layerOrder",order);
  }
  const undo=useCallback(()=>{
    const next=past.at(-1);if(!next)return;
    setFuture(old=>[settings,...old]);setPast(old=>old.slice(0,-1));
    setSettings(next);setSelectedTemplate(next.template);
  },[past,settings]);
  const redo=useCallback(()=>{
    const next=future[0];if(!next)return;
    setPast(old=>[...old,settings].slice(-60));setFuture(old=>old.slice(1));
    setSettings(next);setSelectedTemplate(next.template);
  },[future,settings]);
  useEffect(()=>{
    function handle(event:KeyboardEvent){
      if(selectedTemplate==="profile"||busy||event.altKey)return;
      const target=event.target;
      if(target instanceof HTMLElement&&target.closest("input,textarea,select,[contenteditable=true]"))return;
      const modifier=event.ctrlKey||event.metaKey;
      if(modifier&&event.key.toLowerCase()==="z"){event.preventDefault();if(event.shiftKey)redo();else undo();}
      else if(modifier&&event.key.toLowerCase()==="y"){event.preventDefault();redo();}
      else if((modifier&&event.key.toLowerCase()==="d")||(!modifier&&event.key==="Delete")){
        const duplicate=modifier;
        if(tool==="shapes"&&shape&&!shape.locked&&!shape.hidden){
          event.preventDefault();
          if(duplicate){
            const id:GraphicShapeId=`shape:${crypto.randomUUID()}`;
            changeSettings({...settings,shapes:[...(settings.shapes??[]),{...shape,id,x:Math.min(100,shape.x+3),y:Math.min(100,shape.y+3)}],layerOrder:[...settings.layerOrder,id]});setSelectedShape(id);
          }else{
            changeSettings({...settings,shapes:(settings.shapes??[]).filter(item=>item.id!==shape.id),layerOrder:settings.layerOrder.filter(part=>part!==shape.id)});setSelectedShape(null);
          }
        }else if(tool==="text"&&extra&&!extra.locked&&!extra.hidden){
          event.preventDefault();
          if(duplicate){
            const id:ExtraTextId=`text:${crypto.randomUUID()}`;
            changeSettings({...settings,extraTexts:[...settings.extraTexts,{...extra,id,x:Math.min(100,extra.x+4),y:Math.min(100,extra.y+4)}],layerOrder:[...settings.layerOrder,id]});setSelectedExtra(id);
          }else{
            changeSettings({...settings,extraTexts:settings.extraTexts.filter(item=>item.id!==extra.id),layerOrder:settings.layerOrder.filter(part=>part!==extra.id)});setSelectedExtra(null);
          }
        }
      }
    }
    window.addEventListener("keydown",handle);return()=>window.removeEventListener("keydown",handle);
  },[selectedTemplate,busy,undo,redo,tool,shape,extra,settings,changeSettings]);

  const onDrop = useCallback((accepted: File[], rejected: { errors: readonly { message: string }[] }[]) => {
    if (rejected.length) { setError("Použi fotografiu JPG, PNG alebo WebP do 8 MB."); return; }
    if (accepted[0]) { setPhoto(accepted[0]); setError(""); }
  }, []);
  const onLogoDrop=useCallback((accepted:File[])=>{
    if(accepted[0]){
      setProfileImageFile(accepted[0]);setCleanLogo(null);setError("");
      setProfileOptions(old=>({...old,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0,
        zoom:100,offsetX:0,offsetY:0,removeWhite:false}));
    }
  },[]);
  const profileImageDropzone=useDropzone({
    onDrop:onLogoDrop,onDropRejected:()=>setError("Použi hlavný obrázok JPG, PNG alebo WebP do 8 MB."),
    accept:{"image/jpeg":[],"image/png":[],"image/webp":[]},
    maxSize:MAX_BYTES,multiple:false,disabled:busy,
  });
  useEffect(()=>{
    const profileImageUrl: string=initialProfileImageUrl??"";
    if(!profileImageUrl)return;
    const controller=new AbortController();
    void loadProfileImageFile(profileImageUrl,controller.signal).then(file=>{
      if(!controller.signal.aborted){setProfileImageFile(file);setError("");}
    }).catch(error=>{
      if(!controller.signal.aborted)setError(error instanceof Error?error.message:"Hlavný obrázok sa nepodarilo načítať.");
    });
    return()=>controller.abort();
  },[initialProfileImageUrl]);
  async function reloadProfileImage(){
    if(!onReloadProfileImage||imageReloading)return;
    setImageReloading(true);setError("");
    try{
      const url=await onReloadProfileImage();
      const file=await loadProfileImageFile(url);
      setProfileImageFile(file);setCleanLogo(null);
      setProfileOptions(old=>({...old,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0,
        zoom:100,offsetX:0,offsetY:0,removeWhite:false}));
    }catch(error){setError(error instanceof Error?error.message:"Hlavný obrázok sa nepodarilo načítať. Nahraj ho ručne.");}
    finally{setImageReloading(false);}
  }
  function autoCropProfileImage(){
    if(!displayLogoBitmap)return;
    const crop=suggestedLogoCrop(displayLogoBitmap);
    saveProfileHistory();
    setProfileOptions(old=>({...old,...crop}));
  }
  useEffect(()=>{
    if(!profileImageFile)return;
    let active=true,bitmap:ImageBitmap|null=null;
    createImageBitmap(profileImageFile).then(value=>{
      bitmap=value;if(active)setProfileImageLoaded({file:profileImageFile,bitmap:value});else value.close();
    }).catch(()=>{if(active)setError("Logo sa nedá otvoriť.");});
    return()=>{active=false;bitmap?.close();};
  },[profileImageFile]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "image/jpeg": [], "image/png": [], "image/webp": [] },
    maxSize: MAX_BYTES,
    multiple: false,
    disabled: busy,
  });

  useEffect(() => {
    if (!photo) return;
    let active = true;
    let opened: ImageBitmap | null = null;
    createImageBitmap(photo).then(image => {
      opened = image;
      if (active) setLoaded({ file: photo, bitmap: image });
      else image.close();
    }).catch(() => { if (active) setError("Fotografia sa nedá otvoriť."); });
    return () => { active = false; opened?.close(); };
  }, [photo]);

  async function makeFile(): Promise<File> {
    if(selectedTemplate==="profile"){
      if(!settings.title.trim())throw new Error("Doplň názov profilu.");
      if(!profileCategory.trim())throw new Error("Vyber kategóriu profilu.");
      if(!profileImageBitmap)throw new Error("Najprv nahraj hlavný obrázok profilu.");
      if(!profileImageReady)throw new Error("Úprava pozadia obrázka ešte nie je dokončená.");
    }else{
      if(!bitmap)throw new Error("Najprv nahraj fotografiu.");
      if(!settings.title.trim())throw new Error("Doplň nadpis článku.");
    }
    const blob = await previewRef.current?.exportPng();
    if (!blob) throw new Error("Editor ešte nie je pripravený na export.");
    if (blob.size > MAX_BYTES) throw new Error("Výsledná grafika presiahla 8 MB. Skús štvorcový formát.");
    return new File([blob], "psipedia-facebook-grafika.png", { type: "image/png", lastModified: Date.now() });
  }

  async function applyGraphic() {
    if (busy) return;
    setError(""); setBusy(true);
    try {
      const file = await makeFile();
      const saved=await onUse(file, settings.title.trim());
      if(saved&&selectedTemplate!=="profile"){
        try{
          if(typeof saved==="string")await writeStudioProject("image:/media/"+saved,{settings,photo});
          await writeStudioProject(projectKey,null);
        }catch{/* PNG has already been saved; local edit history is optional. */}
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Grafiku sa nepodarilo pripraviť."); }
    finally { setBusy(false); }
  }

  async function download() {
    if (busy) return;
    setError(""); setBusy(true);
    try {
      const file = await makeFile();
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = file.name; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { setError(e instanceof Error ? e.message : "Sťahovanie zlyhalo."); }
    finally { setBusy(false); }
  }

  const previewClassName=[styles.previewSide,selectedTemplate==="profile"?styles.profilePreviewSide:"",fullPreview?styles.previewFullscreen:""].filter(Boolean).join(" ");
  const previewFormat=selectedTemplate==="profile"?"portrait":settings.format;
  const togglePreview=()=>setFullPreview(value=>!value);
  return <section className={styles.editor} aria-label="Grafický editor Facebook obrázkov" data-admin-content-module="facebook-graphic-editor">
    <div className={styles.top}>
      <div><h3>Grafický editor Psipedia</h3><p>Všetky šablóny sú dostupné pre každý príspevok. Vyberáš si sám. Ctrl/⌘+D duplikuje vybraný prvok, Delete ho odstráni.</p></div>
      <div className={styles.workspaceActions}>
        {selectedTemplate!=="profile"&&<>
          <button type="button" onClick={undo} disabled={busy||!past.length} aria-label="Späť o krok">↶ Späť</button>
          <button type="button" onClick={redo} disabled={busy||!future.length} aria-label="Dopredu o krok">↷ Dopredu</button>
        </>}
        <button type="button" onClick={onCancel} disabled={busy}>Späť k príspevku</button>
      </div>
    </div>
    <div className={styles.layout} data-admin-graphic-layout>
      <nav className={styles.toolRail} aria-label="Nástroje grafického editora">
        {([{id:"templates",label:"Šablóny",icon:"▦"},{id:"photo",label:"Fotografia",icon:"▧"},{id:"text",label:"Text",icon:"T"},{id:"shapes",label:"Prvky",icon:"◇"},{id:"background",label:"Pozadie",icon:"◐"},{id:"logo",label:"Logo",icon:"◇"},{id:"layers",label:"Vrstvy",icon:"▤"}] as const).filter(item=>selectedTemplate!=="profile"||!["background","layers","shapes"].includes(item.id)).map(item=>
          <button key={item.id} type="button" aria-pressed={tool===item.id} disabled={busy||!projectReady}
            onClick={()=>setTool(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}
      </nav>
      <div className={styles.controls} data-admin-graphic-controls data-tool={tool}>
        <fieldset disabled={busy||!projectReady} data-panel="templates">
          <legend>1. Vyber šablónu</legend>
          <div className={styles.templateGrid}>{TEMPLATES.map(item =>
            <button key={item.id} type="button" className={selectedTemplate === item.id ? styles.selected : ""}
              aria-pressed={selectedTemplate === item.id} onClick={()=>{
                setSelectedTemplate(item.id);
                if(item.id==="community"){
                  if(settings.template!=="community")changeSettings(communityGraphicPreset(settings));
                  setSelectedExtra(null);setSelectedShape(null);
                }else if(item.id!=="profile")set("template",item.id);
              }}>
              <strong>{item.name}</strong><small>{item.description}</small>
            </button>)}</div>
          {selectedTemplate!=="profile"&&<div className={styles.profileAdjust}>
            <strong>Moje šablóny</strong>
            <label>Názov vlastnej šablóny<input type="text" maxLength={80} value={templateName} onChange={event=>setTemplateName(event.target.value)} placeholder="Napr. Denný tip"/></label>
            <button type="button" className={styles.toolButton} disabled={!templateName.trim()} onClick={saveTemplate}>Uložiť aktuálny dizajn ako šablónu</button>
            {templates.map(item=><div key={item.id} className={styles.profileTools}>
              <button type="button" onClick={()=>applyTemplate(item)}>{item.name}</button>
              <button type="button" aria-label={"Odstrániť šablónu "+item.name} onClick={()=>removeTemplate(item.id)}>Odstrániť</button>
            </div>)}
            <p className={styles.hint}>Šablóny ukladajú grafické nastavenia, nie fotografiu. Sú dostupné v tomto prehliadači.</p>
          </div>}
          {selectedTemplate!=="profile"&&<div className={styles.dual}>
            <label>Formát <select value={settings.format} onChange={e => set("format", e.target.value as Format)}>
              <option value="portrait">Facebook príspevok 4:5 (1080 × 1350)</option>
              <option value="square">Štvorec 1:1 (1080 × 1080)</option>
              <option value="story">Príbeh 9:16 (1080 × 1920)</option>
              <option value="landscape">Na šírku 16:9 (1080 × 608)</option>
            </select></label>
            <label className={styles.check}><input type="checkbox" checked={settings.showBrand} onChange={e => set("showBrand", e.target.checked)} />Zobraziť logo Psipedia</label>
          </div>}
        </fieldset>
        {selectedTemplate==="profile"&&<fieldset disabled={busy||!projectReady} data-panel="text">
          <legend>2. Údaje predstavovaného profilu</legend>
          <p className={styles.hint}>Názov, kategória a hlavný obrázok sa načítajú z vybraného profilu. Údaje môžeš upraviť.</p>
          <label>Kategória<input type="text" maxLength={80} value={profileCategory}
            onChange={event=>setProfileCategory(event.target.value)} placeholder="Napr. Veterinár"/></label>
          <label>Názov profilu<input type="text" maxLength={160} value={settings.title}
            onChange={event=>set("title",event.target.value)} placeholder="Názov prevádzky"/></label>
          <div {...profileImageDropzone.getRootProps({className:styles.dropzone})}>
            <input {...profileImageDropzone.getInputProps()} aria-label="Hlavný obrázok predstavovaného profilu"/>
            <strong>{profileImageFile?profileImageFile.name:profileImageDropzone.isDragActive?"Pusti obrázok sem":"Nahraj hlavný obrázok profilu"}</strong>
            <small>JPG, PNG alebo WebP do 8 MB. Môže to byť fotografia alebo logo prevádzky.</small>
          </div>
          <AdminMediaPicker disabled={busy||imageReloading} facebookCompatible onSelect={async images=>{onLogoDrop([await loadAdminLibraryFile(images[0])]);}}/>
          <div className={styles.profileTools}>
            <button type="button" disabled={!onReloadProfileImage||imageReloading}
              onClick={()=>void reloadProfileImage()}>
              {imageReloading?"Načítavam obrázok…":"Znova načítať hlavný obrázok z profilu"}
            </button>
          </div>
          <p className={styles.hint}>Ak hlavný obrázok profilu chýba, nahraj ho ručne. Úpravy sa použijú iba v tomto obrázku. Výstup: 1080 × 1350 px.</p>
        </fieldset>}
        {selectedTemplate==="profile"&&<fieldset disabled={busy||!projectReady} data-panel="logo">
          <legend>3. Voľná úprava prvkov</legend>
          <p className={styles.hint}>Ťukni na prvok v náhľade a potiahni ho prstom alebo myšou. Rohy menia veľkosť; dvoma prstami môžeš zväčšovať aj posúvať.</p>
          <div className={styles.profileParts}>
            {PROFILE_PARTS.map(part=><button key={part.id} type="button"
              className={selectedProfilePart===part.id?styles.selected:""}
              aria-pressed={selectedProfilePart===part.id} onClick={()=>setSelectedProfilePart(part.id)}>
              {part.label}
            </button>)}
          </div>
          {selectedProfilePart&&selectedProfilePart!=="logo"&&<div className={styles.profileAdjust}>
            <strong>{PROFILE_PARTS.find(p=>p.id===selectedProfilePart)?.label}</strong>
            <label>Veľkosť · {Math.round(profileLayout[selectedProfilePart].scale*100)} %
              <input type="range" min="30" max="300" step="5"
                value={Math.round(profileLayout[selectedProfilePart].scale*100)}
                onChange={e=>changeProfilePlacement(selectedProfilePart,{
                  ...profileLayout[selectedProfilePart],scale:Number(e.target.value)/100,
                })}/>
            </label>
            <label>Vodorovná poloha · {Math.round(profileLayout[selectedProfilePart].x)}
              <input type="range" min="0" max="1048" step="1" value={profileLayout[selectedProfilePart].x}
                onChange={e=>changeProfilePlacement(selectedProfilePart,{
                  ...profileLayout[selectedProfilePart],x:Number(e.target.value),
                })}/>
            </label>
            <label>Zvislá poloha · {Math.round(profileLayout[selectedProfilePart].y)}
              <input type="range" min="0" max="1318" step="1" value={profileLayout[selectedProfilePart].y}
                onChange={e=>changeProfilePlacement(selectedProfilePart,{
                  ...profileLayout[selectedProfilePart],y:Number(e.target.value),
                })}/>
            </label>
          </div>}
          {selectedProfilePart==="logo"&&<p className={styles.hint}>
            Rámik obrázka je pevný. Prstom alebo myšou posúvaš iba obrázok vnútri;
            dvojprstovým gestom ho zväčšíš. Obrázok zostáva orezaný v kruhu.
          </p>}
          <div className={styles.profileTools}>
            <button type="button" disabled={!profileHistory.length} onClick={undoProfileChange}>Späť o krok</button>
            <button type="button" onClick={resetProfileLayout}>Obnoviť pôvodné rozloženie</button>
          </div>
          <p className={styles.hint}>Rozloženie sa ukladá len do tohto prehliadača. Každý ďalší profil ho môže použiť ako základ.</p>
        </fieldset>}
        {selectedTemplate==="profile"&&<fieldset disabled={busy||!projectReady} data-panel="photo">
          <legend>4. Výrez a tvar obrázka</legend>
          <label>Tvar zobrazenia
            <select value={profileOptions.shape}
              onChange={e=>changeProfileOption("shape",e.target.value as ProfileLogoShape)}>
              <option value="circle">Kruh</option>
              <option value="rounded">Zaoblený obdĺžnik</option>
              <option value="square">Štvorec</option>
              <option value="none">Bez rámčeka</option>
            </select>
          </label>
          <label>Priblíženie obrázka vo vnútri · {profileOptions.zoom} %
            <input type="range" min="40" max="280" step="5" value={profileOptions.zoom}
              onChange={e=>changeProfileOption("zoom",Number(e.target.value))}/>
          </label>
          <div className={styles.dual}>
            <label>Posun obrázka vodorovne · {profileOptions.offsetX}
              <input type="range" min="-200" max="200" value={profileOptions.offsetX}
                onChange={e=>changeProfileOption("offsetX",Number(e.target.value))}/>
            </label>
            <label>Posun obrázka zvisle · {profileOptions.offsetY}
              <input type="range" min="-200" max="200" value={profileOptions.offsetY}
                onChange={e=>changeProfileOption("offsetY",Number(e.target.value))}/>
            </label>
          </div>
          <p className={styles.hint}>Orezať okraje pôvodného obrázka (bez zmeny súboru):</p>
          <div className={styles.dual}>
            {([
              ["cropLeft","Ľavý okraj"],["cropRight","Pravý okraj"],
              ["cropTop","Horný okraj"],["cropBottom","Dolný okraj"],
            ] as const).map(([key,label])=><label key={key}>{label} · {profileOptions[key]} %
              <input type="range" min="0" max="45" step="1" value={profileOptions[key]}
                onChange={e=>changeProfileOption(key,Number(e.target.value))}/>
            </label>)}
          </div>
          <div className={styles.profileTools}>
            <button type="button" disabled={!displayLogoBitmap} onClick={autoCropProfileImage}>Automatický výrez okrajov</button>
            <button type="button" onClick={()=>{
              saveProfileHistory();setProfileOptions(old=>({...old,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0,zoom:100,offsetX:0,offsetY:0}));
            }}>Zrušiť výrez</button>
          </div>
          <label className={styles.profileCheckbox}>
            <input type="checkbox" checked={profileOptions.removeWhite}
              onChange={e=>changeProfileOption("removeWhite",e.target.checked)}/>
            Odstrániť jednoliate biele pozadie obrázka
          </label>
          <p className={styles.hint}>Odstránenie sa týka len bielej oblasti spojenej s okrajom. Pôvodný obrázok zostáva nedotknutý a zmenu môžeš kedykoľvek vypnúť.</p>
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="photo">
          <legend>2. Fotografia z článku/profilu alebo vlastná</legend>
          <div {...getRootProps({ className: styles.dropzone })}>
            <input {...getInputProps()} aria-label="Fotografia do grafiky" />
            <strong>{photo ? photo.name : isDragActive ? "Pusti fotografiu sem" : "Klikni alebo presuň fotografiu"}</strong>
            <small>Vybraná fotografia sa načíta automaticky. Môžeš ju nahradiť (JPG, PNG, WebP · max. 8 MB).</small>
          </div>
          <AdminMediaPicker disabled={busy} facebookCompatible onSelect={async images=>{onDrop([await loadAdminLibraryFile(images[0])],[]);}}/>
          {bitmap&&<p className={styles.hint}>Zdroj: {bitmap.width} × {bitmap.height} px</p>}
          <div className={styles.dual}>
            <label>Priblíženie fotografie <input type="range" min="100" max="200" step="5" value={settings.zoom} onChange={e => set("zoom", Number(e.target.value))} /></label>
            <label>Posun fotografie vodorovne <input type="range" min="-100" max="100" value={settings.photoX} onChange={e => set("photoX", Number(e.target.value))} /></label>
            <label>Posun fotografie zvisle <input type="range" min="-100" max="100" value={settings.photoY} onChange={e => set("photoY", Number(e.target.value))} /></label>
          </div>
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="text">
          <legend>Text a formát</legend>
          <div className={styles.profileTools}>
            <button type="button" aria-pressed={!extra} onClick={()=>setSelectedExtra(null)}>Hlavný nadpis</button>
            <button type="button" onClick={()=>addText()}>+ Pridať text</button>
          </div>
          <p className={styles.hint}>Dvojklikom na text v grafike ho upravíš. Kliknutím mimo textu alebo Ctrl+Enter zmenu potvrdíš, Esc ju zruší.</p>
          {extra?<div className={styles.profileAdjust}>
            <label>Text<textarea rows={4} maxLength={300} value={extra.text} onChange={e=>updateExtra(extra.id,{text:e.target.value})}/></label>
            <div className={styles.dual}>
              <label>Písmo<select value={extra.family} onChange={e=>updateExtra(extra.id,{family:e.target.value})}>
                <option>Arial</option><option>Georgia</option><option>Verdana</option><option>Trebuchet MS</option></select></label>
              <label>Rez<select value={extra.style} onChange={e=>updateExtra(extra.id,{style:e.target.value as ExtraText["style"]})}>
                <option value="normal">Normálne</option><option value="bold">Tučné</option><option value="italic">Kurzíva</option><option value="bold italic">Tučná kurzíva</option></select></label>
              <label>Zarovnanie<select value={extra.align} onChange={e=>updateExtra(extra.id,{align:e.target.value as ExtraText["align"]})}>
                <option value="left">Vľavo</option><option value="center">Na stred</option><option value="right">Vpravo</option></select></label>
              <label>Farba<input type="color" value={extra.color} onChange={e=>updateExtra(extra.id,{color:e.target.value})}/></label>
              <label>Veľkosť · {Math.round(extra.size)} px<input type="range" min="16" max="180" value={extra.size} onChange={e=>updateExtra(extra.id,{size:Number(e.target.value)})}/></label>
              <label>Šírka · {extra.width} px<input type="range" min="120" max="1040" step="10" value={extra.width} onChange={e=>updateExtra(extra.id,{width:Number(e.target.value)})}/></label>
              
              <label>Vodorovne<input type="range" min="0" max="100" value={extra.x} onChange={e=>updateExtra(extra.id,{x:Number(e.target.value)})}/></label>
              <label>Zvisle<input type="range" min="0" max="100" value={extra.y} onChange={e=>updateExtra(extra.id,{y:Number(e.target.value)})}/></label>
            </div>
            <TextAppearanceControls value={{...DEFAULT_TEXT_APPEARANCE,lineHeight:1,opacity:extra.opacity,...extra.appearance}} onChange={patch=>updateExtra(extra.id,{appearance:{...extra.appearance,...patch}})}/>
            <div className={styles.profileTools}>
              <button type="button" onClick={()=>addText(extra)}>Duplikovať</button>
              <button type="button" onClick={()=>removeText(extra.id)}>Odstrániť text</button>
            </div>
          </div>:<>
          <label>Nadpis príspevku<textarea ref={titleRef} rows={4} maxLength={160} value={settings.title} onChange={e => set("title", e.target.value)} /></label>
          <button type="button" className={styles.toolButton} onMouseDown={e=>e.preventDefault()} onClick={()=>{
            const input=titleRef.current;
            if(input&&input.selectionStart!==input.selectionEnd)set("emphasis",input.value.slice(input.selectionStart,input.selectionEnd));
          }}>Zvýrazniť označené slová</button>
          <label>Zvýraznené slová (musia byť súčasťou nadpisu)
            <input type="text" maxLength={80} placeholder="Napr. svojmu psovi" value={settings.emphasis} onChange={e => set("emphasis", e.target.value)} />
          </label>
          <div className={styles.dual}>
            <label>Písmo<select value={settings.fontFamily} onChange={e=>set("fontFamily",e.target.value)}>
              <option>Arial</option><option>Georgia</option><option>Verdana</option><option>Trebuchet MS</option></select></label>
            <label>Rez písma<select value={settings.fontStyle} onChange={e=>set("fontStyle",e.target.value as Settings["fontStyle"])}>
              <option value="normal">Normálne</option><option value="bold">Tučné</option><option value="italic">Kurzíva</option><option value="bold italic">Tučná kurzíva</option></select></label>
            <label>Zarovnanie<select value={settings.textAlign} onChange={e=>set("textAlign",e.target.value as Settings["textAlign"])}>
              <option value="left">Vľavo</option><option value="center">Na stred</option><option value="right">Vpravo</option></select></label>

            <label>Farba textu<input type="color" value={settings.textColor||(settings.template==="editorial"||settings.template==="clean"?"#073b2b":"#fff8ed")} onChange={e=>set("textColor",e.target.value)}/></label>
            <label>Farba zvýraznenia<input type="color" value={settings.emphasisColor} onChange={e=>set("emphasisColor",e.target.value)}/></label>
          </div>
          <button type="button" className={styles.toolButton} onClick={()=>set("textColor","")}>Predvolená farba šablóny</button>
          <div className={styles.dual}>
            <label>Veľkosť písma · {Math.round(settings.fontSize)} px <input type="range" min="16" max="180" value={settings.fontSize} onChange={e => set("fontSize", Number(e.target.value))} /></label>
            <label>Šírka textového bloku · {settings.headlineWidth??932} px<input type="range" min="120" max="1040" step="1" value={settings.headlineWidth??932} onChange={e=>set("headlineWidth",Number(e.target.value))}/></label>
            <label>Vodorovná pozícia nadpisu<input type="range" min="0" max="100" value={settings.headlineX} onChange={e=>set("headlineX",Number(e.target.value))}/></label>
            <label>Zvislá pozícia nadpisu <input type="range" min="0" max="100" step="1" value={settings.headlineY} onChange={e => set("headlineY", Number(e.target.value))} /></label>
          </div>
          <TextAppearanceControls allowTemplate value={{...DEFAULT_TEXT_APPEARANCE,background:"template",spacing:-0.9,lineHeight:settings.lineHeight,decoration:settings.headlineDecoration,...settings.headlineAppearance}} onChange={patch=>set("headlineAppearance",{...settings.headlineAppearance,...patch})}/>
          </>}
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="shapes">
          <legend>Grafické prvky</legend>
          <div className={styles.shapeGrid}>{SHAPE_OPTIONS.map(option=><button type="button" key={option.kind} onClick={()=>addShape(option.kind)}><span aria-hidden="true">{option.icon}</span>{option.label}</button>)}</div>
          <p className={styles.hint}>Prvky sú nezávislé od textu. Potiahni ich v náhľade, zmeň rozmery úchytmi alebo ich otoč. V paneli Vrstvy ich môžeš presunúť za text.</p>
          {(settings.shapes??[]).length>0&&<label>Vybraný prvok<select value={shape?.id??""} onChange={event=>setSelectedShape(event.target.value?event.target.value as GraphicShapeId:null)}>
            <option value="">Vyber prvok</option>{(settings.shapes??[]).map((item,i)=><option key={item.id} value={item.id}>{i+1}. {SHAPE_OPTIONS.find(option=>option.kind===item.kind)?.label}</option>)}
          </select></label>}
          {shape&&<>
            <div className={styles.dual}>
              {([["x","Vodorovná pozícia (%)",0,100],["y","Zvislá pozícia (%)",0,100],["width","Šírka (px)",4,2160],["height","Výška (px)",4,2160],["rotation","Otočenie (°)",0,360],["opacity","Priehľadnosť (%)",0,100],["radius","Zaoblenie (px)",0,150],["strokeWidth","Hrúbka obrysu",0,40],["shadowBlur","Rozmazanie tieňa",0,60],["shadowOffset","Posun tieňa",-40,40]] as const).map(([key,label,min,max])=>
                <label key={key}>{label} · {Math.round(shape[key])}<input type="range" min={min} max={max} value={shape[key]} onChange={event=>updateShape(shape.id,{[key]:Number(event.target.value)})}/></label>)}
              <label>Farba výplne<input type="color" value={shape.fill} onChange={event=>updateShape(shape.id,{fill:event.target.value})}/></label>
              <label>Farba obrysu<input type="color" value={shape.stroke} onChange={event=>updateShape(shape.id,{stroke:event.target.value})}/></label>
              <label>Farba tieňa<input type="color" value={shape.shadowColor} onChange={event=>updateShape(shape.id,{shadowColor:event.target.value})}/></label>
            </div>
            <div className={styles.brandSwatches} aria-label="Farby Psipedie">{BRAND_COLORS.map(color=><button key={color} type="button" aria-label={"Použiť farbu "+color} title={color} style={{backgroundColor:color}} onClick={()=>updateShape(shape.id,{fill:color})}/>)}</div>
            <label className={styles.check}><input type="checkbox" checked={shape.gradient} onChange={event=>updateShape(shape.id,{gradient:event.target.checked})}/>Farebný prechod</label>
            {shape.gradient&&<div className={styles.dual}>
              <label>Druhá farba<input type="color" value={shape.gradientColor} onChange={event=>updateShape(shape.id,{gradientColor:event.target.value})}/></label>
              <label>Smer prechodu · {shape.gradientAngle}°<input type="range" min="0" max="360" value={shape.gradientAngle} onChange={event=>updateShape(shape.id,{gradientAngle:Number(event.target.value)})}/></label>
            </div>}
            <div className={styles.profileTools}>
              <button type="button" onClick={()=>updateShape(shape.id,{x:50,y:50})}>Na stred</button>
              <button type="button" onClick={()=>updateShape(shape.id,{width:1080,x:50})}>Na celú šírku</button>
              <button type="button" onClick={()=>addShape(shape.kind,shape)}>Duplikovať</button>
              <button type="button" onClick={()=>removeShape(shape.id)}>Odstrániť prvok</button>
            </div>
          </>}
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="background">
          <legend>Vzhľad fotografie</legend>
          <label>Zobrazenie obrázka
            <select value={settings.photoFit} onChange={e=>set("photoFit",e.target.value as Settings["photoFit"])}>
              <option value="cover">Vyplniť plochu – vhodné pre fotografie</option>
              <option value="contain">Zobraziť celý obrázok – vhodné pre logá a plagáty</option>
            </select>
          </label>
          {settings.template === "gradient" || settings.template === "community" ? (
            <>
              <label>
                Intenzita stmavenia · {settings.overlay}%
                <input type="range" min="0" max="95" value={settings.overlay}
                  onChange={(event) => set("overlay", Number(event.target.value))} />
              </label>
              <label>
                Farba prechodu
                <input type="color" value={photoOverlayColor(settings.overlayColor)}
                  onChange={(event) => set("overlayColor", event.target.value)} />
              </label>
              {settings.template === "gradient" && <><label>
                Začiatok prechodu · {photoOverlayStart(settings.overlayStart)} % odhora
                <input type="range" min="0" max={MAX_PHOTO_OVERLAY_START}
                  value={photoOverlayStart(settings.overlayStart)}
                  aria-describedby="facebook-photo-overlay-start-hint"
                  onChange={(event) => set("overlayStart", Number(event.target.value))} />
              </label>
              <p className={styles.hint} id="facebook-photo-overlay-start-hint">
                Posun doprava zníži začiatok prechodu bližšie k spodnému okraju.
              </p></>}
              {settings.template === "community" && <p className={styles.hint}>Stmavenie hore a dole ponechá stred fotografie čistý.</p>}
            </>
          ) : (
            <p className={styles.hint}>Farebný prechod používa šablóna Redakčná fotografia.</p>
          )}
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="logo">
          <legend>4. Logo Psipedia · voľná pozícia</legend>
          <p className={styles.hint}>Vyber variant značky Psipedia. Potiahni ho priamo v náhľade prstom alebo myšou na ľubovoľné miesto.</p>
          <div className={styles.logoStyles}>
            {([
              ["pill", "01 · Logo na krémovom podklade"],
              ["wordmark", "02 · Logo bez podkladu"],
              ["mark", "03 · Len symbol labky"],
              ["text", "04 · Len text psipedia.sk"],
            ] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={settings.logoStyle===value}
              className={settings.logoStyle===value?styles.selected:""} onClick={()=>set("logoStyle",value)}>
              <span className={styles.logoThumb + " " + (value==="wordmark"||value==="text"?styles.logoThumbDark:"")}>
                {value!=="text"&&<img className={styles.logoThumbMark} src="/favicon.svg" alt="" aria-hidden="true" />}
                {value==="text"?<strong>psipedia.sk</strong>:value!=="mark"&&<span className={styles.logoThumbName}>psipedia<span>.sk</span></span>}
              </span>
              <small>{label}</small>
            </button>)}
          </div>
          <div className={styles.logoPositions} aria-label="Rýchle umiestnenie loga">
            {([
              ["Vľavo hore",0,0],["V strede hore",50,0],["Vpravo hore",100,0],
              ["Vľavo dole",0,100],["V strede dole",50,100],["Vpravo dole",100,100],
            ] as const).map(([label,x,y]) => <button key={label} type="button" onClick={()=>changeSettings({...settings,logoX:x,logoY:y})}>{label}</button>)}
          </div>
          <div className={styles.dual}>
            <label>Veľkosť loga · {settings.logoScale}% <input type="range" min="50" max="200" step="5"
              value={settings.logoScale} onChange={e=>set("logoScale",Number(e.target.value))}/></label>
            <label>Vodorovná pozícia · {Math.round(settings.logoX)}% <input type="range" min="0" max="100"
              value={settings.logoX} onChange={e=>set("logoX",Number(e.target.value))}/></label>
            <label>Zvislá pozícia · {Math.round(settings.logoY)}% <input type="range" min="0" max="100"
              value={settings.logoY} onChange={e=>set("logoY",Number(e.target.value))}/></label>
          </div>
          <label>Priehľadnosť loga · {settings.logoOpacity}% <input type="range" min="10" max="100" value={settings.logoOpacity} onChange={e=>set("logoOpacity",Number(e.target.value))}/></label>
          <p className={styles.hint}>Logo ostáva v bezpečných okrajoch. Môžeš ho tiež úplne vypnúť v nastaveniach nadpisu.</p>
        </fieldset>}
        {selectedTemplate!=="profile"&&<fieldset disabled={busy||!projectReady} data-panel="layers">
          <legend>Vrstvy grafiky</legend>
          <p className={styles.hint}>Najvyššia vrstva je vpredu. Fotografia zostáva v pozadí.</p>
          {[...settings.layerOrder].reverse().map((part,index)=>{
            const item=settings.extraTexts.find(t=>t.id===part);
            const graphicShape=(settings.shapes??[]).find(s=>s.id===part);
            const label=part==="headline"?"Hlavný nadpis":part==="logo"?"Logo Psipedia":graphicShape?SHAPE_OPTIONS.find(option=>option.kind===graphicShape.kind)?.label??"Prvok":item?.text||"Text";
            const hidden=part==="headline"?settings.headlineHidden:part==="logo"?!settings.showBrand:!!(graphicShape?.hidden??item?.hidden);
            const locked=part==="headline"?settings.headlineLocked:part==="logo"?settings.logoLocked:!!(graphicShape?.locked??item?.locked);
            return <div key={part} className={styles.layerRow}>
              <button type="button" className={styles.layerName} onClick={()=>selectPart(part)}>{label}</button>
              <button type="button" title={hidden?"Zobraziť":"Skryť"} aria-label={hidden?"Zobraziť vrstvu":"Skryť vrstvu"} aria-pressed={hidden} onClick={()=>{
                if(part==="headline")set("headlineHidden",!hidden);
                else if(part==="logo")set("showBrand",hidden);
                else if(graphicShape)updateShape(graphicShape.id,{hidden:!hidden});
                else if(item)updateExtra(item.id,{hidden:!hidden});
              }}>{hidden?"◌":"◉"}</button>
              <button type="button" title={locked?"Odomknúť":"Zamknúť"} aria-label={locked?"Odomknúť vrstvu":"Zamknúť vrstvu"} aria-pressed={locked} onClick={()=>{
                if(part==="headline")set("headlineLocked",!locked);
                else if(part==="logo")set("logoLocked",!locked);
                else if(graphicShape)updateShape(graphicShape.id,{locked:!locked});
                else if(item)updateExtra(item.id,{locked:!locked});
              }}>{locked?"🔒":"🔓"}</button>
              <button type="button" aria-label="Vrstva dopredu" disabled={index===0} onClick={()=>moveLayer(part,1)}>↑</button>
              <button type="button" aria-label="Vrstva dozadu" disabled={index===settings.layerOrder.length-1} onClick={()=>moveLayer(part,-1)}>↓</button>
            </div>;
          })}
          <div className={styles.hint}>Fotografia · spodná vrstva</div>
          <button type="button" className={styles.toolButton} onClick={()=>addText()}>+ Pridať text</button>
        </fieldset>}
      </div>
      <div data-admin-graphic-preview data-format={previewFormat} className={previewClassName}>
        <div className={styles.previewToolbar}>
          <strong>Živý náhľad grafiky</strong>
          <button type="button" onClick={togglePreview}>
            {fullPreview?"Zavrieť celý náhľad":"Zväčšiť náhľad"}
          </button>
        </div>
        <div className={styles.previewFrame}>
          {selectedTemplate==="profile"
            ?<FacebookProfileIntroCanvas ref={previewRef} name={settings.title} category={profileCategory}
              logo={displayLogoBitmap} layout={profileLayout} logoOptions={profileOptions}
              selected={selectedProfilePart} onSelect={setSelectedProfilePart}
              onChange={changeProfilePlacement} onLogoInsideChange={changeLogoInside}/>
            :<FacebookKonvaCanvas ref={previewRef} settings={settings} bitmap={bitmap} onMove={onMove} onWarning={setQualityWarning} onSelect={selectPart} onEditText={editCanvasText} onChangeShape={updateShape}/>}
        </div>
        <p className={styles.note}>{selectedTemplate==="profile"?(profileImageBitmap?"Náhľad zodpovedá výslednému PNG.":"Nahraj hlavný obrázok profilu na dokončenie grafiky."):(bitmap?"Náhľad zodpovedá výslednému PNG.":"Nahraj fotografiu na dokončenie grafiky.")}</p>
        {selectedTemplate!=="profile"&&qualityWarning && <p className={styles.warning} role="status">{qualityWarning} Export je stále dostupný.</p>}
        {storageNotice&&<p role="status" className={styles.note}>{storageNotice}</p>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.actions}>
          <button type="button" disabled={busy || (selectedTemplate==="profile"?!profileImageReady:!bitmap)} onClick={() => void download()}>Stiahnuť PNG</button>
          <button className={styles.primary} type="button" disabled={busy || (selectedTemplate==="profile"?!profileImageReady:!bitmap)} onClick={() => void applyGraphic()}>{busy ? "Pripravujem…" : "Použiť v príspevku"}</button>
        </div>
      </div>
    </div>
  </section>;
}
