import { breedProfileHref } from "@/lib/breed-canonical";
import { BreedPhoto } from "@/components/breed-photo";
import Link from "next/link";
import type { BreedAtlasCard } from "@/lib/breed-store";
import { ArrowIcon } from "./icons";
import { PublicMediaFallback } from "@/components/public-visual-system/public-media-fallback";
import { PublicActionLink } from "@/components/public-visual-system";

export function RatingDots({ value, label }: { value: number; label: string }) {
  return (
    <div className="rating-row" aria-label={`${label}: ${value} z 5`}>
      <span>{label}</span>
      <i aria-hidden="true">
        {[1, 2, 3, 4, 5].map((dot) => <b key={dot} className={dot <= value ? "is-on" : ""} />)}
      </i>
    </div>
  );
}

function stripFciPrefix(value: string) {
  return value.replace(/^\s*podľa\s+fci\b\s*(?::\s*)?/iu, "");
}

export function BreedCard({ breed }: { breed: BreedAtlasCard }) {
  const profileHref = breedProfileHref(breed.slug, breed.fciGroup);
  const height = stripFciPrefix(breed.height);
  const weight = stripFciPrefix(breed.weight);
  return (
    <article className="breed-card breed-card--forest" data-public-card="breed">
      <Link href={profileHref} className="breed-card-media" aria-label={`Otvoriť profil: ${breed.name}`}>
        {breed.image ? <BreedPhoto src={breed.image} alt={`${breed.name} – fotografia plemena`} sizes="(max-width: 700px) calc(100vw - 32px), (max-width: 1100px) 45vw, 300px" loading="lazy" decoding="async" /> : <span className="breed-card-placeholder" aria-hidden="true"><PublicMediaFallback /></span>}
        <span className="fci-badge">FCI {breed.fciGroup}</span>
      </Link>
      <div className="breed-card-body">
        {breed.fciSection && <span className="breed-card-classification" data-public-card-meta>{breed.fciSection}</span>}
        <h3 data-public-card-title><Link href={profileHref}>{breed.name}</Link></h3>
        <dl className="breed-card-facts">
          {breed.origin && <div><dt>Pôvod</dt><dd>{breed.origin}</dd></div>}
          {height && <div><dt>Výška</dt><dd>{height}</dd></div>}
          {weight && <div><dt>Hmotnosť</dt><dd>{weight}</dd></div>}
        </dl>
        {(breed.intro || breed.officialFciName) && <p>{breed.intro || breed.officialFciName}</p>}
        {breed.editorialComplete && <div className="breed-ratings">
          <RatingDots value={breed.energy} label="Energia" />
          <RatingDots value={breed.trainability} label="Cvičiteľnosť" />
          <RatingDots value={breed.family} label="Rodina" />
        </div>}
        <PublicActionLink href={profileHref} variant="tertiary" icon={<ArrowIcon size={18} />}>Zobraziť profil</PublicActionLink>
      </div>
    </article>
  );
}
