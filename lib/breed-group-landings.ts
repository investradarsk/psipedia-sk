import { breedGroupHref, breedGroupNumberFromSlug } from "./breed-canonical";
import { fciGroups } from "./content";

const context: Record<number, string> = {
  1: "Porovnajte ovčiarske psy určené na prácu so stádom aj samostatnejšie pastierske psy. Spôsob práce a potreby jednotlivých plemien sa výrazne líšia.",
  2: "Do tejto rozmanitej skupiny patria malé pinče, bradáče, molosoidné aj švajčiarske salašnícke psy. Pri výbere si všímajte pôvodné využitie, veľkosť a povahu konkrétneho plemena.",
  3: "Teriéry sa historicky uplatňovali pri rôznych druhoch lovu. Objavte rozdiely medzi vysokonohými, nízkonohými, spoločenskými a teriérmi typu bull.",
  4: "FCI skupina 4 má jediný plemenný štandard číslo 148, ktorý rozlišuje deväť variet jazvečíka. Atlas ich uvádza pod jedným spoločným profilom, nie ako deväť samostatných plemien.",
  5: "Skupina zahŕňa severské saňové, poľovné a pastierske plemená, európske a ázijské špice aj primitívne typy. Pôvod a história pomáhajú pochopiť ich rozdielne potreby.",
  6: "Duriče, farbiare a príbuzné plemená majú rozličné úlohy pri práci so stopou. Porovnajte ich pôvod, veľkosť a typické nároky na pohyb či výcvik.",
  7: "Stavače tradične vyhľadávajú zver a označujú ju vystavením. Skupina zahŕňa kontinentálne aj britské a írske plemená s rôznymi štýlmi práce.",
  8: "Retrievery prinášajú zver, sliediče ju vyhľadávajú v kryte a vodné psy majú tradíciu práce pri vode. Porovnajte povahu a nároky jednotlivých plemien.",
  9: "Spoločenské psy majú rôzny pôvod, srsť i veľkosť. Pri výbere plemena porovnávajte zdravie, denný pohyb a potreby starostlivosti, nielen vzhľad.",
  10: "Chrty tradične využívajú zrak a rýchlosť pri love. Rozlišujú sa dlhosrsté, drsnosrsté a krátkosrsté plemená; ich každodenné potreby sa líšia.",
};

export function breedGroupLanding(slug: string) {
  const group = fciGroups.find((item) => item.number === breedGroupNumberFromSlug(slug));
  if (!group) return null;
  return {
    ...group,
    href: breedGroupHref(group.number),
    title: `${group.label} – FCI skupina ${group.number}`,
    seoDescription: group.number === 4
      ? "FCI skupina 4: jazvečíky. Porovnajte tri veľkostné rázy, tri druhy srsti, deväť variet a profil plemena podľa štandardu FCI 148."
      : `${group.label} (FCI ${group.number}). ${group.description} Profily a pôvod plemien.`,
    context: context[group.number],
  };
}
