/** Measured geometry only. Image-plane projections are not joint loading,
 * muscle activation, gaze direction or ground truth emotion. */
import type { BodyDetection } from "./dog-voice-body-client";
export type DetailedSample = {
  at: number;
  dog: BodyDetection;
  aspect?: number;
};
type P = { x: number; y: number };
const labels = [
  "Ľavé oko",
  "Pravé oko",
  "Nos",
  "Krk",
  "Koreň chvosta",
  "Ľavé rameno",
  "Ľavý lakeť",
  "Ľavá predná labka",
  "Pravé rameno",
  "Pravý lakeť",
  "Pravá predná labka",
  "Ľavé bedro",
  "Ľavé koleno",
  "Ľavá zadná labka",
  "Pravé bedro",
  "Pravé koleno",
  "Pravá zadná labka",
];
const valid = (p: { x: number; y: number; score: number }) =>
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1 &&
  p.score >= 0.55;
function points(sample: DetailedSample) {
  const out = new Map<number, P>();
  for (const p of sample.dog.anatomy?.points ?? [])
    if (valid(p) && Number.isInteger(p.id) && p.id >= 0 && p.id < 17)
      out.set(p.id, { x: p.x * (sample.aspect ?? 1), y: p.y });
  return out;
}
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const round = (n: number) => Math.round(n * 10) / 10;
const angle = (a: P, b: P, c: P) => {
  const u = { x: a.x - b.x, y: a.y - b.y },
    v = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  if (d < 0.00004) return null;
  return (
    (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / d))) * 180) /
    Math.PI
  );
};
export function detailedMeasurements(samples: readonly DetailedSample[]) {
  const landmarkCounts = labels.map((label, id) => ({
    label,
    id,
    count: samples.filter((s) => points(s).has(id)).length,
    total: samples.length,
  }));
  const measures: { label: string; unit: string; values: number[] }[] = [];
  const add = (
    label: string,
    unit: string,
    value: (m: Map<number, P>) => number | null,
  ) => {
    const values = samples.flatMap((s) => {
      if (!Number.isFinite(s.aspect) || (s.aspect ?? 0) <= 0) return [];
      const n = value(points(s));
      return n !== null && Number.isFinite(n) ? [n] : [];
    });
    if (values.length) measures.push({ label, unit, values });
  };
  const requirePoints = (m: Map<number, P>, ids: number[]) => {
    const p = ids.map((id) => m.get(id));
    return p.every(Boolean) ? (p as P[]) : null;
  };
  const withPoints =
    (ids: number[], fn: (p: P[]) => number | null) => (m: Map<number, P>) => {
      const p = requirePoints(m, ids);
      return p ? fn(p) : null;
    };
  const norm = (a: P, b: P, c: P, d: P) =>
    dist(c, d) > 0.025 ? (100 * dist(a, b)) / dist(c, d) : null;
  const limbs = [
    [5, 6, 7],
    [8, 9, 10],
    [11, 12, 13],
    [14, 15, 16],
  ] as const;
  const limbLabels = [
    "Ľavý predný lakeť",
    "Pravý predný lakeť",
    "Ľavé zadné koleno",
    "Pravé zadné koleno",
  ];
  limbs.forEach((ids, i) =>
    add(
      limbLabels[i],
      "°",
      withPoints([...ids], ([a, b, c]) => angle(a, b, c)),
    ),
  );
  limbs.forEach((ids, i) =>
    add(
      [
        "Ľavá predná končatina",
        "Pravá predná končatina",
        "Ľavá zadná končatina",
        "Pravá zadná končatina",
      ][i],
      " % dĺžky osi trupu",
      withPoints([ids[0], ids[2], 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
    ),
  );
  add(
    "Nos voči krku a osi trupu",
    "°",
    withPoints([2, 3, 4], ([a, b, c]) => angle(a, b, c)),
  );
  add(
    "Vzdialenosť nosa od krku",
    " % dĺžky osi trupu",
    withPoints([2, 3, 4], ([a, b, c]) => norm(a, b, b, c)),
  );
  add(
    "Rozostup očí",
    " % dĺžky osi trupu",
    withPoints([0, 1, 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
  );
  add(
    "Vzdialenosť nosa od stredu očí",
    " % rozostupu očí",
    withPoints([0, 1, 2], ([a, b, c]) => norm(mid(a, b), c, a, b)),
  );
  add(
    "Rozostup predných labiek",
    " % dĺžky osi trupu",
    withPoints([7, 10, 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
  );
  add(
    "Rozostup zadných labiek",
    " % dĺžky osi trupu",
    withPoints([13, 16, 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
  );
  add(
    "Rozostup ramien",
    " % dĺžky osi trupu",
    withPoints([5, 8, 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
  );
  add(
    "Rozostup bedier",
    " % dĺžky osi trupu",
    withPoints([11, 14, 3, 4], ([a, b, c, d]) => norm(a, b, c, d)),
  );
  return {
    landmarkCounts,
    measures: measures.map(({ label, unit, values }) => {
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return {
        label,
        unit,
        count: values.length,
        total: samples.length,
        median: round(
          sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
        ),
        min: round(sorted[0]),
        max: round(sorted.at(-1)!),
      };
    }),
  };
}
/** Reference observation vocabulary, not model detections or an emotion dictionary.
 * Each item names the required visible evidence and possible contextual meaning.
 * DogFACS is an observational code system, not a validated emotion classifier. */
export const facialSignalSources = {
  dogfacs: "https://animalfacs.github.io/DogFACS/",
  reward: "https://doi.org/10.1038/s41598-019-55714-6",
  validation: "https://doi.org/10.1007/s10071-021-01532-1",
  appeasement: "https://doi.org/10.1007/s10071-023-01742-9",
  play: "https://doi.org/10.1098/rsos.150505",
  audience: "https://doi.org/10.1038/s41598-022-13566-7",
} as const;
type Signal = {
  code: string;
  region: string;
  label: string;
  requirement: string;
  interpretation: string;
  source: keyof typeof facialSignalSources;
};
export const facialSignals: readonly Signal[] = [
  {
    code: "AU101",
    region: "Oči a čelo",
    label: "Zdvih vnútorného obočia",
    requirement: "vnútorný okraj obočia v pohybe voči očam",
    interpretation:
      "Môže súvisieť s pozornosťou; nie je automatickým dôkazom smútku.",
    source: "dogfacs",
  },
  {
    code: "AU143",
    region: "Oči a čelo",
    label: "Zatvorenie očí",
    requirement: "horné aj dolné viečka; čas trvania",
    interpretation:
      "Môže ísť o odpočinok, žmurkanie, svetelný podnet alebo nepríjemný pocit.",
    source: "dogfacs",
  },
  {
    code: "AU145",
    region: "Oči a čelo",
    label: "Žmurknutie",
    requirement: "rýchle zavretie a otvorenie viečok",
    interpretation:
      "Pozorované aj pri nereaktívnom správaní; nie iba pri konflikte.",
    source: "appeasement",
  },
  {
    code: "gaze",
    region: "Oči a čelo",
    label: "Smer očí a fixácia",
    requirement: "dúhovka/zrenica, očné okraje a sledovaný objekt",
    interpretation: "Pozornosť k objektu, nie sama osebe hrozba ani úmysel.",
    source: "dogfacs",
  },
  {
    code: "sclera",
    region: "Oči a čelo",
    label: "Viditeľné očné bielko",
    requirement: "očný okraj, dúhovka, viditeľná skléra, uhol hlavy",
    interpretation: "Ešte treba zohľadniť polohu hlavy, plemeno a situáciu.",
    source: "dogfacs",
  },
  {
    code: "EAD101",
    region: "Uši",
    label: "Uši dopredu",
    requirement: "korene aj okraje oboch ušníc, východisková poloha",
    interpretation:
      "Môže sprevádzať orientáciu na podnet; nie sama osebe radosť ani hrozba.",
    source: "dogfacs",
  },
  {
    code: "EAD102",
    region: "Uši",
    label: "Uši bližšie k sebe",
    requirement: "obidva korene, smer a zmena vzdialenosti",
    interpretation:
      "V štúdii odmien častejšie pri očakávaní odmeny; nie univerzálny ukazovateľ.",
    source: "reward",
  },
  {
    code: "EAD103",
    region: "Uši",
    label: "Uši pritlačené",
    requirement: "pohyb ušníc smerom k hlave oproti vlastnému normálu",
    interpretation:
      "V štúdii odmien častejšie pri frustrácii; môže mať rozličné príčiny.",
    source: "reward",
  },
  {
    code: "EAD104",
    region: "Uši",
    label: "Otočenie ušníc",
    requirement: "korene a tvar ušníc, vhodný uhol",
    interpretation:
      "Orientácia na podnet alebo zmena pozornosti; závisí od anatómie plemena.",
    source: "audience",
  },
  {
    code: "EAD105",
    region: "Uši",
    label: "Uši spustené",
    requirement: "korene, okraje, špičky a individuálna poloha",
    interpretation: "Bez ďalších signálov sa význam nedá jednoznačne určiť.",
    source: "validation",
  },
  {
    code: "AU109+110",
    region: "Nos a pysky",
    label: "Vrásnenie nosa a zdvih horného pysku",
    requirement: "povrch nosa, zmeny kože, horný pysk",
    interpretation:
      "Môže byť súčasťou varovného prejavu; potrebuje súvislosti a ďalšie dôkazy.",
    source: "dogfacs",
  },
  {
    code: "AU110",
    region: "Nos a pysky",
    label: "Zdvih horného pysku",
    requirement: "horný pysk voči nosu, zuby a zmena oproti pokoju",
    interpretation:
      "Samostatná klasifikácia má obmedzenú spoľahlivosť aj medzi pozorovateľmi.",
    source: "validation",
  },
  {
    code: "AU12",
    region: "Nos a pysky",
    label: "Stiahnutie kútikov",
    requirement: "oba kútiky, smer ich pohybu, profil papule",
    interpretation:
      "Samo osebe nerozlišuje frustráciu od pozitívneho očakávania.",
    source: "validation",
  },
  {
    code: "AU116",
    region: "Nos a pysky",
    label: "Pokles dolného pysku",
    requirement: "dolný pysk a obrys čeľuste",
    interpretation: "Anatomický pohyb, nie samostatná emócia.",
    source: "dogfacs",
  },
  {
    code: "AU118",
    region: "Nos a pysky",
    label: "Vysunutie alebo našpúlenie pyskov",
    requirement: "obrys oboch pyskov v čase",
    interpretation: "Signál treba vyhodnotiť spolu so zvukom a postojom.",
    source: "dogfacs",
  },
  {
    code: "AU25",
    region: "Papuľa a čeľusť",
    label: "Rozostúpenie pyskov",
    requirement: "horný/dolný pysk, viditeľná medzera",
    interpretation:
      "Častejšie pri frustrácii v konkrétnej štúdii; môže sprevádzať dych, štekot či hru.",
    source: "reward",
  },
  {
    code: "AU26",
    region: "Papuľa a čeľusť",
    label: "Pokles čeľuste",
    requirement: "spodná čeľusť, horný pysk a relatívna medzera",
    interpretation:
      "Pri frustrácii v experimentálnom kontexte, ale aj pri bežnom otváraní papule.",
    source: "reward",
  },
  {
    code: "AU27",
    region: "Papuľa a čeľusť",
    label: "Široké otvorenie papule",
    requirement: "obrys čeľuste a kútikov, postup otvárania",
    interpretation: "Treba odlíšiť zívanie, hru, dychčanie a vokalizáciu.",
    source: "dogfacs",
  },
  {
    code: "AD19",
    region: "Jazyk",
    label: "Viditeľný jazyk",
    requirement: "skutočná segmentácia jazyka, nie odhad podľa nosa",
    interpretation:
      "Môže súvisieť s dychčaním, lízaním alebo iným správaním; samotný jazyk nerozlišuje emócie.",
    source: "validation",
  },
  {
    code: "AD37",
    region: "Jazyk",
    label: "Olíznutie pyskov",
    requirement: "časový pohyb jazyka cez okraj pysku",
    interpretation:
      "Súvisí aj s nereaktívnym správaním, môže sa vyskytovať mimo konfliktu.",
    source: "appeasement",
  },
  {
    code: "AD137",
    region: "Jazyk",
    label: "Olíznutie nosa",
    requirement: "jazyk dosiahne nos a následne sa stiahne",
    interpretation:
      "Častejšie pri frustrácii v experimentálnych podmienkach; nie jednoznačný stres.",
    source: "reward",
  },
  {
    code: "AD34",
    region: "Papuľa a čeľusť",
    label: "Vydýchnutie cez papuľu",
    requirement: "časovo zosúladený dych a pohyb pyskov",
    interpretation: "Opis akcie, nie rozpoznaná emócia.",
    source: "dogfacs",
  },
  {
    code: "AD35",
    region: "Papuľa a čeľusť",
    label: "Nasávací pohyb pyskov",
    requirement: "krátky sled pohybu pyskov, vhodný uhol",
    interpretation: "Opis pohybu, význam závisí od situácie.",
    source: "dogfacs",
  },
  {
    code: "play-face",
    region: "Papuľa a čeľusť",
    label: "Uvoľnená otvorená papuľa pri hre",
    requirement: "obrys uvoľnenej papule, zmena postoja a sociálna interakcia",
    interpretation:
      "Pri pozorovanej hre je jedna zo zložiek hravej komunikácie; bez interakcie nie je dôkazom hry.",
    source: "play",
  },
  {
    code: "head-turn",
    region: "Hlava",
    label: "Odvrátenie hlavy",
    requirement: "časový pohyb hlavy voči potvrdenému aktérovi",
    interpretation:
      "V experimentálnej hrozbe súviselo s nereaktívnym správaním; môže byť aj zmena pozornosti.",
    source: "appeasement",
  },
];
