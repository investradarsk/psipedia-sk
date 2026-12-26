"use client";
import { useMemo } from "react";
import type { BodyFrame } from "@/lib/dog-voice-body-client";
import type { AudioTrace } from "@/lib/dog-communication-sound";
import { timeLabel, type VocalEvent, vocalNames } from "@/lib/dog-voice-lab";
import { visualTimeline } from "@/lib/dog-communication-motion";
import { postureLabels } from "@/lib/dog-voice-anatomy-client";
import { sceneNames } from "@/lib/dog-voice-body";
import styles from "./dog-communication-review.module.css";

export function CommunicationReview({
  frames,
  offset,
  aspect,
  events,
  trace,
  time,
  duration,
  seek,
  disabled,
}: {
  frames: BodyFrame[];
  offset: number;
  aspect: number;
  events: VocalEvent[];
  trace: AudioTrace;
  time: number;
  duration: number;
  seek: (at: number) => void;
  disabled: boolean;
}) {
  const rows = useMemo(() => visualTimeline(frames, offset, aspect), [frames, offset, aspect]);
  const current = rows.findLastIndex((r) => r.time <= time);
  const { amplitude, pitch } = useMemo(() => {
    let amplitude = "",
      pitch = "",
      continuous = false;
    for (const p of trace) {
      const x = Math.round((1000 * p.at) / duration);
      amplitude += (amplitude ? "L" : "M") + x + " " + Math.max(3, Math.min(96, -(p.db ?? -96)));
      if (p.hz === null) {
        continuous = false;
        continue;
      }
      pitch += (continuous ? "L" : "M") + x + " " + (96 - (90 * p.hz) / 1200);
      continuous = true;
    }
    return { amplitude, pitch };
  }, [trace, duration]);
  const point = trace[Math.floor(time * 20)];
  if (!(duration > 0) || (!rows.length && !trace.length)) return null;
  return (
    <section className={styles.review} aria-label="Priebeh pozorovaní">
      <header>
        <h3>Priebeh pozorovaní</h3>
        <time>{timeLabel(time)}</time>
      </header>
      {!!trace.length && (
        <>
          <div className={styles.legend}>
            <span>Úroveň · {point?.db == null ? "—" : point.db + " dBFS"}</span>
            <span>Periodicita · {point?.hz ? point.hz + " Hz" : "—"}</span>
          </div>
          <div className={styles.plot}>
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
              {events.map((e, i) => (
                <rect
                  key={i}
                  x={(1000 * e.start) / duration}
                  width={(1000 * (e.end - e.start)) / duration}
                  height={100}
                  fill="#ffffff15"
                />
              ))}
              <path d={amplitude} stroke="#79e3bc" />
              <path d={pitch} stroke="#ffce76" />
              <line
                x1={(time / duration) * 1000}
                x2={(time / duration) * 1000}
                y2="100"
                stroke="white"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <input
              type="range"
              min="0"
              max={duration}
              value={time}
              step=".05"
              aria-label="Prejsť na čas v grafe"
              disabled={disabled}
              onChange={(e) => seek(Number(e.currentTarget.value))}
            />
          </div>
          <small>
            Zelená čiara ukazuje úroveň nahrávky od −96 do 0 dBFS. Žltá zobrazuje odhad základnej
            frekvencie v pásme 80–1 200 Hz, aj pri iných zvukoch. Svetlé úseky sú možné psie
            prejavy.
          </small>
          {!!events.length && (
            <div className={styles.jumps}>
              {events.map((e, i) => (
                <button type="button" disabled={disabled} key={i} onClick={() => seek(e.start)}>
                  {timeLabel(e.start)} · {vocalNames[e.vocal]}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {!!rows.length && (
        <>
          <h4>Čo sa menilo v obraze</h4>
          <small>
            Stopa spája susedné detekcie. Pri prekrytí môže ten istý pes dostať nové číslo. Rozostup
            platí len v rovine obrazu. Posun labiek meriame voči trupu v násobkoch jeho dĺžky.
          </small>
          <div className={styles.rows}>
            {rows.map((row, i) => (
              <button
                key={i}
                disabled={disabled}
                type="button"
                aria-current={current === i ? "time" : undefined}
                onClick={() => seek(row.time)}
              >
                <time>{timeLabel(row.time)}</time>
                <span>
                  {row.cut && <b>Výrazná zmena záberu · </b>}
                  {!row.dogs.length && "Pes nezachytený"}
                  {row.dogs.map((d) => (
                    <span key={d.track}>
                      Stopa {d.track} · {d.posture ? postureLabels[d.posture] : "postoj neurčený"} ·{" "}
                      {d.points.length}/17 bodov
                      {d.change?.angle != null &&
                        " · zmena uhla hlavy voči trupu " + d.change.angle + "°"}
                      {d.change?.paws.map((v, k) =>
                        v == null ? null : (
                          <small key={k}>
                            {" "}
                            · {["ľavá predná", "pravá predná", "ľavá zadná", "pravá zadná"][k]}{" "}
                            {v.toFixed(2)}
                          </small>
                        ),
                      )}
                    </span>
                  ))}
                  {row.trend && <b>{row.trend}</b>}
                  {row.scene?.length ? (
                    <small>
                      {row.scene.map((x) => sceneNames[x]).join(" · ")} (návrh detektora)
                    </small>
                  ) : null}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
