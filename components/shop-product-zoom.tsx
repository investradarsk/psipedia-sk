"use client";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import styles from "./admin-real-shop-preview.module.css";

type Props = {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  gallery: readonly { url: string; label?: string }[];
  url: string;
  onSelect: (url: string) => void;
  names: string;
  children: ReactNode;
  expanded?: ReactNode;
};

export function ShopProductZoom({
  dialog,
  title,
  gallery,
  url,
  onSelect,
  names,
  children,
  expanded,
}: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [position, setPosition] = useState(55);
  const [dark, setDark] = useState(false);
  const [original, setOriginal] = useState(false);
  const index = gallery.findIndex((photo) => photo.url === url);
  const multiple = gallery.length > 1 && index >= 0;
  function move(direction: number) {
    if (multiple) onSelect(gallery[(index + direction + gallery.length) % gallery.length].url);
  }
  const preview = !!names && !original;
  const picture = (content: ReactNode) => (
    <span className={styles.zoomPicture}>
      {content}
      {preview && (
        <svg
          aria-label={"Orientačný náhľad mena " + names}
          role="img"
          viewBox="0 0 100 100"
          className={styles.zoomText}
        >
          <text
            x="50"
            y={position}
            textAnchor="middle"
            dominantBaseline="middle"
            fontWeight="700"
            fontSize={Math.min(6.5, 62 / Math.max(1, Array.from(names).length))}
            fill={dark ? "#172f27" : "#fff"}
            stroke={dark ? "#ffffffa6" : "#132e2699"}
            strokeWidth=".32"
            paintOrder="stroke"
          >
            {names}
          </text>
        </svg>
      )}
    </span>
  );
  return (
    <>
      <button
        type="button"
        className={styles.zoomTrigger}
        onClick={() => dialog.current?.showModal()}
        aria-label="Zväčšiť fotografiu"
      >
        {picture(children)}
        <span aria-hidden="true">{preview ? "Náhľad mena · " : ""}⤢ Zväčšiť</span>
      </button>
      <dialog
        ref={dialog}
        className={styles.zoomDialog}
        aria-label="Zväčšená fotografia"
        onKeyDown={(e) => {
          if (
            !multiple ||
            e.target instanceof HTMLInputElement ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey
          )
            return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            move(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        <div className={styles.zoomHeader}>
          <strong>{title}</strong>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Zavrieť fotografiu"
          >
            ×
          </button>
        </div>
        <div
          className={styles.zoomStage}
          onTouchStart={(e) => {
            const t = e.touches[0];
            start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchCancel={() => {
            start.current = null;
          }}
          onTouchEnd={(e) => {
            const from = start.current;
            start.current = null;
            if (!from || e.touches.length) return;
            const t = e.changedTouches[0],
              dx = t.clientX - from.x,
              dy = t.clientY - from.y;
            if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
          }}
        >
          {picture(expanded ?? children)}
          {multiple && (
            <>
              <button type="button" aria-label="Predchádzajúca fotografia" onClick={() => move(-1)}>
                ‹
              </button>
              <button type="button" aria-label="Ďalšia fotografia" onClick={() => move(1)}>
                ›
              </button>
            </>
          )}
        </div>
        {multiple && (
          <p className={styles.zoomCount} aria-live="polite" aria-atomic="true">
            {index + 1} / {gallery.length}
            {gallery[index]?.label && " · " + gallery[index].label}
          </p>
        )}
        {names && (
          <div className={styles.zoomOptions}>
            <label>
              <input
                type="checkbox"
                checked={original}
                onChange={(e) => setOriginal(e.target.checked)}
              />{" "}
              Pôvodná fotka bez mena
            </label>
            {preview && (
              <>
                <label>
                  Poloha mena
                  <input
                    type="range"
                    min="10"
                    max="90"
                    value={position}
                    onChange={(e) => setPosition(Number(e.target.value))}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={dark}
                    onChange={(e) => setDark(e.target.checked)}
                  />{" "}
                  Tmavý text
                </label>
                <small>Orientačný náhľad. Poloha a farba sa do výroby neprenášajú.</small>
              </>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
