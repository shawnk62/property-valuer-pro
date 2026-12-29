import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ReportDraftController } from "@/hooks/useReportDraft";
import { fileToDataUrl, preparePhotoForReport } from "@/lib/report/photo-data";
import { deletePhotoBlob, photoBlobKey, putPhotoBlob } from "@/lib/report/photo-idb";
import { deleteReportPhoto, uploadReportPhoto } from "@/lib/report/photo-storage";
import { nowPhotoTimestamp } from "@/lib/inspection/photoRequirements";
import { confirmDelete } from "@/lib/confirmDelete";
import { extraAnnexGroups, extraAnnexGroupsOnReport, annexPageLabel, mapSlotsForImport, photoSlotsForJob, type PhotoSlot, type ReportPhoto } from "@/lib/report/types";
import { isPdfFile, rasterizePdfPages } from "@/lib/report/rasterizePdfPages";
import { isVacantLand } from "@/lib/inspection/visibility";

function newId() {
  return `photo-${Math.random().toString(36).slice(2, 10)}`;
}

function isImageFile(f: File | null | undefined): f is File {
  if (!f || f.size <= 0) return false;
  if (f.type.startsWith("image/")) return true;
  // macOS / iPad screenshots sometimes arrive with an empty MIME type
  if (!f.type && /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)) return true;
  if (!f.type && /^image$/i.test(f.name)) return true;
  return false;
}

function imageFileFromClipboardEvent(e: React.ClipboardEvent): File | null {
  const items = e.clipboardData?.items;
  if (items) {
    for (const item of Array.from(items)) {
      if (item.kind !== "file") continue;
      const f = item.getAsFile();
      if (isImageFile(f)) return f;
      // Screenshot paste: type may be image/png even when getAsFile name is blank
      if (item.type.startsWith("image/")) {
        const blob = f ?? null;
        if (blob && blob.size > 0) {
          const ext = item.type.split("/")[1] || "png";
          return new File([blob], `screenshot.${ext}`, { type: item.type || "image/png" });
        }
      }
    }
  }
  const files = e.clipboardData?.files;
  if (files) {
    for (const f of Array.from(files)) {
      if (isImageFile(f)) return f;
    }
  }
  return null;
}


function PhotoCard({
  photo,
  slotLabel,
  uploading,
  onFile,
  onCaption,
  onRemove,
  labelEditable = false,
  onLabelChange,
  onOpenPasteMenu,
  onOmitFromReport,
  acceptDocument = false,
  captionEditable = true,
}: {
  photo: ReportPhoto | undefined;
  slotLabel: string;
  uploading?: boolean;
  onFile: (file: File) => void;
  onCaption: (caption: string) => void;
  onRemove?: () => void;
  onOmitFromReport?: (omit: boolean) => void;
  /** When true, the top label is an input in the same style as fixed map captions. */
  labelEditable?: boolean;
  onLabelChange?: (label: string) => void;
  onOpenPasteMenu?: (e: React.MouseEvent, onFile: (file: File) => void) => void;
  /** Title / survey tiles accept a PDF as well as images. */
  acceptDocument?: boolean;
  /** Annexure pages take their label from the document, not a per-page field. */
  captionEditable?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function droppedAnnexFile(list: FileList | File[]): File | null {
    const files = Array.from(list);
    if (acceptDocument) {
      return files.find((f) => isPdfFile(f)) ?? files.find((f) => isImageFile(f)) ?? null;
    }
    return files.find((f) => isImageFile(f)) ?? null;
  }

  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        {labelEditable ? (
          <span className="text-sm font-semibold text-foreground">Map / overlay</span>
        ) : (
          <span className="text-sm font-semibold text-foreground">{slotLabel}</span>
        )}
        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            className="text-sm text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
          >
            Remove
          </button>
        ) : null}
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-disabled={uploading || undefined}
        onClick={() => {
          if (!uploading) inputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (uploading) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onPaste={(e) => {
          if (uploading) return;
          const sync = imageFileFromClipboardEvent(e);
          if (sync) {
            e.preventDefault();
            e.stopPropagation();
            onFile(sync);
            return;
          }
          // Async Clipboard API fallback (some screenshot pastes omit clipboardData)
          e.preventDefault();
          e.stopPropagation();
          void (async () => {
            try {
              if (!navigator.clipboard || !("read" in navigator.clipboard)) {
                toast.error("Paste not available — click the tile and try ⌘V, or choose a file.");
                return;
              }
              const items = await navigator.clipboard.read();
              for (const item of items) {
                const type = item.types.find((x) => x.startsWith("image/"));
                if (!type) continue;
                const blob = await item.getType(type);
                if (!blob || blob.size <= 0) continue;
                const ext = type.split("/")[1] || "png";
                onFile(new File([blob], `screenshot.${ext}`, { type }));
                return;
              }
              toast.error("No image on the clipboard", {
                description: "Copy a screenshot, click this tile, then press ⌘V.",
              });
            } catch {
              toast.error("Could not read clipboard", {
                description: "Click the tile and press ⌘V, or tap to choose a file.",
              });
            }
          })();
        }}
        onMouseEnter={(e) => (e.currentTarget as HTMLElement).focus?.()}
        onContextMenu={(e) => {
          if (uploading) return;
          e.preventDefault();
          e.stopPropagation();
          (e.currentTarget as HTMLElement).focus?.();
          onOpenPasteMenu?.(e, onFile);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (uploading) return;
          const file = droppedAnnexFile(e.dataTransfer.files ?? []);
          if (file) onFile(file);
        }}
        className="relative flex aspect-4/3 w-full cursor-pointer items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-border bg-muted/50 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
      >
        {photo?.url ? (
          <img
            src={photo.url}
            alt={photo.caption || slotLabel}
            className="pointer-events-none h-full w-full object-cover"
          />
        ) : (
          <span className="px-4 text-center">
            {uploading
              ? "Reading…"
              : "Paste screenshot (⌘V), drop image, or tap to choose"}
          </span>
        )}
        {uploading && photo?.url ? (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60 text-sm font-medium text-foreground">
            Saving…
          </span>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={acceptDocument ? "application/pdf,image/*" : "image/*"}
        className="hidden"
        disabled={uploading}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />

      {captionEditable ? (
      <input
        value={photo?.caption ?? (labelEditable ? "" : slotLabel)}
        onChange={(e) => {
          if (labelEditable) onLabelChange?.(e.target.value);
          onCaption(e.target.value);
        }}
        placeholder={labelEditable ? "Label this map (e.g. Coastal hazard overlay)" : "Caption"}
        className="mt-3 w-full rounded-md border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
      ) : null}
      {photo?.url && onOmitFromReport ? (
        <label
          className="mt-2 flex items-start gap-1.5 text-[0.7rem] text-foreground"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={photo.omitFromReport === true}
            onChange={(e) => onOmitFromReport(e.target.checked)}
            className="mt-0.5 size-3.5 shrink-0 rounded border-input"
          />
          <span>
            {photo.annexDestination === "working" || photo.annexDestination === "both"
              ? "Omit this page from field notes"
              : "Hold in working file (omit from report)"}
          </span>
        </label>
      ) : null}
    </div>
  );
}

export function PhotosSection({ controller }: { controller: ReportDraftController }) {
  const { draft, setPhotos } = controller;
  const photos = draft.photos;
  const inspectionId = draft.inspectionId;
  const extraInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const surveyInputRef = useRef<HTMLInputElement>(null);
  const cadastralInputRef = useRef<HTMLInputElement>(null);
  const annexInputRef = useRef<HTMLInputElement>(null);
  const annexTargetGroupRef = useRef<string | null>(null);
  const [uploadingIds, setUploadingIds] = useState<Set<string>>(new Set());
  const [photoMenu, setPhotoMenu] = useState<null | {
    x: number;
    y: number;
    onPasteFile: (file: File) => void;
  }>(null);
  const photoMenuPasteRef = useRef<((file: File) => void) | null>(null);

  useEffect(() => {
    if (!photoMenu) return;
    const close = () => setPhotoMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [photoMenu]);

  function markUploading(id: string, on: boolean) {
    setUploadingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /**
   * 1) Always attach a data: URL so Photos + Preview + localStorage work without Storage.
   * 2) Optionally upgrade to Supabase HTTPS when the bucket is available.
   */
  async function attachPhoto(opts: {
    file: File;
    slot: PhotoSlot | null;
    caption: string;
    replaceId?: string;
    kind?: "map" | "photo" | "title" | "survey" | "cadastral" | "annex";
    annexGroup?: string;
    annexTitle?: string;
    annexDestination?: "client" | "working" | "both";
  }) {
    if (!opts.file || opts.file.size <= 0) {
      toast.error("The selected file is empty.");
      return;
    }

    const photoId = opts.replaceId ?? newId();
    markUploading(photoId, true);

    try {
      const file = await preparePhotoForReport(opts.file);
      const localKey = photoBlobKey(inspectionId, photoId);
      await putPhotoBlob(localKey, file);
      const dataUrl = await fileToDataUrl(file);

      setPhotos((prev) => {
        const entry: ReportPhoto = {
          id: photoId,
          slot: opts.slot,
          caption: opts.caption,
          url: dataUrl,
          localBlobKey: localKey,
          capturedAt: nowPhotoTimestamp(),
          ...(opts.kind ? { kind: opts.kind } : {}),
          ...(opts.annexGroup ? { annexGroup: opts.annexGroup } : {}),
          ...(opts.annexTitle ? { annexTitle: opts.annexTitle } : {}),
          ...(opts.annexDestination ? { annexDestination: opts.annexDestination } : {}),
        };
        if (opts.slot) {
          return [...prev.filter((p) => p.slot !== opts.slot && p.id !== photoId), entry];
        }
        if (opts.replaceId) {
          return prev.map((p) => (p.id === opts.replaceId ? { ...entry, storagePath: p.storagePath } : p));
        }
        return [...prev.filter((p) => p.id !== photoId), entry];
      });

      // Best-effort cloud upgrade — does not remove the data URL on failure.
      try {
        const existingPath = photos.find((p) => p.id === opts.replaceId)?.storagePath;
        if (existingPath) {
          await deleteReportPhoto(existingPath, inspectionId);
        }
        const { url, storagePath } = await uploadReportPhoto({
          inspectionId,
          photoId,
          file,
        });
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === photoId
              ? {
                  ...p,
                  url,
                  storagePath,
                  caption: opts.caption || p.caption,
                }
              : p,
          ),
        );
      } catch (uploadErr) {
        // Keep data: URL preview, but warn — without HTTPS URL the photo will not
        // survive reopen on another device (and may be lost if local cache clears).
        console.warn("[photos] cloud upload failed", uploadErr);
        toast.message("Photo saved on this device only", {
          description:
            uploadErr instanceof Error
              ? uploadErr.message
              : "Cloud upload failed. Sign in and check report-photos storage, then re-attach to sync.",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read image");
    } finally {
      markUploading(photoId, false);
    }
  }

  function upsertSlotCaption(slot: PhotoSlot, label: string, caption: string) {
    setPhotos((prev) => {
      const existing = prev.find((p) => p.slot === slot);
      if (existing) {
        return prev.map((p) => (p.id === existing.id ? { ...p, caption } : p));
      }
      return [...prev, { id: newId(), slot, caption, url: "" }];
    });
  }

  async function onSlotFile(slot: PhotoSlot, label: string, file: File) {
    const existing = photos.find((p) => p.slot === slot);
    await attachPhoto({
      file,
      slot,
      caption: existing?.caption || label,
      replaceId: existing?.id,
    });
  }

  async function removePhoto(photo: ReportPhoto) {
    const label = photo.caption?.trim() || "this photo";
    if (!confirmDelete(label)) return;
    try {
      await deleteReportPhoto(photo.storagePath, inspectionId);
    } catch {
      // ignore
    }
    if (photo.localBlobKey) void deletePhotoBlob(photo.localBlobKey);
    setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
  }

  function onExtraFilesSelected(fileList: FileList | null) {
    const files = Array.from(fileList ?? []).filter(
      (f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name),
    );
    if (files.length === 0) {
      toast.error("No image files selected");
      return;
    }
    void (async () => {
      for (const file of files) {
        await attachPhoto({
          file,
          slot: null,
          caption: file.name.replace(/\.[^.]+$/, ""),
        });
      }
    })();
  }


  function openPasteMenu(e: React.MouseEvent, onFile: (file: File) => void) {
    photoMenuPasteRef.current = onFile;
    setPhotoMenu({ x: e.clientX, y: e.clientY, onPasteFile: onFile });
  }

  async function pasteFromPhotoMenu() {
    const onFile = photoMenuPasteRef.current;
    let file: File | null = null;
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const type =
            item.types.find((x) => x === "image/png") ||
            item.types.find((x) => x === "image/jpeg") ||
            item.types.find((x) => x.startsWith("image/"));
          if (!type) continue;
          const blob = await item.getType(type);
          if (!blob || blob.size <= 0) continue;
          const ext = type.split("/")[1] || "png";
          file = new File([blob], `screenshot.${ext}`, { type });
          break;
        }
      }
    } catch (err) {
      console.warn("[photos paste menu]", err);
    }
    setPhotoMenu(null);
    if (!file) {
      toast.error("Could not paste from the right-click menu", {
        description:
          "Click the photo tile once, then press ⌘V. That path works when the browser blocks right-click clipboard access.",
      });
      return;
    }
    onFile?.(file);
    toast.success("Image pasted");
  }

  function movePhoto(id: string, list: ReportPhoto[], direction: -1 | 1) {
    const idx = list.findIndex((p) => p.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= list.length) return;
    const a = list[idx];
    const b = list[target];
    setPhotos((prev) => {
      const next = [...prev];
      const ia = next.findIndex((p) => p.id === a.id);
      const ib = next.findIndex((p) => p.id === b.id);
      if (ia < 0 || ib < 0) return prev;
      [next[ia], next[ib]] = [next[ib], next[ia]];
      return next;
    });
  }

  function swapSlotPhotos(slots: { slot: PhotoSlot; label: string }[], index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= slots.length) return;
    const a = slots[index].slot;
    const b = slots[target].slot;
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.slot === a) return { ...p, slot: b };
        if (p.slot === b) return { ...p, slot: a };
        return p;
      }),
    );
  }

  function moveExtraToSubjectSlot(extraId: string, targetSlot: PhotoSlot) {
    if (targetSlot === "front") return;
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.id === extraId) return { ...p, slot: targetSlot, kind: undefined };
        if (p.slot === targetSlot) return { ...p, slot: null, kind: "photo" };
        return p;
      }),
    );
  }

  function moveSubjectToExtras(slot: PhotoSlot) {
    if (slot === "front") return;
    setPhotos((prev) =>
      prev.map((p) => (p.slot === slot ? { ...p, slot: null, kind: "photo" } : p)),
    );
  }

  function setOmitFromReport(photoId: string, omit: boolean) {
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, omitFromReport: omit } : p)));
  }

  async function onTitleFile(file: File) {
    try {
      const pages = isPdfFile(file) ? await rasterizePdfPages(file) : [file];
      const start = photos.filter((p) => p.kind === "title").length;
      if (isPdfFile(file)) {
        toast.message(`Certificate of Title — ${pages.length} page${pages.length === 1 ? "" : "s"}`);
      }
      for (let i = 0; i < pages.length; i++) {
        await attachPhoto({
          file: pages[i],
          slot: null,
          caption: `Certificate of Title — page ${start + i + 1}`,
          kind: "title",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach the title document");
    }
  }

  async function onCadastralFile(file: File) {
    try {
      const pages = isPdfFile(file) ? await rasterizePdfPages(file) : [file];
      const start = photos.filter((p) => p.kind === "cadastral").length;
      if (isPdfFile(file)) {
        toast.message(`Cadastral plan — ${pages.length} page${pages.length === 1 ? "" : "s"}`);
      }
      for (let i = 0; i < pages.length; i++) {
        await attachPhoto({
          file: pages[i],
          slot: null,
          caption: `Cadastral plan — page ${start + i + 1}`,
          kind: "cadastral",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach the cadastral plan");
    }
  }

  async function onSurveyFile(file: File) {
    try {
      const pages = isPdfFile(file) ? await rasterizePdfPages(file) : [file];
      const start = photos.filter((p) => p.kind === "survey").length;
      if (isPdfFile(file)) {
        toast.message(`Survey Plan — ${pages.length} page${pages.length === 1 ? "" : "s"}`);
      }
      for (let i = 0; i < pages.length; i++) {
        await attachPhoto({
          file: pages[i],
          slot: null,
          caption: `Survey Plan — page ${start + i + 1}`,
          kind: "survey",
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach the survey plan");
    }
  }

  async function onAnnexFile(
    file: File,
    groupId?: string,
    destination: "client" | "working" | "both" = "client",
    titleOverride?: string,
  ) {
    try {
      const pages = isPdfFile(file) ? await rasterizePdfPages(file) : [file];
      const existingGroups = extraAnnexGroupsOnReport(photos);
      const id = groupId || newId();
      const existing = photos.filter((p) => p.kind === "annex" && p.annexGroup === id);
      const title =
        titleOverride?.trim() ||
        existing[0]?.annexTitle?.trim() ||
        file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() ||
        `Annexure document ${existingGroups.filter((g) => g.id !== id).length + 1}`;
      const start = existing.length;
      if (isPdfFile(file)) {
        toast.message(`${title} — ${pages.length} page${pages.length === 1 ? "" : "s"}`);
      }
      for (let i = 0; i < pages.length; i++) {
        await attachPhoto({
          file: pages[i],
          slot: null,
          caption: annexPageLabel(title, start + i),
          kind: "annex",
          annexGroup: id,
          annexTitle: title,
          annexDestination: existing[0]?.annexDestination || destination,
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach the annexure document");
    }
  }

  const extras = photos.filter(
    (p) =>
      p.slot === null &&
      p.kind !== "map" &&
      p.kind !== "title" &&
      p.kind !== "survey" &&
      p.kind !== "cadastral" &&
      p.kind !== "annex",
  );
  const extraMaps = photos.filter((p) => p.slot === null && p.kind === "map");
  const titlePages = photos.filter((p) => p.kind === "title");
  const surveyPages = photos.filter((p) => p.kind === "survey");
  const cadastralPages = photos.filter((p) => p.kind === "cadastral");

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-foreground">Subject photographs</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Front, street, interior and other inspection photos. Tick “Hold in working file” to keep
          a photo on the job without printing it. Empty slots never print. Uploads sync via Storage
          when available.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {photoSlotsForJob(isVacantLand(draft.values)).flatMap(({ slot, label }, index, arr) => {
          const photo = photos.find((p) => p.slot === slot);
          const isFront = slot === "front";
          const after = extras.filter((e) => e.insertAfter === slot);
          return [
            <div key={slot} className="space-y-1">
              {!isFront ? (
                <div className="flex gap-1 text-[0.7rem]">
                  <button type="button" disabled={index <= 1} className="text-slate-500 disabled:opacity-30" onClick={() => swapSlotPhotos(arr, index, -1)}>←</button>
                  <button type="button" disabled={index === arr.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => swapSlotPhotos(arr, index, 1)}>→</button>
                  {photo ? <button type="button" className="text-slate-500" onClick={() => moveSubjectToExtras(slot)}>Move to extras</button> : null}
                </div>
              ) : null}
              <PhotoCard
                slotLabel={label}
                photo={photo}
                uploading={photo ? uploadingIds.has(photo.id) : false}
                onFile={(file) => void onSlotFile(slot, label, file)}
                onCaption={(caption) => upsertSlotCaption(slot, label, caption)}
                onRemove={photo?.url ? () => void removePhoto(photo) : undefined}
                onOpenPasteMenu={openPasteMenu}
                onOmitFromReport={
                  photo?.url ? (omit) => setOmitFromReport(photo.id, omit) : undefined
                }
              />
            </div>,
            ...after.map((ex, i) => (
              <div key={ex.id} className="space-y-1">
                <div className="flex gap-1 text-[0.7rem]">
                  <select className="text-[0.65rem] border border-slate-300 rounded" value={ex.insertAfter ?? ""} onChange={(e) => setPhotos((prev) => prev.map((p) => p.id === ex.id ? { ...p, insertAfter: (e.target.value || undefined) as PhotoSlot | undefined } : p))}>
                    <option value="">After all fixed slots</option>
                    {photoSlotsForJob(isVacantLand(draft.values)).map((s) => (
                      <option key={s.slot} value={s.slot}>After {s.label}</option>
                    ))}
                  </select>
                </div>
                <PhotoCard
                  slotLabel={ex.caption || `Additional ${label} ${i + 1}`}
                  photo={ex}
                  uploading={uploadingIds.has(ex.id)}
                  onFile={(file) => void attachPhoto({ file, slot: null, caption: ex.caption, replaceId: ex.id })}
                  onCaption={(caption) => setPhotos((prev) => prev.map((p) => p.id === ex.id ? { ...p, caption } : p))}
                  onRemove={() => void removePhoto(ex)}
                  onOpenPasteMenu={openPasteMenu}
                  onOmitFromReport={(omit) => setOmitFromReport(ex.id, omit)}
                />
              </div>
            )),
          ];
        })}
      </div>

      {extras.filter((e) => !e.insertAfter).length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {extras.filter((e) => !e.insertAfter).map((ex, i) => (
            <div key={ex.id} className="space-y-1">
              <div className="flex gap-1 text-[0.7rem]">
                <select className="text-[0.65rem] border border-slate-300 rounded" value="" onChange={(e) => setPhotos((prev) => prev.map((p) => p.id === ex.id ? { ...p, insertAfter: (e.target.value || undefined) as PhotoSlot | undefined } : p))}>
                  <option value="">Place after…</option>
                  {photoSlotsForJob(isVacantLand(draft.values)).map((s) => (
                    <option key={s.slot} value={s.slot}>After {s.label}</option>
                  ))}
                </select>
              </div>
              <PhotoCard
                slotLabel={ex.caption || `Additional subject photo ${i + 1}`}
                photo={ex}
                uploading={uploadingIds.has(ex.id)}
                onFile={(file) => void attachPhoto({ file, slot: null, caption: ex.caption, replaceId: ex.id })}
                onCaption={(caption) => setPhotos((prev) => prev.map((p) => p.id === ex.id ? { ...p, caption } : p))}
                onRemove={() => void removePhoto(ex)}
                onOpenPasteMenu={openPasteMenu}
                onOmitFromReport={(omit) => setOmitFromReport(ex.id, omit)}
              />
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => extraInputRef.current?.click()}
          className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          Add additional subject photo
        </button>
        <span className="text-sm text-muted-foreground">
          Extra front, street, rear or other subject photos with a custom label (multiple allowed).
        </span>
        <input
          ref={extraInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            onExtraFilesSelected(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="rounded-md border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-foreground">Maps &amp; overlays</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Panels follow Landchecker Property Report order (location → aerial → zones → overlays →
          flood → bushfire → …) so you can drop maps in the same sequence as the PDF. Report
          placement is unchanged: zones in s.4, location in s.5.2, aerial in s.6.1, flood/bushfire
          in s.6.3–6.4, overlay maps in Annexure 3. Empty slots never print.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {mapSlotsForImport().map(({ slot, label }, index, arr) => {
          const photo = photos.find((p) => p.slot === slot);
          return (
            <div key={slot} className="space-y-1">
              <div className="flex gap-1 text-[0.7rem]">
                <button type="button" disabled={index === 0} className="text-slate-500 disabled:opacity-30" onClick={() => swapSlotPhotos(arr, index, -1)}>←</button>
                <button type="button" disabled={index === arr.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => swapSlotPhotos(arr, index, 1)}>→</button>
              </div>
              <PhotoCard
                slotLabel={label}
                photo={photo}
                uploading={photo ? uploadingIds.has(photo.id) : false}
                onFile={(file) => void onSlotFile(slot, label, file)}
                onCaption={(caption) => upsertSlotCaption(slot, label, caption)}
                onRemove={photo?.url ? () => void removePhoto(photo) : undefined}
                onOpenPasteMenu={openPasteMenu}
                onOmitFromReport={
                  photo?.url ? (omit) => setOmitFromReport(photo.id, omit) : undefined
                }
              />
            </div>
          );
        })}

        {extraMaps.map((photo, index) => (
          <div key={photo.id} className="space-y-1">
            <div className="flex gap-1 text-[0.7rem]">
              <button type="button" disabled={index === 0} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, extraMaps, -1)}>←</button>
              <button type="button" disabled={index === extraMaps.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, extraMaps, 1)}>→</button>
            </div>
            <PhotoCard
              slotLabel={photo.caption || "Additional map"}
            photo={photo}
            uploading={uploadingIds.has(photo.id)}
            labelEditable
            onLabelChange={(label) => {
              setPhotos((prev) =>
                prev.map((p) => (p.id === photo.id ? { ...p, caption: label } : p)),
              );
            }}
            onFile={(file) =>
              void attachPhoto({
                file,
                slot: null,
                caption: photo.caption.trim() || "Additional map",
                replaceId: photo.id,
                kind: "map",
              })
            }
            onCaption={(caption) => {
              setPhotos((prev) =>
                prev.map((p) => (p.id === photo.id ? { ...p, caption } : p)),
              );
            }}
            onRemove={() => void removePhoto(photo)}
            onOpenPasteMenu={openPasteMenu}
            onOmitFromReport={(omit) => setOmitFromReport(photo.id, omit)}
          />
            </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            const id = newId();
            setPhotos((prev) => [
              ...prev,
              {
                id,
                slot: null,
                caption: "",
                url: "",
                kind: "map" as const,
              },
            ]);
          }}
          className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
        >
          + Add map / overlay
        </button>
        <span className="text-sm text-muted-foreground">
          Extra labeled tiles for additional overlays or maps. Empty tiles do not print.
        </span>
      </div>

      <div
        className="rounded-md border-2 border-dashed border-border bg-card p-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files ?? []);
          const pdf = files.find((f) => isPdfFile(f));
          if (pdf) {
            void onTitleFile(pdf);
            return;
          }
          const images = files.filter((f) => isImageFile(f));
          for (const img of images) void onTitleFile(img);
        }}
      >
        <h3 className="text-sm font-semibold text-foreground">Certificate of Title</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Drag and drop the title-search PDF (or page images) here, or use the button. Each page
          prints in the annex. Empty slot does not print.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => titleInputRef.current?.click()}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Attach title PDF
          </button>
          <input
            ref={titleInputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onTitleFile(file);
            }}
          />
        </div>
      </div>

      {titlePages.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {titlePages.map((photo, index) => (
            <div key={photo.id} className="space-y-1">
              <div className="flex gap-1 text-[0.7rem]">
                <button type="button" disabled={index === 0} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, titlePages, -1)}>←</button>
                <button type="button" disabled={index === titlePages.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, titlePages, 1)}>→</button>
              </div>
              <PhotoCard
              slotLabel={photo.caption || `Certificate of Title — page ${index + 1}`}
              photo={photo}
              uploading={uploadingIds.has(photo.id)}
              acceptDocument
              onFile={(file) => {
                if (isPdfFile(file)) {
                  void onTitleFile(file);
                  return;
                }
                void attachPhoto({
                  file,
                  slot: null,
                  caption: photo.caption || `Certificate of Title — page ${index + 1}`,
                  replaceId: photo.id,
                  kind: "title",
                });
              }}
              onCaption={(caption) =>
                setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, caption } : p)))
              }
              onRemove={() => void removePhoto(photo)}
              onOpenPasteMenu={openPasteMenu}
              onOmitFromReport={(omit) => setOmitFromReport(photo.id, omit)}
            />
            </div>
          ))}
        </div>
      ) : null}

      <div
        className="rounded-md border-2 border-dashed border-border bg-card p-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files ?? []);
          const pdf = files.find((f) => isPdfFile(f));
          if (pdf) {
            void onCadastralFile(pdf);
            return;
          }
          const images = files.filter((f) => isImageFile(f));
          for (const img of images) void onCadastralFile(img);
        }}
      >
        <h3 className="text-sm font-semibold text-foreground">Cadastral plan</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Drag and drop the cadastral plan PDF (or map images) here, or use the button. Prints
          full A4 immediately before the Survey Plan. Empty slot does not print.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => cadastralInputRef.current?.click()}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Attach cadastral plan PDF
          </button>
          <input
            ref={cadastralInputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onCadastralFile(file);
            }}
          />
        </div>
      </div>

      {cadastralPages.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {cadastralPages.map((photo, index) => (
            <div key={photo.id} className="space-y-1">
              <div className="flex gap-1 text-[0.7rem]">
                <button type="button" disabled={index === 0} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, cadastralPages, -1)}>←</button>
                <button type="button" disabled={index === cadastralPages.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, cadastralPages, 1)}>→</button>
              </div>
              <PhotoCard
              slotLabel={photo.caption || `Cadastral plan — page ${index + 1}`}
              photo={photo}
              uploading={uploadingIds.has(photo.id)}
              acceptDocument
              onFile={(file) => {
                if (isPdfFile(file)) {
                  void onCadastralFile(file);
                  return;
                }
                void attachPhoto({
                  file,
                  slot: null,
                  caption: photo.caption || `Cadastral plan — page ${index + 1}`,
                  replaceId: photo.id,
                  kind: "cadastral",
                });
              }}
              onCaption={(caption) =>
                setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, caption } : p)))
              }
              onRemove={() => void removePhoto(photo)}
              onOpenPasteMenu={openPasteMenu}
              onOmitFromReport={(omit) => setOmitFromReport(photo.id, omit)}
            />
            </div>
          ))}
        </div>
      ) : null}

      <div
        className="rounded-md border-2 border-dashed border-border bg-card p-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files ?? []);
          const pdf = files.find((f) => isPdfFile(f));
          if (pdf) {
            void onSurveyFile(pdf);
            return;
          }
          const images = files.filter((f) => isImageFile(f));
          for (const img of images) void onSurveyFile(img);
        }}
      >
        <h3 className="text-sm font-semibold text-foreground">Survey Plan</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Drag and drop the survey plan PDF (or map images) here, or use the button. Multi-page
          plans print after the Certificate of Title. Empty slot does not print.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => surveyInputRef.current?.click()}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Attach survey plan PDF
          </button>
          <input
            ref={surveyInputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onSurveyFile(file);
            }}
          />
        </div>
      </div>

      {surveyPages.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {surveyPages.map((photo, index) => (
            <div key={photo.id} className="space-y-1">
              <div className="flex gap-1 text-[0.7rem]">
                <button type="button" disabled={index === 0} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, surveyPages, -1)}>←</button>
                <button type="button" disabled={index === surveyPages.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => movePhoto(photo.id, surveyPages, 1)}>→</button>
              </div>
              <PhotoCard
              slotLabel={photo.caption || `Survey Plan — page ${index + 1}`}
              photo={photo}
              uploading={uploadingIds.has(photo.id)}
              acceptDocument
              onFile={(file) => {
                if (isPdfFile(file)) {
                  void onSurveyFile(file);
                  return;
                }
                void attachPhoto({
                  file,
                  slot: null,
                  caption: photo.caption || `Survey Plan — page ${index + 1}`,
                  replaceId: photo.id,
                  kind: "survey",
                });
              }}
              onCaption={(caption) =>
                setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, caption } : p)))
              }
              onRemove={() => void removePhoto(photo)}
              onOpenPasteMenu={openPasteMenu}
              onOmitFromReport={(omit) => setOmitFromReport(photo.id, omit)}
            />
            </div>
          ))}
        </div>
      ) : null}

      <div
        className="rounded-md border border-dashed border-border bg-card p-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files ?? []);
          const pdf = files.find((f) => isPdfFile(f));
          if (pdf) {
            void onAnnexFile(pdf);
            return;
          }
          const images = files.filter((f) => isImageFile(f));
          for (const img of images) void onAnnexFile(img);
        }}
      >
        <h3 className="text-sm font-semibold text-foreground">Additional annexure documents</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Drop another PDF or images here. Each file becomes its own A4 annexure after the Survey
          Plan. Multi-page PDFs keep every page. Empty slot does not print. Use the destination
          control to send a document to the working notes instead of the client report.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => annexInputRef.current?.click()}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Attach annexure PDF
          </button>
          <input
            ref={annexInputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            multiple
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              const groupId = annexTargetGroupRef.current;
              annexTargetGroupRef.current = null;
              e.target.value = "";
              const working = groupId === "working-new" || groupId === "handwritten";
              for (const file of files) {
                if (groupId === "handwritten") {
                  void onAnnexFile(file, "", "working", "Handwritten field note");
                } else if (working) {
                  void onAnnexFile(file, "", "working");
                } else if (groupId) {
                  void onAnnexFile(file, groupId);
                } else {
                  void onAnnexFile(file);
                }
              }
            }}
          />
        </div>
      </div>

      {extraAnnexGroups(photos).map((group) => (
        <div key={group.id} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-[16rem] flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm"
              value={group.title}
              placeholder="Document label, e.g. Developer brochure"
              onChange={(e) => {
                const title = e.target.value;
                const pageIds = group.pages.map((page) => page.id);
                setPhotos((prev) =>
                  prev.map((p) => {
                    const index = pageIds.indexOf(p.id);
                    if (index < 0) return p;
                    return {
                      ...p,
                      annexGroup: group.id.startsWith("title:") ? p.annexGroup || group.id : group.id,
                      annexTitle: title,
                      caption: annexPageLabel(title, index),
                    };
                  }),
                );
              }}
            />
            <button
              type="button"
              className="rounded-md border border-input px-3 py-1.5 text-sm"
              onClick={() => {
                annexTargetGroupRef.current = group.id;
                annexInputRef.current?.click();
              }}
            >
              Add pages
            </button>
            <select
              className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
              value={group.pages[0]?.annexDestination ?? "client"}
              onChange={(e) => {
                const annexDestination = e.target.value as "client" | "working" | "both";
                const pageIds = new Set(group.pages.map((page) => page.id));
                setPhotos((prev) =>
                  prev.map((photo) => (pageIds.has(photo.id) ? { ...photo, annexDestination } : photo)),
                );
              }}
            >
              <option value="client">Client annexure</option>
              <option value="working">Working notes</option>
              <option value="both">Client annexure and working notes</option>
            </select>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {group.pages.map((photo, index) => (
              <PhotoCard
                key={photo.id}
                slotLabel={annexPageLabel(group.title, index)}
                photo={photo}
                uploading={uploadingIds.has(photo.id)}
                acceptDocument
                onFile={(file) => {
                  if (isPdfFile(file)) {
                    void onAnnexFile(file, group.id);
                    return;
                  }
                  void attachPhoto({
                    file,
                    slot: null,
                    caption: annexPageLabel(group.title, index),
                    replaceId: photo.id,
                    kind: "annex",
                    annexGroup: group.id,
                    annexTitle: group.title,
                  });
                }}
                onCaption={() => undefined}
                captionEditable={false}
                onRemove={() => void removePhoto(photo)}
                onOpenPasteMenu={openPasteMenu}
                onOmitFromReport={(omit) => setOmitFromReport(photo.id, omit)}
              />
            ))}
          </div>
        </div>
      ))}

      <div
        className="rounded-md border border-dashed border-border bg-card p-4"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = Array.from(e.dataTransfer.files ?? []);
          for (const file of files) void onAnnexFile(file, undefined, "working");
        }}
      >
        <h3 className="text-sm font-semibold text-foreground">Working file documents</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Drop Cotality, Landchecker, the instructor sales pack, or any other source here. These
          print only in the field and working notes annexure. Nothing is rewritten.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              annexTargetGroupRef.current = "working-new";
              annexInputRef.current?.click();
            }}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Attach working-file PDF
          </button>
          <button
            type="button"
            onClick={() => {
              annexTargetGroupRef.current = "handwritten";
              annexInputRef.current?.click();
            }}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent"
          >
            Handwritten field note
          </button>
        </div>
      </div>

      {photoMenu ? (
        <div
          role="menu"
          className="fixed z-50 min-w-[11rem] rounded-md border border-border bg-card py-1 text-sm shadow-lg"
          style={{ left: photoMenu.x, top: photoMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full px-3 py-2 text-left text-foreground hover:bg-muted"
            onClick={(e) => {
              e.stopPropagation();
              void pasteFromPhotoMenu();
            }}
          >
            Paste image
          </button>
        </div>
      ) : null}
    </div>
  );
}
