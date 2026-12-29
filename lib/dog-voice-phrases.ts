import type { VocalEvent } from "./dog-voice-lab.ts";
import { HARSH_ROUGHNESS, TONAL_TONALITY } from "./dog-voice-evidence.ts";

// Each row pairs interchangeable openings and endings within ONE evidence condition.
// Wording varies deterministically. It never feeds back into the detector or confidence.
function pairs(first: string, last: string) {
  return first.split("|").flatMap(a => last.split("|").map(b => a + " " + b));
}

export const phrases = {
  bark: pairs("Hav!|Hej!|Haf!|Hav…|Haló!", "Som tu!|Počuješ ma?|Tu som!|Ozývam sa!"),
  short: pairs("Haf!|Hav!|Hej!|Hup!|Haló!", "Len tak krátko.|To bolo rýchle!|A je to!|Stačilo raz!"),
  sustained: pairs("Hav, hav!|Haf, haf!|Hej, hej!|Hav!|Haló!", "Ešte ma počuť!|Stále som tu!|Mám toho viac!|Ešte pokračujem!"),
  rough: pairs("Hej!|Hav!|Pozor!|Haf!|Počkaj!", "Čo sa deje?|Čo to je?|Čo sa tam deje?|Čo je to tam?"),
  tonal: pairs("Hej!|Haló!|Hav!|Haf!|Ahoj!", "Všimneš si ma?|Pozrieš sa sem?|Počuješ ma tam?|Máš chvíľku?"),
  again: pairs("Zasa ja!|Ešte raz!|A znova!|Hav, hav!|Hej, hej!", "Počuješ ma už?|Som tu!|Tu som!|Zase sa ozývam!"),
  louder: pairs("Hav!|Hej!|Haló!|Haf!|A znova!", "Teraz hlasnejšie!|Teraz ma počuješ?|Pridám hlas!|Skúsim to hlasnejšie!"),
  softer: pairs("Hav…|Haf…|Hej…|Haló…|Ešte raz…", "Teraz tichšie.|Už len potichu.|Trochu uberiem.|Teraz stíšim hlas."),
  rapid: pairs("Hav, hav!|Haf, haf!|Hej, hej!|Hav-hav-hav!|Haf-haf!", "Raz za razom!|Idem naplno!|Ani sa nezastavím!|Ešte a ešte!"),
  spaced: pairs("Hav…|Haf…|Haló…|Hej…|Ozývam sa…", "A po chvíľke znova!|Ešte raz!|A zase ja!|Už ma počuješ?"),
  alert: pairs("Pozor!|Hej!|Hav, hav!|Počúvaj!|Haf!", "Niečo sa deje!|Čo sa to deje?|Čo to tam je?|Niečo ma zaujalo!"),
  alertMore: pairs("Ešte stále!|Znova!|Pozor, pozor!|Hej, hej!|Haf, haf!", "Čo sa to deje?|Stále ma to rozrušuje.|Čo to len je?|Ešte ma to nepustilo!"),
  contact: pairs("Haló!|Hej!|Ahoj!|Hav!|Haf!", "Si tam?|Je tam niekto?|Ozveš sa mi?|Nájdeš si chvíľku?"),
  contactMore: pairs("Zase ja!|Ešte raz…|Haló, haló!|Hej, hej!|Hav, hav!", "Si tam ešte?|Počuješ ma aj teraz?|Ozveš sa mi konečne?|Som tu, čo ty?"),
  growl: pairs("Grr…|Vrŕŕ…|Počkaj…|Pomaly…|Moment…", "Daj mi chvíľku.|Nechaj mi priestor.|Daj mi trochu miesta.|Prosím, pomalšie."),
  longGrowl: pairs("Grrrr…|Vrŕŕŕ…|Grr, grr…|Počkaj ešte…|Len pomaly…", "Ešte chvíľu.|Potrebujem priestor.|Daj mi ešte čas.|Radšej s odstupom."),
  whimper: pairs("Hmmm…|Hej…|Prosím…|Haló…|Počuj…", "Všimneš si ma?|Pozrieš sa na mňa?|Máš na mňa chvíľku?|Vnímaš ma?"),
  longWhimper: pairs("Hm, hm…|Prosím, prosím…|Haló, haló…|Hej, hej…|Mmm…", "Stále sa ozývam.|Ešte ma počuješ?|Nájdeš si na mňa čas?|Som tu stále."),
  howl: pairs("Aúúú!|Aúú!|Halóóó!|Húúú!|Aúúúú!", "Je tam niekto?|Počuješ ma tam?|Kto sa ozve?|Kto ma počuje?"),
  longHowl: pairs("Aúúúúú…|Húúúú…|Halóóóó…|Aúú, aúú…|Húú, húú…", "Ešte stále volám!|Počuť ma až tam?|Kto mi odpovie?|Nesie sa môj hlas?"),
  yip: pairs("Jaj!|Hík!|Ej!|Hups!|Jéj!", "Čo to bolo?|Počkaj chvíľku!|Čo je?|Tak toto!"),
  generic: pairs("Haló…|Hej…|Hm…|Počuj…|Psst…", "Počuješ ma?|Je ma počuť?|Počuť môj hlas?|Som tu."),
  ball: pairs("Hej!|Poď!|Prosím!|Hav!|Tak čo?", "Hodíš mi loptičku?|Zahráme sa s loptičkou?|Čo tak hodiť loptičku?|Skúsime to s loptičkou?"),
  play: pairs("Hav!|Hej!|Poď!|Tak čo?|Haf!", "Zahráme sa?|Dáme si hru?|Ideš sa hrať?|Poďme sa hrať!"),
  bow: pairs("Pozri!|Hej!|Hav!|Tak čo?|Haf!", "Skúsime sa pohrať?|Pridáš sa ku mne?|Čo tak trochu hry?|Dáme si chvíľku hry?"),
};

export type PhraseKey = keyof typeof phrases;
type Pulse = { start: number; end: number };

export function audioPhrase(event: VocalEvent, previous?: VocalEvent, pulses: readonly Pulse[] = []): PhraseKey {
  const long = event.end - event.start >= 1.4;
  if (event.vocal === "dog") return "generic";
  if (event.vocal === "growl") return long ? "longGrowl" : "growl";
  if (event.vocal === "whimper") return long ? "longWhimper" : "whimper";
  if (event.vocal === "howl") return long ? "longHowl" : "howl";
  if (event.vocal === "yip") return "yip";
  if (event.score < .35) return "bark";
  if (pulses.length >= 3 && event.score >= .5) {
    const gaps = pulses.slice(1).map((p,i) => p.start - pulses[i].end);
    if (gaps.every(g => g >= 0 && g <= .3)) return "rapid";
    if (gaps.every(g => g >= .45)) return "spaced";
  }
  if (previous?.vocal === "bark" && previous.score >= .35 &&
      event.start >= previous.end && event.start - previous.end <= 3) {
    if (previous.energy && event.energy) {
      if (event.energy >= 2 * previous.energy) return "louder";
      if (previous.energy >= 2 * event.energy) return "softer";
    }
    return "again";
  }
  if (event.acoustic && event.acoustic.roughness >= HARSH_ROUGHNESS) return "rough";
  if (event.acoustic && event.acoustic.tonality >= TONAL_TONALITY) return "tonal";
  if (pulses.length === 1 && pulses[0].end - pulses[0].start <= .22) return "short";
  return long ? "sustained" : "bark";
}

export function phraseFor(key: PhraseKey, event: VocalEvent, index: number) {
  const variants = phrases[key];
  const seed = Math.round(event.start * 100) + Math.round(event.end * 37)
    + Math.round((event.acoustic?.dominantHz ?? 0) / 10) + 7 * index;
  return variants[Math.abs(seed) % variants.length];
}
