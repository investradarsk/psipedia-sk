"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { breedProfileHref } from "@/lib/breed-canonical";
import { BreedPhoto } from "@/components/breed-photo";
import {
  breedFinderQuestions, breedFinderTimeNotice, isBreedFinderComplete, rankBreedFinder,
  type BreedFinderAnswers, type BreedFinderItem, type BreedFinderResult,
} from "@/lib/breed-finder";
import styles from "./breed-finder.module.css";

function MatchCard({ result }: { result: BreedFinderResult }) {
  const { breed, criteria } = result;
  const href = breedProfileHref(breed.slug, breed.fciGroup);
  const matches = criteria.filter((item) => item.status === "match");
  const cautions = criteria.filter((item) => item.status === "caution");
  const unknowns = criteria.filter((item) => item.status === "unknown");
  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <div className={styles.photoLink}>
          <BreedPhoto className={styles.photo} src={breed.image} alt="" sizes="(max-width: 620px) 112px, 144px" loading="lazy" decoding="async" />
        </div>
        <div>
          <p className={styles.eyebrow}>FCI skupina {breed.fciGroup}</p>
          <h3><Link href={href}>{breed.name}</Link></h3>
          {breed.size && <p className={styles.size}>{breed.size}</p>}
          <Link className={styles.inlineLink} href={href}>Celý profil plemena <span aria-hidden="true">→</span></Link>
        </div>
      </div>
      <div className={styles.cardBody}>
        <h4>Čo zodpovedá tvojim odpovediam</h4>
        <ul className={styles.factList}>
          {matches.map((item) => <li key={item.label}><strong>{item.label}:</strong> {item.reason}</li>)}
        </ul>
        <h4>Čo si ešte preveriť</h4>
        {cautions.length
          ? <ul className={styles.cautionList}>{cautions.map((item) => <li key={item.label}><strong>{item.label}:</strong> {item.reason}</li>)}</ul>
          : <p className={styles.muted}>V porovnaných známych údajoch nie je výrazný nesúlad. Stále si over zdravie, líniu a povahu konkrétneho psa.</p>}
        {unknowns.length > 0 && <details className={styles.unknown}>
          <summary>Čo atlas zatiaľ nevie ({unknowns.length})</summary>
          <ul>{unknowns.map((item) => <li key={item.label}>{item.label}: {item.reason}</li>)}</ul>
        </details>}
        {(breed.station || breed.club) && (
          <div className={styles.contacts}>
            <h4>Prepojené profily v adresári</h4>
            {breed.station && <Link href={breed.station.href}>Chovateľská stanica: {breed.station.name} <span aria-hidden="true">→</span></Link>}
            {breed.club && <Link href={breed.club.href}>Chovateľský klub: {breed.club.name} <span aria-hidden="true">→</span></Link>}
            <small>Ide o existujúce záznamy prepojené s plemenom, nie odporúčanie konkrétneho chovateľa.</small>
          </div>
        )}
      </div>
    </article>
  );
}

export function BreedFinder({ breeds }: { breeds: BreedFinderItem[] }) {
  const [answers, setAnswers] = useState<BreedFinderAnswers>({});
  const [step, setStep] = useState(0);
  const [finished, setFinished] = useState(false);
  const questionRef = useRef<HTMLLegendElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef(false);
  const question = breedFinderQuestions[step];
  const answered = breedFinderQuestions.filter((item) =>
    item.options.some((option) => option.value === answers[item.key])).length;
  const selected = question.options.some((option) => option.value === answers[question.key]);
  const last = step === breedFinderQuestions.length - 1;
  const results = useMemo(() => finished ? rankBreedFinder(breeds, answers) : [], [finished, breeds, answers]);
  const notice = finished ? breedFinderTimeNotice(answers) : null;

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    (finished ? resultRef.current : questionRef.current)?.focus();
  }, [step, finished]);

  function previous() {
    pendingFocus.current = true;
    setStep((value) => Math.max(0, value - 1));
  }

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    pendingFocus.current = true;
    if (last) {
      if (isBreedFinderComplete(answers)) setFinished(true);
      else {
        const firstMissing = breedFinderQuestions.findIndex((item) =>
          !item.options.some((option) => option.value === answers[item.key]));
        if (firstMissing >= 0) setStep(firstMissing);
      }
    } else setStep((value) => Math.min(breedFinderQuestions.length - 1, value + 1));
  }

  function edit() {
    pendingFocus.current = true;
    setStep(0);
    setFinished(false);
  }

  function restart() {
    setAnswers({});
    edit();
  }

  if (!breeds.length) return <p className={styles.empty}>Atlas plemien sa momentálne nepodarilo načítať. Skús túto stránku obnoviť neskôr alebo otvor <Link href="/plemena">atlas plemien</Link>.</p>;

  if (finished) return (
    <section className={styles.results} aria-labelledby="finder-results">
      <div className={styles.resultHeader}>
        <p className={styles.eyebrow}>Tvoj výber z atlasu</p>
        <h2 id="finder-results" ref={resultRef} tabIndex={-1}>Plemená, ktoré stojí za to preskúmať</h2>
        <p>Zohľadnili sme iba známe údaje z publikovaných profilov. Poradie berie do úvahy zhody aj známe nesúlady. Chýbajúce údaje nepovažujeme za nevýhodu ani za potvrdenie vhodnosti.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={edit}>Upraviť odpovede</button>
          <button type="button" className={styles.secondary} onClick={restart}>Začať odznova</button>
          {results.length >= 2 && <Link className={styles.primary} href={`/porovnat-plemena?${new URLSearchParams({ prve: results[0].breed.slug, druhe: results[1].breed.slug })}`}>Porovnať prvé dve plemená</Link>}
        </div>
      </div>
      {notice && <aside className={styles.notice}><strong>Dôležitá poznámka k dennému režimu</strong><p>{notice}</p></aside>}
      {results.length
        ? <div className={styles.cards}>{results.map((result) => <MatchCard key={result.breed.slug} result={result} />)}</div>
        : <div className={styles.empty}><h3>Máme málo potvrdených zhôd</h3><p>Namiesto náhodného plemena odporúčame upraviť odpovede alebo preskúmať atlas. Dostupné hodnotenia zatiaľ nestačia na užitočný výber.</p><Link className={styles.inlineLink} href="/plemena">Otvoriť atlas plemien →</Link></div>}
      <aside className={styles.disclaimer}>
        <h3>Rozhoduje konkrétny pes, nie výsledok dotazníka</h3>
        <p>Hodnotenia sú orientačný redakčný opis plemena, nie skúška povahy jednotlivca. Aj v rámci plemena existujú veľké rozdiely medzi líniami, jednotlivými psami a ich skúsenosťami. Over si zdravie rodičov, potreby psa, podmienky odchovu a osobne spoznaj chovateľa alebo zodpovednú organizáciu.</p>
        <div className={styles.actions}>
          <Link className={styles.inlineLink} href="/steniatka/vyber-chovatela">Ako vybrať chovateľa →</Link>
          <Link className={styles.inlineLink} href="/pomoc-psom/adopcia">Psy na adopciu →</Link>
        </div>
      </aside>
    </section>
  );

  return (
    <div className={styles.workspace}>
      <form className={styles.form} onSubmit={next} data-testid="breed-finder-form">
        <div className={styles.progressHeader}>
          <span>Otázka {step + 1} z {breedFinderQuestions.length}</span>
          <span>{answered} zodpovedaných</span>
        </div>
        <progress className={styles.progress} aria-label="Zodpovedané otázky" value={answered} max={breedFinderQuestions.length} />
        <fieldset className={styles.fieldset} key={question.key}>
          <legend ref={questionRef} tabIndex={-1}>{question.legend}</legend>
          {"hint" in question && <p id="finder-question-hint" className={styles.hint}>{question.hint}</p>}
          <div className={styles.options}>
            {question.options.map((option) => (
              <label key={option.value} className={styles.option}>
                <input type="radio" name={question.key} value={option.value}
                  checked={answers[question.key] === option.value}
                  onChange={() => setAnswers((current) => ({ ...current, [question.key]: option.value }))}
                  aria-describedby={"hint" in question ? "finder-question-hint" : undefined}
                  required />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={styles.navigation}>
          {step > 0 ? <button className={styles.secondary} type="button" onClick={previous}>Späť</button> : <Link className={styles.inlineLink} href="/plemena">Atlas plemien</Link>}
          <button className={styles.primary} type="submit" disabled={!selected}>{last ? "Zobraziť výber plemien" : "Pokračovať"} <span aria-hidden="true">→</span></button>
        </div>
        <p className={styles.privacy}>Bez registrácie. Odpovede ostávajú iba v otvorenom dotazníku.</p>
      </form>
      <aside className={styles.method}>
        <h2>Ako výber funguje</h2>
        <ol>
          <li>Odpovedáš podľa svojho bežného dňa.</li>
          <li>Porovnáme odpovede so známymi údajmi v atlase, nie s dohadmi.</li>
          <li>Ukážeme dôvody výberu, známe kompromisy a chýbajúce údaje.</li>
        </ol>
        <p>Výsledok nenahrádza osobné posúdenie psa, jeho línie, pôvodu a povahy.</p>
        <Link href="/porovnat-plemena" className={styles.inlineLink}>Už máš favorita? Porovnaj dve plemená →</Link>
      </aside>
    </div>
  );
}
