import { articleAdoptionSlug, type ArticleAdoptionCards } from "@/lib/article-adoption-card";
import { PublicArticleCallout } from "@/components/public-visual-system/public-article-callout";
import { PublicPhotoGallery, PublicPhotoLightboxLink } from "@/components/public-visual-system/public-photo-gallery";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { articleBlockLabels } from "@/lib/article-blocks";
import navStyles from "@/components/admin-article-preview-nav.module.css";
import { EditorialRichText, renderInline, editorialParagraphCss } from "@/components/editorial-rich-text";
import { ArticlePromo } from "@/components/article-promo";
import { articlePromoBlockAnchor } from "@/lib/visual-library-anchors";
import { articleBlockHeadings, cleanBulletListItems, cleanNumberedListItems, type ArticleBlock } from "@/lib/article-blocks";
import { legacyRichTextToDocument } from "@/lib/editorial-content";
import { normalizeEditorialExternalVideo } from "@/lib/editorial-video";
import videoStyles from "./article-video-embed.module.css";
import breedBannerStyles from "./article-breed-banner.module.css";

function safeHref(value: string, allowInternal = false) {
  if (allowInternal && value.startsWith("/")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : "";
  } catch {
    return "";
  }
}

function richText(value: string, keyPrefix = "inline"): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|_[^_]+_|\[[^\]]+\]\((?:https?:\/\/|\/)[^)]+\))/g;
  return value
    .split(pattern)
    .filter(Boolean)
    .map((part, index) => {
      const key = `${keyPrefix}-${index}`;
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={key}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("_") && part.endsWith("_")) return <em key={key}>{part.slice(1, -1)}</em>;
      const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (link) {
        const href = safeHref(link[2], true);
        if (!href) return <Fragment key={key}>{link[1]}</Fragment>;
        return href.startsWith("/") ? (
          <Link key={key} href={href}>
            {link[1]}
          </Link>
        ) : (
          <a key={key} href={href} target="_blank" rel="noreferrer">
            {link[1]}
            <span className="sr-only"> (otvorí sa v novom okne)</span>
          </a>
        );
      }
      return <Fragment key={key}>{part}</Fragment>;
    });
}

function richTextWithBreaks(value: string, keyPrefix: string): ReactNode[] {
  return value
    .split("\n")
    .flatMap((line, index) => [
      ...(index ? [<br key={`${keyPrefix}-break-${index}`} />] : []),
      ...richText(line, `${keyPrefix}-line-${index}`),
    ]);
}

function renderRichTextBlocks(value: string, keyPrefix: string): ReactNode[] {
  const result: ReactNode[] = [];
  let paragraph: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: string[] = [];
  let sequence = 0;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const key = `${keyPrefix}-paragraph-${sequence++}`;
    result.push(<p key={key}>{richTextWithBreaks(paragraph.join("\n"), key)}</p>);
    paragraph = [];
  };

  const flushList = () => {
    if (!listType || !listItems.length) return;
    const key = `${keyPrefix}-${listType}-${sequence++}`;
    const items = listItems.map((item, index) => (
      <li key={`${key}-${index}`}>{richText(item, `${key}-item-${index}`)}</li>
    ));
    result.push(listType === "ul" ? <ul key={key}>{items}</ul> : <ol key={key}>{items}</ol>);
    listType = null;
    listItems = [];
  };

  value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((line) => {
      if (!line.trim()) {
        flushParagraph();
        flushList();
        return;
      }

      const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
      const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
      const nextListType = bullet ? "ul" : numbered ? "ol" : null;
      if (nextListType) {
        flushParagraph();
        if (listType && listType !== nextListType) flushList();
        listType = nextListType;
        listItems.push((bullet?.[1] ?? numbered?.[1] ?? "").trim());
        return;
      }

      flushList();
      paragraph.push(line.trim());
    });

  flushParagraph();
  flushList();
  return result;
}

export function ArticleRichText({ value, className }: { value: string; className?: string }) {
  return <EditorialRichText className={className} document={legacyRichTextToDocument(value)} />;
}

export function ArticleBlocks({
  blocks,
  preview = false,
  promoUtcDay,
  onNavigateBlock,
  sourceHeading = "Odborné zdroje",
  groupedPhotos = false,
  relatedImages = {},
  adoptionCards = {},
}: {
  blocks: ArticleBlock[];
  preview?: boolean;
  promoUtcDay?: string;
  onNavigateBlock?: (id: string) => void;
  sourceHeading?: string;
  groupedPhotos?: boolean;
  relatedImages?: Record<string, string>;
  adoptionCards?: ArticleAdoptionCards;
}) {
  const headingIds = new Map(
    articleBlockHeadings(blocks).map((heading) => [heading.blockId, heading.id]),
  );
  const sources = blocks.filter(
    (block): block is Extract<ArticleBlock, { type: "source" }> =>
      block.type === "source" && Boolean(block.label && (safeHref(block.url) || block.note)),
  );
  const firstSourceId = sources[0]?.id;
  return (
    <div className={preview ? "article-blocks article-blocks--preview" : "article-blocks"}>
      {blocks.map((block) => {
        const renderBlock = (): ReactNode => {
          if (block.type === "text")
            return block.content ? (
              <EditorialRichText
                className={`article-block-text article-block-text--${block.alignment ?? "left"}`}
                document={block.richText ?? legacyRichTextToDocument(block.content)}
                key={block.id}
                keyPrefix={block.id}
              />
            ) : null;
          if (block.type === "h2" || block.type === "h3") {
            const rich = block.richText?.content[0];
            const style = rich?.type === "heading" ? editorialParagraphCss(rich) : undefined;
            const content = rich?.type === "heading" ? renderInline(rich.content, block.id) : block.text;
            if (!block.text) return null;
            return block.type === "h2"
              ? <h2 id={headingIds.get(block.id)} key={block.id} style={style}>{content}</h2>
              : <h3 id={headingIds.get(block.id)} key={block.id} style={style}>{content}</h3>;
          }
          if (block.type === "image")
            return block.url ? (
              <figure
                className={`article-block-image article-block-image--${block.size ?? "normal"}`}
                style={block.widthPercent || block.alignment ? {
                  width: block.widthPercent ? block.widthPercent + "%" : undefined, maxWidth: "100%",
                  marginInlineStart: block.alignment === "left" ? 0 : "auto",
                  marginInlineEnd: block.alignment === "right" ? 0 : "auto",
                } : undefined}
                key={block.id}
              >
                {groupedPhotos ? <PublicPhotoLightboxLink src={block.url} alt={block.alt} caption={[block.caption, block.credit && `Foto: ${block.credit}`].filter(Boolean).join(" · ")} grouped>
                <img
                  src={block.url}
                  alt={block.alt}
                  loading="lazy"
                  decoding="async"
                  srcSet={responsiveMediaSrcSet(block.url, [320, 480, 640, 768, 960, 1280, 1600])}
                  sizes="(max-width: 680px) 100vw, (max-width: 1100px) 90vw, 880px"
                />
                </PublicPhotoLightboxLink> : <img src={block.url} alt={block.alt} loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(block.url, [320, 480, 640, 768, 960, 1280, 1600])} sizes="(max-width: 680px) 100vw, (max-width: 1100px) 90vw, 880px" />}
                {(block.caption || block.credit) && (
                  <figcaption>
                    {block.caption && (
                      <span className="article-block-caption">{block.caption}</span>
                    )}
                    {block.credit && (
                      <span className="article-block-credit">Foto / zdroj: {block.credit}</span>
                    )}
                  </figcaption>
                )}
              </figure>
            ) : null;
          if (block.type === "gallery")
            return block.images.length ? (
              <PublicPhotoGallery
                key={block.id}
                variant="editorial"
                grouped={groupedPhotos}
                zoom={!preview}
                className="article-block-gallery"
                maxImages={block.images.length}
                images={block.images.map((image) => ({
                  src: image.url,
                  alt: image.alt,
                  size: image.size,
                  lightboxCaption: [image.caption, image.credit && `Foto: ${image.credit}`].filter(Boolean).join(" · "),
                  caption:
                    image.caption || image.credit ? (
                      <>
                        {image.caption && (
                          <span className="article-block-caption">{image.caption}</span>
                        )}
                        {image.credit && (
                          <span className="article-block-credit">Foto / zdroj: {image.credit}</span>
                        )}
                      </>
                    ) : undefined,
                }))}
              />
            ) : null;
          if (block.type === "bullet-list")
            return block.items.length ? (
              <ul key={block.id}>
                {cleanBulletListItems(block.items).map((item, index) => (
                  <li key={index}>{richText(item)}</li>
                ))}
              </ul>
            ) : null;
          if (block.type === "numbered-list")
            return block.items.length ? (
              <ol key={block.id}>
                {cleanNumberedListItems(block.items).map((item, index) => (
                  <li key={index}>{richText(item)}</li>
                ))}
              </ol>
            ) : null;
          if (block.type === "tip")
            return block.content ? (
              <aside className="article-block-callout article-block-callout--tip" key={block.id}>
                <EditorialRichText
                  className="article-block-rich-content"
                  document={block.richText ?? legacyRichTextToDocument(block.content)}
                  keyPrefix={block.id}
                />
              </aside>
            ) : null;
          if (block.type === "warning")
            return block.content ? (
              <aside
                className="article-block-callout article-block-callout--warning"
                key={block.id}
              >
                <EditorialRichText
                  className="article-block-rich-content"
                  document={block.richText ?? legacyRichTextToDocument(block.content)}
                  keyPrefix={block.id}
                />
              </aside>
            ) : null;
          if (block.type === "quote")
            return block.content ? (
              <blockquote className="article-block-quote" key={block.id}>
                <EditorialRichText
                  className="article-block-rich-content"
                  document={block.richText ?? legacyRichTextToDocument(block.content)}
                  keyPrefix={block.id}
                />
                {block.attribution && <cite>{block.attribution}</cite>}
              </blockquote>
            ) : null;
          if (block.type === "table")
            return block.headers.length ? (
              <div
                className="article-block-table-wrap"
                data-columns={block.headers.length}
                key={block.id}
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      {block.headers.map((header, index) => (
                        <th key={index} scope="col">
                          {richText(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {block.headers.map((_, cellIndex) => (
                          <td key={cellIndex}>{richText(row[cellIndex] ?? "")}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null;
          if (block.type === "source") {
            if (block.id !== firstSourceId) return null;
            return (
              <aside className="article-block-source article-block-sources" key={block.id}>
                {sourceHeading ? <strong>{sourceHeading}</strong> : null}
                <ul>
                  {sources.map((source) => {
                    const href = safeHref(source.url);
                    return (
                      <li key={source.id}>
                        {href ? (
                          <a href={href} target="_blank" rel="noreferrer">
                            {source.label} ↗
                          </a>
                        ) : (
                          <span>{source.label}</span>
                        )}
                        {source.accessedAt && (
                          <small>
                            Prístup:{" "}
                            <time dateTime={source.accessedAt}>
                              {new Intl.DateTimeFormat("sk-SK", {
                                day: "numeric",
                                month: "long",
                                year: "numeric",
                                timeZone: "UTC",
                              }).format(new Date(`${source.accessedAt}T12:00:00Z`))}
                            </time>
                          </small>
                        )}
                        {source.note && (
                          <div className="article-block-rich-content">
                            {renderRichTextBlocks(source.note, source.id)}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </aside>
            );
          }
          if (block.type === "related") {
            const href = safeHref(block.href, true);
            return block.title && href ? (
              <aside className="article-related-photo-card" key={block.id} aria-label="Súvisiaci článok">
                <Link href={href}>
                  {relatedImages[href] && <img className="article-related-photo-card-image" src={relatedImages[href]} alt="" loading="lazy" decoding="async" srcSet={responsiveMediaSrcSet(relatedImages[href], [320, 480, 640, 960, 1280])} sizes="(max-width: 680px) 108px, 144px" />}
                  <div className="article-related-photo-card-copy">
                    <strong>{block.title}</strong>
                    <span className="article-related-photo-card-action">Prečítať článok <span aria-hidden="true">→</span></span>
                  </div>
                </Link>
              </aside>
            ) : null;
          }
          if (block.type === "breed-banner") {
            if (!block.breedId || !block.title || !/^\/plemena\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(block.href)) return preview ? <p key={block.id}>Vyber plemeno v nastaveniach prvku.</p> : null;
            return <aside key={block.id} className={breedBannerStyles.banner} data-article-breed-banner>
              <div className={breedBannerStyles.copy}>
                <span className={breedBannerStyles.kicker}>Encyklopédia plemien</span>
                <strong className={breedBannerStyles.name}>{block.title}</strong>
                <span className={breedBannerStyles.description}>Povaha, vzhľad, zdravie a starostlivosť o plemeno.</span>
                <Link className={breedBannerStyles.action} href={block.href}>Zobraziť profil plemena <span aria-hidden="true">→</span></Link>
              </div>
              {block.image && <img className={breedBannerStyles.image} src={block.image} alt="" loading="lazy" decoding="async" />}
            </aside>;
          }
          if (block.type === "psipedia-promo") {
            return (
              <ArticlePromo
                key={block.id}
                anchorId={articlePromoBlockAnchor(block.id)}
                promoKey={block.promoKey}
                variant={block.variant}
                seed={block.id}
                utcDay={promoUtcDay}
              />
            );
          }
          if (block.type === "cta") {
            const href = safeHref(block.url, true);
            if (!block.buttonText || !href) return null;
            const adoptionSlug = block.sponsored ? null : articleAdoptionSlug(href);
            const adoption = adoptionSlug ? adoptionCards[adoptionSlug] : undefined;
            if (adoption && adoptionSlug) {
              return (
                <aside className="article-related-photo-card" key={block.id} aria-label={`Profil psa: ${adoption.name}`}>
                  <Link href={`/pomoc-psom/adopcia/${adoptionSlug}`}>
                    {adoption.image && (
                      <img className="article-related-photo-card-image" src={adoption.image} alt=""
                        loading="lazy" decoding="async"
                        srcSet={responsiveMediaSrcSet(adoption.image, [320, 480, 640])}
                        sizes="(max-width: 680px) 108px, 144px" />
                    )}
                    <div className="article-related-photo-card-copy">
                      <strong>{adoption.name}</strong>
                      <span>Aktuálnu dostupnosť si overte v útulku.</span>
                      <span className="article-related-photo-card-action">Pozrieť profil <span aria-hidden="true">→</span></span>
                    </div>
                  </Link>
                </aside>
              );
            }
            return (
              <PublicArticleCallout
                key={block.id}
                href={href}
                buttonText={block.buttonText}
                sponsored={block.sponsored}
                newTab={block.newTab}
                text={block.text ? richText(block.text, `${block.id}-cta`) : undefined}
              />
            );
          }
          if (block.type === "embed") {
            const video = normalizeEditorialExternalVideo({
              url: block.url,
              title: block.title,
              caption: block.caption,
            });
            if (video)
              return (
                <figure
                  className={`article-block-embed${video.displayFormat === "shorts" ? ` ${videoStyles.shorts}` : ""}`}
                  key={block.id}
                >
                  <iframe
                    src={video.embedUrl}
                    title={video.title || "Video v článku"}
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                  {video.caption && <figcaption>{video.caption}</figcaption>}
                </figure>
              );
            const href = safeHref(block.url);
            return href ? (
              <p className="article-block-embed-link" key={block.id}>
                <a href={href} target="_blank" rel="noreferrer">
                  {block.title || "Otvoriť externé video"} ↗
                </a>
              </p>
            ) : null;
          }
          return null;
        };
        const content = renderBlock();
        if (!content || !preview || !onNavigateBlock) return content;
        return (
          <div
            key={block.id}
            className={navStyles.previewTarget}
            role="button"
            tabIndex={0}
            aria-label={`Upraviť blok: ${articleBlockLabels[block.type]}`}
            onClick={(event) => {
              event.preventDefault();
              onNavigateBlock(block.id);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onNavigateBlock(block.id);
              }
            }}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}
