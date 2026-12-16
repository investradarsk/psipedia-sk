# Zdroje návštevnosti Psipedie

Doplnok k anonymným počítadlám otvorení. Otvorenia na webe sa ďalej
počítajú pôvodným spôsobom. Nový rozpis sa týka vstupov do webu, nie
všetkých preklikov ani počtu ľudí. Nejde o Google Analytics.

## Čo sa ukladá

Voliteľný pevný kanál pri prvom viditeľnom otvorení dokumentu:
`google`, `facebook`, `facebook-tagged`, `other`, `direct-unknown`.
Internému prekliku ani internému odkazujúcemu webu sa kanál nepriraďuje.
Dokument zdieľaný bez viditeľného zdroja a priame otvorenie sú zámerne
jedna skupina. Google neznamená overenú organickú návštevu; môže
pochádzať napríklad aj z Discover. Neznámy host patrí medzi iné weby.

Pre odkazy, ktoré zdieľa redakcia na Facebooku, používame pevný verejný
marker `?utm_source=facebook&utm_medium=social&utm_campaign=psipedia`.
Napríklad:

    https://psipedia.sk/podujatia/modry-kamen-trails-2027-beh-so-psom?utm_source=facebook&utm_medium=social&utm_campaign=psipedia

Tieto odkazy sa zobrazia v samostatnej skupine označených odkazov.
Možno porovnať jednotlivé cieľové stránky, nie rozlíšiť dve rôzne
publikácie s rovnakým cieľom. Marker nie je overený pôvod; aj
preposlaný označený odkaz si ho ponechá.

Klasifikácia prebehne v prehliadači; odosiela sa výhradne validovaný
verejný pathname a prípadne krátka hodnota z pevného zoznamu. Neodosiela
sa surový referrer, vyhľadávanie, UTM parametre ani ID príspevku.
Žiadne cookies, uloženie relácie, identifikátory ani žiadosť tretím stranám.
Staršie zobrazenia sa nedajú spätne zaradiť a nepriradia sa priamemu zdroju.

## Bezpečné nasadenie (zatiaľ vypnuté)

- Pôvodný `SITE_ANALYTICS_ENABLED` zostáva nezmenený.
- Doplňujúca schéma je `0192_site_analytics_entry_channels.sql` a je
  blokovaná v generickom produkčnom migračnom nástroji. Neaplikuje
  sa automaticky pri PR, merge alebo builde.
- Najprv overiť v izolovanej D1 s 0168 a 0192. Na produkcii až samostatne
  schváliť presnú migráciu, overiť správnu databázu a zálohu, a potom
  rozhodnúť o zapnutí novej premennej `SITE_ANALYTICS_ATTRIBUTION_ENABLED=true`.
- Pri vypnutej premennej, starom klientovi alebo nedostupnej schéme zostávajú
  základné počty nedotknuté. Kanál je dodatočný zápis až po potvrdení
  pôvodného zápisu v rovnakom časovom bloku.
- V izolovanom Admin náhľade skontrolovať obe rozdelenia (celý web aj detail)
  na 320/390/1440 px, napríklad s niekoľkými anonymnými záznamami
  označeného Facebooku a Googlu. Overiť aj neaktívny príznak a starý
  súčet bez priradenia k priamemu zdroju. Žiadne úlohy v náhľade
  nesmú čítať produkčné dáta.
