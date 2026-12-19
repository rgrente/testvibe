"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

const MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024;

interface MediaUploadFormProps {
  personId: number;
}

async function mapUploadError(res: Response): Promise<string> {
  if (res.status === 401 || res.status === 403) {
    return "Votre session administrateur a expiré. Veuillez vous reconnecter.";
  }
  if (res.status === 503) {
    return "Le service de médias finalise une opération en cours. Veuillez réessayer dans quelques secondes.";
  }
  if (res.status === 400) {
    try {
      const json = (await res.json()) as { error?: unknown };
      if (typeof json.error === "string" && json.error.trim().length > 0) {
        return json.error;
      }
    } catch {
      // Fallback français ci-dessous.
    }
    return "Fichier invalide ou format non pris en charge.";
  }
  return "Échec de l’envoi du média. Vérifiez le fichier et réessayez.";
}

/**
 * Formulaire client-side d'upload de médias.
 * Appelle POST /api/media/upload puis rafraîchit la vue serveur via `router.refresh()`.
 */
export function MediaUploadForm({ personId }: MediaUploadFormProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "uploading" | "success" | "error">("idle");
  const [uploadedName, setUploadedName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const isUploading = status === "uploading";

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      setStatus("error");
      setUploadedName("");
      setErrorMsg("Ce fichier dépasse la taille maximale autorisée (20 Mo).");
      return;
    }

    setStatus("uploading");
    setUploadedName("");
    setErrorMsg("");

    const formData = new FormData(e.currentTarget);
    formData.set("file", file);
    formData.set("personId", String(personId));

    try {
      const res = await fetch("/api/media/upload", { method: "POST", body: formData });
      if (!res.ok) {
        setStatus("error");
        setErrorMsg(await mapUploadError(res));
        return;
      }
      setStatus("success");
      setUploadedName(file.name);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch {
      setStatus("error");
      setErrorMsg("Échec de l’envoi du média. Vérifiez le fichier et réessayez.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div>
        <label htmlFor="media-file" className="mb-1 block text-sm font-medium text-slate-700">
          Fichier
        </label>
        <input
          id="media-file"
          type="file"
          ref={fileRef}
          accept="image/jpeg,image/png,image/gif,image/webp,image/avif,application/pdf"
          aria-describedby="media-file-hint"
          disabled={isUploading}
          required
          className="block min-h-11 w-full text-sm text-slate-700 file:mr-3 file:min-h-11 file:rounded-[var(--radius-md)] file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-900 hover:file:bg-slate-200 disabled:opacity-60"
        />
        <p id="media-file-hint" className="mt-1 text-xs text-slate-600">
          Formats acceptés : JPG, PNG, GIF, WEBP, AVIF ou PDF (max. 20 Mo). Les métadonnées GPS/appareil (EXIF) sont retirées automatiquement.
        </p>
      </div>
      <div>
        <label htmlFor="media-visibility" className="mb-1 block text-sm font-medium text-slate-700">
          Visibilité
        </label>
        <select
          id="media-visibility"
          name="visibility"
          defaultValue="public"
          disabled={isUploading}
          className="block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-[var(--color-surface)] px-3 py-2 text-base text-slate-900 sm:text-sm disabled:opacity-60"
        >
          <option value="public">Public (visible sur la fiche publique)</option>
          <option value="family">Famille (masqué en consultation publique)</option>
          <option value="private">Privé (administration uniquement)</option>
        </select>
      </div>
      {status === "error" && (
        <p
          role="alert"
          className="rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {errorMsg}
        </p>
      )}
      {status === "success" && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-[var(--radius-md)] border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
        >
          Média « {uploadedName} » ajouté avec succès.
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={isUploading}
          aria-busy={isUploading ? "true" : undefined}
          className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
        >
          {isUploading ? "Envoi en cours…" : "Ajouter le média"}
        </button>
      </div>
    </form>
  );
}
