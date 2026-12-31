import Link from "next/link";
import s from "./trainer.module.css";
export function TrainerBanner() {
  return (
    <section className={s.banner} aria-label="Interaktívny tréner psa">
      <small>Psipedia • 7, 14 alebo 30 dní</small>
      <h2>Tréningový plán na mieru pre vášho psa</h2>
      <Link href="/trener#nastavenie" prefetch={false}>
        Vytvoriť tréningový plán
      </Link>
    </section>
  );
}
