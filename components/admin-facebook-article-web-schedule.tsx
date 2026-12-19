"use client";

import { useState } from "react";
import { AdminActionButton } from "@/components/admin-interaction-system";
import { facebookArticleScheduleTimes } from "@/lib/facebook-article-web-schedule";

type ScheduledDraft = { id: number; status: "scheduled"; publishedAt: string; updatedAt: string };
export function AdminFacebookArticleWebSchedule({articleId, version, disabled, onScheduled}: {
  articleId: number;
  version: string;
  disabled: boolean;
  onScheduled: (article: ScheduledDraft) => void;
}) {
  const [dateTime, setDateTime] = useState("");
  const [repeatedHour, setRepeatedHour] = useState("");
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
  async function schedule() {
    if (busy || disabled || !confirmed || !proposed || readbackRequired) return;
    setBusy(true);setError("");
    try {
      const response = await fetch(`/api/admin/facebook-articles/${articleId}`, {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmWebsiteOnly: true, expectedUpdatedAt: version, date, time, repeatedHour }),
      });
      const result = await response.json() as { article?: ScheduledDraft; submittedToFacebook?: boolean; error?: string };
      if (!response.ok) {
        setError(result.error || "Naplánovanie sa nepotvrdilo.");
        if (response.status >= 500) setReadbackRequired(true);
        return;
      }
      if (!result.article || result.article.id !== articleId || result.article.status !== "scheduled" ||
          result.article.publishedAt !== proposed.websiteAt || result.submittedToFacebook !== false) {
        throw new Error("Výsledok nie je istý. Pred ďalším pokusom obnov editor.");
      }
      onScheduled(result.article);
    } catch (reason) {
      setReadbackRequired(true);
      setError(reason instanceof Error ? reason.message : "Výsledok sa nepodarilo overiť. Pred ďalším pokusom obnov editor.");
    } finally { setBusy(false); }
  }
  return <section className="admin-field" aria-label="Publikovanie pred ručným zdieľaním na Facebooku">
    <strong>Najprv zverejniť článok na Psipedii</strong>
    <p>Zadaj čas, keď chceš príspevok zverejniť ručne na Facebooku. Psipedia naplánuje článok o 5 minút skôr. Na Facebook nič neodošle.</p>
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
    {proposed && <p aria-live="polite">Psipedia: {proposed.websiteWall.date}, {proposed.websiteWall.time} (Bratislava)</p>}
    <label className="admin-check"><input type="checkbox" checked={confirmed} disabled={disabled || busy || !proposed}
      onChange={event => setConfirmed(event.target.checked)}/> Potvrdzujem naplánovanie uloženej verzie článku na webe.</label>
    <AdminActionButton type="button" variant="secondary" disabled={disabled || busy || !confirmed || !proposed || readbackRequired}
      onClick={() => void schedule()}>Naplánovať iba na webe</AdminActionButton>
    {disabled && <small>Najprv ulož neuložené zmeny článku.</small>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
