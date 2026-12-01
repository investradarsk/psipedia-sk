"use client";
import type { AdminImageInput } from "@/lib/admin-media-selection";
import {AdminGalleryDropzone} from "@/components/admin-gallery-dropzone";
import { AdminEditorToolFrame } from "@/components/admin-editor-tool-frame";
export function AdminSingleImageUpload({label,onFile,disabled=false,busy=false,onRejected}:{
  label:string;onFile:(file:AdminImageInput)=>void|Promise<void>;disabled?:boolean;busy?:boolean;
  onRejected?:(message:string)=>void;
}){
  return <AdminEditorToolFrame kind="image"><AdminGalleryDropzone label={label} multiple={false}
    disabled={disabled} busy={busy} onRejected={onRejected}
    onLibraryFiles={files=>{const file=files[0];if(file)return onFile(file);}}
    onFiles={files=>{const file=files[0];if(file)void onFile(file);}}/></AdminEditorToolFrame>;
}
