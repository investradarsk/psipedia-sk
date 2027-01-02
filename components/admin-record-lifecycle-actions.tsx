"use client";

import { useEffect, useState } from "react";
import { AdminActionButton, AdminModalDialog } from "@/components/admin-interaction-system";
import {formatArticleLocalDateTime,parseArticleLocalDateTime} from "@/lib/article-schedule-time";
import type { RecordKind } from "@/lib/admin-record-lifecycle";

type Publication={request:{requestedDate:string;token:string}|null;schedule:{scheduledAt:string;status:string}|null};
type Preview={
  notionPublication?:Publication|null;
  notionRetryAvailable?:boolean;
  id:number; name:string; slug:string; category:string; status:string; published:boolean;
  notionLinked:boolean; notionPages:number; removalState:string|null; removalError:string|null;
  publicationSync?:string|null;publicationError?:string|null;
};
type RemovalResult={state:string;notionTrash:string;errorCode?:string;media?:{removed:number;preserved:number}};
const publicStates=new Set(["published","scheduled","PUBLISHED","ACTIVE","RESERVED","RESOLVED","EXPIRED"]);
function errorText(value:string) {
  const messages:Record<string,string>={
    NOTION_UNAVAILABLE:"Notion sa nepodarilo kontaktovať. Profil je skrytý a odstránenie čaká na opakovanie.",
    NOTION_IDENTITY_OR_SOURCE_MISMATCH:"Identita Notion stránky alebo jej databáza nesúhlasí s profilom. Nesmie sa vymazať iná stránka.",
    NOTION_TRASH_NOT_CONFIRMED:"Notion nepotvrdil presunutie stránky do koša. Odstránenie zostáva nedokončené.",
    NOTION_PUBLICATION_NOT_CONFIRMED:"Notion nepotvrdil zmenu publikovania.",
    D1_DELETE_PENDING:"Dokončenie odstránenia v Psipedii čaká na opakovanie.",
    D1_DELETE_BLOCKED_BY_REFERENCES:"Záznam má ešte aktívne recenzie alebo partnerské väzby. Tie systém bez overenia nemaže. Záznam zostáva skrytý.",
    LOCAL_ONLY_CONFIRMATION_REQUIRED:"Záznam nie je overene prepojený s Notionom. Potvrď odstránenie iba z Psipedie.",
    RECORD_CONFIRMATION_MISMATCH:"Údaje profilu sa od otvorenia potvrdenia zmenili. Zatvor okno a skontroluj jeho aktuálnu podobu.",
    NOTION_MAPPING_AMBIGUOUS:"Notion má protichodné prepojenia na tento záznam. Odstránenie bolo bezpečne zastavené.",
    NOTION_ARTICLE_FIRST_COPY_PENDING:"Prvé prepojenie článku s Notionom ešte nie je potvrdené. Odstránenie sa nezačalo, kým systém spoľahlivo neoverí správnu stránku.",
    NOTION_MAPPING_INVALID:"Prepojená Notion stránka má neplatné ID. Odstránenie bolo zastavené pred zmenou údajov.",
    NOTION_DATA_SOURCE_UNCONFIGURED:"Nie je nakonfigurovaná overiteľná databáza Notion. Odstránenie sa nezačalo.",
    LIFECYCLE_ESHOPS_SCHEMA_REQUIRED:"Odstránenie e-shopov vyžaduje schválené rozšírenie existujúcej D1 evidencie.",
    LIFECYCLE_MIGRATION_0164_REQUIRED:"Pred použitím je potrebné spustiť D1 migráciu 0164.",
  };
  return messages[value]??"Operácia sa nepodarila. Skontroluj stav a prípadne ju zopakuj ("+value+").";
}
/** The only confirmation UI for canonical unpublish + permanent removal. */
export function AdminRecordLifecycleActions({
  kind,recordId,status,disabled=false,onUnpublished,returnHref,
}:{
  kind:RecordKind;recordId:number;status:string;disabled?:boolean;
  onUnpublished?:(status:string,updatedAt?:string)=>void;returnHref:string;
}) {
  const [preview,setPreview]=useState<Preview|null>(null);
  const [mode,setMode]=useState<"unpublish"|"delete"|"retry"|null>(null);
  const [retryAvailable,setRetryAvailable]=useState(false);
  const [pending,setPending]=useState(false);
  const [editedDate,setEditedDate]=useState<{token:string;value:string}|null>(null);
  const proposal=preview?.notionPublication?.request;
  const originalDate=proposal?.requestedDate??"";
  const publicationDate=editedDate&&editedDate.token===proposal?.token?editedDate.value:originalDate.includes("T")?formatArticleLocalDateTime(originalDate):originalDate;
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const endpoint="/api/admin/record-lifecycle/"+encodeURIComponent(kind)+"/"+recordId;
  const visible=preview?preview.published:publicStates.has(status);
  const draftStatus=kind==="adoptions"||kind==="lost-found"||kind==="organizations"?"DRAFT":"draft";
  const deleteLabel=kind==="directory"?"Vymazať profil":"Natrvalo odstrániť";
  useEffect(()=>{
    let live=true;
    fetch(endpoint,{cache:"no-store"}).then(async response=>{
      const value=await response.json() as Preview & {error?:string};
      if(!live)return;
      setRetryAvailable(value.notionRetryAvailable===true);
      if(!response.ok) {
        if(value.error==="LIFECYCLE_MIGRATION_0164_REQUIRED")setError(errorText(value.error));
        return;
      }
      setPreview(value);
      if(value.removalState&&value.removalState!=="COMPLETE"){
        setMessage("Odstránenie zostáva nedokončené. Záznam je bezpečne skrytý.");
        setError(errorText(value.removalError??(kind==="articles"?"NOTION_UNAVAILABLE":"D1_DELETE_PENDING")));
      }else if(kind==="articles"&&value.publicationSync==="PENDING"){
        setMessage("Záznam je v Admine stiahnutý, Notion stále čaká na potvrdenie.");
        setError(errorText(value.publicationError??"NOTION_UNAVAILABLE"));
      }
    }).catch(()=>{});
    return ()=>{live=false;};
  },[endpoint,status,kind]);

  async function open(next:"unpublish"|"delete") {
    if(pending)return;
    setError("");setMessage("");
    setPending(true);
    try{
      const response=await fetch(next==="delete"?endpoint+"?purpose=delete":endpoint,{cache:"no-store"});
      const data=await response.json() as Preview & {error?:string};
      if(!response.ok)throw Error(data.error??"PREFLIGHT_FAILED");
      setPreview(data);setMode(next);
    }catch(e){setError(errorText(e instanceof Error?e.message:"PREFLIGHT_FAILED"));}
    finally{setPending(false);}
  }
  async function confirm() {
    if(!mode||pending)return;
    if(mode==="retry"){await retryNotion();return;}
    if(!preview)return;
    const currentMode=mode;
    setPending(true);setError("");
    try{
      const response=await fetch(endpoint,{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify(currentMode==="delete"
          ?{action:"delete",confirmed:true,localOnly:!preview.notionLinked,
            expectedSlug:preview.slug,expectedName:preview.name,expectedCategory:preview.category}
          :{action:"unpublish"}),
      });
      const data=await response.json() as RemovalResult & {error?:string;notionSync?:string;errorCode?:string;updatedAt?:string};
      if(!response.ok && response.status!==202)throw Error(data.error??"LIFECYCLE_REQUEST_FAILED");
      setMode(null);
      if(currentMode==="unpublish"){
        setPreview(current=>current?{...current,published:false,status:draftStatus,publicationSync:data.notionSync??(kind==="articles"?"PENDING":"NOT_APPLICABLE"),publicationError:data.errorCode??null}:current);
        onUnpublished?.(draftStatus,data.updatedAt);
        setMessage(data.notionSync==="PENDING"
          ?"Záznam je stiahnutý z webu. Prenos publikačného stavu do Notionu čaká na opravu."
          :"Záznam je stiahnutý z webu. Údaje a obrázky zostali zachované.");
        if(data.errorCode)setError(errorText(data.errorCode));
      }else if(data.state==="COMPLETE"){
        // Do not leave the deleted record open in the editor after D1 confirms it.
        window.location.assign(returnHref);
      }else if(["PENDING_NOTION","ERROR_NOTION","READY_LOCAL"].includes(data.state)){
        // Backend has persisted the tombstone and hidden the canonical record.
        // The admin list excludes it while Notion/D1 finalization is pending.
        window.location.assign(returnHref);
      }else{
        throw Error("RECORD_DELETE_NOT_ACKNOWLEDGED");
      }
    }catch(e){setError(errorText(e instanceof Error?e.message:"LIFECYCLE_REQUEST_FAILED"));}
    finally{setPending(false);}
  }
  async function retryNotion(){
    if(pending)return;
    setPending(true);setError("");setMessage("");
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"retry-notion-profile"})});
      const result=await response.json() as {queued?:boolean;error?:string};
      if(!response.ok||!result.queued)throw Error(result.error??"V4_RETRY_FAILED");
      setMode(null);
      setMessage("Prenos bol zaradený do fronty. Použijú sa aktuálne uložené údaje.");
    }catch(e){setError(errorText(e instanceof Error?e.message:"V4_RETRY_FAILED"));}finally{setPending(false);}
  }
  async function decidePublication(approve:boolean){
    if(!proposal||pending)return;
    const [day,time]=publicationDate.split("T");
    const scheduledAt=approve?parseArticleLocalDateTime(day,time??""):null;
    if(approve&&!scheduledAt){setError("Vyberte platný dátum a čas publikovania.");return;}
    setPending(true);setError("");
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:approve?"approve-notion-publication":"reject-notion-publication",token:proposal.token,scheduledAt})});
      const result=await response.json() as {notionPublication?:Publication;error?:string};
      if(!response.ok)throw Error(result.error??"V4_PUBLICATION_DECISION_FAILED");
      setPreview(current=>current?{...current,notionPublication:result.notionPublication}:current);
      setMessage(approve?"Termín publikovania schválený.":"Návrh publikovania zamietnutý.");
    }catch(e){setError(errorText(e instanceof Error?e.message:"V4_PUBLICATION_DECISION_FAILED"));}finally{setPending(false);}
  }
  return <div className="admin-record-lifecycle-actions" style={{display:"grid",gap:8,justifyItems:"start"}}>
    {proposal&&<div role="status" style={{display:"grid",gap:8}}>
      <strong>Notion navrhuje publikovanie: {proposal.requestedDate}</strong>
      <label>Schváliť alebo upraviť termín <input type="datetime-local" value={publicationDate} onChange={event=>setEditedDate({token:proposal.token,value:event.target.value})} disabled={disabled||pending}/></label>
      <div style={{display:"flex",gap:8}}><AdminActionButton type="button" variant="primary" disabled={disabled||pending} onClick={()=>void decidePublication(true)}>Schváliť termín</AdminActionButton><AdminActionButton type="button" variant="secondary" disabled={disabled||pending} onClick={()=>void decidePublication(false)}>Zamietnuť návrh</AdminActionButton></div>
    </div>}
    {preview?.notionPublication?.schedule&&<p role="status">Schválený termín: {new Date(preview.notionPublication.schedule.scheduledAt).toLocaleString("sk-SK")} ({preview.notionPublication.schedule.status})</p>}
    <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
      {visible&&<AdminActionButton type="button" variant="secondary" disabled={disabled||pending}
        onClick={()=>void open("unpublish")}>Stiahnuť z webu</AdminActionButton>}
      {retryAvailable&&<AdminActionButton type="button" variant="secondary" disabled={disabled||pending} onClick={()=>{setError("");setMessage("");setMode("retry");}}>Zopakovať prenos do Notionu</AdminActionButton>}
      {kind==="articles"&&preview?.publicationSync==="PENDING"&&<AdminActionButton type="button" variant="secondary" disabled={disabled||pending}
        onClick={()=>void open("unpublish")}>Zopakovať prenos do Notionu</AdminActionButton>}
      <AdminActionButton type="button" variant="destructive" disabled={disabled||pending}
        onClick={()=>void open("delete")}>{preview?.removalState&&preview.removalState!=="COMPLETE"?"Zopakovať odstránenie":deleteLabel}</AdminActionButton>
    </div>
    {message&&<p role="status" className="admin-message">{message}</p>}
    {error&&<p role="alert" className="admin-message admin-message--error">{error}</p>}
    <AdminModalDialog
      open={mode!==null} title={mode==="retry"?"Zopakovať prenos do Notionu?":mode==="delete"?"Vymazať tento záznam?":"Stiahnuť z webu?"}
      description={mode==="retry"?"Prenesú sa aktuálne uložené údaje z Adminu do Notionu.":mode==="delete"?"Operácia je nevratná v Admine.":"Zmení sa iba publikačný stav, nie údaje formulára."}
      onClose={()=>{if(!pending)setMode(null);}}
      footer={<>
        <AdminActionButton type="button" variant="neutral" disabled={pending}
          onClick={()=>setMode(null)}>Zrušiť</AdminActionButton>
        <AdminActionButton type="button" variant={mode==="delete"?"destructive":"primary"}
          disabled={pending}
          onClick={()=>void confirm()}>
          {pending?"Spracúvam…":mode==="retry"?"Zaradiť prenos":mode==="delete"?"Potvrdiť odstránenie":"Potvrdiť stiahnutie"}
        </AdminActionButton>
      </>}
    >
      {mode==="retry"?<p>Neuložené zmeny formulára sa neprenesú. Existujúca fronta použije najnovšie uložené údaje.</p>:preview&&<div style={{display:"grid",gap:10}}>
        <p><strong>{preview.name}</strong></p>
        <p>Kategória: <strong>{preview.category}</strong> · Psipedia ID: <strong>{preview.id}</strong></p>
        {mode==="unpublish"
          ? <p>Záznam zostane v Admine ako koncept a bude možné ho znova publikovať.
              Neuložené úpravy formulára táto akcia neodosiela.</p>
          : <>
              <p>Záznam bude odstránený z Adminu, verejného webu a príslušných D1 údajov.
                Túto operáciu nemožno bežne vrátiť späť v Admine.</p>
              {preview.notionLinked
                ?<p>Prepojené stránky ({preview.notionPages}) sa po overení presunú do koša Notion. Notion ich podľa vlastných pravidiel definitívne odstráni neskôr.</p>
                :<p>Profil nemá overené prepojenie s Notionom. Odstráni sa iba z Psipedie; nijaká Notion stránka sa nebude hádať podľa názvu.</p>}
              <p>Po potvrdení záznam zmizne z aktívneho Adminu. Ak dokončenie odstránenia zlyhá, zostane skrytý a chyba sa zaznamená.</p>
              {preview.removalState&&preview.removalState!=="COMPLETE"&&
                <p role="status">Predchádzajúci pokus: {preview.removalState}. Opakovanie používa tú istú evidenciu.</p>}
            </>}
      </div>}
    </AdminModalDialog>
  </div>;
}
