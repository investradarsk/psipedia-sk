import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { published } from "@/lib/trainer/server";
import { Guide } from "@/components/trainer/guide";
import s from "@/components/trainer/trainer.module.css";
type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";
const lookup = cache(async (slug: string) => (await published(slug))[0]);
export async function generateMetadata({ params }: Props) {
  const p = await lookup((await params).slug);
  if (!p) return { robots: { index: false } };
  return {
    title: p.title + " • Tréning psa",
    description: p.goal,
    alternates: { canonical: "/trener/" + p.slug },
  };
}
export default async function Lesson({ params }: Props) {
  const p = await lookup((await params).slug);
  if (!p) notFound();
  return (
    <main id="obsah" className={s.wrap}>
      <header>
        <small>Psipedia / Výcvik</small>
        <h1>{p.title}</h1>
        <Link prefetch={false} href={"/trener?ciel=" + p.slug + "#nastavenie"}>
          Vytvoriť tréningový plán
        </Link>
      </header>
      <Guide item={p} />
      <Link prefetch={false} href="/trener#programy">
        Všetky programy
      </Link>
    </main>
  );
}
