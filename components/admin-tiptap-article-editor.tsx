"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Extension, Mark, Node, type Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { pasteArticleClipboard } from "@/lib/article-rich-clipboard";
import { findArticleTextRanges } from "@/lib/article-editor-search";
import {
  editorialToTiptap,
  tiptapToEditorial,
} from "@/lib/tiptap-editorial-bridge";
import { normalizeEditorialRichText, sanitizeEditorialColor, sanitizeEditorialHref, sanitizeEditorialFontSize, sanitizeEditorialFontFamily, normalizeEditorialParagraphStyle, EDITORIAL_FONT_FAMILIES, type EditorialParagraphStyle, type EditorialRichTextDocument } from "@/lib/editorial-content";
import { articleBlockLabels, type ArticleBlock } from "@/lib/article-blocks";
import styles from "./admin-tiptap-article-editor.module.css";

/** A single toolbar edits v1 legacy and v2 styled documents without HTML persistence. */
type ActiveEditor = {
  id: string;
  editor: Editor;
  allowHeadings: boolean;
  allowCallouts: boolean;
  allowQuotes: boolean;
};
type InsertWidget = (type: ArticleBlock["type"]) => void;
type EditorScope = {
  active: ActiveEditor | null;
  setActive: (next: ActiveEditor | null) => void;
  registerInsertWidget: (callback: InsertWidget | null) => void;
};

const articleInsertTypes: ArticleBlock["type"][] = [
  "text", "h2", "h3", "image", "gallery", "bullet-list", "numbered-list",
  "tip", "warning", "quote", "table", "source", "related", "psipedia-promo", "breed-banner", "cta", "embed",
];
const ScopeContext = createContext<EditorScope | null>(null);
export function useArticleTiptapScope() { return useContext(ScopeContext); }

const PsipediaCallout = Node.create({
  name: "psipediaCallout",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() {
    return {
      tone: {
        default: "tip",
        parseHTML: (element) => element.getAttribute("data-psipedia-callout") || "tip",
        renderHTML: (attributes) => ({ "data-psipedia-callout": attributes.tone }),
      },
    };
  },
  parseHTML() { return [{ tag: "aside[data-psipedia-callout]" }]; },
  renderHTML({ HTMLAttributes }) { return ["aside", HTMLAttributes, 0]; },
});

/** Closed, hex-only mark schema. Unsafe imported CSS is not serialized. */
const PsipediaTextColor = Mark.create({
  name: "textStyle",
  addAttributes() {
    return { color: { default: null,
      parseHTML: (element) => sanitizeEditorialColor((element as HTMLElement).style.color) || null,
      renderHTML: (attrs) => {
        const color = sanitizeEditorialColor(attrs.color);
        return color ? { style: `color: ${color}` } : {};
      },
    } };
  },
  parseHTML() { return [{ tag: "span[style]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", HTMLAttributes, 0]; },
});

const PsipediaHighlight = Mark.create({
  name: "highlight",
  addAttributes() {
    return { color: { default: "#ffff00",
      parseHTML: (element) => sanitizeEditorialColor((element as HTMLElement).style.backgroundColor) || "#ffff00",
      renderHTML: (attrs) => ({ style: `background-color: ${sanitizeEditorialColor(attrs.color) || "#ffff00"}` }),
    } };
  },
  parseHTML() { return [{ tag: "mark" }]; },
  renderHTML({ HTMLAttributes }) { return ["mark", HTMLAttributes, 0]; },
});

const FontSize = Mark.create({
  name: "fontSize",
  addAttributes() { return { value: { default: null, parseHTML: el => sanitizeEditorialFontSize(el.style.fontSize.endsWith("rem") ? Number(el.style.fontSize.slice(0, -3)) * 16 : Number(el.style.fontSize.replace(/px$/, ""))), renderHTML: attrs => { const size = sanitizeEditorialFontSize(attrs.value); return size ? { style: "font-size: " + size / 16 + "rem" } : {}; } } }; },
  parseHTML() { return [{ tag: "span[style*='font-size']" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", HTMLAttributes, 0]; },
});
const FontFamily = Mark.create({
  name: "fontFamily",
  addAttributes() { return { value: { default: null, parseHTML: el => sanitizeEditorialFontFamily(el.style.fontFamily.replace(/['"]/g, "")), renderHTML: attrs => { const family = sanitizeEditorialFontFamily(attrs.value); return family ? { style: "font-family: " + family } : {}; } } }; },
  parseHTML() { return [{ tag: "span[style*='font-family']" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", HTMLAttributes, 0]; },
});
const Subscript = Mark.create({ name: "subscript", excludes: "superscript", parseHTML: () => [{ tag: "sub" }], renderHTML: () => ["sub", 0] });
const Superscript = Mark.create({ name: "superscript", excludes: "subscript", parseHTML: () => [{ tag: "sup" }], renderHTML: () => ["sup", 0] });
const ParagraphStyle = Extension.create({
  name: "articleParagraphStyle",
  addGlobalAttributes() {
    return [{ types: ["paragraph", "heading"], attributes: {
      textAlign: { default: null, parseHTML: el => normalizeEditorialParagraphStyle({ textAlign: el.style.textAlign }).textAlign, renderHTML: attrs => { const value = normalizeEditorialParagraphStyle(attrs).textAlign; return value ? { style: "text-align: " + value } : {}; } },
      lineHeight: { default: null, parseHTML: el => normalizeEditorialParagraphStyle({ lineHeight: Number(el.style.lineHeight) }).lineHeight, renderHTML: attrs => { const value = normalizeEditorialParagraphStyle(attrs).lineHeight; return value ? { style: "line-height: " + value } : {}; } },
      indent: { default: null, parseHTML: el => normalizeEditorialParagraphStyle({ indent: Number(el.getAttribute("data-editorial-indent")) }).indent, renderHTML: attrs => { const value = normalizeEditorialParagraphStyle(attrs).indent; return value ? { "data-editorial-indent": value, style: "padding-inline-start: " + value * 1.5 + "rem" } : {}; } },
    } }];
  },
});
export const articleTiptapExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: { openOnClick: false, autolink: false },
  }),
  PsipediaCallout,
  PsipediaTextColor,
  PsipediaHighlight, FontSize, FontFamily, Subscript, Superscript, ParagraphStyle,
];

type ColorTarget = "text" | "highlight";

const EDITORIAL_PALETTE = [
  "#1f4a3a", "#b4513d", "#142d25", "#ffffff",
  "#000000", "#64748b", "#2563eb", "#0d9488",
  "#eab308", "#be123c", "#9333ea", "#f97316",
  "#f5e8cc", "#fde68a", "#bbf7d0", "#bae6fd",
] as const;

function TiptapColorPanel({
  target, currentColor, onApply, onClear, onClose,
}: {
  target: ColorTarget;
  currentColor: string;
  onApply: (color: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const label = target === "text" ? "Farba textu" : "Podfarbenie";
  const [hex, setHex] = useState(currentColor);
  const [error, setError] = useState("");
  const applyHex = () => {
    const color = sanitizeEditorialColor(hex);
    if (!color) {
      setError("Zadaj platnú HEX farbu vo formáte #RRGGBB.");
      return;
    }
    setError("");
    onApply(color);
  };

  return (
    <section className={styles.colorPanel} role="group" aria-label={`${label} – výber farby`}
      data-tiptap-color-panel={target}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <div className={styles.panelTitle}>
        <strong>{label}</strong>
        <button type="button" onClick={onClose} aria-label="Zavrieť výber farby">Zavrieť</button>
      </div>
      <div className={styles.paletteGrid} role="group" aria-label="Predvolené farby">
        {EDITORIAL_PALETTE.map((color) => (
          <button key={color} type="button" className={styles.paletteSwatch}
            style={{ backgroundColor: color }}
            aria-label={`Použiť farbu ${color}`}
            title={color}
            aria-pressed={color === currentColor}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onApply(color)}
          />
        ))}
      </div>
      <div className={styles.customColorRow}>
        <label className={styles.nativeColor}>
          Vlastná farba
          <input type="color" aria-label={`Vlastná farba – ${label.toLowerCase()}`}
            value={sanitizeEditorialColor(hex) || currentColor}
            onChange={(event) => { setHex(event.target.value); onApply(event.target.value); }} />
        </label>
        <label className={styles.hexControl}>
          HEX
          <input type="text" aria-label={`HEX – ${label.toLowerCase()}`}
            value={hex} maxLength={7} spellCheck={false}
            onChange={(event) => { setHex(event.target.value); setError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyHex(); } }} />
        </label>
        <button type="button" className={styles.applyColor} onClick={applyHex}>Použiť</button>
      </div>
      <button type="button" className={styles.clearColor} onClick={onClear}>
        {target === "text" ? "Odstrániť farbu textu" : "Odstrániť podfarbenie"}
      </button>
      {error && <p role="alert" className={styles.colorError}>{error}</p>}
    </section>
  );
}

type ArticleWritingControls = {
  focus: boolean; onToggleFocus: () => void;
  zoom: number; onZoom: (zoom:number)=>void;
  words: number; characters: number; readingMinutes: number; backupStatus: string;
};
function TiptapSharedToolbar({ active, insertWidget, writingControls }: { active: ActiveEditor | null; insertWidget: InsertWidget | null; writingControls?: ArticleWritingControls }) {
  const [, refresh] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [searchOpen,setSearchOpen] = useState(false);
  const [searchText,setSearchText] = useState("");
  const [replacement,setReplacement] = useState("");
  const [matchCase,setMatchCase] = useState(false);
  const [searchStatus,setSearchStatus] = useState("");
  const [linkInput, setLinkInput] = useState("https://");
  const [linkError, setLinkError] = useState("");
  const [openColorPanel, setOpenColorPanel] = useState<ColorTarget | null>(null);
  const [insertOpen, setInsertOpen] = useState(false);
  const insertPanelRef = useRef<HTMLDivElement>(null);
  const insertTriggerRef = useRef<HTMLButtonElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const rememberedSelection = useRef<{ from: number; to: number } | null>(null);
  const editor = active?.editor;

  useEffect(() => {
    if (!insertOpen) return;
    const onOutsidePointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (insertPanelRef.current?.contains(target) || insertTriggerRef.current?.contains(target)) return;
      setInsertOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInsertOpen(false);
    };
    document.addEventListener("pointerdown", onOutsidePointer);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onOutsidePointer);
      document.removeEventListener("keydown", onEscape);
    };
  }, [insertOpen]);

  // The toolbar is mounted only for text-editing sections. Measure before the
  // navigation animation so even the first label starts below the sticky tools.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    const page = toolbar?.closest<HTMLElement>('[data-editor-layout="article"]');
    if (!toolbar || !page) return;
    const update = () => {
      page.style.setProperty("--admin-tiptap-toolbar-height", `${Math.ceil(toolbar.getBoundingClientRect().height)}px`);
    };
    update();
    if (typeof ResizeObserver === "undefined") return () => page.style.removeProperty("--admin-tiptap-toolbar-height");
    const observer = new ResizeObserver(update);
    observer.observe(toolbar);
    return () => {
      observer.disconnect();
      page.style.removeProperty("--admin-tiptap-toolbar-height");
    };
  }, []);

  useEffect(() => {
    if (!editor) return;
    const handle = () => {
      // A toolbar control must never collapse the editor's selected text.
      if (editor.isFocused) {
        rememberedSelection.current = {
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        };
      }
      refresh((value) => value + 1);
    };
    editor.on("selectionUpdate", handle);
    editor.on("transaction", handle);
    return () => {
      editor.off("selectionUpdate", handle);
      editor.off("transaction", handle);
    };
  }, [editor]);

  useEffect(() => {
    if (!openColorPanel) return;
    const onOutsidePress = (event: PointerEvent) => {
      if (!toolbarRef.current?.contains(event.target as HTMLElement)) setOpenColorPanel(null);
    };
    document.addEventListener("pointerdown", onOutsidePress);
    return () => document.removeEventListener("pointerdown", onOutsidePress);
  }, [openColorPanel]);

  const rememberSelection = () => {
    if (!editor) return;
    rememberedSelection.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    };
  };

  const selectedChain = () => {
    if (!editor) return null;
    const selection = rememberedSelection.current ?? {
      from: editor.state.selection.from, to: editor.state.selection.to,
    };
    // Never attempt to restore a selection from an unrelated/changed document.
    const max = editor.state.doc.content.size;
    const range = selection.from >= 0 && selection.to <= max && selection.from <= selection.to
      ? selection : { from: editor.state.selection.from, to: editor.state.selection.to };
    return editor.chain().focus().setTextSelection(range);
  };

  const applyColor = (target: ColorTarget, value: string) => {
    const color = sanitizeEditorialColor(value);
    const chain = selectedChain();
    if (!chain || !color) return;
    if (target === "text") chain.setMark("textStyle", { color }).run();
    else chain.setMark("highlight", { color }).run();
    setOpenColorPanel(null);
  };

  const removeColor = (target: ColorTarget) => {
    const chain = selectedChain();
    if (!chain) return;
    if (target === "text") chain.unsetMark("textStyle").run();
    else chain.unsetMark("highlight").run();
    setOpenColorPanel(null);
  };

  const toggleColors = (target: ColorTarget) => {
    rememberSelection();
    setOpenColorPanel((value) => value === target ? null : target);
  };

  // A collapsed selection uses ProseMirror stored marks for format-first typing.
  // Updating those marks directly avoids losing the pending format when the
  // shared toolbar is re-rendered by its active-editor context.
  const toggleInlineMark = (name: "bold" | "italic" | "underline") => {
    if (!editor) return;
    const selection = editor.state.selection;
    // ProseMirror can initially select the entire empty document. Although
    // that selection is non-empty, there is no text to format, so prepare a
    // stored mark for the first typed character instead.
    const selectedText = selection.empty ? "" : editor.state.doc.textBetween(selection.from, selection.to, " ");
    if (!selection.empty && selectedText.length > 0) {
      const chain = editor.chain().focus();
      if (name === "bold") chain.toggleBold().run();
      else if (name === "italic") chain.toggleItalic().run();
      else chain.toggleUnderline().run();
      return;
    }
    if (!selection.empty) editor.commands.focus("start");
    // The editor remains focused because toolbar buttons prevent mousedown
    // focus stealing. Re-focusing here can clear ProseMirror's pending marks
    // before the first character is typed (format-first editing).
    if (!editor.isFocused) editor.commands.focus();
    const { view } = editor;
    const { state } = view;
    const markType = state.schema.marks[name];
    if (!markType) return;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const nextMarks = markType.isInSet(marks)
      ? markType.removeFromSet(marks)
      : markType.create().addToSet(marks);
    view.dispatch(state.tr.setStoredMarks(nextMarks));
  };

  // An empty ProseMirror field can have a trailing paragraph after the first
  // list toggle. In that case the list is rendered but the caret remains
  // outside it, so the toolbar reports an inactive list and typing misses it.
  // Move the caret into the newly created list only for a blank field.
  const toggleList = (kind: "bulletList" | "orderedList") => {
    if (!editor) return;
    const blankField = editor.state.doc.childCount === 1
      && editor.state.doc.firstChild?.type.name === "paragraph"
      && editor.state.doc.textContent.length === 0;
    if (kind === "bulletList") editor.chain().focus().toggleBulletList().run();
    else editor.chain().focus().toggleOrderedList().run();

    if (!blankField || editor.isActive(kind)) return;
    let firstItemPos: number | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== kind) return true;
      if (node.firstChild?.type.name === "listItem"
        && node.firstChild.firstChild?.isTextblock) {
        firstItemPos = pos + 3; // list + listItem + paragraph start
      }
      return false;
    });
    if (firstItemPos !== null) editor.chain().focus().setTextSelection(firstItemPos).run();
  };

  const heading = (level: 2 | 3 | 4) => {
    if (!editor) return;
    const { $from, $to, from, to, empty } = editor.state.selection;
    let widget = false;
    editor.state.doc.nodesBetween(from, to, node => { if (node.type.name === "psipediaArticleWidget") widget = true; });
    if (widget) return;
    if (!empty && $from.sameParent($to) && $from.depth === 1 && $from.parent.type.name === "paragraph") {
      const parent = $from.parent;
      const start = $from.parentOffset, end = $to.parentOffset;
      if (start > 0 || end < parent.content.size) {
        const before = parent.cut(0, start), selected = parent.cut(start, end), after = parent.cut(end);
        const title = editor.schema.nodes.heading.create({ ...parent.attrs, level }, selected.content);
        const replacement = [...(before.content.size ? [before] : []), title, ...(after.content.size ? [after] : [])];
        const pos = $from.before();
        const titleStart = pos + (before.content.size ? before.nodeSize : 0) + 1;
        editor.chain().focus().command(({ tr }) => { tr.replaceWith(pos, pos + parent.nodeSize, replacement); return true; })
          .setTextSelection({ from: titleStart, to: titleStart + selected.content.size }).run();
        return;
      }
    }
    editor.chain().focus().toggleHeading({ level }).run();
  };
  const topLevelTextSelection = () => {
    if (!editor) return false;
    const { $from, $to, from, to } = editor.state.selection;
    if ($from.depth !== 1 || $to.depth !== 1) return false;
    let allowed = true;
    editor.state.doc.nodesBetween(from, to, (node, _pos, parent) => {
      if (parent === editor.state.doc && node.type.name !== "paragraph" && node.type.name !== "heading") allowed = false;
    });
    return allowed;
  };
  const applyParagraphStyle = (attrs: Record<string, unknown>) => {
    if (!editor || !topLevelTextSelection()) return;
    const chain = selectedChain();
    chain?.command(({ tr }) => {
      const { from, to } = tr.selection;
      const positions: number[] = [];
      tr.doc.nodesBetween(from, to, (node, pos, parent) => {
        if (parent === tr.doc && (node.type.name === "paragraph" || node.type.name === "heading")) positions.push(pos);
      });
      if (!positions.length && tr.selection.$from.depth === 1) positions.push(tr.selection.$from.before());
      for (const pos of positions) { const node = tr.doc.nodeAt(pos); if (node) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }); }
      return true;
    }).run();
  };
  const activeParagraph = editor?.state.selection.$from.parent.attrs as EditorialParagraphStyle | undefined;
  const matches = editor ? findArticleTextRanges(editor.state.doc,searchText,matchCase) : [];
  const findNext = () => {
    if (!editor || !matches.length) return;
    const match = matches.find(item=>item.from >= editor.state.selection.to) ?? matches[0];
    editor.chain().focus().setTextSelection(match).scrollIntoView().run();
    setSearchStatus(`${matches.indexOf(match)+1} / ${matches.length}`);
  };
  const replaceMatches = (all: boolean) => {
    if (!editor || !matches.length) return;
    const selection = editor.state.selection;
    const current = matches.find(item=>item.from===selection.from && item.to===selection.to);
    if (!all && !current) { findNext(); return; }
    const targets = all ? matches : [current!];
    editor.chain().focus().command(({tr,state})=>{
      for (const range of [...targets].reverse()) {
        const marks = state.doc.resolve(range.from).marksAcross(state.doc.resolve(range.to)) ?? [];
        if (replacement) tr.replaceWith(range.from,range.to,state.schema.text(replacement,marks));
        else tr.delete(range.from,range.to);
      }
      return true;
    }).run();
    setSearchStatus(`Nahradené: ${targets.length}`);
  };
  const action = (label: string, title: string, callback: () => void, selected = false, enabled = true) => (
    <button type="button" title={title} aria-label={title}
      aria-pressed={selected} disabled={!editor || !enabled}
      onMouseDown={(event) => event.preventDefault()} onClick={callback}>{label}</button>
  );

  const applyLink = () => {
    if (!editor) return;
    const href = sanitizeEditorialHref(linkInput, true);
    if (!href) {
      setLinkError("Povolené sú odkazy https://, http:// alebo interné cesty začínajúce /.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLinkError("");
    setLinkOpen(false);
  };

  return (
    <div ref={toolbarRef} className={styles.toolbar} role="toolbar" aria-label="Spoločná lišta formátovania článku" data-admin-tiptap-toolbar>
      {writingControls && <div className={styles.writingBar} data-article-writing-controls>
        <button type="button" aria-pressed={writingControls.focus} onClick={writingControls.onToggleFocus}>{writingControls.focus ? "Ukončiť celú obrazovku" : "Celá obrazovka"}</button>
        <label>Priblíženie<select aria-label="Priblíženie editora" value={writingControls.zoom} onChange={event=>writingControls.onZoom(Number(event.target.value))}>
          {[75,90,100,110,125,150].map(value=><option key={value} value={value}>{value} %</option>)}
        </select></label>
        <span data-article-writing-stats>{writingControls.words} slov · {writingControls.characters} znakov · {writingControls.readingMinutes} min čítania</span>
        {writingControls.backupStatus && <span className={styles.backupStatus} role="status">{writingControls.backupStatus}</span>}
      </div>}
      <div className={styles.tools} role="group" tabIndex={0} aria-label="Posúvateľná lišta nástrojov formátovania">
        {insertWidget && <button ref={insertTriggerRef} type="button" className={styles.insertTrigger}
          data-article-insert-trigger aria-label="Vložiť prvok do článku"
          aria-expanded={insertOpen} aria-controls="article-tiptap-insert-panel"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { setLinkOpen(false); setOpenColorPanel(null); setInsertOpen(open => !open); }}>
          + Vložiť prvok
        </button>}
        <span className={styles.activeLabel} aria-live="polite">{active ? "Upravuješ: " + (active.id === "article-continuous" ? "celý článok" : active.id.startsWith("block-") ? "textový blok" : active.id === "article-intro" ? "úvod" : "to najdôležitejšie") : "Klikni do textu"}</span>
        <div className={styles.toolGroup} role="group" aria-label="História">
        {action("↶", "Späť (Ctrl+Z)", () => editor?.chain().focus().undo().run())}
        {action("↷", "Znova (Ctrl+Y)", () => editor?.chain().focus().redo().run())}

        </div>
        <div className={styles.toolGroup} role="group" aria-label="Štýl odseku">
        {action("P", "Odsek", () => editor?.chain().focus().setParagraph().run(), Boolean(editor?.isActive("paragraph")))}
        {action("H2", "Nadpis 2", () => heading(2), Boolean(editor?.isActive("heading", { level: 2 })), Boolean(active?.allowHeadings))}
        {action("H3", "Nadpis 3", () => heading(3), Boolean(editor?.isActive("heading", { level: 3 })), Boolean(active?.allowHeadings))}
        {action("H4", "Nadpis 4", () => heading(4), Boolean(editor?.isActive("heading", { level: 4 })), Boolean(active?.allowHeadings))}

        </div>
        <div className={styles.toolGroup} role="group" aria-label="Písmo">
        <label className={styles.formatSelect}>Písmo<select aria-label="Typ písma" disabled={!editor}
          value={editor?.getAttributes("fontFamily").value ?? ""} onMouseDown={rememberSelection} onFocus={rememberSelection}
          onChange={event => { const value = sanitizeEditorialFontFamily(event.target.value); const chain = selectedChain(); if (value) chain?.setMark("fontFamily", { value }).run(); else chain?.unsetMark("fontFamily").run(); }}>
          <option value="">Predvolené</option>{EDITORIAL_FONT_FAMILIES.map(font => <option key={font} value={font}>{font}</option>)}
        </select></label>
        <label className={styles.formatSelect}>Veľkosť<select aria-label="Veľkosť písma" disabled={!editor}
          value={editor?.getAttributes("fontSize").value ?? ""} onMouseDown={rememberSelection} onFocus={rememberSelection}
          onChange={event => { const value = sanitizeEditorialFontSize(Number(event.target.value)); const chain = selectedChain(); if (value) chain?.setMark("fontSize", { value }).run(); else chain?.unsetMark("fontSize").run(); }}>
          <option value="">Predvolené</option>{Array.from({ length: 37 }, (_, i) => i + 12).map(size => <option key={size} value={size}>{size} px</option>)}
        </select></label>
        {action("B", "Tučné (Ctrl+B)", () => toggleInlineMark("bold"), Boolean(editor?.isActive("bold")))}
        {action("I", "Kurzíva (Ctrl+I)", () => toggleInlineMark("italic"), Boolean(editor?.isActive("italic")))}
        {action("U", "Podčiarknutie (Ctrl+U)", () => toggleInlineMark("underline"), Boolean(editor?.isActive("underline")))}
        {action("S̶", "Prečiarknutie", () => editor?.chain().focus().toggleStrike().run(), Boolean(editor?.isActive("strike")))}
        {action("x₂", "Dolný index", () => editor?.chain().focus().toggleMark("subscript").run(), Boolean(editor?.isActive("subscript")))}
        {action("x²", "Horný index", () => editor?.chain().focus().toggleMark("superscript").run(), Boolean(editor?.isActive("superscript")))}
        {action("Tx", "Vymazať formátovanie textu", () => editor?.chain().focus().unsetAllMarks().run())}
        <button type="button" className={styles.colorTrigger}
          aria-label="Celá paleta farieb textu"
          title="Farba textu"
          aria-expanded={openColorPanel === "text"}
          disabled={!editor}
          onMouseDown={(event) => { event.preventDefault(); rememberSelection(); }}
          onClick={() => toggleColors("text")}>
          Farba textu <span className={styles.colorPreview} aria-hidden="true"
            style={{ backgroundColor: sanitizeEditorialColor(editor?.getAttributes("textStyle").color) || "#1f4a3a" }} />
          <span aria-hidden="true">⌄</span>
        </button>
        <button type="button" className={styles.colorTrigger}
          aria-label="Celá paleta zvýraznenia"
          title="Podfarbenie textu"
          aria-expanded={openColorPanel === "highlight"}
          disabled={!editor}
          onMouseDown={(event) => { event.preventDefault(); rememberSelection(); }}
          onClick={() => toggleColors("highlight")}>
          Podfarbenie <span className={styles.colorPreview} aria-hidden="true"
            style={{ backgroundColor: sanitizeEditorialColor(editor?.getAttributes("highlight").color) || "#fff3a0" }} />
          <span aria-hidden="true">⌄</span>
        </button>
        </div>
        <div className={styles.toolGroup} role="group" aria-label="Odsek a zoznam">
        <label className={styles.formatSelect}>Zarovnanie<select aria-label="Zarovnanie odseku" disabled={!topLevelTextSelection()}
          value={activeParagraph?.textAlign ?? ""} onMouseDown={rememberSelection} onFocus={rememberSelection} onChange={event => applyParagraphStyle({ textAlign: event.target.value || null })}>
          <option value="">Predvolené</option><option value="left">Vľavo</option><option value="center">Stred</option><option value="right">Vpravo</option><option value="justify">Do bloku</option>
        </select></label>
        <label className={styles.formatSelect}>Riadkovanie<select aria-label="Riadkovanie" disabled={!topLevelTextSelection()}
          value={activeParagraph?.lineHeight ?? ""} onMouseDown={rememberSelection} onFocus={rememberSelection} onChange={event => applyParagraphStyle({ lineHeight: Number(event.target.value) || null })}>
          <option value="">Predvolené</option>{[1, 1.15, 1.5, 2].map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>
        <button type="button" aria-label="Zmenšiť odsadenie" title="Zmenšiť odsadenie" disabled={!editor || !topLevelTextSelection()} onMouseDown={event=>event.preventDefault()} onClick={()=>{rememberSelection();applyParagraphStyle({indent:Math.max(0,(activeParagraph?.indent??0)-1)||null});}}>− Odsadenie</button>
        <button type="button" aria-label="Zväčšiť odsadenie" title="Zväčšiť odsadenie" disabled={!editor || !topLevelTextSelection()} onMouseDown={event=>event.preventDefault()} onClick={()=>{rememberSelection();applyParagraphStyle({indent:Math.min(4,(activeParagraph?.indent??0)+1)});}}>+ Odsadenie</button>
        {action("•", "Odrážkový zoznam", () => toggleList("bulletList"), Boolean(editor?.isActive("bulletList")))}
        {action("1.", "Číslovaný zoznam", () => toggleList("orderedList"), Boolean(editor?.isActive("orderedList")))}
        {action("Citácia", "Citácia", () => editor?.chain().focus().toggleBlockquote().run(), Boolean(editor?.isActive("blockquote")), Boolean(active?.allowQuotes))}
        {action("Tip", "Zvýraznený tip", () => editor?.chain().focus().toggleNode("psipediaCallout", "paragraph", { tone: "tip" }).run(), Boolean(editor?.isActive("psipediaCallout")), Boolean(active?.allowCallouts))}

        </div>
        <div className={styles.toolGroup} role="group" aria-label="Odkazy a vyhľadávanie">
        {action("Odkaz", "Vložiť alebo upraviť odkaz", () => {
          setLinkInput(String(editor?.getAttributes("link").href || "https://"));
          setLinkOpen((value) => !value);
        }, Boolean(editor?.isActive("link")))}
        {action("Zrušiť odkaz", "Odstrániť odkaz", () => editor?.chain().focus().unsetLink().run(), false, Boolean(editor?.isActive("link")))}
        {action("Hľadať", "Hľadať a nahradiť", () => { setSearchOpen(value=>!value); setSearchStatus(""); }, searchOpen)}

        </div>

      </div>
      {insertOpen && insertWidget && <div ref={insertPanelRef} id="article-tiptap-insert-panel"
        className={styles.insertPanel} role="group" aria-label="Vybrať prvok do článku"
        data-article-insert-picker>
        <strong>Vložiť na pozíciu kurzora</strong>
        <div className={styles.insertChoices}>
          {articleInsertTypes.map(type => <button key={type} type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { insertWidget(type); setInsertOpen(false); }}>
            {articleBlockLabels[type]}
          </button>)}
        </div>
      </div>}
      {openColorPanel && editor && (
        <TiptapColorPanel key={openColorPanel} target={openColorPanel}
          currentColor={sanitizeEditorialColor(editor.getAttributes(openColorPanel === "text" ? "textStyle" : "highlight").color)
            || (openColorPanel === "text" ? "#1f4a3a" : "#fff3a0")}
          onApply={(color) => applyColor(openColorPanel, color)}
          onClear={() => removeColor(openColorPanel)}
          onClose={() => setOpenColorPanel(null)} />
      )}
      {searchOpen && editor && <div className={styles.searchPanel} role="group" aria-label="Hľadať a nahradiť">
        <label>Hľadať<input aria-label="Hľadaný text" value={searchText} onChange={event=>{setSearchText(event.target.value);setSearchStatus("");}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();findNext();}}}/></label>
        <label>Nahradiť<input aria-label="Náhradný text" value={replacement} onChange={event=>setReplacement(event.target.value)}/></label>
        <label><input type="checkbox" checked={matchCase} onChange={event=>setMatchCase(event.target.checked)}/> Rozlišovať veľkosť písmen</label>
        <span aria-live="polite">{matches.length} výskytov {searchStatus}</span>
        <button type="button" disabled={!matches.length} onClick={findNext}>Ďalší</button>
        <button type="button" disabled={!matches.length} onClick={()=>replaceMatches(false)}>Nahradiť</button>
        <button type="button" disabled={!matches.length} onClick={()=>replaceMatches(true)}>Nahradiť všetko</button>
        <button type="button" onClick={()=>setSearchOpen(false)}>Zavrieť</button>
      </div>}
      {linkOpen && editor && <div className={styles.linkBar}>
        <label htmlFor="article-tiptap-link">Odkaz</label>
        <input id="article-tiptap-link" value={linkInput} onChange={(event) => {setLinkInput(event.target.value);setLinkError("");}}
          onKeyDown={(event) => {if(event.key === "Enter"){event.preventDefault();applyLink();} if(event.key === "Escape"){setLinkOpen(false);}}} />
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={applyLink}>Použiť</button>
        <button type="button" onClick={() => setLinkOpen(false)}>Zrušiť</button>
        {linkError && <span role="alert">{linkError}</span>}
      </div>}
    </div>
  );
}

export function AdminTiptapArticleScope({ children, activeSectionId, readOnlyPreview = false, writingControls }: { children: ReactNode; activeSectionId: string; readOnlyPreview?: boolean; writingControls?: ArticleWritingControls }) {
  const [active, setActive] = useState<ActiveEditor | null>(null);
  const [insertWidget, setInsertWidget] = useState<InsertWidget | null>(null);
  const registerInsertWidget = useCallback((callback: InsertWidget | null) => {
    setInsertWidget(() => callback);
  }, []);
  const scope = useMemo(() => ({ active, setActive, registerInsertWidget }), [active, registerInsertWidget]);
  // Switching left-hand panels must not edit a hidden, previously focused field.
  const visible = !readOnlyPreview && active && (
    active.id === "article-continuous" || active.id === "article-continuous-takeaway" || active.id.startsWith("block-")
      ? activeSectionId === "article-blocks"
      : activeSectionId === "article-basics"
  ) ? active : null;
  // The read-only preview exists only in the blocks section; intro editing is unchanged.
  const formattingSection = activeSectionId === "article-basics" || activeSectionId === "article-blocks" && !readOnlyPreview;
  return <ScopeContext.Provider value={scope}>
    {formattingSection && <TiptapSharedToolbar key={visible?.id ?? "no-visible-editor"} active={visible}
      insertWidget={activeSectionId === "article-blocks" ? insertWidget : null} writingControls={writingControls} />}
    {children}
  </ScopeContext.Provider>;
}

/** A single Tiptap instance per editable field, but exactly one toolbar. */
export function AdminTiptapRichTextEditor({
  id, value, onChange, placeholder = "Začni písať…", ariaLabel = "Editor textu",
  allowHeadings = true, allowCallouts = true, allowQuotes = true, minHeight = 180,
}: {
  id: string;
  value: EditorialRichTextDocument;
  onChange: (document: EditorialRichTextDocument) => void;
  placeholder?: string;
  ariaLabel?: string;
  allowHeadings?: boolean;
  allowCallouts?: boolean;
  allowQuotes?: boolean;
  minHeight?: number;
}) {
  const scope = useContext(ScopeContext);
  const initial = normalizeEditorialRichText(value);
  const signature = JSON.stringify(initial);
  const lastEmitted = useRef(signature);
  const callback = useRef(onChange);
  const scopeRef = useRef(scope);
  const [error, setError] = useState("");
  useEffect(() => { callback.current = onChange; scopeRef.current = scope; }, [onChange, scope]);
  const editor = useEditor({
    extensions: articleTiptapExtensions,
    content: editorialToTiptap(initial || { version: 1, type: "doc", content: [] }),
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { id, role: "textbox", "aria-multiline": "true", "aria-label": ariaLabel, "data-editor-ready": "true", "data-placeholder": placeholder },
      handlePaste(view, event) {
        return pasteArticleClipboard(view,event,{allowHeadings,allowQuotes});
      },
    },
    onFocus({ editor: focused }) {
      scopeRef.current?.setActive({ id, editor: focused, allowHeadings, allowCallouts, allowQuotes });
    },
    onUpdate({ editor: updated }) {
      try {
        const next = tiptapToEditorial(updated.getJSON());
        lastEmitted.current = JSON.stringify(next);
        setError("");
        callback.current(next);
      } catch {
        setError("Obsah obsahuje nepodporované formátovanie. Pred uložením ho odstráň.");
      }
    },
  }, [id]);

  useEffect(() => {
    if (!editor || signature === lastEmitted.current) return;
    // Props are already normalized by RichTextInput. Never write a fallback
    // document on an unexpected external value: preserving the editor state
    // is safer than silently replacing it with empty content.
    const validated = normalizeEditorialRichText(value);
    if (!validated) return;
    // Ignore external prop echoes while the user is editing. Applying
    // setContent during typing destroys ProseMirror's stored marks (e.g. a
    // bold command issued before the first character).
    if (editor.isFocused) return;
    editor.commands.setContent(editorialToTiptap(validated), { emitUpdate: false });
    lastEmitted.current = signature;
  }, [editor, signature, value]);

  useEffect(() => () => {
    if (scopeRef.current?.active?.id === id) scopeRef.current.setActive(null);
  }, [id]);

  return <div className={styles.editorBox} data-admin-tiptap-rich-text data-admin-rich-text-editor data-article-tiptap-invalid={error ? "true" : "false"}>
    <EditorContent editor={editor} className={styles.editable} style={{ minHeight }} />
    {!editor && <div className={styles.loading} aria-hidden="true" style={{ minHeight }} />}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </div>;
}
