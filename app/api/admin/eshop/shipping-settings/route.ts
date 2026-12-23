import {getAdminApiUser,requireAdminMutation,unauthorizedAdminResponse} from "@/lib/admin-auth";
import {applyShopShippingMutation} from "@/lib/private-shop-shipping";
import {readShopShippingSettings,saveShopShippingSettings,shopShippingDatabase,ShopShippingConflict} from "@/lib/shop-shipping-settings-store";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const LIMIT=25_000;
async function readBounded(request:Request):Promise<string|null>{
  const length=request.headers.get("content-length");
  if(length!==null&&Number(length)>LIMIT)return null;
  if(!request.body)return "";
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let body="",size=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)return body+decoder.decode();
      size+=value.byteLength;
      if(size>LIMIT){void reader.cancel().catch(()=>{});return null;}
      body+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
}
export async function GET(){
  if(!await getAdminApiUser())return unauthorizedAdminResponse();
  try{return json(await readShopShippingSettings());}
  catch{return json({error:"Nastavenia dopravy sa nepodarilo načítať."},503);}
}
export async function PUT(request:Request){
  const auth=await requireAdminMutation(request,{strictProvenance:true});
  if(auth.response||!auth.user)return auth.response??unauthorizedAdminResponse();
  try {
    const raw=await readBounded(request);
    if(raw===null)return json({error:"Úprava dopravy je príliš veľká."},413);
    let body;
    try{body=JSON.parse(raw);}
    catch{return json({error:"Neplatná úprava dopravy."},400);}
    const db=shopShippingDatabase(),current=await readShopShippingSettings(db);
    if(body?.revision!==current.revision)return json({error:"Nastavenia dopravy sa zmenili. Obnov stránku."},409);
    let next;
    try{next=applyShopShippingMutation(current,body);}
    catch(e){return json({error:e instanceof Error?e.message:"Neplatná úprava dopravy."},400);}
    return json(await saveShopShippingSettings(db,current.revision,next,auth.user.email));
  }catch(e){
    if(e instanceof ShopShippingConflict)return json({error:e.message},409);
    return json({error:"Nastavenia dopravy sa nepodarilo uložiť. Obnov stránku."},503);
  }
}
