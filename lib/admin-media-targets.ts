export type TransferRole="cover"|"gallery"|"og"|"logo"|"facebook"|"graphic";
export const mediaTargets={
  directory:{label:"Adresár služieb",prefix:"/admin/adresar/",roles:["cover","gallery"]},
  breeds:{label:"Plemená",prefix:"/admin/plemena/",roles:["cover","gallery"]},
  events:{label:"Podujatia",prefix:"/admin/podujatia/",roles:["cover"]},
  adoptions:{label:"Adopcie",prefix:"/admin/adopcie/",roles:["cover","gallery"]},
  "lost-found":{label:"Stratené a nájdené psy",prefix:"/admin/stratene-najdene/",roles:["cover","gallery"]},
  organizations:{label:"Organizácie",prefix:"/admin/organizacie/",roles:["cover"]},
  help:{label:"Ostatná pomoc",prefix:"/admin/pomoc/",roles:["cover"]},
  eshops:{label:"E-shopy",prefix:"/admin/recenzie/eshopy/",roles:["logo"]},
  articles:{label:"Články",prefix:"/admin/clanky/",roles:["cover","og"]},
} as const;
export type MediaTarget=keyof typeof mediaTargets;
export const roleLabel:Record<TransferRole,string>={cover:"Titulná / hlavná fotografia",gallery:"Pridať do galérie",og:"OG obrázok",logo:"Logo",facebook:"Facebook príspevok",graphic:"Facebook grafický editor"};
export function isMediaTarget(value:unknown):value is MediaTarget{return typeof value==="string"&&Object.hasOwn(mediaTargets,value);}
export function rolesForTarget(target:MediaTarget,category="",count=1):TransferRole[]{
  const roles:readonly TransferRole[]=mediaTargets[target].roles;
  return roles.filter(role=>(count===1||role==="gallery")&&(role!=="gallery"||target!=="directory"||category==="chovatelske-stanice"));
}
export function validTransferDestination(path:string,role:TransferRole){
  if(typeof path!=="string")return false;
  if(role==="facebook"||role==="graphic")return path==="/admin/facebook-obrazky";
  return Object.values(mediaTargets).some(target=>{
    const roles:readonly string[]=target.roles;
    return roles.includes(role)&&path.startsWith(target.prefix)&&/^[1-9]\d*$/.test(path.slice(target.prefix.length));
  });
}
