/** Slovak cue dictionary, original summaries of RSPCA, Dogs Trust, DogFACS
 * and play-bow research. Do not equate any single cue with an emotion.
 */
export const cueSources = {
  rspca: "https://www.rspca.org.uk/adviceandwelfare/pets/dogs/behaviour/understanding",
  dogsTrust: "https://www.dogstrust.org.uk/dog-advice/understanding-your-dog/body-language",
  dogfacs: "https://animalfacs.github.io/DogFACS/",
  play: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5199004/",
} as const;
type CueSource = keyof typeof cueSources;
type Cue = {
  part: string;
  observation: string;
  possibleMeaning: string;
  caveat: string;
  sources: readonly CueSource[];
};
export const canineCues = {
  eyesSoft: {
    part: "Oči",
    observation: "Mäkký pohľad a prirodzené žmurkanie",
    possibleMeaning: "Môže sprevádzať uvoľnenie.",
    caveat: "Pohľad z jednej fotografie nestačí; záleží na svetle aj situácii.",
    sources: ["dogsTrust", "rspca"],
  },
  eyesFixed: {
    part: "Oči",
    observation: "Upretý pohľad",
    possibleMeaning: "Môže súvisieť so sústredením, neistotou alebo napätím.",
    caveat: "Výcvik a sledovanie pohybu môžu vyvolať podobný prejav.",
    sources: ["dogsTrust", "rspca"],
  },
  eyesAway: {
    part: "Oči",
    observation: "Odvrátený pohľad alebo hlava",
    possibleMeaning: "Môže pomáhať ukončiť nepríjemný kontakt.",
    caveat: "Pes môže len sledovať iný podnet.",
    sources: ["dogsTrust", "rspca"],
  },
  eyeWhites: {
    part: "Oči",
    observation: "Viditeľné očné bielka",
    possibleMeaning: "V súvislosti so stuhnutím či vyhýbaním môžu upozorniť na nepohodu.",
    caveat: "Tvar tváre a poloha hlavy ovplyvňujú viditeľnosť.",
    sources: ["dogsTrust"],
  },
  earsNatural: {
    part: "Uši",
    observation: "Uši v prirodzenej polohe",
    possibleMeaning: "Zlučiteľné s pokojnejšou situáciou.",
    caveat: "Prirodzená poloha je odlišná podľa plemena a jednotlivca.",
    sources: ["dogsTrust", "rspca"],
  },
  earsForward: {
    part: "Uši",
    observation: "Uši orientované k podnetu",
    possibleMeaning: "Pes pravdepodobne registruje alebo sleduje podnet.",
    caveat: "Neodlišuje zvedavosť od obáv.",
    sources: ["dogsTrust"],
  },
  earsBack: {
    part: "Uši",
    observation: "Uši pritlačené dozadu",
    possibleMeaning: "Môže ísť o neistotu, snahu vyhnúť sa konfliktu alebo sociálne vzrušenie.",
    caveat: "Treba poznať neutrálnu polohu uší.",
    sources: ["dogsTrust", "rspca"],
  },
  relaxed: {
    part: "Papuľa",
    observation: "Uvoľnená papuľa",
    possibleMeaning: "V kombinácii s uvoľneným telom môže ukazovať pokoj.",
    caveat: "Otvorená papuľa sama neznamená spokojnosť.",
    sources: ["dogsTrust", "rspca"],
  },
  lip: {
    part: "Papuľa",
    observation: "Olíznutie pyskov",
    possibleMeaning: "Môže byť signálom napätia alebo ukončenia kontaktu.",
    caveat: "Po jedle, pri pachoch či smäde môže mať iný význam.",
    sources: ["rspca", "dogfacs"],
  },
  yawn: {
    part: "Papuľa",
    observation: "Zívanie",
    possibleMeaning: "Môže súvisieť s únavou alebo neistotou.",
    caveat: "Treba sledovať zmenu situácie, nie samotný pohyb.",
    sources: ["dogsTrust", "rspca"],
  },
  mouthTight: {
    part: "Papuľa",
    observation: "Napäté kútiky papule",
    possibleMeaning: "Spolu s postojom môže naznačovať nepohodu.",
    caveat: "Pes so zatvorenou papuľou nemusí byť napätý.",
    sources: ["dogsTrust", "dogfacs"],
  },
  teeth: {
    part: "Papuľa",
    observation: "Odhalené zuby",
    possibleMeaning: "Pri stuhnutom tele a vrčaní môže upozorniť, že pes potrebuje priestor.",
    caveat:
      "Nie každé odhalenie zubov má rovnaký význam; nikdy neposudzovať bezpečnosť iba z fotografie.",
    sources: ["dogsTrust", "rspca"],
  },
  pant: {
    part: "Papuľa",
    observation: "Dychčanie",
    possibleMeaning: "Môže súvisieť s teplom, námahou alebo vzrušením.",
    caveat: "Dôvod nemožno určiť iba z obrazu.",
    sources: ["dogsTrust"],
  },
  loose: {
    part: "Trup",
    observation: "Uvoľnený, pružný pohyb",
    possibleMeaning: "Môže podporiť interpretáciu hry alebo pokojného kontaktu.",
    caveat: "Pozorovať v čase; samotný postoj nie je dôkaz.",
    sources: ["dogsTrust", "rspca"],
  },
  stiff: {
    part: "Trup",
    observation: "Strnulé telo alebo náhle stuhnutie",
    possibleMeaning: "Môže znamenať napätie, zvýšenú pozornosť alebo nepohodu.",
    caveat: "Pri napätí dať psovi priestor; nevyvodzovať zámer ublížiť.",
    sources: ["dogsTrust", "rspca"],
  },
  crouch: {
    part: "Trup",
    observation: "Znížené telo a hlava",
    possibleMeaning: "Môže sprevádzať neistotu alebo snahu zmenšiť kontakt.",
    caveat: "Čuchanie, výcvik či hra môžu vyzerať podobne.",
    sources: ["dogsTrust", "rspca"],
  },
  bow: {
    part: "Trup a labky",
    observation: "Predná časť tela nízko, zadná hore",
    possibleMeaning: "Typický možný signál pozvania na hru.",
    caveat: "Rozhodujú ďalšie pohyby a reakcie partnera.",
    sources: ["play", "dogsTrust"],
  },
  roll: {
    part: "Trup",
    observation: "Prevrátenie na bok alebo chrbát",
    possibleMeaning: "Môže byť súčasťou hry, odpočinku alebo snahy ukončiť kontakt.",
    caveat: "Neznamená vždy pozvanie na hladkanie.",
    sources: ["dogsTrust"],
  },
  pawLift: {
    part: "Labky",
    observation: "Zdvihnutá predná labka",
    possibleMeaning: "Môže ukazovať opatrnosť alebo sústredenie.",
    caveat: "Pri naučenom povele alebo práci ide o odlišný kontext.",
    sources: ["rspca", "dogsTrust"],
  },
  avoid: {
    part: "Pohyb",
    observation: "Snaha vzdialiť sa",
    possibleMeaning: "Môže byť žiadosťou o väčší priestor.",
    caveat: "Rešpektovať možnosť odísť.",
    sources: ["dogsTrust", "rspca"],
  },
  reciprocal: {
    part: "Interakcia",
    observation: "Striedanie rolí a dobrovoľné návraty",
    possibleMeaning: "Podporuje interpretáciu obojstrannej hry.",
    caveat: "Jedna snímka alebo blízkosť psov to nedokazuje.",
    sources: ["play", "dogsTrust"],
  },
  tailNeutral: {
    part: "Chvost",
    observation: "Chvost v prirodzenej polohe",
    possibleMeaning: "Môže byť zlučiteľný s bežnou, pokojnejšou aktivitou.",
    caveat: "Závisí od stavby chvosta, plemena aj základnej polohy.",
    sources: ["dogsTrust", "rspca"],
  },
  tucked: {
    part: "Chvost",
    observation: "Chvost stiahnutý k telu alebo medzi nohy",
    possibleMeaning: "Môže naznačovať neistotu alebo nepohodu.",
    caveat: "Záleží na prirodzenej polohe a viditeľnosti chvosta.",
    sources: ["dogsTrust", "rspca"],
  },
  tailHighStiff: {
    part: "Chvost",
    observation: "Vysoký a strnulý chvost",
    possibleMeaning: "V kombinácii so stuhnutím môže signalizovať zvýšené napätie.",
    caveat: "Vysoké nesenie chvosta môže byť typické pre niektoré plemená.",
    sources: ["dogsTrust", "rspca"],
  },
  tailWag: {
    part: "Chvost",
    observation: "Vrtenie chvostom",
    possibleMeaning: "Môže sprevádzať sociálne vzrušenie.",
    caveat: "Rýchlosť, výška a pružnosť sú dôležité; vrtenie neznamená vždy spokojnosť.",
    sources: ["dogsTrust", "rspca"],
  },
  hackles: {
    part: "Srsť",
    observation: "Zježená srsť na šiji alebo chrbte",
    possibleMeaning: "Môže sprevádzať vzrušenie či napätie.",
    caveat: "Neznamená automaticky agresiu.",
    sources: ["rspca", "dogsTrust"],
  },
} as const satisfies Record<string, Cue>;
export type CanineCue = keyof typeof canineCues;

export type ObservedCue = {
  cue: CanineCue;
  origin: "human-observation" | "validated-model";
  visible: boolean;
};
export function explainObservedCues(cues: readonly ObservedCue[]) {
  // Never infer that a missing body part was observed.
  const seen = new Set<CanineCue>();
  return cues.flatMap((item) => {
    if (!item.visible || !(item.cue in canineCues) || seen.has(item.cue)) return [];
    seen.add(item.cue);
    const cue = canineCues[item.cue];
    return [
      {
        id: item.cue,
        origin: item.origin,
        ...cue,
        sourceUrls: cue.sources.map((key) => cueSources[key]),
      },
    ];
  });
}
