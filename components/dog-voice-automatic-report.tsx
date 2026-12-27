"use client";
import { useMemo } from "react";
import { facialSignals, facialSignalSources } from "@/lib/dog-voice-detail";
import { faceMotionEvidence } from "@/lib/dog-voice-face-motion";
import { buildAutomaticReport } from "@/lib/dog-voice-automatic";
import type { BodyFrame } from "@/lib/dog-voice-body-client";
import { timeLabel, type VocalEvent } from "@/lib/dog-voice-lab";
import styles from "./admin-dog-voice-lab.module.css";

export function AutomaticDogReport({ mode, frames, events, offset, duration, audioAvailable, seek }: {
  mode: "video" | "audio" | "photo"; frames: readonly BodyFrame[]; events: readonly VocalEvent[];
  offset: number; duration: number; audioAvailable: boolean; seek?: (time: number) => void;
}) {
  const report = useMemo(() => buildAutomaticReport({mode, frames, events, offset, duration, audioAvailable}),
    [mode, frames, events, offset, duration, audioAvailable]);
  return (
    <section className={styles.results} aria-label="Podrobný automatický rozbor">
      <h3>Podrobný automatický rozbor</h3>
      <p>Výsledok vychádza len z nahratého záznamu. Spätná väzba ho nemení.</p>
      {mode !== "audio" && <>
        <h4>1. Situácia a okolie</h4>
        <p>Pes zachytený v {report.dogSamples} z {report.samples} vzorkovaných snímok.</p>
        <p>{report.scene.detail}</p>
        <ul>{report.scene.evidence.map((line) => <li key={line}>{line}</li>)}</ul>
        <h4>2. Reč tela podľa jednotlivých stôp</h4>
        {report.tracks.length ? report.tracks.map((track) => (
          <details open={report.tracks.length === 1} className={styles.moment} key={track.id}>
            <summary>Stopa {track.id} · {track.samples} snímok · {timeLabel(track.first)} – {timeLabel(track.last)}</summary>
            <p>Anatomické body zachytené v {track.anatomicalSamples} snímkach. Stopa nie je overená totožnosť psa.</p>
            <dl className={styles.signalSummary}>
              {track.coverage.map((region) => <div key={region.label}>
                <dt>{region.label}</dt>
                <dd>{region.count ? region.count + "/" + region.total + " snímok s dostupnými bodmi" : "Nevyhodnotené"}</dd>
                <small>{region.limit}</small>
              </div>)}
            </dl>
            <details>
              <summary>Všetkých 17 anatomických bodov a merania</summary>
              <dl className={styles.signalSummary}>
                {track.detail.landmarkCounts.map((point) => <div key={point.id}>
                  <dt>{point.label}</dt><dd>{point.count}/{point.total} snímok</dd>
                </div>)}
              </dl>
              <h5>Merateľná geometria tela a hlavy</h5>
              {track.detail.measures.length ? <dl className={styles.signalSummary}>
                {track.detail.measures.map((m) => <div key={m.label}>
                  <dt>{m.label}</dt>
                  <dd>{m.median}{m.unit}{m.count > 1 ? ` (rozsah ${m.min}–${m.max}${m.unit})` : ""}</dd>
                  <small>{m.count}/{m.total} snímok</small>
                </div>)}
              </dl> : <p>Na výpočet geometrie chýbajú potrebné body v jednej snímke.</p>}
              <small>Ide o projekciu v obraze, nie o skutočné 3D uhly, napätie či zaťaženie. Zmena kamery môže meniť hodnoty.</small>
            </details>
            <details open={track.face.samples > 0}>
              <summary>Detail tváre: {track.face.maxPoints}/46 kandidátnych bodov</summary>
              <p>Kontúry dostupné v {track.face.samples}/{track.face.total} snímkach. Zobrazené body sú odhady overené zhodou pri zrkadlení, nie potvrdená viditeľnosť.</p>
              <dl className={styles.signalSummary}>
                {track.face.groups.map(g => <div key={g.label}><dt>{g.label}</dt><dd>{g.max}/{g.total} kandidátnych bodov</dd><small>{g.samples}/{track.face.total} snímok</small></div>)}
              </dl>
              {track.face.measures.length > 0 && <><h5>Geometria tváre v obraze</h5><dl className={styles.signalSummary}>{track.face.measures.map(m => <div key={m.label}><dt>{m.label}</dt><dd>{m.median} % {m.count > 1 ? `(rozsah ${m.min}–${m.max} %)` : ""}</dd><small>{m.count}/{track.face.total} snímok</small></div>)}</dl></>}
              <small>Zmeny obrysov samy osebe nepotvrdzujú žmurknutie, otvorenie úst, jazyk ani konkrétnu emóciu. Model nemá kalibrovanú istotu každého bodu.</small>
            </details>
            <p>{track.postures.length
              ? "Odhady postoja: " + track.postures.map((p) => p.posture + " (" + p.count + " snímok)").join(", ")
              : "Postoj sa nepodarilo potvrdiť."}</p>
          </details>
        )) : <p>Na samostatné hodnotenie anatomických oblastí chýba sledovaná stopa.</p>}
        <details className={styles.moment}>
          <summary>Detailná mimika: referenčné signály ({facialSignals.length})</summary>
          <p>Základný model má 17 bodov tela; detailný model navrhuje 46 bodov tváre. Kontúry zatiaľ nepotvrdzujú konkrétne mimické akcie, polohu jazyka ani emócie. Nasledujúce signály sú odborný slovník, nie zistenia v tomto zázname.</p>
          {[...new Set(facialSignals.map((signal) => signal.region))].map((region) =>
            <div key={region}>
              <h5>{region}</h5>
              <dl className={styles.signalSummary}>
                {facialSignals.filter((signal) => signal.region === region).map((signal) =>
                  <div key={signal.code}>
                    <dt>{signal.label}</dt>
                    <dd>Nepotvrdené samostatným meraním</dd>
                    <small>{signal.requirement}. {signal.interpretation} <a href={facialSignalSources[signal.source]} target="_blank" rel="noreferrer">Odborný zdroj</a></small>
                  </div>)}
              </dl>
            </div>)}
        </details>
        <h4>3. Interakcie a zmeny rozostupu</h4>
        {report.interactions.length ? report.interactions.map((change,i) => <p key={i}>
          {timeLabel(change.start)} – {timeLabel(change.end)} · Stopa {change.track}, {change.label}: {change.detail} Skutočný pohyb alebo vzdialenosť kamera nepotvrdzuje.
        </p>) : <p>Nezachytila sa súvislá zmena rozostupu s overeným videným predmetom či aktérom.</p>}
        <h4>4. Interpretácia viditeľných signálov</h4>
        <p><strong>{report.body.title}</strong></p>
        <ul>{report.body.evidence.map((line) => <li key={line}>{line}</li>)}</ul>
        <p>Istota odhadu: {report.body.confidence}. Viditeľné body nie sú dôkazom konkrétnej emócie.</p>
      </>}
      {mode !== "photo" && <>
        <h4>Zvuky a ich časové súvislosti</h4>
        {report.audioAvailable ? (report.soundEvents.length ? report.soundEvents.map((e, i) =>
          <div className={styles.moment} key={i}>
            <strong>{timeLabel(e.start)} – {timeLabel(e.end)} · {e.label}</strong>
            {!!e.phases.length && <ul>
              <li>Pred zvukom: {e.phases[0]}</li>
              <li>Počas zvuku: {e.phases[1]}</li>
              <li>Po zvuku: {e.phases[2]}</li>
              <li>{faceMotionEvidence(e.faceMotion)}</li>
              {e.faceMotion?.tracks.filter(t=>t.interval).map(t=>
                <li key={t.id}>Stopa {t.id}: zmena kontúry v intervale {Math.max(0,t.interval![0]-offset).toFixed(2)}–{Math.max(0,t.interval![1]-offset).toFixed(2)} s (vzorkované snímky).</li>
              )}
            </ul>}
          </div>) : <p>V analyzovanej stope sa nepotvrdil psí zvuk.</p>)
          : <p>Zvuk nebol dostupný na vyhodnotenie.</p>}
      </>}
      {!!report.segments.length && <>
        <h4>Priebeh celého záznamu, aj bez štekotu</h4>
        {report.segments.map((s) => <div key={s.start} className={styles.moment}>
          {seek ? <button className={styles.secondary} type="button" onClick={() => seek(s.start)}>
            {timeLabel(s.start)} – {timeLabel(s.end)}
          </button> : <strong>{timeLabel(s.start)} – {timeLabel(s.end)}</strong>}
          <p>{s.picture}</p>
          {s.visibleSignals.map((signal) => <p key={signal}>{signal}</p>)}
          <small>{!report.audioAvailable ? "Zvuk nevyhodnotený" : s.sounds.length
            ? [...new Set(s.sounds)].join(", ") : "Bez potvrdeného psieho zvuku"}</small>
        </div>)}
      </>}
      <p><small>Pokrytie snímok nie je presnosť odhadu zámeru. Nezachytený signál neznamená jeho neprítomnosť.</small></p>
    </section>
  );
}

