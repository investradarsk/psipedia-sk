"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AdminActionButton, AdminModalDialog } from "@/components/admin-interaction-system";

/** A user choice, not a change in Notion authority or an implicit review. */
export function useAdminNotionSaveWarning() {
  const [open, setOpen] = useState(false);
  const pending = useRef<((choice: boolean | null) => void) | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => () => {
    pending.current?.(null);
    pending.current = null;
  }, []);

  function choose(): Promise<boolean | null> {
    if (pending.current) return Promise.resolve(null);
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise(resolve => {
      pending.current = resolve;
      setOpen(true);
    });
  }

  function settle(choice: boolean | null) {
    const resolve = pending.current;
    pending.current = null;
    setOpen(false);
    resolve?.(choice);
    if (choice === null) requestAnimationFrame(() => previousFocus.current?.focus());
  }

  const dialog = open ? createPortal(
    <AdminModalDialog open={open} title="Záznam nie je odkontrolovaný"
      description="Tento záznam je spravovaný prostredníctvom Notionu. Tvoje úpravy sa neprenesú do Notionu a pri ďalšej synchronizácii môžu byť prepísané údajmi z Notionu."
      onClose={() => settle(null)} preferExplicitAutofocus
      footer={<>
        <AdminActionButton variant="neutral" data-admin-autofocus="true" onClick={() => settle(null)}>Zrušiť</AdminActionButton>
        <AdminActionButton variant="secondary" onClick={() => settle(false)}>Uložiť bez odkontrolovania</AdminActionButton>
        <AdminActionButton variant="primary" onClick={() => settle(true)}>Uložiť a označiť ako odkontrolované</AdminActionButton>
      </>}
    />, document.body) : null;

  return { choose, dialog };
}
