"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { PublicActionButton } from "@/components/public-visual-system";
import { PublicFormField, PublicTextInput, PublicSelect, PublicTextarea, PublicChoice } from "@/components/public-visual-system/public-form-controls";
import {
  SHOW_DIARY_KEY, SHOW_DIARY_MAX_DOGS, SHOW_DIARY_MAX_RESULTS, SHOW_TYPES, SHOW_CLASSES, SHOW_GRADES, SHOW_AWARDS,
  SHOW_DIARY_SOURCES, before24Months, calculateShowProgress, dateKey, emptyShowDiary, parseShowDiary, removeShowDog,
  safeShowEventHref, showAwardExclusion, showFingerprint, validShowDate,
  type ShowDog, type ShowResult, type ShowDiaryData, type ShowType, type ShowClass, type ShowGrade, type ShowAward, type ShowAssignment,
} from "@/lib/dog-show-diary";
import styles from "./dog-show-diary.module.css";

const eventName = "psipedia-show-diary-change";
function subscribe(notify: () => void) {
  function storage(event: StorageEvent) { if (event.key === SHOW_DIARY_KEY || event.key === null) notify(); }
  window.addEventListener("storage", storage);
  window.addEventListener(eventName, notify);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(eventName, notify); };
}
function snapshot(): string | null { try { return localStorage.getItem(SHOW_DIARY_KEY) ?? "{}"; } catch { return null; } }
const serverSnapshot = () => undefined;
const uid = () => typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
const formatDate = (date: string) => new Intl.DateTimeFormat("sk-SK", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
type DogDraft = Omit<ShowDog, "id"> & { id?: string };
type ResultDraft = Omit<ShowResult, "id"> & { id?: string };
const newDog = (): DogDraft => ({ name: "", birthDate: "", workingBreed: false, workingCertificate: false });
function newResult(dogId: string): ResultDraft {
  return { dogId, date: dateKey(), show: "", judge: "", type: "international", showClass: "junior", grade: "V1",
    award: "none", skj: false, assignment: "default", extraTitles: "", notes: "", eventHref: "" };
}

function Check({ label, count, goal }: { label: string; count: number; goal: number }) {
  const complete = count >= goal;
  return <li className={styles.check} data-complete={complete}>
    <span><span aria-hidden="true">{complete ? "✓ " : "○ "}</span>{label}</span>
    <strong>{count} / {goal}</strong>
  </li>;
}
function Progress({ dog, results, today }: { dog: ShowDog; results: ShowResult[]; today: string }) {
  const progress = calculateShowProgress(dog, results, today);
  const { junior, adult, working } = progress;
  const message = (ready: boolean) => ready ? "Orientačne splnené podľa zadaných výsledkov" : "Podmienky ešte nie sú potvrdené";
  return (
    <section className={styles.panel} aria-labelledby="champion-checklist">
      <h2 id="champion-checklist">Cesta za šampiónom</h2>
      <p className={styles.note}>Kontrolný zoznam vychádza z aktuálnych pravidiel SKJ (overené 22. 12. 2026). Započítavajú sa len zadané, oprávnené a nepoužité čakateľstvá. Výsledok nie je priznaním titulu.</p>
      <div className={styles.progressGrid}>
        <article className={styles.progressCard}>
          <div className={styles.cardHeading}><h3>Šampión krásy mladých</h3><span data-ready={junior.ready} className={styles.status}>{message(junior.ready)}</span></div>
          <label className={styles.progressLabel}>Čakateľstvá <progress value={Math.min(junior.count, 3)} max={3}>{junior.count}/3</progress></label>
          <ul className={styles.checklist}>
            <Check label="CAJC, prípadne najviac jeden vyhradený CAC" count={junior.count} goal={3}/>
            <Check label="Z výstav s udeľovaním CACIB" count={junior.international} goal={2}/>
            <Check label="Rozliční rozhodcovia" count={junior.judges} goal={2}/>
          </ul>
          <p className={styles.note}>{junior.cajc}× CAJC{junior.substitution ? " + 1× CAC vyhradený pre mladých" : ""}. Vyhradený CAC sa nezapočíta medzi dospelé čakateľstvá.</p>
          <a href={SHOW_DIARY_SOURCES.junior} target="_blank" rel="noopener noreferrer">Pravidlá šampióna mladých ↗</a>
        </article>
        <article className={styles.progressCard}>
          <div className={styles.cardHeading}><h3>Slovenský šampión krásy</h3><span data-ready={adult.ready} className={styles.status}>{message(adult.ready)}</span></div>
          <label className={styles.progressLabel}>Čakateľstvá <progress value={Math.min(adult.cac + adult.reserveReplacement, 4)} max={4}>{adult.cac + adult.reserveReplacement}/4</progress></label>
          <ul className={styles.checklist}>
            <Check label="CAC vrátane možnej náhrady" count={adult.cac + adult.reserveReplacement} goal={4}/>
            <Check label="Medzinárodné CAC vrátane možnej náhrady" count={adult.international + adult.internationalReplacement} goal={2}/>
            <Check label="Rozliční rozhodcovia pri CAC" count={adult.judges} goal={2}/>
            <Check label="Výstavné sezóny (kalendárne roky) pri CAC" count={adult.seasons} goal={2}/>
          </ul>
          <p className={styles.note}>{adult.cac}× CAC, {adult.reserves}× Reserve CAC. Tri rezervy môžu nahradiť jediný CAC; medzinárodný iba tri medzinárodné rezervy. Rozhodcov a sezóny tu konzervatívne počítame z riadnych CAC. Ak ich podmienku spĺňaš iba s rezervami, over si ich uznanie v SKJ.</p>
          <a href={SHOW_DIARY_SOURCES.adult} target="_blank" rel="noopener noreferrer">Pravidlá šampióna krásy ↗</a>
        </article>
        {dog.workingBreed && <article className={styles.progressCard}>
          <div className={styles.cardHeading}><h3>Alternatíva pre pracovné plemeno</h3><span data-ready={working.ready} className={styles.status}>{message(working.ready)}</span></div>
          <label className={styles.progressLabel}>Riadne CAC <progress value={Math.min(working.count, 2)} max={2}>{working.count}/2</progress></label>
          <ul className={styles.checklist}>
            <Check label="Riadne CAC (bez náhrady rezervami)" count={working.count} goal={2}/>
            <Check label="Medzinárodné CAC" count={working.international} goal={1}/>
            <Check label="Rozliční rozhodcovia" count={working.judges} goal={2}/>
            <Check label="Výstavné sezóny" count={working.seasons} goal={2}/>
            <Check label="Požadovaný pracovný certifikát" count={dog.workingCertificate ? 1 : 0} goal={1}/>
          </ul>
          <p className={styles.note}>Táto alternatíva je iba pre pracovné plemená v zmysle nomenklatúry FCI; pracovná línia sama nestačí. Medzinárodný certifikát musí zodpovedať prirodzenej práci plemena.</p>
        </article>}
      </div>
      <p className={styles.note}>Titul potvrdzuje SKJ po podaní žiadosti s originálnymi posudkami a ďalšími predpísanými dokladmi. Uchovávaj originály. Od 1. 1. 2027 je možné získať CAC aj v <a href={SHOW_DIARY_SOURCES.breeder} target="_blank" rel="noopener noreferrer">triede chovateľov ↗</a>. <a href={SHOW_DIARY_SOURCES.forms} target="_blank" rel="noopener noreferrer">Tlačivá a žiadosti SKJ ↗</a></p>
    </section>
  );
}

export function DogShowDiary() {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, snapshot, serverSnapshot);
  const [session, setSession] = useState<ShowDiaryData | null>(null);
  const data = session ?? parseShowDiary(raw);
  const [selected, setSelected] = useState("");
  const dog = data.dogs.find((item) => item.id === selected) ?? data.dogs[0];
  const [dogDraft, setDogDraft] = useState<DogDraft | null>(null);
  const [resultDraft, setResultDraft] = useState<ResultDraft | null>(null);
  const [confirmation, setConfirmation] = useState<{ kind: "all" | "dog" | "result"; id: string } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dogFormRef = useRef<HTMLFormElement>(null);
  const resultFormRef = useRef<HTMLFormElement>(null);
  const confirmRef = useRef<HTMLElement>(null);
  const dogFormOpen = Boolean(dogDraft), resultFormOpen = Boolean(resultDraft), confirmOpen = Boolean(confirmation);
  useEffect(() => { if (dogFormOpen) dogFormRef.current?.focus(); }, [dogFormOpen]);
  useEffect(() => { if (resultFormOpen) resultFormRef.current?.focus(); }, [resultFormOpen]);
  useEffect(() => { if (confirmOpen) confirmRef.current?.focus(); }, [confirmOpen]);
  const ready = raw !== undefined;
  const today = ready ? dateKey() : "2026-01-01";
  const currentDogDraft = dogDraft ?? (!data.dogs.length ? newDog() : null);
  const dogResults = dog ? data.results.filter((row) => row.dogId === dog.id).sort((a,b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)) : [];
  function latest() { return session ?? parseShowDiary(snapshot()); }
  function save(next: ShowDiaryData) {
    try {
      localStorage.setItem(SHOW_DIARY_KEY, JSON.stringify(next));
      setSession(null); window.dispatchEvent(new Event(eventName));
      return true;
    } catch { setSession(next); return false; }
  }
  function updateDog(update: Partial<DogDraft>) { setDogDraft({ ...(currentDogDraft ?? newDog()), ...update }); }
  function saveDog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!currentDogDraft) return;
    const value = currentDogDraft.name.trim();
    if (!value || !validShowDate(currentDogDraft.birthDate) || currentDogDraft.birthDate > today) { setError("Doplň meno psa a platný dátum narodenia."); return; }
    const current = latest();
    if (!currentDogDraft.id && current.dogs.length >= SHOW_DIARY_MAX_DOGS) { setError("Limit je 30 psov."); return; }
    if (currentDogDraft.id && !current.dogs.some(row => row.id === currentDogDraft.id)) { setError("Profil už v denníku nie je."); return; }
    const id = currentDogDraft.id ?? uid();
    const item: ShowDog = { ...currentDogDraft, id, name: value, workingCertificate: currentDogDraft.workingBreed && currentDogDraft.workingCertificate };
    const next = { ...current, dogs: currentDogDraft.id ? current.dogs.map(row => row.id === id ? item : row) : [...current.dogs, item] };
    const stored = save(next); setSelected(id); setDogDraft(null); setResultDraft(null);
    setNotice(stored ? "Profil psa uložený." : "Profil je len dočasne v tejto relácii.");
  }
  function updateResult(update: Partial<ResultDraft>) { setResultDraft((draft) => draft ? { ...draft, ...update } : draft); }
  function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!resultDraft || !dog) return;
    if (!validShowDate(resultDraft.date) || resultDraft.date > today || resultDraft.date < dog.birthDate || !resultDraft.show.trim() || !resultDraft.judge.trim()) {
      setError("Doplň názov výstavy, rozhodcu a skutočný dátum po narodení psa."); return;
    }
    const current = latest();
    if (!current.dogs.some(row => row.id === dog.id)) { setError("Profil psa už neexistuje."); return; }
    if (!resultDraft.id && current.results.length >= SHOW_DIARY_MAX_RESULTS) { setError("Limit je 2 000 výsledkov."); return; }
    if (resultDraft.id && !current.results.some(row => row.id === resultDraft.id && row.dogId === dog.id)) { setError("Výsledok už neexistuje."); return; }
    if (current.results.some(row => row.id !== resultDraft.id && showFingerprint(row) === showFingerprint(resultDraft))) {
      setError("Výsledok tejto výstavy už existuje. Ak sú v ten deň dve samostatné výstavy, rozlíš ich názvom."); return;
    }
    if (resultDraft.eventHref.trim() && !safeShowEventHref(resultDraft.eventHref)) { setError("Odkaz musí smerovať na podujatie Psipedie."); return; }
    if (resultDraft.award === "CAC" && resultDraft.assignment === "junior") {
      if (!before24Months(dog.birthDate, resultDraft.date)) { setError("Pre mladých je možné vyhradiť len CAC získaný pred dovŕšením 24 mesiacov."); return; }
      if (current.results.some(row => row.id !== resultDraft.id && row.dogId === dog.id && row.award === "CAC" && row.assignment === "junior")) {
        setError("Už máš jeden CAC vyhradený pre mladých. Najprv uprav jeho využitie."); return;
      }
    }
    const candidate: ShowResult = { ...resultDraft, id: resultDraft.id ?? uid(), dogId: dog.id, show: resultDraft.show.trim(), judge: resultDraft.judge.trim(),
      eventHref: safeShowEventHref(resultDraft.eventHref), assignment: resultDraft.award === "none" ? "default" : resultDraft.assignment };
    const results = resultDraft.id ? current.results.map(row => row.id === candidate.id ? candidate : row) : [...current.results, candidate];
    // Apply the same parser to new edits and restored data. Invalid/duplicate
    // stored records never influence the official-rule checklist.
    const normalized = parseShowDiary(JSON.stringify({ dogs: current.dogs, results }));
    if (!normalized.results.some(row => row.id === candidate.id)) { setError("Výsledok obsahuje neplatný údaj."); return; }
    const stored = save(normalized); setResultDraft(null);
    setNotice(stored ? "Výsledok uložený." : "Výsledok je len dočasne v tejto relácii.");
  }
  function confirmDelete() {
    if (!confirmation) return;
    setError(""); setNotice("");
    const current = latest();
    if (confirmation.kind === "all") {
      try { localStorage.removeItem(SHOW_DIARY_KEY); setSession(null); window.dispatchEvent(new Event(eventName)); setNotice("Výstavný denník v tomto prehliadači vymazaný."); }
      catch { setSession(emptyShowDiary()); setNotice("Dočasný denník vymazaný. Trvalý zápis v prehliadači sa nepodarilo overiť."); }
      setSelected(""); setDogDraft(null); setResultDraft(null);
    } else {
      const next = confirmation.kind === "dog" ? removeShowDog(current, confirmation.id) : { ...current, results: current.results.filter(row => row.id !== confirmation.id) };
      const stored = save(next); setNotice(stored ? "Záznam odstránený." : "Záznam odstránený iba v tejto relácii.");
      if (confirmation.kind === "dog") { setSelected(""); setDogDraft(null); setResultDraft(null); }
      else if (resultDraft?.id === confirmation.id) setResultDraft(null);
    }
    setConfirmation(null);
  }
  function downloadDiary() {
    const blob = new Blob([JSON.stringify({ version: 1, ...data }, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `psipedia-vystavny-dennik-${today}.json`;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!ready) return <p className={styles.note} role="status">Načítavam výstavný denník z tohto prehliadača…</p>;
  return <div className={styles.tool} data-show-diary>
    <div className={styles.privacy}><strong>Tvoj súkromný denník</strong><p>Údaje ostávajú v tomto prehliadači; neposielame ich na server. Bez účtu a bez automatického overovania výsledkov. Po vymazaní údajov prehliadača sa denník môže stratiť. Priebežne si ho stiahni. Nevkladaj osobné kontaktné údaje ani dokumenty.</p></div>
    {(raw === null || session !== null) && <p className={styles.warning} role="status">Trvalé úložisko prehliadača nie je dostupné. Zmeny môžu zmiznúť po zatvorení stránky.</p>}
    {error && !currentDogDraft && !resultDraft && <p className={styles.error} role="alert">{error}</p>}
    {notice && <p className={styles.note} role="status">{notice}</p>}
    <section className={styles.panel} aria-labelledby="show-dogs">
      <h2 id="show-dogs">Moje psy</h2>
      {data.dogs.length > 0 && <div className={styles.actions}>
        <PublicFormField label="Vyber psa" className={styles.dogSelect}>
          <PublicSelect value={dog?.id ?? ""} onChange={(event) => { setSelected(event.target.value); setDogDraft(null); setResultDraft(null); setConfirmation(null); setError(""); }}>
            {data.dogs.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </PublicSelect>
        </PublicFormField>
        <PublicActionButton variant="secondary" onClick={() => { setDogDraft(newDog()); setResultDraft(null); }}>Pridať psa</PublicActionButton>
        {dog && <><PublicActionButton variant="secondary" onClick={() => { setDogDraft({ ...dog }); setResultDraft(null); }}>Upraviť psa</PublicActionButton>
          <PublicActionButton variant="tertiary" onClick={() => setConfirmation({ kind: "dog", id: dog.id })}>Odstrániť psa</PublicActionButton></>}
      </div>}
      {currentDogDraft && <form ref={dogFormRef} tabIndex={-1} className={styles.form} onSubmit={saveDog}>
        <h3 className={styles.wide}>{currentDogDraft.id ? "Upraviť profil psa" : "Pridaj svojho psa"}</h3>
        {error && <p className={styles.error + " " + styles.wide} role="alert">{error}</p>}
        <PublicFormField label="Meno psa"><PublicTextInput required maxLength={60} value={currentDogDraft.name} onChange={event => updateDog({ name: event.target.value })}/></PublicFormField>
        <PublicFormField label="Dátum narodenia"><PublicTextInput type="date" required min="1900-01-01" max={today} value={currentDogDraft.birthDate} onChange={event => updateDog({ birthDate: event.target.value })}/></PublicFormField>
        <div className={styles.wide}><PublicChoice checked={currentDogDraft.workingBreed} onChange={event => updateDog({ workingBreed: event.target.checked, workingCertificate: false })}
          label="Ide o pracovné plemeno podľa nomenklatúry FCI (C.I.B. vyžaduje skúšku)."/></div>
        {currentDogDraft.workingBreed && <div className={styles.wide}><PublicChoice checked={currentDogDraft.workingCertificate} onChange={event => updateDog({ workingCertificate: event.target.checked })}
          label="Mám požadovaný medzinárodný pracovný certifikát z príslušnej skúšky."/></div>}
        <div className={styles.wide + " " + styles.actions}><PublicActionButton type="submit">Uložiť psa</PublicActionButton>
          {data.dogs.length > 0 && <PublicActionButton variant="secondary" onClick={() => setDogDraft(null)}>Zrušiť</PublicActionButton>}</div>
      </form>}
      {dog && !currentDogDraft && <p className={styles.note}>{dog.name} · nar. {formatDate(dog.birthDate)} · {dogResults.length} výsledkov</p>}
    </section>
    {dog && <>
      <Progress dog={dog} results={dogResults} today={today}/>
      <section className={styles.panel} aria-labelledby="show-results">
        <div className={styles.heading}><h2 id="show-results">Výsledky psa {dog.name}</h2><PublicActionButton onClick={() => { setResultDraft(newResult(dog.id)); setDogDraft(null); setError(""); }}>Pridať výsledok</PublicActionButton></div>
        {resultDraft && <form ref={resultFormRef} tabIndex={-1} className={styles.form} onSubmit={saveResult}>
          <h3 className={styles.wide}>{resultDraft.id ? "Upraviť výsledok" : "Nový výsledok"}</h3>
          {error && <p className={styles.error + " " + styles.wide} role="alert">{error}</p>}
          <PublicFormField label="Dátum výstavy"><PublicTextInput type="date" required min={dog.birthDate} max={today} value={resultDraft.date} onChange={event => updateResult({ date: event.target.value })}/></PublicFormField>
          <PublicFormField label="Názov výstavy" hint="Rozlíš samostatné výstavy v ten istý deň."><PublicTextInput required maxLength={120} value={resultDraft.show} onChange={event => updateResult({ show: event.target.value })}/></PublicFormField>
          <PublicFormField label="Rozhodca" hint="Pri rovnakom rozhodcovi používaj rovnaké celé meno."><PublicTextInput required maxLength={90} value={resultDraft.judge} onChange={event => updateResult({ judge: event.target.value })}/></PublicFormField>
          <PublicFormField label="Typ výstavy"><PublicSelect value={resultDraft.type} onChange={event => updateResult({ type: event.target.value as ShowType, ...(event.target.value === "other" ? { skj: false } : {}) })}>{Object.entries(SHOW_TYPES).map(([key,label]) => <option value={key} key={key}>{label}</option>)}</PublicSelect></PublicFormField>
          {resultDraft.type !== "other" && <div className={styles.wide}><PublicChoice checked={resultDraft.skj} onChange={event => updateResult({ skj: event.target.checked })} label="Výstava na Slovensku pod záštitou SKJ s udeľovaním CAC/CAJC; mám skutočný výsledok."/></div>}
          <PublicFormField label="Výstavná trieda"><PublicSelect value={resultDraft.showClass} onChange={event => updateResult({ showClass: event.target.value as ShowClass })}>{Object.entries(SHOW_CLASSES).map(([key,label]) => <option value={key} key={key}>{label}{key === "breeder" ? " (od 1. 1. 2027)" : ""}</option>)}</PublicSelect></PublicFormField>
          <PublicFormField label="Známka a umiestnenie"><PublicSelect value={resultDraft.grade} onChange={event => updateResult({ grade: event.target.value as ShowGrade })}>{SHOW_GRADES.map(grade => <option value={grade} key={grade}>{grade}</option>)}</PublicSelect></PublicFormField>
          <PublicFormField label="Získané čakateľstvo"><PublicSelect value={resultDraft.award} onChange={event => updateResult({ award: event.target.value as ShowAward, assignment: "default" })}>{Object.entries(SHOW_AWARDS).map(([key,label]) => <option value={key} key={key}>{label}</option>)}</PublicSelect></PublicFormField>
          {resultDraft.award !== "none" && <PublicFormField label="Využitie čakateľstva"><PublicSelect value={resultDraft.assignment} onChange={event => updateResult({ assignment: event.target.value as ShowAssignment })}>
            <option value="default">{resultDraft.award === "CAJC" ? "Pre šampióna mladých" : "Pre šampióna krásy"}</option>
            {resultDraft.award === "CAC" && <option value="junior">Vyhradiť namiesto jedného CAJC (mladí)</option>}
            <option value="other">Už použité na iný šampionát – nezapočítavať</option>
          </PublicSelect></PublicFormField>}
          <PublicFormField label="Ďalšie ocenenia" hint="Napr. CACIB, BOJ, BOB, BOS, BIG, BIS – len do denníka."><PublicTextInput maxLength={180} value={resultDraft.extraTitles} onChange={event => updateResult({ extraTitles: event.target.value })}/></PublicFormField>
          <PublicFormField label="Odkaz na podujatie Psipedie (nepovinné)"><PublicTextInput maxLength={300} value={resultDraft.eventHref} placeholder="/podujatia/nazov-vystavy" onChange={event => updateResult({ eventHref: event.target.value })}/></PublicFormField>
          <PublicFormField label="Poznámka (nepovinné)" className={styles.wide}><PublicTextarea maxLength={500} rows={3} value={resultDraft.notes} onChange={event => updateResult({ notes: event.target.value })}/></PublicFormField>
          <div className={styles.wide + " " + styles.actions}><PublicActionButton type="submit">Uložiť výsledok</PublicActionButton><PublicActionButton variant="secondary" onClick={() => {setResultDraft(null);setError("");}}>Zrušiť</PublicActionButton></div>
        </form>}
        {dogResults.length === 0 ? <p className={styles.note}>Zatiaľ nemáš zaznamenaný žiadny výsledok. Pridaj ho podľa originálneho posudku.</p> : <ol className={styles.results}>
          {dogResults.map(row => {
            const exclusion = showAwardExclusion(dog, row, today);
            return <li key={row.id} className={styles.result}>
              <div><h3>{row.show}</h3><p className={styles.note}>{formatDate(row.date)} · {SHOW_TYPES[row.type]} · Trieda {SHOW_CLASSES[row.showClass].toLowerCase()} · Rozhodca: {row.judge}</p>
                <div className={styles.badges}><span>{row.grade}</span>{row.award !== "none" && <span>{SHOW_AWARDS[row.award]}</span>}{row.extraTitles && <span>{row.extraTitles}</span>}</div>
                {row.award !== "none" && (exclusion ? <p className={styles.note}>Nezapočítané: {exclusion}</p> : <p className={styles.note}>{row.assignment === "junior" ? "CAC vyhradený pre mladých; nie pre dospelých." : row.award === "reserve" ? "Rezervné čakateľstvo; platí len možná náhrada." : "Čakateľstvo zahrnuté do orientačného prehľadu."}</p>)}
                {row.notes && <p className={styles.notes}>{row.notes}</p>}{row.eventHref && <a href={row.eventHref}>Otvoriť podujatie</a>}
              </div>
              <div className={styles.actions}><PublicActionButton variant="secondary" onClick={() => { setResultDraft({ ...row }); setDogDraft(null); setError(""); }} aria-label={`Upraviť výsledok ${row.show}`}>Upraviť</PublicActionButton>
                <PublicActionButton variant="tertiary" onClick={() => setConfirmation({ kind: "result", id: row.id })} aria-label={`Odstrániť výsledok ${row.show}`}>Odstrániť</PublicActionButton></div>
            </li>;
          })}
        </ol>}
      </section>
    </>}
    {confirmation && <section ref={confirmRef} tabIndex={-1} className={styles.panel + " " + styles.confirm} aria-label="Potvrdenie odstránenia">
      <p>{confirmation.kind === "all" ? "Natrvalo vymazať celý denník v tomto prehliadači?" : confirmation.kind === "dog" ? "Odstrániť psa aj všetky jeho výsledky?" : "Odstrániť tento výsledok?"}</p>
      <div className={styles.actions}><PublicActionButton onClick={confirmDelete}>Áno, odstrániť</PublicActionButton><PublicActionButton variant="secondary" onClick={() => setConfirmation(null)}>Ponechať</PublicActionButton></div>
    </section>}
    <section className={styles.panel} aria-labelledby="show-export">
      <h2 id="show-export">Záloha a údaje</h2>
      <p className={styles.note}>Stiahni si celý denník ako súbor JSON, aby si mal vlastnú zálohu. Súbor sa nikam neodosiela.</p>
      <div className={styles.actions}><PublicActionButton variant="secondary" onClick={downloadDiary} disabled={!data.dogs.length}>Stiahnuť denník</PublicActionButton>
        <PublicActionButton variant="tertiary" onClick={() => setConfirmation({ kind: "all", id: "" })} disabled={!data.dogs.length}>Vymazať celý denník</PublicActionButton></div>
    </section>
  </div>;
}
