import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BreedCard } from "@/components/breed-card";
import { BreedArticleCollection } from "@/components/breed-article-collection";
import { Breadcrumbs } from "@/components/page-system";
import { PublicContentShell, PublicFoundation } from "@/components/public-visual-system";
import { StructuredData } from "@/components/structured-data";
import { getPublishedBreedArticleGroupTeasers } from "@/lib/article-store";
import { breedGroupHref, breedProfileHref } from "@/lib/breed-canonical";
import { breedGroupLanding } from "@/lib/breed-group-landings";
import { listPublishedCanonicalBreedAtlasCards } from "@/lib/breed-store";
import { fciGroups } from "@/lib/content";
import {
  buildCollectionPageJsonLd,
  buildListingPageMetadata,
  resolveListingIndexPolicy,
  type ListingSearchParams,
} from "@/lib/listing-seo";
import styles from "./breed-group-landing.module.css";

type Group = NonNullable<ReturnType<typeof breedGroupLanding>>;

export function breedGroupMetadata(group: Group, searchParams: ListingSearchParams): Metadata {
  return buildListingPageMetadata({
    title: group.title,
    description: group.seoDescription,
    path: group.href,
    searchParams,
  });
}

export async function BreedGroupLanding({
  group,
  searchParams,
}: {
  group: Group;
  searchParams: ListingSearchParams;
}) {
  const [all, articles] = await Promise.all([
    listPublishedCanonicalBreedAtlasCards(),
    getPublishedBreedArticleGroupTeasers().catch((error) => {
      console.error("FCI group articles unavailable", error);
      return {} as Awaited<ReturnType<typeof getPublishedBreedArticleGroupTeasers>>;
    }),
  ]);
  const breeds = all.filter((breed) => breed.fciGroup === group.number);
  if (!breeds.length) notFound();
  const policy = resolveListingIndexPolicy(group.href, searchParams);
  const schema = buildCollectionPageJsonLd({
    name: group.title,
    description: group.seoDescription,
    path: group.href,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: "Plemená", path: "/plemena" },
      { name: group.label, path: group.href },
    ],
    items: breeds.map((breed) => ({
      name: breed.name,
      path: breedProfileHref(breed.slug, breed.fciGroup),
    })),
  });
  const populated = new Set(all.map((breed) => breed.fciGroup));
  return (
    <main id="obsah" className={styles.page} data-fci-group-landing={group.number}>
      {policy.index && <StructuredData value={schema} />}
      <PublicFoundation>
        <PublicContentShell variant="listing">
          <header className={styles.header}>
            <Breadcrumbs>
              <Link href="/">Domov</Link>
              <span>/</span>
              <Link href="/plemena">Plemená</Link>
              <span>/</span>
              <span>{group.label}</span>
            </Breadcrumbs>
            <p className="eyebrow">Atlas plemien · FCI skupina {group.number}</p>
            <h1>{group.label}</h1>
            <p>{group.description}</p>
            <p>{group.context}</p>
            <Link href={`/plemena?fciGroup=${group.number}`}>
              Filtrovať skupinu podľa krajiny alebo sekcie →
            </Link>
          </header>
          <nav className={styles.groups} aria-label="Skupiny FCI">
            {fciGroups
              .filter((item) => populated.has(item.number))
              .map((item) => (
                <Link
                  key={item.number}
                  href={breedGroupHref(item.number)}
                  aria-current={item.number === group.number ? "page" : undefined}
                >
                  {item.number}. {item.label}
                </Link>
              ))}
          </nav>
          {group.number === 4 && (
            <section className={styles.guide} aria-labelledby="jazveciky-variations-heading">
              <h2 id="jazveciky-variations-heading">Ako sa rozlišuje deväť variet jazvečíka?</h2>
              <p>
                FCI rozlišuje tri veľkostné rázy a tri typy osrstenia. Každý veľkostný ráz môže byť
                krátkosrstý, dlhosrstý alebo hrubosrstý.
              </p>
              <dl>
                <div>
                  <dt>Štandardný jazvečík</dt>
                  <dd>Najväčší z troch veľkostných rázov.</dd>
                </div>
                <div>
                  <dt>Trpasličí jazvečík</dt>
                  <dd>Stredný veľkostný ráz.</dd>
                </div>
                <div>
                  <dt>Králičí jazvečík</dt>
                  <dd>Najmenší veľkostný ráz.</dd>
                </div>
              </dl>
              <p>
                Veľkostný ráz sa v štandarde určuje podľa obvodu hrudníka, nie len podľa hmotnosti
                psa. Historicky ide o poľovné psy určené aj na prácu pod zemou. Pri výbere si preto
                okrem typu srsti a veľkosti všímajte aj pracovné vlohy a povahu.
              </p>
              <a
                href="https://www.fci.be/en/nomenclature/DACHSHUND-148.html"
                target="_blank"
                rel="noreferrer"
              >
                Oficiálny plemenný štandard FCI 148
              </a>
            </section>
          )}
          <section aria-labelledby="fci-breeds-heading">
            <h2 id="fci-breeds-heading">Všetky plemená skupiny {group.number}</h2>
            <p>
              {breeds.length === 1
                ? "1 publikovaný profil v atlase"
                : `${breeds.length} publikovaných profilov v atlase`}
            </p>
            <div className="breed-grid">
              {breeds.map((breed) => (
                <BreedCard key={breed.slug} breed={breed} />
              ))}
            </div>
          </section>
          <BreedArticleCollection
            id="clanky-fci-skupiny"
            title={`Články o plemenách – FCI skupina ${group.number}`}
            articles={articles[group.number] ?? []}
            href={`/clanky/plemena?fciGroup=${group.number}`}
            actionLabel="Všetky články skupiny"
          />
          <aside className="fci-source-note">
            <p>
              Členenie vychádza z nomenklatúry Medzinárodnej kynologickej federácie; atlas zobrazuje
              publikované profily Psipedia.
            </p>
            <a href="https://www.fci.be/nomenclature/" target="_blank" rel="noreferrer">
              Oficiálna nomenklatúra FCI
            </a>
          </aside>
        </PublicContentShell>
      </PublicFoundation>
    </main>
  );
}
