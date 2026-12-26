// Operational definitions for observers. No automatic DogFACS coding.
export const ethogram = [
  {
    region: "Uši a oči",
    observe:
      "Zaznamenajte zmenu polohy oboch uší, žmurknutie a odvrátenie hlavy zvlášť. Porovnajte s pokojovou polohou toho istého psa.",
    possible:
      "Orientácia na zvuk alebo zmena pozornosti. Sklopené uši môžu súvisieť aj so stavbou ušnice.",
    source: "Bremhorst a kol. (2019), DogFACS",
    url: "https://pubmed.ncbi.nlm.nih.gov/31848389/",
  },
  {
    region: "Pysky, čeľusť, jazyk",
    observe:
      "Oddeľte rozostúpenie pyskov, pokles čeľuste a pohyb jazyka k nosu. Zapíšte začiatok aj návrat do pokojovej polohy.",
    possible:
      "V kontrolovanej situácii s jedlom sa výskyt pohybov líšil podľa kontextu. V bežnom videu zvažujte aj jedenie, dychčanie či zívanie.",
    source: "Bremhorst a kol. (2019)",
    url: "https://pubmed.ncbi.nlm.nih.gov/31848389/",
  },
  {
    region: "Predné labky, chrbát a panva",
    observe:
      "Pri znížení prednej časti tela sledujte lakte, výšku panvy, prípadnú prestávku a reakciu partnera.",
    possible:
      "Po prestávke môže nasledovať obnovenie hry. Podobný tvar tela pri naťahovaní ešte nepreukazuje pozvanie na hru.",
    source: "Byosiere, Espinosa a Smuts (2016)",
    url: "https://pubmed.ncbi.nlm.nih.gov/26923096/",
  },
  {
    region: "Chvost",
    observe:
      "Označte, či vidíte koreň aj špičku. Porovnajte smer a rozsah pohybu s bežnou polohou. Pri stočenom chvoste alebo zábere zboku nechajte asymetriu neurčenú.",
    possible: "Samotné vrtenie nerozlišuje sociálny zámer ani bezpečnosť priblíženia.",
    source: "Quaranta, Siniscalchi a Vallortigara (2007)",
    url: "https://doi.org/10.1016/j.cub.2007.02.008",
  },
  {
    region: "Séria zvukov",
    observe:
      "Porovnajte prestávky, dĺžku, tónovosť a frekvencie v rovnakých podmienkach. Overte aj zvuky v pozadí.",
    possible:
      "Rozdiely môžu súvisieť s rušením, hrou alebo odlúčením. Nahrávka môže obsahovať viac zdrojov.",
    source: "Yin a McCowan (2004)",
    url: "https://www.sciencedirect.com/science/article/abs/pii/S000334720400123X",
  },
] as const;
