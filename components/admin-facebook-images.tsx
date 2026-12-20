"use client";
import { AdminMediaPicker } from "@/components/admin-media-picker";
import type { AdminImageInput, AdminLibraryImage } from "@/lib/admin-media-selection";
import { AdminFacebookArticleWebSchedule } from "@/components/admin-facebook-article-web-schedule";
import { AdminMediaHandoff } from "@/components/admin-media-handoff";
import { prepareOrderedMedia } from "@/lib/admin-media-append";
import type { TransferRole } from "@/lib/admin-media-targets";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { articlePortalSectionSlugs, portalSectionLabel } from "@/lib/portal";
import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {calendarMonthDays,calendarMonthLabel,calendarWeekdays,moveCalendarMonth} from "@/lib/event-calendar-view";
import {facebookWallTime,facebookPostsForDay,MAX_FACEBOOK_GALLERY_IMAGES,type FacebookImagePost} from "@/lib/facebook-image-post";
import {uploadAdminImage} from "@/lib/admin-image-upload";
import {uploadFacebookVideo} from "@/lib/admin-video-upload";
import {isFacebookVideoKey} from "@/lib/facebook-video";
import {AdminFacebookGraphicEditor} from "@/components/admin-facebook-graphic-editor";
import { AdminFacebookArticleHashtags } from "@/components/admin-facebook-article-hashtags";
import { appendFacebookArticleHashtags, type FacebookHashtagArticle } from "@/lib/facebook-article-hashtags";
import { AdminFacebookWeeklyPlanner } from "@/components/admin-facebook-weekly-planner";
import {AdminActionButton,AdminModalDialog} from "@/components/admin-interaction-system";
import {AdminInlineRowActions,AdminInlineCellInput} from "@/components/admin-inline-edit-controls";
import shared from "./admin-editorial-calendar.module.css";
import styles from "./admin-facebook-images.module.css";

type Data={items:FacebookImagePost[];calendar:FacebookImagePost[];page:number;pages:number;total:number;
  counts?:{draft:number;scheduled:number;published:number;sending:number;review:number;trash:number};
  trashAvailable?:boolean};
type Form={galleryKeys:string[];title:string;imageUrl:string;imageKey:string;caption:string;date:string;time:string;repeatedHour:string};
type PickerKind = "none" | "article" | "profile";
type PickerItem = {id:number;title:string;detail?:string;imageUrl:string;url:string;editHref?:string;draftVersion?:string;sharedToFacebook?:boolean};
type PickerGroup = {id:string;label:string;categories:Array<{slug:string;label:string}>};
const blank=(date="",time="09:00"):Form=>({galleryKeys:[],title:"Nový príspevok",imageUrl:"",imageKey:"",caption:"",date,time:date?time:"",repeatedHour:""});
function formFor(post:FacebookImagePost):Form {
  const wall=post.scheduledAt?facebookWallTime(post.scheduledAt):{date:"",time:""};
  // Keep the stored occurrence when an unchanged autumn-hour schedule is saved.
  return {...blank(),galleryKeys:post.galleryKeys??[],title:post.title,imageUrl:post.imageUrl,imageKey:post.imageKey,caption:post.caption,...wall,repeatedHour:""};
}
const subscribe=()=>()=>{};
const labels={draft:"Koncept",scheduled:"Naplánovaný",published:"Publikovaný"};
const filters={all:"Všetky",draft:"Koncepty",scheduled:"Naplánované",sending:"Odosiela sa",
  published:"Publikované",review:"Na preverenie"};
function visualStatus(post:FacebookImagePost){
  if(post.deletedAt)return {label:"V koši",kind:"trash"};
  if(post.publicationState==="SENDING")return {label:"Práve sa odosiela…",kind:"sending"};
  if(post.publicationState==="UNCERTAIN")return {label:"Na preverenie",kind:"review"};
  if(post.publicationState==="RETRY_PENDING")return {label:"Čaká na automatické opakovanie",kind:"scheduled"};
  if(post.publicationState==="RETRY_EXHAUSTED")return {label:"Opakovanie vyčerpané",kind:"review"};
  if(post.status==="published")return {label:"Publikovaný",kind:"published"};
  if(post.status==="scheduled")return {label:"Naplánovaný",kind:"scheduled"};
  return {label:"Koncept",kind:"draft"};
}
function facebookUrl(id:string|null|undefined,mediaKey?:string){
  if(!id)return null;
  if(/^\\d+_\\d+$/.test(id)){const [page,post]=id.split("_");return `https://www.facebook.com/${page}/posts/${post}`;}
  return /^\\d+$/.test(id)?isFacebookVideoKey(mediaKey??"")?`https://www.facebook.com/watch/?v=${id}`:`https://www.facebook.com/photo.php?fbid=${id}`:null;
}
const shownAt=(stamp:string|null|undefined)=>stamp?new Intl.DateTimeFormat("sk-SK",{
  dateStyle:"short",timeStyle:"short",timeZone:"Europe/Bratislava",
}).format(new Date(stamp)):"—";
export function AdminFacebookImages({initial,initialMonth}:{initial:Data;initialMonth:string}){
  const ready=useSyncExternalStore(subscribe,()=>true,()=>false);
  const[data,setData]=useState(initial),[month,setMonth]=useState(initialMonth),[status,setStatus]=useState("all"),[source,setSource]=useState("all"),[page,setPage]=useState(1);
  const[calendarView,setCalendarView]=useState<"week"|"month">("month");
  const[opening,setOpening]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[day,setDay]=useState<string|null>(null),[refresh,setRefresh]=useState(0);
  const[publisher,setPublisher]=useState<{enabled:boolean;connected:boolean;technicallyEnabled:boolean}|null>(null);
  const[publisherError,setPublisherError]=useState(""),[publisherBusy,setPublisherBusy]=useState(false);
  const[notionBusy,setNotionBusy]=useState(false);
  const[editor,setEditor]=useState<{post:FacebookImagePost|null}|null>(null),[form,setForm]=useState<Form>(blank()),[baseline,setBaseline]=useState(""),[editorError,setEditorError]=useState(""),[busy,setBusy]=useState(false);
  const[deleteTarget,setDeleteTarget]=useState<FacebookImagePost|null>(null),[deleteError,setDeleteError]=useState("");
  const[graphicOpen,setGraphicOpen]=useState(false);
  const[graphicIndex,setGraphicIndex]=useState(0);
  const galleryDrag=useRef<string|null>(null);
  const[openedAt,setOpenedAt]=useState(0);
  const[linkedEdit,setLinkedEdit]=useState<{post:FacebookImagePost;restore:Form}|null>(null);
  const[draftToSchedule,setDraftToSchedule]=useState<PickerItem|null>(null);
  const[pickerKind,setPickerKind]=useState<PickerKind>("none");
  const[pickerGroup,setPickerGroup]=useState("directory");
  const[pickerCategory,setPickerCategory]=useState("");
  const[pickerQuery,setPickerQuery]=useState("");
  const[articlePickerSection,setArticlePickerSection]=useState("");
  const[articlePickerStatus,setArticlePickerStatus]=useState<"published"|"draft">("published");
  const[articlePickerShared,setArticlePickerShared]=useState("");
  const[articlePickerFrom,setArticlePickerFrom]=useState("");
  const[articlePickerTo,setArticlePickerTo]=useState("");
  const[pickerRevision,setPickerRevision]=useState(0);
  const[pickerPage,setPickerPage]=useState(1);
  const[pickerItems,setPickerItems]=useState<PickerItem[]>([]);
  const[pickerPages,setPickerPages]=useState(1);
  const[pickerTotal,setPickerTotal]=useState(0);
  const[pickerGroups,setPickerGroups]=useState<PickerGroup[]>([]);
  const[pickerBusy,setPickerBusy]=useState(false);
  const[pickerError,setPickerError]=useState("");
  const[pickerMarkingAvailable,setPickerMarkingAvailable]=useState(true);
  const[pickerMarkerBusy,setPickerMarkerBusy]=useState<number|null>(null);
  const[selectionBusy,setSelectionBusy]=useState(false);
  const[hashtagArticle,setHashtagArticle]=useState<(FacebookHashtagArticle&{id:number})|null>(null);
  const[selectedContentUrl,setSelectedContentUrl]=useState("");
  const[selectedProfile,setSelectedProfile]=useState<{id:number;group:string;categorySlug:string;category:string;imageUrl:string}|null>(null);
  const[inlineDraft,setInlineDraft]=useState<{id:string;version:number;key:string;title:string;caption:string}|null>(null);
  const[inlineBusy,setInlineBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null),origin=useRef<HTMLElement|null>(null),openRequest=useRef<AbortController|null>(null),lock=useRef(false);
  useEffect(()=>{
    if(pickerKind!=="profile"||pickerGroups.length)return;
    const abort=new AbortController();
    fetch("/api/admin/facebook-images/profile-picker?catalog=1",{cache:"no-store",signal:abort.signal})
      .then(async response=>{
        const result=await response.json() as {groups?:PickerGroup[];error?:string};
        if(!response.ok||!result.groups)throw Error(result.error||"Kategórie sa nepodarilo načítať.");
        if(!abort.signal.aborted)setPickerGroups(result.groups);
      }).catch(error=>{if(!abort.signal.aborted)setPickerError(error instanceof Error?error.message:"Načítanie kategórií zlyhalo.");});
    return()=>abort.abort();
  },[pickerKind,pickerGroups.length]);
  useEffect(()=>{
    if(!editor||graphicOpen||draftToSchedule||pickerKind==="none"||(pickerKind==="profile"&&!pickerCategory)){
      return;
    }
    const abort=new AbortController();
    const params=new URLSearchParams({page:String(pickerPage),query:pickerQuery});
    if(pickerKind==="profile") {params.set("category",pickerCategory);params.set("group",pickerGroup);}
    else {
      if(articlePickerSection)params.set("section",articlePickerSection);
      if(articlePickerShared)params.set("shared",articlePickerShared);
      if(articlePickerStatus==="draft")params.set("status","draft");
      else {
        if(articlePickerFrom)params.set("from",articlePickerFrom);
        if(articlePickerTo)params.set("to",articlePickerTo);
      }
    }
    const endpoint=pickerKind==="article"?"article-picker":"profile-picker";
    const timer=window.setTimeout(()=>{
      setPickerBusy(true);
      setPickerError("");
      fetch("/api/admin/facebook-images/"+endpoint+"?"+params,{cache:"no-store",signal:abort.signal})
        .then(async response=>{
          const result=await response.json() as {articles?:PickerItem[];items?:PickerItem[];page?:number;totalPages?:number;total?:number;markingAvailable?:boolean;error?:string};
          if(!response.ok)throw Error(result.error||"Zoznam sa nepodarilo načítať.");
          if(abort.signal.aborted)return;
          setPickerItems(result.articles||result.items||[]);
          setPickerMarkingAvailable(result.markingAvailable!==false);
          if(pickerKind==="article"&&result.markingAvailable===false&&articlePickerShared){
            setArticlePickerShared("");setPickerPage(1);
          }else if(pickerKind==="article"&&result.page&&result.page!==pickerPage){
            setPickerPage(result.page);
          }
          setPickerPages(result.totalPages||1);
          setPickerTotal(result.total||0);
        }).catch(error=>{if(!abort.signal.aborted)setPickerError(error instanceof Error?error.message:"Načítanie zlyhalo.");})
        .finally(()=>{if(!abort.signal.aborted)setPickerBusy(false);});
    },pickerQuery?250:0);
    return()=>{window.clearTimeout(timer);abort.abort();};
  },[editor,graphicOpen,draftToSchedule,pickerKind,pickerGroup,pickerCategory,pickerQuery,pickerPage,articlePickerSection,articlePickerShared,articlePickerStatus,articlePickerFrom,articlePickerTo,pickerRevision]);
  async function markAlreadyShared(item:PickerItem, sharedToFacebook:boolean){
    if(pickerMarkerBusy!==null||selectionBusy||busy)return;
    setPickerMarkerBusy(item.id);setPickerError("");
    try{
      const response=await fetch("/api/admin/facebook-images/content-share-marker",{
        method:"POST",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({group:pickerKind==="article"?"article":pickerGroup,
          category:pickerKind==="article"?"":pickerCategory,entityId:item.id,sharedToFacebook}),
      });
      const result=await response.json() as {error?:string;sharedToFacebook?:boolean};
      if(!response.ok)throw Error(result.error||"Označenie sa nepodarilo uložiť.");
      setPickerItems(old=>old.map(row=>row.id===item.id?{...row,sharedToFacebook}:row));
      if(pickerKind==="article"&&articlePickerShared)setPickerRevision(old=>old+1);
    }catch(error){setPickerError(error instanceof Error?error.message:"Označenie sa nepodarilo uložiť.");}
    finally{setPickerMarkerBusy(null);}
  }
  async function selectContent(item:PickerItem){
    if(item.editHref||selectionBusy||busy||lock.current)return;
    setSelectionBusy(true);setPickerError("");setEditorError("");
    const endpoint=pickerKind==="article"?"article-picker":"profile-picker";
    try{
      const response=await fetch("/api/admin/facebook-images/"+endpoint,{
        method:"POST",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},
        body:JSON.stringify(pickerKind==="article"?{articleId:item.id}:{profileId:item.id,group:pickerGroup,category:pickerCategory}),
      });
      const result=await response.json() as {
        article?:{id:number;title:string;url:string;excerpt?:string;category?:string};
        profile?:{id:number;title:string;url:string};
        image?:{imageUrl:string;imageKey:string};imageWarning?:string;
        error?:string;
      };
      if(!response.ok)throw Error(result.error||"Obsah sa nepodarilo prevziať.");
      const selected=result.article||result.profile;
      if(!selected)throw Error("Neúplná odpoveď pri výbere obsahu.");
      // An older article may render its photo publicly even when its R2
      // image_key is missing/stale. If server-side copying fails, use the
      // already-visible same-origin thumbnail and stage it through the normal
      // authenticated FB upload. Never save the article URL as an FB media key.
      let selectedImage=result.image;
      let imageWarning=result.imageWarning||"";
      if(!selectedImage?.imageKey&&item.imageUrl){
        try{
          const source=new URL(item.imageUrl,window.location.origin);
          const safeLocalImage=source.origin===window.location.origin&&
            /^\/(?:media\/(?!safe\/|quarantine\/|quality-missing-candidates\/)|images\/|migrated-media\/)/i.test(source.pathname);
          if(safeLocalImage){
            const photoResponse=await fetch(source.pathname+source.search,{credentials:"same-origin",cache:"no-store"});
            if(!photoResponse.ok)throw Error("Titulný obrázok nie je dostupný.");
            const blob=await photoResponse.blob();
            const mime=blob.type.split(";")[0].toLowerCase();
            if(!["image/jpeg","image/png","image/webp","image/avif"].includes(mime)||!blob.size||blob.size>8*1024*1024)
              throw Error("Titulný obrázok nie je podporovaný alebo presahuje 8 MB.");
            let file:File;
            if(mime==="image/avif"){
              // FB accepts JPEG/PNG/WebP, while the source article can use AVIF.
              const bitmap=await createImageBitmap(blob);
              try{
                const canvas=document.createElement("canvas");
                const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
                canvas.width=Math.max(1,Math.round(bitmap.width*scale));
                canvas.height=Math.max(1,Math.round(bitmap.height*scale));
                const context=canvas.getContext("2d");
                if(!context)throw Error("Prevod fotografie zlyhal.");
                context.drawImage(bitmap,0,0,canvas.width,canvas.height);
                const webp=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(
                  value=>value?resolve(value):reject(Error("Prevod fotografie zlyhal.")),"image/webp",0.84));
                file=new File([webp],"fotografia-clanku.webp",{type:"image/webp"});
              }finally{bitmap.close();}
            }else{
              const extension=mime==="image/png"?"png":mime==="image/webp"?"webp":"jpg";
              file=new File([blob],"fotografia-clanku."+extension,{type:mime});
            }
            const uploaded=await uploadAdminImage(file,"facebook-images");
            selectedImage={imageUrl:uploaded.imageUrl,imageKey:uploaded.imageKey};
            imageWarning="";
          }
        }catch{
          // The server warning remains visible; no partial/unsafe image key
          // is put into the unsaved Facebook post.
        }
      }
      if(!selectedImage?.imageKey&&item.imageUrl&&!imageWarning)
        imageWarning="Titulný obrázok sa nepodarilo preniesť. Nahraj ho ručne.";
      const linkLabel=pickerKind==="article"?"Celý článok":"Viac informácií";
      setForm(old=>{
        const previous=selectedContentUrl;
        let caption=old.caption;
        caption=caption.split("\n").filter(line=>
          !(previous&&line.includes(previous)) &&
          !/^(?:Celý článok|Viac informácií): https:\/\/psipedia\.sk\//.test(line.trim())
        ).join("\n").trim();
        const link=linkLabel+": "+selected.url;
        if(!caption.includes(selected.url))caption=[caption,link].filter(Boolean).join("\n\n");
        return {...old,title:selected.title.slice(0,200),caption,
          galleryKeys:[],imageUrl:selectedImage?.imageUrl||"",imageKey:selectedImage?.imageKey||""};
      });
      setSelectedContentUrl(selected.url);
      setHashtagArticle(result.article??null);
      const shortCategoryNames:Record<string,string>={
        veterinari:"Veterinár",treneri:"Tréner / psia škola",
        "kynologicke-kluby":"Kynologický klub","chovatelske-kluby":"Chovateľský klub",
        "chovatelske-stanice":"Chovateľská stanica","salony-a-sluzby":"Psí salón",
        "hotely-a-opatrovanie":"Hotel / opatrovanie",vencenie:"Venčenie",
        fyzioterapia:"Fyzioterapia","dalsie-sluzby":"Služby pre psov",
      };
      const categoryLabel=(pickerGroup==="directory"?shortCategoryNames[pickerCategory]:null)||
        pickerGroups.find(group=>group.id===pickerGroup)?.categories
        .find(category=>category.slug===pickerCategory)?.label||pickerCategory;
      setSelectedProfile(result.profile?{id:selected.id,group:pickerGroup,categorySlug:pickerCategory,category:categoryLabel,imageUrl:selectedImage?.imageUrl||""}:null);
      setPickerError(result.profile&&!selectedImage?.imageKey?imageWarning:"");
      setNotice(result.profile?(selectedImage?.imageKey
        ?"Profil a hlavný obrázok boli prevzaté. V editore môžeš vybrať šablónu Predstavujeme profil."
        :"Profil bol prevzatý bez dostupného hlavného obrázka. V editore ho môžeš nahrať ručne.")
        :selectedImage?.imageKey
        ?"Obsah aj fotografia boli prevzaté. Môžeš otvoriť editor grafiky."
        :"Obsah bol prevzatý bez fotografie. Pred vytvorením grafiky nahraj fotografiu.");
      setPickerKind("none");
    }catch(error){setPickerError(error instanceof Error?error.message:"Výber obsahu zlyhal.");}
    finally{setSelectionBusy(false);}
  }
  async function reloadSelectedProfileImage():Promise<string>{
    if(!selectedProfile)throw Error("Najprv vyber profil z adresára.");
    const response=await fetch("/api/admin/facebook-images/profile-picker",{
      method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({profileId:selectedProfile.id,group:selectedProfile.group,category:selectedProfile.categorySlug}),
    });
    const result=await response.json() as {image?:{imageUrl:string};imageWarning?:string;error?:string};
    if(!response.ok)throw Error(result.error||"Hlavný obrázok sa nepodarilo načítať.");
    const url=result.image?.imageUrl||"";
    if(!url)throw Error(result.imageWarning||"Profil nemá dostupný hlavný obrázok. Nahraj ho ručne.");
    setSelectedProfile(old=>old?{...old,imageUrl:url}:old);
    return url;
  }
  const queryKey=`${month}|${status}|${source}|${page}|${refresh}`;
  const activeInline=inlineDraft?.key===queryKey&&data.items.some(item=>
    item.id===inlineDraft.id&&item.version===inlineDraft.version)?inlineDraft:null;
  function editableDraft(post:FacebookImagePost){
    return post.status==="draft"&&post.source==="manual"&&post.approvalStatus==="UNREVIEWED"&&
      !post.deletedAt&&!post.articleId&&!post.directPublishConsent&&
      (!post.publicationState||post.publicationState==="PENDING")&&!post.attemptStartedAt;
  }
  function beginInline(post:FacebookImagePost){
    if(!editableDraft(post)||inlineBusy||busy)return;
    setNotice("");setError("");
    setInlineDraft({id:post.id,version:post.version,key:queryKey,title:post.title,caption:post.caption});
  }
  async function saveInline(){
    const draft=activeInline;
    if(!draft||inlineBusy||busy)return;
    setInlineBusy(true);setError("");
    try{
      const response=await fetch("/api/admin/facebook-images/"+encodeURIComponent(draft.id),{
        method:"PATCH",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({action:"set-inline-text",expectedVersion:draft.version,
          title:draft.title,caption:draft.caption}),
      });
      const result=await response.json() as {error?:string;post?:FacebookImagePost};
      if(!response.ok||!result.post)throw new Error(result.error||"Text konceptu sa nepodarilo uložiť.");
      setData(current=>({...current,items:current.items.map(item=>
        item.id===draft.id?result.post!:item)}));
      setInlineDraft(null);
      setNotice("Text konceptu bol uložený bez schválenia alebo publikovania.");
    }catch(error){setError(error instanceof Error?error.message:"Rýchla úprava zlyhala.");}
    finally{setInlineBusy(false);}
  }
  const[settledQuery,setSettledQuery]=useState(queryKey);
  const initialQueryHandled=useRef(false);
  const incomingDraftHandled=useRef(false);
  useEffect(()=>{
    if(!ready||incomingDraftHandled.current)return;
    incomingDraftHandled.current=true;
    const id=new URLSearchParams(window.location.search).get("openDraft");
    if(!id||!/^[a-f0-9-]{36}$/.test(id))return;
    const controller=new AbortController();
    fetch("/api/admin/facebook-images/"+encodeURIComponent(id),{cache:"no-store",signal:controller.signal})
      .then(async response=>{
        const data=await response.json() as {post?:FacebookImagePost;error?:string};
        if(!response.ok||!data.post)throw Error(data.error||"Príspevok nebol nájdený.");
        const next=formFor(data.post);
        setOpenedAt(Date.now());setForm(next);setBaseline(JSON.stringify(next));setEditor({post:data.post});
      }).catch(error=>{if(!controller.signal.aborted)setError(error instanceof Error?error.message:"Načítanie zlyhalo.");});
    return()=>controller.abort();
  },[ready]);
  const loading=opening||settledQuery!==queryKey;
  const dirty=!!editor && JSON.stringify(form)!==baseline;
  const canPlanDraft=!editor?.post&&!form.imageKey&&!form.imageUrl&&!form.galleryKeys.length&&!form.caption&&form.title===blank().title;
  useEffect(()=>{
    // SSR already delivered the first calendar/list view. A duplicate GET at
    // hydration re-reads the same D1 rows and image metadata unnecessarily.
    // Changed filters, explicit refresh and 12s live polling still fetch.
    if(!initialQueryHandled.current){initialQueryHandled.current=true;return;}
    const abort=new AbortController();
    fetch(`/api/admin/facebook-images?month=${month}&status=${status}&source=${source}&page=${page}`,{signal:abort.signal,cache:"no-store"}).then(async r=>{const body=await r.json() as Data & {error?:string};if(!r.ok)throw new Error(body.error||"Načítanie zlyhalo.");setData(body);setError("");}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setSettledQuery(queryKey);});
    return()=>abort.abort();
  },[month,status,source,page,refresh,queryKey]);
  useEffect(()=>{const controller=new AbortController();
    fetch("/api/admin/facebook-images/publisher",{cache:"no-store",signal:controller.signal})
      .then(async response=>{const data=await response.json() as {enabled:boolean;connected:boolean;technicallyEnabled:boolean;error?:string};
        if(!response.ok)throw new Error(data.error||"Publikovanie nie je dostupné.");setPublisher(data);setPublisherError("");})
      .catch(error=>{if(!controller.signal.aborted)setPublisherError(error instanceof Error?error.message:"Nastavenie nie je dostupné.");});
    return()=>controller.abort();
  },[refresh]);
  // Live status is read from D1; never infer Meta success from elapsed time.
  // Do not modify a form with unsaved changes while refresh is running.
  useEffect(()=>{
    if(!ready)return;
    let cancelled=false;
    const timer=window.setInterval(()=>{
      if(document.visibilityState!=="visible"||busy||notionBusy||opening)return;
      setRefresh(value=>value+1);
      const postId=editor?.post?.id;
      if(!postId||dirty)return;
      void fetch(`/api/admin/facebook-images/${postId}`,{cache:"no-store"})
        .then(async response=>response.ok?(await response.json() as {post:FacebookImagePost}).post:null)
        .then(updated=>{
          if(!cancelled&&updated)setEditor(previous=>previous?.post?.id===updated.id?
            {post:updated}:previous);
        }).catch(()=>undefined);
    },12000);
    return()=>{cancelled=true;window.clearInterval(timer);};
  },[ready,busy,notionBusy,opening,editor?.post?.id,dirty]);
  async function setAutomatic(enabled:boolean){
    if(publisherBusy||!publisher)return;setPublisherBusy(true);setPublisherError("");
    try{const response=await fetch("/api/admin/facebook-images/publisher",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({enabled})});
      const body=await response.json() as {enabled:boolean;connected:boolean;technicallyEnabled:boolean;error?:string};
      if(!response.ok)throw new Error(body.error||"Nastavenie sa neuložilo.");
      setPublisher(body);setNotice(enabled?"Hlavný STOP vypnutý. Automaticky sa odošlú iba individuálne schválené príspevky.":"Hlavný STOP zapnutý. Nezačne sa žiadne ďalšie automatické odosielanie na Facebook.");
    }catch(error){setPublisherError(error instanceof Error?error.message:"Nastavenie sa neuložilo.");}finally{setPublisherBusy(false);}
  }
  async function syncNotion() {
    if(notionBusy)return;
    setNotionBusy(true);setError("");setNotice("");
    try {
      const response=await fetch("/api/admin/notion-facebook-images-sync",{method:"POST"});
      const body=await response.json() as {summary?:{enabled:boolean;scanned:number;created:number;updated:number;writtenBack:number;failed:number;conflicts:number;invalid:number;adminExport?:{enabled:boolean;created:number;updated:number;trashed:number;restored:number;failed:number}};error?:string};
      if(!response.ok||!body.summary)throw new Error(body.error||"Synchronizácia Notion zlyhala.");
      const result=body.summary;
      setNotice(!result.enabled?"Prepojenie Notion Facebook obrázky ešte nie je technicky povolené.":
        `Notion: spracované ${result.scanned}, nové ${result.created}, aktualizované ${result.updated}, spätný zápis ${result.writtenBack}, konflikty ${result.conflicts}, neúplné ${result.invalid}, chyby ${result.failed}. Admin → Notion: ${result.adminExport?.enabled?"zapnuté":"vypnuté"}; nové ${result.adminExport?.created??0}, úpravy ${result.adminExport?.updated??0}, archivované v Notione ${result.adminExport?.trashed??0}, obnovené ${result.adminExport?.restored??0}, chyby ${result.adminExport?.failed??0}.`);
      setRefresh(v=>v+1);
    }catch(e){setError(e instanceof Error?e.message:"Synchronizácia Notion zlyhala.");}
    finally{setNotionBusy(false);}
  }
  function requestPermanentRemoval(post:FacebookImagePost) {
    // The editor may have diverged from its saved version. Never discard those changes by deleting.
    if(busy||lock.current||notionBusy||post.publicationState==="SENDING"||
      (editor?.post?.id===post.id&&dirty))return;
    setDeleteError("");setEditorError("");setError("");setDeleteTarget(post);
  }
  function cancelPermanentRemoval() {
    if(busy||lock.current)return;
    setDeleteTarget(null);setDeleteError("");
  }
  async function permanentlyRemove() {
    const post=deleteTarget;
    // Execution-time guard matters independently of button state and dialog visibility.
    if(!post||busy||lock.current||notionBusy||post.publicationState==="SENDING"||
      (editor?.post?.id===post.id&&dirty))return;
    lock.current=true;setBusy(true);setDeleteError("");setEditorError("");setError("");
    try {
      const response=await fetch(`/api/admin/facebook-images/${post.id}/trash`,{
        method:"DELETE",headers:{"content-type":"application/json"},
        body:JSON.stringify({confirm:true,expectedVersion:post.version}),
      });
      const result=await response.json() as {deleted?:boolean;error?:string};
      if(!response.ok||!result.deleted)throw new Error(result.error||"Trvalé odstránenie zlyhalo.");
      if(editor?.post?.id===post.id){dialog.current?.close();setEditor(null);}
      setDeleteTarget(null);
      setNotice("Príspevok bol natrvalo odstránený z administrácie Psipedia. Na Facebooku zostal zverejnený, ak už bol publikovaný. Synchronizácia s Notionom môže prebehnúť neskôr.");
      setRefresh(value=>value+1);
      // The row/editor trigger can disappear after a successful removal.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        document.querySelector<HTMLElement>("[data-facebook-create-post]")?.focus();
      }));
    }catch(e){
      const message=e instanceof Error?e.message:"Trvalé odstránenie zlyhalo.";
      setDeleteError(message);
      if(editor?.post?.id===post.id)setEditorError(message);
      else setError(message);
    }finally{lock.current=false;setBusy(false);}
  }
  async function setApproval(approved:boolean,mode:"scheduled"|"direct"="scheduled") {
    if(busy||lock.current||!editor?.post||dirty)return;setBusy(true);setEditorError("");
    try{const response=await fetch(`/api/admin/facebook-images/${editor.post.id}/approval`,{
      method:"PUT",headers:{"content-type":"application/json"},
      body:JSON.stringify({approved,expectedVersion:editor.post.version,mode})});
      const body=await response.json() as {post:FacebookImagePost;error?:string};
      if(!response.ok||!body.post)throw new Error(body.error||"Schválenie zlyhalo.");
      setEditor({post:body.post});setNotice(mode==="direct"?(approved?"Súhlas majiteľa zaznamenaný. Priame publikovanie z ChatGPT zatiaľ vyžaduje samostatné bezpečné prepojenie.":"Súhlas majiteľa odvolaný."):
  (approved?"Naplánované publikovanie individuálne povolené.":"Povolenie naplánovaného publikovania odvolané."));setRefresh(v=>v+1);
    }catch(error){setEditorError(error instanceof Error?error.message:"Schválenie zlyhalo.");}finally{setBusy(false);}
  }
  useEffect(()=>{if(editor&&!dialog.current?.open)dialog.current?.showModal();},[editor]);
  useEffect(()=>{if(!dirty)return;const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",prevent);return()=>window.removeEventListener("beforeunload",prevent);},[dirty]);
  useEffect(()=>()=>openRequest.current?.abort(),[]);
  function close(){if(lock.current||busy)return;if(graphicOpen){setGraphicOpen(false);return;}if(linkedEdit){if(JSON.stringify(form)!==JSON.stringify(formFor(linkedEdit.post))&&!window.confirm("Zahodiť neuložené zmeny?"))return;setForm(linkedEdit.restore);setLinkedEdit(null);return;}if(draftToSchedule){setDraftToSchedule(null);return;}if(dirty&&!window.confirm("Zahodiť neuložené zmeny?"))return;dialog.current?.close();setEditor(null);origin.current?.focus();}
  function edit(post:FacebookImagePost|null,date="",time="09:00"){
    origin.current=document.activeElement as HTMLElement;setEditorError("");setNotice("");setGraphicOpen(false);openRequest.current?.abort();
    setPickerKind("none");setPickerQuery("");setPickerPage(1);setPickerCategory("");setPickerError("");setSelectedContentUrl("");setSelectedProfile(null);setHashtagArticle(null);
    if(!post){const next=blank(date,time);setForm(next);setBaseline(JSON.stringify(next));setEditor({post:null});return;}
    const abort=new AbortController();openRequest.current=abort;setOpening(true);
    fetch(`/api/admin/facebook-images/${post.id}`,{signal:abort.signal,cache:"no-store"}).then(async r=>{const body=await r.json() as {post:FacebookImagePost;error?:string};if(!r.ok)throw new Error(body.error||"Načítanie zlyhalo.");if(abort.signal.aborted)return;const next=formFor(body.post);setOpenedAt(Date.now());setForm(next);setBaseline(JSON.stringify(next));setEditor({post:body.post});}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setOpening(false);});
  }
  async function upload(file:AdminImageInput):Promise<boolean>{if(lock.current)return false;lock.current=true;setBusy(true);setEditorError("");
    try{
      const isVideo=!("kind" in file)&&(["video/mp4","video/quicktime"].includes(file.type)||/\.(mp4|mov)$/i.test(file.name));
      if((linkedEdit||editor?.post?.articleId)&&isVideo)throw Error("Pre článok vyber fotografiu, nie video.");
      if(!isVideo&&!["image/jpeg","image/png","image/webp"].includes(file.type))
        throw new Error("Použi obrázok JPG/PNG/WebP alebo video MP4/MOV.");
      const media=isVideo&&!("kind" in file)?await uploadFacebookVideo(file):await uploadAdminImage(file,"facebook-images");
      setForm(old=>({...old,galleryKeys:[],imageUrl:media.imageUrl,imageKey:media.imageKey}));
      return true;
    }
    catch(e){setEditorError(e instanceof Error?e.message:"Upload zlyhal.");return false;}finally{lock.current=false;setBusy(false);}
  }
  const photoKeys=form.galleryKeys.length?form.galleryKeys:form.imageKey&&!isFacebookVideoKey(form.imageKey)?[form.imageKey]:[];
  async function editLinkedDraft(){
    if(!draftToSchedule||lock.current||busy)return;
    lock.current=true;setBusy(true);setEditorError("");
    try{
      const response=await fetch(`/api/admin/facebook-articles/${draftToSchedule.id}`,{method:"POST"});
      const body=await response.json() as {post?:FacebookImagePost;error?:string};
      if(!response.ok||!body.post||body.post.articleId!==draftToSchedule.id||body.post.status!=="draft"||body.post.scheduledAt||body.post.approvalStatus!=="UNREVIEWED")throw Error(body.error||"Upraviť možno iba nenaplánovaný Facebook koncept.");
      setLinkedEdit({post:body.post,restore:form});setForm(formFor(body.post));
    }catch(error){setEditorError(error instanceof Error?error.message:"Facebook koncept sa nepodarilo otvoriť.");}
    finally{lock.current=false;setBusy(false);}
  }
  const galleryAllowed=!linkedEdit&&!editor?.post?.articleId&&!editor?.post?.notionPageId;
  function withPhotoKeys(old:Form,keys:string[]):Form{
    return {...old,galleryKeys:keys.length>1?keys:[],imageKey:keys[0]??"",imageUrl:keys[0]?"/media/"+keys[0]:""};
  }
  async function uploadPhotos(files:AdminImageInput[],replaceIndex?:number){
    if(lock.current||!galleryAllowed)return false;
    const existing=[...photoKeys];
    if(replaceIndex===undefined&&existing.length+files.length>MAX_FACEBOOK_GALLERY_IMAGES){setEditorError("Najviac 10 fotografií.");return false;}
    lock.current=true;setBusy(true);setEditorError("");
    try{
      const keys:string[]=[];
      for(const file of files){
        if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("Použi JPG, PNG alebo WebP.");
        keys.push((await uploadAdminImage(file,"facebook-images")).imageKey);
      }
      if(replaceIndex!==undefined)existing.splice(replaceIndex,1,...keys);else existing.push(...keys);
      if(new Set(existing).size!==existing.length)throw Error("Táto fotografia už je v galérii.");
      setForm(old=>withPhotoKeys(old,existing));return keys[0]??false;
    }catch(error){setEditorError(error instanceof Error?error.message:"Upload zlyhal.");return false;}
    finally{lock.current=false;setBusy(false);}
  }
  async function applyLibraryTransfer(role:TransferRole,images:AdminLibraryImage[],append=false){
    if(lock.current||busy||opening||!ready||notionBusy)throw Error("Editor je zaneprázdnený.");
    if(append&&(!editor?.post||editor.post.status!=="draft"||!galleryAllowed||locked||editingVideo||graphicOpen))throw Error("Fotografie možno pridať len do upraviteľného ručného konceptu.");
    if(!append&&editor)throw Error("Najprv zavri otvorený príspevok.");
    lock.current=true;setBusy(true);setEditorError("");
    try{
      const receipts=await prepareOrderedMedia(images,"facebook-images",MAX_FACEBOOK_GALLERY_IMAGES);
      const keys=receipts.map(receipt=>receipt.imageKey);
      if(append){
        const next=[...new Set([...photoKeys,...keys])];
        if(next.length>MAX_FACEBOOK_GALLERY_IMAGES)throw Error("Galéria môže obsahovať najviac 10 fotografií.");
        setForm(old=>withPhotoKeys(old,next));
      }else{
        const initialForm=blank();
        origin.current=document.activeElement as HTMLElement;
        setPickerKind("none");setPickerQuery("");setPickerPage(1);setPickerCategory("");setPickerError("");setSelectedContentUrl("");setSelectedProfile(null);setHashtagArticle(null);
        setBaseline(JSON.stringify(initialForm));
        setForm(withPhotoKeys(initialForm,keys));
        setEditor({post:null});
        setGraphicIndex(0);setGraphicOpen(role==="graphic");
      }
    }finally{lock.current=false;setBusy(false);}
  }
  function reorderPhoto(source:string,target:string){
    const next=[...photoKeys],from=next.indexOf(source),to=next.indexOf(target);
    if(from<0||to<0||from===to||lock.current||locked)return;
    next.splice(to,0,...next.splice(from,1));setForm(old=>withPhotoKeys(old,next));
  }
  function movePhoto(index:number,direction:number){
    const next=[...photoKeys],target=index+direction;
    if(target<0||target>=next.length)return;
    [next[index],next[target]]=[next[target],next[index]];
    setForm(old=>withPhotoKeys(old,next));
  }
  async function save(target:"draft"|"scheduled",cancel=false){if(lock.current||!editor)return;lock.current=true;setBusy(true);setEditorError("");
    try{
      if(linkedEdit && draftToSchedule){
        const response=await fetch(`/api/admin/facebook-articles/${draftToSchedule.id}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({editUnscheduledDraft:true,expectedVersion:linkedEdit.post.version,title:form.title,caption:form.caption,imageKey:form.imageKey})});
        const result=await response.json() as {post?:FacebookImagePost;error?:string};
        if(!response.ok||!result.post||result.post.id!==linkedEdit.post.id||result.post.status!=="draft")throw Error(result.error||"Uloženie Facebook konceptu sa nepotvrdilo.");
        setForm(linkedEdit.restore);setLinkedEdit(null);setRefresh(value=>value+1);return;
      }
      if(editor.post?.articleId){
        const {id,articleId,version,status}=editor.post;
        const response=await fetch(`/api/admin/facebook-articles/${articleId}`,{method:"PUT",headers:{"content-type":"application/json"},
          body:JSON.stringify({...(status==="scheduled"?{editScheduledContent:true,postId:id}:{editUnscheduledDraft:true}),
            expectedVersion:version,title:form.title,caption:form.caption,imageKey:form.imageKey})});
        const result=await response.json() as {post?:FacebookImagePost;error?:string};
        if(!response.ok||!result.post||result.post.id!==id||result.post.status!==status)throw Error(result.error||"Uloženie Facebook príspevku sa nepotvrdilo.");
        dialog.current?.close();setEditor(null);setRefresh(value=>value+1);setNotice("Grafika a popis boli uložené. Termín ani schválenie sa nezmenili.");origin.current?.focus();return;
      }
      let payload={...form,status:target,expectedVersion:editor.post?.version,...(cancel?{date:"",time:""}:{})};
      // An unchanged repeated local time is the already saved UTC occurrence, not a new choice.
      if(editor.post?.scheduledAt && !payload.repeatedHour && !cancel){const prior=facebookWallTime(editor.post.scheduledAt);if(prior.date===payload.date&&prior.time===payload.time){
        const {facebookScheduleInstant}=await import("@/lib/facebook-image-post");payload={...payload,repeatedHour:Date.parse(facebookScheduleInstant(payload.date,payload.time,"earlier"))===Date.parse(editor.post.scheduledAt)?"earlier":"later"};
      }}
      const r=await fetch(`/api/admin/facebook-images${editor.post?`/${editor.post.id}`:""}`,{method:editor.post?"PUT":"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const body=await r.json() as {error?:string};if(!r.ok)throw new Error(body.error||"Uloženie zlyhalo.");
      dialog.current?.close();setEditor(null);setRefresh(v=>v+1);setNotice(cancel?"Naplánovanie zrušené.":"Príspevok uložený. Nič sa neodoslalo na Facebook.");origin.current?.focus();
    }catch(e){setEditorError(e instanceof Error?e.message:"Uloženie zlyhalo.");}finally{lock.current=false;setBusy(false);}
  }
  const entry=(post:FacebookImagePost)=>{
    const appearance=visualStatus(post);
    return <AdminActionButton type="button" key={post.id} className={`${shared.entry} ${styles.entry}`} disabled={loading||!ready} onClick={()=>edit(post)}>
      <span className={`${styles.statusPill} ${styles[appearance.kind]}`}>{appearance.label}</span>
      <span className={shared.entryTitle}>{post.articleId?"Článok · ":""}{post.title}</span>
      {post.scheduledAt&&<time dateTime={post.scheduledAt}>{facebookWallTime(post.scheduledAt).time}</time>}
    </AdminActionButton>;
  };
  const published=editor?.post?.status==="published";
  // Explicitly rejected Meta throttles are safe to cancel/replan. Unknown
  // transport results and in-flight attempts remain immutable.
  const attempted=editor?.post?.publicationState
    && !["PENDING","RETRY_PENDING","RETRY_EXHAUSTED"].includes(editor.post.publicationState);
  const articlePost=editor?.post?.articleId?editor.post:null;
  const articleContentEditable=!!articlePost && (articlePost.publicationState??"PENDING")==="PENDING" &&
    articlePost.attemptStartedAt==null && articlePost.facebookPostId==null &&
    (articlePost.status==="draft"&&articlePost.approvalStatus==="UNREVIEWED" ||
     articlePost.status==="scheduled"&&!!articlePost.scheduledAt&&Date.parse(articlePost.scheduledAt)>openedAt);
  const articleContentOnly=!!(linkedEdit||articlePost);
  const locked=Boolean(published||attempted||editor?.post?.deletedAt||(articlePost&&!articleContentEditable));
  const link=facebookUrl(editor?.post?.facebookPostId,editor?.post?.imageKey);
  const editingVideo=isFacebookVideoKey(form.imageKey);
  const scheduledInMonth=data.calendar.filter(post=>post.status==="scheduled"&&!post.deletedAt&&post.scheduledAt)
    .sort((a,b)=>(a.scheduledAt??"").localeCompare(b.scheduledAt??"")).slice(0,4);
  const publisherReady=Boolean(publisher?.connected&&publisher.technicallyEnabled);
  return <div className={styles.root} data-interactive={ready?"true":"false"} data-admin-content-module="facebook-posts">
    <div className={styles.dashboard}>
      <header className={styles.heading}>
        <div>
          <h2>Plánovanie Facebook príspevkov</h2>
          <p>Fotografie, videá a články · časové pásmo Bratislava</p>
        </div>
        <AdminActionButton data-facebook-create-post type="button" variant="primary" disabled={loading||!!error||!ready} onClick={()=>edit(null)}>Vytvoriť príspevok</AdminActionButton>
      </header>
      {!editor&&<AdminMediaHandoff roles={["facebook","graphic"]} disabled={loading||opening||busy||notionBusy||!ready} onApply={(role,images)=>applyLibraryTransfer(role,images)} label="Otvoriť nový príspevok alebo grafiku" description="Vytvor nový príspevok s výberom, alebo otvor existujúci ručný koncept a pridaj fotografie doň. Nič sa nezverejní automaticky."/>}
      <section className={styles.stats} aria-label="Počty príspevkov v zobrazenom mesiaci" data-admin-social-metrics>
        {(["scheduled","draft","published","sending","review"] as const).map(kind=>
          <button key={kind} type="button" className={[styles.statCard,status===kind?styles.activeStat:""].join(" ")}
            aria-pressed={status===kind} onClick={()=>{setStatus(kind);setPage(1);}}>
            <span className={[styles.statusPill,styles[kind]].join(" ")}>{filters[kind]}</span>
            <strong>{data.counts?.[kind]??0}</strong>
          </button>)}
      </section>
      <section className={styles.upcomingPanel} aria-label="Naplánované príspevky v mesiaci">
        <div className={styles.sectionHead}>
          <div><h2>Naplánované v mesiaci</h2><p>Najbližšie termíny v zobrazenom mesiaci</p></div>
          <span className={styles.monthLabel}>{calendarMonthLabel(month)}</span>
        </div>
        {scheduledInMonth.length? <div className={styles.upcomingList}>{scheduledInMonth.map(post=>
          <AdminActionButton key={post.id} type="button" className={styles.upcomingRow} disabled={loading||!ready}
            onClick={()=>edit(post)}>
            {isFacebookVideoKey(post.imageKey)?<span className={styles.imageFallback} aria-label="Video">▶ Video</span>:post.imageUrl?<img src={post.imageUrl} width={48} height={48} alt="" loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(post.imageUrl, [160, 320])} sizes="48px"/>:
              <span className={styles.imageFallback} aria-hidden="true">FB</span>}
            <span className={styles.upcomingText}>
              <strong>{post.articleId?"Článok · ":""}{post.title}</strong>
              <small>{shownAt(post.scheduledAt)} · {post.approvalStatus==="APPROVED"?"Schválený":"Čaká na povolenie"}</small>
            </span>
            <span className={[styles.statusPill,styles.scheduled].join(" ")}>Naplánovaný</span>
          </AdminActionButton>)}</div>:
          <p className={styles.emptyNote}>V tomto mesiaci zatiaľ nie sú naplánované príspevky.</p>}
      </section>
      <aside className={styles.systemPanel} aria-label="Stav systému a synchronizácia">
        <div className={styles.sectionHead}><div><h2>Stav systému</h2><p>Pripojenia a nastavenia</p></div></div>
        <div className={styles.systemRow}><span>Facebook</span>
          <strong className={publisherReady?styles.systemReady:styles.systemUnknown}>{publisher===null?"Načítavam…":publisherReady?"Konfigurácia pripravená":"Nie je pripravený"}</strong>
        </div>
        <div className={styles.systemRow}><span>Notion</span><strong>Synchronizácia príspevkov</strong></div>
        <div className={styles.systemRow}><span>Publikovanie</span><strong>{publisher===null?"Načítavam…":publisher.enabled?"Automatika zapnutá (STOP vypnutý)":"STOP zapnutý — automatické odosielanie vypnuté"}</strong></div>
        <AdminActionButton type="button" variant="secondary" disabled={!ready||notionBusy||loading}
          onClick={()=>void syncNotion()}>{notionBusy?"Synchronizujem…":"Synchronizovať Notion"}</AdminActionButton>
        <details className={styles.settingsDetails}>
          <summary>Podrobné nastavenia</summary>
          <div className={styles.settingsInner}>
            <label className={styles.toggleLabel}><input type="checkbox" checked={publisher?.enabled??false}
              disabled={!publisher||publisherBusy} onChange={e=>void setAutomatic(e.target.checked)}/>
              Automatické publikovanie zapnuté (hlavný STOP)</label>
            <p>Vypnuté = žiadny nový automatický Meta POST. Zapnuté = iba osobitne schválené príspevky.
              Odoslanie, ktoré sa už začalo, nemusí byť možné zastaviť.</p>
            {publisher&&!publisher.technicallyEnabled&&<p role="status">Facebook nie je technicky pripravený. Over Page ID, token a povolenie publikovania.</p>}
            {publisherError&&<p role="alert" className="admin-message admin-message--error">{publisherError}</p>}
            <p>Import z Notionu používa samostatnú databázu Facebook obrázky.</p>
          </div>
        </details>
      </aside>
      <section className={styles.calendarPanel} aria-label="Kalendár Facebook obrázkov" aria-busy={loading} data-admin-social-calendar>
        <div className={styles.sectionHead}>
          <div>
            <h2>Redakčný kalendár Facebooku</h2>
            <p>Plán obsahu a skutočné stavy príspevkov na jednom mieste</p>
          </div>
          <div className={styles.calendarViewSwitch} role="group" aria-label="Zobrazenie kalendára">
            <button type="button" aria-pressed={calendarView==="week"}
              onClick={()=>setCalendarView("week")}>Týždeň</button>
            <button type="button" aria-pressed={calendarView==="month"}
              onClick={()=>setCalendarView("month")}>Mesiac</button>
          </div>
        </div>
        {calendarView==="week" ?
          <AdminFacebookWeeklyPlanner refresh={refresh}
            onCreate={(date,time)=>edit(null,date,time)}
            onEdit={(post)=>edit(post)} /> :
          <>
            <div className={styles.monthNav}>
              <AdminActionButton type="button" variant="secondary" disabled={loading||!ready}
                onClick={()=>{setMonth(moveCalendarMonth(month,-1));setDay(null);}}
                aria-label="Predošlý mesiac">‹</AdminActionButton>
              <strong>{calendarMonthLabel(month)}</strong>
              <AdminActionButton type="button" variant="secondary" disabled={loading||!ready}
                onClick={()=>{setMonth(moveCalendarMonth(month,1));setDay(null);}}
                aria-label="Ďalší mesiac">›</AdminActionButton>
            </div>
            <div className={[shared.grid,styles.compactGrid].join(" ")}>
              {calendarWeekdays.map(d=><div key={d} className={[shared.weekday,styles.compactWeekday].join(" ")}>{d}</div>)}
              {calendarMonthDays(month).map(cell=>{
                const posts=facebookPostsForDay(data.calendar,cell.date).filter(post=>!post.deletedAt);
                return <div key={cell.date} className={[shared.day,styles.calendarDay,!cell.inMonth?shared.blank:""].join(" ")}>
                  <AdminActionButton type="button" className={styles.calendarDayButton}
                    aria-label={posts.length?"Zobraziť príspevky "+cell.date:"Vytvoriť príspevok "+cell.date}
                    disabled={loading||!!error||!ready}
                    onClick={()=>posts.length?setDay(day===cell.date?null:cell.date):edit(null,cell.date)}>
                    <time dateTime={cell.date}>{cell.day}</time>
                    {posts.length>0&&<span className={styles.dayCount}>{posts.length}</span>}
                  </AdminActionButton>
                  {posts.slice(0,1).map(entry)}
                  {posts.length>1&&<span className={styles.morePosts}>+ {posts.length-1} ďalšie</span>}
                </div>;
              })}
            </div>
            {day&&<div className={styles.dayDetail}>
              <div className={styles.sectionHead}>
                <h3>Príspevky — {day}</h3>
                <AdminActionButton type="button" variant="secondary" disabled={loading||!ready}
                  onClick={()=>edit(null,day)}>+ Nový v tento deň</AdminActionButton>
              </div>
              {facebookPostsForDay(data.calendar,day).filter(post=>!post.deletedAt).map(entry)}
              {!facebookPostsForDay(data.calendar,day).filter(post=>!post.deletedAt).length&&<p>Na tento deň nie je naplánovaný príspevok.</p>}
            </div>}
          </>}
      </section>
      <section className={styles.listPanel} aria-labelledby="facebook-posts-heading">
        <div className={styles.sectionHead}>
          <div><h2 id="facebook-posts-heading">Všetky príspevky ({data.total})</h2><p>Zoznam a podrobnosti</p></div>
          <div className={styles.filters} role="group" aria-label="Filtrovať Facebook príspevky" data-admin-list-filters>
            <label>Stav <select disabled={loading||!ready} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>
              {Object.entries(filters).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>Zdroj <select disabled={loading||!ready} value={source} onChange={e=>{setSource(e.target.value);setPage(1);}}>
              <option value="all">Všetky zdroje</option><option value="article">Facebook články</option><option value="notion">Notion obrázky</option><option value="manual">Ručne – obrázky a videá</option>
            </select></label>
          </div>
        </div>
        <p className={styles.liveNote} aria-live="polite">Stavy sa obnovujú približne každých 12 sekúnd pri otvorenej stránke.</p>
        {data.trashAvailable===false&&<p role="status">Trvalé odstránenie čaká na D1 migráciu 0131.</p>}
        {error&&<p role="alert" className="admin-message admin-message--error">{error}</p>}
        {notice&&<p role="status" className="admin-message">{notice}</p>}
        {!data.items.length&&<p className={styles.emptyNote}>Žiadne príspevky pre zvolený filter.</p>}
        <div className={styles.list} data-admin-social-list>{data.items.map(post=><article key={post.id}
          className={[styles.listItem,styles[visualStatus(post).kind+"Card"]??""].join(" ")}>
          {isFacebookVideoKey(post.imageKey)?<span className={styles.imageFallback} aria-label="Video">▶ Video</span>:post.imageUrl?<img src={post.imageUrl} alt="" width={72} height={72} loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(post.imageUrl, [160, 320])} sizes="72px"/>:
            <span className={styles.imageFallback} aria-hidden="true">FB</span>}
          <div className={styles.listText}>
            <div className={styles.listTitle}>{activeInline?.id===post.id
              ? <AdminInlineCellInput label={"Titulok Facebook príspevku "+post.title}
                  value={activeInline.title} maxLength={200} disabled={inlineBusy}
                  onChange={title=>setInlineDraft(current=>current?{...current,title}:null)}/>
              : entry(post)}</div>
            {activeInline?.id===post.id
              ? <textarea className={styles.inlineCaption} rows={3} maxLength={15000}
                  aria-label={"Text Facebook príspevku "+post.title}
                  value={activeInline.caption} disabled={inlineBusy}
                  onChange={e=>setInlineDraft(current=>current?{...current,caption:e.target.value}:null)}/>
              : <p className={styles.inlineDesktop}>{post.caption||"Bez textu"}</p>}
            <p>{post.source==="article"?"Facebook článok":post.source==="notion"?"Notion obrázok":isFacebookVideoKey(post.imageKey)?"Ručne · Video":"Ručne"} · {post.scheduledAt?
              facebookWallTime(post.scheduledAt).date+" "+facebookWallTime(post.scheduledAt).time+" · Bratislava":"Bez dátumu"}
              {post.approvalStatus==="APPROVED"?" · Povolené plánované publikovanie":""}
              {post.directPublishConsent?" · Súhlas majiteľa s priamym publikovaním":""}
              {post.publicationState==="UNCERTAIN"?" · Neopakovať bez preverenia":""}
              {post.publicationState==="RETRY_PENDING"?" · Opakovať po "+shownAt(post.retryNotBefore):""}
              {post.publicationState==="RETRY_EXHAUSTED"?" · Vyčerpané bezpečné pokusy, zmeň termín alebo zruš":""}</p>
            <div className={styles.itemActions}>
              {editableDraft(post)&&<span className={styles.inlineDesktop}><AdminInlineRowActions
                editing={activeInline?.id===post.id}
                busy={inlineBusy}
                disabled={loading||busy||Boolean(activeInline&&activeInline.id!==post.id)}
                onEdit={()=>beginInline(post)}
                onSave={()=>void saveInline()}
                onCancel={()=>{if(!inlineBusy)setInlineDraft(null);}}
              /></span>}
              {facebookUrl(post.facebookPostId)&&<a href={facebookUrl(post.facebookPostId)??"#"} target="_blank" rel="noopener noreferrer">Otvoriť na Facebooku ↗</a>}
              {data.trashAvailable&&post.publicationState!=="SENDING"&&<AdminActionButton type="button" variant="destructive"
                className={styles.deleteListAction} disabled={busy||notionBusy} aria-label={`Natrvalo odstrániť z Psipedie: ${post.title}`}
                onClick={()=>requestPermanentRemoval(post)}>Natrvalo odstrániť</AdminActionButton>}
            </div>
          </div>
        </article>)}</div>
        <div className={styles.pagination} data-admin-list-pagination>
          <AdminActionButton type="button" variant="secondary" disabled={page<=1||loading} onClick={()=>setPage(p=>p-1)}>Predošlá strana</AdminActionButton>
          <span>Strana {data.page} / {data.pages}</span>
          <AdminActionButton type="button" variant="secondary" disabled={page>=data.pages||loading} onClick={()=>setPage(p=>p+1)}>Ďalšia strana</AdminActionButton>
        </div>
      </section>
    </div>
    <dialog ref={dialog} className={[styles.dialog,graphicOpen?styles.graphicDialog:""].join(" ")} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget){const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();}}} aria-labelledby="facebook-editor-heading">
      {editor&&<><header className={styles.dialogHeader}><h2 id="facebook-editor-heading">{editor.post?"Upraviť príspevok":"Nový Facebook príspevok"}</h2><AdminActionButton type="button" variant="secondary" disabled={busy} onClick={close}>Zavrieť</AdminActionButton></header>
        <p>ID: {editor.post?.id??"Vytvorí sa pri uložení"}{editor.post?` · verzia ${editor.post.version}`:""}</p>
        {editorError&&<p role="alert" className="admin-message admin-message--error">{editorError}</p>}
        {editor.post&&<div className={styles.editorStatus} aria-live="polite">
          <span className={`${styles.statusPill} ${styles[visualStatus(editor.post).kind]}`}>{visualStatus(editor.post).label}</span>
          <span>Zdroj: {articlePost?"Článok":editor.post.source==="notion"?"Notion":"Ručne"}</span>
          {articlePost&&<a href={`/admin/clanky/${articlePost.articleId}`}>Otvoriť editor článku</a>}
          {articlePost?.scheduledAt&&<span>Naplánované: {shownAt(articlePost.scheduledAt)} · {articlePost.approvalStatus==="APPROVED"?"schválené":"čaká na schválenie"}</span>}
          {articlePost&&!articleContentEditable&&<span>Grafiku a popis už nie je možné bezpečne meniť.</span>}
          {link&&<a href={link} target="_blank" rel="noopener noreferrer">Otvoriť na Facebooku ↗</a>}
        </div>}
        {editor.post?.status==="draft"&&galleryAllowed&&!locked&&!editingVideo&&!graphicOpen&&<AdminMediaHandoff roles={["facebook"]} disabled={busy||selectionBusy||notionBusy} onApply={(role,images)=>applyLibraryTransfer(role,images,true)} label="Pridať do tohto konceptu"/>}
        {draftToSchedule?.draftVersion?<section hidden={!!linkedEdit} style={linkedEdit?{display:"none"}:undefined} className={styles.contentPicker} aria-label="Plán konceptu">
          <h3>{draftToSchedule.title}</h3>
          <p>Môžeš upraviť a uložiť grafiku aj popis pred plánovaním. Bez úprav sa použije uložený Facebook koncept alebo titulná fotografia a text článku. Ručná značka „Už na FB“ sa nezmení.</p>
          <AdminFacebookArticleWebSchedule key={draftToSchedule.id + ":" + draftToSchedule.draftVersion}
            articleId={draftToSchedule.id} version={draftToSchedule.draftVersion}
            inline initialDateTime={form.date&&form.time?`${form.date}T${form.time}`:""}
            initialRepeatedHour={form.repeatedHour} disabled={busy}
            onBusyChange={setBusy}
            onScheduled={()=>{
              dialog.current?.close();setDraftToSchedule(null);setEditor(null);
              setRefresh(value=>value+1);setNotice("Článok aj Facebook sú naplánované. Teraz sa nič nezverejnilo.");
              origin.current?.focus();
            }}/>
          <AdminActionButton type="button" variant="secondary" disabled={busy} onClick={()=>setDraftToSchedule(null)}>Späť na výber</AdminActionButton>
          <AdminActionButton type="button" variant="secondary" disabled={busy} onClick={()=>void editLinkedDraft()}>Upraviť grafiku a popis</AdminActionButton>
        </section>:null}
        {(!draftToSchedule||linkedEdit)&&(graphicOpen?
          <AdminFacebookGraphicEditor initialTitle={form.title} initialPhotoUrl={photoKeys[graphicIndex]?"/media/"+photoKeys[graphicIndex]:form.imageUrl}
            draftKey={(editor.post?.id??"new")+":"+(photoKeys[graphicIndex]??form.imageKey??"empty")}
            initialProfileCategory={selectedProfile?.category} initialProfileImageUrl={selectedProfile?.imageUrl}
            onReloadProfileImage={selectedProfile?reloadSelectedProfileImage:undefined}
            onUse={async(file,title)=>{const success=galleryAllowed?await uploadPhotos([file],graphicIndex):await upload(file);if(success){if(graphicIndex===0)setForm(old=>({...old,title}));setGraphicOpen(false);}return success;}}
            onCancel={()=>setGraphicOpen(false)} />:
          <form onSubmit={e=>{e.preventDefault();void save("draft");}}><fieldset disabled={busy||locked||selectionBusy||pickerMarkerBusy!==null} className={styles.fields}>
          <div className={styles.graphicIntro}><div><strong>Obrázok alebo video</strong><p>Grafický editor používa fotografie. Video MP4 alebo MOV môžeš nahrať nižšie a doplniť popis či termín publikovania.</p></div>
            <AdminActionButton type="button" variant="secondary" disabled={editingVideo} onClick={()=>{setGraphicIndex(0);setGraphicOpen(true);}}>Otvoriť editor grafiky</AdminActionButton></div>
          {!articleContentOnly&&<section className={styles.contentPicker} aria-label="Výber obsahu z Psipedia">
            <strong>Prevziať obsah z Psipedia.sk</strong>
            <p>Vyber článok, službu, plemeno, pomoc psom alebo podujatie. Publikovaný obsah doplní odkaz a fotografiu. Pri koncepte si nastavíš čas na webe aj Facebooku.</p>
            <div className={styles.pickerTabs}>
              <button type="button" aria-pressed={pickerKind==="article"} onClick={()=>{setPickerKind(pickerKind==="article"?"none":"article");setPickerPage(1);setPickerQuery("");setPickerError("");}} disabled={selectionBusy}>Články</button>
              <button type="button" aria-pressed={pickerKind==="profile"} onClick={()=>{setPickerKind(pickerKind==="profile"?"none":"profile");setPickerPage(1);setPickerQuery("");setPickerError("");}} disabled={selectionBusy}>Profily</button>
            </div>
            {pickerKind==="article"&&<div className={styles.articlePickerFilters}>
              <label>Ručná značka na Facebooku
                <select value={articlePickerShared} disabled={!pickerMarkingAvailable}
                  onChange={event=>{setArticlePickerShared(event.target.value);setPickerPage(1);setPickerBusy(true);}}>
                  <option value="">Všetky články</option>
                  <option value="unmarked">Ešte neoznačené</option>
                  <option value="marked">Označené „Už na FB“</option>
                </select>
              </label>
              <label>Rubrika
                <select value={articlePickerSection} onChange={event=>{setArticlePickerSection(event.target.value);setPickerPage(1);setPickerBusy(true);}}>
                  <option value="">Všetky rubriky</option>
                  {articlePortalSectionSlugs.map(section=><option key={section} value={section}>{portalSectionLabel(section)}</option>)}
                </select>
              </label>
              <label>Stav článku
                <select value={articlePickerStatus} onChange={event=>{
                  setArticlePickerStatus(event.target.value==="draft"?"draft":"published");
                  setPickerItems([]);setPickerPages(1);setPickerPage(1);setPickerBusy(true);
                }}>
                  <option value="published">Zverejnené</option>
                  <option value="draft">Koncepty</option>
                </select>
              </label>
              {articlePickerStatus==="published"&&<><label>Zverejnené od
                <input type="date" value={articlePickerFrom} max={articlePickerTo||undefined}
                  onChange={event=>{setArticlePickerFrom(event.target.value);setPickerItems([]);setPickerPages(1);setPickerPage(1);setPickerBusy(true);}}/>
              </label>
              <label>Zverejnené do
                <input type="date" value={articlePickerTo} min={articlePickerFrom||undefined}
                  onChange={event=>{setArticlePickerTo(event.target.value);setPickerItems([]);setPickerPages(1);setPickerPage(1);setPickerBusy(true);}}/>
              </label></>}
            </div>}
            {pickerKind==="profile"&&<>
              <label>Sekcia
                <select value={pickerGroup} onChange={e=>{setPickerGroup(e.target.value);setPickerCategory(e.target.value==="breeds"?"all":"");setPickerItems([]);setPickerTotal(0);setPickerPages(1);setPickerPage(1);setPickerQuery("");}}>
                  {(pickerGroups.length?pickerGroups:[{id:"directory",label:"Služby pre psov",categories:[]}]).map(group=>
                    <option key={group.id} value={group.id}>{group.label}</option>)}
                </select>
              </label>
              <label>{pickerGroup==="breeds"?"Skupina FCI":"Kategória"}
                <select value={pickerCategory} onChange={e=>{setPickerCategory(e.target.value);setPickerItems([]);setPickerTotal(0);setPickerPages(1);setPickerPage(1);}}>
                  <option value="">Vyber kategóriu</option>
                  {pickerGroups.find(group=>group.id===pickerGroup)?.categories.map(category=>
                    <option key={category.slug} value={category.slug}>{category.label}</option>)}
                </select>
              </label>
            </>}
            {pickerKind!=="none"&&(pickerKind==="article"||pickerCategory)&&<>
              <p className={styles.pickerMarkHint}>Fajkou označ, čo si už zverejnil na Facebooku. Výber obsahu nič automaticky neoznačí ani nepublikuje.</p>
              <label>Vyhľadať {pickerKind==="article"?"článok":"profil"}
                <input value={pickerQuery} placeholder="Názov alebo kľúčové slovo"
                  onChange={e=>{setPickerQuery(e.target.value);setPickerPage(1);}}/>
              </label>
              {pickerBusy&&<p role="status">Načítavam obsah…</p>}
              {!pickerBusy&&!pickerMarkingAvailable&&<p role="status" className={styles.pickerMarkHint}>Evidencia zaškrtnutí ešte čaká na databázovú migráciu 0154. Výber obsahu môžeš ďalej používať.</p>}
              {!pickerBusy&&<div className={styles.pickerResults}>
                {pickerItems.map(item=><div key={item.id} className={styles.pickerResultRow}>
                  {item.editHref?(item.draftVersion&&canPlanDraft
                    ?<button type="button" className={`${styles.pickerResult} ${styles.pickerDraft}`}
                      disabled={selectionBusy||pickerMarkerBusy!==null}
                      onClick={()=>setDraftToSchedule(item)}>
                      <span><strong>{item.title}</strong>{item.detail&&<small>{item.detail}</small>}</span>
                      <span>Vybrať koncept</span>
                    </button>
                    :<a className={`${styles.pickerResult} ${styles.pickerDraft}`} href={item.editHref} target="_blank" rel="noopener">
                    <span><strong>{item.title}</strong>{item.detail&&<small>{item.detail}</small>}</span>
                    <span>Otvoriť koncept</span>
                  </a>):<button type="button" className={styles.pickerResult}
                    disabled={selectionBusy||pickerMarkerBusy!==null} onClick={()=>void selectContent(item)}>
                    {item.imageUrl?<img src={item.imageUrl} alt="" loading="lazy" decoding="async" width={48} height={48} srcSet={responsiveMediaSrcSet(item.imageUrl, [160, 320])} sizes="48px"/>:<span className={styles.pickerEmpty}>Bez foto</span>}
                    <span><strong>{item.title}</strong>{item.detail&&<small>{item.detail}</small>}</span>
                    <span aria-hidden="true">Vybrať</span>
                  </button>}
                  <label className={styles.pickerMark}>
                    <input type="checkbox" checked={Boolean(item.sharedToFacebook)}
                      disabled={!pickerMarkingAvailable||pickerMarkerBusy!==null||selectionBusy}
                      onChange={e=>void markAlreadyShared(item,e.target.checked)}
                      aria-label={`Už na Facebooku: ${item.title}`} />
                    <span>{pickerMarkerBusy===item.id?"Ukladám…":"Už na FB"}</span>
                  </label>
                </div>)}
                {!pickerItems.length&&<p>{pickerKind==="article"&&articlePickerStatus==="draft"
                  ?"Žiadne koncepty podľa výberu.":"Žiadne publikované záznamy podľa výberu."}</p>}
              </div>}
              {pickerPages>1&&<div className={styles.pickerPagination}>
                <button type="button" disabled={pickerPage<=1||pickerBusy||selectionBusy} onClick={()=>setPickerPage(p=>p-1)}>Predchádzajúce</button>
                <span>{pickerPage} / {pickerPages} · {pickerTotal} záznamov</span>
                <button type="button" disabled={pickerPage>=pickerPages||pickerBusy||selectionBusy} onClick={()=>setPickerPage(p=>p+1)}>Ďalšie</button>
              </div>}
            </>}
            {pickerError&&<p role="alert" className="admin-message admin-message--error">{pickerError}</p>}
          </section>}
          <label>Názov<input autoFocus required maxLength={200} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
          <label>{articleContentOnly?"Obrázok (JPG, PNG, WebP, max. 8 MB)":"Obrázok (JPG, PNG, WebP, max. 8 MB) alebo video (MP4/MOV, max. 50 MB) – nahradí celý príspevok"}<input type="file" accept={articleContentOnly?"image/jpeg,image/png,image/webp":"image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mov,.mp4"} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);e.target.value="";}}/></label>
          <AdminMediaPicker disabled={busy||locked} facebookCompatible onSelect={async images=>{if(!await upload(images[0]))throw Error("Fotografiu sa nepodarilo pridať.");}}/>
          {galleryAllowed&&!editingVideo&&<section aria-label="Galéria príspevku">
            <label>Pridať fotografie do galérie (najviac 10)<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={photoKeys.length>=MAX_FACEBOOK_GALLERY_IMAGES} onChange={event=>{const files=Array.from(event.target.files??[]);if(files.length)void uploadPhotos(files);event.target.value="";}}/></label>
            <AdminMediaPicker disabled={busy||locked} limit={MAX_FACEBOOK_GALLERY_IMAGES-photoKeys.length} facebookCompatible onSelect={async images=>{if(!await uploadPhotos(images))throw Error("Fotografie sa nepodarilo pridať.");}}/>
            <p>{photoKeys.length} / {MAX_FACEBOOK_GALLERY_IMAGES} fotografií · jeden spoločný príspevok</p>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:8}}>
              {photoKeys.map((key,index)=><div key={key} draggable={!locked&&!busy} onDragStart={event=>{galleryDrag.current=key;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",key);}} onDragEnd={()=>{galleryDrag.current=null;}} onDragOver={event=>{if(galleryDrag.current&&!locked&&!busy){event.preventDefault();event.dataTransfer.dropEffect="move";}}} onDrop={event=>{event.preventDefault();const source=galleryDrag.current;galleryDrag.current=null;if(source)reorderPhoto(source,key);}} style={{display:"grid",gap:4,minWidth:0}}>
                <img src={"/media/"+key} alt={index===0?"Náhľad Facebook obrázka":"Fotografia "+(index+1)} style={{width:"100%",aspectRatio:"1",objectFit:"cover",borderRadius:8}}/>
                <small>{index+1}. {index===0?"Hlavný obrázok":""} · Presuň myšou</small>
                <button type="button" onClick={()=>{setGraphicIndex(index);setGraphicOpen(true);}}>Upraviť grafiku</button>
                <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>
                  <button type="button" aria-label={"Posunúť fotografiu "+(index+1)+" doľava"} disabled={index===0} onClick={()=>movePhoto(index,-1)}>←</button>
                  <button type="button" aria-label={"Posunúť fotografiu "+(index+1)+" doprava"} disabled={index===photoKeys.length-1} onClick={()=>movePhoto(index,1)}>→</button>
                  <button type="button" disabled={photoKeys.length>=MAX_FACEBOOK_GALLERY_IMAGES} onClick={async()=>{if(lock.current)return;try{const response=await fetch("/media/"+key);if(!response.ok)throw new Error("Fotografia sa nedá načítať.");const blob=await response.blob();await uploadPhotos([new File([blob],"kopie."+key.split(".").pop(),{type:blob.type})]);}catch(error){setEditorError(error instanceof Error?error.message:"Duplikovanie zlyhalo.");}}}>Duplikovať</button>
                  <button type="button" onClick={()=>setForm(old=>withPhotoKeys(old,photoKeys.filter((_,i)=>i!==index)))}>Odstrániť</button>
                </div>
              </div>)}
            </div>
          </section>}
          {form.imageUrl&&(!galleryAllowed||editingVideo)&&(editingVideo?<video className={styles.preview} src={form.imageUrl} controls playsInline preload="metadata" aria-label="Náhľad Facebook videa"/>:<img className={styles.preview} src={form.imageUrl} alt="Náhľad Facebook obrázka" decoding="async"/>)}
          <label htmlFor="facebook-caption">Popis na Facebook</label><textarea id="facebook-caption" rows={6} maxLength={15000} value={form.caption} onChange={e=>setForm({...form,caption:e.target.value})}/>
          {!articleContentOnly&&hashtagArticle&&<AdminFacebookArticleHashtags key={hashtagArticle.id} article={hashtagArticle} caption={form.caption}
            onInsert={tags=>setForm(old=>({...old,caption:appendFacebookArticleHashtags(old.caption,tags)}))}/>}
          {!articleContentOnly&&<><div className={styles.dateFields}><label>Dátum<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value,time:e.target.value?(form.time||"09:00"):"",repeatedHour:""})}/></label><label>Čas (Bratislava)<input type="time" value={form.time} onChange={e=>setForm({...form,time:e.target.value,repeatedHour:""})}/></label></div>
          <label>Ak sa hodina pri zmene zimného času opakuje<select value={form.repeatedHour} onChange={e=>setForm({...form,repeatedHour:e.target.value})}><option value="">Vybrať pri opakovanej hodine</option><option value="earlier">Prvý výskyt (letný čas)</option><option value="later">Druhý výskyt (zimný čas)</option></select></label>
          <p>Stav: {editor.post?labels[editor.post.status]:"Koncept"}. Uloženie naplánovania samo o sebe okamžite nepublikuje príspevok.</p></>}
          <div className={styles.actions}><AdminActionButton type="submit" variant="secondary">{articlePost?.status==="scheduled"?"Uložiť grafiku a popis":"Uložiť koncept"}</AdminActionButton>{!articleContentOnly&&<AdminActionButton type="button" variant="primary" onClick={()=>void save("scheduled")}>Uložiť naplánovanie</AdminActionButton>}{!articleContentOnly&&editor.post?.status==="scheduled"&&<AdminActionButton type="button" variant="secondary" onClick={()=>void save("draft",true)}>Zrušiť naplánovanie</AdminActionButton>}</div>
        </fieldset></form>)}
        {editor.post&&!articlePost&&!locked&&<div className={styles.actions}>
          {editor.post.status==="scheduled"&&<>
            <p>Povoliť publikovanie: <strong>{editor.post.approvalStatus==="APPROVED"?"Áno":"Nie"}</strong>. Platí pre naplánovaný termín.</p>
            <AdminActionButton type="button" variant="secondary" disabled={busy||dirty||!publisher} onClick={()=>void setApproval(editor.post!.approvalStatus!=="APPROVED","scheduled")}>
              {editor.post.approvalStatus==="APPROVED"?"Odvolať povolenie publikovania":"Povoliť publikovanie"}
            </AdminActionButton>
          </>}
          <p>Súhlas majiteľa – priame publikovanie: <strong>{editor.post.directPublishConsent?"Áno":"Nie"}</strong>. Samostatný súhlas neodosiela nič bez zabezpečenej autorizovanej požiadavky.</p>
          <AdminActionButton type="button" variant="secondary" disabled={busy||dirty||!publisher||!editor.post.imageKey}
            onClick={()=>void setApproval(!editor.post!.directPublishConsent,"direct")}>
            {editor.post.directPublishConsent?"Odvolať súhlas majiteľa":"Udeliť súhlas majiteľa"}
          </AdminActionButton>
          {dirty&&<p>Najprv ulož zmeny príspevku. Každou úpravou obsahu alebo termínu sa obe povolenia zrušia.</p>}
        </div>}
        {editor.post?.publicationState==="RETRY_PENDING"&&<p role="status">Facebook odmietol odoslanie z dôvodu dočasného obmedzenia. Ďalší bezpečný pokus: {shownAt(editor.post.retryNotBefore)}. Môžeš zrušiť naplánovanie alebo zmeniť termín; pôvodný pokus zostane v histórii a nebude znovu odoslaný.</p>}
        {editor.post?.publicationState==="RETRY_EXHAUSTED"&&<p role="status">Facebook dočasne odmietol všetky povolené pokusy. Príspevok sa už automaticky neopakuje; môžeš ho zrušiť alebo nastaviť nový termín, pretože odmietnutie bolo jednoznačné.</p>}
        {editor.post?.publicationState==="UNCERTAIN"&&<p role="alert">Výsledok odoslania je neistý ({editor.post.publicationError??"neznáma chyba"}). Príspevok sa automaticky neodošle znova. Najskôr skontroluj Facebook stránku.</p>}
        {editor.post?.publicationState==="SENDING"&&<p role="status">Odoslanie sa začalo. Pri prerušení je potrebné manuálne preverenie, aby nevznikla duplicita.</p>}
        {editor.post&&<section className={styles.timeline} aria-label="História príspevku">
          <h3>História príspevku</h3>
          <ol>
            <li>Vytvorený: {shownAt(editor.post.createdAt)}</li>
            <li>Posledná úprava: {shownAt(editor.post.updatedAt)}</li>
            {editor.post.approvedAt&&<li>Povolené plánovanie: {shownAt(editor.post.approvedAt)} · {editor.post.approvedBy}</li>}
            {editor.post.directConsentAt&&<li>Súhlas majiteľa: {shownAt(editor.post.directConsentAt)} · {editor.post.directConsentBy}</li>}
            {editor.post.attemptStartedAt&&<li>Začiatok odosielania: {shownAt(editor.post.attemptStartedAt)}</li>}
            {editor.post.attemptCompletedAt&&<li>Výsledok odosielania: {shownAt(editor.post.attemptCompletedAt)} · {visualStatus(editor.post).label}</li>}
            {editor.post.publishedAt&&<li>Publikovaný: {shownAt(editor.post.publishedAt)}</li>}
            {editor.post.deletedAt&&<li>Natrvalo odstránený z administrácie: {shownAt(editor.post.deletedAt)} · {editor.post.deletedBy}</li>}
          </ol>
          {editor.post.facebookPostId&&<p>Facebook Post ID: {editor.post.facebookPostId}</p>}
        </section>}
        {busy&&<p role="status">Prebieha ukladanie alebo upload…</p>}
        {locked&&<p>Príspevok sa odosiela, bol odoslaný alebo vyžaduje preverenie; úpravy sú blokované.</p>}
        {editor.post&&!articlePost&&data.trashAvailable&&<section className={styles.dangerZone} aria-labelledby="facebook-danger-heading">
          <h3 id="facebook-danger-heading">Natrvalé odstránenie</h3>
          <p>Odstráni sa záznam z administrácie Psipedia, nie už publikovaný príspevok na Facebooku. Túto akciu nemožno v administrácii vrátiť späť.</p>
          {dirty&&<p role="status" className={styles.dangerHint}>Najprv ulož alebo zahoď neuložené zmeny.</p>}
          {editor.post.publicationState==="SENDING"&&<p role="status" className={styles.dangerHint}>Počas odosielania nie je odstránenie dostupné.</p>}
          <AdminActionButton type="button" variant="destructive" disabled={busy||notionBusy||dirty||editor.post.publicationState==="SENDING"}
            onClick={()=>requestPermanentRemoval(editor.post!)}>Natrvalo odstrániť z Psipedie</AdminActionButton>
        </section>}
      </>}
    </dialog>
    <AdminModalDialog open={Boolean(deleteTarget)} preferExplicitAutofocus
      className={styles.deleteConfirmDialog} title="Natrvalo odstrániť príspevok?"
      description={deleteTarget?.status==="published"
        ?"Príspevok sa natrvalo odstráni z administrácie Psipedia. Na Facebooku zostane zverejnený."
        :"Príspevok sa natrvalo odstráni z administrácie Psipedia a príslušných prehľadov."}
      onClose={cancelPermanentRemoval}
      footer={<>
        <AdminActionButton type="button" variant="neutral" data-admin-autofocus="true"
          disabled={busy} onClick={cancelPermanentRemoval}>Zrušiť</AdminActionButton>
        <AdminActionButton type="button" variant="destructive" disabled={busy||notionBusy}
          onClick={()=>void permanentlyRemove()}>{busy?"Odstraňujem…":"Natrvalo odstrániť"}</AdminActionButton>
      </>}>
      {deleteTarget&&<div className={styles.deleteImpact}>
        <p>Príspevok: <strong>{deleteTarget.title}</strong></p>
        {deleteTarget.status!=="published"&&<p>{deleteTarget.status==="scheduled"
          ?"Príspevok sa odstráni aj z plánovanej publikačnej fronty."
          :"Koncept sa odstráni z prehľadov administrácie."}</p>}
        {deleteTarget.source==="notion"&&<p>Prepojená Notion stránka sa môže pri neskoršej synchronizácii presunúť do koša podľa existujúcich pravidiel.</p>}
        <p><strong>Odstránenie nemožno v administrácii vrátiť späť.</strong></p>
        {deleteError&&<p role="alert" className="admin-message admin-message--error">{deleteError}</p>}
      </div>}
    </AdminModalDialog>
  </div>;
}
