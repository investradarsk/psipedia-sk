/** Select assignments from the domain writer's own normalized values.
 * No field validation or persistence lives here; full and sparse editor saves
 * use the same assignments. Optional SEO paths preserve other JSON members. */
export type AdminProfileWriteScope = {
  columns: readonly string[];
  seoKeys?: readonly string[];
};
export function adminProfileAssignments(
  columns:readonly string[],values:readonly unknown[],
  scope?:AdminProfileWriteScope,derived:readonly string[]=[],
){
  if(columns.length!==values.length)throw Error("ADMIN_WRITE_COLUMN_VALUE_MISMATCH");
  const selected=scope?new Set([...scope.columns,...derived,"updated_at","updated_by"]):null;
  if(selected)for(const column of selected){
    // Some agendas do not have a public updated_by column.
    if(column==="updated_by"&&!columns.includes(column))continue;
    if(!columns.includes(column))throw Error("ADMIN_WRITE_UNKNOWN_COLUMN:"+column);
  }
  const sql:string[]=[],args:unknown[]=[];
  for(const [index,column] of columns.entries()){
    if(selected&&!selected.has(column))continue;
    if(!/^[a-z_][a-z0-9_]*$/.test(column))throw Error("ADMIN_WRITE_COLUMN_INVALID");
    if(column==="seo_json"&&scope?.seoKeys?.length){
      const seo=JSON.parse(String(values[index])) as Record<string,unknown>;
      let expr="COALESCE(seo_json,'{}')";
      for(const key of new Set(scope.seoKeys)){
        if(!/^[A-Za-z0-9_]+$/.test(key)||!Object.hasOwn(seo,key))throw Error("ADMIN_WRITE_SEO_KEY_INVALID");
        expr="json_set("+expr+",?,json(?))";args.push("$."+key,JSON.stringify(seo[key]));
      }
      sql.push(column+"="+expr);
    }else{
      sql.push(column+" = ?");args.push(values[index]);
    }
  }
  return {sql:sql.join(", "),args};
}
