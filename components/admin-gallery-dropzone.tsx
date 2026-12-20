"use client";
import { AdminMediaPicker } from "@/components/admin-media-picker";
import type { AdminLibraryImage } from "@/lib/admin-media-selection";
import {useDropzone} from "react-dropzone";
import styles from "./admin-gallery-dropzone.module.css";

/** Shared dropzone for canonical galleries, independent of their media metadata format. */
export function AdminGalleryDropzone({label,onFiles,onLibraryFiles,disabled=false,busy=false,maxFiles,multiple=true,onRejected}:{
  label:string;
  onFiles:(files:File[])=>void|Promise<void>;
  onLibraryFiles?:(files:AdminLibraryImage[])=>void|Promise<void>;
  disabled?:boolean;
  busy?:boolean;
  maxFiles?:number;
  multiple?:boolean;
  onRejected?:(message:string)=>void;
}) {
  const {getRootProps,getInputProps,isDragActive,open}=useDropzone({
    noClick:true,
    noKeyboard:true,
    // Extension hints also surface files whose picker supplied a generic MIME.
    // The uploader still checks the actual bytes before any network request.
    accept:{"image/jpeg":[".jpg",".jpeg"],"image/png":[".png"],"image/webp":[".webp"],"image/avif":[".avif"]},
    multiple,
    disabled:disabled||busy,
    maxFiles,
    noDragEventsBubbling:true,
    onDrop:(files,rejections)=>{
      if(rejections.length){
        onRejected?.("Nepodporovaný súbor alebo príliš veľa fotografií. Použi JPG, PNG, WebP alebo AVIF.");
      }
      if(files.length)void onFiles(multiple?files:files.slice(0,1));
    },
  });
  // The visually hidden file input is a sibling, not a nested interactive
  // descendant of role=button; axe and screen readers need both labeled.
  const locked=disabled||busy;
  return <>
    <div {...getRootProps({
      className:"admin-upload-button "+styles.dropzone,
      role:"button",
      tabIndex:locked?-1:0,
      "aria-label":label,
      "aria-disabled":locked,
      onClick:()=>{if(!locked)open();},
      onKeyDown:event=>{
        if(locked)return;
        if(event.key==="Enter"||event.key===" "){
          event.preventDefault();
          open();
        }
      },
    })}>
      {busy?"Nahrávam…":isDragActive?"Pusti fotografiu sem":label}
    </div>
    <input {...getInputProps({"aria-label":label+" – súborový vstup"})}/>
    {onLibraryFiles&&<AdminMediaPicker disabled={locked} limit={multiple?(maxFiles??30):1} onSelect={onLibraryFiles}/> }
  </>;
}
