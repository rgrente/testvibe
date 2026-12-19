"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

interface TimelineEventMarkerProps {
  personId: number;
  label: string;
  typeLabel: string;
  displayDate: string;
  position: number;
  openBelow?: boolean;
}

export function TimelineEventMarker({
  personId,
  label,
  typeLabel,
  displayDate,
  position,
  openBelow = false,
}: TimelineEventMarkerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const accessibleLabel = `${typeLabel}, ${label}, ${displayDate}`;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onOutsidePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onOutsidePointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onOutsidePointerDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 ${open ? "z-40" : "z-20"}`}
      style={{ left: `${position}%` }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={accessibleLabel}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((current) => !current)}
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <span aria-hidden="true" className="h-2 w-2 rotate-45 border border-slate-700 bg-white" />
      </button>
      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label={accessibleLabel}
          className={`absolute left-1/2 w-52 -translate-x-1/2 rounded-lg border border-slate-200 bg-white p-2.5 text-left text-xs text-slate-900 shadow-lg ${
            openBelow ? "top-[calc(100%+0.25rem)]" : "bottom-[calc(100%+0.25rem)]"
          }`}
        >
          <p className="font-semibold text-slate-950">{label}</p>
          <p className="mt-0.5 text-slate-600">
            {typeLabel} · {displayDate}
          </p>
          <Link
            href={`/persons/${personId}`}
            className="mt-1 inline-flex min-h-11 items-center font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
            onClick={() => setOpen(false)}
          >
            Voir la fiche →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
