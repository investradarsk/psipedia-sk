"use client";
import { PublicNotice } from "@/components/public-visual-system/public-result-states";

import {
  PublicTextarea,
  PublicTextInput,
} from "@/components/public-visual-system/public-form-controls";

import { FormEvent, useEffect, useState } from "react";

type Result = { type: "success" | "error"; text: string } | null;

type ArticleFeedbackProps = {
  articlePath: string;
  articleTitle: string;
  articleSlug: string;
};

// App Router may reuse this component across article detail links. Keep a
// separate state boundary per canonical article path, including any pending
// request result, so a comment or confirmation never migrates to another article.
export function ArticleFeedback(props: ArticleFeedbackProps) {
  return <ArticleFeedbackForm key={props.articlePath} {...props} />;
}

function ArticleFeedbackForm({
  articlePath,
  articleTitle,
  articleSlug,
}: ArticleFeedbackProps) {
  const storageKey = `psipedia:feedback:${articlePath}`;
  const [choice, setChoice] = useState<"yes" | "no" | null>(null);
  const [missingText, setMissingText] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<Result>(null);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;

    // This optional enhancement must not be a required RSC client module.
    void import("./article-read-tracker")
      .then(({ startArticleReadTracker }) => {
        if (!disposed) stop = startArticleReadTracker(articleSlug);
      })
      .catch(() => {
        // A missing analytics chunk must not prevent reading or giving feedback.
      });

    return () => {
      disposed = true;
      stop?.();
    };
  }, [articleSlug]);

  async function send(helpful: boolean) {
    setSending(true);
    setResult(null);
    try {
      const response = await fetch("/api/article-feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ articlePath, articleTitle, helpful, missingText, website }),
      });
      const data = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok || !data.success)
        throw new Error(data.error || "Hodnotenie sa nepodarilo odoslať.");
      try {
        window.localStorage.setItem(storageKey, "submitted");
      } catch {
        /* hodnotenie zostáva uložené na serveri */
      }
      setSubmitted(true);
      setResult({ type: "success", text: "Ďakujeme. Vaša odpoveď pomôže zlepšovať Psipediu." });
    } catch (error) {
      setResult({
        type: "error",
        text: error instanceof Error ? error.message : "Hodnotenie sa nepodarilo odoslať.",
      });
    } finally {
      setSending(false);
    }
  }

  function submitNo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(false);
  }

  if (submitted && !result) {
    return (
      <section className="article-feedback is-complete" aria-label="Hodnotenie článku">
        <strong>Ďakujeme za hodnotenie.</strong>
      </section>
    );
  }

  return (
    <section className="article-feedback" aria-labelledby="article-feedback-title">
      <div className="article-feedback-heading">
        <div>
          <h2 id="article-feedback-title">Bol pre vás článok užitočný?</h2>
          <p>Jedným kliknutím nám pomôžete zlepšovať obsah.</p>
        </div>
      </div>
      {!submitted && (
        <>
          <div className="article-feedback-actions">
            <button
              type="button"
              disabled={sending}
              onClick={() => {
                setChoice("yes");
                void send(true);
              }}
            >
              Áno
            </button>
            <button
              type="button"
              className={choice === "no" ? "is-active" : ""}
              disabled={sending}
              onClick={() => setChoice("no")}
            >
              Nie
            </button>
          </div>
          {choice === "no" && (
            <form className="article-feedback-form" onSubmit={submitNo}>
              <label htmlFor="article-feedback-missing">
                Čo vám v článku chýbalo? <small>nepovinné</small>
              </label>
              <PublicTextarea
                appearance="context"
                id="article-feedback-missing"
                value={missingText}
                onChange={(event) => setMissingText(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Napíšte krátky podnet pre redakciu…"
              />
              <label className="article-feedback-honeypot" aria-hidden="true">
                <span>Web</span>
                <PublicTextInput
                  appearance="context"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </label>
              <div>
                <small>{missingText.length} / 500</small>
                <button type="submit" disabled={sending}>
                  {sending ? "Odosielam…" : "Odoslať odpoveď"}
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {result && (
        <PublicNotice
          appearance="context"
          tone={result.type === "error" ? "error" : "success"}
          className={`article-feedback-result is-${result.type}`}
          role="status"
        >
          {result.text}
        </PublicNotice>
      )}
    </section>
  );
}
