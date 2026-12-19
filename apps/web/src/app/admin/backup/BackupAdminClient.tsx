"use client";

import { useId, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";

interface BackupTableCounts {
  person: number;
  unions: number;
  union_partner: number;
  filiation: number;
  event: number;
  media: number;
}

interface BackupValidationReport {
  valid: true;
  formatVersion: string;
  mediaFiles: number;
  totalBytes: number;
  tableCounts: BackupTableCounts;
}

interface BackupRestoreResult {
  safetyBackupPath: string;
  report: BackupValidationReport;
  cleanupPending: boolean;
  rollbackPath?: string;
  safetyMissingMediaFiles?: string[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} octets`;
  const formatter = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${formatter.format(bytes / 1024)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${formatter.format(bytes / (1024 * 1024))} Mo`;
  return `${formatter.format(bytes / (1024 * 1024 * 1024))} Go`;
}

function extractBasename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function extractFilenameFromHeader(disposition: string | null): string {
  if (!disposition) return "testvibe-backup.ndjson";
  const quoted = disposition.match(/filename="([^"]+)"/i);
  if (quoted?.[1]) return quoted[1];
  const plain = disposition.match(/filename=([^;\s]+)/i);
  return plain?.[1] ?? "testvibe-backup.ndjson";
}

export function mapBackupErrorToFrench(status: number, backendMessage?: string): string {
  const msg = (backendMessage ?? "").trim();

  if (status === 401 || status === 403 || msg === "Unauthorized" || msg === "Forbidden") {
    return "Votre session administrateur a expiré ou l’origine de la requête a été refusée. Rechargez la page et reconnectez-vous.";
  }
  if (status === 503) {
    return "Une autre opération de maintenance est déjà en cours. Patientez quelques secondes avant de réessayer.";
  }
  if (msg === "Backup creation failed.") {
    return "Impossible de générer la sauvegarde complète. Vérifiez que les fichiers médias référencés sont présents sur le disque et que l’espace disponible est suffisant.";
  }
  if (msg === "Invalid backup request.") {
    return "Veuillez sélectionner un fichier de sauvegarde non vide.";
  }
  if (msg === "Strong replacement confirmation is required.") {
    return "Confirmation manquante : saisissez exactement REPLACE en majuscules pour autoriser la restauration.";
  }
  if (msg === "Backup archive is truncated or malformed.") {
    return "Le fichier sélectionné est illisible, tronqué ou endommagé.";
  }
  if (msg === "Incompatible backup format.") {
    return "Format non reconnu : sélectionnez une archive de sauvegarde TestVibe (et non un fichier GEDCOM .ged).";
  }
  if (msg === "Incompatible backup version." || msg === "Incompatible or future backup version.") {
    return "Version d’archive incompatible avec cette version de TestVibe.";
  }
  if (
    msg === "Incomplete backup archive."
    || msg.startsWith("Missing archive entry:")
    || msg === "Unmanifested archive entry."
  ) {
    return "Archive incomplète : des fichiers déclarés dans le manifeste sont manquants.";
  }
  if (msg === "Dangerous or duplicate archive path.") {
    return "Archive refusée par sécurité : chemin de fichier invalide ou dupliqué dans l’archive.";
  }
  if (msg.startsWith("Checksum or size mismatch:") || msg === "Archive total size mismatch.") {
    return "Archive corrompue : la somme de contrôle (SHA-256) ou la taille d’un fichier ne correspond pas au manifeste.";
  }
  if (
    msg === "Missing logical database."
    || msg.startsWith("Invalid logical database")
    || msg.startsWith("Invalid table count:")
  ) {
    return "Données généalogiques invalides dans l’archive : échec du contrôle d’intégrité des tables ou des relations.";
  }
  if (msg === "Missing or unreferenced media file.") {
    return "Incohérence des médias dans l’archive : un fichier photo ou document référencé en base est absent de l’archive.";
  }
  if (msg === "Insufficient disk space for staging and safety backup.") {
    return "Espace disque insuffisant sur le volume serveur pour préparer la restauration et la sauvegarde de secours.";
  }
  return "Échec de l’opération de sauvegarde/restauration. Vérifiez la taille du fichier et votre connexion ; aucune donnée existante n’a été altérée.";
}

async function readErrorPayload(response: Response): Promise<string | undefined> {
  try {
    const data = (await response.json()) as { error?: unknown };
    return typeof data.error === "string" ? data.error : undefined;
  } catch {
    return undefined;
  }
}

export function BackupAdminClient() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreTriggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const statusBannerRef = useRef<HTMLDivElement>(null);

  const exportHeadingId = useId();
  const restoreHeadingId = useId();
  const dialogTitleId = useId();
  const dialogDescId = useId();
  const confirmInputId = useId();

  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [validateError, setValidateError] = useState<string | null>(null);
  const [validationReport, setValidationReport] = useState<BackupValidationReport | null>(null);

  const [confirmText, setConfirmText] = useState("");
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<BackupRestoreResult | null>(null);

  const isBusy = isExporting || isValidating || isRestoring;

  async function handleExport() {
    if (isBusy) return;
    setIsExporting(true);
    setExportError(null);
    setExportStatus(null);
    try {
      const response = await fetch("/admin/backup/export", { method: "GET" });
      if (!response.ok) {
        const backendError = await readErrorPayload(response);
        setExportError(mapBackupErrorToFrench(response.status, backendError));
        return;
      }
      const filename = extractFilenameFromHeader(response.headers.get("content-disposition"));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      setExportStatus(`Sauvegarde « ${filename} » téléchargée avec succès.`);
    } catch {
      setExportError(mapBackupErrorToFrench(0));
    } finally {
      setIsExporting(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    // Invariant anti-erreur : changer de fichier invalide tout rapport et saisie précédents.
    setValidationReport(null);
    setValidateError(null);
    setConfirmText("");
    setRestoreError(null);
    setRestoreSuccess(null);
  }

  async function handleValidate() {
    if (!selectedFile || isBusy) return;
    setIsValidating(true);
    setValidateError(null);
    setValidationReport(null);
    setConfirmText("");
    setRestoreError(null);
    setRestoreSuccess(null);

    try {
      const formData = new FormData();
      formData.set("archive", selectedFile);
      formData.set("mode", "validate");

      const response = await fetch("/admin/backup/restore", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const backendError = await readErrorPayload(response);
        setValidateError(mapBackupErrorToFrench(response.status, backendError));
        return;
      }
      const report = (await response.json()) as BackupValidationReport;
      setValidationReport(report);
    } catch {
      setValidateError(mapBackupErrorToFrench(0));
    } finally {
      setIsValidating(false);
    }
  }

  function openRestoreDialog() {
    if (!validationReport || !selectedFile || isBusy) return;
    setConfirmText("");
    setRestoreError(null);
    dialogRef.current?.showModal();
    cancelButtonRef.current?.focus();
  }

  function closeDialogAndRestoreFocus() {
    if (isRestoring) return;
    dialogRef.current?.close();
    setConfirmText("");
    setRestoreError(null);
    restoreTriggerRef.current?.focus();
  }

  async function handleConfirmRestore() {
    if (!selectedFile || !validationReport || confirmText !== "REPLACE" || isRestoring) return;
    setIsRestoring(true);
    setRestoreError(null);

    try {
      const formData = new FormData();
      formData.set("archive", selectedFile);
      formData.set("mode", "replace");
      formData.set("confirm", confirmText);

      const response = await fetch("/admin/backup/restore", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const backendError = await readErrorPayload(response);
        setRestoreError(mapBackupErrorToFrench(response.status, backendError));
        setIsRestoring(false);
        return;
      }
      const result = (await response.json()) as BackupRestoreResult;
      dialogRef.current?.close();
      setIsRestoring(false);
      setConfirmText("");
      setValidationReport(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setRestoreSuccess(result);
      router.refresh();
      requestAnimationFrame(() => statusBannerRef.current?.focus());
    } catch {
      setRestoreError(mapBackupErrorToFrench(0));
      setIsRestoring(false);
    }
  }

  const missingMediaCount = restoreSuccess?.safetyMissingMediaFiles?.length ?? 0;

  return (
    <div className="space-y-6">
      {/* Section 1 : Export */}
      <section
        aria-labelledby={exportHeadingId}
        className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-4 shadow-[var(--shadow-subtle)] sm:p-6"
      >
        <h2 id={exportHeadingId} className="mb-2 text-lg font-semibold text-slate-900">
          Télécharger une sauvegarde complète
        </h2>
        <p className="mb-4 text-sm text-slate-600">
          Génère une archive complète contenant toutes les tables généalogiques (personnes, unions,
          filiations, événements, paramètres de visibilité) ainsi que l’intégralité des fichiers
          photos et documents PDF.
        </p>

        {exportError && (
          <div
            role="alert"
            className="mb-4 rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {exportError}
          </div>
        )}

        {exportStatus && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 rounded-[var(--radius-md)] border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {exportStatus}
          </div>
        )}

        <button
          type="button"
          onClick={handleExport}
          disabled={isBusy}
          aria-busy={isExporting ? "true" : undefined}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto"
        >
          {isExporting ? "Préparation de la sauvegarde…" : "Télécharger la sauvegarde complète"}
        </button>
      </section>

      {/* Section 2 : Vérification & Restauration */}
      <section
        aria-labelledby={restoreHeadingId}
        className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-4 shadow-[var(--shadow-subtle)] sm:p-6"
      >
        <h2 id={restoreHeadingId} className="mb-2 text-lg font-semibold text-slate-900">
          Vérifier et restaurer une archive
        </h2>

        {restoreSuccess && (
          <div
            ref={statusBannerRef}
            tabIndex={-1}
            role="status"
            aria-live="polite"
            className="mb-4 space-y-2 rounded-[var(--radius-md)] border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            <p className="font-semibold">
              Restauration terminée avec succès : {restoreSuccess.report.tableCounts.person}{" "}
              personnes, {restoreSuccess.report.tableCounts.unions} unions,{" "}
              {restoreSuccess.report.tableCounts.filiation} filiations,{" "}
              {restoreSuccess.report.tableCounts.event} événements et{" "}
              {restoreSuccess.report.mediaFiles} fichiers médias restaurés.
            </p>
            <p className="text-xs text-emerald-900">
              Sauvegarde de secours pré-restauration enregistrée sur le serveur (
              {extractBasename(restoreSuccess.safetyBackupPath)}).
            </p>
            {restoreSuccess.cleanupPending && (
              <p className="rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                Note maintenance : la restauration est effective, mais un répertoire temporaire de
                bascule n’a pas pu être nettoyé automatiquement sur le volume.
              </p>
            )}
            {missingMediaCount > 0 && (
              <p className="rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                Note reprise sur sinistre : {missingMediaCount} fichier(s) média manquant(s) dans
                l’état précédent n’ont pas pu être copiés dans la sauvegarde de secours.
              </p>
            )}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label
              htmlFor="backup-archive-input"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Fichier de sauvegarde TestVibe
            </label>
            <input
              ref={fileInputRef}
              id="backup-archive-input"
              name="archive"
              type="file"
              required
              accept=".json,.ndjson,application/json,application/x-ndjson"
              aria-describedby="backup-archive-hint"
              onChange={handleFileChange}
              disabled={isBusy}
              className="block min-h-11 w-full text-sm text-slate-600 file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-sm file:border file:border-slate-200 file:bg-white file:px-4 file:py-2 file:text-sm file:text-slate-700 hover:file:bg-slate-50"
            />
            <p id="backup-archive-hint" className="mt-1 text-xs text-slate-600">
              Étape 1 : vérifiez l’intégrité et le contenu de l’archive à blanc. Étape 2 : lancez la
              restauration complète si le rapport correspond.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleValidate}
              disabled={!selectedFile || isBusy}
              aria-busy={isValidating ? "true" : undefined}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto"
            >
              {isValidating
                ? "Vérification en cours…"
                : "Vérifier l’archive (sans modifier les données)"}
            </button>
          </div>

          {validateError && (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {validateError}
            </div>
          )}

          {validationReport && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[var(--radius-card)] border border-emerald-300 bg-emerald-50/60 p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                  Archive valide
                </span>
                <span className="family-tree-mono text-xs text-slate-700">
                  Format v{validationReport.formatVersion} · Volume utile :{" "}
                  {formatBytes(validationReport.totalBytes)}
                </span>
              </div>

              <table className="w-full text-sm">
                <tbody className="divide-y divide-emerald-200/70">
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                      Personnes
                    </th>
                    <td className="py-1.5 text-right family-tree-mono font-semibold tabular-nums text-slate-900">
                      {validationReport.tableCounts.person}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                      Unions (liens partenaires)
                    </th>
                    <td className="py-1.5 text-right family-tree-mono font-semibold tabular-nums text-slate-900">
                      {validationReport.tableCounts.unions} (
                      {validationReport.tableCounts.union_partner})
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                      Filiations parent-enfant
                    </th>
                    <td className="py-1.5 text-right family-tree-mono font-semibold tabular-nums text-slate-900">
                      {validationReport.tableCounts.filiation}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                      Événements biographiques
                    </th>
                    <td className="py-1.5 text-right family-tree-mono font-semibold tabular-nums text-slate-900">
                      {validationReport.tableCounts.event}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                      Médias (entrées / fichiers intégrés)
                    </th>
                    <td className="py-1.5 text-right family-tree-mono font-semibold tabular-nums text-slate-900">
                      {validationReport.tableCounts.media} / {validationReport.mediaFiles}
                    </td>
                  </tr>
                </tbody>
              </table>

              {validationReport.tableCounts.person === 0 && (
                <p className="mt-3 rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                  Attention : cette archive contient 0 personne. La restaurer videra intégralement
                  l’arbre actuel.
                </p>
              )}

              <p className="mt-3 text-xs text-slate-700">
                Aucune donnée n’a été modifiée lors de cette vérification. Vous pouvez maintenant
                lancer la restauration complète ci-dessous.
              </p>
            </div>
          )}

          <div className="border-t border-slate-200 pt-4">
            <button
              ref={restoreTriggerRef}
              type="button"
              onClick={openRestoreDialog}
              disabled={!validationReport || isBusy}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--radius-md)] border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 sm:w-auto"
            >
              Restaurer et remplacer toutes les données…
            </button>
            {!validationReport && (
              <p className="mt-2 text-xs text-slate-600">
                Vérifiez d’abord l’archive à l’étape 1 pour inspecter ses compteurs et débloquer la
                restauration.
              </p>
            )}
          </div>
        </div>
      </section>

      <dialog
        ref={dialogRef}
        aria-labelledby={dialogTitleId}
        aria-describedby={dialogDescId}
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
        <h2 id={dialogTitleId} className="text-base font-semibold text-slate-900">
          Confirmer la restauration complète ?
        </h2>
        <div id={dialogDescId} className="mt-2 space-y-2 text-sm text-slate-700">
          {selectedFile && validationReport && (
            <p>
              Archive : <strong className="font-semibold text-slate-900">{selectedFile.name}</strong>{" "}
              ({validationReport.tableCounts.person} personnes,{" "}
              {validationReport.tableCounts.unions} unions,{" "}
              {validationReport.tableCounts.filiation} filiations,{" "}
              {validationReport.tableCounts.event} événements, {validationReport.mediaFiles} fichiers
              médias).
            </p>
          )}
          <p>
            Cette action va <strong>écraser et remplacer l’intégralité</strong> de la base
            généalogique et des médias actuels. Une sauvegarde de secours automatique de l’état
            actuel sera créée sur le serveur avant le remplacement.
          </p>
        </div>

        <label htmlFor={confirmInputId} className="mt-4 block text-sm font-medium text-slate-800">
          Saisissez exactement{" "}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-900">
            REPLACE
          </code>{" "}
          pour confirmer
        </label>
        <input
          id={confirmInputId}
          name="confirm"
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="REPLACE"
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          disabled={isRestoring}
          className="mt-1 block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 py-2 font-mono text-base text-slate-900 sm:text-sm"
        />
        {confirmText.length > 0 && confirmText !== "REPLACE" && (
          <p className="mt-1 text-xs text-slate-600">Respectez les majuscules exactes : REPLACE.</p>
        )}

        {restoreError && (
          <p
            role="alert"
            className="mt-3 rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {restoreError}
          </p>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            autoFocus
            disabled={isRestoring}
            onClick={closeDialogAndRestoreFocus}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={confirmText !== "REPLACE" || isRestoring}
            aria-busy={isRestoring ? "true" : undefined}
            onClick={handleConfirmRestore}
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
          >
            {isRestoring ? "Restauration en cours…" : "Restaurer définitivement"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
