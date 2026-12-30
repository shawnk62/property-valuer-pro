import { useCallback, useEffect, useRef, useState } from "react";
import { inspectionStore, type ReportExtras } from "@/lib/inspection/storage";
import { applyRelativityToSales } from "@/lib/report/salesRelativity";
import { syncSalesYields } from "@/lib/report/reportGenerators";
import { isAppliedSignature } from "@/components/SignaturePad";
import type {
  ComparableSale,
  FieldValue,
  ReportDraft,
  ReportMeta,
  ReportNarrative,
  ReportPhoto,
} from "@/lib/report/types";
import { resolveValuerProfile } from "@/lib/report/valuerProfiles";
import { objectUrlFromPhotoBlob } from "@/lib/report/photo-idb";
import { toast } from "sonner";
import {
  keepNarrativeConflicts,
  loadLocalSync,
  mergeNarrativeOnLoad,
  readCloudSync,
  saveLocalSync,
  stampChangedFields,
  type FieldTimes,
  type LocalNarrativeSync,
} from "@/lib/report/narrativeSync";
import { flushPendingText } from "@/lib/report/pendingText";

/**
 * Report draft: subject values from Supabase inspection;
 * extras (narrative / photos / sales / meta) synced to inspections.report_extras
 * so desktop and iPad share the same draft. localStorage is a cache only.
 */
const storageKey = (id: string) => `report-draft:${id}`;
const narrativeBackupKey = (id: string) => `report-narrative-backup:${id}`;

function rememberNarrative(inspectionId: string, narrative: ReportNarrative) {
  if (typeof window === "undefined") return;
  try {
    const next: Partial<ReportNarrative> = {};
    (Object.keys(narrative) as (keyof ReportNarrative)[]).forEach((key) => {
      const value = narrative[key];
      if (typeof value === "string") next[key] = value;
    });
    window.localStorage.setItem(narrativeBackupKey(inspectionId), JSON.stringify(next));
  } catch {
    /* private mode or quota */
  }
}

function loadNarrativeBackup(inspectionId: string): Partial<ReportNarrative> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(narrativeBackupKey(inspectionId));
    return raw ? (JSON.parse(raw) as Partial<ReportNarrative>) : null;
  } catch {
    return null;
  }
}

function emptyNarrative(): ReportNarrative {
  return {
    instructions: "",
    brief: "",
    executiveSummary: "",
    location: "",
    neighbourhood: "",
    sitePhysical: "",
    siteIdentification: "",
    legalAccess: "",
    physicalAccess: "",
    servicesAmenities: "",
    improvements: "",
    accommodation: "",
    conditionImprovements: "",
    highestBestUse: "",
    remarks: "",
    individualCommentary: "",
    assignmentReflection: "",
    riskAnalysis: "",
    valuationApproach: "",
    envIntro: "",
    acidSulphate: "",
    floodAssessment: "",
    noiseNuisances: "",
    amenities: "",
    popularDestinations: "",
    marketAustralia: "",
    marketState: "",
    marketRegion: "",
    marketLocality: "",
    salesAnalysis: "",
    salesComments: "",
    valueReconciliation: "",
    finalValueReason: "",
    valuationResult: "",
    valuationReliance: "",
    marketReconciliation: "",
    incomeReconciliation: "",
    costReconciliation: "",
    disclaimer: "",
    assumptions: "",
    occupancyOutgoings: "",
    swotAnalysis: "",
    leaseEvidence: "",
    capitalisationApproach: "",
    dcfApproach: "",
    costApproach: "",
    references: "",
    titleSearchNarrative: "",
    encumbrancesSummary: "",
    zoningPurpose: "",
    titleNotices: "",
  };
}

function normalizeNarrative(raw: Partial<ReportNarrative> | null | undefined): ReportNarrative {
  const base = emptyNarrative();
  if (!raw || typeof raw !== "object") return base;
  return {
    instructions: typeof raw.instructions === "string" ? raw.instructions : "",
    brief: typeof raw.brief === "string" ? raw.brief : "",
    executiveSummary: typeof raw.executiveSummary === "string" ? raw.executiveSummary : "",
    ...(() => {
      const location = typeof raw.location === "string" ? raw.location : "";
      const neighbourhood = typeof raw.neighbourhood === "string" ? raw.neighbourhood : "";
      if (neighbourhood.trim() || !location.includes("\n\n")) {
        return { location, neighbourhood };
      }
      const parts = location.split(/\n\n+/).map((s) => s.trim()).filter(Boolean);
      const first = parts[0] ?? "";
      if (parts.length < 2 || !/approximately\s+\d| km |located at|located in/i.test(first)) {
        return { location, neighbourhood };
      }
      return { location: first, neighbourhood: parts.slice(1).join("\n\n") };
    })(),
    sitePhysical: typeof raw.sitePhysical === "string" ? raw.sitePhysical : "",
    siteIdentification:
      typeof raw.siteIdentification === "string" ? raw.siteIdentification : "",
    legalAccess: typeof raw.legalAccess === "string" ? raw.legalAccess : "",
    physicalAccess: typeof raw.physicalAccess === "string" ? raw.physicalAccess : "",
    servicesAmenities:
      typeof raw.servicesAmenities === "string" ? raw.servicesAmenities : "",
    improvements: typeof raw.improvements === "string" ? raw.improvements : "",
    accommodation: typeof raw.accommodation === "string" ? raw.accommodation : "",
    conditionImprovements:
      typeof raw.conditionImprovements === "string" ? raw.conditionImprovements : "",
    highestBestUse: typeof raw.highestBestUse === "string" ? raw.highestBestUse : "",
    remarks: typeof raw.remarks === "string" ? raw.remarks : "",
    individualCommentary:
      typeof raw.individualCommentary === "string" ? raw.individualCommentary : "",
    assignmentReflection:
      typeof raw.assignmentReflection === "string" ? raw.assignmentReflection : "",
    riskAnalysis: typeof raw.riskAnalysis === "string" ? raw.riskAnalysis : "",
    valuationApproach: typeof raw.valuationApproach === "string" ? raw.valuationApproach : "",
    envIntro: typeof raw.envIntro === "string" ? raw.envIntro : "",
    acidSulphate: typeof raw.acidSulphate === "string" ? raw.acidSulphate : "",
    floodAssessment: typeof raw.floodAssessment === "string" ? raw.floodAssessment : "",
    noiseNuisances: typeof raw.noiseNuisances === "string" ? raw.noiseNuisances : "",
    amenities: typeof raw.amenities === "string" ? raw.amenities : "",
    popularDestinations: typeof raw.popularDestinations === "string" ? raw.popularDestinations : "",
    marketAustralia: typeof raw.marketAustralia === "string" ? raw.marketAustralia : "",
    marketState: typeof raw.marketState === "string" ? raw.marketState : "",
    marketRegion: typeof raw.marketRegion === "string" ? raw.marketRegion : "",
    marketLocality: typeof raw.marketLocality === "string" ? raw.marketLocality : "",
    salesAnalysis: typeof raw.salesAnalysis === "string" ? raw.salesAnalysis : "",
    salesComments: typeof raw.salesComments === "string" ? raw.salesComments : "",
    valueReconciliation:
      typeof raw.valueReconciliation === "string" ? raw.valueReconciliation : "",
    finalValueReason: typeof raw.finalValueReason === "string" ? raw.finalValueReason : "",
    valuationResult: typeof raw.valuationResult === "string" ? raw.valuationResult : "",
    valuationReliance: typeof raw.valuationReliance === "string" ? raw.valuationReliance : "",
    marketReconciliation: typeof raw.marketReconciliation === "string" ? raw.marketReconciliation : "",
    incomeReconciliation: typeof raw.incomeReconciliation === "string" ? raw.incomeReconciliation : "",
    costReconciliation: typeof raw.costReconciliation === "string" ? raw.costReconciliation : "",
    disclaimer: typeof raw.disclaimer === "string" ? raw.disclaimer : "",
    assumptions: typeof raw.assumptions === "string" ? raw.assumptions : "",
    occupancyOutgoings: typeof raw.occupancyOutgoings === "string" ? raw.occupancyOutgoings : "",
    swotAnalysis: typeof raw.swotAnalysis === "string" ? raw.swotAnalysis : "",
    leaseEvidence: typeof raw.leaseEvidence === "string" ? raw.leaseEvidence : "",
    capitalisationApproach: typeof raw.capitalisationApproach === "string" ? raw.capitalisationApproach : "",
    dcfApproach: typeof raw.dcfApproach === "string" ? raw.dcfApproach : "",
    costApproach: typeof raw.costApproach === "string" ? raw.costApproach : "",
    references: typeof raw.references === "string" ? raw.references : "",
    titleSearchNarrative:
      typeof raw.titleSearchNarrative === "string" ? raw.titleSearchNarrative : "",
    encumbrancesSummary:
      typeof raw.encumbrancesSummary === "string" ? raw.encumbrancesSummary : "",
    zoningPurpose: typeof raw.zoningPurpose === "string" ? raw.zoningPurpose : "",
    titleNotices: typeof raw.titleNotices === "string" ? raw.titleNotices : "",
  };
}

function emptyMeta(values: Record<string, FieldValue>): ReportMeta {
  const inspDate = typeof values.insp_date === "string" ? values.insp_date : "";
  const assignment =
    typeof values.prop_assignment === "string" ? values.prop_assignment : "";
  const profile = resolveValuerProfile(assignment);
  const valuerFromForm =
    typeof values.insp_valuer === "string" ? values.insp_valuer.trim() : "";
  const firmFromForm =
    typeof values.insp_firm === "string" ? values.insp_firm.trim() : "";
  const valuer =
    valuerFromForm ||
    (profile.id === "phil" || profile.id === "murray" ? profile.displayName : "");
  const firm =
    firmFromForm ||
    (profile.id === "phil" || profile.id === "murray"
      ? profile.firm
      : "PETERSON PROPERTY VALUATIONS PTY LTD");
  return {
    valueAmount: "",
    valueDate: inspDate,
    inspectionDate: inspDate,
    valuerName: valuer,
    firmName: firm,
    glaRatePerM2: "",
    siteRatePerM2: "",
  };
}

function createEmptyDraft(
  inspectionId: string,
  values: Record<string, FieldValue> = {},
): ReportDraft {
  return {
    inspectionId,
    values,
    narrative: emptyNarrative(),
    photos: [],
    sales: [],
    reportMeta: emptyMeta(values),
  };
}

function isHttpUrl(url: string | undefined): boolean {
  return !!url && /^https?:\/\//i.test(url);
}

function isDurablePhotoUrl(url: string | undefined): boolean {
  if (!url) return false;
  return isHttpUrl(url) || url.startsWith("data:image/");
}

/** Cloud payload: only HTTPS media (data: is device-local and too large for JSON rows / mobile). */
function toCloudExtras(draft: ReportDraft): ReportExtras {
  const sales = (draft.sales ?? []).map((s) => {
    const next = { ...s };
    if (next.photoUrl && !isHttpUrl(next.photoUrl)) {
      // Keep photo on-device only; do not push multi-MB data URLs through report_extras
      const { photoUrl: _drop, ...rest } = next;
      return rest;
    }
    return next;
  });
  const reportMeta = { ...draft.reportMeta };
  if (reportMeta.salesMapUrl && !isHttpUrl(reportMeta.salesMapUrl)) {
    delete reportMeta.salesMapUrl;
  }
  const stripCompPhotos = <T extends { photoUrl?: string }>(rows: T[] | undefined): T[] | undefined =>
    rows?.map((row) => (row.photoUrl && !isHttpUrl(row.photoUrl) ? { ...row, photoUrl: undefined } : row));
  if (reportMeta.ciLeaseComps) reportMeta.ciLeaseComps = stripCompPhotos(reportMeta.ciLeaseComps);
  if (reportMeta.ciLandSales) reportMeta.ciLandSales = stripCompPhotos(reportMeta.ciLandSales);
  return {
    narrative: draft.narrative,
    sales,
    reportMeta,
    photos: draft.photos
      .filter((p) => isHttpUrl(p.url))
      .map((p) => ({
        id: p.id,
        slot: p.slot,
        caption: p.caption,
        url: p.url,
        storagePath: p.storagePath,
        ...(p.capturedAt ? { capturedAt: p.capturedAt } : {}),
        ...(p.kind ? { kind: p.kind } : {}),
        ...(p.annexGroup ? { annexGroup: p.annexGroup } : {}),
        ...(p.annexTitle ? { annexTitle: p.annexTitle } : {}),
        ...(p.omitFromReport ? { omitFromReport: true } : {}),
        ...(p.insertAfter ? { insertAfter: p.insertAfter } : {}),
        ...(p.localBlobKey ? { localBlobKey: p.localBlobKey } : {}),
      })),
  };
}

function photosFromCloud(extras: ReportExtras | null | undefined): ReportPhoto[] {
  if (!extras?.photos || !Array.isArray(extras.photos)) return [];
  return extras.photos
    .filter((p) => p && isHttpUrl(p.url))
    .map((p) => ({
      id: p.id,
      slot: (p.slot as ReportPhoto["slot"]) ?? null,
      caption: p.caption ?? "",
      url: p.url,
      storagePath: p.storagePath,
      ...((p as { capturedAt?: string }).capturedAt
        ? { capturedAt: String((p as { capturedAt?: string }).capturedAt) }
        : {}),
      ...((() => {
        const kind = (p as { kind?: string }).kind;
        if (
          kind === "map" ||
          kind === "photo" ||
          kind === "title" ||
          kind === "survey" ||
          kind === "cadastral" ||
          kind === "annex"
        ) {
          return { kind: kind as ReportPhoto["kind"] };
        }
        const cap = String(p.caption ?? "");
        if (/^certificate of title/i.test(cap)) return { kind: "title" as const };
        if (/^cadastral plan/i.test(cap)) return { kind: "cadastral" as const };
        if (/^survey plan/i.test(cap)) return { kind: "survey" as const };
        if (/^appendix document/i.test(cap)) return { kind: "annex" as const };
        return {};
      })()),
      ...((p as { annexGroup?: string }).annexGroup
        ? { annexGroup: String((p as { annexGroup?: string }).annexGroup) }
        : {}),
      ...((p as { annexTitle?: string }).annexTitle
        ? { annexTitle: String((p as { annexTitle?: string }).annexTitle) }
        : {}),
      ...((p as { omitFromReport?: boolean }).omitFromReport
        ? { omitFromReport: true }
        : {}),
      ...((p as { insertAfter?: string }).insertAfter
        ? { insertAfter: String((p as { insertAfter?: string }).insertAfter) as ReportPhoto["insertAfter"] }
        : {}),
      ...((p as { localBlobKey?: string }).localBlobKey
        ? { localBlobKey: String((p as { localBlobKey?: string }).localBlobKey) }
        : {}),
    }));
}

async function hydrateLocalBlobs(draft: ReportDraft): Promise<ReportDraft> {
  const photos = await Promise.all(
    draft.photos.map(async (p) => {
      if (isDurablePhotoUrl(p.url)) return p;
      if (!p.localBlobKey) return p;
      const url = await objectUrlFromPhotoBlob(p.localBlobKey);
      return url ? { ...p, url } : p;
    }),
  );
  const sales = await Promise.all(
    (draft.sales ?? []).map(async (s) => {
      if (isDurablePhotoUrl(s.photoUrl)) return s;
      if (!s.photoLocalKey) return s;
      const url = await objectUrlFromPhotoBlob(s.photoLocalKey);
      return url ? { ...s, photoUrl: url } : s;
    }),
  );
  return { ...draft, photos, sales };
}

function loadLocalExtras(inspectionId: string): Partial<ReportDraft> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(inspectionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReportDraft;
    const photos = Array.isArray(parsed.photos)
      ? parsed.photos.filter((p) => isDurablePhotoUrl(p?.url) || Boolean(p?.localBlobKey))
      : [];
    return {
      narrative: parsed.narrative,
      sales: parsed.sales,
      reportMeta: parsed.reportMeta,
      photos,
    };
  } catch {
    return null;
  }
}

function writeLocalCache(draft: ReportDraft) {
  if (typeof window === "undefined") return;
  try {
    const toStore: ReportDraft = {
      ...draft,
      photos: draft.photos.map((p) => ({
        ...p,
        url: isHttpUrl(p.url) ? p.url : "",
      })),
      sales: (draft.sales ?? []).map((s) => ({
        ...s,
        photoUrl: isHttpUrl(s.photoUrl) ? s.photoUrl : undefined,
      })),
      reportMeta: {
        ...draft.reportMeta,
        salesMapUrl: isHttpUrl(draft.reportMeta.salesMapUrl)
          ? draft.reportMeta.salesMapUrl
          : undefined,
        ciLeaseComps: draft.reportMeta.ciLeaseComps?.map((c) =>
          c.photoUrl && !isHttpUrl(c.photoUrl) ? { ...c, photoUrl: undefined } : c,
        ),
        ciLandSales: draft.reportMeta.ciLandSales?.map((s) =>
          s.photoUrl && !isHttpUrl(s.photoUrl) ? { ...s, photoUrl: undefined } : s,
        ),
      },
    };
    window.localStorage.setItem(storageKey(draft.inspectionId), JSON.stringify(toStore));
  } catch {
    // quota / private mode
  }
}

/** Prefer HTTPS over data: for the same slot/id so cloud wins across devices. */
function mergePhotos(cloud: ReportPhoto[], local: ReportPhoto[]): ReportPhoto[] {
  const byKey = new Map<string, ReportPhoto>();
  const keyOf = (p: ReportPhoto) => (p.slot ? `slot:${p.slot}` : `id:${p.id}`);

  for (const p of local) byKey.set(keyOf(p), p);
  for (const p of cloud) {
    const k = keyOf(p);
    const existing = byKey.get(k);
    if (!existing || isHttpUrl(p.url)) byKey.set(k, p);
  }
  return Array.from(byKey.values());
}

export function useReportDraft(
  inspectionId: string,
  opts?: { readOnly?: boolean },
) {
  const readOnly = Boolean(opts?.readOnly);
  const [draft, setDraft] = useState<ReportDraft>(() => createEmptyDraft(inspectionId));
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const hydrated = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingInitialSyncRef = useRef<ReportDraft | null>(null);
  const draftRef = useRef(draft);
  const syncRef = useRef<LocalNarrativeSync>({
    fields: {},
    baseRev: null,
    base: null,
    pending: false,
  });
  const lastNarrativeRef = useRef<Record<string, string> | null>(null);
  const lastSalesRef = useRef<string | null>(null);
  // Do not assign draftRef.current = draft here. A render can still hold the
  // previous state and would wipe a comment just written to the ref. Setters
  // and hydration own the ref; Save reads it.

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setLoadError(null);
    hydrated.current = false;

    (async () => {
      try {
        const record = await inspectionStore.get(inspectionId);
        if (cancelled) return;
        if (!record) {
          setLoadError("Inspection not found");
          setDraft(createEmptyDraft(inspectionId));
          setLoaded(true);
          return;
        }

        const values = (record.values ?? {}) as Record<string, FieldValue>;
        const base = createEmptyDraft(inspectionId, values);
        const local = loadLocalExtras(inspectionId);

        let cloud: ReportExtras | null = null;
        try {
          cloud = await inspectionStore.getReportExtras(inspectionId);
        } catch {
          cloud = null;
        }

        const cloudPhotos = photosFromCloud(cloud);
        const localPhotos = local?.photos ?? [];
        const photos = mergePhotos(cloudPhotos, localPhotos);

        // Per-key merge: the newer edit wins, judged by per-field edit times.
        // Text that loses a real conflict is kept in the conflict store.
        const cloudSync = readCloudSync(cloud);
        const localSync = loadLocalSync(inspectionId);
        const mergedNarrative = mergeNarrativeOnLoad({
          cloud: cloud?.narrative as Record<string, unknown> | undefined,
          local: local?.narrative as Record<string, unknown> | undefined,
          backup: loadNarrativeBackup(inspectionId) as Record<string, unknown> | null,
          cloudSync,
          localSync,
          keys: Object.keys(emptyNarrative()),
        });
        const narrative: ReportNarrative = normalizeNarrative(
          mergedNarrative.narrative as Partial<ReportNarrative>,
        );
        rememberNarrative(inspectionId, narrative);
        keepNarrativeConflicts(inspectionId, mergedNarrative.conflicts);
        if (mergedNarrative.conflicts.length > 0 && !readOnly) {
          toast.message(
            "Some report text was edited in two places. The newer version is shown, and the other version was kept on this device.",
          );
        }
        const loadedFields: FieldTimes = mergedNarrative.fields;

        const storedMeta =
          (cloud?.reportMeta as ReportMeta | undefined) ||
          local?.reportMeta ||
          undefined;
        // emptyMeta supplies Phil/Murray defaults; stored empty strings must not wipe them
        const defaults = emptyMeta(values);
        const reportMeta: ReportMeta = {
          ...defaults,
          ...(storedMeta || {}),
          valuerName:
            (storedMeta?.valuerName || "").trim() ||
            defaults.valuerName ||
            "",
          firmName:
            (storedMeta?.firmName || "").trim() ||
            defaults.firmName ||
            "",
        };

        const cloudSales = Array.isArray(cloud?.sales) ? (cloud!.sales as ComparableSale[]) : null;
        const localSales = Array.isArray(local?.sales) ? (local!.sales as ComparableSale[]) : null;
        let sales: ComparableSale[] = [];
        if (cloudSales && cloudSales.length > 0 && localSales && localSales.length > 0) {
          const localById = new Map(localSales.map((s) => [s.id, s]));
          const used = new Set<string>();
          for (const c of cloudSales) {
            const l = localById.get(c.id);
            if (l) used.add(l.id);
            sales.push(
              l
                ? {
                    ...l,
                    ...c,
                    photoUrl: isHttpUrl(c.photoUrl) ? c.photoUrl : l.photoUrl || c.photoUrl,
                    photoLocalKey: c.photoLocalKey || l.photoLocalKey,
                    photoStoragePath: c.photoStoragePath || l.photoStoragePath,
                    narrativeManual: c.narrativeManual ?? l.narrativeManual,
                    narrative: (c.narrative && c.narrative.trim()) || l.narrative || "",
                  }
                : c,
            );
          }
          // Local-only sales are kept only when this device has unsynced sales edits;
          // otherwise they were deleted elsewhere and must not reappear.
          if (!localSync || localSync.salesPending) {
            for (const l of localSales) {
              if (!used.has(l.id)) sales.push(l);
            }
          }
        } else if (cloud && Array.isArray(cloud.sales)) {
          // The cloud holds a sales list, even an empty one after a deliberate delete-all.
          // Use it unless this device has newer sales edits that have not reached the cloud.
          if (!cloudSales?.length) {
            sales =
              localSales?.length && (!localSync || localSync.salesPending) ? localSales : [];
          } else {
            sales = localSync?.salesPending && localSales ? localSales : cloudSales;
          }
        } else {
          sales = cloudSales?.length ? cloudSales : localSales || [];
        }

        // Ensure form values also carry Phil/Murray identity when still blank
        const profile = resolveValuerProfile(
          typeof values.prop_assignment === "string" ? values.prop_assignment : "",
        );
        let nextValues = values;
        if (profile.id === "phil" || profile.id === "murray") {
          const patch: Record<string, FieldValue> = {};
          if (!(typeof values.insp_valuer === "string" && values.insp_valuer.trim())) {
            patch.insp_valuer = profile.displayName;
          }
          if (!(typeof values.insp_firm === "string" && values.insp_firm.trim())) {
            patch.insp_firm = profile.firm;
          }
          if (!(typeof values.sign_member === "string" && values.sign_member.trim())) {
            patch.sign_member = profile.membershipLine;
          }
          if (Object.keys(patch).length) {
            nextValues = { ...values, ...patch };
            // Persist identity onto the inspection so future opens stay filled
            void inspectionStore
              .save(inspectionId, nextValues as import("@/lib/inspection/types").InspectionValues)
              .catch(() => {});
          }
        }

        const primarySigned = isAppliedSignature(nextValues["sign_sig"]);
        const coValuers = (reportMeta.valuers ?? []).filter((row) => row.include !== false && (row.name || row.signature));
        const reportSigned = primarySigned && (coValuers.length === 0 || coValuers.every((row) => isAppliedSignature(row.signature)));
        const syncedOnLoad =
          !readOnly && !reportSigned
            ? syncSalesYields(sales, reportMeta.ciLeaseComps, { preserveLegacyManual: true })
            : { sales, changed: false };

        const next: ReportDraft = {
          ...base,
          values: nextValues,
          narrative,
          photos,
          sales: syncedOnLoad.sales,
          reportMeta: {
            ...reportMeta,
            valuerName: reportMeta.valuerName || profile.displayName || "",
            firmName: reportMeta.firmName || profile.firm || "",
          },
        };
        const hydratedDraft = await hydrateLocalBlobs(next);
        if (cancelled) return;
        setDraft(hydratedDraft);
        draftRef.current = hydratedDraft;
        writeLocalCache(hydratedDraft);
        rememberNarrative(inspectionId, hydratedDraft.narrative);
        setLoaded(true);
        hydrated.current = true;
        setDirty(false);
        lastNarrativeRef.current = { ...hydratedDraft.narrative };
        lastSalesRef.current = JSON.stringify(hydratedDraft.sales ?? []);
        const cloudRev = cloudSync?.rev ?? null;
        syncRef.current = {
          fields: loadedFields,
          baseRev: cloudRev,
          base: cloud?.narrative
            ? { ...(cloud.narrative as Record<string, string>) }
            : null,
          pending: mergedNarrative.pushLocal,
          salesAt: localSync?.salesAt ?? cloudSync?.salesRev,
          salesPending: localSync?.salesPending === true,
        };
        saveLocalSync(inspectionId, syncRef.current);
        if (syncedOnLoad.changed || (mergedNarrative.pushLocal && !readOnly)) {
          pendingInitialSyncRef.current = hydratedDraft;
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load inspection");
        setLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [inspectionId]);

  /** Record edit times for narrative fields (and sales) changed since the last write. */
  const noteLocalEdits = useCallback((d: ReportDraft) => {
    const now = Date.now();
    const sync = syncRef.current;
    let next = sync;
    if (lastNarrativeRef.current) {
      const stamped = stampChangedFields(
        lastNarrativeRef.current,
        d.narrative as unknown as Record<string, unknown>,
        sync.fields,
        now,
      );
      if (stamped.changed.length > 0) next = { ...next, fields: stamped.times, pending: true };
    }
    lastNarrativeRef.current = { ...d.narrative };
    const salesJson = JSON.stringify(d.sales ?? []);
    if (lastSalesRef.current !== null && salesJson !== lastSalesRef.current) {
      next = { ...next, salesAt: now, salesPending: true };
    }
    lastSalesRef.current = salesJson;
    if (next !== sync) {
      syncRef.current = next;
      saveLocalSync(d.inspectionId, next);
    }
  }, []);

  const persistCloud = useCallback(async (d: ReportDraft) => {
    if (!d || !d.inspectionId) return;
    noteLocalEdits(d);
    writeLocalCache(d);
    rememberNarrative(d.inspectionId, d.narrative);
    if (readOnly || !hydrated.current) {
      setDirty(true);
      return;
    }
    try {
      const payload = toCloudExtras(d);
      const sent = syncRef.current;
      const result = await inspectionStore.saveReportExtras(d.inspectionId, payload, {
        fields: sent.fields,
        baseRev: sent.baseRev,
        base: sent.base,
        ...(sent.salesAt !== undefined ? { salesAt: sent.salesAt } : {}),
        salesPending: sent.salesPending === true,
      });
      if (result) {
        const savedNarrative = (result.extras.narrative ?? {}) as Record<string, string>;
        const editedDuringSave = syncRef.current !== sent && syncRef.current.pending;
        syncRef.current = {
          ...syncRef.current,
          fields: { ...(result.extras.narrativeSync?.fields ?? sent.fields) },
          baseRev: result.rev,
          base: { ...savedNarrative },
          pending: editedDuringSave ? syncRef.current.pending : false,
          salesAt: result.extras.narrativeSync?.salesRev ?? sent.salesAt,
          salesPending: syncRef.current.salesPending === true && syncRef.current !== sent,
        };
        saveLocalSync(d.inspectionId, syncRef.current);
        if (result.conflicts.length > 0) {
          keepNarrativeConflicts(d.inspectionId, result.conflicts);
        }
        // Adopt newer cloud text for fields this save did not win, unless typed since.
        const current = draftRef.current;
        if (current.inspectionId === d.inspectionId && !editedDuringSave) {
          const patch: Partial<ReportNarrative> = {};
          for (const key of Object.keys(current.narrative) as (keyof ReportNarrative)[]) {
            const saved = savedNarrative[key];
            if (typeof saved === "string" && saved !== current.narrative[key]) patch[key] = saved;
          }
          if (Object.keys(patch).length > 0) {
            const next = { ...current, narrative: { ...current.narrative, ...patch } };
            draftRef.current = next;
            lastNarrativeRef.current = { ...next.narrative };
            setDraft(next);
            writeLocalCache(next);
            rememberNarrative(d.inspectionId, next.narrative);
          }
        }
        if (result.keptStored && result.conflicts.length > 0) {
          toast.message(
            "Newer report text saved elsewhere was kept. The version from this save was kept on this device.",
          );
        }
      }
      setSavedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
      setDirty(false);
    } catch (err: unknown) {
      console.error("report_extras save failed", err);
      throw err;
    }
  }, [readOnly, noteLocalEdits]);

  const scheduleCloudSave = useCallback(
    (d: ReportDraft) => {
      noteLocalEdits(d);
      writeLocalCache(d);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void persistCloud(d).catch(() => {
          /* leave dirty — online handler will retry */
        });
      }, 900);
    },
    [persistCloud, noteLocalEdits],
  );

  useEffect(() => {
    if (!loaded || !pendingInitialSyncRef.current) return;
    const toSave = pendingInitialSyncRef.current;
    pendingInitialSyncRef.current = null;
    scheduleCloudSave(toSave);
  }, [loaded, scheduleCloudSave]);

  // iPad / hotspot: flush when backgrounded or when connectivity returns
  useEffect(() => {
    const flush = () => {
      // Commit text still held in a typing buffer before writing the draft.
      flushPendingText();
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      if (!hydrated.current) return;
      const d = draftRef.current;
      writeLocalCache(d);
      void persistCloud(d).catch(() => {
        /* leave dirty */
      });
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", flush);
      // Leaving the report screen: keep any buffered typing.
      flush();
    };
  }, [persistCloud]);

  const update = useCallback(
    (patch: Partial<ReportDraft>) => {
      const next = { ...draftRef.current, ...patch };
      draftRef.current = next;
      setDraft(next);
      scheduleCloudSave(next);
      setDirty(true);
    },
    [scheduleCloudSave],
  );

  const setValue = useCallback(
    (name: string, value: FieldValue) => {
      const prev = draftRef.current;
      {
        let values = { ...prev.values, [name]: value };
        let reportMeta = prev.reportMeta;
        // Report type Phil/Murray → fill Valuer + Firm (and membership) when chosen
        if (name === "prop_assignment" && typeof value === "string") {
          const profile = resolveValuerProfile(value);
          if (profile.id === "phil" || profile.id === "murray") {
            values = {
              ...values,
              insp_valuer: profile.displayName,
              insp_firm: profile.firm,
              sign_member: profile.membershipLine,
            };
            reportMeta = {
              ...reportMeta,
              valuerName: profile.displayName,
              firmName: profile.firm,
            };
          }
        }
        const next = { ...prev, values, reportMeta };
        draftRef.current = next;
        setDraft(next);
        scheduleCloudSave(next);
      }
      setDirty(true);
      // Signature lives on the inspection form — persist form_values so lock
      // state is shared between form and report across devices.
      if (name.startsWith("risk_")) {
        void (async () => {
          try {
            const rec = await inspectionStore.get(inspectionId);
            const base = rec?.values ?? {};
            await inspectionStore.save(inspectionId, {
              ...base,
              [name]: typeof value === "string" ? value : String(value ?? ""),
            });
          } catch (err) {
            console.error("risk rating form save failed", err);
          }
        })();
      }
      if (name === "sign_sig") {
        void (async () => {
          try {
            const rec = await inspectionStore.get(inspectionId);
            const base = rec?.values ?? {};
            await inspectionStore.save(inspectionId, {
              ...base,
              sign_sig: typeof value === "string" ? value : "",
            });
          } catch (err) {
            console.error("sign_sig form save failed", err);
          }
        })();
      }
      // Persist Phil/Murray identity onto the inspection form values
      if (name === "prop_assignment" && typeof value === "string") {
        const profile = resolveValuerProfile(value);
        if (profile.id === "phil" || profile.id === "murray") {
          void (async () => {
            try {
              const rec = await inspectionStore.get(inspectionId);
              const base = rec?.values ?? {};
              await inspectionStore.save(inspectionId, {
                ...base,
                prop_assignment: value,
                insp_valuer: profile.displayName,
                insp_firm: profile.firm,
                sign_member: profile.membershipLine,
              });
            } catch (err) {
              console.error("valuer identity form save failed", err);
            }
          })();
        }
      }
    },
    [scheduleCloudSave, inspectionId],
  );

  const setMeta = useCallback(
    (patch: Partial<ReportMeta>) => {
      const prev = draftRef.current;
      const reportMeta = { ...prev.reportMeta, ...patch };
      let sales =
        patch.valueAmount !== undefined
          ? applyRelativityToSales(prev.sales, reportMeta.valueAmount)
          : prev.sales;
      if (patch.ciLeaseComps !== undefined) {
        sales = syncSalesYields(sales, reportMeta.ciLeaseComps).sales;
      }
      const next = { ...prev, reportMeta, sales };
      draftRef.current = next;
      setDraft(next);
      scheduleCloudSave(next);
      setDirty(true);
    },
    [scheduleCloudSave],
  );

  const setNarrative = useCallback(
    (patch: Partial<ReportNarrative>) => {
      const prev = draftRef.current;
      const next = { ...prev, narrative: { ...prev.narrative, ...patch } };
      draftRef.current = next;
      setDraft(next);
      scheduleCloudSave(next);
      setDirty(true);
    },
    [scheduleCloudSave],
  );

  const setPhotos = useCallback(
    (next: ReportPhoto[] | ((prev: ReportPhoto[]) => ReportPhoto[])) => {
      const prev = draftRef.current;
      const photos = typeof next === "function" ? next(prev.photos) : next;
      const updated = { ...prev, photos };
      draftRef.current = updated;
      setDraft(updated);
      scheduleCloudSave(updated);
      setDirty(true);
    },
    [scheduleCloudSave],
  );

  const setSales = useCallback(
    (nextSales: ComparableSale[]) => {
      const prev = draftRef.current;
      const withRelativity = applyRelativityToSales(nextSales, prev.reportMeta.valueAmount);
      const sales = syncSalesYields(withRelativity, prev.reportMeta.ciLeaseComps).sales;
      const updated = { ...prev, sales };
      draftRef.current = updated;
      setDraft(updated);
      scheduleCloudSave(updated);
      setDirty(true);
    },
    [scheduleCloudSave],
  );

  const save = useCallback(async () => {
    // A pending auto-save may hold the draft from before these boxes were
    // left. If it lands after this save, a hard refresh loads the old text.
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    flushPendingText();
    // The box holds the text. Take it from the box. If the same field is in
    // two places, keep the one that has text.
    if (typeof document !== "undefined") {
      const patch: Partial<ReportNarrative> = {};
      document.querySelectorAll<HTMLTextAreaElement>("[data-narrative-key]").forEach((el) => {
        const key = el.dataset.narrativeKey as keyof ReportNarrative | undefined;
        if (!key) return;
        const value = el.value;
        if (!patch[key]?.trim() || value.trim()) patch[key] = value;
      });
      if (Object.keys(patch).length > 0) {
        const prev = draftRef.current;
        const next = { ...prev, narrative: { ...prev.narrative, ...patch } };
        draftRef.current = next;
      }
    }
    const d = draftRef.current;
    writeLocalCache(d);
    try {
      await persistCloud(d);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Save failed";
      // Column missing is the usual first-run case
      if (/report_extras|column/i.test(msg)) {
        throw new Error(
          "Run supabase-report-extras-setup.sql in Supabase SQL Editor, then save again.",
        );
      }
      throw err;
    }
  }, [persistCloud]);

  return {
    draft,
    loaded,
    loadError,
    dirty,
    savedAt,
    update,
    setValue,
    setMeta,
    setNarrative,
    setPhotos,
    setSales,
    save,
  };
}

export type ReportDraftController = ReturnType<typeof useReportDraft>;
