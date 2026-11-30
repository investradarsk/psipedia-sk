/** Monotonic revision for ordinary local Admin edits. */
export function nextAdminEditRevision(previous:string,now=new Date()) {
  const old=Date.parse(previous);
  return new Date(Math.max(now.getTime(),Number.isFinite(old)?old+1:0)).toISOString();
}
