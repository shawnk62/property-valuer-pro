import { schema } from "./schema";
import type { InspectionRecord, InspectionValues } from "./types";
import {
  EDIT_LOCK_STALE_MS,
  getDeviceId,
  isLockStale,
  type EditLockInfo,
} from "@/lib/inspection/editLock";
import { copyReportPhoto } from "@/lib/report/photo-storage";
import {
  mergeNarrativeOnSave,
  readCloudSync,
  type CloudNarrativeSync,
  type FieldTimes,
  type NarrativeConflict,
} from "@/lib/report/narrativeSync";
import { supabase } from "@/lib/supabase";

/**
 * Repository boundary.
 * Phase 1 was localStorage. This implementation uses Supabase so the same
 * authenticated user sees the same inspections on every device.
 */

type DbRow = {
  id: string;
  user_id: string;
  status: "draft" | "submitted";
  form_values: InspectionValues;
  submitted_form_values: InspectionValues | null;
  submitted_schema_version: string | null;
  schema_version: string;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  report_extras?: ReportExtras | null;
};

/** Report workspace payload stored on the inspection row for cross-device sync. */
export type ReportExtras = {
  narrative?: Record<string, string>;
  photos?: Array<{
    id: string;
    slot: string | null;
    caption: string;
    url: string;
    storagePath?: string;
    capturedAt?: string;
    kind?: "map" | "photo";
  }>;
  sales?: unknown[];
  reportMeta?: Record<string, string>;
  /** Per-field narrative edit times and revision, used so newer edits win. */
  narrativeSync?: CloudNarrativeSync;
};

/** Sync context sent with a report save. Not stored as-is. */
export type ReportSaveSync = {
  fields?: FieldTimes | undefined;
  baseRev?: number | null;
  base?: Record<string, string> | null;
  salesAt?: number;
  salesPending?: boolean;
};

export type ReportSaveResult = {
  extras: ReportExtras;
  conflicts: NarrativeConflict[];
  keptStored: boolean;
  rev: number;
};

function rowToRecord(row: DbRow): InspectionRecord {
  return {
    id: row.id,
    status: row.status,
    values: row.form_values ?? {},
    submittedValues: row.submitted_form_values ?? undefined,
    submittedSchemaVersion: row.submitted_schema_version ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    submittedAt: row.submitted_at ?? undefined,
    schemaVersion: row.schema_version,
  };
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  const user = data.user;
  if (!user) throw new Error("Not signed in");
  return user.id;
}

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/**
 * Postgres jsonb rejects \\u0000 and lone UTF-16 surrogates.
 * Pasted PDF/Word text and some extracts include those and block every save.
 */
function sanitizeFormText(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0) continue;
    if (code >= 0xd800 && code <= 0xdfff) continue;
    out += ch;
  }
  return out;
}

function sanitizeJsonValue<T>(value: T): T {
  if (typeof value === "string") return sanitizeFormText(value) as T;
  if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = sanitizeJsonValue(v);
    }
    return out as T;
  }
  return value;
}

export function sanitizeInspectionValues(values: InspectionValues): InspectionValues {
  const clean: InspectionValues = {};
  for (const [key, raw] of Object.entries(values ?? {})) {
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "string") {
      clean[key] = sanitizeFormText(raw);
    } else if (Array.isArray(raw)) {
      clean[key] = raw.map((item) =>
        typeof item === "string" ? sanitizeFormText(item) : String(item),
      );
    } else if (typeof raw === "boolean") {
      clean[key] = raw;
    } else {
      clean[key] = sanitizeFormText(String(raw));
    }
  }
  return clean;
}


function sessionStillValid(
  session: { access_token?: string; expires_at?: number } | null | undefined,
  minSecondsLeft = 20,
): boolean {
  if (!session?.access_token) return false;
  const expiresAt = session.expires_at;
  if (!expiresAt) return true;
  return expiresAt - Date.now() / 1000 > minSecondsLeft;
}

function isAuthFailure(message: string): boolean {
  return /jwt|expired|session|not authorized|unauthorized|401|403|signed out/i.test(message);
}

/** Tokens persist in localStorage even when the in-memory client has none. */
function tokensFromLocalStorage(): { access_token: string; refresh_token: string } | null {
  if (typeof window === "undefined") return null;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !/auth-token|supabase/i.test(key)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw || raw[0] !== "{") continue;
      const parsed = JSON.parse(raw) as {
        access_token?: string;
        refresh_token?: string;
        currentSession?: { access_token?: string; refresh_token?: string };
      };
      const access = parsed.access_token || parsed.currentSession?.access_token;
      const refresh = parsed.refresh_token || parsed.currentSession?.refresh_token;
      if (access && refresh) return { access_token: access, refresh_token: refresh };
    }
  } catch {
    /* ignore unreadable keys */
  }
  return null;
}

/**
 * Restore a usable session before writes.
 * getSession() is often empty on Safari/Chrome after a tab sleep even though
 * tokens are still in localStorage. Recover those, then refresh only when
 * the access token is near expiry.
 */
async function ensureFreshSession(): Promise<void> {
  let session = (await supabase.auth.getSession()).data.session;

  if (!session?.access_token) {
    const stored = tokensFromLocalStorage();
    if (stored) {
      const restored = await supabase.auth.setSession(stored);
      session = restored.data.session;
    }
  }

  if (!session?.access_token) {
    const userRes = await supabase.auth.getUser();
    if (userRes.data.user) {
      session = (await supabase.auth.getSession()).data.session;
    }
  }

  if (!session?.access_token) {
    throw new Error("You are signed out. Sign in again on this device.");
  }

  const expiresAt = session.expires_at ?? 0;
  const secondsLeft = expiresAt ? expiresAt - Date.now() / 1000 : 3600;
  if (secondsLeft > 120) return;

  const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
  if (!refreshError && sessionStillValid(refreshed.session)) return;
  if (sessionStillValid((await supabase.auth.getSession()).data.session)) return;
  if (sessionStillValid(session, 15)) return;

  throw new Error("Session expired. Sign in again on this device.");
}

export const inspectionStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async list(): Promise<InspectionRecord[]> {
    const { data, error } = await supabase
      .from("inspections")
      .select("*")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return (data as DbRow[]).map(rowToRecord);
  },

  async get(id: string): Promise<InspectionRecord | undefined> {
    const { data, error } = await supabase
      .from("inspections")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data ? rowToRecord(data as DbRow) : undefined;
  },

  async create(): Promise<InspectionRecord> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("inspections")
      .insert({
        user_id: userId,
        status: "draft",
        form_values: {},
        schema_version: String(schema.version),
      })
      .select("*")
      .single();
    if (error) throw error;
    const record = rowToRecord(data as DbRow);
    emit();
    return record;
  },

  
  /**
   * Save-as / duplicate: new inspection + report draft for multi-unit complexes
   * or multiple new homes in one development. Copies form answers and report
   * extras (narrative, sales, meta, photo URLs). Does not copy edit locks or
   * submitted snapshots. Photo storage paths are shared (deleting a photo on
   * one job can affect the other if the same path is removed — prefer replace
   * unit-specific photos after opening the copy).
   */
  async duplicate(sourceId: string): Promise<InspectionRecord> {
    await ensureFreshSession();
    const userId = await requireUserId();
    const source = await this.get(sourceId);
    if (!source) throw new Error("Inspection not found");

    let extras: ReportExtras | null = null;
    try {
      extras = await this.getReportExtras(sourceId);
    } catch {
      extras = null;
    }

    /** Drop data: URLs (often megabytes) so insert/update stays under PostgREST limits. */
    const slimExtras = (raw: ReportExtras | null): ReportExtras | null => {
      if (!raw) return null;
      const photos = Array.isArray(raw.photos)
        ? raw.photos
            .map((p) => {
              const url = typeof p.url === "string" ? p.url : "";
              if (url.startsWith("data:")) {
                // Keep slot/caption metadata; user re-attaches the image on the copy
                return { ...p, url: "", storagePath: p.storagePath };
              }
              return p;
            })
            .filter((p) => p.url || p.storagePath || p.slot || p.caption)
        : undefined;
      const sales = Array.isArray(raw.sales)
        ? raw.sales.map((s) => {
            if (!s || typeof s !== "object") return s;
            const sale = { ...(s as Record<string, unknown>) };
            const photoUrl = sale.photoUrl;
            if (typeof photoUrl === "string" && photoUrl.startsWith("data:")) {
              sale.photoUrl = "";
            }
            return sale;
          })
        : undefined;
      return {
        ...raw,
        ...(photos ? { photos } : {}),
        ...(sales ? { sales } : {}),
      };
    };

    const formatDbError = (err: {
      message?: string;
      code?: string;
      details?: string;
      hint?: string;
    }): string => {
      const parts = [
        err.message,
        err.code ? `code ${err.code}` : "",
        err.details,
        err.hint,
      ].filter(Boolean);
      return parts.join(" — ") || "Database error while saving as new job";
    };

    const insertBase = {
      user_id: userId,
      status: "draft" as const,
      form_values: sanitizeInspectionValues(source.values ?? {}),
      schema_version: String(schema.version),
      // Do not set submitted_* — new job starts as draft even if source was submitted
    };

    const cleanExtras = slimExtras(extras);

    // Insert the new job row first so we have its inspection ID for isolated Storage copies.
    const { data, error } = await supabase
      .from("inspections")
      .insert(insertBase)
      .select("*")
      .single();

    if (!error && data) {
      const record = rowToRecord(data as DbRow);
      if (cleanExtras) {
        const cloneExtrasPhotos = async (raw: ReportExtras): Promise<ReportExtras> => {
          const next: ReportExtras = { ...raw };
          if (Array.isArray(raw.photos)) {
            next.photos = await Promise.all(
              raw.photos.map(async (p) => {
                if (!p.storagePath) return p;
                const copied = await copyReportPhoto(p.storagePath, record.id);
                if (copied) return { ...p, url: copied.url, storagePath: copied.storagePath };
                // Fall back to keeping the existing URL but detach storagePath so the copy cannot delete the original's file.
                const { storagePath: _detach, ...rest } = p;
                return rest;
              }),
            );
          }
          if (Array.isArray(raw.sales)) {
            next.sales = await Promise.all(
              raw.sales.map(async (s) => {
                if (!s || typeof s !== "object") return s;
                const sale = { ...(s as Record<string, unknown>) };
                const path = typeof sale.photoStoragePath === "string" ? sale.photoStoragePath : "";
                if (!path) return sale;
                const copied = await copyReportPhoto(path, record.id);
                if (copied) {
                  sale.photoUrl = copied.url;
                  sale.photoStoragePath = copied.storagePath;
                } else {
                  delete sale.photoStoragePath;
                }
                return sale;
              }),
            );
          }
          if (raw.reportMeta && typeof raw.reportMeta === "object") {
            const meta = { ...(raw.reportMeta as Record<string, unknown>) };
            const mapPath = typeof meta.salesMapStoragePath === "string" ? meta.salesMapStoragePath : "";
            if (mapPath) {
              const copied = await copyReportPhoto(mapPath, record.id);
              if (copied) {
                meta.salesMapUrl = copied.url;
                meta.salesMapStoragePath = copied.storagePath;
              } else {
                delete meta.salesMapStoragePath;
              }
            }
            next.reportMeta = meta as ReportExtras["reportMeta"];
          }
          return next;
        };

        try {
          const isolatedExtras = await cloneExtrasPhotos(cleanExtras);
          await this.saveReportExtras(record.id, isolatedExtras);
        } catch (extrasErr) {
          console.warn("[duplicate] form copied; report_extras update failed", extrasErr);
        }
      }
      emit();
      return record;
    }

    if (error) {
      const msg = formatDbError(error);
      if (/row-level security|RLS|42501|permission|not authorized|401|403/i.test(msg)) {
        throw new Error(
          "Save as blocked by database security (RLS). In Supabase, ensure INSERT on public.inspections is allowed for authenticated users where user_id = auth.uid().",
        );
      }
      if (/jwt|expired|session/i.test(msg)) {
        throw new Error("Session expired. Sign in again, then use Save as.");
      }
      throw new Error(msg);
    }

    emit();
    return rowToRecord(data as DbRow);
  },

async save(id: string, values: InspectionValues): Promise<void> {
    // Live form_values stay editable after submit so answers can be corrected.
    // submitted_form_values (first-submit snapshot) is left unchanged.
    // Every form save passes through this function, so a blank payload cannot
    // replace answers that are already stored.
    await ensureFreshSession();
    const existing = await this.get(id);
    if (!existing) throw new Error("Inspection not found");
    const stored = existing.values ?? {};
    if (Object.keys(values ?? {}).length === 0 && Object.keys(stored).length > 0) return;
    const merged: InspectionValues = { ...stored, ...values };
    (Object.keys(stored) as (keyof InspectionValues)[]).forEach((key) => {
      if (!(key in (values ?? {})) && stored[key] != null && stored[key] !== "") merged[key] = stored[key];
    });
    const payload = {
      form_values: sanitizeInspectionValues(merged),
      schema_version: String(schema.version),
      updated_at: new Date().toISOString(),
    };
    const write = () =>
      supabase.from("inspections").update(payload).eq("id", id).select("id").maybeSingle();

    let { data, error } = await write();
    if (error && isAuthFailure(`${error.message || ""} ${error.code || ""}`)) {
      const stored = tokensFromLocalStorage();
      if (stored) await supabase.auth.setSession(stored);
      else await supabase.auth.refreshSession();
      ({ data, error } = await write());
    }
    if (error) {
      const msg = error.message || "Failed to save";
      if (isAuthFailure(msg)) {
        throw new Error("Session expired or blocked. Sign in again on this device, then save.");
      }
      if (/network|fetch|Failed to fetch|timeout/i.test(msg)) {
        throw new Error("Network error while saving. Check the hotspot connection and try again.");
      }
      throw new Error(msg);
    }
    if (!data?.id) {
      throw new Error(
        "Save did not update the inspection (no matching row). Sign in again, or take over editing if another device holds the lock.",
      );
    }
    emit();
  },

  /**
   * Marks the inspection submitted and freezes a one-time copy of form_values
   * into submitted_form_values when that column exists.
   * Refreshes the auth session first (iPad Safari often has a stale JWT).
   */
  async submit(id: string): Promise<void> {
    await ensureFreshSession();

    const existing = await this.get(id);
    if (!existing) throw new Error("Inspection not found");
    if (existing.status === "submitted") {
      return;
    }

    const now = new Date().toISOString();
    const snapshot = sanitizeInspectionValues(existing.values ?? {});

    // Ensure latest answers are on the server before locking status
    const { error: saveError } = await supabase
      .from("inspections")
      .update({
        form_values: snapshot,
        updated_at: now,
      })
      .eq("id", id)
      .eq("status", "draft");
    if (saveError) {
      throw new Error(saveError.message || "Could not save answers before submit");
    }

    const withSnapshot = {
      status: "submitted" as const,
      submitted_at: now,
      updated_at: now,
      submitted_form_values: existing.submittedValues ?? snapshot,
      submitted_schema_version:
        existing.submittedSchemaVersion ?? existing.schemaVersion,
    };

    let { data, error } = await supabase
      .from("inspections")
      .update(withSnapshot)
      .eq("id", id)
      .select("id")
      .maybeSingle();

    // Column missing (SQL not run yet) — still allow status-only submit
    if (error && /submitted_form_values|submitted_schema_version|column/i.test(error.message)) {
      ({ data, error } = await supabase
        .from("inspections")
        .update({
          status: "submitted",
          submitted_at: now,
          updated_at: now,
        })
        .eq("id", id)
        .select("id")
        .maybeSingle());
    }

    if (error) {
      throw new Error(error.message || "Submit failed");
    }
    if (!data) {
      throw new Error(
        "Submit did not update this inspection. Sign in again, or check you still have access.",
      );
    }
    emit();
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from("inspections").delete().eq("id", id);
    if (error) throw error;
    emit();
  },

  async getReportExtras(id: string): Promise<ReportExtras | null> {
    const { data, error } = await supabase
      .from("inspections")
      .select("report_extras")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    const extras = (data as { report_extras?: ReportExtras | null } | null)?.report_extras;
    return extras ?? null;
  },

  async getReportExtrasWithVersion(
    id: string,
  ): Promise<{ extras: ReportExtras | null; updatedAt: string | null }> {
    const { data, error } = await supabase
      .from("inspections")
      .select("report_extras, updated_at")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    const row = data as { report_extras?: ReportExtras | null; updated_at?: string | null } | null;
    return { extras: row?.report_extras ?? null, updatedAt: row?.updated_at ?? null };
  },

  async saveReportExtras(
    id: string,
    extras: ReportExtras,
    sync?: ReportSaveSync,
  ): Promise<ReportSaveResult | void> {
    if (!extras || typeof extras !== "object") return;
    await ensureFreshSession();
    // Preserve top-level sections omitted by partial callers (e.g. photo-only updates),
    // while honouring intentional clears/deletes for every section explicitly passed.
    // The stored row is always read so narrative text can be merged per field by edit time.
    let lastConflicts: NarrativeConflict[] = [];
    let keptStored = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { extras: storedRaw, updatedAt } = await this.getReportExtrasWithVersion(id);
      const stored: ReportExtras = storedRaw ?? {};
      const needsMerge =
        extras.narrative === undefined ||
        extras.photos === undefined ||
        extras.sales === undefined ||
        extras.reportMeta === undefined;
      const definedExtras: ReportExtras = {};
      if (extras.narrative !== undefined) definedExtras.narrative = extras.narrative;
      if (extras.photos !== undefined) definedExtras.photos = extras.photos;
      if (extras.sales !== undefined) definedExtras.sales = extras.sales;
      if (extras.reportMeta !== undefined) definedExtras.reportMeta = extras.reportMeta;
      const baseStored = needsMerge || extras.narrative !== undefined ? stored : {};
      const next: ReportExtras = { ...baseStored, ...definedExtras };

      const storedSync = readCloudSync(stored);
      lastConflicts = [];
      keptStored = false;
      let narrativeChanged = false;

      if (extras.narrative !== undefined) {
        const storedNarrative = (stored.narrative ?? undefined) as Record<string, string> | undefined;
        const merged = mergeNarrativeOnSave({
          stored: storedNarrative,
          incoming: extras.narrative,
          storedSync,
          incomingSync: sync
            ? { fields: sync.fields, baseRev: sync.baseRev ?? null, base: sync.base ?? null }
            : extras.narrativeSync
              ? { fields: extras.narrativeSync.fields, baseRev: null, base: null }
              : null,
        });
        next.narrative = merged.narrative;
        lastConflicts = merged.conflicts;
        keptStored = merged.keptStored;
        const before = storedNarrative ?? {};
        narrativeChanged =
          Object.keys({ ...before, ...merged.narrative }).some(
            (k) => String(before[k] ?? "") !== String(merged.narrative[k] ?? ""),
          ) || !storedNarrative;
        const rev = (storedSync?.rev ?? 0) + (narrativeChanged ? 1 : 0);
        next.narrativeSync = {
          ...(storedSync ?? { rev: 0, fields: {} }),
          rev,
          fields: merged.fields,
          ...(narrativeChanged ? { prev: { ...before } } : storedSync?.prev ? { prev: storedSync.prev } : {}),
        };
      } else if (storedSync) {
        next.narrativeSync = storedSync;
      }

      // Sales: a stale copy must not bring back sales deleted elsewhere, and a
      // deliberate delete-all must stick. Only a newer local sales edit replaces the list.
      if (extras.sales !== undefined) {
        const storedSales = Array.isArray(stored.sales) ? stored.sales : null;
        const incomingSales = Array.isArray(extras.sales) ? extras.sales : [];
        const salesRev = storedSync?.salesRev;
        const staleSales =
          sync !== undefined &&
          storedSales !== null &&
          salesRev !== undefined &&
          sync.salesAt !== undefined &&
          sync.salesPending !== true &&
          sync.salesAt < salesRev &&
          JSON.stringify(storedSales) !== JSON.stringify(incomingSales);
        if (staleSales) next.sales = storedSales!;
        const salesChanged =
          storedSales === null || JSON.stringify(storedSales) !== JSON.stringify(next.sales);
        const syncOut: CloudNarrativeSync = next.narrativeSync ?? storedSync ?? { rev: 0, fields: {} };
        next.narrativeSync = {
          ...syncOut,
          salesRev: salesChanged ? Date.now() : (syncOut.salesRev ?? Date.now()),
          salesPresent: Array.isArray(next.sales) ? next.sales.length > 0 : syncOut.salesPresent,
        };
      } else if (!next.narrativeSync && storedSync) {
        next.narrativeSync = storedSync;
      }

      const clean = sanitizeJsonValue<ReportExtras>(next);
      let query = supabase
        .from("inspections")
        .update({
          report_extras: clean,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      // Compare-and-set: only write if nobody saved this row since it was read.
      query = updatedAt ? query.eq("updated_at", updatedAt) : query.is("updated_at", null);
      const { data, error } = await query.select("id").maybeSingle();
      if (error) {
        const msg = error.message || "Failed to save report draft";
        if (/jwt|expired|session|not authorized|401|403/i.test(msg)) {
          throw new Error("Session expired. Sign in again on this device, then save.");
        }
        if (/network|fetch|Failed to fetch|timeout/i.test(msg)) {
          throw new Error("Network error while saving the report. Check the hotspot and try Save again.");
        }
        if (/too large|payload|value too long|json/i.test(msg)) {
          throw new Error(
            "Report draft is too large to sync (often large photo data). Use cloud photo upload, or remove data-URL map/photos and save again.",
          );
        }
        throw error;
      }
      if (data) {
        emit();
        return {
          extras: clean,
          conflicts: lastConflicts,
          keptStored,
          rev: clean.narrativeSync?.rev ?? 0,
        };
      }
      // Either the row changed underneath us (retry with a fresh read) or it is missing.
      const again = await this.getReportExtrasWithVersion(id).catch(() => null);
      if (again && again.updatedAt === updatedAt) {
        break;
      }
    }
    throw new Error(
      "Report draft was not saved (inspection not found or blocked by permissions). Please sign in again and retry.",
    );
  },

  /**
   * Read current edit lock (device columns). Returns null if unlocked or columns
   * not installed yet.
   */
  async getEditLock(id: string): Promise<EditLockInfo | null> {
    const { data, error } = await supabase
      .from("inspections")
      .select("edit_lock_device_id, edit_lock_label, edit_lock_at")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      if (/edit_lock_|column/i.test(error.message)) return null;
      throw error;
    }
    const row = data as {
      edit_lock_device_id?: string | null;
      edit_lock_label?: string | null;
      edit_lock_at?: string | null;
    } | null;
    if (!row?.edit_lock_device_id || !row.edit_lock_at) return null;
    return {
      deviceId: row.edit_lock_device_id,
      label: row.edit_lock_label?.trim() || "Another device",
      at: row.edit_lock_at,
    };
  },

  /**
   * Try to become the sole editor. Succeeds if unlocked, held by this device,
   * or the existing lock is stale. Returns { ok, lock, readOnly }.
   */
  async tryAcquireEditLock(
    id: string,
    opts?: { label?: string; force?: boolean },
  ): Promise<{ ok: boolean; lock: EditLockInfo | null; readOnly: boolean; setupRequired?: boolean }> {
    await ensureFreshSession();
    const deviceId = getDeviceId();
    let label = opts?.label?.trim() || "";
    if (!label) {
      try {
        const { data } = await supabase.auth.getUser();
        label = data.user?.email?.trim() || "Valuer";
      } catch {
        label = "Valuer";
      }
    }

    const existing = await this.getEditLock(id);
    // getEditLock returns null both for unlocked and for missing columns —
    // probe write to detect missing columns.
    const now = new Date().toISOString();

    if (existing && existing.deviceId !== deviceId && !isLockStale(existing.at) && !opts?.force) {
      return { ok: false, lock: existing, readOnly: true };
    }

    const staleCutoff = new Date(Date.now() - EDIT_LOCK_STALE_MS).toISOString();
    let query = supabase
      .from("inspections")
      .update({
        edit_lock_device_id: deviceId,
        edit_lock_label: label,
        edit_lock_at: now,
      })
      .eq("id", id);
    if (!opts?.force) {
      query = query.or(
        `edit_lock_device_id.is.null,edit_lock_device_id.eq.${deviceId},edit_lock_at.lt.${staleCutoff}`,
      );
    }
    const { data, error } = await query.select("edit_lock_device_id").maybeSingle();

    if (error) {
      if (/edit_lock_|column/i.test(error.message)) {
        return { ok: true, lock: null, readOnly: false, setupRequired: true };
      }
      throw error;
    }

    if (!data && !opts?.force) {
      const winner = await this.getEditLock(id);
      return { ok: false, lock: winner, readOnly: true };
    }

    return {
      ok: true,
      lock: { deviceId, label, at: now },
      readOnly: false,
    };
  },

  async heartbeatEditLock(id: string): Promise<void> {
    const deviceId = getDeviceId();
    const { error } = await supabase
      .from("inspections")
      .update({ edit_lock_at: new Date().toISOString() })
      .eq("id", id)
      .eq("edit_lock_device_id", deviceId);
    if (error && !/edit_lock_|column/i.test(error.message)) {
      console.warn("[editLock] heartbeat failed", error.message);
    }
  },

  async releaseEditLock(id: string): Promise<void> {
    const deviceId = getDeviceId();
    const { error } = await supabase
      .from("inspections")
      .update({
        edit_lock_device_id: null,
        edit_lock_label: null,
        edit_lock_at: null,
      })
      .eq("id", id)
      .eq("edit_lock_device_id", deviceId);
    if (error && !/edit_lock_|column/i.test(error.message)) {
      console.warn("[editLock] release failed", error.message);
    }
  },
};
