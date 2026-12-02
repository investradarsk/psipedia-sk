"use client";

import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { useState, type ImgHTMLAttributes } from "react";
import { ImageDisplay } from "@/components/image-display";
import type { ImageDisplayConfig, ImageDisplayContext } from "@/lib/image-display";
import {
  getEventFallbackImage,
  getEventFallbackSrcSet,
  getEventOwnImage,
  eventTypePresentation,
} from "@/lib/event-type-presentation";
import type { EventType } from "@/lib/events";
import type { SmartImageMode } from "@/lib/smart-image";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "onError"> & {
  imageUrl: string | null;
  /** Use the published event relay for third-party photos when needed. */
  eventId?: number;
  eventType: EventType;
  mode?: SmartImageMode;
  context?: ImageDisplayContext;
  config?: ImageDisplayConfig | null;
};

/** Event-only failure handling. The initial image is selected during SSR. */
export function EventImage({
  imageUrl,
  eventId,
  eventType,
  mode,
  context = "thumbnail",
  config,
  alt,
  ...props
}: Props) {
  const ownImage = getEventOwnImage(imageUrl);
  // Keep failure state tied to the exact URL so a new event/photo is never stuck
  // displaying the previous event's illustration.
  const [attempt, setAttempt] = useState<{
    source: string;
    stage: "original" | "proxy" | "fallback";
  } | null>(null);
  const remote = Boolean(ownImage && /^https?:\/\//i.test(ownImage));
  const proxy =
    remote && Number.isSafeInteger(eventId) && (eventId ?? 0) > 0
      ? `/api/public/events/image/${eventId}`
      : null;
  // Detail heroes need a dependable first render. The same-origin relay
  // avoids providers blocking images embedded on a different site.
  const startsWithRelay = Boolean(proxy && context === "detail");
  const stage = attempt?.source === ownImage ? attempt.stage : "primary";
  const usingRelay = stage === "proxy" || (stage === "primary" && startsWithRelay);
  const real = Boolean(ownImage && stage !== "fallback");
  const src = real ? (usingRelay && proxy ? proxy : ownImage!) : getEventFallbackImage(eventType);
  const responsiveSources =
    real && stage === "primary" && !usingRelay
      ? responsiveMediaSrcSet(src, [320, 480, 640, 768, 960, 1280])
      : undefined;
  const imageProps = {
    ...props,
    src,
    // A failed resized R2 variant must not hide a working original.
    srcSet: responsiveSources,
    alt: real
      ? alt
      : alt === ""
        ? ""
        : `Ilustračný obrázok – ${eventTypePresentation[eventType].label.toLocaleLowerCase("sk")}`,
    width: 1280,
    height: 800,
    "data-event-image-source": real ? "real" : "fallback",
    onImageFailure: () => {
      if (!real || !ownImage) return;
      if (stage === "primary") {
        if (startsWithRelay || responsiveSources) {
          setAttempt({ source: ownImage, stage: "original" });
          return;
        }
        if (proxy) {
          setAttempt({ source: ownImage, stage: "proxy" });
          return;
        }
      }
      console.warn("Event photograph failed to load; displaying category illustration.");
      setAttempt({ source: ownImage, stage: "fallback" });
    },
  };
  return real ? (
    <ImageDisplay
      key={`${src}:${stage}`}
      roleHint="generic"
      {...imageProps}
      referrerPolicy={remote ? "no-referrer" : props.referrerPolicy}
      src={src}
      alt={imageProps.alt ?? ""}
      context={context}
      config={config}
      legacyMode={mode}
    />
  ) : (
    // Optimized local artwork intentionally skips smart image analysis.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      src={src}
      width={1280}
      height={800}
      data-event-image-source="fallback"
      srcSet={getEventFallbackSrcSet(eventType)}
      sizes={props.sizes ?? "(max-width: 760px) calc(100vw - 32px), (max-width: 1199px) 50vw, 33vw"}
      alt={imageProps.alt}
      style={{ ...props.style, objectFit: "cover" }}
    />
  );
}
