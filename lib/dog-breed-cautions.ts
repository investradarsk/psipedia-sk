/** Breed morphology changes how visible/audible signals should be read. */
const normalizedBreed = (breed: string) =>
  breed
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Breed morphology changes how visible/audible signals should be read. */
export function breedCautions(breed = ""): string[] {
  const name = normalizedBreed(breed).slice(0, 100);
  if (!name.trim()) return [];
  const cautions: string[] = [];
  if (
    /(mops|pug|buldog|bulldog|boxer|boston|francuzsky|pekin|shihtzu|shih tzu|bruselsky|griffon|kavalier|cavalier)/.test(
      name,
    )
  )
    cautions.push(
      "Pri krátkom ňufáku nezamieňajte namáhavé dýchanie, chrčanie alebo funenie automaticky s vrčaním; rozhoduje celý postoj a situácia.",
    );
  if (/(spic|spitz|akita|shiba|cau|chow|samojed|husky|malamut|pomeranian|basenji)/.test(name))
    cautions.push(
      "Prirodzene stočený alebo vysoko nesený chvost nečítajte rovnako ako napätý vysoko zdvihnutý chvost iného psa; porovnávajte s jeho bežnou polohou.",
    );
  if (
    /(koker|spaniel|spaniel|baset|basset|bloodhound|bladhund|beagle|bigel|setter|retriever|labrador)/.test(
      name,
    )
  )
    cautions.push(
      "Klopené uši majú menší viditeľný rozsah pohybu, preto ich poloha sama osebe nestačí na záver o strachu či uvoľnení.",
    );
  if (/(civava|chihuahua|york|maltez|pomeranian|papillon|toy|trpaslic)/.test(name))
    cautions.push(
      "Pri malom psovi býva hlas prirodzene vyšší; výšku porovnávajte s jeho bežným hlasom, nie s veľkým psom.",
    );
  if (/(dog|mastif|mastiff|bernard|novofundland|leonberger|vlkodav|deerhound)/.test(name))
    cautions.push("Pri veľkom psovi môže byť hlbší hlas bežný; samotná hĺbka neznamená hrozbu.");
  if (/(chrt|greyhound|whippet|saluki|borzoj|barzoj|podenco)/.test(name))
    cautions.push(
      "Štíhly postoj a stiahnuté brucho môžu byť pri chrtoch anatomické, nie dôkaz stresu.",
    );
  return cautions;
}
