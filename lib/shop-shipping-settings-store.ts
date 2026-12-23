import { env } from "cloudflare:workers";
import { initialShopShippingSettings, parseShopShippingSettings, type ShopShippingSettings } from "@/lib/private-shop-shipping";
type Bindings={DB?:D1Database};
export function shopShippingDatabase() {
  const db=(env as unknown as Bindings).DB;
  if(!db)throw Error("Databáza e-shopu nie je pripojená.");
  return db;
}
// Same lazy private-settings pattern as shop-catalog-store. No public page calls this.
async function ensureSchema(db:D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS admin_shop_shipping_settings (
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
    payload_json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
  )`).run();
}
export class ShopShippingConflict extends Error {}
export async function readShopShippingSettings(db=shopShippingDatabase()):Promise<ShopShippingSettings> {
  await ensureSchema(db);
  const row=await db.prepare("SELECT revision,payload_json FROM admin_shop_shipping_settings WHERE id=1").first<{revision:number;payload_json:string}>();
  if(!row)return initialShopShippingSettings();
  const data=parseShopShippingSettings(JSON.parse(row.payload_json));
  if(data.revision!==row.revision||data.revision===0)throw Error("Uložené nastavenia dopravy sú neplatné.");
  return data;
}
export async function saveShopShippingSettings(db:D1Database,previous:number,settings:ShopShippingSettings,actor:string):Promise<ShopShippingSettings> {
  const valid=parseShopShippingSettings(settings);
  if(valid.revision!==previous+1||!actor)throw Error("Neplatná verzia nastavení dopravy.");
  await ensureSchema(db);
  const payload=JSON.stringify(valid);
  if(payload.length>25000)throw Error("Nastavenia dopravy sú príliš veľké.");
  const now=new Date().toISOString();
  const result=previous===0
    ?await db.prepare("INSERT OR IGNORE INTO admin_shop_shipping_settings (id,revision,payload_json,updated_at,updated_by) VALUES(1,?,?,?,?)").bind(valid.revision,payload,now,actor).run()
    :await db.prepare("UPDATE admin_shop_shipping_settings SET revision=?,payload_json=?,updated_at=?,updated_by=? WHERE id=1 AND revision=?").bind(valid.revision,payload,now,actor,previous).run();
  if(Number(result.meta?.changes)!==1)throw new ShopShippingConflict("Nastavenia dopravy medzitým upravil iný používateľ. Obnov stránku.");
  return valid;
}
