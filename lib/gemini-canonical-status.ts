/** Display the actual canonical lifecycle, never a remote review state. */
const labels: Record<string,string> = {
  DRAFT:"Koncept",PUBLISHED:"Publikovaný",ARCHIVED:"Archivovaný",
  ACTIVE:"Aktívny",RESERVED:"Rezervovaný",ADOPTED:"Adoptovaný",
  PENDING:"Čaká na schválenie",RESOLVED:"Vyriešený",EXPIRED:"Expirovaný",REJECTED:"Odmietnutý",
};
export function canonicalGeminiStatusLabel(status:string) { return labels[status] ?? status; }
