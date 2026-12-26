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
  if (concern) return {
    title: play ? "Zmiešané signály" : "Možný nepokoj alebo potreba odstupu",
    detail: "Viditeľné znaky môžu sprevádzať neistotu alebo napätie. Doprajte psovi priestor; nevyvodzujte bezpečnosť iba zo záberu.",
  };
  if (play) return { title: "Možná výzva na hru", detail: "Hracia úklona a uvoľnený pohyb spolu podporujú túto interpretáciu. Sledujte aj reakciu druhého psa." };
  if (has("bow")) return { title: "Postoj pripomína hraciu úklonu", detail: "Bez následnej reakcie a pohybu nemožno potvrdiť zámer." };
  if (has("earsBack") || has("lip")) return { title: "Signály vyžadujú kontext", detail: "Tieto pohyby môžu mať viac príčin. Samostatne neukazujú spoľahlivo emocionálny stav." };
  if (has("loose") && has("relaxed")) return { title: "Možné uvoľnenie", detail: "Kombinácia pozorovaných signálov je zlučiteľná s uvoľneným držaním tela." };
  return { title: "Nedostatok podkladov", detail: "Z dostupných znakov sa zatiaľ nedá rozumne určiť, čo pes komunikuje." };
}
