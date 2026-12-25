"use client";
import { useEffect, useState } from "react";
import styles from "./shop-share-preview.module.css";
export function AdminShopSharePreview() {
  const [expires, setExpires] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    fetch("/api/admin/eshop/share-preview", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = (await r.json()) as { active?: { expiresAt: string } | null };
        setExpires(data.active?.expiresAt ?? null);
      })
      .catch(() => setMessage("Stav odkazu sa nepodarilo načítať."))
      .finally(() => setBusy(false));
  }, []);
  async function change(action: "create" | "revoke") {
    if (
      expires &&
      !window.confirm(
        action === "create"
          ? "Vytvorením nového odkazu zneplatníte doterajší. Pokračovať?"
          : "Zneplatniť zdieľaný odkaz?",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/eshop/share-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      const data = (await response.json()) as {
        active?: { expiresAt: string } | null;
        link?: string;
      };
      setExpires(data.active?.expiresAt ?? null);
      setLink(data.link ?? "");
      setMessage(
        action === "revoke"
          ? "Odkaz bol zrušený."
          : "Odkaz bol vytvorený. Skopírujte ho teraz; neskôr sa z bezpečnostných dôvodov nezobrazí.",
      );
    } catch {
      setMessage("Úprava sa nepodarila. Obnovte stránku a skúste znova.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.admin}>
      <p>
        Pošlite neverejný náhľad e-shopu komukoľvek bez prihlásenia do Adminu. Platí 7 dní, predaj
        zostáva vypnutý a interné údaje nebudú dostupné. Kto má odkaz, môže ho otvoriť alebo
        preposlať.
      </p>
      {expires && (
        <p>
          Aktívny do: {new Date(expires).toLocaleString("sk-SK", { timeZone: "Europe/Bratislava" })}
        </p>
      )}
      <div className={styles.actions}>
        <button disabled={busy} onClick={() => change("create")}>
          {expires ? "Vytvoriť nový odkaz" : "Vytvoriť odkaz"}
        </button>
        {expires && (
          <button disabled={busy} onClick={() => change("revoke")}>
            Zrušiť odkaz
          </button>
        )}
      </div>
      {link && (
        <div className={styles.actions}>
          <input
            aria-label="Odkaz na náhľad"
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setMessage("Odkaz bol skopírovaný.");
              } catch {
                setMessage("Označte a skopírujte odkaz ručne.");
              }
            }}
          >
            Kopírovať odkaz
          </button>
        </div>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
