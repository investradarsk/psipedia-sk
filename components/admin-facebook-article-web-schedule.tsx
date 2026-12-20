"use client";

import { useState } from "react";
import { AdminActionButton } from "@/components/admin-interaction-system";
import type { FacebookImagePost } from "@/lib/facebook-image-post";
import { facebookArticleScheduleTimes } from "@/lib/facebook-article-web-schedule";

type ScheduledDraft = { id: number; status: "scheduled"; publishedAt: string; updatedAt: string };
export function AdminFacebookArticleWebSchedule({articleId, version, disabled, onScheduled, inline = false, initialDateTime = "", initialRepeatedHour = "", onBusyChange}: {
  articleId: number;
  version: string;
  disabled: boolean;
  inline?: boolean;
  initialDateTime?: string;
  initialRepeatedHour?: string;
  onBusyChange?: (busy: boolean) => void;
  onScheduled: (article: ScheduledDraft, post: FacebookImagePost) => void;
}) {
  const [dateTime, setDateTime] = useState(initialDateTime);
  const [repeatedHour, setRepeatedHour] = useState(initialRepeatedHour);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [readbackRequired, setReadbackRequired] = useState(false);
  const [date, time] = dateTime.split("T");
  let proposed: ReturnType<typeof facebookArticleScheduleTimes> | undefined;
  let timeError = "";
  if (date && time) {
    try { proposed = facebookArticleScheduleTimes(date, time, repeatedHour); }
    catch (reason) { timeError = reason instanceof Error ? reason.message : "Skontroluj termín."; }
  }
  const canSchedule = !disabled && !busy && (inline || confirmed) && !!proposed && !readbackRequired;
  async function schedule() {
    if (!canSchedule || !proposed) return;
    setBusy(true);onBusyChange?.(true);setError("");
    try {
      const response = await fetch(`/api/admin/facebook-articles/${articleId}`, {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmWebsiteAndFacebook: true, expectedUpdatedAt: version, date, time, repeatedHour }),
      });
      const result = await response.json() as { article?: ScheduledDraft; facebookAt?: string; post?: FacebookImagePost; error?: string };
      if (!response.ok) {
        setError(result.error || "Naplánovanie sa nepotvrdilo.");
        if (response.status >= 500) setReadbackRequired(true);
        return;
      }
      if (!result.article || result.article.id !== articleId || result.article.status !== "scheduled" ||
          result.article.publishedAt !== proposed.websiteAt || result.facebookAt !== proposed.facebookAt ||
          !result.post || result.post.status !== "scheduled" || result.post.approvalStatus !== "APPROVED") {
        throw new Error("Výsledok nie je istý. Pred ďalším pokusom obnov editor.");
      }
      onScheduled(result.article,result.post);
    } catch (reason) {
      setReadbackRequired(true);
      setError(reason instanceof Error ? reason.message : "Výsledok sa nepodarilo overiť. Pred ďalším pokusom obnov editor.");
    } finally { setBusy(false);onBusyChange?.(false); }
  }
  return <section className="admin-field" aria-label="Naplánovanie webu a Facebooku">
    <strong>Naplánovať článok aj Facebook</strong>
    <p>Zadaj čas príspevku na Facebooku. Článok sa naplánuje na web o 5 minút skôr. Facebook počká, kým bude článok verejne dostupný.</p>
    <label>Plánovaný čas na Facebooku (Bratislava)
      <input type="datetime-local" value={dateTime} disabled={disabled || busy}
        onChange={event => { setDateTime(event.target.value); setConfirmed(false); }}/>
    </label>
    {timeError.includes("opakuje") || repeatedHour ? <label>Opakovaný čas po zmene hodín
      <select value={repeatedHour} disabled={disabled || busy}
        onChange={event => { setRepeatedHour(event.target.value); setConfirmed(false); }}>
        <option value="">Vyber výskyt</option><option value="earlier">Prvý výskyt</option><option value="later">Druhý výskyt</option>
      </select>
    </label> : null}
    {timeError && <p role="status">{timeError}</p>}
    {proposed && (inline
      ? <p aria-live="polite">Web {proposed.websiteWall.date}, {proposed.websiteWall.time} · Facebook {date}, {time} (Bratislava)</p>
      : <p aria-live="polite">Psipedia: {proposed.websiteWall.date}, {proposed.websiteWall.time} (Bratislava)</p>)}
    {!inline && <label className="admin-check"><input type="checkbox" checked={confirmed} disabled={disabled || busy || !proposed}
      onChange={event => setConfirmed(event.target.checked)}/> Potvrdzujem naplánovanie článku aj odoslania na Facebook.</label>}
    <AdminActionButton type="button" variant="secondary" disabled={!canSchedule}
      onClick={() => void schedule()}>{inline ? "Naplánovať" : "Naplánovať web a Facebook"}</AdminActionButton>
    {disabled && <small>Najprv ulož neuložené zmeny článku.</small>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
