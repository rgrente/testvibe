"use client";

import Image from "next/image";
import { useState } from "react";

interface PersonPhotoProps {
  src: string;
  alt: string;
  initials: string;
  objectFit?: "cover" | "contain";
  sizes?: string;
  decorative?: boolean;
}

export function PersonPhoto({
  src,
  alt,
  initials,
  objectFit = "cover",
  sizes = "(max-width: 640px) 50vw, 190px",
  decorative = false,
}: PersonPhotoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-label={decorative ? undefined : `Portrait indisponible — ${initials}`}
        className="flex h-full w-full items-center justify-center bg-slate-100 text-sm font-semibold text-slate-700"
      >
        {initials}
      </span>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      className={objectFit === "contain" ? "object-contain" : "object-cover"}
      onError={() => setFailed(true)}
    />
  );
}
