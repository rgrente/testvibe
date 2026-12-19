"use client";

import type { Media } from "@testvibe/core";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PersonPhoto } from "./PersonPhoto";

interface PersonPhotoGalleryProps {
  photos: Media[];
  initials: string;
}

export function PersonPhotoGallery({ photos, initials }: PersonPhotoGalleryProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastTriggerIndexRef = useRef<number | null>(null);
  const titleId = useId();

  const closeLightbox = useCallback(() => {
    const returnIndex = lastTriggerIndexRef.current;
    dialogRef.current?.close();
    setActiveIndex(null);
    if (returnIndex !== null) {
      triggerRefs.current[returnIndex]?.focus();
    }
  }, []);

  const showPrevious = useCallback(() => {
    if (photos.length <= 1) return;
    setActiveIndex((current) => (current === null ? 0 : (current - 1 + photos.length) % photos.length));
  }, [photos.length]);

  const showNext = useCallback(() => {
    if (photos.length <= 1) return;
    setActiveIndex((current) => (current === null ? 0 : (current + 1) % photos.length));
  }, [photos.length]);

  useEffect(() => {
    if (activeIndex === null) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      closeButtonRef.current?.focus();
    }
  }, [activeIndex]);

  useEffect(() => {
    if (activeIndex === null || photos.length <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        showPrevious();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        showNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, photos.length, showNext, showPrevious]);

  function openLightbox(index: number) {
    lastTriggerIndexRef.current = index;
    setActiveIndex(index);
  }

  const activeMedia = activeIndex !== null ? photos[activeIndex] ?? null : null;

  return (
    <>
      <ul aria-label="Photos" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((media, index) => (
          <li key={media.id}>
            <button
              ref={(element) => {
                triggerRefs.current[index] = element;
              }}
              type="button"
              onClick={() => openLightbox(index)}
              aria-label={`Agrandir la photo ${media.originalName}`}
              className="relative block aspect-square w-full cursor-pointer overflow-hidden rounded-xl border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950"
            >
              <PersonPhoto
                src={`/api/media/${media.filename}`}
                alt={media.originalName}
                initials={initials}
              />
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          closeLightbox();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeLightbox();
          }
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-3xl rounded-xl border border-slate-200 bg-white p-4 text-slate-950 shadow-xl backdrop:bg-black/60 sm:p-5 motion-reduce:transition-none"
      >
        {activeMedia && activeIndex !== null ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 id={titleId} className="truncate text-base font-semibold text-slate-950">
                  {activeMedia.originalName}
                </h3>
                <p className="family-tree-mono text-xs text-slate-600">
                  {activeIndex + 1} / {photos.length}
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeLightbox}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950"
              >
                Fermer
              </button>
            </div>

            <div className="relative mt-4 h-[60vh] max-h-[75vh] w-full overflow-hidden rounded-lg bg-slate-100">
              <PersonPhoto
                key={activeMedia.id}
                src={`/api/media/${activeMedia.filename}`}
                alt={activeMedia.originalName}
                initials={initials}
                objectFit="contain"
                sizes="(max-width: 768px) 90vw, 768px"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              {photos.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={showPrevious}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950"
                  >
                    ← Précédente
                  </button>
                  <button
                    type="button"
                    onClick={showNext}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950"
                  >
                    Suivante →
                  </button>
                </div>
              ) : (
                <span />
              )}
              <a
                href={`/api/media/${activeMedia.filename}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-blue-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950"
              >
                Ouvrir le fichier original
              </a>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
