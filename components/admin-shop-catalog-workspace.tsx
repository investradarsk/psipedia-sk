"use client";
import { customerVariant, catalogMatcher } from "@/lib/shop-customer-labels";
import { AdminShopBreedPicker } from "./admin-shop-breed-picker";
import type { CanonicalBreedOption } from "@/lib/breed-options";
import { resolveShopBreeds, shopBreedTitleMatcher } from "@/lib/shop-breeds";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseShopShippingSettings } from "@/lib/private-shop-shipping";
import { AdminShopLaunchChecklist } from "./admin-shop-launch-checklist";
import { AdminShopShippingSettings } from "./admin-shop-shipping-settings";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import {
  applyShopCatalog,
  editableVariants,
  productKey,
  shopProductEdit,
  promisesCustomerPhoto,
  sortedShopCategories,
  type ShopCatalogSettings,
  type ShopCategory,
  type ShopProductEdit,
} from "@/lib/shop-catalog-settings";
import { assessShopProductQuality } from "@/lib/shop-product-quality";
import { AdminRealShopPreview } from "./admin-real-shop-preview";
import styles from "./admin-shop-catalog-workspace.module.css";

const endpoint = "/api/admin/eshop/catalog";
const shippingKey = ["admin", "eshop", "customer-shipping-settings"] as const;
async function loadCustomerShipping(signal: AbortSignal) {
  const response = await fetch("/api/admin/eshop/shipping-settings", {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw Error("Ceny dopravy sa nepodarilo načítať.");
  return parseShopShippingSettings(await response.json());
}
type CategoryForm = Omit<ShopCategory, "id"> & { id: string | null };
const emptyCategory: CategoryForm = { id: null, name: "", description: "", position: 10 };
function parsePrice(s: string) {
  const clean = s.trim().replace(",", ".");
  if (!clean) return null;
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(clean))
    throw Error("Zadaj cenu v EUR s najviac dvomi desatinnými miestami.");
  return Math.round(Number(clean) * 100);
}
export function AdminShopCatalogWorkspace({
  products,
  supplierNavigation,
  supplierTools,
  supplierWarning,
}: {
  products: ShopPreviewProduct[];
  supplierNavigation?: ReactNode;
  supplierTools?: ReactNode;
  supplierWarning?: string;
}) {
  const [settings, setSettings] = useState<ShopCatalogSettings | null>(null);
  const queryClient = useQueryClient();
  const shippingQuery = useQuery({
    queryKey: shippingKey,
    queryFn: ({ signal }) => loadCustomerShipping(signal),
    retry: false,
    staleTime: 20_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryForm>(emptyCategory);
  const [productForm, setProductForm] = useState<ShopProductEdit | null>(null);
  const [atlas, setAtlas] = useState<CanonicalBreedOption[] | null>(null);
  const suggestBreedIds = useMemo(() => shopBreedTitleMatcher(atlas ?? []), [atlas]);
  const [audit, setAudit] = useState("all");
  const [qualityFilter, setQualityFilter] = useState("issues");
  const [adminSearch, setAdminSearch] = useState("");
  const [rowLimit, setRowLimit] = useState(48);
  const [price, setPrice] = useState("");
  useEffect(() => {
    let active = true;
    fetch(endpoint, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw Error("Nastavenia katalógu sa nepodarilo načítať.");
        const { breedOptions, ...value } = (await response.json()) as ShopCatalogSettings & {
          breedOptions?: CanonicalBreedOption[] | null;
        };
        if (active) {
          setSettings(value);
          setAtlas(breedOptions ?? null);
        }
      })
      .catch(() => {
        if (active) setError("Nastavenia katalógu sa nepodarilo načítať. Obnov stránku.");
      });
    return () => {
      active = false;
    };
  }, []);
  async function save(kind: "category" | "product", value: unknown) {
    if (!settings || busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: settings.revision, kind, value }),
      });
      const result = (await response.json()) as ShopCatalogSettings & { error?: string };
      if (!response.ok) throw Error(result.error || "Uloženie sa nepodarilo.");
      setSettings(result);
      setNotice("Zmeny uložené do súkromného katalógu.");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Uloženie sa nepodarilo.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function selectProduct(p: ShopPreviewProduct) {
    if (!settings) return;
    const value = shopProductEdit(settings, p, atlas ? suggestBreedIds : undefined);
    setProductForm({ ...value });
    setPrice(value.priceCents === null ? "" : (value.priceCents / 100).toFixed(2));
    setError("");
    setNotice("");
  }
  async function saveCategory(e: FormEvent) {
    e.preventDefault();
    if (await save("category", categoryForm)) setCategoryForm(emptyCategory);
  }
  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    if (!productForm) return;
    try {
      if (await save("product", { ...productForm, priceCents: parsePrice(price) }))
        setProductForm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Neplatná cena.");
    }
  }
  const rows = useMemo(() => {
    if (!settings) return [];
    const names = new Map(atlas?.map((b) => [b.id, b.name]));
    return products.map((p) => {
      const edit = shopProductEdit(settings, p, atlas ? suggestBreedIds : undefined);
      const breeds = resolveShopBreeds(edit.breedIds, names);
      const state = !edit.breedIds?.length
        ? "general"
        : !atlas || breeds.length !== edit.breedIds.length
          ? "review"
          : "tagged";
      return { p, edit, breeds, state };
    });
  }, [settings, products, atlas, suggestBreedIds]);
  const preparedProducts = useMemo(
    () => (settings ? applyShopCatalog(settings, products, atlas ?? []) : []),
    [settings, products, atlas],
  );
  const matchAdmin = useMemo(() => catalogMatcher(adminSearch), [adminSearch]);
  if (!settings)
    return (
      <section className={styles.panel} aria-live="polite">
        <h2>Správa súkromného e-shopu</h2>
        <p>{error || "Načítavam uložené nastavenia..."}</p>
        {error && (
          <button type="button" onClick={() => window.location.reload()}>
            Obnoviť nastavenia
          </button>
        )}
      </section>
    );
  const usableShipping =
    shippingQuery.isError || shippingQuery.isFetching ? undefined : shippingQuery.data;
  const categories = sortedShopCategories(settings);
  const source = products.find((p) => productKey(p) === productForm?.key);
  const available = source ? editableVariants(source) : [];
  const enabled = productForm?.variantIds ?? available.map((v) => v.id);
  const reviewed = rows.filter(
    (row) =>
      (audit === "all" || row.state === audit) &&
      matchAdmin({
        title: row.edit.title,
        description: row.edit.description,
        category: row.p.category + " " + row.p.supplier,
        breedNames: row.breeds,
      }),
  );
  // Kvalita sa hodnotí na produktoch tak, ako ich vidí zákazník (po úpravách
  // katalógu); skryté produkty sa nehlásia, len sa spočítajú.
  const quality = assessShopProductQuality(
    preparedProducts.map((p) => ({
      key: productKey(p),
      title: p.title,
      description: p.description,
      category: p.category,
      priceCents: p.priceCents,
      image: p.image,
      galleryCount: p.gallery?.length ?? 0,
      variants: p.variants,
    })),
  );
  const hiddenCount = products.length - preparedProducts.length;
  const qualityRows = quality.products.filter((p) =>
    qualityFilter === "all"
      ? true
      : qualityFilter === "issues"
        ? p.issues.length > 0
        : qualityFilter === "blockers"
          ? p.blockers > 0
          : qualityFilter === "ready"
            ? p.ready && p.warnings === 0
            : p.issues.some((i) => i.code === qualityFilter),
  );
  function editFromQuality(key: string) {
    const product = products.find((p) => productKey(p) === key);
    if (!product) return;
    selectProduct(product);
    const catalog = document.getElementById("eshop-katalog");
    if (catalog instanceof HTMLDetailsElement) catalog.open = true;
    catalog?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const adminTools = (
    <>
      <details id="eshop-kvalita" style={{ scrollMarginTop: 16 }} className={styles.panel}>
        <summary>
          Kontrola kvality produktov ·{" "}
          {quality.total === 0
            ? "žiadne viditeľné produkty"
            : `${quality.ready} z ${quality.total} bez blokujúcich chýb (${quality.readyPercent} %)`}
        </summary>
        <p className={styles.help}>
          Hodnotí viditeľné produkty tak, ako ich vidí zákazník: fotka, cena, popis, kategória,
          dostupné varianty a duplicitné názvy. Blokujúca chyba znamená, že produkt sa v tomto
          stave nedá rozumne predať.
          {hiddenCount > 0 ? ` Skrytých produktov: ${hiddenCount} (nehodnotia sa).` : ""}
        </p>
        {quality.total > 0 && (
          <>
            <p role="status">
              S blokujúcou chybou: <strong>{quality.withBlockers}</strong> · len s varovaniami:{" "}
              <strong>{quality.withWarningsOnly}</strong> · bez chýb:{" "}
              <strong>{quality.ready - quality.withWarningsOnly}</strong>
            </p>
            <label className={styles.audit}>
              Zobraziť ({qualityRows.length} z {quality.total})
              <select value={qualityFilter} onChange={(e) => setQualityFilter(e.target.value)}>
                <option value="issues">Produkty s chybami alebo varovaniami</option>
                <option value="blockers">Len s blokujúcou chybou</option>
                <option value="ready">Len bez chýb</option>
                <option value="all">Všetky produkty</option>
                {quality.issueCounts.map((i) => (
                  <option key={i.code} value={i.code}>
                    {i.label} ({i.count})
                  </option>
                ))}
              </select>
            </label>
            {qualityRows.length === 0 ? (
              <p role="status">Tomuto filtru nezodpovedá žiadny produkt. 🎉</p>
            ) : (
              <>
                <ul className={styles.list}>
                  {qualityRows.slice(0, 50).map((p) => (
                    <li key={p.key}>
                      <div>
                        <strong>{p.title}</strong>
                        <small>
                          {p.issues.length
                            ? p.issues
                                .map((i) => (i.severity === "blocker" ? "⛔ " : "⚠️ ") + i.label)
                                .join(" · ")
                            : "Bez chýb"}
                        </small>
                      </div>
                      <button type="button" disabled={busy} onClick={() => editFromQuality(p.key)}>
                        Upraviť
                      </button>
                    </li>
                  ))}
                </ul>
                {qualityRows.length > 50 && (
                  <p className={styles.help}>
                    Zobrazených prvých 50 (najhoršie prvé) z {qualityRows.length}. Zúžte filter
                    podľa typu chyby.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </details>
      <details id="eshop-katalog" style={{ scrollMarginTop: 16 }} className={styles.panel}>
        <summary>Správa katalógu · kategórie a produkty ({products.length})</summary>
        <p className={styles.help}>
          Úpravy sa uložia iba v Psipedii. Nezverejníme žiadny produkt a nič nemeníme u dodávateľov.
        </p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.success}>
            {notice}
          </p>
        )}
        <div className={styles.columns}>
          <section>
            <h3>Kategórie ({categories.length})</h3>
            <ul className={styles.list}>
              {categories.map((c) => (
                <li key={c.id}>
                  <div>
                    <strong>{c.name}</strong>
                    <small>Poradie: {c.position}</small>
                    <p>{c.description}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCategoryForm(c);
                      setNotice("");
                      setError("");
                    }}
                  >
                    Upraviť
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={saveCategory} className={styles.form}>
              <h4>{categoryForm.id ? "Úprava kategórie" : "Nová kategória"}</h4>
              <label>
                Názov
                <input
                  required
                  maxLength={100}
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Popis
                <textarea
                  maxLength={1000}
                  rows={3}
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm((f) => ({ ...f, description: e.target.value }))}
                />
              </label>
              <label>
                Poradie (nižšie číslo = skôr)
                <input
                  type="number"
                  required
                  min={0}
                  max={99999}
                  step={1}
                  value={categoryForm.position}
                  onChange={(e) =>
                    setCategoryForm((f) => ({ ...f, position: Number(e.target.value) }))
                  }
                />
              </label>
              <div className={styles.actions}>
                <button type="submit" disabled={busy}>
                  Uložiť kategóriu
                </button>
                {categoryForm.id && (
                  <button
                    type="button"
                    onClick={() => setCategoryForm(emptyCategory)}
                    disabled={busy}
                  >
                    Nová kategória
                  </button>
                )}
              </div>
            </form>
          </section>
          <section>
            <h3>Produkty od dodávateľov</h3>
            {!products.length && (
              <p>
                Žiadny produkt sa nepodarilo načítať. Zostávajú tu uložené kategórie, produkty
                nemeníme.
              </p>
            )}
            <label className={styles.audit}>
              Kontrola motívov ({reviewed.length} z {rows.length})
              <select
                value={audit}
                onChange={(e) => {
                  setAudit(e.target.value);
                  setRowLimit(48);
                }}
              >
                <option value="all">Všetky produkty</option>
                <option value="tagged">S priradeným plemenom</option>
                <option value="general">Bez označenia plemena</option>
                <option value="review">Na kontrolu v atlase</option>
              </select>
            </label>
            <label className={styles.audit}>
              Vyhľadať v správe katalógu
              <input
                type="search"
                value={adminSearch}
                onChange={(e) => {
                  setAdminSearch(e.target.value);
                  setRowLimit(48);
                }}
              />
            </label>
            {products.length > 0 && !reviewed.length && (
              <p role="status">Tomuto filtru nezodpovedá žiadny produkt.</p>
            )}
            <ul className={styles.list}>
              {reviewed.slice(0, rowLimit).map(({ p, edit, breeds, state }) => {
                return (
                  <li key={productKey(p)}>
                    <div>
                      <strong>{edit.title}</strong>
                      <small>
                        {p.supplier} ·{" "}
                        {categories.find((c) => c.id === edit.categoryId)?.name ?? "Nezaradené"}
                        {edit.hidden ? " · Skrytý" : ""}
                      </small>
                      <small>
                        {state === "review"
                          ? "Skontrolujte plemená v atlase"
                          : breeds.join(", ") || "Bez označenia plemena"}
                      </small>
                    </div>
                    <button type="button" disabled={busy} onClick={() => selectProduct(p)}>
                      Upraviť
                    </button>
                  </li>
                );
              })}
            </ul>
            {reviewed.length > rowLimit && (
              <button type="button" onClick={() => setRowLimit((n) => n + 48)}>
                Zobraziť ďalších {Math.min(48, reviewed.length - rowLimit)} produktov
              </button>
            )}
            {source && productForm && (
              <form onSubmit={saveProduct} className={styles.form}>
                <h4>Úprava produktu · {source.supplier}</h4>
                <label>
                  Názov
                  <input
                    required
                    maxLength={200}
                    value={productForm.title}
                    onChange={(e) => setProductForm((f) => f && { ...f, title: e.target.value })}
                  />
                </label>
                <label>
                  Popis
                  <textarea
                    maxLength={5000}
                    rows={5}
                    value={productForm.description}
                    onChange={(e) =>
                      setProductForm((f) => f && { ...f, description: e.target.value })
                    }
                  />
                </label>
                <label>
                  Kategória
                  <select
                    value={productForm.categoryId ?? ""}
                    onChange={(e) =>
                      setProductForm((f) => f && { ...f, categoryId: e.target.value || null })
                    }
                  >
                    <option value="">Nezaradené</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Predajná cena v EUR (prázdne = bez ceny)
                  <input
                    inputMode="decimal"
                    maxLength={9}
                    placeholder="24,90"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </label>
                <p className={styles.help}>
                  Plemená rozpoznané z názvu produktu môžeš upraviť. Uložený ručný výber má
                  prednosť.
                </p>
                <AdminShopBreedPicker
                  key={productForm.key}
                  options={atlas}
                  ids={productForm.breedIds ?? []}
                  disabled={busy}
                  onChange={(breedIds) => setProductForm((f) => f && { ...f, breedIds })}
                />
                <fieldset className={styles.breeds}>
                  <legend>Séria potlačí</legend>
                  <label>
                    Názov série (nepovinné)
                    <input
                      list="shop-series"
                      maxLength={64}
                      placeholder="Napríklad Ranná káva"
                      value={productForm.motifSeries ?? ""}
                      onChange={(e) =>
                        setProductForm((f) => f && { ...f, motifSeries: e.target.value })
                      }
                    />
                  </label>
                  <datalist id="shop-series">
                    {[...new Set(settings.edits.map((e) => e.motifSeries).filter(Boolean))].map(
                      (name) => (
                        <option key={name} value={name} />
                      ),
                    )}
                  </datalist>
                  <p className={styles.help}>
                    Rovnaký názov použite len pre rovnaký výrobok a dizajn s rôznymi plemenami.
                    Každý výrobok musí mať vlastnú hotovú potlač, fotografiu a jedno označené
                    plemeno. Cena, kategória, veľkosti aj farby musia súhlasiť.
                  </p>
                </fieldset>
                <fieldset className={styles.variants}>
                  <legend>Povolené varianty podľa dodávateľa</legend>
                  {!available.length ? (
                    <p>
                      Dodávateľ zatiaľ neposkytol overené identifikátory dostupných variantov; nové
                      možnosti nevytvárame.
                    </p>
                  ) : (
                    available.map((v) => (
                      <label key={v.id}>
                        <input
                          type="checkbox"
                          checked={enabled.includes(v.id)}
                          onChange={(e) =>
                            setProductForm(
                              (f) =>
                                f && {
                                  ...f,
                                  variantIds: e.target.checked
                                    ? [...new Set([...enabled, v.id])]
                                    : enabled.filter((id) => id !== v.id),
                                },
                            )
                          }
                        />
                        <span>
                          {customerVariant(v.label)}
                          {v.available === null ? " · dostupnosť neoverená" : ""}
                        </span>
                      </label>
                    ))
                  )}
                  <button
                    type="button"
                    onClick={() => setProductForm((f) => f && { ...f, variantIds: null })}
                  >
                    Zrušiť vlastný výber variantov
                  </button>
                  <p className={styles.help}>
                    Nedostupné varianty sa nedajú povoliť. Veľkosť a farba musia pochádzať z
                    aktuálneho katalógu.
                  </p>
                </fieldset>
                <label>
                  Veľkostná tabuľka / poznámka (voliteľné)
                  <textarea
                    maxLength={2000}
                    rows={4}
                    value={productForm.sizeGuide}
                    onChange={(e) =>
                      setProductForm((f) => f && { ...f, sizeGuide: e.target.value })
                    }
                  />
                </label>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={
                      productForm.photoPersonalization === true ||
                      promisesCustomerPhoto(productForm.title)
                    }
                    disabled={promisesCustomerPhoto(productForm.title)}
                    onChange={(e) =>
                      setProductForm((f) => f && { ...f, photoPersonalization: e.target.checked })
                    }
                  />
                  Vlastná fotka psa (iba testovací náhľad)
                </label>
                <p className={styles.help}>
                  Ak názov sľubuje vlastnú fotku, nahratie je povolené automaticky. Pri ostatných
                  produktoch ho môžeš povoliť ručne. Fotka zostáva v prehliadači; skutočná výroba s
                  fotkou zatiaľ nie je možná.
                </p>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={productForm.hidden}
                    onChange={(e) => setProductForm((f) => f && { ...f, hidden: e.target.checked })}
                  />
                  Skryť v súkromnom zákazníckom náhľade
                </label>
                <div className={styles.actions}>
                  <button type="submit" disabled={busy}>
                    Uložiť produkt
                  </button>
                  <button type="button" disabled={busy} onClick={() => setProductForm(null)}>
                    Zavrieť úpravy
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </details>
      <details id="eshop-predajna-doprava" style={{ scrollMarginTop: 16 }} className={styles.panel}>
        <summary>Predajná doprava · ceny v EUR</summary>
        {usableShipping ? (
          <AdminShopShippingSettings
            settings={usableShipping}
            onChange={(updated) => queryClient.setQueryData(shippingKey, updated)}
          />
        ) : shippingQuery.isError ? (
          <p role="alert" className={styles.error}>
            Ceny dopravy sa nepodarilo načítať.{" "}
            <button type="button" onClick={() => void shippingQuery.refetch()}>
              Skúsiť znova
            </button>
          </p>
        ) : (
          <p role="status">Načítavam sadzby dopravy…</p>
        )}
      </details>
      <div id="eshop-pravna-priprava" style={{ scrollMarginTop: 16 }}>
        <AdminShopLaunchChecklist />
      </div>
      {supplierTools}
    </>
  );
  return (
    <AdminRealShopPreview
      routeBase="/admin/eshop"
      persistTestRecords
      products={preparedProducts}
      categoryList={categories}
      shippingSettings={usableShipping}
      adminNavigation={supplierNavigation}
      adminTools={adminTools}
      supplierWarning={supplierWarning}
    />
  );
}
