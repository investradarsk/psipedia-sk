/**
 * Oznámenie o spustení obchodu — návrh pred spustením predaja.
 *
 * Verejná stránka /obchod/oznamenie-o-spusteni je za gate
 * PSIPEDIA_PUBLIC_SHOP. Formulár „Dajte mi vedieť o spustení“ nič
 * neodosiela ani neukladá a žiadne e-maily sa nezbierajú; skutočný
 * zoznam záujemcov vznikne až po rozhodnutí o predaji, so súhlasom,
 * dvojitým potvrdením a právnou kontrolou GDPR. Texty pre sociálne
 * siete sú pripravené v admine na neskôr, nič sa nezverejňuje.
 */
export const SHOP_LAUNCH_NOTICE_ACTIVE = false;

export const SHOP_LAUNCH_NOTICE_NOTE =
  "Obchod Psipedia.sk ešte pripravujeme a predaj nie je spustený. Formulár zatiaľ nič neodosiela ani neukladá — e-mail sa nikam nezapisuje. Po spustení predaja tu bude možnosť nechať si poslať oznámenie so súhlasom a možnosťou odhlásenia.";

export type ShopLaunchInterest = "oblečenie" | "domov" | "doplnky" | "všetko";

export const SHOP_LAUNCH_INTERESTS: { value: ShopLaunchInterest; label: string }[] = [
  { value: "všetko", label: "Všetko z obchodu" },
  { value: "oblečenie", label: "Oblečenie" },
  { value: "domov", label: "Domov" },
  { value: "doplnky", label: "Doplnky" },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidLaunchNoticeEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

export type ShopLaunchNoticeDraft = {
  email: string;
  interest: ShopLaunchInterest;
  consent: boolean;
};

export type ShopLaunchNoticeResult =
  | { ok: false; errors: string[] }
  | { ok: true; active: false; message: string };

/**
 * Validates the draft form. Even a valid draft is never stored or sent
 * while the notice is inactive; the result says so explicitly.
 */
export function evaluateLaunchNoticeDraft(draft: ShopLaunchNoticeDraft): ShopLaunchNoticeResult {
  const errors: string[] = [];
  if (!isValidLaunchNoticeEmail(draft.email)) {
    errors.push("Zadajte platnú e-mailovú adresu.");
  }
  if (!SHOP_LAUNCH_INTERESTS.some((interest) => interest.value === draft.interest)) {
    errors.push("Vyberte, o čo máte záujem.");
  }
  if (!draft.consent) {
    errors.push("Bez súhlasu so zaslaním oznámenia formulár nemožno použiť.");
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    active: false,
    message:
      "Ďakujeme za záujem. Oznámenie o spustení zatiaľ nie je aktívne, e-mail sme nikam neuložili ani neodoslali. Sledujte Psipediu a naše sociálne siete, spustenie obchodu tam oznámime.",
  };
}

export const SHOP_LAUNCH_NOTICE_RULES: string[] = [
  "E-maily sa začnú zbierať až po rozhodnutí o spustení predaja, so serverovým úložiskom a právnou kontrolou.",
  "Záujemca musí dať výslovný súhlas a adresu potvrdiť z doručeného e-mailu (dvojité potvrdenie).",
  "Každé oznámenie musí obsahovať odkaz na odhlásenie; adresy sa nepoužijú na iný účel ani sa nepredajú tretím stranám.",
  "Po odoslaní oznámenia o spustení sa zoznam záujemcov vymaže, ak záujemca nedá súhlas s ďalšími novinkami.",
  "Formulár nesmie sľubovať dátum spustenia, zľavu ani darček, kým o tom nerozhodne Martin.",
];

export type ShopLaunchSocialDraft = {
  channel: string;
  title: string;
  text: string;
};

/**
 * Ready-to-copy social posts for launch day. Drafts only: nothing is
 * published, no launch date, price or discount is promised.
 */
export const SHOP_LAUNCH_SOCIAL_DRAFTS: ShopLaunchSocialDraft[] = [
  {
    channel: "Facebook",
    title: "Oznámenie o spustení obchodu",
    text: "🐾 Obchod Psipedia.sk je tu! Pripravili sme pre vás veci pre psíčkarov — oblečenie, hrnčeky a doplnky s motívmi, ktoré poznáte z Psipedie. Každý kus sa vyrába na objednávku, takže nič nevyrábame do zásoby. Pozrite si obchod a napíšte nám, čo by ste v ňom chceli vidieť ďalej 👇 [DOPLNIŤ: odkaz na obchod]",
  },
  {
    channel: "Facebook",
    title: "Predstavenie prvých produktov",
    text: "Tričká „Ja, pes a pivo“, „Môj osobný tréner“ a „Jazvečík“, hrnček „Môj parťák“ a taška „Všetko pre psa“ — prvé produkty obchodu Psipedia.sk. Pri tričkách si môžete pridať aj meno svojho psa. Ktorý motív je váš? 🐶 [DOPLNIŤ: odkaz na obchod]",
  },
  {
    channel: "Instagram",
    title: "Krátky príspevok k spusteniu",
    text: "Nový obchod Psipedia.sk 🐾 Veci pre psíčkarov, vyrábané na objednávku. Odkaz nájdete v profile. #psipedia #pes #psickari #slovensko",
  },
  {
    channel: "Facebook",
    title: "Pripomienka po spustení",
    text: "Už ste videli obchod Psipedia.sk? Ak hľadáte darček pre psíčkara, možno nájdete práve tu. A ak vám tam niečo chýba, napíšte nám do komentárov — ďalšie motívy vyberieme aj podľa vás. [DOPLNIŤ: odkaz na obchod]",
  },
];
