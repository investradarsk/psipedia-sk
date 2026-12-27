"use client";
import { useMemo } from "react";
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
            <p>{track.postures.length
              ? "Odhady postoja: " + track.postures.map((p) => p.posture + " (" + p.count + " snímok)").join(", ")
              : "Postoj sa nepodarilo potvrdiť."}</p>
          </details>
        )) : <p>Na samostatné hodnotenie anatomických oblastí chýba sledovaná stopa.</p>}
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
