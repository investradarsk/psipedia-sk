"use client";
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { createLazyMockupQueue, type LazyMockupEntry, type LazyMockupResponse } from "@/lib/shop-lazy-mockups";
type LazyMockups = {enabled:boolean; entries:Record<string,LazyMockupEntry>; request:(id:string)=>void};
export const PrivateShopMockups = createContext<LazyMockups|null>(null);

export function usePrivateShopMockups(enabled:boolean): LazyMockups {
  const [entries,setEntries]=useState<Record<string,LazyMockupEntry>>({});
  const queue=useRef<ReturnType<typeof createLazyMockupQueue>|null>(null);
  useEffect(()=>{
    if(!enabled)return;
    const current=createLazyMockupQueue(async(id):Promise<LazyMockupResponse>=>{
      const response=await fetch("/api/admin/eshop/printify-mockups/"+encodeURIComponent(id),{
        method:"GET",cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(15_000),
      });
      if(response.status===429)return {status:"rate_limited"};
      if(response.status===404)return {status:"not_found"};
      if(response.status===401||response.status===403)return {status:"unauthorized"};
      if(!response.ok)return {status:"unavailable"};
      const body=await response.json();
      return body?.status==="connected"&&Array.isArray(body.images)?body:{status:"unavailable"};
    },(id,entry)=>setEntries(previous=>({...previous,[id]:entry})));
    queue.current=current;
    return ()=>{current.close();if(queue.current===current)queue.current=null;};
  },[enabled]);
  const request=useCallback((id:string)=>{queue.current?.request(id);},[]);
  return {enabled,entries,request};
}
