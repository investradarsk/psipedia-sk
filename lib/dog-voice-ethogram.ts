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
    url: "https://doi.org/10.1016/j.anbehav.2003.07.016",
  },
] as const;

// These are prompts for human observation. References support the group,
// not an automatic classification of each item or a diagnosis.
export const sources={
  blink:["Experiment so žmurkaním · 2025","https://pubmed.ncbi.nlm.nih.gov/39975663/","Experiment"],
  reward:["Bremhorst a kol. · 2019","https://pubmed.ncbi.nlm.nih.gov/31848389/","Experiment s odmenou"],
  bow:["Byosiere a kol. · 2016","https://pubmed.ncbi.nlm.nih.gov/26923096/","Pozorovanie hry"],
  communication:["Siniscalchi a kol. · 2018","https://pmc.ncbi.nlm.nih.gov/articles/PMC6116041/","Prehľad výskumu"],
  fear:["VCA · strach a úzkosť","https://vcahospitals.com/know-your-pet/fears-phobias-and-anxiety","Veterinárny prehľad"],
  stance:["VCA · komunikácia psov","https://vcahospitals.com/know-your-pet/canine-communication","Veterinárny prehľad"],
  bark:["Yin a McCowan · 2004","https://doi.org/10.1016/j.anbehav.2003.07.016","Akustická štúdia"],
} as const;
type Source=keyof typeof sources;
function group(id:string,area:string,title:string,source:Source,items:string,note:string){
  return {id,area,title,source,items:items.split("|"),note};
}
export const catalogue=[
  group("blink","Tvár","Žmurkanie","blink","Jedno žmurknutie|Séria žmurknutí|Privretie jedného oka|Obojstranné privretie|Dlhšie zatvorenie očí",
    "V pokuse psy častejšie žmurkali pri videu žmurkajúceho psa než pri olizovaní nosa. Pri jednom psovi skontroluj aj svetlo, vietor a ospalosť. Nevyvodzuj z toho súhlas ani dôveru."),
  group("eyes","Tvár","Pohľad","stance","Priamy pohľad|Krátke pozretie|Odvrátenie očí|Striedanie pohľadu|Sledovanie pohybujúceho sa predmetu",
    "Pes môže sledovať odmenu aj neznámy podnet. Pri dlhom pohľade si všimni, či sa zároveň prestal pohybovať a či môže odísť."),
  group("lids","Tvár","Okolie očí","communication","Viditeľné bielko|Zdvihnutie vnútorného obočia|Rozšírenie očnej štrbiny|Zmena veľkosti zreníc|Nesúmernosť viečok",
    "Pri otočení hlavy sa môže ukázať bielko aj bez zmeny nálady. Zrenice hodnotíme iba pri podobnom svetle a uhle."),
  group("ears","Tvár","Ušnice","communication","Obe uši dopredu|Uši mierne dozadu|Pritlačené uši|Uši do strán|Uši v pokojovej polohe",
    "Sleduj najmä koreň ucha. Pri labradorovi sú zvesené konce prirodzené. Uši dozadu pri uvoľnenom vítaní a pri cúvaní majú rozdielny kontext."),
  group("orient","Tvár","Orientácia uší","communication","Natočenie jedného ucha|Zdvihnutie oboch uší|Striedavé natáčanie uší|Náhly pokles ušníc|Návrat uší do pôvodnej polohy",
    "Porovnaj okamih zmeny so zvukom a otočením hlavy. Pri behu sa ušnice pohybujú aj zotrvačnosťou."),
  group("jaw","Tvár","Papuľa a čeľusť","reward","Pootvorenie papule|Náhle zatvorenie papule|Pokles dolnej čeľuste|Široké zívanie|Krátke cvaknutie zubami",
    "Skontroluj jedlo, dychčanie a prestávku po behu. Štúdia s očakávanou odmenou opisuje špecifickú situáciu. Pri cvaknutí zubami nechaj psovi odstup."),
  group("lips","Tvár","Pysky","stance","Zdvihnutie hornej pery|Stiahnutie kútikov dozadu|Posun kútikov dopredu|Viditeľné rezáky|Viditeľné očné zuby",
    "Viditeľné zuby môžu sprevádzať aj hru. Zdvihnutá pera spolu so stuhnutím a vrčaním je dôvod prerušiť približovanie."),
  group("tongue","Tvár","Jazyk","reward","Olíznutie nosa|Olíznutie kútika|Krátke vysunutie jazyka|Jazyk voľne mimo papule|Opakované oblizovanie pyskov",
    "Pozri sa, či pes práve pil, jedol alebo čaká na odmenu. Ružová oblasť pri papuli sama osebe nemusí byť jazyk."),
  group("snout","Tvár","Nos a ňufák","communication","Nos pri zemi|Nos zdvihnutý do vzduchu|Oňuchávanie predmetu|Oňuchávanie druhého psa|Zvrásnenie nosa",
    "Poloha nosa pomáha rozlíšiť skúmanie okolia a sociálny kontakt. Over pohyb hlavy a to, čo je pred psom."),
  group("head","Postoj","Hlava a krk","communication","Zdvihnutie hlavy|Sklonenie hlavy|Naklonenie nabok|Otočenie hlavy od podnetu|Vystretie krku",
    "Pri otočení hlavy sleduj následný smer pohybu. Môže ísť o orientáciu na nový zvuk aj o prerušenie kontaktu."),
  group("pause","Postoj","Zastavenie a stuhnutie","fear","Zastavenie počas chôdze|Zotrvanie bez pohybu|Prerušenie čuchania|Zastavenie pri dotyku|Návrat do pohybu",
    "Pri aportovaní môže pes čakať na povel. Ak zastal pri priblížení človeka, odvracia hlavu alebo vrčí, prerušte kontakt a nechajte mu priestor. Nehybnosť sama nepreukazuje strach."),
  group("stance","Postoj","Poloha tela","stance","Stoj|Sed|Ľah na hrudi|Ľah na boku|Ľah na chrbte",
    "Všímaj si prechod do polohy aj to, či pes môže vstať a odísť. Otočenie na chrbát automaticky neznamená pozvanie na hladkanie."),
  group("height","Postoj","Výška tela","stance","Zníženie celého tela|Napriamenie trupu|Pokrčenie končatín|Vytiahnutie hlavy nad chrbát|Prikrčenie pod prekážkou",
    "Over, či pes neprechádza pod predmetom alebo nereaguje na povel. Pri nízkom tele s ústupom zvažuj obavu."),
  group("balance","Postoj","Rozloženie opory","stance","Náklon dopredu|Náklon dozadu|Náklon do strany|Rozšírenie postoja|Prešľapovanie na mieste",
    "Náklon ukazuje možný smer ďalšieho pohybu. Skutočné zaťaženie labiek sa z jedného záberu nedá odmerať."),
  group("front","Postoj","Predné labky","communication","Zdvihnutie jednej prednej labky|Vystretie oboch labiek|Položenie labky na človeka|Položenie labky na psa|Hrabanie prednou labkou",
    "Zohľadni naučený povel, prekážku, kontakt s človekom a hru. Samotné zdvihnutie labky nemá jediný význam."),
  group("hind","Postoj","Zadné labky a panva","communication","Pokles panvy|Zdvihnutie panvy|Zadný krok do strany|Podsunutie zadných labiek|Odraz zadnými labkami",
    "Pozoruj prechod medzi postojmi a smer pohybu. Pri zakrytých bedrách a labkách nemožno spoľahlivo určiť zmenu opory."),
  group("back","Postoj","Chrbát a srsť","stance","Vyklenutie chrbta|Prehnutie chrbta|Naježenie na šiji|Naježenie pri koreni chvosta|Naježenie pozdĺž chrbta",
    "Naježenie môže sprevádzať zvýšené vzrušenie. Samo neurčuje agresivitu. Pri dlhej srsti je zmena horšie viditeľná."),
  group("tail","Chvost","Nesenie chvosta","communication","Prirodzená výška|Chvost nad líniou chrbta|Chvost pod líniou chrbta|Chvost medzi nohami|Chvost stočený nad chrbtom",
    "Porovnaj pokojové nesenie toho istého psa. Zdvíhanie koreňa pri zmene postoja nemusí znamenať zmenu celého chvosta."),
  group("wag","Chvost","Rozsah pohybu","communication","Široké vrtenie|Krátke kmity|Pohyb samotnej špičky|Vrtenie spolu s panvou|Krúživý pohyb chvosta",
    "Široký pohyb spolu s uvoľneným telom môže sprevádzať vítanie. Pri vysokom chvoste a napätom tele sa nespoliehaj na vrtenie ako na znak bezpečia."),
  group("tailchange","Chvost","Zmena rytmu","communication","Začiatok vrtenia|Zrýchlenie vrtenia|Spomalenie vrtenia|Prerušenie vrtenia|Obnovenie vrtenia",
    "Čas zmeny porovnaj s príchodom človeka alebo psa. Ak špička zmizne zo záberu, zaznamenaj to ako výpadok pozorovania."),
  group("bow","Pohyb","Hra a úklon","bow","Hrudník pri zemi a panva hore|Krátke poskočenie|Odskočenie po úklone|Opakovaný úklon|Obnovenie hry po prestávke",
    "Pri hre dvoch psov býva úklon po pauze spojený s pokračovaním hry. Pri osamelom psovi môže podobne vyzerať pretiahnutie."),
  group("approach","Pohyb","Priblíženie","communication","Priamy príchod|Príchod oblúkom|Bočný prístup|Zastavenie pred partnerom|Pomalé prikrádanie",
    "Zaznamenaj reakciu druhého psa a možnosť prerušiť kontakt. Príchod v priamke môže ovplyvniť aj vodítko alebo úzka cesta."),
  group("withdraw","Pohyb","Zväčšenie odstupu","fear","Cúvanie|Odchod bokom|Otočenie chrbtom|Útek|Ukrytie sa za človeka",
    "Pri opakovanom ústupe umožni psovi odísť. Sleduj, či sa po zväčšení odstupu jeho správanie zmení."),
  group("pace","Pohyb","Tempo pohybu","fear","Spomalenie chôdze|Zrýchlenie do klusu|Prechod do behu|Chodenie sem a tam|Opakované krúženie",
    "Zohľadni veľkosť priestoru a očakávanie pohybu človeka. Prechádzanie sem a tam môže sprevádzať neistotu aj očakávanie."),
  group("contact","Kontakt","Kontakt s človekom","communication","Opretie o nohu|Dotyk nosom|Vloženie hlavy pod ruku|Odklon pri hladkaní|Návrat po prerušení hladkania",
    "Rozlišuj, kto kontakt začal. Po prestávke daj psovi možnosť vrátiť sa alebo odísť."),
  group("social","Kontakt","Kontakt so psom","communication","Nos pri nose|Oňuchávanie boku|Oňuchávanie pod chvostom|Odvrátenie od partnera|Súbežná chôdza",
    "Pozoruj oboch psov. Jeden pes sa môže približovať a druhý žiadať viac priestoru."),
  group("chase","Kontakt","Striedanie v hre","bow","Začatie naháňačky|Výmena úloh|Dobrovoľná pauza|Návrat k partnerovi|Odchod z hry",
    "Všímaj si, či sa oba psy po prestávke dobrovoľne zapoja. Odchod rešpektuj."),
  group("object","Kontakt","Predmet v okolí","communication","Uchopenie hračky|Prinesenie predmetu|Pustenie predmetu|Položenie hlavy nad predmet|Odnesenie predmetu preč",
    "Sleduj vzdialenosť od človeka a zmenu postoja pri priblížení. Prítomnosť loptičky sama nepotvrdzuje výzvu na aport."),
  group("stress","Pohyb","Krátke prerušenia činnosti","fear","Otrasenie celého tela|Škrabanie sa|Odvrátenie počas kontaktu|Zívanie pri priblížení|Čuchanie počas stretnutia",
    "Skontroluj mokrú srsť, únavu a pachy. Až súbeh viacerých prejavov a ich načasovanie môže naznačovať nepohodu."),
  group("rest","Postoj","Odpočinok a aktivácia","communication","Spustenie hlavy na labky|Zdvihnutie hlavy z ľahu|Prevalenie na bok|Pretiahnutie po vstávaní|Vstanie po zvuku",
    "Dôležitý je sled pohybov. Pretiahnutie po zobudení odlíš od úklonu smerovaného k partnerovi."),
  group("voice","Zvuk","Druh prejavu","communication","Štekanie|Vrčanie|Kňučanie|Vytie|Krátky vysoký výkrik",
    "Najprv odlíš typ zvuku. Bez obrazu môže byť neisté, ktorý pes ho vydal."),
  group("duration","Zvuk","Trvanie","bark","Začiatok hlasu|Koniec hlasu|Dĺžka impulzu|Trvanie celej série|Dĺžka ticha",
    "Jedno detekčné okno môže obsahovať viac impulzov. Trvanie okna nepovažuj za presné trvanie šteku."),
  group("tempo","Zvuk","Tempo","bark","Odstup začiatkov|Krátke pauzy|Dlhé pauzy|Skracovanie prestávok|Predlžovanie prestávok",
    "Porovnaj viac prejavov rovnakého psa. Nepripájaj odpoveď iného psa do jednej série."),
  group("tone","Zvuk","Výška tónu","bark","Najnižšia periodicita|Najvyššia periodicita|Medián periodicity|Stúpajúci tón|Klesajúci tón",
    "Pri nepravidelnom zvuku nemusí byť merateľná základná frekvencia. Najsilnejšia zložka spektra ju nemusí vystihovať."),
  group("spectrum","Zvuk","Zafarbenie hlasu","bark","Drsnosť|Tónovosť|Dominantná frekvencia|Spektrálne ťažisko|Rozloženie energie v pásmach",
    "Zafarbenie ovplyvňuje aj prostredie. Rozdiely porovnávaj v rámci rovnakého psa a záznamu."),
  group("level","Zvuk","Úroveň záznamu","bark","Vrchol signálu|Priemerná energia|Úroveň pozadia|Zosilňovanie série|Zoslabovanie série",
    "Vzdialenosť, vietor a automatické zosilnenie telefónu menia úroveň. dBFS neudáva hlasitosť pri psovi."),
  group("rhythm","Zvuk","Štruktúra série","bark","Počet impulzov|Pravidelnosť rozostupov|Krátky dvojitý prejav|Séria po prestávke|Prerušená séria",
    "Oddelené impulzy môžu byť časťami jedného šteku. Vypočuj si ich aj v pôvodnom tempe."),
  group("sequence","Zvuk","Prechody medzi zvukmi","communication","Štekot po vrčaní|Vrčanie po štekaní|Kňučanie po štekaní|Štekot po kňučaní|Vytie po štekaní",
    "Sleduj prestávku a pôvodcu prejavu. Samotné poradie neodhaľuje dôvod zmeny."),
  group("noise","Zvuk","Rušivé okolnosti","communication","Prekrytie s rečou|Súbeh s hudbou|Zvuk ďalšieho zvieraťa|Vietor v mikrofóne|Skreslenie pri príliš silnom signáli",
    "Pri zmiešanom zvuku môže byť meraná frekvencia cudzia. Skontroluj čistý úsek pred prekrytím a po ňom."),
  group("sync","Zvuk","Časová zhoda s obrazom","communication","Pohyb papule pri zvuku|Pohyb uší po zvuku|Zastavenie pri zvuku|Otočenie pred štekom|Pohyb iného psa počas zvuku",
    "Zhoda času ukazuje súbeh. Viditeľný pes nemusí byť pôvodcom zvuku, najmä pri viacerých psoch."),
];

export function searchCatalogue(query:string){
  const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const tokens=fold(query).trim().split(/\s+/);
  return catalogue.filter(group=>{
    const haystack=fold([group.area,group.title,...group.items,group.note].join(" "));
    return tokens.every(token=>haystack.includes(token));
  });
}
