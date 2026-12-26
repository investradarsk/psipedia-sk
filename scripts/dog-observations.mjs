import { DatabaseSync } from "node:sqlite";
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function openObservations(path) {
  const db = new DatabaseSync(path);
  if (![0, 2].includes(db.prepare("PRAGMA user_version").get().user_version))
    throw Error("Incompatible schema");
  db.exec(readFileSync(new URL("./dog-observations.sql", import.meta.url), "utf8"));
  return db;
}
export function importObservation(db, record) {
  const v = record.observation;
  if (
    v?.schema !== "psipedia.observation/2" ||
    v.training !== false ||
    v.review !== "unverified" ||
    v.pipeline !== "local-17-v2"
  )
    throw Error("Unsupported observation");
  const { visual, sounds } = v.machine;
  if (
    !Array.isArray(visual) ||
    visual.length > 132 ||
    !Array.isArray(sounds) ||
    sounds.length > 124
  )
    throw Error("Invalid sample count");
  const ms = (s) => {
    if (!Number.isFinite(s) || s < 0) throw Error("Invalid timestamp");
    return Math.round(s * 1000);
  };
  const label = (s) => {
    if (typeof s !== "string" || !/^[-a-zA-Z0-9_ ]{1,32}$/.test(s)) throw Error("Invalid category");
    return s;
  };
  const scalar = (n) => (Number.isFinite(n) ? n : null);
  db.exec("BEGIN");
  try {
    const id = db
      .prepare(
        "INSERT INTO observation_v2(pipeline,duration_ms,offset_ms,context,reported_dogs) VALUES(?,?,?,?,?)",
      )
      .run(
        v.pipeline,
        ms(record.duration),
        ms(v.offset),
        label(record.context),
        v.user.dogCount ?? null,
      ).lastInsertRowid;
    const insert = db.prepare(
      "INSERT INTO measurement_v2(observation,start_ms,end_ms,kind,payload) VALUES(?,?,?,?,?)",
    );
    const note = db.prepare(
      "INSERT INTO annotation_v2(measurement,provenance,reviewer,label,revision) VALUES(?,'user','local',?,1)",
    );
    for (const row of visual) {
      const dogs = row.dogs.map((d) => ({
        track: scalar(d.track),
        posture: d.posture ? label(d.posture) : null,
        points: d.points.filter((n) => Number.isInteger(n) && n >= 0 && n < 17),
        angle: scalar(d.geometry?.headAngle),
      }));
      insert.run(id, ms(row.time), ms(row.time), "body", JSON.stringify(dogs));
      if (row.scene)
        insert.run(id, ms(row.time), ms(row.time), "scene", JSON.stringify(row.scene.map(label)));
    }
    for (const [i, s] of sounds.entries()) {
      if (!(s.end > s.start)) throw Error("Empty sound");
      const key = insert.run(
        id,
        ms(s.start),
        ms(s.end),
        "sound",
        JSON.stringify({
          vocal: label(s.vocal),
          db: scalar(s.peakDb),
          pitch: scalar(s.periodicHz),
          dominant: scalar(s.acoustic?.dominantHz),
        }),
      ).lastInsertRowid;
      const cues = v.user.momentCues?.[i]?.map(label) ?? [];
      if (cues.length) note.run(key, JSON.stringify(cues));
    }
    const reaction = insert.run(id, 0, ms(record.duration), "reaction", "{}").lastInsertRowid;
    note.run(
      reaction,
      JSON.stringify({
        rating: record.profile?.rating ? label(record.profile.rating) : null,
        correction: record.profile?.correctedContext
          ? label(record.profile.correctedContext)
          : null,
        cues: v.user.bodyCues.map(label),
      }),
    );
    db.exec("COMMIT");
    return id;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [path, action, ...args] = process.argv.slice(2);
  if (!path || !["import", "review", "quality"].includes(action))
    throw Error("Use DATABASE import FILE | review MEASUREMENT REVIEWER LABEL | quality");
  const db = openObservations(path);
  try {
    if (action === "import") {
      if (statSync(args[0]).size > 2_000_000) throw Error("Record too large");
      console.log(importObservation(db, JSON.parse(readFileSync(args[0], "utf8"))));
    } else if (action === "review") {
      const [id, reviewer, label] = args;
      db.prepare(
        "INSERT INTO annotation_v2(measurement,provenance,reviewer,label,revision) SELECT ?,'reviewer',?,?,COALESCE(MAX(revision),0)+1 FROM annotation_v2 WHERE measurement=? AND reviewer=? AND provenance='reviewer'",
      ).run(Number(id), reviewer, label, Number(id), reviewer);
    } else console.table(db.prepare("SELECT * FROM quality_v2").all());
  } finally {
    db.close();
  }
}
