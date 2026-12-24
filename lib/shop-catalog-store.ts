import { env } from "cloudflare:workers";
import { initialShopCatalog, type ShopCatalogSettings } from "@/lib/shop-catalog-settings";

type Bindings = { DB?: D1Database };
export function shopCatalogDatabase() {
  const db = (env as unknown as Bindings).DB;
  if (!db) throw Error("Databáza e-shopu nie je pripojená.");
  return db;
}
// Same lazy private-settings schema pattern as navigation-store. Public routes must not call this.
async function ensureSchema(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS admin_shop_catalog_settings (
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
    payload_json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
  )`,
    )
    .run();
}
export async function readShopCatalogSettings(
  db = shopCatalogDatabase(),
): Promise<ShopCatalogSettings> {
  await ensureSchema(db);
  return readShopCatalogSettingsReadOnly(db);
}
// Public catalogue reads must not create schema or write data. A missing table fails closed.
export async function readShopCatalogSettingsReadOnly(
  db = shopCatalogDatabase(),
): Promise<ShopCatalogSettings> {
  const row = await db
    .prepare("SELECT revision,payload_json FROM admin_shop_catalog_settings WHERE id=1")
    .first<{ revision: number; payload_json: string }>();
  if (!row) return initialShopCatalog();
  const data = JSON.parse(row.payload_json) as ShopCatalogSettings;
  if (
    data.revision !== row.revision ||
    !Array.isArray(data.categories) ||
    !Array.isArray(data.edits)
  )
    throw Error("Uložené nastavenia katalógu sú neplatné.");
  return data;
}
export async function saveShopCatalogSettings(
  db: D1Database,
  previous: number,
  settings: ShopCatalogSettings,
  actor: string,
) {
  if (settings.revision !== previous + 1) throw Error("Neplatná verzia katalógu.");
  await ensureSchema(db);
  const payload = JSON.stringify(settings);
  if (payload.length > 250000) throw Error("Nastavenia katalógu sú príliš veľké.");
  const now = new Date().toISOString();
  const result =
    previous === 0
      ? await db
          .prepare(
            "INSERT OR IGNORE INTO admin_shop_catalog_settings (id,revision,payload_json,updated_at,updated_by) VALUES(1,?,?,?,?)",
          )
          .bind(settings.revision, payload, now, actor)
          .run()
      : await db
          .prepare(
            "UPDATE admin_shop_catalog_settings SET revision=?,payload_json=?,updated_at=?,updated_by=? WHERE id=1 AND revision=?",
          )
          .bind(settings.revision, payload, now, actor, previous)
          .run();
  if (Number(result.meta?.changes) !== 1)
    throw Error("Iný používateľ práve zmenil katalóg. Obnov stránku.");
  return settings;
}
