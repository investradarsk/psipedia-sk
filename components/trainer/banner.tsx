import Link from "next/link";
import { trainerAvailable } from "@/lib/trainer/server";
import s from "./trainer.module.css";
export async function TrainerBanner() {
  if (!(await trainerAvailable())) return null;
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
