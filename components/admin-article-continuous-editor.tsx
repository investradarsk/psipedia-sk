"use client";

/** One editable ProseMirror document for intro + ordered article content.
 * Non-prose widgets edit in place with the existing native block field controls.
 * The parent article form remains the sole save/publish/Notion entrypoint.
 */
import type { AdminArticleBreedOption } from "@/lib/breed-store";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Extension, Node } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type NodeViewProps } from "@tiptap/react";
import { pasteArticleClipboard } from "@/lib/article-rich-clipboard";
import { ArticleBlocks } from "@/components/article-blocks";
import { AdminArticleBlockEditor, RichTextInput } from "@/components/admin-article-block-editor";
import { articleTiptapExtensions, useArticleTiptapScope } from "@/components/admin-tiptap-article-editor";
import { articleBlockLabels, createArticleBlock, type ArticleBlock } from "@/lib/article-blocks";
import {
  articleBlocksToContinuousNodes, articleToCanonicalContinuousDocument,
  type ContinuousArticleInput,
} from "@/lib/article-continuous-document";
import { continuousDocumentToArticleFields, type ContinuousArticleFields } from "@/lib/article-continuous-roundtrip";
import { editorialRichTextPlainText, type EditorialRichTextDocument } from "@/lib/editorial-content";
import styles from "./admin-article-continuous-readonly.module.css";

type Props = ContinuousArticleInput & {
  currentArticleId?: number;
  breedOptions?: AdminArticleBreedOption[];
  zoom?: number;
  qaBlockFocusRequest?: { blockId: string } | null;
  onChange: (fields: ContinuousArticleFields) => void;
  onUploadingChange: (pending: boolean) => void;
  onMessage: (message: string) => void;
  onError: (message: string) => void;
};

type WidgetActions = Pick<Props, "onUploadingChange" | "onMessage" | "onError" | "breedOptions"> & {
  currentArticleId?: number;
  onRemoveNative: (id: string) => void;
  editingWidgetKeys: ReadonlySet<string>;
  toggleWidgetEditing: (key: string) => void;
};
const WidgetContext = createContext<WidgetActions | null>(null);

const ArticleOrigin = Extension.create({
  name: "psipediaArticleOrigin",
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _old, state) {
        if (!transactions.some(transaction=>transaction.docChanged)) return null;
        const seen = new Set<string>();
        const tr = state.tr;
        state.doc.forEach((node,pos)=>{
          if (node.type.name === "psipediaArticleWidget") return;
          const previous = node.attrs.editorNodeId;
          const id = typeof previous === "string" && previous && !seen.has(previous) ? previous : crypto.randomUUID();
          seen.add(id);
          if (id !== previous) tr.setNodeMarkup(pos,undefined,{...node.attrs,editorNodeId:id});
        });
        return tr.docChanged ? tr.setMeta("addToHistory",false) : null;
      },
    })];
  },
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading", "bulletList", "orderedList", "blockquote", "psipediaCallout"],
      attributes: {
        editorNodeId: { default: null, renderHTML: () => ({}) },
        sourceField: { default: null, renderHTML: () => ({}) },
        sourceBlockId: { default: null, renderHTML: () => ({}) },
        sourceBlockIndex: { default: null, renderHTML: () => ({}) },
        sourceNodeIndex: { default: null, renderHTML: () => ({}) },
        sourceNodeCount: { default: null, renderHTML: () => ({}) },
        sourceBlock: { default: null, renderHTML: () => ({}) },
      },
    }];
  },
});

function documentActiveInsideEditor(button: HTMLButtonElement) {
  const editor = button.closest('[data-article-continuous-document="editable"]');
  return editor !== null && editor === button.ownerDocument.activeElement;
}

function InlineWidget({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const actions = useContext(WidgetContext);
  const { kind, block, document, rawTakeaway, promoUtcDay } = node.attrs as {
    kind?: string;
    block?: ArticleBlock;
    document?: EditorialRichTextDocument;
    rawTakeaway?: string;
    promoUtcDay?: string;
  };
  // Keep UI-only expansion state outside the NodeView instance: ProseMirror
  // can recreate an atom view during mobile focus/selection changes.
  const editingKey = kind === "takeaway" ? "takeaway" : "block:" + (block?.id ?? "");
  const editing = actions?.editingWidgetKeys.has(editingKey) ?? false;
  const toggleEditing = () => actions?.toggleWidgetEditing(editingKey);
  // On mobile, blurring the focused document can immediately re-pin the
  // save footer over this button between pointer-down and click. Retain the
  // document focus for pointer activation; keyboard activation stays native.
  const keepDocumentFocus = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button === 0 && window.innerWidth <= 820 &&
      documentActiveInsideEditor(event.currentTarget)) event.preventDefault();
  };

  if (kind === "boundary") {
    return <NodeViewWrapper as="div" className={styles.boundary} contentEditable={false}>
      <span>Obsah článku</span>
    </NodeViewWrapper>;
  }
  if (kind === "takeaway" && document) {
    return <NodeViewWrapper as="div" className={styles.widget} contentEditable={false}>
      <aside className={styles.takeaway} data-article-continuous-takeaway>
        <div className={styles.widgetHeading}>
          <strong>To najdôležitejšie</strong>
          <button type="button" onPointerDown={keepDocumentFocus} onClick={toggleEditing}>
            {editing ? "Zavrieť úpravu" : "Upraviť zhrnutie"}
          </button>
          <button type="button" className={styles.removeWidget} onClick={deleteNode}>Odstrániť</button>
        </div>
        {editing ? <RichTextInput id="article-continuous-takeaway" rows={4}
          value={rawTakeaway ?? ""} richText={document}
          onChange={(value, nextDocument) => updateAttributes({ rawTakeaway: value, document: nextDocument })}
        /> : <p>{editorialRichTextPlainText(document) || "Zhrnutie je nepovinné."}</p>}
      </aside>
    </NodeViewWrapper>;
  }
  if (kind === "block" && block) {
    return <NodeViewWrapper as="div" className={styles.widget} contentEditable={false} data-article-continuous-widget={block.type}>
      <div className={styles.widgetHeading}>
        <strong>{articleBlockLabels[block.type] ?? block.type}</strong>
        <div className={styles.widgetActions}>
          <button type="button" aria-expanded={editing} onPointerDown={keepDocumentFocus} onClick={toggleEditing}>
            {editing ? "Zavrieť úpravu" : "Upraviť"}
          </button>
          <button type="button" className={styles.removeWidget} onClick={() => {
            actions?.onRemoveNative(block.id);
            deleteNode();
          }}>Odstrániť</button>
        </div>
      </div>
      {editing && actions ? (
        <AdminArticleBlockEditor
          inlineWidgetMode blocks={[block]}
          currentArticleId={actions.currentArticleId}
          breedOptions={actions.breedOptions}
          promoUtcDay={promoUtcDay}
          onUploadingChange={actions.onUploadingChange}
          onMessage={actions.onMessage}
          onError={actions.onError}
          onChange={next => {
            if (next.length !== 1 || next[0].id !== block.id || next[0].type !== block.type) {
              actions.onError("Blok sa nepodarilo bezpečne upraviť. Pôvodný obsah zostal zachovaný.");
              return;
            }
            updateAttributes({ block: next[0] });
          }}
        />
      ) : <ArticleBlocks blocks={[block]} preview promoUtcDay={promoUtcDay} />}
    </NodeViewWrapper>;
  }
  return <NodeViewWrapper as="div" className={styles.error} contentEditable={false}>
    <p role="alert">Nepodporovaný vložený prvok. Uloženie je zablokované.</p>
  </NodeViewWrapper>;
}

const ArticleWidget = Node.create({
  name: "psipediaArticleWidget",
  group: "block",
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      kind: { default: null },
      sourceField: { default: null, renderHTML: () => ({}) },
      sourceBlockId: { default: null, renderHTML: () => ({}) },
      sourceBlockIndex: { default: null, renderHTML: () => ({}) },
      sourceNodeIndex: { default: null, renderHTML: () => ({}) },
      sourceNodeCount: { default: null, renderHTML: () => ({}) },
      sourceBlock: { default: null, renderHTML: () => ({}) },
      rawTakeaway: { default: null, renderHTML: () => ({}) },
      block: { default: null, renderHTML: () => ({}) },
      document: { default: null, renderHTML: () => ({}) },
      promoUtcDay: { default: null, renderHTML: () => ({}) },
    };
  },
  parseHTML() { return [{ tag: "div[data-psipedia-article-widget]" }]; },
  renderHTML({ node }) {
    return ["div", { "data-psipedia-article-widget": String(node.attrs.kind ?? "block") }];
  },
  addNodeView() {
    // These are non-editable atom widgets containing real React form fields.
    // Let their native controls own pointer, touch and keyboard events rather
    // than letting the surrounding ProseMirror selection handle them.
    return ReactNodeViewRenderer(InlineWidget, { stopEvent: () => true });
  },
});

const editableExtensions = [...articleTiptapExtensions, ArticleOrigin, ArticleWidget];
export function AdminArticleContinuousEditor(props: Props) {
  const [invalid, setInvalid] = useState("");
  const [editingWidgetKeys, setEditingWidgetKeys] = useState<ReadonlySet<string>>(() => new Set());
  const scope = useArticleTiptapScope();
  const scopeRef = useRef(scope);
  const callbackRef = useRef(props.onChange);
  const qaPositions = useRef(new Map<string, number>());

  useEffect(() => { scopeRef.current = scope; callbackRef.current = props.onChange; }, [scope, props.onChange]);
  // A damaged/unsupported article must never blank the Admin or discard any existing data.
  // Keep this document read-only and expose the exact conversion error until resolved.
  const [prepared] = useState(() => {
    try {
      return { document: articleToCanonicalContinuousDocument(props), initialError: "" };
    } catch (error) {
      return {
        document: { type: "doc", content: [{ type: "paragraph" }] },
        initialError: error instanceof Error ? error.message : "Článok sa nepodarilo previesť.",
      };
    }
  });
  const editor = useEditor({
    extensions: editableExtensions,
    content: prepared.document,
    editable: !prepared.initialError,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        id: "article-continuous-editor-input",
        role: "textbox", "aria-multiline": "true",
        "aria-label": "Súvislý editor článku",
        "data-article-continuous-document": "editable",
      },
      handlePaste(view, event) {
        return pasteArticleClipboard(view,event,{continuous:true,forcePlain:false});
      },
    },
    onFocus({ editor: focused }) {
      scopeRef.current?.setActive({
        id: "article-continuous", editor: focused,
        allowHeadings: true, allowCallouts: true, allowQuotes: true,
      });
    },
    onUpdate({ editor: updated }) {
      if (prepared.initialError) return;
      try {
        const positions = new Map<string, number>();
        const fields = continuousDocumentToArticleFields(updated.getJSON(), {
          onBlockPosition: (block, nodeIndex) => { if (!positions.has(block.id)) positions.set(block.id, nodeIndex); },
          originalIntro: {
            intro: props.intro ?? editorialRichTextPlainText(props.introRichText),
            introRichText: props.introRichText,
          },
        });
        qaPositions.current = positions;
        setInvalid("");
        callbackRef.current(fields);
      } catch (error) {
        setInvalid(error instanceof Error ? error.message : "Obsah sa nepodarilo bezpečne previesť.");
      }
    },
  }, []);

  useEffect(() => {
    if (!editor || !props.qaBlockFocusRequest) return;
    const id = props.qaBlockFocusRequest.blockId;
    const mappedIndex = qaPositions.current.get(id);
    let target: HTMLElement | null = null;
    editor.state.doc.forEach((node, offset, index) => {
      if (!target && (mappedIndex !== undefined ? index === mappedIndex : node.attrs.sourceBlockId === id)) {
        const dom = editor.view.nodeDOM(offset);
        if (dom instanceof HTMLElement) target = dom;
      }
    });
    const element = target as HTMLElement | null;
    if (!element) return;
    const previous = element.style.outline;
    const previousOffset = element.style.outlineOffset;
    element.style.outline = "2px solid #b91c1c";
    element.style.outlineOffset = "3px";
    const frame = window.requestAnimationFrame(() => element.scrollIntoView({ block: "center", behavior: "smooth" }));
    return () => {
      window.cancelAnimationFrame(frame);
      element.style.outline = previous;
      element.style.outlineOffset = previousOffset;
    };
  }, [editor, props.qaBlockFocusRequest]);

  useEffect(() => () => {
    if (scopeRef.current?.active?.id === "article-continuous") scopeRef.current.setActive(null);
  }, []);

  const insert = (type: ArticleBlock["type"]) => {
    if (!editor) return;
    const block = createArticleBlock(type);
    const nodes = articleBlocksToContinuousNodes([block], { promoUtcDay: props.promoUtcDay });
    let boundaryEnd = 0;
    editor.state.doc.forEach((node, offset) => {
      if (node.type.name === "psipediaArticleWidget" && (node.attrs.kind === "takeaway" || node.attrs.kind === "boundary")) {
        boundaryEnd = offset + node.nodeSize;
      }
    });
    const from = editor.state.selection.from;
    const insertAt = Math.max(from, boundaryEnd);
    if (editor.chain().focus().insertContentAt(insertAt, nodes).run() && ["image","table","gallery","breed-banner"].includes(type)) {
      setEditingWidgetKeys(previous => new Set([...previous,"block:" + block.id]));
    }
  };

  // The sticky formatting toolbar owns the insert menu. Keep this callback live
  // without re-registering on every paragraph edit or cursor movement.
  const insertRef = useRef(insert);
  useEffect(() => { insertRef.current = insert; });
  const registerInsertWidget = scope?.registerInsertWidget;
  useEffect(() => {
    if (!editor || prepared.initialError || !registerInsertWidget) return;
    registerInsertWidget(type => insertRef.current(type));
    return () => registerInsertWidget(null);
  }, [editor, prepared.initialError, registerInsertWidget]);

  const widgetActions = useMemo<WidgetActions>(() => ({
    currentArticleId: props.currentArticleId,
    breedOptions: props.breedOptions,
    onUploadingChange: props.onUploadingChange,
    onMessage: props.onMessage,
    onError: props.onError,
    editingWidgetKeys,
    toggleWidgetEditing: key => setEditingWidgetKeys(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    }),
    onRemoveNative: (id) => {
      setEditingWidgetKeys(previous => {
        const next = new Set(previous);
        next.delete("block:" + id);
        return next;
      });
    },
  }), [props.currentArticleId, props.breedOptions, props.onUploadingChange, props.onMessage, props.onError, editingWidgetKeys]);

  return <WidgetContext.Provider value={widgetActions}>
    <div className={styles.editableWorkspace} data-article-continuous-editable
      data-article-continuous-initial-error={prepared.initialError ? "true" : "false"}
      data-article-tiptap-invalid={invalid || prepared.initialError ? "true" : "false"}>
      {prepared.initialError ? <p role="alert" className={styles.error}>
        Súvislý editor nie je pre tento článok dostupný: {prepared.initialError}
        Pôvodný obsah zostal bez zmeny. Uloženie je zablokované, kým sa nepodporovaný blok neopraví.
      </p> : <>
      <div className={styles.paper}>
        <EditorContent editor={editor} className={styles.prose + " " + styles.editableProse} style={{ zoom: (props.zoom ?? 100) / 100 }} data-article-editor-zoom={props.zoom ?? 100} />
        {!editor && <p role="status">Pripravujem editor článku…</p>}
      </div>
      {invalid && <p role="alert" className={styles.error}>
        Uloženie je zastavené: {invalid} Obsah zostáva otvorený v editore.
      </p>}
      </>}
    </div>
  </WidgetContext.Provider>;
}
