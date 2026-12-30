/**
 * Newer-edit-wins sync for report narrative text.
 *
 * Each narrative field carries the time it was last edited. The times are kept
 * in localStorage on this device and inside report_extras.narrativeSync in the
 * cloud, so no schema change is needed. On load and on save, each field keeps
 * the version with the newer edit time. When both sides changed the same field
 * since they last agreed, the losing text is kept in a conflict store instead
 * of being discarded.
 */

export type FieldTimes = Record<string, number>;

/** Cloud metadata stored at report_extras.narrativeSync. */
export type CloudNarrativeSync = {
  rev: number;
  fields: FieldTimes;
  /** narrative text as of the previous revision, used to tell which fields changed */
  prev?: Record<string, string> | undefined;
  salesRev?: number | undefined;
  /** false when the sales list was deliberately emptied */
  salesPresent?: boolean | undefined;
};

/** Device metadata stored at report-narrative-sync:<inspectionId>. */
export type LocalNarrativeSync = {
  fields: FieldTimes;
  /** cloud revision this device last loaded or saved */
  baseRev: number | null;
  /** narrative as of that revision */
  base: Record<string, string> | null;
  /** local narrative edits not yet confirmed saved to the cloud */
  pending: boolean;
  salesAt?: number | undefined;
  salesPending?: boolean | undefined;
};

export type NarrativeConflict = { key: string; text: string; at: number; keptFrom: "local" | "cloud" };

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function sameText(a: unknown, b: unknown): boolean {
  return str(a) === str(b);
}

export function readCloudSync(extras: unknown): CloudNarrativeSync | null {
  const raw = (extras as { narrativeSync?: unknown } | null | undefined)?.narrativeSync;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<CloudNarrativeSync>;
  const fields: FieldTimes = {};
  if (o.fields && typeof o.fields === "object") {
    for (const [k, v] of Object.entries(o.fields)) if (typeof v === "number") fields[k] = v;
  }
  return {
    rev: typeof o.rev === "number" ? o.rev : 0,
    fields,
    prev: o.prev && typeof o.prev === "object" ? (o.prev as Record<string, string>) : undefined,
    salesRev: typeof o.salesRev === "number" ? o.salesRev : undefined,
    salesPresent: typeof o.salesPresent === "boolean" ? o.salesPresent : undefined,
  };
}

const syncKey = (id: string) => `report-narrative-sync:${id}`;
const conflictKey = (id: string) => `report-narrative-conflicts:${id}`;

export function loadLocalSync(id: string): LocalNarrativeSync | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(syncKey(id));
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<LocalNarrativeSync>;
    return {
      fields: o.fields && typeof o.fields === "object" ? o.fields : {},
      baseRev: typeof o.baseRev === "number" ? o.baseRev : null,
      base: o.base && typeof o.base === "object" ? o.base : null,
      pending: o.pending === true,
      salesAt: typeof o.salesAt === "number" ? o.salesAt : undefined,
      salesPending: o.salesPending === true,
    };
  } catch {
    return null;
  }
}

export function saveLocalSync(id: string, sync: LocalNarrativeSync) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(syncKey(id), JSON.stringify(sync));
  } catch {
    /* private mode or quota */
  }
}

export function loadNarrativeConflicts(id: string): NarrativeConflict[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(conflictKey(id));
    const list = raw ? (JSON.parse(raw) as NarrativeConflict[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function keepNarrativeConflicts(id: string, conflicts: NarrativeConflict[]) {
  if (typeof window === "undefined" || conflicts.length === 0) return;
  try {
    const prior = loadNarrativeConflicts(id);
    const next = [...prior];
    for (const c of conflicts) {
      if (!next.some((p) => p.key === c.key && p.text === c.text)) next.push(c);
    }
    window.localStorage.setItem(conflictKey(id), JSON.stringify(next.slice(-50)));
  } catch {
    /* private mode or quota */
  }
}

/** Stamp fields whose text changed between two narratives. */
export function stampChangedFields(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
  times: FieldTimes,
  at: number,
): { times: FieldTimes; changed: string[] } {
  const next = { ...times };
  const changed: string[] = [];
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  for (const key of keys) {
    if (!sameText(before?.[key], after[key])) {
      next[key] = at;
      changed.push(key);
    }
  }
  return { times: next, changed };
}

type Side = "local" | "cloud";

/**
 * Decide one field on load.
 * Returns the chosen text and, when both sides changed it, the text that lost.
 */
function chooseOnLoad(
  key: string,
  cloudHas: boolean,
  cloudText: string,
  localHas: boolean,
  localText: string,
  backupText: string,
  cloudSync: CloudNarrativeSync | null,
  localSync: LocalNarrativeSync | null,
): { text: string; from: Side; conflict?: string | undefined } {
  const lt = localSync?.fields[key];
  const ct = cloudSync?.fields[key];

  if (!cloudHas) {
    return { text: localHas ? localText : backupText, from: "local" };
  }
  if (!localHas) return { text: cloudText, from: "cloud" };
  if (cloudText === localText) return { text: cloudText, from: "cloud" };

  // Both sides timed: newer edit wins.
  if (lt !== undefined && ct !== undefined && lt !== ct) {
    return lt > ct
      ? { text: localText, from: "local", conflict: cloudText }
      : { text: cloudText, from: "cloud", conflict: localText };
  }

  const base = localSync?.base ?? null;
  if (base) {
    const localChanged = localSync!.pending && !sameText(base[key], localText);
    const cloudChanged =
      localSync!.baseRev !== null && cloudSync !== null
        ? cloudSync.rev !== localSync!.baseRev &&
          (cloudSync.prev ? !sameText(cloudSync.prev[key], cloudText) : true)
        : !sameText(base[key], cloudText);
    if (localChanged && !cloudChanged) return { text: localText, from: "local" };
    if (!localChanged && cloudChanged) return { text: cloudText, from: "cloud" };
    if (!localChanged && !cloudChanged) {
      // Neither side edited it since they agreed, yet they differ: trust the cloud copy.
      return { text: cloudText, from: "cloud" };
    }
    // Both changed it. Newer timed edit wins; otherwise keep the cloud and preserve local.
    if (lt !== undefined && (ct === undefined || lt > ct)) {
      return { text: localText, from: "local", conflict: cloudText };
    }
    return { text: cloudText, from: "cloud", conflict: localText };
  }

  // Legacy data without sync metadata.
  if (lt !== undefined && ct === undefined) {
    // Edited on this device after the update; the cloud copy has no edit time.
    return { text: localText, from: "local", conflict: cloudText || undefined };
  }
  if (cloudText.trim()) {
    return {
      text: cloudText,
      from: "cloud",
      conflict: localText.trim() ? localText : undefined,
    };
  }
  // Cloud field is blank and nothing shows the local copy is newer: keep the clear.
  return { text: "", from: "cloud", conflict: localText.trim() ? localText : undefined };
}

export function mergeNarrativeOnLoad(args: {
  cloud: Record<string, unknown> | null | undefined;
  local: Record<string, unknown> | null | undefined;
  backup: Record<string, unknown> | null | undefined;
  cloudSync: CloudNarrativeSync | null;
  localSync: LocalNarrativeSync | null;
  keys: string[];
}): {
  narrative: Record<string, string>;
  fields: FieldTimes;
  conflicts: NarrativeConflict[];
  pushLocal: boolean;
} {
  const { cloud, local, backup, cloudSync, localSync, keys } = args;
  const narrative: Record<string, string> = {};
  const fields: FieldTimes = { ...(cloudSync?.fields ?? {}) };
  const conflicts: NarrativeConflict[] = [];
  let pushLocal = false;
  const now = Date.now();
  for (const key of keys) {
    const cloudHas = !!cloud && typeof cloud === "object" && typeof cloud[key] === "string";
    const localHas = !!local && typeof local === "object" && typeof local[key] === "string";
    const r = chooseOnLoad(
      key,
      cloudHas,
      str(cloud?.[key]),
      localHas,
      str(local?.[key]),
      str(backup?.[key]),
      cloudSync,
      localSync,
    );
    narrative[key] = r.text;
    if (r.from === "local") {
      const lt = localSync?.fields[key];
      if (lt !== undefined) fields[key] = lt;
      if (cloudHas && r.text !== str(cloud?.[key])) pushLocal = true;
      if (!cloudHas && r.text.trim()) pushLocal = true;
    } else if (cloudSync?.fields[key] !== undefined) {
      fields[key] = cloudSync.fields[key]!;
    }
    if (r.conflict !== undefined && r.conflict !== r.text) {
      conflicts.push({ key, text: r.conflict, at: now, keptFrom: r.from });
    }
  }
  return { narrative, fields, conflicts, pushLocal };
}

/**
 * Merge an incoming save into the stored cloud extras' narrative.
 * base is the narrative the saving device last loaded or saved.
 */
export function mergeNarrativeOnSave(args: {
  stored: Record<string, unknown> | null | undefined;
  incoming: Record<string, unknown>;
  storedSync: CloudNarrativeSync | null;
  incomingSync: { fields?: FieldTimes | undefined; baseRev?: number | null | undefined; base?: Record<string, string> | null | undefined } | null;
}): {
  narrative: Record<string, string>;
  fields: FieldTimes;
  conflicts: NarrativeConflict[];
  keptStored: boolean;
} {
  const { stored, incoming, storedSync, incomingSync } = args;
  const narrative: Record<string, string> = {};
  for (const [k, v] of Object.entries(incoming)) if (typeof v === "string") narrative[k] = v;
  const fields: FieldTimes = { ...(storedSync?.fields ?? {}) };
  const conflicts: NarrativeConflict[] = [];
  let keptStored = false;
  if (!stored || typeof stored !== "object") {
    Object.assign(fields, incomingSync?.fields ?? {});
    return { narrative, fields, conflicts, keptStored };
  }
  const base = incomingSync?.base ?? null;
  const now = Date.now();
  const keys = new Set([...Object.keys(stored), ...Object.keys(narrative)]);
  for (const key of keys) {
    const s = str(stored[key]);
    const hasIncoming = typeof incoming[key] === "string";
    const i = hasIncoming ? (incoming[key] as string) : s;
    const it = incomingSync?.fields?.[key];
    const st = storedSync?.fields[key];
    if (!hasIncoming) {
      narrative[key] = s;
      continue;
    }
    if (s === i) {
      if (it !== undefined && (st === undefined || it > st)) fields[key] = it;
      continue;
    }
    let takeIncoming: boolean;
    let conflict = false;
    if (base) {
      const incomingChanged = !sameText(base[key], i);
      const storedChanged = !sameText(base[key], s);
      if (incomingChanged && !storedChanged) takeIncoming = true;
      else if (!incomingChanged && storedChanged) takeIncoming = false;
      else if (!incomingChanged && !storedChanged) takeIncoming = false;
      else {
        conflict = true;
        takeIncoming = it !== undefined && (st === undefined || it >= st);
      }
    } else if (it !== undefined && st !== undefined) {
      takeIncoming = it >= st;
      conflict = true;
    } else if (it !== undefined) {
      takeIncoming = true;
    } else if (st !== undefined) {
      // Stored text was edited with timing; the incoming copy has none, so it is older.
      takeIncoming = false;
      conflict = true;
    } else {
      // Legacy on both sides: keep existing behaviour (the save is written).
      takeIncoming = true;
    }
    if (takeIncoming) {
      narrative[key] = i;
      if (it !== undefined) fields[key] = it;
      if (conflict) {
        keptStored = true;
        conflicts.push({ key, text: s, at: now, keptFrom: "local" });
      }
    } else {
      narrative[key] = s;
      // Stored text replaced what this save sent, so tell the user.
      keptStored = true;
      conflicts.push({ key, text: i, at: now, keptFrom: "cloud" });
    }
  }
  return { narrative, fields, conflicts, keptStored };
}
