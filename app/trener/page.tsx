import { Workspace } from "@/components/trainer/workspace";
import { published, trainerAvailable } from "@/lib/trainer/server";
import { listPublishedCanonicalBreedIndex } from "@/lib/breed-store";
import { breedProfileHref } from "@/lib/breed-canonical";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const available = await trainerAvailable();
  return {
  title: "Interaktívny tréner psa | Plán na mieru",
  description:
    "Vytvor plán pre svojho psa, zaznamenávaj pokusy a prispôsob ďalšie cvičenia jeho tempu.",
  alternates: { canonical: "/trener" },
  ...(available ? {} : { robots: { index: false, follow: true } }),
  };
}
export default async function TrainerPage() {
  const [items, breeds] = await Promise.all([
    published(),
    listPublishedCanonicalBreedIndex().catch(() => []),
  ]);
  return (
    <main id="obsah">
      <Workspace
        items={items}
        breeds={breeds.map((b) => ({
          name: b.name,
          href: breedProfileHref(b.slug, b.fciGroup ?? undefined),
        }))}
      />
    </main>
  );
}
