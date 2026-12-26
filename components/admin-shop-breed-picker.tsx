"use client";
import { useState } from "react";
import type { CanonicalBreedOption } from "@/lib/breed-options";
import { normalizeShopText, searchableBreed } from "@/lib/shop-breeds";
import styles from "./admin-shop-catalog-workspace.module.css";

export function AdminShopBreedPicker({
  options,
  ids,
  onChange,
  disabled,
}: {
  options: CanonicalBreedOption[] | null;
  ids: number[];
  onChange: (ids: number[]) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const selected = new Set(ids);
  const names = new Map(options?.map((b) => [b.id, b.name]));
  const terms = normalizeShopText(query).split(/\s+/).filter(Boolean);
  const matches =
    options?.filter((b) => terms.every((t) => searchableBreed(b.name).includes(t))) ?? [];
  return (
    <fieldset className={styles.breeds} disabled={disabled || !options}>
      <legend>Plemená na motíve</legend>
      {!options ? (
        <p role="status">Atlas sa nepodarilo načítať. Uložené plemená zostanú zachované.</p>
      ) : (
        <>
          <p className={styles.help}>
            Označte iba plemená zobrazené na výrobku. Pri všeobecnom motíve nechajte výber prázdny.
          </p>
          {ids.length > 0 && (
            <div className={styles.tags}>
              {ids.map((id) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => onChange(ids.filter((v) => v !== id))}
                  aria-label={"Odobrať " + (names.get(id) ?? "neaktuálne plemeno " + id)}
                >
                  {names.get(id) ?? "Neaktuálne plemeno " + id} ×
                </button>
              ))}
            </div>
          )}
          <label>
            Hľadať v atlase
            <input
              type="search"
              value={query}
              placeholder="Napríklad labrador"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </label>
          <div role="status" className={styles.help}>
            Vybrané plemená ({ids.length}) · Výsledky ({matches.length})
          </div>
          <div className={styles.breedList}>
            {matches.length === 0 ? (
              <p>Žiadna zhoda. Skúste kratší názov.</p>
            ) : (
              matches.map((b) => (
                <label key={b.id} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={selected.has(b.id)}
                    onChange={(e) =>
                      onChange(e.target.checked ? [...ids, b.id] : ids.filter((v) => v !== b.id))
                    }
                  />
                  {b.name}
                </label>
              ))
            )}
          </div>
        </>
      )}
    </fieldset>
  );
}
