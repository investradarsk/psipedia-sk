import Link from "next/link";
import type { Program } from "../../lib/trainer/model";
export function Support({ message }: { message: string }) {
  return (
    <aside role="alert">
      <strong>Najskôr bezpečnosť</strong>
      <p>{message}</p>
      <Link prefetch={false} href="/adresar/veterinari">
        Veterinári
      </Link>{" "}
      ·{" "}
      <Link prefetch={false} href="/adresar/treneri">
        Tréneri a školy
      </Link>
      <p>
        Over si vzdelanie v oblasti správania a prácu bez trestov. Pri výraznom strachu alebo
        agresii požiadaj veterinára o odporúčanie.
      </p>
    </aside>
  );
}
export function Guide({ item: p }: { item: Program }) {
  return (
    <article>
      <small>
        {p.category} / {p.lessons.length} kroky • najviac {p.minutes} min na sériu, {p.frequency}×
        denne
      </small>
      <h2>{p.title}</h2>
      <p>
        Podmienka postupu • aspoň {p.successPercent} % úspešnosť. Minimum pokusov za hodnotenie je{" "}
        {p.minAttempts}. Počet úspešných dní je {p.repeatDays}. Pes musí byť pokojný a sústredený.
      </p>
      <p>{p.goal}</p>
      {p.media.endsWith(".mp4") ? (
        <video controls preload="none" src={p.media} aria-label={p.title} />
      ) : (
        <div
          role="img"
          aria-label={"Ilustračná fotografia • " + p.category}
          style={{
            background: "center 40% / cover url(" + p.media + ")",
            height: 200,
            borderRadius: 18,
          }}
        />
      )}
      <p>
        <b>Priprav si</b> • {p.kit}
      </p>
      <aside>
        {p.stop} Pri bolesti, strachu či strážení predmetov tréning zastav. Pes môže kedykoľvek
        odísť.
      </aside>
      {p.lessons.map((l, i) => (
        <section key={l.name}>
          <small>Krok {i + 1}</small>
          <h3>{l.name}</h3>
          <ol>
            {l.steps.map((s, j) => (
              <li key={j}>{s}</li>
            ))}
          </ol>
          <p>
            <strong>Úspech</strong> • {l.success}
          </p>
          <p>
            Ľahšie • {p.lessons[i - 1]?.name ?? "Odmeň už prvý náznak v pokojnom prostredí."}
            <br />
            Ďalej • {p.lessons[i + 1]?.name ?? "Po oddychu zopakuj bez dodatočnej nápovedy."}
          </p>
        </section>
      ))}
      <p>
        <b>Častá chyba</b> • {p.mistake}
      </p>
      <p>
        <b>Tip</b> • {p.tip}
      </p>
      <h3>Odborné podklady</h3>
      <p>
        Postupy, dĺžky a hranice úspechu sú redakčná adaptácia. Zdroje poskytujú východiská,
        negarantujú výsledok.
      </p>
      <ul>
        {p.sources.map((s) => (
          <li key={s}>
            <Link prefetch={false} href={s} rel="noreferrer">
              {new URL(s).hostname} • {new URL(s).pathname.split("/").filter(Boolean).at(-1)}
            </Link>
          </li>
        ))}
        <li>
          <Link
            prefetch={false}
            href="https://avsab.org/wp-content/uploads/2024/12/AVSAB-Humane-Dog-Training-Position-Statement-2021.pdf"
          >
            AVSAB • tréning založený na odmene
          </Link>
        </li>
        <li>
          <Link prefetch={false} href="https://pubmed.ncbi.nlm.nih.gov/33326450/">
            Vieira de Castro a kol. • welfare pri výcviku
          </Link>
        </li>
      </ul>
      <Link prefetch={false} href={"/clanky?hladat=" + encodeURIComponent(p.article)}>
        Články k téme
      </Link>{" "}
      ·{" "}
      <Link prefetch={false} href="/plemena">
        Atlas plemien
      </Link>{" "}
      ·{" "}
      <Link prefetch={false} href="/aktivity/psie-sporty">
        Psie športy
      </Link>{" "}
      ·{" "}
      <Link prefetch={false} href="/adresar/treneri">
        Tréneri
      </Link>
    </article>
  );
}
