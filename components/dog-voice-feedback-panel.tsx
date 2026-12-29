"use client";
import { useState } from "react";
import {
  type FeedbackProfile,
  type buildFeedbackRecord,
  publicFeedbackPayload,
} from "@/lib/dog-voice-feedback";
import styles from "./admin-dog-voice-lab.module.css";

type Change = <K extends keyof FeedbackProfile>(key: K, value: FeedbackProfile[K]) => void;

function Choice({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Nevyplnené</option>
        {options.map(([key, text]) => (
          <option value={key} key={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const contextOptions: [string, string][] = [
  ["unknown", "Neviem"],
  ["play", "Hra"],
  ["alert", "Reakcia na podnet"],
  ["attention", "Vyhľadáva kontakt"],
  ["distance", "Žiada odstup / nepohoda"],
  ["alone", "Odlúčenie"],
];

export function DogProfileFields({
  profile,
  change,
  disabled,
  breeds,
}: {
  breeds: { id: number; name: string }[];
  profile: FeedbackProfile;
  change: Change;
  disabled: boolean;
}) {
  return (
    <details className={styles.profileFields}>
      <summary>Nepovinné údaje o psovi a situácii</summary>
      <p>Každé pole môžete preskočiť. Opis zostáva vo vašom zariadení. Neuvádzajte osobné údaje.</p>
      <div className={styles.feedbackGrid}>
        <Choice
          label="Plemeno z atlasu Psipedia"
          value={profile.breedId}
          disabled={disabled}
          options={[
            ["mixed", "Kríženec / iné"],
            ...breeds.map((b) => [String(b.id), b.name] as [string, string]),
          ]}
          onChange={(value) => change("breedId", value)}
        />
        <label>
          Iné plemeno alebo typ psa (len lokálne)
          <input
            value={profile.breed}
            maxLength={100}
            disabled={disabled}
            onChange={(e) => change("breed", e.target.value)}
            placeholder="Napríklad labrador"
          />
        </label>
        <Choice
          label="Vek psa"
          value={profile.age}
          disabled={disabled}
          options={[
            ["puppy", "Šteňa"],
            ["young", "Mladý"],
            ["adult", "Dospelý"],
            ["senior", "Senior"],
          ]}
          onChange={(value) => change("age", value as FeedbackProfile["age"])}
        />
        <Choice
          label="Temperament podľa vás"
          value={profile.temperament}
          disabled={disabled}
          options={[
            ["calm", "Pokojný"],
            ["active", "Aktívny"],
            ["sensitive", "Citlivý"],
            ["reactive", "Reaktívny"],
            ["unknown", "Neviem"],
          ]}
          onChange={(value) => change("temperament", value as FeedbackProfile["temperament"])}
        />
        <Choice
          label="Váš vzťah k psovi alebo skúsenosť"
          value={profile.role}
          disabled={disabled}
          options={[
            ["owner", "Majiteľ / opatrovateľ"],
            ["observer", "Pozorovateľ"],
            ["trainer", "Tréner"],
            ["behaviorist", "Behaviorálny odborník"],
            ["vet", "Veterinár"],
            ["other", "Iné"],
          ]}
          onChange={(value) => change("role", value as FeedbackProfile["role"])}
        />
        <label>
          Čo sa stalo pred záznamom?
          <textarea
            maxLength={500}
            rows={2}
            disabled={disabled}
            value={profile.before}
            onChange={(e) => change("before", e.target.value)}
          />
        </label>
        <label>
          Čo sa stalo potom?
          <textarea
            maxLength={500}
            rows={2}
            disabled={disabled}
            value={profile.after}
            onChange={(e) => change("after", e.target.value)}
          />
        </label>
      </div>
    </details>
  );
}

async function requestFeedback(payload: object) {
  const result = await fetch("/api/public/dog-voice-feedback", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const response: unknown = await result.json();
  const json =
    response && typeof response === "object" ? (response as Record<string, unknown>) : {};
  if (!result.ok || json.ok !== true) {
    throw new Error(typeof json.error === "string" ? json.error : "Nepodarilo sa odoslať údaje.");
  }
  return { deletionCode: typeof json.deletionCode === "string" ? json.deletionCode : undefined };
}
export function FeedbackPanel({
  profile,
  change,
  record,
  observation,
  extended,
  count,
  onCount,
  disabled,
}: {
  profile: FeedbackProfile;
  change: Change;
  record: ReturnType<typeof buildFeedbackRecord>;
  observation?: () => object;
  extended?: boolean;
  count?: string;
  onCount?: (value: string) => void;
  disabled: boolean;
}) {
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  function download() {
    const link = URL.createObjectURL(
      new Blob([JSON.stringify({ ...record, observation: observation?.() }, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = link;
    anchor.download = "psipedia-pozorovanie.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(link), 1000);
  }
  async function send() {
    if (extended || !consent || busy || code) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await requestFeedback({
        action: "submit",
        consent: true,
        record: publicFeedbackPayload(record),
      });
      if (typeof result.deletionCode !== "string") throw new Error("Chýba kód na vymazanie.");
      setCode(result.deletionCode);
      setConsent(false);
      setMessage("Ďakujeme. Pozorovanie sme uložili na neskoršie odborné vyhodnotenie.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Príspevok sa nepodarilo odoslať.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.results}>
      <h3>Pomôžte nám zlepšiť analýzu</h3>
      <p>
        Všetky odpovede sú nepovinné. Váš názor je podklad na overenie, nie potvrdenie toho, čo pes
        skutočne povedal.
      </p>
      <div className={styles.feedbackGrid}>
        <Choice
          label="Ako sedí interpretácia?"
          value={profile.rating}
          options={[
            ["fits", "Sedí"],
            ["partial", "Čiastočne sedí"],
            ["wrong", "Nesedí"],
            ["unknown", "Neviem"],
          ]}
          disabled={disabled || busy}
          onChange={(value) => change("rating", value as FeedbackProfile["rating"])}
        />
        <Choice
          label="Aký kontext by ste zvolili vy?"
          value={profile.correctedContext}
          options={contextOptions}
          disabled={disabled || busy}
          onChange={(value) =>
            change("correctedContext", value as FeedbackProfile["correctedContext"])
          }
        />
        <label className={styles.fullWidth}>
          Ako by ste to opísali vlastnými slovami? (len v lokálnom zázname)
          <textarea
            maxLength={500}
            rows={3}
            value={profile.correction}
            disabled={disabled || busy}
            onChange={(e) => change("correction", e.target.value)}
          />
        </label>
      </div>
      <div className={styles.contribution}>
        <button
          className={styles.secondary}
          type="button"
          disabled={disabled || busy}
          onClick={download}
        >
          Stiahnuť vlastný záznam JSON
        </button>
        {onCount && (
          <label>
            Počet psov podľa vás (len lokálne)
            <input
              type="number"
              min="0"
              max="99"
              step="1"
              value={count}
              onChange={(e) => {
                if (/^([0-9]{0,2})$/.test(e.target.value)) onCount(e.target.value);
              }}
            />
          </label>
        )}
        {extended && (
          <p>
            Pri dlhších alebo veľmi členitých záznamoch je dostupný iba lokálny export. Pre
            dobrovoľný príspevok vyberte úsek do 30 s s najviac 64 zvukmi.
          </p>
        )}
        {!extended && !code && (
          <>
            <label className={styles.consent}>
              <input
                type="checkbox"
                checked={consent}
                disabled={disabled || busy}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Dobrovoľne prispievam k zlepšovaniu Psipedie. Súhlasím s uložením vybraných
                kategórií, verzie analýzy a nameraných výsledkov na odborné vyhodnotenie a budúci vývoj. Video,
                zvuk, meno súboru, plemeno napísané voľným textom a moje poznámky sa neodosielajú.
              </span>
            </label>
            <button type="button" disabled={!consent || disabled || busy} onClick={send}>
              {busy ? "Odosielam…" : "Prispieť výsledkom"}
            </button>
          </>
        )}
        {message && <p role="status">{message}</p>}
        {code && (
          <label className={styles.deletionCode}>
            Uložte si tento kód na vymazanie príspevku. Bez neho ho nevieme priradiť k vám.
            <input readOnly value={code} onFocus={(e) => e.currentTarget.select()} />
          </label>
        )}
        <small>
          Analýza aj export fungujú bez súhlasu. Príspevok nepridáva video do tréningových dát a
          model sa nemení automaticky.
        </small>
      </div>
    </div>
  );
}

export function DeleteContribution() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function remove() {
    setBusy(true);
    setResult("");
    try {
      await requestFeedback({ action: "delete", code: code.trim() });
      setResult("Žiadosť bola spracovaná. Príspevok s týmto kódom už nie je uložený.");
      setCode("");
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Vymazanie sa nepodarilo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={styles.sources}>
      <summary>Vymazať môj dobrovoľný príspevok</summary>
      <p>Vložte kód, ktorý ste dostali po odoslaní výsledku. Video sa na serveri neukladá.</p>
      <label className={styles.deletionCode}>
        Kód na vymazanie
        <input
          value={code}
          maxLength={64}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
        />
      </label>
      <button
        className={styles.secondary}
        type="button"
        disabled={busy || !/^[a-f0-9]{64}$/.test(code.trim())}
        onClick={remove}
      >
        Vymazať príspevok
      </button>
      {result && <p role="status">{result}</p>}
    </details>
  );
}
