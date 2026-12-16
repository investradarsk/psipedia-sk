import type { ProfileArticleLink } from "@/lib/profile-articles";
import type { ComponentType } from "react";
import { formatHelpDate, type HelpCase, type HelpCategorySlug } from "@/lib/help";
import { getHelpPresentation, usefulHelpValue } from "@/lib/help-detail-presentation";
import { publicHelpAddressLabel, publicLocationLabel, publicLocationValue } from "@/lib/public-location";
import {
  HelpContactsCard,
  HelpDetailShell,
  HelpFactsCard,
  HelpOptions,
  HelpParagraphs,
  HelpProgressCard,
  HelpSection,
  type HelpFact,
} from "./help-detail-shell";

type Props = { item: HelpCase; articleLinks?: readonly ProfileArticleLink[] };

function location(item: HelpCase) {
  return publicHelpAddressLabel(usefulHelpValue(item.locationNote), item.city, item.region);
}

/** An imported instruction must not be presented as a geographical locality. */
function volunteerDeliveryInstructions(item: HelpCase): string | null {
  if (item.category !== "dobrovolnictvo") return null;
  const note = usefulHelpValue(item.locationNote);
  if (!note) return null;
  return note.length > 100 || /(?:odovzdať|doručiť|priniesť|zaslať|poskytnúť|kontaktuj|pošlite|zbierame|potrebujeme)/i.test(note)
    ? note : null;
}

function volunteerLocation(item: HelpCase) {
  return volunteerDeliveryInstructions(item)
    ? publicLocationLabel([publicLocationValue(item.city, "city"), publicLocationValue(item.region, "region")])
    : location(item);
}


function textFact(label: string, value: string | null | undefined): HelpFact | null {
  const clean = usefulHelpValue(value);
  return clean ? { label, value: clean } : null;
}

function rawFact(label: string, value: string | null | undefined): HelpFact | null {
  return value ? { label, value } : null;
}

function GenericContacts({ item, articleLinks }: Props) {
  const presentation = getHelpPresentation(item);
  return <HelpContactsCard contacts={presentation.contacts} note={presentation.contactNote} />;
}

export function FosterHelpDetail({ item, articleLinks }: Props) {
  const presentation = getHelpPresentation(item);
  const dogTitle = usefulHelpValue(item.dogName) ?? item.title;
  return <HelpDetailShell item={item} articleLinks={articleLinks} title={dogTitle} contextTitle={dogTitle !== item.title ? item.title : null} sidebar={<>
    <HelpFactsCard facts={[
      textFact("Organizácia", item.organization),
      textFact("Plemeno / typ", item.breed),
      textFact("Vek", item.ageNote),
      textFact("Lokalita", location(item)),
      rawFact("Termín", formatHelpDate(item.deadlineDate)),
    ]} />
    <GenericContacts item={item} />
  </>}>
    {presentation.description && <HelpSection eyebrow="Dočasná opatera" title="O výzve"><HelpParagraphs value={presentation.description} /></HelpSection>}
  </HelpDetailShell>;
}

export function FundraiserHelpDetail({ item, articleLinks }: Props) {
  const presentation = getHelpPresentation(item);
  return <HelpDetailShell item={item} articleLinks={articleLinks} sidebar={<>
    <HelpFactsCard facts={[
      textFact("Organizátor", item.organization),
      textFact("Lokalita", location(item)),
      rawFact("Termín", formatHelpDate(item.deadlineDate)),
      { label: "Odkaz na zbierku", value: item.verified ? "Verejný odkaz je dostupný" : "Verejný odkaz zatiaľ nie je dostupný" },
    ]} />
    <HelpProgressCard item={item} />
    <GenericContacts item={item} />
  </>}>
    {presentation.description && <HelpSection eyebrow="Finančná pomoc" title="Účel zbierky"><HelpParagraphs value={presentation.description} /></HelpSection>}
    {!item.verified && <HelpSection title="Prečo odkaz nemusí byť dostupný"><p>Psipedia verejný odkaz na zbierku sprístupní až po redakčnom posúdení dostupných podkladov. Tento stav neznamená, že organizátor je nedôveryhodný; znamená iba, že verejný odkaz zatiaľ nie je sprístupnený.</p></HelpSection>}
  </HelpDetailShell>;
}

export function VolunteerHelpDetail({ item, articleLinks }: Props) {
  const presentation = getHelpPresentation(item);
  return <HelpDetailShell item={item} articleLinks={articleLinks} sidebar={<>
    <HelpFactsCard facts={[
      textFact("Organizácia", item.organization),
      textFact("Lokalita", volunteerLocation(item)),
      textFact("Pokyny na poskytnutie pomoci", volunteerDeliveryInstructions(item)),
      rawFact("Termín", formatHelpDate(item.deadlineDate)),
    ]} />
    <GenericContacts item={item} />
  </>}>
    {presentation.description && <HelpSection eyebrow="Dobrovoľnícka a materiálna pomoc" title="Ako môžete pomôcť"><HelpParagraphs value={presentation.description} /></HelpSection>}
    {presentation.helpOptions.length > 0 && <HelpSection title="Možnosti zapojenia"><HelpOptions options={presentation.helpOptions} /></HelpSection>}
  </HelpDetailShell>;
}

export function GenericCaseHelpDetail({ item, articleLinks }: Props) {
  const presentation = getHelpPresentation(item);
  const dogTitle = usefulHelpValue(item.dogName) ?? item.title;
  return <HelpDetailShell item={item} articleLinks={articleLinks} title={dogTitle} contextTitle={dogTitle !== item.title ? item.title : null} sidebar={<>
    <HelpFactsCard facts={[
      textFact("Zodpovedá", item.organization),
      textFact("Plemeno / typ", item.breed),
      textFact("Vek", item.ageNote),
      textFact("Lokalita", location(item)),
      rawFact("Dátum prípadu", formatHelpDate(item.reportedDate)),
      rawFact("Termín", formatHelpDate(item.deadlineDate)),
    ]} />
    <GenericContacts item={item} />
  </>}>
    {presentation.description && <HelpSection eyebrow="Pomoc psom" title="O prípade"><HelpParagraphs value={presentation.description} /></HelpSection>}
  </HelpDetailShell>;
}

type RenderedHelpCategory = Exclude<HelpCategorySlug, "utulky" | "adopcia">;

export const helpDetailViews: Record<RenderedHelpCategory, ComponentType<Props>> = {
  "docasna-opatera": FosterHelpDetail,
  zbierky: FundraiserHelpDetail,
  dobrovolnictvo: VolunteerHelpDetail,
  "stratene-a-najdene": GenericCaseHelpDetail,
  "urgentne-pripady": GenericCaseHelpDetail,
};
