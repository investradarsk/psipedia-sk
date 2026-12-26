import type { Context, VocalEvent } from "./dog-voice-lab";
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
] as const;
export type BodySignal = (typeof bodySignals)[number][0];
export function interpretBody(signals: readonly BodySignal[]) {
  const has = (id: BodySignal) => signals.includes(id);
  const concern = has("stiff") || has("avoid") || has("tucked");
  const play = has("bow") && (has("loose") || has("reciprocal"));
  if (concern)
    return {
      title: play ? "Zmiešané signály" : "Možný nepokoj alebo potreba odstupu",
      detail:
        "Viditeľné znaky môžu sprevádzať neistotu alebo napätie. Doprajte psovi priestor; nevyvodzujte bezpečnosť iba zo záberu.",
    };
  if (play)
    return {
      title: "Možná výzva na hru",
      detail:
        "Hracia úklona a uvoľnený pohyb spolu podporujú túto interpretáciu. Sledujte aj reakciu druhého psa.",
    };
  if (has("bow"))
    return {
      title: "Postoj pripomína hraciu úklonu",
      detail: "Bez následnej reakcie a pohybu nemožno potvrdiť zámer.",
    };
  if (has("earsBack") || has("lip"))
    return {
      title: "Signály vyžadujú kontext",
      detail:
        "Tieto pohyby môžu mať viac príčin. Samostatne neukazujú spoľahlivo emocionálny stav.",
    };
  if (has("loose") && has("relaxed"))
    return {
      title: "Možné uvoľnenie",
      detail: "Kombinácia pozorovaných signálov je zlučiteľná s uvoľneným držaním tela.",
    };
  return {
    title: "Nedostatok podkladov",
    detail: "Z dostupných znakov sa zatiaľ nedá rozumne určiť, čo pes komunikuje.",
  };
}

/** Automatically measured scene geometry. No identity tracking or anatomical pose inference. */
export function summarizeBodyScene(
  frames: readonly { dogs: readonly { box: { x: number; y: number; w: number; h: number } }[] }[],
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
    };
  evidence.push(`Pes v ${withDogs.length} z ${frames.length} analyzovaných snímok.`);
  if (together)
    evidence.push(`Najmenej dva psy v ${together} snímkach; detektor nepozná ich totožnosť.`);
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
  if (context === "play" && together)
    return {
      title: "Možná interakcia pri hre",
      detail:
        "Opis uvádza hru a v obraze sa našlo viac psov. Možnou komunikáciou je pozvanie pokračovať v hre, ale aj žiadosť o prestávku; rozhodujú hracia úklona, uvoľnenosť a dobrovoľné striedanie.",
      evidence,
    };
  if (context === "play")
    return {
      title: "Možná komunikácia pri hre",
      detail:
        "Uvedená situácia je hra. Pes sa môže snažiť nadviazať alebo udržať kontakt; bez viditeľnej hracej úklony a uvoľneného pohybu to nemožno potvrdiť.",
      evidence,
    };
  if (context === "alert")
    return {
      title: "Možná reakcia na vonkajší podnet",
      detail:
        "Opis naznačuje, že pes niečo zaregistroval. Zmena orientácie, postoja a napätia tela by pomohla rozlíšiť zvedavosť od neistoty.",
      evidence,
    };
  if (context === "alone")
    return {
      title: "Možná reakcia na odlúčenie",
      detail:
        "Opis uvádza odlúčenie. Z jedného záberu nemožno potvrdiť stres; význam má opakované hľadanie človeka, nepokoj, odpočinok aj trvanie správania.",
      evidence,
    };
  if (context === "distance")
    return {
      title: "Možná potreba priestoru",
      detail:
        "Opis naznačuje nepohodu alebo odstup. Overte odvracanie hlavy, stuhnutie a snahu vzdialiť sa; samy rámiky zámer nepotvrdzujú.",
      evidence,
    };
  if (context === "attention")
    return {
      title: "Možné vyhľadávanie kontaktu",
      detail:
        "Opis naznačuje kontakt s človekom. Sledujte dobrovoľné priblíženie, uvoľnený postoj a možnosť odísť.",
      evidence,
    };
  if (together)
    return {
      title: "Sociálna situácia medzi psami",
      detail:
        "V zábere je viac psov. Z ich polohy nemožno rozlíšiť hru od napätia; posúďte uvoľnený pohyb, prestávky a reakcie oboch.",
      evidence,
    };
  return {
    title: "Zámer psa zatiaľ neurčený",
    detail:
      "Systém rozpoznal psa, ale samotná poloha v zábere nehovorí, aký má postoj a čo komunikuje. Doplňte kontext alebo označte viditeľné znaky pre konkrétnejšiu interpretáciu.",
    evidence,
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
