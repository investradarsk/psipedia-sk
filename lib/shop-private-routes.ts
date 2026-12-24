export type PrivateShopRoute =
  | {
      kind:
        | "home"
        | "catalog"
        | "favorites"
        | "help"
        | "account"
        | "cart"
        | "checkout"
        | "management"
        | "missing";
    }
  | { kind: "category"; id: string }
  | { kind: "product"; supplier: "Printify" | "Printful"; id: string };

const fixed = {
  produkty: "catalog",
  oblubene: "favorites",
  pomoc: "help",
  ucet: "account",
  kosik: "cart",
  pokladna: "checkout",
  sprava: "management",
} as const;
const safeId = (id: string) => !!id && id.length <= 100 && /^[a-zA-Z0-9_-]+$/.test(id);

export function parsePrivateShopSegments(parts: string[]): PrivateShopRoute {
  if (!parts.length) return { kind: "home" };
  if (parts.length === 1 && Object.hasOwn(fixed, parts[0])) {
    return { kind: fixed[parts[0] as keyof typeof fixed] };
  }
  if (parts.length === 2 && parts[0] === "kategoria" && safeId(parts[1])) {
    return { kind: "category", id: parts[1] };
  }
  if (parts.length === 3 && parts[0] === "produkt" && safeId(parts[2])) {
    if (parts[1] === "printify") return { kind: "product", supplier: "Printify", id: parts[2] };
    if (parts[1] === "printful") return { kind: "product", supplier: "Printful", id: parts[2] };
  }
  return { kind: "missing" };
}

export function parsePrivateShopPath(path: string, base: string): PrivateShopRoute {
  if (path === base || path === base + "/") return { kind: "home" };
  if (!path.startsWith(base + "/")) return { kind: "missing" };
  return parsePrivateShopSegments(
    path
      .slice(base.length + 1)
      .replace(/\/$/, "")
      .split("/"),
  );
}

export function privateShopHref(base: string, route: PrivateShopRoute): string {
  if (route.kind === "category" && safeId(route.id)) return base + "/kategoria/" + route.id;
  if (route.kind === "product" && safeId(route.id))
    return base + "/produkt/" + route.supplier.toLowerCase() + "/" + route.id;
  const entry = Object.keys(fixed).find((key) => fixed[key as keyof typeof fixed] === route.kind);
  return entry ? base + "/" + entry : base;
}
