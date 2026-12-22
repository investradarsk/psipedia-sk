import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { getComparisonAdminStatus } from "@/lib/product-comparison-store";
import { ComparisonImportForm } from "@/components/admin-comparison-import-form";
export const dynamic="force-dynamic";

export default async function AdminComparisonPage(){
  const user=await requireAdminPageUser("/admin/recenzie/porovnanie-cien");
  const status=await getComparisonAdminStatus();
  return <AdminShell user={user} eyebrow="Recenzie a testy" title="Porovnanie cien – zdrojové feedy" description="Import schválených produktových XML exportov Dognet. Bez vymyslených cien a nepresných zhôd." actions={<Link href="/admin/recenzie" className="admin-secondary-action">Späť na recenzie</Link>}>
    <p>Verejná funkcia: {status.publicEnabled?"povolená konfiguráciou (iba pri reálnych aktuálnych zhodách)":"vypnutá konfiguráciou"}. Údaje staršie ako 24 hodín sa nezobrazujú.</p>
    {!status.storageAvailable&&<p role="alert">Privátne úložisko nie je dostupné.</p>}
    {!status.sources.length?<p>Nie je schválený žiadny zdroj. Najprv potrebujeme aktívnu kampaň, prístup k XML feedu a potvrdenie, že podmienky povoľujú porovnávanie cien a odkazy na produkt.</p>:<>
      <section aria-label="Stav schválených zdrojov">
        <h2>Schválené zdroje</h2>
        <ul>{status.sources.map(s=><li key={s.id}><strong>{s.name}</strong> · {s.format} · {s.fetchedAt?`${s.offers} aktuálnych položiek, export ${new Intl.DateTimeFormat("sk-SK",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Bratislava"}).format(new Date(s.fetchedAt))}`:"bez platného aktuálneho importu"}</li>)}</ul>
      </section>
      {status.storageAvailable&&<ComparisonImportForm sources={status.sources.map(({id,name,format})=>({id,name,format}))}/>}
    </>}
  </AdminShell>;
}
