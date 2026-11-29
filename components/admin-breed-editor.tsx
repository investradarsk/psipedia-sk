"use client";

import { useAdminNotionSaveWarning } from "@/components/admin-notion-save-warning";

import { AdminReviewCheckbox } from "@/components/admin-review-checkbox";


import { AdminEditorSyncReceipt } from "@/components/admin-editor-sync-status";

import { AdminEditorSectionPager } from "@/components/admin-editor-section-pager";
import { AdminRecordLifecycleActions } from "@/components/admin-record-lifecycle-actions";
import { useProfileEditorSectionPager } from "@/components/admin-profile-editor-section-pager";
import { AdminNotionProfileImportButton } from "@/components/admin-notion-profile-import-button";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import {AdminSingleImageUpload} from "@/components/admin-single-image-upload";
import {adminSelectedImage} from "@/lib/admin-selected-image";
import { AdminLexicalTextField } from "@/components/admin-lexical-text-field";
import { AdminLexicalAppendButton } from "@/components/admin-lexical-append-button";
import { appendLexicalPlainText } from "@/lib/editorial-lexical-append";

import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import type { BreedEditorOptions, BreedSport, ManagedBreed } from "@/lib/breed-store";
import { breedAdminDirtyPaths } from "@/lib/breed-admin-dirty-patch.mjs";
import type { BreedImage, BreedSource } from "@/lib/content";
import { adminImageUploadMessage, uploadAdminImage } from "@/lib/admin-image-upload";
import { AdminFieldFeedback, AdminFormFeedback } from "@/components/admin-form-feedback";
import { inspectBreedMeasurement, publicBreedMeasurement, publicBreedMeasurementWithSource, publicBreedSize, publicFciSectionName, type BreedMeasurementKind, type FciStandard, type FciStandardTextKey } from "@/lib/breed-fci";
import { resolvePublicBreedFactsWithSources } from "@/lib/breed-public-facts.mjs";
import {
  FCI_GROUP_OPTIONS, BREED_SIZE_OPTIONS, BREED_ORIGIN_COUNTRIES,
  isBreedNumericDraft,
} from "@/lib/breed-controlled-fields.mjs";
import {
  BREED_CONTROLLED_FIELDS, emptyBreedControlledValues,
} from "@/lib/breed-workcopy-controlled.mjs";
import {
  AdminActionButton,
  AdminDrawer,
  AdminEditorSection,
  AdminHelpText,
} from "@/components/admin-interaction-system";
import styles from "./admin-breed-editor.module.css";
import dynamic from "next/dynamic";
import { moveAdminGalleryItem } from "@/lib/admin-gallery-order";
const AdminGalleryDropzone = dynamic(() => import("@/components/admin-gallery-dropzone").then(module => module.AdminGalleryDropzone), { ssr: false });
const AdminSortableGallery = dynamic(() => import("@/components/admin-sortable-gallery").then(module => module.AdminSortableGallery), { ssr: false });
import { EditorActionBar, EditorStatus, EditorWorkspace } from "@/components/admin-editor-workspace";

function slugify(value:string){return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,90);}
function lines(value:string){return value.split("\n").map((item)=>item.replace(/^[-•]\s*/,"").trim()).filter(Boolean);}
function measurementMessage(value:string,kind:BreedMeasurementKind){return inspectBreedMeasurement(value,kind).map((item)=>item.message).join(" ");}
function measurementHasError(value:string,kind:BreedMeasurementKind){return inspectBreedMeasurement(value,kind).some((item)=>item.severity==="error");}
const emptySource:BreedSource={label:"",url:""};
function controlledNumericChange(next:string,previous:string,kind:BreedMeasurementKind,onChange:(value:string)=>void) {
  // Existing historical FCI prose remains untouched unless the editor intentionally replaces it.
  // Backspacing is allowed to clear an old description, but new prose is never accepted.
  if (isBreedNumericDraft(next,kind) || previous.startsWith(next)) onChange(next);
}
function CountryChoices({value,onChange}:{value:string;onChange:(value:string)=>void}) {
  const valid=BREED_ORIGIN_COUNTRIES as readonly string[];
  const parts=value.split(/\s*[,;\/]\s*/).map(x=>x.trim()).filter(Boolean);
  const chosen=parts.filter(x=>valid.includes(x));
  const unknown=parts.some(x=>!valid.includes(x));
  return <div>
    <select value="" aria-label="Pridať krajinu pôvodu" onChange={e=>{
      const added=e.target.value;
      if (added) onChange([...new Set([...chosen,added])].join(", "));
    }}>
      <option value="">Vybrať krajinu…</option>
      {valid.filter(x=>!chosen.includes(x)).map(country=><option key={country} value={country}>{country}</option>)}
    </select>
    {unknown&&<small>Pôvodný údaj (ponechaný bez zmeny): {value}</small>}
    {chosen.map(country=><button key={country} type="button" aria-label={`Odstrániť krajinu ${country}`}
      onClick={()=>onChange(chosen.filter(x=>x!==country).join(", "))}>{country} ×</button>)}
  </div>;
}
const sportOptions=[
  ["obedience","Obedience"],["rally-obedience","Rally obedience"],["agility","Agility"],["canicross","Canicross"],
  ["bikejoring","Bikejöring"],["turistika","Turistika"],["nosework","Nosework"],["stopovanie","Stopovanie"],
  ["mantrailing","Mantrailing"],["field-trials","Field trials / retriever work"],["polovnictvo","Poľovnícke využitie"],
  ["pasenie","Pasenie"],["coursing","Coursing"],["dog-dancing","Dog dancing"],["zachranarcina","Záchranárčina"],
] as const;

type SportDraft={index:number|null;key:string;label:string;rating:number|null;note:string};
type BreedControlledValues=Record<string,string|number|string[]|null>;
type BreedControlledResponse={values:BreedControlledValues;revision:number;pendingKeys:string[];rejectedKeys?:string[];error?:string};
const subscribeToHydration=()=>()=>{};

export function AdminBreedEditor({ breed, initialReview=null, returnHref = "/admin/plemena" }: { breed?: ManagedBreed; initialReview?:{reviewed:boolean;reviewedAt:string}|null; options: BreedEditorOptions; returnHref?: string }) {
  const router = useRouter();
  const [review,setReview]=useState(initialReview);
  const notionSaveWarning = useAdminNotionSaveWarning();
  const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
  const [form,setCanonicalForm]=useState({
    name:breed?.name??"",slug:breed?.slug??"",status:breed?.status??"draft",image:breed?.image??"",imageKey:breed?.imageKey??"",
    gallery:breed?.gallery??[],fciNumber:breed?.fciNumber?.toString()??"",fciGroup:breed?.fciGroup??1,fciSection:breed?.fciSection??"",fciSectionNumber:breed?.fciSectionNumber??"",
    officialFciName:breed?.officialFciName??"",validStandardDate:breed?.validStandardDate??"",workingTrial:breed?.workingTrial??"",importKey:breed?.importKey??"",
    fciStandard:breed?.fciStandard??{} as FciStandard,editorialComplete:breed?.editorialComplete??false,origin:breed?.origin??"",group:breed?.group??"",
    size:breed?.size??"",weight:breed?.weight??"",height:breed?.height??"",lifespan:breed?.lifespan??"",coat:breed?.coat??"",
    energy:breed?.energy??3,trainability:breed?.trainability??3,children:breed?.children??breed?.family??3,otherDogs:breed?.otherDogs??3,
    apartment:breed?.apartment??3,grooming:breed?.grooming??3,shedding:breed?.shedding??3,preyDrive:breed?.preyDrive??3,
    intro:breed?.intro??"",character:breed?.character??"",needs:breed?.needs??"",history:breed?.history??"",exercise:breed?.exercise??"",
    training:breed?.training??"",health:breed?.health??"",healthRisks:breed?.healthRisks?.join("\n")??"",goodFor:breed?.goodFor.join("\n")??"",
    consider:breed?.consider.join("\n")??"",editorial:breed?.editorial??{},sports:breed?.sports??[],relatedBreedIds:breed?.relatedBreedIds??[],relatedArticleIds:breed?.relatedArticleIds??[],directoryProfileIds:breed?.directoryProfileIds??[],sources:breed?.sources?.length?breed.sources:[{...emptySource}],accent:"forest",seo:breed?.seo??{},
  });
  const baseFormRef=useRef(form);
  const [dirty,setDirty]=useState(false);
  const allowNavigationRef=useRef(false);
  const formEditRevisionRef = useRef(0);
  const setForm: typeof setCanonicalForm = (update) => { formEditRevisionRef.current += 1; setDirty(true); setCanonicalForm(update); };
  const slugEdited = Boolean(breed);
  const [expectedUpdatedAt,setExpectedUpdatedAt]=useState(breed?.updatedAt??"");
  const [saving,setSaving]=useState(false);
  const savePendingRef=useRef(false);
  const [uploading,setUploading]=useState(false);
  const uploadPending = useRef(false);
  const [message,setMessage]=useState("");
  const [lastNotionReceipt, setLastNotionReceipt] = useState<string>();
  const [error,setError]=useState("");
  const [activeBreedSection,setActiveBreedSection]=useState("breed-overview");
  const chooseBreedSection = useProfileEditorSectionPager(activeBreedSection, setActiveBreedSection);
  const [sportDraft,setSportDraft]=useState<SportDraft|null>(null);
  const [sportError,setSportError]=useState("");
  // Separate typed work-copy values: never replace historical FCI/editorial prose.
  const [controlled,setControlled]=useState<BreedControlledValues>(
    () => emptyBreedControlledValues() as BreedControlledValues);
  const [controlledRevision,setControlledRevision]=useState<number|null>(null);
  const [controlledDirtyKeys,setControlledDirtyKeys]=useState<string[]>([]);
  const [controlledPendingKeys,setControlledPendingKeys]=useState<string[]>([]);
  const [controlledLoading,setControlledLoading]=useState(Boolean(breed));
  const [controlledError,setControlledError]=useState("");
  useEffect(()=>{
    if (!breed?.id) return;
    const controller=new AbortController();
    fetch(`/api/admin/breeds/${breed.id}/controlled`,{
      cache:"no-store",signal:controller.signal,
    }).then(async(response)=>{
      const data=await response.json() as BreedControlledResponse;
      if (!response.ok) throw Error(data.error??"Kontrolované údaje nie sú dostupné.");
      if (controller.signal.aborted) return;
      setControlled(data.values);
      setControlledRevision(data.revision);
      setControlledPendingKeys(data.pendingKeys??[]);
      setControlledError("");
    }).catch((error:unknown)=>{
      if (!controller.signal.aborted)
        setControlledError(error instanceof Error?error.message:"Kontrolované údaje nie sú dostupné.");
    }).finally(()=>{if (!controller.signal.aborted)setControlledLoading(false);});
    return ()=>controller.abort();
  },[breed?.id]);
  function changeControlled(key:string,value:string|number|string[]|null) {
    formEditRevisionRef.current+=1;
    setDirty(true);
    setControlled(current=>({...current,[key]:value}));
    setControlledDirtyKeys(current=>current.includes(key)?current:[...current,key]);
  }

  const change=(key:keyof typeof form,value:(typeof form)[keyof typeof form])=>setForm((current)=>({...current,[key]:value}));
  function changeName(value:string){change("name",value);if(!slugEdited)change("slug",slugify(value));}
  function updateSource(index:number,patch:Partial<BreedSource>){setForm((current)=>({...current,sources:current.sources.map((item,i)=>i===index?{...item,...patch}:item)}));}
  function updateFci(key:keyof FciStandard,value:string){setForm((current)=>({...current,fciStandard:{...current.fciStandard,[key]:value}}));}
  function updateEditorial(key:keyof typeof form.editorial,value:string){setForm((current)=>({...current,editorial:{...current.editorial,[key]:value}}));}
  async function uploadCover(event:File|ChangeEvent<HTMLInputElement>){const file=adminSelectedImage(event);if(!file||uploadPending.current||saving)return;uploadPending.current=true;setUploading(true);setError("");try{const result=await uploadAdminImage(file,"breeds");setForm((current)=>({...current,image:result.imageUrl,imageKey:result.imageKey}));setMessage(adminImageUploadMessage(result,"Ulož plemeno, aby sa titulná fotografia priradila."));}catch(e){setError(e instanceof Error?e.message:"Obrázok sa nepodarilo nahrať.");}finally{uploadPending.current=false;setUploading(false);}}
  async function uploadGallery(event: ChangeEvent<HTMLInputElement> | File[]) {
    const files = Array.isArray(event) ? event : Array.from(event.target.files ?? []);
    if (!Array.isArray(event)) event.target.value = "";
    if (!files.length || uploadPending.current || saving) return;
    const remaining = Math.max(0, 30 - form.gallery.length);
    if (files.length > remaining) { setError(`Vyber najviac ${remaining} ďalších fotografií. Galéria plemena má limit 30.`); return; }
    uploadPending.current = true;
    setUploading(true); setError(""); setMessage("");
    let added = 0;
    const failures: string[] = [];
    try {
      for (const file of files) {
        try {
          const result = await uploadAdminImage(file, "breeds");
          const image: BreedImage = {imageUrl:result.imageUrl,imageKey:result.imageKey,alt:form.name ? `${form.name} – ďalšia fotografia` : "Fotografia plemena",caption:"",credit:""};
          // Commit each successful result immediately. A later failed file must not orphan it.
          setForm((current) => ({...current,gallery:[...current.gallery,image]}));
          added++;
        } catch (caught) {
          failures.push(`${file.name}: ${caught instanceof Error ? caught.message : "Nahratie zlyhalo."}`);
        }
      }
      setMessage(`${added} fotografií bolo nahraných. Ulož plemeno, aby sa priradili.`);
      setError(failures.join(" "));
    } finally { uploadPending.current = false; setUploading(false); }
  }
  function updateGallery(index:number,patch:Partial<BreedImage>){setForm((current)=>({...current,gallery:current.gallery.map((item,i)=>i===index?{...item,...patch}:item)}));}
  function moveGallery(index:number,direction:-1|1){setForm((current)=>{const gallery=[...current.gallery];const target=index+direction;if(target<0||target>=gallery.length)return current;[gallery[index],gallery[target]]=[gallery[target],gallery[index]];return {...current,gallery};});}

  function openNewSport(){
    const next=sportOptions.find(([key])=>!form.sports.some((item)=>item.key===key));
    setSportError("");
    setSportDraft({index:null,key:next?.[0]??"",label:next?.[1]??"",rating:3,note:""});
  }
  function openSport(index:number){const sport=form.sports[index];setSportError("");setSportDraft({index,key:sport.key,label:sport.label,rating:sport.rating,note:sport.note??""});}
  function saveSport(){
    if(!sportDraft)return;
    const key=sportDraft.key.trim();const label=sportDraft.label.trim();const rating=sportDraft.rating;
    if(!key||!label){setSportError("Šport musí mať interný kľúč a názov.");return;}
    if(rating!==null&&(!Number.isFinite(rating)||rating<1||rating>5)){setSportError("Vhodnosť športu musí byť číslo od 1 do 5.");return;}
    if(form.sports.some((item,index)=>item.key===key&&index!==sportDraft.index)){setSportError("Tento šport je už v zozname.");return;}
    const next:BreedSport={key,label,rating,note:sportDraft.note.trim()};
    setForm((current)=>({...current,sports:sportDraft.index===null?[...current.sports,next]:current.sports.map((item,index)=>index===sportDraft.index?next:item)}));
    setSportDraft(null);setSportError("");
  }
  function moveSport(index:number,direction:-1|1){setForm((current)=>{const sports=[...current.sports];const target=index+direction;if(target<0||target>=sports.length)return current;[sports[index],sports[target]]=[sports[target],sports[index]];return {...current,sports};});}
  function removeSport(index:number){setForm((current)=>({...current,sports:current.sports.filter((_,itemIndex)=>itemIndex!==index)}));}

  async function save(status:"draft"|"published"){
    if (saving || savePendingRef.current || uploadPending.current) return;
    // Native required controls cannot focus inside a temporarily hidden
    // section. Apply the existing essential required-field rules explicitly
    // and reveal the right section rather than silently submitting an error.
    if (!form.name.trim()) {
      chooseBreedSection("breed-overview");
      setError("Vyplň názov plemena.");
      return;
    }
    if (!form.slug.trim()) {
      chooseBreedSection("breed-settings");
      setError("Plemeno potrebuje platnú URL adresu vytvorenú z názvu.");
      return;
    }
    const submittedRevision = formEditRevisionRef.current;
    const submittedForm={...form,status};
    const changedFieldKeys=breedAdminDirtyPaths(baseFormRef.current,submittedForm);
    if (changedFieldKeys.includes("children") && !changedFieldKeys.includes("family"))
      changedFieldKeys.push("family");
    const submittedControlledKeys=[...controlledDirtyKeys];
    const submittedControlled=Object.fromEntries(submittedControlledKeys.map(key=>[key,controlled[key]]));
    const lockWithSave = breed && review && !review.reviewed && (changedFieldKeys.length > 0 || submittedControlledKeys.length > 0) ? await notionSaveWarning.choose() : false;
    if (lockWithSave === null) return;
    savePendingRef.current=true;
    setSaving(true);setError("");setMessage("");
    try{
      const response=await fetch(breed?`/api/admin/breeds/${breed.id}`:"/api/admin/breeds",{
        method:breed?"PUT":"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({...form,fciNumber:form.fciNumber?Number(form.fciNumber):null,validStandardDate:form.validStandardDate||null,importKey:form.importKey||null,status,family:form.children,healthRisks:lines(form.healthRisks),goodFor:lines(form.goodFor),consider:lines(form.consider),sources:form.sources.filter((item)=>item.label.trim()||item.url.trim()),...(breed?{expectedUpdatedAt,changedFieldKeys,...(review?{reviewOnSave:!review.reviewed&&lockWithSave,expectedControlledRevision:controlledRevision,controlledChanges:submittedControlled}:{})}:{})})
      });
      const data=await response.json() as {breed?:ManagedBreed;error?:string;rejectedDirtyFields?:string[];notionEditorialWriteback?:{status:string;code?:string};review?:{reviewed:boolean;reviewedAt:string}|null;controlled?:BreedControlledResponse|null};
      if(!response.ok||!data.breed)throw new Error(data.error||"Plemeno sa nepodarilo uložiť.");
      setExpectedUpdatedAt(data.breed.updatedAt);
      if(data.review)setReview(data.review);
      if(review&&data.controlled){
        const saved=data.controlled;
        setControlledRevision(saved.revision);setControlledPendingKeys(saved.pendingKeys??[]);
        if(formEditRevisionRef.current===submittedRevision){setControlled(saved.values);setControlledDirtyKeys([]);}
        setControlledError("");
      }
      const rejectedDirtyFields=data.rejectedDirtyFields??[];
      if (rejectedDirtyFields.length) {
        // Never mark an unsuccessful field clean. All successfully saved fields
        // become the new form baseline without erasing the owner's edits.
        const revised=structuredClone(submittedForm) as Record<string,unknown>;
        const previous=baseFormRef.current as unknown as Record<string,unknown>;
        for (const path of rejectedDirtyFields) {
          const keys=path.split(".");
          if (keys.length===1) {
            revised[path]=previous[path];
          } else if (keys.length===2) {
            const [root,key]=keys;
            revised[root]={...(revised[root] as Record<string,unknown>??{}),
              [key]:(previous[root] as Record<string,unknown>??{})[key]};
          }
        }
        baseFormRef.current=revised as unknown as typeof form;
      } else baseFormRef.current=submittedForm;
      const aliases=review&&data.controlled?{fciGroup:data.breed.fciGroup,fciSectionNumber:data.breed.fciSectionNumber,size:data.breed.size}:{};
      if(formEditRevisionRef.current===submittedRevision){
        baseFormRef.current={...baseFormRef.current,...aliases};
        setCanonicalForm(current=>({...current,...aliases,status:data.breed!.status}));
      }else setCanonicalForm(current=>({...current,status:data.breed!.status}));
      let controlledSaveFailed=false;
      let controlledHasPending=!review&&controlledPendingKeys.length>0;
      if (breed && submittedControlledKeys.length && !review) {
        if (controlledRevision===null) {
          controlledSaveFailed=true;
          setControlledError("Kontrolované údaje neboli načítané. Ostatné údaje sú uložené.");
        } else {
          try {
            const controlledResponse=await fetch(`/api/admin/breeds/${breed.id}/controlled`,{
              method:"PUT",headers:{"content-type":"application/json"},
              body:JSON.stringify({expectedRevision:controlledRevision,changes:submittedControlled}),
            });
            const result=await controlledResponse.json() as BreedControlledResponse;
            if (!controlledResponse.ok)
              throw Error(result.error??"Kontrolované údaje sa neuložili.");
            setControlledRevision(result.revision);
            setControlledPendingKeys(result.pendingKeys??[]);
            controlledHasPending=Boolean(result.pendingKeys?.length);
            const rejected=result.rejectedKeys??[];
            if (formEditRevisionRef.current===submittedRevision)
              setControlledDirtyKeys(current=>current.filter(key=>
                !submittedControlledKeys.includes(key)||rejected.includes(key)));
            if (rejected.length) {
              controlledSaveFailed=true;
              setControlledError(`Niektoré kontrolované hodnoty nie sú platné: ${rejected.join(", ")}.`);
            } else setControlledError("");
          }catch(caught) {
            controlledSaveFailed=true;
            setControlledError(caught instanceof Error?caught.message:"Kontrolované údaje sa neuložili.");
          }
        }
      }
      if (!controlledSaveFailed && !(data.rejectedDirtyFields?.length)) {
        if (formEditRevisionRef.current === submittedRevision) setDirty(false);
      }
      const notionStatus=data.notionEditorialWriteback?.status;
      setLastNotionReceipt(notionStatus);
      const notionPending=notionStatus==="pending" ||
        notionStatus==="workcopy-inactive" ||
        notionStatus==="not-linked" || notionStatus==="disabled";
      setMessage(data.rejectedDirtyFields?.length
        ? "Časť polí sa uložila, tieto polia čakajú na opravu: "+data.rejectedDirtyFields.join(", ")
        : controlledSaveFailed
          ? "Pôvodný profil je uložený; zmeny kontrolovaných polí si vyžadujú opakovanie."
        : notionPending || controlledHasPending
          ? "Plemeno je uložené v Admine, ale prenos do Notionu zatiaľ nie je potvrdený."
          : status==="published"?"Plemeno je publikované v atlase.":"Koncept je uložený.");
      if(!breed){allowNavigationRef.current=true;router.replace(`/admin/plemena/${data.breed.id}`);}
    }catch(e){setError(e instanceof Error?e.message:"Plemeno sa nepodarilo uložiť.");}
    finally{savePendingRef.current=false;setSaving(false);}
  }

  // Same editorial flow as the public breed profile, with editing tools last.
  const editorNavigation=[
    {id:"breed-overview",label:"O plemene"},
    {id:"breed-basic",label:"Plemeno v skratke"},
    {id:"breed-character",label:"Povaha v číslach"},
    {id:"breed-practical",label:"Život a starostlivosť"},
    {id:"breed-health",label:"Zdravie plemena"},
    {id:"breed-fit",label:"Je toto plemeno pre mňa?"},
    {id:"breed-fci",label:"FCI štandard"},
    {id:"breed-media",label:"Fotografie, športy, zdroje"},
    {id:"breed-settings",label:"Publikovanie a SEO"},
  ];
  const scoreFields=[
    ["energy","Energia"],["trainability","Trénovateľnosť"],["children","Vzťah k deťom"],["otherDogs","Vzťah k iným psom"],
    ["apartment","Vhodnosť do bytu"],["grooming","Náročnosť starostlivosti"],["shedding","Pĺznutie"],["preyDrive","Lovecký inštinkt"],
  ] as const;

  // Display each source field independently; the sync adapter retains legacy
  // merged Notion segments until the later Notion-side migration.
  const fciSections:Array<{title:string;fields:Array<[FciStandardTextKey,string]>}>=[
    {title:"A. Celkový vzhľad a povaha",fields:[
      ["celkovy_vzhlad","FCI celkový vzhľad"],["dolezite_proporcie","FCI proporcie"],
      ["povaha_temperament","FCI povaha a temperament"],
    ]},
    {title:"B. Stavba tela a pohyb",fields:[
      ["hlava_lebecna_cast","FCI lebka"],["hlava_tvarova_cast","FCI tvár"],
      ["oci","FCI oči"],["usi","FCI uši"],["krk","FCI krk"],["telo","FCI telo"],
      ["chvost","FCI chvost"],["predne_koncatiny","FCI predné končatiny"],
      ["zadne_koncatiny","FCI zadné končatiny"],["pohyb","FCI pohyb"],
    ]},
    {title:"C. Srsť a rozmery",fields:[
      ["koza","FCI koža"],["srst","FCI srsť"],["farba","FCI farba"],
      ["vyska_pes_cm","FCI výška pes cm"],["vyska_suka_cm","FCI výška suka cm"],
      ["hmotnost_pes_kg","FCI hmotnosť pes kg"],["hmotnost_suka_kg","FCI hmotnosť suka kg"],
      ["velkost_hmotnost_poznamka","FCI veľkosť a hmotnosť poznámka"],
    ]},
    {title:"D. Chyby a odborné poznámky",fields:[
      ["chyby","FCI chyby"],["zavazne_chyby","FCI závažné chyby"],
      ["diskvalifikacne_chyby","FCI diskvalifikačné chyby"],
      ["historicky_suhrn","FCI historický súhrn"],["status_fci","FCI status"],
      ["poznamka_chov","FCI chov poznámka"],["vyuzitie","FCI využitie"],
      ["fci_skupina_nazov","FCI skupina názov"],["fci_sekcia_nazov","FCI sekcia názov"],
      ["zdroj_poznamka","FCI zdroj poznámka"],
    ]},
  ];

  // Admin preview has the same controlled > legacy > FCI precedence as the
  // public profile, using the same pure resolvers. This preview is read-only
  // and never sends historical FCI values to the Notion workcopy.
  const heightReceipt=publicBreedMeasurementWithSource(form.height,"height",
    [form.fciStandard.vyska_pes_cm,form.fciStandard.vyska_suka_cm]);
  const weightReceipt=publicBreedMeasurementWithSource(form.weight,"weight",
    [form.fciStandard.hmotnost_pes_kg,form.fciStandard.hmotnost_suka_kg]);
  const publicReceipt=resolvePublicBreedFactsWithSources({
    origin:form.origin.trim(),
    size:publicBreedSize(form.size),
    height:heightReceipt.value,
    weight:weightReceipt.value,
    lifespan:publicBreedMeasurement(form.lifespan,"lifespan"),
    fciGroup:form.fciGroup,
    fciSection:publicFciSectionName(form.fciGroup,form.fciSectionNumber,form.fciSection),
  },controlled,{
    height:heightReceipt.source,
    weight:weightReceipt.source,
  });
  const publicSourceName=(key:keyof typeof publicReceipt.sources)=>{
    const value=publicReceipt.sources[key] as string;
    return value==="controlled"?"Nové pole · Admin / Notion"
      :value==="fci"?"FCI štandard · záložná hodnota"
      :value==="legacy"?"Pôvodné pole profilu"
      :"Nevyplnené";
  };
  const publicFactNames=[
    ["origin","Pôvod"],["size","Veľkosť"],["coatTypes","Typ srsti"],
    ["height","Výška"],["weight","Hmotnosť"],["lifespan","Dĺžka života"],
    ["useTypes","Využitie"],["fciGroup","FCI skupina"],
  ] as const;
  const incompleteNewMeasurements=[
    ["heightMinCm","heightMaxCm","Výška"],
    ["weightMinKg","weightMaxKg","Hmotnosť"],
    ["lifespanMinYears","lifespanMaxYears","Dĺžka života"],
  ] as const;
  const incompleteNewFields=incompleteNewMeasurements
    .filter(([min,max])=>(controlled[min]!==null&&controlled[min]!==undefined)!==
      (controlled[max]!==null&&controlled[max]!==undefined))
    .map(([, , label])=>label);

  const renderControlled=(key:string)=>{
    const field=BREED_CONTROLLED_FIELDS.find(item=>item.key===key);
    if(!field || !breed || controlledRevision===null)return null;
    const value=controlled[field.key];
    // Single visible editor per typed fact; legacy descriptions remain untouched
    // in canonical D1 until their later cutover, never edited as a duplicate.
    const label=field.notion.replace(" (výber)","").replace(" (cm)","").replace(" (kg)","");
    return <label className="admin-field" key={key}>
      <span>{label}</span>
      {field.type==="number"
        ? <input type="number" inputMode="decimal" step="any"
            value={typeof value==="number"?value:""}
            onChange={event=>changeControlled(field.key,event.target.value===""?null:Number(event.target.value))}/>
        : field.type==="select"
          ? <select value={typeof value==="string"?value:""}
              onChange={event=>changeControlled(field.key,event.target.value||null)}>
              <option value="">Nevyplnené</option>
              {(field.options??[]).map(option=><option key={option} value={option}>{option}</option>)}
            </select>
          : <select multiple size={Math.min((field.options??[]).length,4)}
              value={Array.isArray(value)?value:[]}
              aria-label={field.notion}
              onChange={event=>changeControlled(field.key,
                Array.from(event.currentTarget.selectedOptions).map(option=>option.value))}>
              {(field.options??[]).map(option=><option key={option} value={option}>{option}</option>)}
            </select>}
      {field.type !== "number" && field.type !== "select" && (
        <small data-breed-multiselect-values>
          Vybrané hodnoty: {Array.isArray(value) && value.length ? value.join(", ") : "Žiadne"}
        </small>
      )}
    </label>;
  };
  return <>
    <EditorWorkspace
      mode="page"
      title={breed ? `Upraviť plemeno: ${form.name || breed.name}` : "Nové plemeno"}
      hidePageTitle
      description="Údaje upravuješ v deviatich sekciách. V spodnej lište ich uložíš bez opakovaných akcií."
      status={<><EditorStatus label={form.status === "published" ? "Publikované" : "Koncept"} tone={form.status === "published" ? "success" : "neutral"} /><EditorStatus label={dirty ? "Neuložené zmeny" : "Uložené"} tone={dirty ? "warning" : "success"} /></>}
      sections={editorNavigation}
      sectionMode="switch"
      activeSectionId={activeBreedSection}
      onSectionChange={setActiveBreedSection}
      dirty={dirty}
      allowNativeExitRef={allowNavigationRef}
      onClose={()=>{ setDirty(false); router.push(returnHref); }}
      closeLabel={returnHref.startsWith("/admin/kvalita/seo?") ? "Späť na SEO audit" : "Späť na plemená"}
      actions={<EditorActionBar
        dirty={dirty} pending={saving} uploading={uploading}
        sync={<AdminEditorSyncReceipt status={lastNotionReceipt} scope="Posledný prenos redakčných polí" />}
        secondary={
          <details className={styles.moreActions} data-breed-more-actions>
            <summary>Ďalšie akcie</summary>
            <div className={styles.moreActionsPanel}>
              <AdminActionButton variant="neutral" onClick={()=>chooseBreedSection("breed-fci")}>Prejsť na FCI štandard</AdminActionButton>
              {breed && <>
                <AdminNotionProfileImportButton scope="breeds" profileId={breed.id}
                  dirty={dirty} disabled={saving || uploading} />
                <small>Načítanie z Notionu nahradí údaje v editore. Neuložené zmeny by sa stratili.</small>
                <AdminRecordLifecycleActions kind="breeds" recordId={breed.id} status={form.status} disabled={saving || uploading} returnHref={returnHref}
                  onUnpublished={(_next,updatedAt) => { setCanonicalForm(current=>({...current,status:"draft"})); if(updatedAt)setExpectedUpdatedAt(updatedAt); }} />
              </>}
            </div>
          </details>
        }
        primary={<>
          {form.status === "published" ? (
            <AdminActionButton variant="primary" type="submit" form="breed-canonical-editor-form" disabled={saving||uploading}>
              {saving?"Ukladám…":"Uložiť zmeny"}
            </AdminActionButton>
          ) : <>
            <AdminActionButton variant="secondary" type="submit" form="breed-canonical-editor-form" disabled={saving||uploading}>
              {saving?"Ukladám…":"Uložiť koncept"}
            </AdminActionButton>
            <AdminActionButton variant="primary" disabled={saving||uploading} onClick={()=>void save("published")}>
              {saving?"Ukladám…":"Publikovať profil"}
            </AdminActionButton>
          </>}
        </>}
      />}
    >
    <form id="breed-canonical-editor-form" inert={saving} aria-busy={saving} noValidate className={`admin-breed-editor ${styles.editorForm}`} data-admin-breed-editor-ready={hydrated ? "true" : "false"} onSubmit={(event)=>{event.preventDefault();void save(form.status==="published"?"published":"draft");}}>
    <AdminFormFeedback message={message} error={error} pending={saving} errorClassName="admin-form-error" successClassName="admin-flash" />
    {review&&breed&&<AdminReviewCheckbox key={String(review.reviewed)+review.reviewedAt} entityType="BREED" entityId={breed.id} initialReviewed={review.reviewed} initialReviewedAt={review.reviewedAt} showDate disabled={saving||dirty} onReviewChange={setReview}/>}
    {notionSaveWarning.dialog}
    <div className={styles.editorTopbar}>
      <div>
        <strong>{breed ? "Plemeno #" + breed.id : "Nový profil plemena"}</strong>
        <p>Úpravy všetkých sekcií sa uložia spoločne.</p>
      </div>
      <div className={styles.editorStats} aria-label="Prehľad vyplnenia">
        <span>{form.sports.length} športov</span>
      </div>
    </div>

    <AdminEditorSection id="breed-overview" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>01 · O plemene</h2><p>Štyri samostatné texty: úvod, prehľad, charakter a história.</p></div></div>
        <label className="admin-field"><span>Názov plemena</span><input required value={form.name} onChange={e=>changeName(e.target.value)}/></label>
        <label className="admin-field"><span>Krátky úvod v hero (2–4 vety)</span><AdminLexicalTextField rows={3} value={form.intro} onChange={next=>change("intro",next)} ariaLabel="Krátky úvod v hero (2–4 vety)" /></label>
        <label className="admin-field"><span>Prehľad plemena</span><AdminLexicalTextField rows={5} value={form.editorial.overview??""} onChange={next=>updateEditorial("overview",next)} ariaLabel="Prehľad plemena" /></label>
        <label className="admin-field"><span>Povaha a temperament</span><AdminLexicalTextField rows={5} value={form.character} onChange={next=>change("character",next)} ariaLabel="Povaha" /></label>
        <label className="admin-field"><span>História a pôvod plemena</span><AdminLexicalTextField rows={5} value={form.history} onChange={next=>change("history",next)} ariaLabel="História" /></label>
        <AdminLexicalAppendButton disabled={saving} onAppend={text=>change("history",appendLexicalPlainText(form.history,text))}/>
        <label className="admin-field"><span>Zaujímavosti</span><AdminLexicalTextField rows={4} value={form.editorial.curiosities??""} onChange={next=>updateEditorial("curiosities",next)} ariaLabel="Zaujímavosti" /></label>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-basic" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>02 · Plemeno v skratke</h2><p>Najdôležitejšie fakty o plemene na jednom mieste. Bez dvojitého vypĺňania.</p></div></div>
        <div className={styles.basicTop}>
          {breed && controlledRevision!==null ? <>
            {renderControlled("originCountries")}
            {renderControlled("sizeSelect")}
            {renderControlled("coatTypes")}
          </> : <>
            <div className="admin-field"><span>Krajina pôvodu</span><CountryChoices value={form.origin} onChange={next=>change("origin",next)}/></div>
            <label className="admin-field"><span>Veľkosť</span><select value={form.size} onChange={e=>change("size",e.target.value)}>
              <option value="">Nevyplnené</option>
              {form.size && !BREED_SIZE_OPTIONS.includes(form.size) && <option value={form.size}>Pôvodný údaj: {form.size}</option>}
              {BREED_SIZE_OPTIONS.map(size=><option key={size} value={size}>{size}</option>)}
            </select></label>
          </>}
        </div>
        {breed && controlledRevision!==null ? <>
          <div className={styles.measureGroups}>
            <fieldset className={styles.measureGroup}><legend>Výška v kohútiku · cm</legend>
              <div className={styles.measureInputs}>{renderControlled("heightMinCm")}{renderControlled("heightMaxCm")}</div>
            </fieldset>
            <fieldset className={styles.measureGroup}><legend>Hmotnosť · kg</legend>
              <div className={styles.measureInputs}>{renderControlled("weightMinKg")}{renderControlled("weightMaxKg")}</div>
            </fieldset>
            <fieldset className={styles.measureGroup}><legend>Dĺžka života · roky</legend>
              <div className={styles.measureInputs}>{renderControlled("lifespanMinYears")}{renderControlled("lifespanMaxYears")}</div>
            </fieldset>
          </div>
          <div className={styles.basicBottom}>
            {renderControlled("useTypes")}
            {renderControlled("fciGroupSelect")}
            {renderControlled("fciSectionSelect")}
          </div>
          {controlledLoading && <AdminHelpText>Načítavam číselné a výberové údaje…</AdminHelpText>}
          {controlledError && <p role="alert" className={styles.validation}>{controlledError}</p>}
          {controlledPendingKeys.length>0 && <p role="status" className={styles.validation}>
            Čaká na potvrdenie v Notione: {controlledPendingKeys.length} polí.
          </p>}
          <details className={styles.legacyInfo} data-breed-public-provenance>
            <summary>Verejné údaje a ich skutočný zdroj</summary>
            {controlledError ? <p role="alert">Kontrolované polia sa nenačítali; zdroj verejnej hodnoty teraz nie je možné spoľahlivo určiť.</p>
              : controlledRevision===null ? <p>Načítavam aktuálne údaje používané verejným webom…</p>
              : <>
                <p>Toto sú hodnoty, ktoré verejná stránka skladá z nových polí, historického profilu a FCI štandardu. Nič sa tu samo neprepisuje. Zmeny v náhľade pred uložením ešte nie sú publikované.</p>
                <dl>{publicFactNames.map(([key,label])=><div key={key}>
                  <dt>{label}</dt>
                  <dd><strong>{publicReceipt.facts[key] || "Nevyplnené"}</strong>
                    <small style={{display:"block"}}>Zdroj: {publicSourceName(key)}</small>
                    {publicReceipt.sources[key]==="legacy" ? <small style={{display:"block"}}>
                      Ak chceš tento údaj zmeniť na webe, vyplň jeho nové pole vyššie.
                      Historická hodnota sa automaticky neprepíše.
                    </small> : null}
                    {publicReceipt.sources[key]==="fci" ? <button type="button"
                      onClick={()=>chooseBreedSection("breed-fci")}>
                      Otvoriť zdrojový FCI štandard
                    </button> : null}
                  </dd>
                </div>)}
                <div><dt>FCI sekcia</dt><dd>
                  {publicFciSectionName(Number(publicReceipt.facts.fciGroup)||form.fciGroup,
                    typeof controlled.fciSectionSelect==="string"&&controlled.fciSectionSelect
                      ? controlled.fciSectionSelect : form.fciSectionNumber,form.fciSection)}
                  <small style={{display:"block"}}>Zdroj: {publicReceipt.sources.fciSection==="controlled"
                    ? "Nové pole · Admin / Notion" : "FCI zaradenie · pôvodný profil"}</small>
                </dd></div></dl>
                {incompleteNewFields.length>0 ? <p role="status">
                  Nové číselné polia nie sú úplné: {incompleteNewFields.join(", ")}.
                  Kým nevyplníš obidve hranice rozsahu, web použije historický alebo FCI údaj.
                </p> : null}
                {publicReceipt.facts.fciGroup && String(publicReceipt.facts.fciGroup)!==String(form.fciGroup)
                  ? <p role="status">Pozor: nová FCI skupina sa líši od historickej.
                    Kanonická adresa plemena zatiaľ používa historické zaradenie.
                    Skontroluj obe hodnoty pred publikovaním.</p> : null}
                <p>Historické hodnoty zostali v databáze nezmenené:
                  výška {form.height||"—"}, hmotnosť {form.weight||"—"},
                  dĺžka života {form.lifespan||"—"}.</p>
              </>}
          </details>
        </> : <div className={styles.basicBottom}>
          <label className="admin-field"><span>Výška v kohútiku</span><input inputMode="decimal"
            aria-invalid={measurementHasError(form.height,"height")}
            aria-describedby={measurementMessage(form.height,"height") ? "breed-height-feedback" : undefined}
            value={form.height} onChange={e=>controlledNumericChange(e.target.value,form.height,"height",next=>change("height",next))}/>
            <AdminFieldFeedback id="breed-height-feedback" message={measurementMessage(form.height,"height")} invalid={measurementHasError(form.height,"height")} className="admin-field-warning"/>
          </label>
          <label className="admin-field"><span>Hmotnosť</span><input inputMode="decimal"
            aria-invalid={measurementHasError(form.weight,"weight")}
            aria-describedby={measurementMessage(form.weight,"weight") ? "breed-weight-feedback" : undefined}
            value={form.weight} onChange={e=>controlledNumericChange(e.target.value,form.weight,"weight",next=>change("weight",next))}/>
            <AdminFieldFeedback id="breed-weight-feedback" message={measurementMessage(form.weight,"weight")} invalid={measurementHasError(form.weight,"weight")} className="admin-field-warning"/>
          </label>
          <label className="admin-field"><span>Dĺžka života</span><input inputMode="decimal"
            aria-invalid={measurementHasError(form.lifespan,"lifespan")}
            aria-describedby={measurementMessage(form.lifespan,"lifespan") ? "breed-lifespan-feedback" : undefined}
            value={form.lifespan} onChange={e=>controlledNumericChange(e.target.value,form.lifespan,"lifespan",next=>change("lifespan",next))}/>
            <AdminFieldFeedback id="breed-lifespan-feedback" message={measurementMessage(form.lifespan,"lifespan")} invalid={measurementHasError(form.lifespan,"lifespan")} className="admin-field-warning"/>
          </label>
          <div className="admin-field"><span>FCI skupina</span><select aria-label="FCI skupina" value={form.fciGroup} onChange={e=>change("fciGroup",Number(e.target.value))}>
            {review&&form.fciGroup===0&&<option value={0}>Nevyplnené</option>}{FCI_GROUP_OPTIONS.map(([number,label])=><option key={number} value={number}>{number}. {label}</option>)}</select></div>
          <label className="admin-field"><span>FCI sekcia</span><input value={form.fciSection} onChange={e=>change("fciSection",e.target.value)} /></label>
          {breed && !controlledLoading && controlledRevision===null && <p role="status" className={styles.validation}>
            Štruktúrované údaje zatiaľ nie sú pre tento profil prepojené s Notionom. Dostupné sú pôvodné polia; údaje zostanú v Admine.
            {controlledError ? " "+controlledError : ""}
          </p>}
        </div>}
        <details className={styles.officialFields}><summary>Oficiálne údaje FCI</summary>
          <div className="admin-field-grid">
            <label className="admin-field"><span>Oficiálny FCI názov</span><input value={form.officialFciName} onChange={e=>change("officialFciName",e.target.value)}/></label>
            <label className="admin-field"><span>FCI číslo</span><input type="number" min="1" max="9999" readOnly={Boolean(breed)} value={form.fciNumber} onChange={e=>change("fciNumber",e.target.value)}/></label>
          </div>
        </details>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-character" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>03 · Povaha v číslach</h2><p>Osem nezávislých hodnotení od 1 do 5.</p></div></div>
        <div className="admin-breed-score-grid">{scoreFields.map(([key,label])=><label className="admin-field" key={key}>
          <span>{label}</span><input type="number" min="1" max="5" value={review&&form[key]===0?"":form[key]} placeholder={review?"Nevyplnené":undefined} onChange={e=>change(key,Number(e.target.value))}/></label>)}</div>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-practical" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>04 · Život a starostlivosť</h2><p>Praktické informácie pre budúceho majiteľa. Texty je možné editovať samostatne.</p></div></div>
        <label className="admin-field"><span>Každodenné potreby plemena</span><AdminLexicalTextField rows={4} value={form.needs} onChange={next=>change("needs",next)} ariaLabel="Potreby plemena" /></label>
        <label className="admin-field"><span>Potreba pohybu</span><AdminLexicalTextField rows={5} value={form.exercise} onChange={next=>change("exercise",next)} ariaLabel="Potreba pohybu" /></label>
        <label className="admin-field"><span>Výcvik</span><AdminLexicalTextField rows={5} value={form.training} onChange={next=>change("training",next)} ariaLabel="Výcvik" /></label>
        <label className="admin-field"><span>Opis srsti</span><AdminLexicalTextField rows={4} value={form.coat} onChange={next=>change("coat",next)} ariaLabel="Srsť" /></label>
        <div className="admin-field-grid">
          <label className="admin-field"><span>Starostlivosť o srsť</span><AdminLexicalTextField rows={4} value={form.editorial.coatCare??""} onChange={next=>updateEditorial("coatCare",next)} ariaLabel="Redakcia starostlivosť o srsť" /></label>
          <label className="admin-field"><span>Život v rodine</span><AdminLexicalTextField rows={4} value={form.editorial.familyLife??""} onChange={next=>updateEditorial("familyLife",next)} ariaLabel="Redakcia život v rodine" /></label>
          <label className="admin-field"><span>Spolužitie so psami</span><AdminLexicalTextField rows={4} value={form.editorial.otherDogsLife??""} onChange={next=>updateEditorial("otherDogsLife",next)} ariaLabel="Redakcia spolužitie so psami" /></label>
        </div>
        <label className="admin-field"><span>Časté chyby majiteľov</span><AdminLexicalTextField rows={4} value={form.editorial.commonOwnerMistakes??""} onChange={next=>updateEditorial("commonOwnerMistakes",next)} ariaLabel="Časté chyby majiteľov" /></label>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-health" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>05 · Zdravie plemena</h2><p>Zverejňuj iba odborne overený obsah; editor nepridáva žiadne odvodené zdravotné tvrdenia.</p></div></div>
        <label className="admin-field"><span>Zdravie a prevencia</span><AdminLexicalTextField rows={7} value={form.health} onChange={(next)=>change("health",next)} ariaLabel="Zdravie" /></label>
        <label className="admin-field"><span>Typické zdravotné riziká — jedna položka na riadok</span><AdminLexicalTextField rows={5} value={form.healthRisks} onChange={(next)=>change("healthRisks",next)} ariaLabel="Typické zdravotné riziká — jedna položka na riadok" /></label>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-fit" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>06 · Je toto plemeno pre mňa?</h2><p>Dve samostatné skupiny odporúčaní, rovnako ako na verejnom profile.</p></div></div>
        <div className={styles.fitEditGrid}>
          <label className="admin-field"><span>Pre koho sa hodí — jedna položka na riadok</span><AdminLexicalTextField rows={4} value={form.goodFor} onChange={next=>change("goodFor",next)} ariaLabel="Pre koho sa hodí — jedna položka na riadok" /></label>
          <label className="admin-field"><span>Na čo si dať pozor — jedna položka na riadok</span><AdminLexicalTextField rows={4} value={form.consider} onChange={next=>change("consider",next)} ariaLabel="Na čo si dať pozor — jedna položka na riadok" /></label>
        </div>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-fci" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>07 · FCI štandard</h2><p>Samostatné odborné údaje podľa FCI. Každý text má svoje vlastné pole.</p></div></div>
        {fciSections.map(section=><details className={styles.fciGroup} key={section.title}>
          <summary>{section.title} <span className={styles.groupCount}>{section.fields.length} polí</span></summary>
          <div className={styles.fciFields}>
            {section.fields.map(([key,label])=><label className="admin-field" key={key}>
              <span>{label}</span><textarea rows={3} value={form.fciStandard[key]??""} onChange={e=>updateFci(key,e.target.value)}/>
            </label>)}
          </div>
        </details>)}
        <div className={styles.basicBottom}>
          <label className="admin-field"><span>FCI štandard PDF</span><input type="text" value={form.fciStandard.fci_standard_pdf??""} onChange={e=>updateFci("fci_standard_pdf",e.target.value)}/></label>
          <label className="admin-field"><span>FCI nomenklatúra URL</span><input type="text" value={form.fciStandard.fci_nomenklatura_url??""} onChange={e=>updateFci("fci_nomenklatura_url",e.target.value)}/></label>
        </div>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-media" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>08 · Fotografie, športy a zdroje</h2><p>Obrázky, priradené aktivity a odborné zdroje na jednom mieste.</p></div></div>
        <h3 className={styles.subheading}>Titulná fotografia a galéria</h3>
        <div className={styles.mediaGrid}>
          <div className={styles.coverPreview}>{form.image?<img src={form.image} alt={`Náhľad: ${form.name||"plemeno"}`} loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(form.image, [320, 480, 640])} sizes="(max-width: 680px) 92vw, 480px"/>:<span>Bez fotografie<br/>verejne sa použije fallback</span>}</div>
          <div className={styles.mediaActions}>
            <div className="admin-field"><span>Titulná fotografia (JPG, PNG, WebP alebo AVIF do 8 MB)</span><AdminSingleImageUpload label={form.image?"Vybrať inú titulnú fotografiu":"Nahrať titulnú fotografiu"} onFile={uploadCover} disabled={saving} busy={uploading} onRejected={setError}/><small>{uploading?"Nahrávam…":form.image||"Zatiaľ bez fotografie"}</small></div>
            {form.image&&<AdminActionButton variant="destructive" onClick={()=>setForm((current)=>({...current,image:"",imageKey:""}))}>Odstrániť titulnú fotografiu</AdminActionButton>}
            <AdminHelpText>Vyber zdrojovú fotografiu s rezervou okolo psa; focal-point schema zatiaľ neexistuje, preto tesný crop nie je možné v admine bezpečne korigovať.</AdminHelpText>
            <div className="admin-field"><span>Ďalšie fotografie</span>{activeBreedSection === "breed-media" && <AdminGalleryDropzone label="Nahrať fotografie plemena" disabled={uploading||saving||form.gallery.length>=30} busy={uploading} onFiles={uploadGallery} onRejected={setError}/>}</div>
          </div>
        </div>
        {activeBreedSection === "breed-media" && <AdminSortableGallery urls={form.gallery.map(item=>item.imageUrl)} as="article"
          className={styles.galleryList} rowClassName={styles.galleryRow} disabled={uploading||saving}
          onReorder={(from,to)=>setForm(current=>({...current,gallery:moveAdminGalleryItem(current.gallery,from,to)}))}
          renderRow={(index,handle)=>{const item=form.gallery[index];return <><img src={item.imageUrl} alt={item.alt||"Náhľad"} loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(item.imageUrl, [160, 320, 480])} sizes="(max-width: 680px) 44vw, 160px"/><div><label className="admin-field"><span>Alt text</span><input value={item.alt} onChange={(e)=>updateGallery(index,{alt:e.target.value})}/></label><label className="admin-field"><span>Popis</span><input value={item.caption} onChange={(e)=>updateGallery(index,{caption:e.target.value})}/></label><label className="admin-field"><span>Kredit / zdroj</span><input value={item.credit} onChange={(e)=>updateGallery(index,{credit:e.target.value})}/></label></div><div className={styles.galleryActions}>{handle}<AdminActionButton variant="neutral" onClick={()=>moveGallery(index,-1)} disabled={index===0}>↑</AdminActionButton><AdminActionButton variant="neutral" onClick={()=>moveGallery(index,1)} disabled={index===form.gallery.length-1}>↓</AdminActionButton><AdminActionButton variant="destructive" onClick={()=>change("gallery",form.gallery.filter((_,i)=>i!==index))}>Odstrániť</AdminActionButton></div></>;}}/>}

        <div className={styles.subsection}>
          <div className={styles.heading}><h3 className={styles.subheading}>Športy a aktivity</h3>
            <AdminActionButton variant="secondary" onClick={openNewSport}>+ Pridať šport</AdminActionButton></div>
        <div className={styles.sportsList}>
          {form.sports.map((sport,index)=><article className={styles.sportRow} key={`${sport.key}-${index}`}>
            <strong>{sport.label}</strong><span className={styles.sportRating}>{sport.rating===null?"Nehodnotené":`Vhodnosť ${sport.rating}/5`}</span>{sport.note ? <p>{sport.note}</p> : <span className={styles.sportEmpty}>Bez poznámky</span>}
            <div className={styles.sportActions}>
              <AdminActionButton variant="neutral" onClick={()=>moveSport(index,-1)} disabled={index===0} aria-label={`Posunúť ${sport.label} vyššie`}>↑</AdminActionButton>
              <AdminActionButton variant="neutral" onClick={()=>moveSport(index,1)} disabled={index===form.sports.length-1} aria-label={`Posunúť ${sport.label} nižšie`}>↓</AdminActionButton>
              <AdminActionButton variant="secondary" onClick={()=>openSport(index)}>Upraviť</AdminActionButton>
              <AdminActionButton variant="destructive" onClick={()=>removeSport(index)}>Odstrániť</AdminActionButton>
            </div>
          </article>)}
          {!form.sports.length&&<p>Bez redakčne priradených športov.</p>}
        </div>

        </div>
        <div className={styles.subsection}>
          <h3 className={styles.subheading}>Zdroje</h3>
          {form.sources.map((source,index)=><div className={styles.sourceRow} key={index}>
            <label className="admin-field"><span>Názov zdroja</span><input value={source.label} onChange={e=>updateSource(index,{label:e.target.value})}/></label>
            <label className="admin-field"><span>URL zdroja</span><input type="text" value={source.url} onChange={e=>updateSource(index,{url:e.target.value})}/></label>
            <AdminActionButton variant="destructive" onClick={()=>change("sources",form.sources.filter((_,i)=>i!==index))}>Odstrániť</AdminActionButton>
          </div>)}
          <AdminActionButton variant="secondary" onClick={()=>change("sources",[...form.sources,{...emptySource}])}>+ Pridať zdroj</AdminActionButton>
        </div>
      </div>
    </AdminEditorSection>

    <AdminEditorSection id="breed-settings" className={styles.sectionCard}>
      <div className="admin-form-card">
        <div className={styles.heading} data-admin-profile-heading><div><h2>09 · Publikovanie a SEO</h2><p>Stav profilu, URL, redakčná kontrola a metaúdaje.</p></div></div>
        <label className="admin-check"><input type="checkbox" checked={form.editorialComplete} onChange={e=>change("editorialComplete",e.target.checked)}/><span>Editorial complete – redakčne overený profil</span></label>
        <div className={styles.basicBottom}>
          <label className="admin-field"><span>URL profil / slug</span><input readOnly={Boolean(breed)} value={form.slug} onChange={e=>change("slug",slugify(e.target.value))}/></label>
          <div className="admin-field"><span>Psipedia ID</span><div className={styles.readonlyValue}>{breed?.id??"Pridelí sa po uložení"}</div></div>
        </div>
        <div className={styles.seoFields}>
          <label className="admin-field"><span>SEO titulok</span><input value={form.seo.title??""} onChange={e=>change("seo",{...form.seo,title:e.target.value})}/></label>
          <label className="admin-field"><span>Meta popis</span><textarea rows={3} value={form.seo.description??""} onChange={e=>change("seo",{...form.seo,description:e.target.value})}/></label>
        </div>
        <AdminHelpText>{form.status === "published"
          ? "Tlačidlo Uložiť zmeny uloží upravené údaje publikovaného profilu. Import z Notionu a stiahnutie z publikovania nájdeš v ponuke Ďalšie akcie."
          : "Uložiť koncept ponechá profil nezverejnený. Publikovať profil uloží zmeny a nastaví jeho verejný stav. Import z Notionu je v ponuke Ďalšie akcie."}</AdminHelpText>
      </div>
    </AdminEditorSection>

    <AdminEditorSectionPager sections={editorNavigation} index={editorNavigation.findIndex(item => item.id === activeBreedSection)} onNavigate={chooseBreedSection}
        ariaLabel="Prechod medzi sekciami plemena" ready={hydrated} />


    <AdminDrawer
      open={sportDraft!==null}
      title={sportDraft?.index===null?"Pridať šport":"Upraviť šport"}
      description="Vyber šport a ohodnoť vhodnosť od 1 (málo vhodný) po 5 (veľmi vhodný). Prípadne pridaj poznámku."
      onClose={()=>{setSportDraft(null);setSportError("");}}
      footer={<div className={styles.drawerFooter}><AdminActionButton variant="neutral" onClick={()=>{setSportDraft(null);setSportError("");}}>Zrušiť</AdminActionButton><AdminActionButton variant="primary" data-admin-autofocus="true" onClick={saveSport}>Uložiť šport</AdminActionButton></div>}
    >
      {sportDraft&&<div className={styles.drawerFields}>
        <label className="admin-field"><span>Šport</span><select value={sportDraft.key} onChange={(e)=>{const selected=sportOptions.find(([key])=>key===e.target.value);setSportDraft((current)=>current?{...current,key:e.target.value,label:selected?.[1]??current.label}:current);}} disabled={sportDraft.index!==null}><option value="">Vyber šport</option>{sportDraft.key&&!sportOptions.some(([key])=>key===sportDraft.key)&&<option value={sportDraft.key}>{sportDraft.label}</option>}{sportOptions.map(([key,label])=><option value={key} key={key} disabled={form.sports.some((item,index)=>item.key===key&&index!==sportDraft.index)}>{label}</option>)}</select></label>
        <label className="admin-field"><span>Názov</span><input value={sportDraft.label} onChange={(e)=>setSportDraft((current)=>current?{...current,label:e.target.value}:current)}/></label>
        <label className="admin-field"><span>Vhodnosť 1–5</span><input type="number" min="1" max="5" value={sportDraft.rating??""} placeholder="Nehodnotené" onChange={(e)=>setSportDraft((current)=>current?{...current,rating:e.target.value===""?null:Number(e.target.value)}:current)}/></label>
        <label className="admin-field"><span>Krátka poznámka</span><textarea rows={4} value={sportDraft.note} onChange={(e)=>setSportDraft((current)=>current?{...current,note:e.target.value}:current)}/></label>
        {sportError&&<p className={styles.validation} role="alert">{sportError}</p>}
      </div>}
    </AdminDrawer>
    </form>
    </EditorWorkspace>
  </>;
}
