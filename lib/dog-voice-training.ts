// Fixed categories only. Old submissions do not identify their release.
export const trainingQuery = `
WITH observations AS (
 SELECT CASE WHEN json_extract(payload_json,'$.release')='AV8' THEN 'AV8' WHEN json_extract(payload_json,'$.release')='AV7' THEN 'AV7' WHEN json_extract(payload_json,'$.release')='AV6' THEN 'AV6' ELSE 'legacy' END AS edition,
 json_extract(payload_json,'$.profile.rating') AS rating,
 json_extract(payload_json,'$.profile.correctedContext') AS correction,
 CASE WHEN json_array_length(payload_json,'$.events')=1 THEN json_extract(payload_json,'$.events[0].vocal')
      WHEN json_array_length(payload_json,'$.events')>1 THEN 'series' ELSE 'silent' END AS sound
 FROM dog_voice_feedback WHERE json_valid(payload_json)
)
SELECT edition, sound, correction, rating, COUNT(*) AS n FROM observations
GROUP BY edition, sound, correction, rating`;
type Row={edition:string;sound:string;correction:string|null;rating:string|null;n:number};
const soundNames:Record<string,string>={bark:"Štekot",whimper:"Kňučanie",growl:"Vrčanie",howl:"Vytie",yip:"Krátky prejav",dog:"Psí zvuk",series:"Viac prejavov",silent:"Bez zvuku"};
const contexts:Record<string,string>={play:"hra",alert:"upozornenie",attention:"pozornosť",distance:"odstup",alone:"samota"};
export function trainingStats(rows:Row[]){
  return ["AV8","AV7","AV6","legacy"].map(edition=>{
    const data=rows.filter(r=>r.edition===edition);
    const count=(label:string)=>data.reduce((s,r)=>s+(r.rating===label?r.n:0),0);
    const fits=count("fits"), partial=count("partial"), wrong=count("wrong");
    const rated=fits+partial+wrong;
    const mistakes=new Map<string,number>();
    for(const r of data){
      if(r.rating!=="wrong" && r.rating!=="partial")continue;
      const sound=Object.hasOwn(soundNames,r.sound)?soundNames[r.sound]:"Neurčené";
      const correction=r.correction && Object.hasOwn(contexts,r.correction)?contexts[r.correction]:"bez opravy";
      const key=sound+" · "+correction;
      mistakes.set(key,(mistakes.get(key)??0)+r.n);
    }
    return {edition:edition==="legacy"?"Staršie bez verzie":edition,fits,partial,wrong,rated,
      share:rated?Math.round(fits*100/rated):null,issues:[...mistakes].sort((a,b)=>b[1]-a[1]).slice(0,5)};
  });
}
export type TrainingRow=Row;
