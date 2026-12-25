import { catalogBreeds } from "@/lib/shop-breeds";
export function ShopBreedFilter({
  products,
  value,
  onChange,
}: {
  products: readonly { breedNames?: string[] }[];
  value: string;
  onChange: (name: string) => void;
}) {
  const names = catalogBreeds(products);
  if (!names.length && !value) return null;
  return (
    <label>
      Plemeno
      <select aria-label="Plemeno" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Všetky plemená</option>
        {value && !names.includes(value) && <option value={value}>{value} (nedostupné)</option>}
        {names.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    </label>
  );
}
