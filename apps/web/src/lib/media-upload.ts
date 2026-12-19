import sharp, { type Metadata } from "sharp";

export const MAX_IMAGE_PIXELS = 64_000_000;
export const MAX_DIMENSION_PX = 12_000;
export const MAX_ANIMATED_PAGES = 200;

export interface DetectedMediaType {
  mimeType: string;
  extension: string;
}

export interface SanitizedMediaUpload extends DetectedMediaType {
  buffer: Buffer;
}

async function isStructurallyValidPdf(buffer: Buffer): Promise<boolean> {
  let task: ReturnType<typeof import("pdfjs-dist/legacy/build/pdf.mjs")["getDocument"]> | undefined;
  try {
    const text = buffer.toString("latin1");
    if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(text)
      || !/startxref\s+\d+\s+%%EOF\s*$/.test(text)) return false;
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    task = getDocument({ data: Uint8Array.from(buffer), stopAtErrors: true, verbosity: 0 });
    const document = await task.promise;
    if (document.numPages < 1) return false;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      await page.getOperatorList();
    }
    return true;
  } catch {
    return false;
  } finally {
    await task?.destroy();
  }
}

type SupportedSharpFormat = "jpeg" | "png" | "gif" | "webp" | "avif";

function resolveImageFormat(metadata: Metadata): {
  format: SupportedSharpFormat;
  detected: DetectedMediaType;
} | null {
  if (metadata.format === "heif") {
    return metadata.compression === "av1"
      ? { format: "avif", detected: { mimeType: "image/avif", extension: "avif" } }
      : null;
  }
  const supported: Partial<
    Record<NonNullable<typeof metadata.format>, { format: SupportedSharpFormat; detected: DetectedMediaType }>
  > = {
    jpeg: { format: "jpeg", detected: { mimeType: "image/jpeg", extension: "jpg" } },
    png: { format: "png", detected: { mimeType: "image/png", extension: "png" } },
    gif: { format: "gif", detected: { mimeType: "image/gif", extension: "gif" } },
    webp: { format: "webp", detected: { mimeType: "image/webp", extension: "webp" } },
  };
  return metadata.format ? supported[metadata.format] ?? null : null;
}

/**
 * Valide et assainit un fichier média téléversé :
 * - PDF : vérification structurelle via pdfjs-dist (contenu retourné intact).
 * - Image : contrôle des bornes dimensions/pixels/frames animées, rotation
 *   EXIF appliquée aux pixels sur les images mono-frame, puis ré-encodage sans
 *   `.withMetadata()` pour purger EXIF (GPS, appareil), XMP et IPTC.
 */
export async function sanitizeMediaUpload(buffer: Buffer): Promise<SanitizedMediaUpload | null> {
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return await isStructurallyValidPdf(buffer)
      ? { mimeType: "application/pdf", extension: "pdf", buffer }
      : null;
  }
  try {
    const metadata = await sharp(buffer, {
      animated: true,
      failOn: "truncated",
      limitInputPixels: MAX_IMAGE_PIXELS,
    }).metadata();

    const pages = metadata.pages ?? 1;
    const width = metadata.width ?? 0;
    const frameHeight = pages > 1
      ? (metadata.pageHeight ?? Math.ceil((metadata.height ?? 0) / pages))
      : (metadata.height ?? 0);

    if (
      width <= 0 ||
      frameHeight <= 0 ||
      pages <= 0 ||
      pages > MAX_ANIMATED_PAGES ||
      width > MAX_DIMENSION_PX ||
      frameHeight > MAX_DIMENSION_PX ||
      width * frameHeight * pages > MAX_IMAGE_PIXELS
    ) {
      return null;
    }

    const resolved = resolveImageFormat(metadata);
    if (!resolved) return null;

    let pipeline = sharp(buffer, {
      animated: pages > 1,
      failOn: "truncated",
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
    if (pages === 1) {
      pipeline = pipeline.rotate();
    }
    const sanitizedBuffer = await pipeline.toFormat(resolved.format).toBuffer();
    return { ...resolved.detected, buffer: sanitizedBuffer };
  } catch {
    return null;
  }
}

export async function detectMediaType(buffer: Buffer): Promise<DetectedMediaType | null> {
  const sanitized = await sanitizeMediaUpload(buffer);
  return sanitized ? { mimeType: sanitized.mimeType, extension: sanitized.extension } : null;
}

export function hasSingleAttachment(personId: number | null, eventId: number | null): boolean {
  const person = personId !== null && Number.isInteger(personId) && personId > 0;
  const event = eventId !== null && Number.isInteger(eventId) && eventId > 0;
  return person !== event;
}
