"use client";

/**
 * On-site subject photo capture during the inspection wizard.
 * Writes into the same report_extras.photos array the report Photos tab uses,
 * so completed inspections already populate the report without a second import.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import { Camera, Check, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PhotoSourceSheet } from "@/components/PhotoSourceSheet";
import { inspectionStore } from "@/lib/inspection/storage";
import { fileToDataUrl, preparePhotoForReport } from "@/lib/report/photo-data";
import { confirmDelete } from "@/lib/confirmDelete";
import { deletePhotoBlob, objectUrlFromPhotoBlob, photoBlobKey, putPhotoBlob } from "@/lib/report/photo-idb";
import { deleteReportPhoto, uploadReportPhoto } from "@/lib/report/photo-storage";
import { formatPhotoTimestamp, nowPhotoTimestamp } from "@/lib/inspection/photoRequirements";
import { photoSlotsForJob, type PhotoSlot, type ReportPhoto } from "@/lib/report/types";
import { isVacantLand } from "@/lib/inspection/visibility";
import type { InspectionValues } from "@/lib/inspection/types";

function newPhotoId(): string {
  return `photo-${Math.random().toString(36).slice(2, 10)}`;
}

function imageFileFromDataTransfer(dt: DataTransfer | null): File | null {
  if (!dt) return null;
  const named = Array.from(dt.files ?? []).find(
    (f) =>
      f.type.startsWith("image/") ||
      /\.(jpe?g|png|gif|webp|heic|heif|tif{1,2})$/i.test(f.name),
  );
  if (named) return named;
  const items = Array.from(dt.items ?? []);
  for (const item of items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (
      file &&
      (file.type.startsWith("image/") ||
        /\.(jpe?g|png|gif|webp|heic|heif|tif{1,2})$/i.test(file.name))
    ) {
      return file;
    }
  }
  return null;
}

async function loadPhotos(inspectionId: string): Promise<ReportPhoto[]> {
  try {
    const extras = await inspectionStore.getReportExtras(inspectionId);
    const cloud = Array.isArray(extras?.photos) ? extras!.photos : [];
    let local: ReportPhoto[] = [];
    try {
      const raw = window.localStorage.getItem(`report-draft:${inspectionId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { photos?: ReportPhoto[] };
        if (Array.isArray(parsed.photos)) local = parsed.photos;
      }
    } catch {
      /* ignore */
    }
    const byId = new Map<string, ReportPhoto>();
    for (const raw of [...local, ...cloud]) {
      if (!raw || typeof raw !== "object") continue;
      const id = String(raw.id || newPhotoId());
      byId.set(id, {
        id,
        slot: (raw.slot as PhotoSlot | null) ?? null,
        caption: String(raw.caption || ""),
        url: String(raw.url || ""),
        ...(raw.storagePath ? { storagePath: String(raw.storagePath) } : {}),
        ...(raw.capturedAt ? { capturedAt: String(raw.capturedAt) } : {}),
        ...(raw.localBlobKey ? { localBlobKey: String(raw.localBlobKey) } : {}),
        ...(raw.kind ? { kind: raw.kind as ReportPhoto["kind"] } : {}),
        ...(raw.omitFromReport ? { omitFromReport: true } : {}),
      });
    }
    const merged = [...byId.values()];
    return Promise.all(
      merged.map(async (p) => {
        if (p.url && (/^https?:\/\//i.test(p.url) || p.url.startsWith("data:image/"))) return p;
        const key = p.localBlobKey || photoBlobKey(inspectionId, p.id);
        const url = await objectUrlFromPhotoBlob(key);
        return url ? { ...p, url, localBlobKey: key } : p;
      }),
    ).then((list) => list.filter((p) => p.url));
  } catch {
    return [];
  }
}

async function persistPhotos(inspectionId: string, photos: ReportPhoto[]): Promise<void> {
  const existing = (await inspectionStore.getReportExtras(inspectionId)) ?? {};
  const storedPhotos = Array.isArray(existing.photos) ? existing.photos : [];
  if (photos.length === 0 && storedPhotos.length > 0) return;
  await inspectionStore.saveReportExtras(inspectionId, {
    ...existing,
    photos: photos.map((p) => ({
      id: p.id,
      slot: p.slot,
      caption: p.caption,
      url: /^https?:\/\//i.test(p.url) ? p.url : "",
      ...(p.storagePath ? { storagePath: p.storagePath } : {}),
      ...(p.capturedAt ? { capturedAt: p.capturedAt } : {}),
      ...(p.localBlobKey ? { localBlobKey: p.localBlobKey } : {}),
      ...(p.kind ? { kind: p.kind } : {}),
      ...(p.omitFromReport ? { omitFromReport: true } : {}),
    })),
  });
}

type PendingCapture = {
  /** Slot being filled, or null for a new extra */
  slot: PhotoSlot | null;
  /** Existing photo id when replacing */
  replaceId?: string;
  /** Draft extra slot id when capturing from an unlabeled empty card */
  draftId?: string;
  caption: string;
  file: File;
  previewUrl: string;
};

interface Props {
  inspectionId: string;
  values?: InspectionValues;
  /** When set (e.g. from review submit), scroll to / open that slot once loaded. */
  focusSlot?: string | null;
  /** Called after OK saves a photo — parent returns user to prior form position. */
  onPhotoSaved: () => void;
  /** Close grid without capturing (Back). */
  onClose: () => void;
}

export function InspectionPhotosPanel({
  inspectionId,
  values,
  focusSlot = null,
  onPhotoSaved,
  onClose,
}: Props) {
  const slotList = photoSlotsForJob(isVacantLand(values ?? {}));
  const [photos, setPhotos] = useState<ReportPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<PendingCapture | null>(null);
  const [saving, setSaving] = useState(false);
  /** Empty extra slots waiting for a photo — label is editable before capture. */
  const [draftExtras, setDraftExtras] = useState<Array<{ id: string; label: string }>>([]);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const captureTargetRef = useRef<{
    slot: PhotoSlot | null;
    replaceId?: string;
    caption: string;
    draftId?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadPhotos(inspectionId).then((list) => {
      if (cancelled) return;
      setPhotos(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [inspectionId]);

  // Deep-link from review: bring the missing slot into view once the grid is ready
  useEffect(() => {
    if (loading || !focusSlot) return;
    const el = document.querySelector(`[data-photo-slot="${focusSlot}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [loading, focusSlot]);

  const photoForSlot = useCallback(
    (slot: PhotoSlot) => photos.find((p) => p.slot === slot && p.url),
    [photos],
  );

  const extras = photos.filter((p) => p.slot === null && p.url);

  function openSourcePicker(opts: {
    slot: PhotoSlot | null;
    replaceId?: string;
    caption: string;
    draftId?: string;
  }) {
    captureTargetRef.current = opts;
    setSourceOpen(true);
  }

  function acceptDroppedFile(
    e: ReactDragEvent,
    opts: {
      slot: PhotoSlot | null;
      replaceId?: string;
      caption: string;
      draftId?: string;
    },
  ) {
    e.preventDefault();
    e.stopPropagation();
    const file = imageFileFromDataTransfer(e.dataTransfer);
    if (!file) {
      toast.error("Drop an image onto the tile");
      return;
    }
    captureTargetRef.current = opts;
    onFileSelected(file);
  }

  useEffect(() => {
    const blockBrowserOpen = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    };
    window.addEventListener("dragover", blockBrowserOpen);
    window.addEventListener("drop", blockBrowserOpen);
    return () => {
      window.removeEventListener("dragover", blockBrowserOpen);
      window.removeEventListener("drop", blockBrowserOpen);
    };
  }, []);

  function clickPhotoInput(which: "camera" | "library") {
    const input = which === "camera" ? cameraInputRef.current : libraryInputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }

  function onFileSelected(file: File | null) {
    const target = captureTargetRef.current;
    captureTargetRef.current = null;
    if (!file || !target) return;
    if (
      !file.type.startsWith("image/") &&
      !/\.(jpe?g|png|gif|webp|heic|heif|tif{1,2})$/i.test(file.name)
    ) {
      toast.error("Please choose an image");
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setPending({
      slot: target.slot,
      replaceId: target.replaceId,
      draftId: target.draftId,
      caption: target.caption,
      file,
      previewUrl,
    });
  }

  function cancelPending() {
    if (pending?.previewUrl) URL.revokeObjectURL(pending.previewUrl);
    setPending(null);
  }

  async function confirmPending() {
    if (!pending || saving) return;
    setSaving(true);
    try {
      const id = pending.replaceId || newPhotoId();
      const file = await preparePhotoForReport(pending.file);
      const localKey = photoBlobKey(inspectionId, id);
      await putPhotoBlob(localKey, file);
      let url: string;
      let storagePath: string | undefined;
      try {
        const uploaded = await uploadReportPhoto({
          inspectionId,
          photoId: id,
          file,
        });
        url = uploaded.url;
        storagePath = uploaded.storagePath;
      } catch (uploadErr) {
        console.warn("[inspection photos] cloud upload failed, using local copy", uploadErr);
        url = await fileToDataUrl(file);
        toast.message("Saved on this device only", {
          description:
            "Cloud upload failed. The photo is kept in this app on this device.",
        });
      }

      const nextPhoto: ReportPhoto = {
        id,
        slot: pending.slot,
        caption: pending.caption,
        url,
        localBlobKey: localKey,
        ...(storagePath ? { storagePath } : {}),
        capturedAt: nowPhotoTimestamp(),
      };

      const withoutOld = photos.filter((p) => {
        if (pending.replaceId && p.id === pending.replaceId) return false;
        if (pending.slot && p.slot === pending.slot) return false;
        return true;
      });
      const next = [...withoutOld, nextPhoto];
      setPhotos(next);
      await persistPhotos(inspectionId, next);

      if (pending.previewUrl) URL.revokeObjectURL(pending.previewUrl);
      setPending(null);
      if (pending.draftId) {
        setDraftExtras((prev) => prev.filter((d) => d.id !== pending.draftId));
      }
      toast.success("Photo saved");
      onPhotoSaved();
    } catch (err) {
      console.error("[inspection photos]", err);
      toast.error(err instanceof Error ? err.message : "Could not save photo");
    } finally {
      setSaving(false);
    }
  }

  async function removePhoto(photo: ReportPhoto) {
    const label = photo.caption?.trim() || "this photo";
    if (!confirmDelete(label)) return;
    try {
      if (photo.storagePath) {
        await deleteReportPhoto(photo.storagePath, inspectionId).catch(() => undefined);
      }
      if (photo.localBlobKey) await deletePhotoBlob(photo.localBlobKey);
      const next = photos.filter((p) => p.id !== photo.id);
      setPhotos(next);
      await persistPhotos(inspectionId, next);
      toast.success("Photo removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove photo");
    }
  }

  function addExtraSlot() {
    // Create a labeled empty slot first — user names it, then taps to photograph.
    setDraftExtras((prev) => [...prev, { id: newPhotoId(), label: "" }]);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-foreground">Subject photos</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Tap a slot for camera or library, or drop an image onto the tile. Review, then OK to save.
            Photos appear on the report automatically.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Back to form
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading photos…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {slotList.map(({ slot, label }) => {
            const photo = photoForSlot(slot);
            return (
              <div
                key={slot}
                data-photo-slot={slot}
                className={`rounded-md border bg-card p-3 ${
                  focusSlot === slot ? "border-primary ring-2 ring-primary/30" : "border-border"
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-foreground">{label}</span>
                    {photo?.capturedAt ? (
                      <p className="text-[0.7rem] text-muted-foreground">
                        {formatPhotoTimestamp(photo.capturedAt)}
                      </p>
                    ) : null}
                  </div>
                  {photo ? (
                    <button
                      type="button"
                      onClick={() => void removePhoto(photo)}
                      className="text-sm text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openSourcePicker({
                      slot,
                      replaceId: photo?.id,
                      caption: photo?.caption || label,
                    })
                  }
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = "copy";
                  }}
                  onDrop={(e) =>
                    acceptDroppedFile(e, {
                      slot,
                      replaceId: photo?.id,
                      caption: photo?.caption || label,
                    })
                  }
                  className="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-border bg-muted/50 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                >
                  {photo?.url ? (
                    <img
                      src={photo.url}
                      alt={photo.caption || label}
                      className="pointer-events-none h-full w-full object-cover"
                    />
                  ) : (
                    <span className="pointer-events-none flex flex-col items-center gap-2 px-4 text-center">
                      <Camera className="size-6 opacity-70" />
                      Tap or drop photo
                    </span>
                  )}
                </button>
              </div>
            );
          })}

          {extras.map((photo) => (
            <div key={photo.id} className="rounded-md border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <input
                    value={photo.caption}
                    onChange={(e) => {
                      const caption = e.target.value;
                      setPhotos((prev) =>
                        prev.map((p) => (p.id === photo.id ? { ...p, caption } : p)),
                      );
                    }}
                    onBlur={() => {
                      const caption = photo.caption.trim() || "Extra photo";
                      const next = photos.map((p) =>
                        p.id === photo.id ? { ...p, caption } : p,
                      );
                      setPhotos(next);
                      void persistPhotos(inspectionId, next);
                    }}
                    placeholder="Label"
                    aria-label="Photo label"
                    className="w-full border-0 bg-transparent p-0 text-sm font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:ring-0"
                  />
                  {photo.capturedAt ? (
                    <p className="text-[0.7rem] text-muted-foreground">
                      {formatPhotoTimestamp(photo.capturedAt)}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => void removePhoto(photo)}
                  className="shrink-0 text-sm text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                >
                  Remove
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  openSourcePicker({
                    slot: null,
                    replaceId: photo.id,
                    caption: photo.caption.trim() || "Extra photo",
                  })
                }
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(e) =>
                  acceptDroppedFile(e, {
                    slot: null,
                    replaceId: photo.id,
                    caption: photo.caption.trim() || "Extra photo",
                  })
                }
                className="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-border bg-muted/50"
              >
                <img
                  src={photo.url}
                  alt={photo.caption}
                  className="pointer-events-none h-full w-full object-cover"
                />
              </button>
            </div>
          ))}

          {draftExtras.map((draft) => (
            <div key={draft.id} className="rounded-md border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <input
                  value={draft.label}
                  onChange={(e) => {
                    const label = e.target.value;
                    setDraftExtras((prev) =>
                      prev.map((d) => (d.id === draft.id ? { ...d, label } : d)),
                    );
                  }}
                  placeholder="Label (e.g. Ensuite)"
                  aria-label="Photo label"
                  autoFocus
                  className="w-full border-0 bg-transparent p-0 text-sm font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:ring-0"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraftExtras((prev) => prev.filter((d) => d.id !== draft.id))
                  }
                  className="shrink-0 text-sm text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                >
                  Remove
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  openSourcePicker({
                    slot: null,
                    caption: draft.label.trim() || "Extra photo",
                    draftId: draft.id,
                  })
                }
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(e) =>
                  acceptDroppedFile(e, {
                    slot: null,
                    caption: draft.label.trim() || "Extra photo",
                    draftId: draft.id,
                  })
                }
                className="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-border bg-muted/50 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              >
                <span className="pointer-events-none flex flex-col items-center gap-2 px-4 text-center">
                  <Camera className="size-6 opacity-70" />
                  Tap or drop photo
                </span>
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={addExtraSlot}
            className="flex aspect-4/3 min-h-[8rem] flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-card p-3 text-sm font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
          >
            <Plus className="size-8" />
            Add photo slot
          </button>
        </div>
      )}

      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          onFileSelected(file);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          onFileSelected(file);
          e.target.value = "";
        }}
      />
      <PhotoSourceSheet
        open={sourceOpen}
        title="Add photo"
        onClose={() => setSourceOpen(false)}
        onCamera={() => clickPhotoInput("camera")}
        onLibrary={() => clickPhotoInput("library")}
      />

      {/* Review before save */}
      {pending ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-background/95 p-4 backdrop-blur-sm">
          <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
            <p className="text-sm font-medium text-foreground">
              Review — {pending.caption}
            </p>
            <div className="mt-3 flex flex-1 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
              <img
                src={pending.previewUrl}
                alt="Preview"
                className="max-h-[70vh] w-full object-contain"
              />
            </div>
            <div className="mt-4 flex gap-3">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="flex-1"
                disabled={saving}
                onClick={cancelPending}
              >
                <X className="size-4" />
                Cancel
              </Button>
              <Button
                type="button"
                size="lg"
                className="flex-1"
                disabled={saving}
                onClick={() => void confirmPending()}
              >
                <Check className="size-4" />
                {saving ? "Saving…" : "OK"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
