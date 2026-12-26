import type { Context, VocalEvent } from "./dog-voice-lab";
import { breedCautions } from "./dog-breed-cautions.ts";
import {
  displacementCluster,
  interpretKeypoints,
  type Keypoint,
  type QuadrupedKeypoint,
} from "./dog-voice-evidence.ts";

/** Visible evidence, not a calibrated model of emotions or speech. */
export const bodySignals = [
  ["bow", "Predná časť tela je nízko, zadok hore"],
  ["loose", "Uvoľnené telo a pružný pohyb"],
  ["reciprocal", "Psy sa striedajú, robia prestávky a obaja sa vracajú"],
  ["stiff", "Strnulé telo alebo náhle stuhnutie"],
  ["avoid", "Odvracia sa alebo sa snaží vzdialiť"],
  ["tucked", "Chvost je stiahnutý k telu"],
  ["earsBack", "Uši pritlačené dozadu"],
  ["lip", "Olizovanie pyskov alebo zívanie"],
  ["relaxed", "Uvoľnená papuľa a prirodzená poloha uší"],
  ["tailLoose", "Chvost sa hýbe voľne a celé telo je mäkké"],
  ["tailStiff", "Chvost je vysoko, tuhý alebo sa hýbe len krátko a rýchlo"],
  ["weightForward", "Váha tela je dopredu a pes sa uprene pozerá"],
  ["weightBack", "Váha tela je dozadu, pes sa krčí alebo cúva"],
  ["whaleEye", "Vidno bielko oka pri odvrátenej hlave"],
  ["piloerection", "Srsť na chrbte alebo kohútiku je naježená"],
  ["pawLift", "Jedna predná labka je zdvihnutá"],
  ["headTurn", "Pes odvracia hlavu alebo pohľad"],
] as const;
export type BodySignal = (typeof bodySignals)[number][0];
export function interpretBody(signals: readonly BodySignal[], breed = "") {
  const has = (id: BodySignal) => signals.includes(id);
  const labels = new Map<string, string>(bodySignals);
  const evidence = signals.map((signal) => labels.get(signal) ?? signal);
  evidence.push(...displacementCluster(signals).evidence);
  evidence.push(...breedCautions(breed));
  const concern =
    has("stiff") ||
    has("avoid") ||
    has("tucked") ||
    has("tailStiff") ||
    has("weightForward") ||
    has("weightBack") ||
    has("whaleEye") ||
    has("piloerection");
  const play = has("bow") && (has("loose") || has("reciprocal") || has("tailLoose"));
  const finish = (
    title: string,
    detail: string,
    confidence: "nízka" | "stredná",
    alternative: string,
  ) => ({ title, detail, confidence, alternative, evidence });
  if (concern)
    return finish(
      play ? "Zmiešané signály" : "Možný nepokoj alebo potreba odstupu",
      "Viditeľné znaky môžu sprevádzať neistotu alebo napätie. Doprajte psovi priestor; nevyvodzujte bezpečnosť iba zo záberu. Vrtieci chvost pri tuhom tele, naježení a tvrdom pohľade nie je dôkaz priateľskosti.",
      signals.length >= 3 ? "stredná" : "nízka",
      "Môže ísť aj o silné vzrušenie, frustráciu alebo reakciu na podnet mimo záberu. Pri eskalácii kontakt ukončite a zvážte trénera alebo veterinára.",
    );
  if (play)
    return finish(
      "Možná výzva na hru",
      "Hracia úklona a uvoľnený pohyb spolu podporujú túto interpretáciu. Sledujte aj reakciu druhého psa, prestávky a dobrovoľné striedanie rolí.",
      "stredná",
      "Ak druhý pes ustupuje, stuhne alebo sa prestane vracať, môže žiadať prestávku napriek hracej úklone prvého psa.",
    );
  if (has("bow"))
    return finish(
      "Postoj pripomína hraciu úklonu",
      "Bez následnej reakcie a pohybu nemožno potvrdiť zámer.",
      "nízka",
      "Môže ísť aj o naťahovanie, neistotu alebo prípravu na pohyb iným smerom.",
    );
  if (has("earsBack") || has("lip") || has("pawLift") || has("headTurn"))
    return finish(
      "Signály vyžadujú kontext",
      "Odvrátenie hlavy, oblizovanie, zívanie či zdvihnutá labka môžu sprevádzať neistotu alebo snahu situáciu upokojiť, ale majú aj iné príčiny. Samostatne neukazujú spoľahlivo emocionálny stav.",
      "nízka",
      "Môže ísť o bežný pohyb, očakávanie, pach, únavu alebo zdravotný problém.",
    );
  if ((has("loose") || has("tailLoose")) && has("relaxed"))
    return finish(
      "Možné uvoľnenie",
      "Kombinácia pozorovaných signálov je zlučiteľná s uvoľneným držaním tela.",
      "stredná",
      "Aj uvoľnene vyzerajúci pes môže zmeniť reakciu pri priblížení alebo dotyku; sledujte, či môže dobrovoľne odísť.",
    );
  return finish(
    "Nedostatok podkladov",
    "Z dostupných znakov sa zatiaľ nedá rozumne určiť, čo pes komunikuje.",
    "nízka",
    "Označte viac súčasne viditeľných znakov a doplňte, čo sa dialo pred záznamom.",
  );
}

/** Automatically measured scene geometry. No identity tracking or anatomical pose inference. */
export function summarizeBodyScene(
  frames: readonly {
    at?: number;
    dogs: readonly {
      box: { x: number; y: number; w: number; h: number };
      anatomy?: { points: readonly { id: number }[]; posture: "sit" | "stand" | "lie" | null };
      keypoints?: Partial<Record<QuadrupedKeypoint, Keypoint>>;
    }[];
  }[],
  context: string,
) {
  const withDogs = frames.filter((frame) => frame.dogs.length > 0);
  const together = frames.filter((frame) => frame.dogs.length >= 2).length;
  const evidence: string[] = [];
  if (!withDogs.length)
    return {
      title: "Psa sa nepodarilo spoľahlivo nájsť",
      detail:
        "Z obrazu nemožno vyvodiť zámer. Skúste ostrejší záber, na ktorom je vidieť celé telo.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  evidence.push(`Pes v ${withDogs.length} z ${frames.length} analyzovaných snímok.`);
  const keypointFrame = withDogs.find((frame) => frame.dogs[0]?.keypoints);
  const keypoints = keypointFrame?.dogs[0]?.keypoints
    ? interpretKeypoints(keypointFrame.dogs[0].keypoints)
    : null;
  if (keypoints?.usable) {
    evidence.push(...keypoints.evidence);
    if (keypoints.playBow && !together)
      return {
        title: "Možná výzva na hru",
        detail:
          "Anatomické body ukazujú hraciu úklonu. Sledujte reakciu druhého psa alebo človeka, prestávky a dobrovoľné pokračovanie.",
        evidence,
        confidence: "stredná" as const,
        alternative:
          "Úklona môže byť aj naťahovaním; bez následného pohybu a reakcie zámer nepotvrdzuje.",
      };
  }
  if (together) {
    const multi = frames.filter((frame) => frame.dogs.length >= 2);
    const first = multi[0]?.at;
    const last = multi.at(-1)?.at;
    evidence.push(
      `Najmenej dva psy v ${together} snímkach` +
        (first !== undefined && last !== undefined
          ? `, prvý raz okolo ${first.toFixed(1)} s a naposledy okolo ${last.toFixed(1)} s`
          : "") +
        "; detektor nepozná ich totožnosť ani to, ktorý pes šteká.",
    );
  }
  if (frames.length > 1) {
    const single = frames.filter((frame) => frame.dogs.length === 1);
    const shifts: number[] = [];
    for (let i = 1; i < frames.length; i++) {
      if (frames[i - 1].dogs.length !== 1 || frames[i].dogs.length !== 1) continue;
      const a = frames[i - 1].dogs[0].box,
        b = frames[i].dogs[0].box;
      shifts.push(Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2));
    }
    if (
      single.length >= 4 &&
      shifts.length >= 3 &&
      shifts.filter((d) => d > 0.035).length >= shifts.length / 2
    )
      evidence.push("Poloha psa voči obrazu sa opakovane mení. Môže sa hýbať aj kamera.");
  }
  // A posture observation is distinct from an interpretation of intent.
  const singleView = frames.length === 1 && withDogs[0]?.dogs.length === 1;
  const observed = singleView ? withDogs[0].dogs[0].anatomy : undefined;
  if (observed?.posture) {
    const labels = { sit: "sed", stand: "stoj", lie: "ľah" } as const;
    evidence.push(
      `Odhad postoja: ${labels[observed.posture]}; lokalizované body ${observed.points.length} zo 17.`,
    );
    if (context === "unknown")
      return {
        title: `Odhad postoja: ${labels[observed.posture]}`,
        detail:
          "Tento postoj vychádza z viditeľných anatomických bodov. Sám osebe nepreukazuje emóciu ani konkrétny zámer psa.",
        evidence,
        confidence: "nízka" as const,
        alternative:
          "Doplňte situáciu alebo ďalšie viditeľné signály; rovnaký postoj môže mať viac príčin.",
      };
  }
  if (context === "play" && together)
    return {
      title: "Možná interakcia pri hre",
      detail:
        "Opis uvádza hru a v obraze sa našlo viac psov. Možnou komunikáciou je pozvanie pokračovať v hre, ale aj žiadosť o prestávku; rozhodujú hracia úklona, uvoľnenosť a dobrovoľné striedanie.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "play")
    return {
      title: "Možná komunikácia pri hre",
      detail:
        "Uvedená situácia je hra. Pes sa môže snažiť nadviazať alebo udržať kontakt; bez viditeľnej hracej úklony a uvoľneného pohybu to nemožno potvrdiť.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "alert")
    return {
      title: "Možná reakcia na vonkajší podnet",
      detail:
        "Opis naznačuje, že pes niečo zaregistroval. Zmena orientácie, postoja a napätia tela by pomohla rozlíšiť zvedavosť od neistoty.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "alone")
    return {
      title: "Možná reakcia na odlúčenie",
      detail:
        "Opis uvádza odlúčenie. Z jedného záberu nemožno potvrdiť stres; význam má opakované hľadanie človeka, nepokoj, odpočinok aj trvanie správania.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "distance")
    return {
      title: "Možná potreba priestoru",
      detail:
        "Opis naznačuje nepohodu alebo odstup. Overte odvracanie hlavy, stuhnutie a snahu vzdialiť sa; samy rámiky zámer nepotvrdzujú.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (context === "attention")
    return {
      title: "Možné vyhľadávanie kontaktu",
      detail:
        "Opis naznačuje kontakt s človekom. Sledujte dobrovoľné priblíženie, uvoľnený postoj a možnosť odísť.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  if (together)
    return {
      title: "Sociálna situácia medzi psami",
      detail:
        "V zábere je viac psov. Z ich polohy nemožno rozlíšiť hru od napätia; posúďte uvoľnený pohyb, prestávky a reakcie oboch.",
      evidence,
      confidence: "nízka" as const,
      alternative:
        "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
    };
  return {
    title: "Zámer psa zatiaľ neurčený",
    detail:
      "Rozpoznaný postoj a anatomické body sú uvedené pri snímke. Ani presný postoj sám nepreukazuje, čo pes komunikuje. Doplňte kontext alebo ďalšie viditeľné znaky.",
    evidence,
    confidence: "nízka" as const,
    alternative:
      "Z anatomických bodov nemožno priamo určiť držanie uší, pohyb celého chvosta ani napätie svalov; význam dopĺňajú viditeľné signály a kontext.",
  };
}

/** Combine measured calls with context and explicitly supplied body cues.
 * Image bounding boxes alone do not contribute a behavioural claim.
 */
export function combineDogCommunication(
  events: readonly VocalEvent[],
  context: Context,
  cues: readonly BodySignal[],
  visualAvailable: boolean,
) {
  const has = (cue: BodySignal) => cues.includes(cue);
  const known = (kind: VocalEvent["vocal"]) => events.some((event) => event.vocal === kind);
  const evidence = [
    events.length
      ? "Rozpoznané zvukové úseky: " + events.length
      : "Bez spoľahlivo rozpoznaného psieho zvuku.",
    visualAvailable
      ? "Pes rozpoznaný v obraze; presný postoj vyžaduje ďalšie údaje."
      : "Bez vyhodnoteného obrazu.",
    ...(cues.length ? [`Viditeľné znaky označil používateľ: ${cues.length}.`] : []),
  ];
  if (has("avoid") || has("stiff") || has("tucked"))
    return {
      title: "Možný nepokoj alebo žiadosť o odstup",
      detail:
        "Označené znaky tela upozorňujú na nepohodu alebo napätie. Aj počas hry je dôležité rešpektovať prestávky a možnosť odísť.",
      evidence,
    };
  if (has("bow") && (has("loose") || has("reciprocal")))
    return {
      title: "Možné pozvanie na hru",
      detail:
        "Označená hracia úklona a uvoľnenosť či striedanie rolí podporujú hru. Štekot alebo vrčanie môžu byť súčasťou hry; samotný zvuk nestačí.",
      evidence,
    };
  if (events.length && context === "play")
    return {
      title: "Možná komunikácia pri hre",
      detail:
        "Opis uvádza hru. Skontrolujte, či je telo pružné, psy sa striedajú a dobrovoľne pokračujú; bez týchto znakov nemožno odlíšiť hru od napätia.",
      evidence,
    };
  if (events.length && context === "alert")
    return {
      title: "Možná reakcia na podnet",
      detail:
        "Zvuk a uvedený kontext môžu ukazovať, že pes niečo zaregistroval. Reč tela pomôže odlíšiť zvedavosť od nepohody.",
      evidence,
    };
  if (events.length && context === "alone")
    return {
      title: "Možné vyhľadávanie kontaktu",
      detail:
        "Opis uvádza odlúčenie. Všímajte si, či pes hľadá kontakt, chodí nepokojne alebo sa vie upokojiť. Samotný zvuk nepotvrdzuje separačnú úzkosť.",
      evidence,
    };
  if (events.length && (context === "distance" || known("growl")))
    return {
      title: "Možná potreba priestoru",
      detail:
        "Vrčanie môže sprevádzať hru, nepohodu alebo žiadosť o odstup. Bez ďalších znakov voľte rešpektujúci odstup a nevyvodzujte agresiu.",
      evidence,
    };
  if (events.length && (context === "attention" || known("whimper")))
    return {
      title: "Možné očakávanie alebo vyhľadávanie kontaktu",
      detail:
        "Kňučanie a iné volania môžu súvisieť s očakávaním, sociálnym kontaktom alebo nepohodou. Rozhoduje situácia pred zvukom a po ňom.",
      evidence,
    };
  return {
    title: events.length
      ? "Psí zvuk rozpoznaný, zámer neurčený"
      : "Nedostatok podkladov na interpretáciu",
    detail:
      "Z dostupného záznamu nemožno dôveryhodne určiť, čo pes komunikuje. Opíšte situáciu alebo doplňte viditeľné znaky.",
    evidence,
  };
}
