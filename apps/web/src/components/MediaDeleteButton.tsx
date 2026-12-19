"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface MediaDeleteButtonProps {
  mediaId: number;
  filename: string;
  originalName?: string;
  sizeBytes?: number;
  focusAfterDeleteId?: string;
}

/**
 * Bouton de suppression de média accessible au tactile et au clavier (>= 44x44 px),
 * protégé par une modale native `<dialog>` (`showModal()`).
 */
export function MediaDeleteButton({
  mediaId,
  filename,
  originalName,
  sizeBytes,
  focusAfterDeleteId = "media-upload-heading",
}: MediaDeleteButtonProps) {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const displayName = originalName?.trim() || filename;
  const sizeLabel = sizeBytes != null ? ` (${(sizeBytes / 1024).toFixed(0)} Ko)` : "";

  function openDialog() {
    setErrorMsg(null);
    dialogRef.current?.showModal();
    cancelButtonRef.current?.focus();
  }

  function closeDialogAndRestoreFocus() {
    if (isDeleting) return;
    dialogRef.current?.close();
    setErrorMsg(null);
    triggerRef.current?.focus();
  }

  async function handleConfirmDelete() {
    if (isDeleting) return;
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/media/${filename}?id=${mediaId}`, { method: "DELETE" });
      if (!res.ok) {
        setErrorMsg("Impossible de supprimer ce média pour le moment. Réessayez.");
        setIsDeleting(false);
        return;
      }
      dialogRef.current?.close();
      setIsDeleting(false);
      const nextFocusTarget = document.getElementById(focusAfterDeleteId)
        ?? document.getElementById("media-upload-heading");
      nextFocusTarget?.focus();
      router.refresh();
    } catch {
      setErrorMsg("Impossible de supprimer ce média pour le moment. Réessayez.");
      setIsDeleting(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openDialog}
        aria-label={`Supprimer le média ${displayName}`}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-red-200 bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 sm:text-sm"
      >
        Supprimer
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(event) => {
          event.preventDefault();
          closeDialogAndRestoreFocus();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeDialogAndRestoreFocus();
          }
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-[var(--radius-card)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 text-[var(--color-ink)] shadow-xl backdrop:bg-black/45 motion-reduce:transition-none"
      >
        <h2 id={titleId} className="text-base font-semibold text-slate-900">
          Supprimer ce média ?
        </h2>
        <div id={descId} className="mt-2 space-y-2 text-sm text-slate-700">
          <p>
            <strong className="font-semibold text-slate-900">{displayName}</strong>
            {sizeLabel}
          </p>
          <p>
            Ce fichier sera définitivement supprimé du serveur et retiré de la fiche. Cette action est irréversible.
          </p>
        </div>
        {errorMsg ? (
          <p
            role="alert"
            className="mt-3 rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {errorMsg}
          </p>
        ) : null}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            autoFocus
            disabled={isDeleting}
            onClick={closeDialogAndRestoreFocus}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={isDeleting}
            aria-busy={isDeleting ? "true" : undefined}
            onClick={handleConfirmDelete}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {isDeleting ? "Suppression…" : "Supprimer définitivement"}
          </button>
        </div>
      </dialog>
    </>
  );
}
