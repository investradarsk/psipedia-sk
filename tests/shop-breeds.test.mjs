import test from "node:test";
import assert from "node:assert/strict";
import {
  initialShopCatalog,
  shopProductEdit,
  applyShopCatalogMutation,
  applyShopCatalog,
} from "../lib/shop-catalog-settings.ts";
import { sharedShopProducts } from "../lib/shop-share-preview.ts";
import { catalogMatcher } from "../lib/shop-customer-labels.ts";
import { catalogBreeds } from "../lib/shop-breeds.ts";
const atlas = [
  { id: 37, name: "Labradorský retriever" },
  { id: 41, name: "Zlatý retriever" },
];
const p = {
  id: "secret-id",
  supplier: "Printify",
  title: "Ranná káva",
  description: "Hrnček",
  category: "Domov",
  priceCents: 1900,
  image: null,
  live: false,
  variants: [{ id: "internal", label: "White", available: true }],
};
function save(settings, fields, options = atlas) {
  const previous = { ...shopProductEdit(settings, p) };
  delete previous.breedIds;
  return applyShopCatalogMutation(
    settings,
    { kind: "product", revision: settings.revision, value: { ...previous, ...fields } },
    [p],
    undefined,
    options,
  );
}
test("a single product can carry multiple canonical breed IDs, public labels follow renames", () => {
  const settings = save(initialShopCatalog(), { breedIds: [41, 37, 41] });
  assert.deepEqual(settings.edits[0].breedIds, [41, 37]);
  const products = applyShopCatalog(settings, [p], atlas);
  assert.equal(products.length, 1);
  assert.deepEqual(
    catalogBreeds(products),
    atlas.map((b) => b.name),
  );
  const [guest] = sharedShopProducts(products);
  assert.deepEqual(guest.breedNames, ["Zlatý retriever", "Labradorský retriever"]);
  assert.doesNotMatch(JSON.stringify(guest), /breedIds|secret-id|internal/);
  assert.ok(catalogMatcher("golden retriever hrncek")(guest));
  assert.ok(catalogMatcher("labrador ranna")(guest));
  assert.ok(catalogMatcher("", atlas[0].name)(guest));
  assert.ok(!catalogMatcher("", "Jazvečík")(guest));
  assert.deepEqual(
    applyShopCatalog(settings, [p], [{ id: 37, name: "Labrador retriever" }])[0].breedNames,
    ["Labrador retriever"],
  );
  assert.deepEqual(applyShopCatalog(save(settings, { hidden: true }), [p], atlas), []);
});
test("reject forged IDs, preserve links on old clients and during atlas outages, allow intentional reset", () => {
  const settings = save(initialShopCatalog(), { breedIds: [37] });
  for (const breedIds of [[0], [1.5], ["37"], [999], null, "37"])
    assert.throws(() => save(settings, { breedIds }));
  assert.throws(() => save(settings, { breedIds: [] }, null));
  assert.deepEqual(save(settings, { title: "Nový názov" }, null).edits[0].breedIds, [37]);
  assert.deepEqual(save(settings, { breedIds: [37] }, null).edits[0].breedIds, [37]);
  assert.deepEqual(save(settings, { breedIds: [] }).edits[0].breedIds, []);
  assert.deepEqual(applyShopCatalog(settings, [p], [])[0].breedNames, []);
});
test("explicit canonical title matches supply automatic breed tags, not stale supplier fields", () => {
  const [item] = applyShopCatalog(
    initialShopCatalog(),
    [{ ...p, title: "Labrador", breedNames: ["Labradorský retriever"] }],
    atlas,
  );
  assert.deepEqual(catalogBreeds([item]), [atlas[0].name]);
  assert.ok(catalogMatcher("", atlas[0].name)(item));
  assert.ok(catalogMatcher("labrador")(item));
});


test("all products matching Labrador are filterable, including common inflections; generic names remain unassigned",()=>{
 const rows=["Hrnček labrador – Piškóta", "Labrador klub – čiapka", "Fľaša s labradorom a menom", "Zlatý retriever – tričko", "Retriever – darček", "Vlastná fotka psa", "Laboratórium", "Káva a labky"].map((title,i)=>({...p,id:String(i),title}));
 const result=applyShopCatalog(initialShopCatalog(), rows, atlas);
 assert.equal(result.filter(catalogMatcher("", "Labradorský retriever")).length,3);
 assert.equal(result.filter(catalogMatcher("", "Zlatý retriever")).length,1);
 assert.deepEqual(result.slice(4).map(x=>x.breedNames),[[],[],[],[]]);
 const manual={...initialShopCatalog(),edits:[{...shopProductEdit(initialShopCatalog(),rows[0]),breedIds:[]}]};
 assert.deepEqual(applyShopCatalog(manual,rows,atlas)[0].breedNames,[]);
});


test("same atlas groups resolve recognized variant names without guessed breed variety; graphic descriptions only",()=>{
 const options=[...atlas,{id:5,name:"Belgický ovčiak"},{id:6,name:"Dalmatínsky pes"},{id:7,name:"Nemecký špic"},{id:8,name:"Welsh Corgi Pembroke"},{id:9,name:"Welsh Corgi Cardigan"}];
 const examples=[
  {title:"Tričko Malinois – strážca",description:""},
  {title:"Hrnček s dalmatíncom",description:""},
  {title:"Mikina Pomeranian",description:""},
  {title:"Corgi v papradí",description:"Realistický portrét Welsh Corgi Pembroke v lese."},
  {title:"Corgi v papradí",description:""},
  {title:"Tričko s vlastnou fotkou psa",description:"Ukážkový portrét labradora."},
  {title:"Ja, pes a pivo",description:"Originálny motív labradora."},
  {title:"Darček pre psíčkara",description:"Vhodné pre labradora a zlatého retrievera."},
 ];
 const actual=applyShopCatalog(initialShopCatalog(),examples.map((x,i)=>({...p,...x,id:String(i)})),options);
 assert.deepEqual(actual.map(x=>x.breedNames),[["Belgický ovčiak"],["Dalmatínsky pes"],["Nemecký špic"],["Welsh Corgi Pembroke"],[],[],["Labradorský retriever"],[]]);
});
