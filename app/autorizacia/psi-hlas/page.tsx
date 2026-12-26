import { DogVoiceBody } from "@/components/dog-voice-body";
import { env } from "cloudflare:workers";
import { readCanonicalBreedOptions } from "@/lib/breed-options";
import type { Metadata } from "next";
import { AdminDogVoiceLab } from "@/components/admin-dog-voice-lab";
import styles from "@/components/admin-dog-voice-lab.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Psí hlas – beta",
  description: "Experimentálna analýza zvukov psa priamo v prehliadači.",
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    googleBot: { index: false, follow: false },
  },
  referrer: "no-referrer",
};

export default async function DogVoiceBetaPage() {
  const { options } = await readCanonicalBreedOptions((env as unknown as { DB?: D1Database }).DB);
  return (
    <main className={styles.publicPage}>
      <h1 className={styles.publicTitle}>Psí hlas</h1>
      <p className={styles.publicIntro}>
        Pri niektorých videách môže spracovanie zvuku trvať dĺžku vybraného úseku. Počas analýzy
        nechajte stránku otvorenú.
      </p>
      <p className={styles.publicIntro}><a href="#body-lab-title">Prejsť na analýzu reči tela (fotka alebo video) ↓</a></p>
      <AdminDogVoiceLab publicBeta breeds={options} />
      <DogVoiceBody />
    </main>
  );
}
