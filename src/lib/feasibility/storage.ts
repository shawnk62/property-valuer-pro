/**
 * Persistence layer for feasibility studies.
 * Uses Supabase public.feasibilities when available, with automatic localStorage
 * fallback if the table has not been created yet (42P01 / PGRST205) or Supabase
 * is not configured.
 */

import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import {
  snapshotFromInspection,
  toInspectionPickerItem,
  type InspectionSourceRecord,
} from "./inspectionLink";
import type {
  FeasibilityStudy,
  InspectionPickerItem,
  LinkedInspectionSnapshot,
} from "./types";

export type StorageMode = "cloud" | "local";

export interface StoredFeasibilityRecord {
  id: string;
  study: FeasibilityStudy;
  createdAt: string;
  updatedAt: string;
}

export interface StorageResult<T> {
  data: T;
  storageMode: StorageMode;
  notice?: string;
}

export interface ExistingInspectionOption {
  pickerItem: InspectionPickerItem;
  snapshot: LinkedInspectionSnapshot;
}

const LOCAL_STORAGE_KEY = "pvp_feasibilities_v1";

type FeasibilityDbRow = {
  id: string;
  user_id: string;
  name: string;
  linked_inspection_id: string | null;
  data: FeasibilityStudy;
  created_at: string;
  updated_at: string;
};

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; status?: number };
  if (e.code === "42P01" || e.code === "PGRST205") return true;
  const msg = (e.message ?? "").toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

function readLocalRecords(): StoredFeasibilityRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as StoredFeasibilityRecord[])
      .filter((r) => r && typeof r.id === "string" && r.study && typeof r.study === "object")
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return [];
  }
}

function writeLocalRecords(records: StoredFeasibilityRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records));
  } catch {
    /* ignore quota errors */
  }
}

function upsertLocalRecord(study: FeasibilityStudy): StoredFeasibilityRecord {
  const now = new Date().toISOString();
  const existing = readLocalRecords();
  const prev = existing.find((r) => r.id === study.id);
  const record: StoredFeasibilityRecord = {
    id: study.id,
    study,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  const next = [record, ...existing.filter((r) => r.id !== study.id)];
  writeLocalRecords(next);
  return record;
}

function deleteLocalRecord(id: string): void {
  const existing = readLocalRecords();
  writeLocalRecords(existing.filter((r) => r.id !== id));
}

async function getCurrentUserId(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

function rowToRecord(row: FeasibilityDbRow): StoredFeasibilityRecord {
  return {
    id: row.id,
    study: {
      ...row.data,
      id: row.id,
      name: row.name || row.data.name,
      linkedInspectionId: row.linked_inspection_id ?? row.data.linkedInspectionId ?? null,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const LOCAL_FALLBACK_NOTICE =
  "Saved locally in this browser. Run supabase-feasibilities.sql in Supabase to enable cloud sync.";

export async function listFeasibilities(): Promise<StorageResult<StoredFeasibilityRecord[]>> {
  const userId = await getCurrentUserId();
  if (!userId) {
    return {
      data: readLocalRecords(),
      storageMode: "local",
      notice: isSupabaseConfigured ? "Sign in to sync feasibility studies to the cloud." : LOCAL_FALLBACK_NOTICE,
    };
  }

  const { data, error } = await supabase
    .from("feasibilities")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return {
        data: readLocalRecords(),
        storageMode: "local",
        notice: LOCAL_FALLBACK_NOTICE,
      };
    }
    throw error;
  }

  return {
    data: (data as FeasibilityDbRow[]).map(rowToRecord),
    storageMode: "cloud",
  };
}

export async function getFeasibility(
  id: string,
): Promise<StorageResult<StoredFeasibilityRecord | null>> {
  const userId = await getCurrentUserId();
  if (!userId) {
    const found = readLocalRecords().find((r) => r.id === id) ?? null;
    return {
      data: found,
      storageMode: "local",
      notice: isSupabaseConfigured ? "Sign in to sync feasibility studies to the cloud." : LOCAL_FALLBACK_NOTICE,
    };
  }

  const { data, error } = await supabase
    .from("feasibilities")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      const found = readLocalRecords().find((r) => r.id === id) ?? null;
      return {
        data: found,
        storageMode: "local",
        notice: LOCAL_FALLBACK_NOTICE,
      };
    }
    throw error;
  }

  return {
    data: data ? rowToRecord(data as FeasibilityDbRow) : null,
    storageMode: "cloud",
  };
}

export async function saveFeasibility(
  study: FeasibilityStudy,
): Promise<StorageResult<StoredFeasibilityRecord>> {
  const userId = await getCurrentUserId();
  if (!userId) {
    return {
      data: upsertLocalRecord(study),
      storageMode: "local",
      notice: isSupabaseConfigured ? "Sign in to sync feasibility studies to the cloud." : LOCAL_FALLBACK_NOTICE,
    };
  }

  const now = new Date().toISOString();
  const payload = {
    id: study.id,
    user_id: userId,
    name: study.name.trim() || "Untitled Feasibility",
    linked_inspection_id: study.linkedInspectionId ?? null,
    data: study,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from("feasibilities")
    .upsert(payload, { onConflict: "id" })
    .select("*")
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return {
        data: upsertLocalRecord(study),
        storageMode: "local",
        notice: LOCAL_FALLBACK_NOTICE,
      };
    }
    throw error;
  }

  return {
    data: rowToRecord(data as FeasibilityDbRow),
    storageMode: "cloud",
  };
}

export async function deleteFeasibility(id: string): Promise<StorageResult<void>> {
  const userId = await getCurrentUserId();
  if (!userId) {
    deleteLocalRecord(id);
    return {
      data: undefined,
      storageMode: "local",
      notice: isSupabaseConfigured ? "Sign in to sync feasibility studies to the cloud." : LOCAL_FALLBACK_NOTICE,
    };
  }

  const { error } = await supabase.from("feasibilities").delete().eq("id", id);

  if (error) {
    if (isMissingTableError(error)) {
      deleteLocalRecord(id);
      return {
        data: undefined,
        storageMode: "local",
        notice: LOCAL_FALLBACK_NOTICE,
      };
    }
    throw error;
  }

  deleteLocalRecord(id);
  return { data: undefined, storageMode: "cloud" };
}

type InspectionDbRow = {
  id: string;
  status: string;
  form_values: Record<string, unknown> | null;
  updated_at: string;
  report_extras?: {
    sales?: unknown[];
    landSales?: unknown[];
    leaseEvidence?: unknown[];
    reportMeta?: Record<string, unknown>;
  } | null;
};

/**
 * Lists existing inspection / valuation reports from Supabase so the user can
 * link a feasibility study to any saved inspection and import its site & comparables.
 */
export async function listExistingInspections(): Promise<ExistingInspectionOption[]> {
  if (!isSupabaseConfigured) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const { data, error } = await supabase
    .from("inspections")
    .select("id, status, form_values, updated_at, report_extras")
    .order("updated_at", { ascending: false });

  if (error) {
    // Fallback if report_extras column is missing in an older schema.
    const fallback = await supabase
      .from("inspections")
      .select("id, status, form_values, updated_at")
      .order("updated_at", { ascending: false });
    if (fallback.error) return [];
    return ((fallback.data ?? []) as InspectionDbRow[]).map(mapInspectionRow);
  }

  return ((data ?? []) as InspectionDbRow[]).map(mapInspectionRow);
}

function mapInspectionRow(row: InspectionDbRow): ExistingInspectionOption {
  const extras = row.report_extras ?? undefined;
  const source: InspectionSourceRecord = {
    id: row.id,
    inspectionId: row.id,
    status: row.status,
    updatedAt: row.updated_at,
    values: row.form_values ?? {},
    sales: Array.isArray(extras?.sales) ? extras.sales : null,
    landSales: Array.isArray(extras?.landSales) ? extras.landSales : null,
    leaseEvidence: Array.isArray(extras?.leaseEvidence) ? extras.leaseEvidence : null,
  };
  return {
    pickerItem: toInspectionPickerItem(source),
    snapshot: snapshotFromInspection(source, new Date().toISOString()),
  };
}
