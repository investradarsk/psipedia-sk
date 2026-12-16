# Kliknutia v štatistikách Psipedie

Meranie dopĺňa anonymné zobrazenia obsahu a nie je náhradou merania
návštevnosti, registrácií alebo predajov. Započítava kliknutie (nie to,
či sa cieľová stránka úspešne načítala alebo či človek dokončil akciu).

- `event-registration`: klik na existujúce tlačidlo Registrácia v
  detaile podujatia, nie odkaz na všeobecnú stránku organizátora.
- `related-content`: klik na ručne vloženú kartu súvisiaceho článku
  alebo na vnútorný odkaz v záverečnom bloku Ďalšie články.
- `affiliate`: klik na externý odkaz označený `rel="sponsored"`.

Klasifikácia je v prehliadači; odosiela sa len verejná cesta zdrojovej
stránky a pevný typ kliknutia. Cieľová URL, query, identita ani relácia
sa neukladá. Analytika nebráni kliknutiu a neposiela žiadosť tretím
stranám. Odkazy zostávajú použiteľné aj pri vypnutých štatistikách.

## Aktivácia

- Nový systém je samostatne vypnutý: potrebuje existujúce
  `SITE_ANALYTICS_ENABLED` a nové `SITE_ANALYTICS_ACTIONS_ENABLED=true`.
  Nevyžaduje zapnutie D1 rozpisu zdrojov.
- Pripravená `0193_site_analytics_actions.sql` je aditívna, bez prepisu
  historických údajov a blokovaná pred generickým produkčným vykonaním.
  Neschvaľuje jej reálne produkčné vykonanie.
- Overiť v izolovanom Admin náhľade po testovacom naplnení všetkých troch
  typov: súčet pre celý web, detail podujatia, prepínanie obdobia, chýbajúca
  schéma a stav s nulou. Neodosielať živú registráciu ani nekupovať.
- Overiť izolované snímky na 320/390/1440 px. Kroky v náhľade nesmú používať
  produkčné údaje. V bežnom produkčnom overení po schválení započítavať
  iba normálnu návštevnosť; automatizované a interné testy nepatria do
  počítadiel.
