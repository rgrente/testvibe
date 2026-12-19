"use client";

import { useId, useRef } from "react";

interface ConfirmDeleteDialogProps {
  triggerLabel?: string;
  triggerAriaLabel: string;
  title: string;
  entityName: string;
  description: string;
  confirmLabel?: string;
}

/**
 * Déclencheur de suppression protégé par une modale native `<dialog>`
 * (`showModal()`), à placer à l'intérieur d'un `<form action={serverAction}>`.
 */
export function ConfirmDeleteDialog({
  triggerLabel = "Supprimer",
  triggerAriaLabel,
  title,
  entityName,
  description,
  confirmLabel = "Supprimer définitivement",
}: ConfirmDeleteDialogProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  function openDialog() {
    dialogRef.current?.showModal();
    cancelButtonRef.current?.focus();
  }

  function closeAndRestoreFocus() {
    dialogRef.current?.close();
    triggerRef.current?.focus();
  }

  function confirmDelete() {
    const form = triggerRef.current?.closest("form");
    dialogRef.current?.close();
    if (!form) return;
    if (typeof form.requestSubmit === "function") {
      form.requestSubmit();
    } else {
      form.submit();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openDialog}
        aria-label={triggerAriaLabel}
        className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-red-200 bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] sm:text-sm"
      >
        {triggerLabel}
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(event) => {
          event.preventDefault();
          closeAndRestoreFocus();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeAndRestoreFocus();
          }
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-[var(--radius-card)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 text-[var(--color-ink)] shadow-xl backdrop:bg-black/45 motion-reduce:transition-none"
      >
        <h2 id={titleId} className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <div id={descId} className="mt-2 space-y-2 text-sm text-slate-700">
          <p>
            <strong className="font-semibold text-slate-900">{entityName}</strong>
          </p>
          <p>{description}</p>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            autoFocus
            onClick={closeAndRestoreFocus}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
          >
            {confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
