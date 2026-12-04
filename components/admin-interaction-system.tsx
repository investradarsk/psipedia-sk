"use client";

import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import styles from "./admin-interaction-system.module.css";
import { AdminSharedEditorNavigation } from "@/components/admin-shared-editor-navigation";
import { AdminEditorSectionVisibility } from "@/components/admin-editor-section-visibility";

export type AdminActionVariant = "primary" | "secondary" | "neutral" | "destructive" | "link";

function classes(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function formatAdminSelectionSummary(count: number) {
  if (count === 1) return "Upravíš 1 vybranú položku";
  if (count >= 2 && count <= 4) return `Upravíš ${count} vybrané položky`;
  return `Upravíš ${count} vybraných položiek`;
}

export function AdminActionButton({
  variant = "neutral",
  className,
  type = "button",
  loading = false,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: AdminActionVariant; loading?: boolean }) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? true : props["aria-busy"]}
      className={classes(styles.action, styles[variant], className)}
      data-admin-action={variant}
      data-loading={loading ? "true" : undefined}
    />
  );
}

export function AdminActionLink({
  variant = "link",
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: AdminActionVariant }) {
  return (
    <a
      {...props}
      className={classes(styles.action, styles[variant], className)}
      data-admin-action={variant}
    />
  );
}

export function AdminBulkActionToolbar({
  selectedCount,
  selectionDescription,
  primaryAction,
  secondaryActions,
  destructiveAction,
  onClear,
  clearLabel = "Zrušiť výber",
  ariaLabel = "Hromadný výber",
}: {
  selectedCount: number;
  selectionDescription?: string;
  primaryAction?: ReactNode;
  secondaryActions?: ReactNode;
  destructiveAction?: ReactNode;
  onClear: () => void;
  clearLabel?: string;
  ariaLabel?: string;
}) {
  return (
    <aside className={styles.bulkToolbar} aria-label={ariaLabel} data-admin-bulk-toolbar>
      <div className={styles.bulkSummary} aria-live="polite" aria-atomic="true">
        <strong>{formatAdminSelectionSummary(selectedCount)}</strong>
        {selectionDescription && <span>{selectionDescription}</span>}
      </div>
      <div className={styles.bulkActions}>
        {primaryAction && <div className={styles.primaryGroup}>{primaryAction}</div>}
        {secondaryActions && <div className={styles.secondaryGroup}>{secondaryActions}</div>}
        {destructiveAction && <div className={styles.destructiveGroup}>{destructiveAction}</div>}
        <AdminActionButton variant="link" onClick={onClear}>{clearLabel}</AdminActionButton>
      </div>
    </aside>
  );
}

// Native showModal makes the background inert. Explicitly wrap the edge case where
// Shift+Tab or Tab would otherwise leave the dialog on some browser versions.
function keepAdminDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const dialog = event.currentTarget;
  if (!dialog.open) return;
  // A nested dialog's Tab event can bubble through an ancestor dialog.
  // Only the innermost originating dialog may wrap its own focus.
  if (event.target instanceof Element && event.target.closest("dialog") !== dialog) return;
  const candidates = Array.from(dialog.querySelectorAll<HTMLElement>(
    'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((element) =>
    element.tabIndex >= 0 &&
    !element.matches(":disabled") &&
    getComputedStyle(element).visibility !== "hidden" &&
    !element.closest('[inert], [hidden], [aria-hidden="true"]') &&
    element.getClientRects().length > 0
  );
  if (!candidates.length) {
    event.preventDefault();
    dialog.focus();
    return;
  }
  const active = document.activeElement;
  const current = candidates.indexOf(active as HTMLElement);
  const next = current < 0
    ? (event.shiftKey ? candidates.length - 1 : 0)
    : (current + (event.shiftKey ? -1 : 1) + candidates.length) % candidates.length;
  // Resolve every key press explicitly: native browser edge handling differs
  // between Chromium and WebKit when modal focus begins at the first control.
  event.preventDefault();
  candidates[next].focus();
}

function useAdminDialog(open: boolean, preferExplicitAutofocus = false) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      requestAnimationFrame(() => {
        if (!dialog.open) return;
        // Opt-in priority: querySelector with comma-separated selectors follows DOM order,
        // so the header close button otherwise wins over an explicitly marked safe action.
        // Other admin dialogs retain their previous initial-focus behavior.
        const preferred = preferExplicitAutofocus
          ? Array.from(dialog.querySelectorAll<HTMLElement>('[data-admin-autofocus="true"]')).find((element) =>
              element.tabIndex >= 0 &&
              !element.matches(":disabled") &&
              !element.closest('[inert], [hidden], [aria-hidden="true"]') &&
              getComputedStyle(element).visibility !== "hidden" &&
              getComputedStyle(element).display !== "none" &&
              element.getClientRects().length > 0
            )
          : null;
        const fallback = dialog.querySelector<HTMLElement>(
          '[data-admin-autofocus="true"], button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
        );
        (preferred ?? fallback)?.focus();
      });
      return;
    }

    if (!open && dialog.open) dialog.close();
  }, [open, preferExplicitAutofocus]);

  function restoreFocus() {
    requestAnimationFrame(() => restoreFocusRef.current?.focus());
  }

  return { dialogRef, restoreFocus };
}

export function AdminModalDialog({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  className,
  preferExplicitAutofocus = false,
}: {
  open: boolean;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  className?: string;
  preferExplicitAutofocus?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const { dialogRef, restoreFocus } = useAdminDialog(open, preferExplicitAutofocus);

  return (
    <dialog
      ref={dialogRef}
      className={classes(styles.dialog, className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={restoreFocus}
      onKeyDown={keepAdminDialogFocus}
    >
      <div className={styles.dialogHeader}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descriptionId}>{description}</p>}
        </div>
        <AdminActionButton variant="neutral" aria-label="Zavrieť dialóg" onClick={onClose}>×</AdminActionButton>
      </div>
      {children && <div className={styles.dialogContent}>{children}</div>}
      {footer && <div className={styles.dialogFooter}>{footer}</div>}
    </dialog>
  );
}

export function AdminDestructiveConfirmDialog({
  open,
  title,
  description,
  affectedCount,
  affectedLabel,
  confirmLabel,
  cancelLabel = "Zrušiť",
  confirmVariant = "destructive",
  pending = false,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string;
  affectedCount: number;
  affectedLabel: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "destructive";
  pending?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const impactSummary = (
    <p className={styles.impactSummary}>
      Táto akcia ovplyvní <strong>{affectedCount}</strong> {affectedLabel}.
    </p>
  );
  return (
    <AdminModalDialog
      open={open}
      title={title}
      description={description}
      onClose={() => { if (!pending) onCancel(); }}
      preferExplicitAutofocus
      footer={(
        <>
          <AdminActionButton variant="neutral" data-admin-autofocus="true" onClick={onCancel} disabled={pending}>{cancelLabel}</AdminActionButton>
          <AdminActionButton
            variant={confirmVariant}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? "Spracúvam…" : confirmLabel}
          </AdminActionButton>
        </>
      )}
    >
      {error === undefined ? impactSummary : (
        <div>
          {impactSummary}
          <div role="alert">
            {error && <p className="admin-flash admin-flash--error">{error}</p>}
          </div>
        </div>
      )}
    </AdminModalDialog>
  );
}

export function AdminDrawer({
  open,
  title,
  description,
  children,
  footer,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const { dialogRef, restoreFocus } = useAdminDialog(open);

  return (
    <dialog
      ref={dialogRef}
      className={styles.drawer}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      data-admin-drawer
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={restoreFocus}
      onKeyDown={keepAdminDialogFocus}
    >
      <div className={styles.drawerHeader}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descriptionId}>{description}</p>}
        </div>
        <AdminActionButton variant="neutral" aria-label="Zavrieť panel" onClick={onClose}>×</AdminActionButton>
      </div>
      <div className={styles.drawerBody}>{children}</div>
      {footer && <div className={styles.drawerFooter}>{footer}</div>}
    </dialog>
  );
}

export function AdminBulkEditShell({
  title = "Hromadná úprava",
  affectedCount,
  affectedLabel = "položiek",
  fieldSelection,
  newValue,
  unchangedNote,
  preview,
  validationMessage,
  confirmLabel = "Potvrdiť hromadnú úpravu",
  confirmDisabled = false,
  pending = false,
  onCancel,
  onConfirm,
}: {
  title?: string;
  affectedCount: number;
  affectedLabel?: string;
  fieldSelection: ReactNode;
  newValue: ReactNode;
  unchangedNote: ReactNode;
  preview: ReactNode;
  validationMessage?: string;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const fieldId = useId();
  const valueId = useId();
  const previewId = useId();

  return (
    <section className={styles.bulkEditShell} aria-labelledby={titleId} data-admin-bulk-edit-shell>
      <header className={styles.bulkEditHeader}>
        <div>
          <span>Hromadná zmena</span>
          <h2 id={titleId}>{title}</h2>
        </div>
        <strong>{affectedCount} {affectedLabel}</strong>
      </header>

      <div className={styles.bulkEditGrid}>
        <section className={styles.bulkEditStep} aria-labelledby={fieldId}>
          <h3 id={fieldId}>1. Vyber pole</h3>
          {fieldSelection}
        </section>
        <section className={styles.bulkEditStep} aria-labelledby={valueId}>
          <h3 id={valueId}>2. Nastav novú hodnotu</h3>
          {newValue}
        </section>
      </div>

      <p className={styles.unchangedNote}><strong>Nezmení sa:</strong> {unchangedNote}</p>

      <section className={styles.bulkEditPreview} aria-labelledby={previewId}>
        <h3 id={previewId}>3. Skontroluj súhrn pred potvrdením</h3>
        <p>Úprava ovplyvní <strong>{affectedCount}</strong> {affectedLabel}.</p>
        {preview}
      </section>

      {validationMessage && <p className={styles.validation} role="alert">{validationMessage}</p>}

      <footer className={styles.bulkEditFooter}>
        <AdminActionButton variant="neutral" onClick={onCancel} disabled={pending}>Zrušiť</AdminActionButton>
        <AdminActionButton
          variant="primary"
          onClick={onConfirm}
          disabled={pending || confirmDisabled || Boolean(validationMessage)}
        >
          {pending ? "Ukladám…" : confirmLabel}
        </AdminActionButton>
      </footer>
    </section>
  );
}

export type AdminEditorSectionLink = { id: string; label: string };

// A server-rendered select can receive a user's change before React has attached
// its handler. Mark hydration on this reusable navigation instead of adding
// editor-specific readiness flags or globally intercepting browser events.
const subscribeEditorNavigation = () => () => {};
const editorNavigationReadyOnClient = () => true;
const editorNavigationReadyOnServer = () => false;

export function AdminStickyEditorNavigation({
  sections,
  ariaLabel = "Sekcie editora",
}: {
  sections: AdminEditorSectionLink[];
  ariaLabel?: string;
}) {
  const [currentSectionId, setCurrentSectionId] = useState(sections[0]?.id ?? "");
  const navigationReady = useSyncExternalStore(
    subscribeEditorNavigation,
    editorNavigationReadyOnClient,
    editorNavigationReadyOnServer,
  );

  useEffect(() => {
    if (!sections.length) return;
    const validIds = new Set(sections.map((section) => section.id));
    const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    const hashFrame = hash && validIds.has(hash)
      ? window.requestAnimationFrame(() => setCurrentSectionId(hash))
      : null;

    const targets = sections
      .map((section) => document.getElementById(section.id))
      .filter((target): target is HTMLElement => Boolean(target));
    if (!targets.length || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible?.target.id) setCurrentSectionId(visible.target.id);
    }, { rootMargin: "-18% 0px -68% 0px", threshold: [0.05, 0.25, 0.6] });

    targets.forEach((target) => observer.observe(target));
    return () => {
      if (hashFrame !== null) window.cancelAnimationFrame(hashFrame);
      observer.disconnect();
    };
  }, [sections]);

  function goToSection(id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    setCurrentSectionId(id);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
  }

  if (!sections.length) return null;

  return (
    <div className={styles.editorNavigation} data-admin-editor-navigation data-admin-editor-nav-ready={navigationReady ? "true" : "false"}>
      <AdminSharedEditorNavigation
        sections={sections}
        activeId={currentSectionId}
        onNavigate={goToSection}
        ready={navigationReady}
        ariaLabel={ariaLabel}
        mode="scroll"
      />
    </div>
  );
}

export function AdminEditorSection({
  id,
  children,
  className,
}: {
  id: string;
  children: ReactNode;
  className?: string;
}) {
  const visibility = useContext(AdminEditorSectionVisibility);
  const hidden = visibility?.mode === "switch" && visibility.activeId !== id;
  return (
    <section
      id={id}
      className={classes(styles.editorSection, className)}
      tabIndex={hidden ? undefined : -1}
      hidden={hidden}
      data-editor-section-active={visibility?.mode === "switch" ? (!hidden ? "true" : "false") : undefined}
      data-admin-editor-section
    >
      {children}
    </section>
  );
}

export function AdminHelpText({
  id,
  term,
  children,
}: {
  id?: string;
  term?: string;
  children: ReactNode;
}) {
  return (
    <p id={id} className={styles.helpText} data-admin-help-text>
      {term && <strong>{term}: </strong>}
      {children}
    </p>
  );
}
