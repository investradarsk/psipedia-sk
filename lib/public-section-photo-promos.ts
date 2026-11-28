import type { EventType } from "@/lib/events";
import type { PublicPhotoCalloutData } from "@/components/public-visual-system/public-photo-callout";

/**
 * Copy-only presets for the six approved top-level editorial/directory hubs.
 * They reuse the exact photo + CTA rendering from Pomoc psom.
 * No banners are added to Breeds, detail pages or other sections.
 */
export const publicSectionPhotoPromos = {
  events: {
    eyebrow: "Chystáš sa na podujatie?", title: "Priprav seba aj psa na spoločné aktivity.", text: "",
    href: "/aktivity/trening",
    action: "Tipy na tréning",
    tone: "volunteer",
  },
  services: {
    eyebrow: "Hľadáš veterinára?", title: "Nájdi pracovisko vo svojom okolí.", text: "",
    href: "/adresar/veterinari",
    action: "Nájsť veterinára",
    tone: "care",
  },
  reviews: {
    eyebrow: "Vyberáš výbavu pre psa?", title: "Porovnaj produkty podľa jeho potrieb.", text: "",
    href: "/recenzie?typ=produkty#obsah-recenzie",
    action: "Pozrieť recenzie produktov",
    tone: "rescue",
  },
  steniatka: {
    eyebrow: "Šteniatko je doma?", title: "Priprav mu pokojný začiatok.", text: "",
    href: "/steniatka/prve-dni",
    action: "Prvé dni so šteniatkom",
    tone: "rescue",
  },
  starostlivost: {
    eyebrow: "Záleží ti na zdraví psa?", title: "Spoznaj prevenciu a varovné príznaky.", text: "",
    href: "/starostlivost/zdravie",
    action: "Prejsť na zdravie",
    tone: "care",
  },
  aktivity: {
    eyebrow: "Chceš zlepšiť výcvik?", title: "Buduj spoluprácu krátkymi tréningami.", text: "",
    href: "/aktivity/trening",
    action: "Objaviť tréningy",
    tone: "volunteer",
  },
} as const satisfies Record<
  "events" | "services" | "reviews" | "steniatka" | "starostlivost" | "aktivity",
  PublicPhotoCalloutData
>;

/** Contextual copy only; all placements use the existing magazine banner. */
export const eventCategoryPhotoPromos = {
  "Výstava": { eyebrow: "Hľadáš chovateľskú stanicu?", title: "Prezri si profily chovateľov.", text: "", href: "/adresar/chovatelske-stanice", action: "Chovateľské stanice", tone: "care" },
  "Preteky": {
    eyebrow: "Zaujímajú ťa psie športy?", title: "Vyber si vhodnú disciplínu.", text: "",
    href: "/aktivity/psie-sporty",
    action: "Objaviť psie športy",
    tone: "volunteer",
  },
  "Seminár": { eyebrow: "Chceš vedieť viac o psoch?", title: "Objav rady o zdraví a starostlivosti.", text: "", href: "/starostlivost", action: "Praktické rady", tone: "care" },
  "Tréning": { eyebrow: "Hľadáš trénera?", title: "Vyber si výcvik podľa zamerania a lokality.", text: "", href: "/adresar/treneri", action: "Nájsť trénera", tone: "volunteer" },
  "Stretnutie": publicSectionPhotoPromos.aktivity,
  "Iné": { eyebrow: "Chceš pomôcť psom?", title: "Objav organizácie a možnosti pomoci.", text: "", href: "/pomoc-psom", action: "Pomoc psom", tone: "rescue" },
} as const satisfies Record<EventType, PublicPhotoCalloutData>;
