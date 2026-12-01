import Link from "next/link";
import { ArrowDown, Flame, Package, Scale, Wallet, PawPrint } from "lucide-react";
import { PublicMagazineBanner } from "@/components/public-visual-system/public-magazine-banner";
import { Breadcrumbs, PageContainer } from "@/components/page-system";
import { UniversalPageHero } from "@/components/public-visual-system/universal-page-hero";
import { PortalSectionTabs } from "@/components/portal-section-tabs";
import { PublicFoundation, PublicActionLink } from "@/components/public-visual-system";
import { DogCalculators } from "@/components/dog-calculators";
import { AFFILIATE_BANNER_PARTNERS } from "@/lib/affiliate-banner-rotation";
import type { PortalSection, PortalSubpage } from "@/lib/portal";
import styles from "./dog-calculators.module.css";

export function DogCalculatorsLink({section}:{section:PortalSection}){
 if(!section.subpages.some(s=>s.slug==="kalkulacky"&&s.visible!==false))return null;
 return <PublicMagazineBanner compact visual="dark" size="medium" testId="dog-calculators" eyebrow="Praktické nástroje" href="/starostlivost/kalkulacky" title="Psie kalkulačky" description="Vypočítaj dávku, spotrebu, náklady na krmivo a ročný rozpočet." label="Otvoriť kalkulačky" />} actionLabel="Otvoriť nástroj" />;
}
export function DogCalculatorsPage({section,subpage}:{section:PortalSection;subpage:PortalSubpage}){
 return <PublicFoundation><main id="obsah" className={styles.page}>
 <UniversalPageHero title={subpage.label} intro={subpage.description} eyebrow="Praktické nástroje · Zdravie a starostlivosť" imageUrl="/images/zdravie-veterinar.webp" showSearch={false} breadcrumbs={<Breadcrumbs><Link href="/">Domov</Link><span>/</span><Link href="/starostlivost">Zdravie a starostlivosť</Link><span>/</span><span>Psie kalkulačky</span></Breadcrumbs>}/>
 <PortalSectionTabs section={section} activeSlug="kalkulacky"/>
 <PageContainer className={styles.container}>
 <nav className={styles.toolNav} aria-label="Výber kalkulačky">{[{id:"energia",label:"Energia a dávka",Icon:Flame},{id:"spotreba",label:"Spotreba a cena",Icon:Package},{id:"porovnanie",label:"Porovnanie krmív",Icon:Scale},{id:"rozpocet",label:"Ročný rozpočet",Icon:Wallet},{id:"vek",label:"Vek psa",Icon:PawPrint}].map(({id,label,Icon})=><a key={id} href={"#"+id}><Icon size={22} aria-hidden="true"/><span>{label}</span><ArrowDown size={16} aria-hidden="true"/></a>)}</nav>
 <p className={styles.intro}>Výpočty fungujú bez registrácie a zadávané údaje nástroj neposiela na server. Uprav vstupné hodnoty podľa svojho psa a krmiva.</p>
 <DogCalculators/>
 <section className={styles.panel}><h2>Kde hľadať krmivo a výbavu</h2><p>Porovnaj vhodnosť krmiva a skutočné náklady, nie iba cenu balenia.</p><div className={styles.links}>{AFFILIATE_BANNER_PARTNERS.map(partner=><PublicActionLink key={partner.id} variant="secondary" href={partner.href} target="_blank" rel="sponsored noopener noreferrer">{partner.name}</PublicActionLink>)}</div><p className={styles.note}>Stránka obsahuje partnerské odkazy.</p></section>
 <section className={styles.panel}><h2>Súvisiace témy</h2><div className={styles.links}><PublicActionLink variant="secondary" href="/starostlivost/vyziva">Výživa psa</PublicActionLink><PublicActionLink variant="secondary" href="/steniatka/krmenie">Kŕmenie šteniatka</PublicActionLink><PublicActionLink variant="secondary" href="/adresar/veterinari">Nájsť veterinára</PublicActionLink></div></section>
 </PageContainer></main></PublicFoundation>;
}
