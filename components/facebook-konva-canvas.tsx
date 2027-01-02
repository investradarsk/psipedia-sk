"use client";

/**
 * Shared Konva scene for the live preview and the exact exported PNG.
 * Stage pixels always match the requested Facebook image dimensions.
 * Brand mark is drawn from the original vector geometry of public/favicon.svg.
 */
import {forwardRef, useEffect, useImperativeHandle, useRef} from "react";
import Konva from "konva";
import { photoOverlayPaint } from "./facebook-photo-overlay";
import { COMMUNITY_CREAM, COMMUNITY_RED, communityOverlayPaint } from "./facebook-community-template";

export type GraphicTemplate = "gradient" | "panel" | "editorial" | "clean" | "split" | "community";
export type GraphicFormat = "portrait" | "square" | "story" | "landscape";
export type GraphicLogo = "pill" | "wordmark" | "mark" | "text";
export type ExtraTextId = `text:${string}`;
export type TextAppearance = {
  spacing: number; lineHeight: number; decoration: ""|"underline"|"line-through";
  opacity: number; strokeColor: string; strokeWidth: number;
  shadowColor: string; shadowBlur: number; shadowOffset: number; shadowOpacity: number;
  background: "template"|"none"|"box"|"band";
  backgroundColor: string; backgroundOpacity: number; paddingX: number; paddingY: number; radius: number;
};
export const DEFAULT_TEXT_APPEARANCE: TextAppearance = {
  spacing:0,lineHeight:1.12,decoration:"",opacity:100,
  strokeColor:"#000000",strokeWidth:0,shadowColor:"#000000",shadowBlur:0,shadowOffset:0,shadowOpacity:60,
  background:"none",backgroundColor:"#235743",backgroundOpacity:90,paddingX:24,paddingY:16,radius:12,
};
export type ExtraText = {
  appearance?: Partial<TextAppearance>;
  id: ExtraTextId; text: string; x: number; y: number; size: number;
  color: string; family: string; style: "normal"|"bold"|"italic"|"bold italic";
  align: "left"|"center"|"right"; width: number; opacity: number; hidden: boolean; locked: boolean;
};
export type GraphicShapeId = `shape:${string}`;
export type GraphicShapeKind = "rectangle"|"band"|"ellipse"|"line"|"triangle";
export type GraphicShape = {
  id:GraphicShapeId; kind:GraphicShapeKind; x:number; y:number; width:number; height:number; rotation:number;
  fill:string; gradient:boolean; gradientColor:string; gradientAngle:number;
  opacity:number; radius:number; stroke:string; strokeWidth:number;
  shadowColor:string; shadowBlur:number; shadowOffset:number; hidden:boolean; locked:boolean;
};
export type GraphicSettings = {
  shapes?: GraphicShape[];
  extraTexts: ExtraText[];
  headlineAppearance?: Partial<TextAppearance>;
  headlineWidth?: number;
  layerOrder: GraphicPart[];
  headlineDecoration: ""|"underline"|"line-through";
  headlineHidden: boolean;
  headlineLocked: boolean;
  logoLocked: boolean;
  template: GraphicTemplate;
  format: GraphicFormat;
  title: string;
  emphasis: string;
  fontSize: number;
  fontFamily: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  textAlign: "left" | "center" | "right";
  lineHeight: number;
  textColor: string;
  emphasisColor: string;
  logoOpacity: number;
  headlineX: number;
  headlineY: number;
  zoom: number;
  photoX: number;
  photoY: number;
  photoFit: "cover" | "contain";
  showBrand: boolean;
  logoStyle: GraphicLogo;
  logoX: number;
  logoY: number;
  logoScale: number;
  overlay: number;
  overlayColor?: string;
  overlayStart?: number;
};
export type GraphicPart = "logo" | "headline" | "photo" | ExtraTextId | GraphicShapeId;
export type GraphicCanvasHandle = {exportPng(): Promise<Blob>};
type Props = {
  settings: GraphicSettings;
  bitmap: ImageBitmap | null;
  onMove: (part: GraphicPart, x: number, y: number, scale?: number) => void;
  onWarning: (warning: string) => void;
  onSelect: (part: GraphicPart) => void;
  onEditText: (part: "headline"|ExtraTextId, text:string) => void;
  onChangeShape: (id:GraphicShapeId,patch:Partial<GraphicShape>)=>void;
};

const W = 1080;
const GREEN = "#073b2b";
const RED = "#c93624";
const CREAM = "#fff8ed";
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

function shapeGroup(item:GraphicShape,h:number){
  const w=item.width, height=item.height;
  const group=new Konva.Group({name:item.id,x:item.x/100*W,y:item.y/100*h,
    rotation:item.rotation,opacity:item.opacity/100,draggable:!item.locked,visible:!item.hidden});
  const angle=item.gradientAngle*Math.PI/180;
  const dx=Math.cos(angle)*w/2,dy=Math.sin(angle)*height/2;
  const paint={fill:item.fill,fillPriority:item.gradient?"linear-gradient":"color",
    fillLinearGradientStartPoint:{x:-dx,y:-dy},fillLinearGradientEndPoint:{x:dx,y:dy},
    fillLinearGradientColorStops:[0,item.fill,1,item.gradientColor],
    stroke:item.stroke,strokeWidth:item.strokeWidth,strokeEnabled:item.strokeWidth>0,
    shadowColor:item.shadowColor,shadowBlur:item.shadowBlur,shadowOffsetX:item.shadowOffset,
    shadowOffsetY:item.shadowOffset,shadowEnabled:item.shadowBlur>0||item.shadowOffset!==0};
  if(item.kind==="ellipse")group.add(new Konva.Ellipse({...paint,radiusX:w/2,radiusY:height/2}));
  else if(item.kind==="triangle")group.add(new Konva.Line({...paint,points:[0,-height/2,w/2,height/2,-w/2,height/2],closed:true}));
  else group.add(new Konva.Rect({...paint,x:-w/2,y:-height/2,width:w,height,
    fillLinearGradientStartPoint:{x:w/2-dx,y:height/2-dy},fillLinearGradientEndPoint:{x:w/2+dx,y:height/2+dy},
    cornerRadius:Math.min(item.radius,w/2,height/2)}));
  return group;
}

function createVectorMark(size: number) {
  const group = new Konva.Group({scaleX:size/64, scaleY:size/64});
  group.add(new Konva.Rect({width:64,height:64,cornerRadius:20,fill:"#174b38"}));
  for (const [x,y,rx,ry,angle] of [[19,25,6,8,-26],[28,17,6,8,-8],[40,18,6,8,10],[48,27,6,8,28]]) {
    group.add(new Konva.Ellipse({x,y,radiusX:rx,radiusY:ry,rotation:angle,fill:"#fffdf8"}));
  }
  group.add(new Konva.Path({
    data:"M33.5 29c-9 0-16 8.6-16 16 0 5.4 4 8.5 9 8.5 2.7 0 4.6-1.7 7-1.7s4.3 1.7 7 1.7c5 0 9-3.1 9-8.5 0-7.4-7-16-16-16Z",
    fill:"#fffdf8",
  }));
  return group;
}

function logoGroup(settings: GraphicSettings, h: number) {
  const scale = settings.logoScale / 100;
  const iconSize = 64;
  const full = settings.logoStyle !== "mark";
  const baseWidth = settings.logoStyle === "text" ? 270 : full ? 365 : 72;
  const baseHeight = settings.logoStyle === "text" ? 45 : 82;
  const group = new Konva.Group({
    x:24 + (W-48-baseWidth*scale)*settings.logoX/100,
    y:24 + (h-48-baseHeight*scale)*settings.logoY/100,
    scaleX:scale,scaleY:scale,opacity:settings.logoOpacity/100,draggable:!settings.logoLocked,name:"logo",
  });
  if (settings.logoStyle === "text") {
    group.add(new Konva.Text({
      text:"psipedia.sk",width:baseWidth,height:baseHeight,align:"center",
      verticalAlign:"middle",fontFamily:"Arial",fontSize:38,fontStyle:"bold",
      fill:COMMUNITY_CREAM,
    }));
    return {group,baseWidth,baseHeight};
  }
  if (settings.logoStyle === "pill") group.add(new Konva.Rect({
    width:baseWidth,height:baseHeight,cornerRadius:24,fill:"rgba(255,249,235,0.97)",
  }));
  const mark = createVectorMark(iconSize);
  mark.position({x:settings.logoStyle==="pill"?14:0,y:9});
  group.add(mark);
  if (full) {
    const textColor = settings.logoStyle==="wordmark" ? "#fffdf8" : GREEN;
    const title = new Konva.Text({
      x:settings.logoStyle==="pill"?94:80,y:21,text:"psipedia",fontFamily:"Arial",
      fontSize:39,fontStyle:"bold",fill:textColor,perfectDrawEnabled:true,
    });
    group.add(title);
    group.add(new Konva.Text({
      x:title.x()+title.width(),y:21,text:".sk",fontFamily:"Arial",
      fontSize:39,fontStyle:"bold",fill:settings.logoStyle==="wordmark"?"#f8a38f":RED,
      perfectDrawEnabled:true,
    }));
  }
  return {group,baseWidth,baseHeight};
}

function textEffects(a:TextAppearance) {
  return {letterSpacing:a.spacing,lineHeight:a.lineHeight,textDecoration:a.decoration,
    stroke:a.strokeWidth>0?a.strokeColor:undefined,strokeWidth:a.strokeWidth,fillAfterStrokeEnabled:true,
    shadowColor:a.shadowColor,shadowBlur:a.shadowBlur,shadowOffsetX:a.shadowOffset,shadowOffsetY:a.shadowOffset,
    shadowOpacity:a.shadowOpacity/100,shadowEnabled:a.shadowBlur>0||a.shadowOffset!==0};
}
function addTextBackground(group:Konva.Group,a:TextAppearance,width:number,height:number,contentWidth:number,align:"left"|"center"|"right"){
  if(a.background!=="box"&&a.background!=="band")return;
  const inner=a.background==="band"?width:Math.min(width,contentWidth);
  const x=align==="center"?(width-inner)/2:align==="right"?width-inner:0;
  group.add(new Konva.Rect({x:x-a.paddingX,y:-a.paddingY,width:inner+2*a.paddingX,
    height:height+2*a.paddingY,cornerRadius:Math.min(a.radius,(height+2*a.paddingY)/2,(inner+2*a.paddingX)/2),
    fill:a.backgroundColor,opacity:a.backgroundOpacity/100,listening:false}));
}
function titleGroup(settings: GraphicSettings, h: number) {
  let fontSize = clamp(settings.fontSize,16,180);
  const maxWidth = clamp(settings.headlineWidth??W-148,120,1040);
  const a:TextAppearance={...DEFAULT_TEXT_APPEARANCE,background:"template",spacing:-0.9,
    lineHeight:settings.lineHeight,decoration:settings.headlineDecoration,...settings.headlineAppearance};
  const community = settings.template === "community";
  let title = settings.title.trim();
  if (community) title = title.toLocaleUpperCase("sk");
  const needle = settings.emphasis.trim();
  const ix = needle ? title.toLocaleLowerCase("sk").indexOf(needle.toLocaleLowerCase("sk")) : -1;
  const accent = ix>=0 ? title.slice(ix, ix+needle.length).trim() : "";
  if (accent) title = (title.slice(0,ix)+" "+title.slice(ix+needle.length)).replace(/\s+/g," ").trim();
  const headline = new Konva.Text({
    x:0,y:0,width:maxWidth,text:title || (accent ? "" : "Nový príspevok"),
    fontFamily:settings.fontFamily,fontStyle:settings.fontStyle,fontSize,...textEffects(a),align:settings.textAlign,
    opacity:a.opacity/100,wrap:"word",fill:settings.textColor||(community?COMMUNITY_CREAM:settings.template==="editorial"||settings.template==="clean"?GREEN:CREAM),
  });
  if (community) {
    while (headline.height() > h * 0.33 && fontSize > 16) {
      fontSize -= 1;
      headline.fontSize(fontSize);
    }
  }
  // Accent has its own line, so the highlighted words are never cut midway.
  const accentText = accent ? new Konva.Text({
    text:accent,fontFamily:settings.fontFamily,fontStyle:settings.fontStyle,fontSize:fontSize*.72,fill:"#ffffff",
    width:maxWidth-30,wrap:"word",lineHeight:1.1,
  }) : null;
  const accentHeight = accentText ? accentText.height()+22 : 0;
  headline.y(accentHeight);
  const totalH = headline.height() + accentHeight;
  const group = new Konva.Group({
    x:clamp(settings.headlineX,0,100)/100*(W-maxWidth),
    y:clamp(settings.headlineY,0,100)/100*Math.max(0,h-totalH-48)+24,
    draggable:!settings.headlineLocked,name:"headline",
  });
  if (a.background==="template"&&(settings.template==="panel"||settings.template==="editorial"||settings.template==="clean")) {
    group.add(new Konva.Rect({
      x:-35,y:-34,width:maxWidth+70,height:totalH+68,cornerRadius:25,
      fill:settings.template==="panel"?"rgba(3,54,38,.95)":"rgba(255,249,235,.97)",
    }));
    if (settings.template==="editorial") group.add(new Konva.Rect({
      x:-35,y:-34,width:11,height:totalH+68,cornerRadius:5,fill:RED,
    }));
  }
  addTextBackground(group,a,maxWidth,totalH,Math.max(headline.getTextWidth(),accentText?accentText.getTextWidth()+30:0),settings.textAlign);
  if (accentText) {
    const chipW=Math.min(maxWidth+8, accentText.getTextWidth()+30);
    group.add(new Konva.Rect({x:-6,y:-7,width:chipW,height:accentHeight-1,
      fill:settings.emphasisColor,cornerRadius:10}));
    accentText.x(10);
    group.add(accentText);
  }
  group.add(headline);
  if (a.background==="template" && settings.template==="gradient" && !accent) group.add(new Konva.Rect({
    y:totalH+17,x:0,width:170,height:8,cornerRadius:4,fill:RED,
  }));
  if (community) {
    const lineWidth = Math.min(380, maxWidth * 0.46);
    group.add(new Konva.Rect({
      x:(maxWidth-lineWidth)/2,y:totalH+19,width:lineWidth,height:10,
      cornerRadius:5,fill:COMMUNITY_RED,listening:false,
    }));
  }
  return {group, maxWidth, totalH};
}

export const FacebookKonvaCanvas = forwardRef<GraphicCanvasHandle, Props>(function FacebookKonvaCanvas(
  {settings, bitmap, onMove, onWarning, onSelect, onEditText,onChangeShape}, ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const activePart = useRef<GraphicPart|null>(null);
  const editingRef = useRef<HTMLTextAreaElement|null>(null);
  useEffect(()=>{
    const host=hostRef.current;
    const viewport=viewportRef.current;
    if (!host||!viewport) return;
    const h=settings.format==="landscape"?608:settings.format==="story"?1920:settings.format==="portrait"?1350:1080;
    const updateScale=()=>{
      const ratio=Math.min(1,viewport.clientWidth/W);
      host.style.transform="scale("+ratio+")";
      viewport.style.height=Math.round(h*ratio)+"px";
    };
    updateScale();
    const observer=new ResizeObserver(updateScale);
    observer.observe(viewport);
    return ()=>observer.disconnect();
  },[settings.format]);

  useEffect(()=>{
    const host=hostRef.current;
    if (!host)return;
    const h=settings.format==="landscape"?608:settings.format==="story"?1920:settings.format==="portrait"?1350:1080;
    host.replaceChildren();
    const stage=new Konva.Stage({container:host,width:W,height:h});
    stageRef.current=stage;
    const photoLayer=new Konva.Layer();
    const designLayer=new Konva.Layer();
    const selectionLayer=new Konva.Layer();
    stage.add(photoLayer,designLayer,selectionLayer);
    photoLayer.add(new Konva.Rect({width:W,height:h,fill:settings.photoFit==="contain"?CREAM:GREEN,listening:false}));
    if (bitmap) {
      const base=settings.photoFit==="contain"?
        Math.min(W/bitmap.width,h/bitmap.height):Math.max(W/bitmap.width,h/bitmap.height);
      const scale=base*settings.zoom/100;
      const dw=bitmap.width*scale,dh=bitmap.height*scale;
      const freeX=W-dw,freeY=h-dh;
      const x=freeX/2+freeX*settings.photoX/200;
      const y=freeY/2+freeY*settings.photoY/200;
      const crop=new Konva.Group({clipX:0,clipY:0,clipWidth:W,clipHeight:h});
      const pic=new Konva.Image({image:bitmap,x,y,width:dw,height:dh,draggable:true,name:"photo"});
      pic.on("dragstart",()=>{activePart.current="photo";onSelect("photo");});
      pic.on("dragend",()=>{
        const dx=freeX!==0?clamp(200*(pic.x()-freeX/2)/freeX,-100,100):0;
        const dy=freeY!==0?clamp(200*(pic.y()-freeY/2)/freeY,-100,100):0;
        onMove("photo",dx,dy);
      });
      crop.add(pic);photoLayer.add(crop);
      const sourcePixelsPerOutput=Math.min(bitmap.width/dw,bitmap.height/dh);
      onWarning(sourcePixelsPerOutput<.85?
        "Zdrojová fotografia je príliš malá na ostrý export pri tomto priblížení.": "");
    } else onWarning("");
    if (settings.template==="gradient") {
      designLayer.add(new Konva.Rect({
        width: W,
        listening: false,
        ...photoOverlayPaint(h, settings.overlay, settings.overlayColor, settings.overlayStart),
      }));
    } else if (settings.template==="community") {
      designLayer.add(new Konva.Rect({
        width:W,listening:false,
        ...communityOverlayPaint(h, settings.overlay, settings.overlayColor),
      }));
    } else if (settings.template==="split") {
      designLayer.add(new Konva.Rect({x:0,y:h*.67,width:W,height:h*.33,fill:GREEN,listening:false}));
    }
    const title=titleGroup(settings,h);
    title.group.visible(!settings.headlineHidden);
    designLayer.add(title.group);
    const nodes=new Map<GraphicPart,Konva.Node>([["headline",title.group]]);
    const transformer=new Konva.Transformer({
      rotateEnabled:false,flipEnabled:false,keepRatio:true,
      enabledAnchors:["top-left","top-right","bottom-left","bottom-right"],
      borderStroke:RED,anchorStroke:RED,anchorFill:"#fff",
      anchorSize:15,visible:false,
    });
    selectionLayer.add(transformer);
    const select=(group:Konva.Node)=>{
      const movable=group.draggable(),isShape=group.name().startsWith("shape:");
      transformer.rotateEnabled(isShape);transformer.keepRatio(!isShape);
      transformer.enabledAnchors(isShape?["top-left","top-center","top-right","middle-left","middle-right","bottom-left","bottom-center","bottom-right"]:["top-left","top-right","bottom-left","bottom-right"]);
      transformer.nodes(movable?[group]:[]);transformer.visible(movable);selectionLayer.batchDraw();
    };
    const guideX=new Konva.Line({points:[W/2,0,W/2,h],stroke:"#54b9e8",strokeWidth:3,dash:[12,8],listening:false,visible:false});
    const guideY=new Konva.Line({points:[0,h/2,W,h/2],stroke:"#54b9e8",strokeWidth:3,dash:[12,8],listening:false,visible:false});
    selectionLayer.add(guideX,guideY);
    const guides=(node:Konva.Node)=>{
      const box=node.getClientRect({relativeTo:stage});
      const dx=W/2-(box.x+box.width/2),dy=h/2-(box.y+box.height/2);
      const snapX=Math.abs(dx)<15,snapY=Math.abs(dy)<15;
      if(snapX)node.x(node.x()+dx);
      if(snapY)node.y(node.y()+dy);
      guideX.visible(snapX);guideY.visible(snapY);selectionLayer.batchDraw();
    };
    const hideGuides=()=>{guideX.hide();guideY.hide();selectionLayer.batchDraw();};
    function editText(part:"headline"|ExtraTextId,node:Konva.Node,value:string,limit:number,fontSize:number,family:string){
      const viewport=viewportRef.current;
      if(!viewport||editingRef.current||!node.draggable())return;
      const box=node.getClientRect({relativeTo:stage});
      const ratio=viewport.clientWidth/W;
      const input=document.createElement("textarea");
      input.value=value;input.maxLength=limit;input.setAttribute("aria-label","Upraviť text priamo v grafike");
      const left=Math.max(0,Math.min(W-180,box.x))*ratio;
      const top=Math.max(0,Math.min(h-180,box.y))*ratio;
      Object.assign(input.style,{position:"absolute",left:left+"px",top:top+"px",
        width:Math.max(100,Math.min(viewport.clientWidth-left,Math.max(box.width*ratio,180)))+"px",
        height:Math.max(72,Math.min(h*ratio-top,Math.max(box.height*ratio,72)))+"px",
        zIndex:"20",fontFamily:family,fontSize:Math.max(14,fontSize*ratio)+"px",
        lineHeight:"1.2",padding:"6px",border:"2px solid #54b9e8",borderRadius:"3px",
        background:"rgba(255,255,255,.97)",color:"#153e2c",resize:"none",boxSizing:"border-box"});
      editingRef.current=input;node.hide();transformer.hide();stage.batchDraw();viewport.appendChild(input);
      const finish=(commit:boolean)=>{
        if(editingRef.current!==input)return;
        editingRef.current=null;input.remove();node.show();select(node);stage.batchDraw();
        if(commit&&input.value!==value)onEditText(part,input.value);
      };
      input.addEventListener("blur",()=>finish(true));
      input.addEventListener("keydown",event=>{
        if(event.key==="Escape"){event.preventDefault();event.stopPropagation();finish(false);}
        if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)){event.preventDefault();finish(true);}
      });
      input.focus();input.select();
    }
    title.group.on("click tap dragstart",()=>{activePart.current="headline";select(title.group);onSelect("headline");});
    title.group.on("dblclick dbltap",()=>editText("headline",title.group,settings.title,160,settings.fontSize,settings.fontFamily));
    title.group.on("dragmove",()=>guides(title.group));
    if(activePart.current==="headline"&&!settings.headlineHidden)select(title.group);
    title.group.on("dragend",()=>{
      hideGuides();
      const x=clamp(title.group.x()/(W-title.maxWidth)*100,0,100);
      const y=clamp((title.group.y()-24)/Math.max(1,h-title.totalH-48)*100,0,100);
      onMove("headline",x,y);
    });
    title.group.on("transformend",()=>{
      const newFont=clamp(settings.fontSize*title.group.scaleX(),16,180);
      const x=clamp(title.group.x()/(W-title.maxWidth)*100,0,100);
      const y=clamp((title.group.y()-24)/Math.max(1,h-title.totalH-48)*100,0,100);
      onMove("headline",x,y,newFont);
    });
    if (settings.showBrand) {
      const {group,baseWidth,baseHeight}=logoGroup(settings,h);
      designLayer.add(group);nodes.set("logo",group);
      group.on("dragmove",()=>guides(group));
      group.on("click tap dragstart",()=>{activePart.current="logo";select(group);onSelect("logo");});
      if(activePart.current==="logo")select(group);
      group.on("dragend",()=>{
        hideGuides();
        const spaceX=Math.max(1,W-48-baseWidth*settings.logoScale/100);
        const spaceY=Math.max(1,h-48-baseHeight*settings.logoScale/100);
        onMove("logo",clamp((group.x()-24)/spaceX*100,0,100),clamp((group.y()-24)/spaceY*100,0,100));
      });
      group.on("transformend",()=>{
        const scale=clamp(settings.logoScale*group.scaleX(),50,200);
        const spaceX=Math.max(1,W-48-baseWidth*scale/100);
        const spaceY=Math.max(1,h-48-baseHeight*scale/100);
        onMove("logo",clamp((group.x()-24)/spaceX*100,0,100),clamp((group.y()-24)/spaceY*100,0,100),scale);
      });
    }
    for(const item of settings.extraTexts){
      const a:TextAppearance={...DEFAULT_TEXT_APPEARANCE,lineHeight:1,opacity:item.opacity,...item.appearance};
      const label=new Konva.Text({text:item.text,width:item.width,fontSize:item.size,fontFamily:item.family,fontStyle:item.style,
        fill:item.color,align:item.align,opacity:a.opacity/100,wrap:"word",...textEffects(a)});
      const node=new Konva.Group({name:item.id,x:clamp(item.x,0,100)/100*Math.max(0,W-item.width),
        y:clamp(item.y,0,100)/100*Math.max(0,h-label.height()),draggable:!item.locked,visible:!item.hidden});
      addTextBackground(node,a,item.width,label.height(),label.getTextWidth(),item.align);
      node.add(label);
      designLayer.add(node);nodes.set(item.id,node);
      node.on("click tap dragstart",()=>{activePart.current=item.id;select(node);onSelect(item.id);});
      node.on("dblclick dbltap",()=>editText(item.id,node,item.text,300,item.size,item.family));
      node.on("dragmove",()=>guides(node));
      node.on("dragend",()=>{
        hideGuides();
        onMove(item.id,clamp(node.x()/Math.max(1,W-item.width)*100,0,100),
          clamp(node.y()/Math.max(1,h-label.height())*100,0,100));
      });
      node.on("transformend",()=>{
        onMove(item.id,clamp(node.x()/Math.max(1,W-item.width)*100,0,100),
          clamp(node.y()/Math.max(1,h-label.height())*100,0,100),clamp(item.size*node.scaleX(),16,180));
      });
      if(activePart.current===item.id&&!item.hidden)select(node);
    }
    for(const item of settings.shapes??[]){
      const node=shapeGroup(item,h);
      designLayer.add(node);nodes.set(item.id,node);
      node.on("click tap dragstart",()=>{activePart.current=item.id;select(node);onSelect(item.id);});
      node.on("dragmove",()=>guides(node));
      const position=()=>({x:clamp(node.x()/W*100,0,100),y:clamp(node.y()/h*100,0,100)});
      node.on("dragend",()=>{hideGuides();onChangeShape(item.id,position());});
      node.on("transformend",()=>{
        const patch={...position(),width:clamp(item.width*node.scaleX(),4,2160),
          height:clamp(item.height*node.scaleY(),4,2160),rotation:((node.rotation()%360)+360)%360};
        onChangeShape(item.id,patch);
      });
      if(activePart.current===item.id&&!item.hidden)select(node);
    }
    for(const part of settings.layerOrder)nodes.get(part)?.moveToTop();
    stage.on("click tap",(event)=>{
      if(event.target===stage||event.target.name()==="photo"){
        activePart.current=event.target.name()==="photo"?"photo":null;
        if(activePart.current==="photo")onSelect("photo");
        transformer.nodes([]);transformer.visible(false);selectionLayer.batchDraw();
      }
    });
    // Transformer is an editing affordance, never part of the exported design.
    // In exportPng we temporarily hide it before making the PNG.
    (stage as Konva.Stage & {graphicTransformer?:Konva.Transformer}).graphicTransformer=transformer;
    stage.draw();
    return ()=>{
      if(editingRef.current){const input=editingRef.current;editingRef.current=null;input.remove();}
      if(stageRef.current===stage)stageRef.current=null;
      stage.destroy();
      host.replaceChildren();
    };
  },[settings,bitmap,onMove,onWarning,onSelect,onEditText,onChangeShape]);

  // Hide the selection handles from export without changing the preview state.
  useImperativeHandle(ref,()=>({
    async exportPng(){
      const stage=stageRef.current;
      if(!stage||!bitmap)throw new Error("Najprv nahraj fotografiu.");
      if(editingRef.current)throw new Error("Najprv dokonči úpravu textu kliknutím mimo neho.");
      const tr=(stage as Konva.Stage & {graphicTransformer?:Konva.Transformer}).graphicTransformer;
      const selection=tr?.getLayer();
      const wasVisible=selection?.visible()??false;
      selection?.visible(false);
      try{
        const canvas=stage.toCanvas({pixelRatio:1});
        return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(
          blob=>blob?resolve(blob):reject(new Error("Export PNG sa nepodaril.")),"image/png"));
      }finally{selection?.visible(wasVisible);selection?.batchDraw();}
    }
  }),[bitmap]);

  return <div ref={viewportRef} style={{width:"100%",position:"relative",overflow:"hidden"}} aria-label="Živý náhľad grafiky, potiahni fotografiu, nadpis alebo logo">
    <div ref={hostRef} style={{width:W,transformOrigin:"top left",touchAction:"none"}}/>
  </div>;
});