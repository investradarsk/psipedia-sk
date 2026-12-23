"use client";
import { useEffect, useRef, useState } from "react";
import {
  MAX_PROOF_BYTES,
  proofNames,
  validProofDimensions,
} from "@/lib/shop-private-personalization";
import { customerPhotoCrop } from "@/lib/shop-private-photo";
import styles from "./admin-shop-customer-photo-proof.module.css";

const allowed = ["image/jpeg", "image/png", "image/webp"];
const initialCrop = { zoom: 1, x: 50, y: 50 };

export function ShopCustomerPhotoProof({ dog, owner }: { dog: string; owner: string }) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState(initialCrop);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const names = proofNames(owner, dog);
  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  useEffect(() => () => bitmap?.close(), [bitmap]);

  function remove() {
    request.current += 1;
    setBitmap(null);
    setCrop(initialCrop);
    setError("");
    setLoading(false);
    if (input.current) input.current.value = "";
  }

  async function upload(file?: File) {
    if (!file) return;
    remove();
    if (!allowed.includes(file.type) || !file.size || file.size > MAX_PROOF_BYTES) {
      setError("Vyberte JPG, PNG alebo WebP do 8 MB.");
      return;
    }
    const token = request.current;
    setLoading(true);
    try {
      // Decode locally; no object URL, upload, storage or external service.
      const decoded = await createImageBitmap(file);
      if (token !== request.current) {
        decoded.close();
        return;
      }
      if (!validProofDimensions(decoded.width, decoded.height)) {
        decoded.close();
        setError("Fotografia musí mať aspoň 128 × 128 px, najviac 7 000 px na stranu a 25 Mpx.");
        return;
      }
      setBitmap(decoded);
    } catch {
      if (token === request.current)
        setError("Fotografiu sa nepodarilo otvoriť. Skúste iný JPG, PNG alebo WebP.");
    } finally {
      if (token === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !bitmap) return;
    const square = customerPhotoCrop(bitmap.width, bitmap.height, crop.zoom, crop.x, crop.y);
    ctx.clearRect(0, 0, 480, 560);
    ctx.fillStyle = "#fffdf9";
    ctx.fillRect(0, 0, 480, 560);
    ctx.save();
    ctx.beginPath();
    ctx.arc(240, 222, 194, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(bitmap, square.left, square.top, square.size, square.size, 46, 28, 388, 388);
    ctx.restore();
    ctx.strokeStyle = "#27654b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(240, 222, 196, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#174d3a";
    ctx.font = "bold 30px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (names) ctx.fillText(names, 240, 476, 420);
  }, [bitmap, crop, names]);

  return (
    <section className={styles.proof} aria-label="Personalizácia vlastnou fotografiou">
      <strong>Vlastná fotografia psa</strong>
      <p>Vyberte obľúbenú fotku, nastavte výrez a skontrolujte motív s menom.</p>
      <label className={styles.upload}>
        Nahrať fotku psa
        <input
          ref={input}
          type="file"
          accept={allowed.join(",")}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <small>JPG, PNG, WebP · do 8 MB</small>
      </label>
      {loading && <p role="status">Načítavam fotografiu…</p>}
      {error && <p role="alert">{error}</p>}
      {bitmap && (
        <>
          <canvas
            ref={canvas}
            width={480}
            height={560}
            role="img"
            aria-label="Živý náhľad fotografie a mena"
          />
          <div className={styles.controls}>
            {(
              [
                ["zoom", "Priblíženie", 1, 3, 0.05],
                ["x", "Vodorovný posun", 0, 100, 1],
                ["y", "Zvislý posun", 0, 100, 1],
              ] as const
            ).map(([key, title, min, max, step]) => (
              <label key={key}>
                {title}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={crop[key]}
                  onChange={(e) => setCrop((old) => ({ ...old, [key]: Number(e.target.value) }))}
                />
              </label>
            ))}
          </div>
          <div className={styles.actions}>
            <button type="button" onClick={() => setCrop(initialCrop)}>
              Obnoviť výrez
            </button>
            <button type="button" onClick={remove}>
              Odstrániť fotku
            </button>
          </div>
          {Math.min(bitmap.width, bitmap.height) / crop.zoom < 600 && (
            <p>Výrez má nižšie rozlíšenie. Pre tlač odporúčame väčšiu fotografiu.</p>
          )}
        </>
      )}
      <p>
        Fotografia zostáva iba v tomto prehliadači a po opustení detailu sa odstráni. Ide o skúšobný
        motív, nie o výrobný súbor ani maketu od dodávateľa.
      </p>
    </section>
  );
}
