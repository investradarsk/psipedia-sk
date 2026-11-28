/** Shared published help CTA content: public site and admin previews use the same values. */
export type HelpBannerPreset = {
  eyebrow: string;
  title: string;
  text: string;
  href: string;
  action: string;
  tone: "care" | "rescue" | "volunteer" | "closing";
};

export type HelpOverviewBannerPreset = Omit<HelpBannerPreset, "tone"> & { tone: "care" | "rescue" | "volunteer" };

export const helpOverviewPromos: Partial<Record<number, HelpOverviewBannerPreset>> = {
  0: {
    eyebrow: "Pripravuješ sa na adopciu?",
    title: "Prvé dni, zdravie a starostlivosť o psa.",
    text: "",
    href: "/starostlivost",
    action: "Prejsť na starostlivosť",
    tone: "care",
  },
  2: {
    eyebrow: "Našiel si psa v núdzi?",
    title: "Zisti, čo urobiť a koho kontaktovať.",
    text: "",
    href: "/pomoc-psom/nahlasit-psa-v-nudzi",
    action: "Postup krok za krokom",
    tone: "rescue",
  },
  4: {
    eyebrow: "Chceš pomôcť psom?",
    title: "Venčenie, prevoz, opatera či zdieľanie.",
    text: "",
    href: "/pomoc-psom/dobrovolnictvo",
    action: "Ako môžem pomôcť",
    tone: "volunteer",
  },
};

export const lostFoundSubmitPromo: HelpOverviewBannerPreset = {
  eyebrow: "Stratil sa ti pes alebo si psa našiel?",
  title: "Prihlás sa alebo si vytvor účet.",
  text: "Hlásenie zverejníme až po kontrole.",
  href: "/partner/koncepty/novy/nahlasit",
  action: "Nahlásiť psa",
  tone: "rescue",
};

export const helpClosingPromo: HelpBannerPreset = {
  eyebrow: "Chceš pomôcť?",
  title: "Zapoj sa do pomoci psom.",
  text: "",
  href: "/pomoc-psom/dobrovolnictvo",
  action: "Chcem pomôcť",
  tone: "closing",
};
