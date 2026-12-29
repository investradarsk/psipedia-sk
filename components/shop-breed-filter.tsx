import styles from "./admin-real-shop-preview.module.css";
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
  const counts = new Map<string, number>();
  for (const product of products) for (const name of new Set(product.breedNames ?? [])) counts.set(name, (counts.get(name) ?? 0) + 1);
  if (!names.length && !value) return null;
  return (
    <label>
      Plemeno
      <select aria-label="Plemeno" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Všetky plemená</option>
        {value && !names.includes(value) && <option value={value}>{value} (nedostupné)</option>}
        {names.map((name) => (
          <option key={name} value={name}>{name} ({counts.get(name) ?? 0})</option>
        ))}
      </select>
    </label>
  );
}

export function MotifSelector<T extends { breedNames?: string[] }>({
  choices,
  selected,
  onPick,
}: {
  choices?: T[];
  selected: T;
  onPick: (p: T) => void;
}) {
  if (!choices?.length) return null;
  return (
    <fieldset className={styles.motifSelector}>
      <legend>Plemeno na potlači</legend>
      {choices.length > 6 ? (
        <select
          aria-label="Plemeno na potlači"
          value={selected.breedNames![0]}
          onChange={(e) => {
            const next = choices.find((p) => p.breedNames![0] === e.target.value);
            if (next) onPick(next);
          }}
        >
          {choices.map((p) => (
            <option key={p.breedNames![0]}>{p.breedNames![0]}</option>
          ))}
        </select>
      ) : (
        <div>
          {choices.map((p) => (
            <button
              type="button"
              key={p.breedNames![0]}
              aria-pressed={p === selected}
              onClick={() => {
                if (p !== selected) onPick(p);
              }}
            >
              {p === selected && <span aria-hidden="true">✓ </span>}
              {p.breedNames![0]}
            </button>
          ))}
        </div>
      )}
      <small>Pri zmene plemena sa meno aj zvolený variant zachovajú.</small>
    </fieldset>
  );
}
