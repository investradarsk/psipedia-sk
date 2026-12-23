"use client";
import { useEffect, useRef, useState } from "react";
import {
  applyShopTestMutation,
  emptyShopTestRecords,
  parseShopTestRecords,
  type ShopTestMutation,
  type ShopTestRecords,
} from "@/lib/shop-private-test-records";

const endpoint = "/api/admin/eshop/test-records";
export function useShopTestRecords(persist: boolean) {
  const [records, setRecords] = useState<ShopTestRecords>(emptyShopTestRecords);
  const [ready, setReady] = useState(!persist);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(records);
  const lock = useRef(false);
  useEffect(() => {
    if (!persist) return;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error("Testovacie úložisko zatiaľ nie je dostupné.");
        const data = parseShopTestRecords(await response.json());
        if (!controller.signal.aborted) {
          ref.current = data;
          setRecords(data);
          setReady(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Testovacie úložisko sa nenačítalo. Obnov stránku.");
      });
    return () => controller.abort();
  }, [persist]);
  async function mutate(change: ShopTestMutation): Promise<boolean> {
    if (!ready || lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const current = ref.current;
      const expected = applyShopTestMutation(current, change);
      let next = expected;
      if (persist) {
        const response = await fetch(endpoint, {
          method: "PUT",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: current.revision, change }),
        });
        if (!response.ok)
          throw Error(
            response.status === 409
              ? "Testy sa medzitým zmenili. Obnov stránku."
              : "Testovací záznam sa nepodarilo uložiť.",
          );
        next = parseShopTestRecords(await response.json());
        if (next.revision !== expected.revision)
          throw Error("Neplatná uložená verzia. Obnov stránku.");
      }
      ref.current = next;
      setRecords(next);
      return true;
    } catch (error) {
      setError(
        error instanceof Error && !("issues" in error)
          ? error.message
          : "Neplatné testovacie údaje alebo dosiahnutý limit.",
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { records, ready, busy, error, mutate };
}
