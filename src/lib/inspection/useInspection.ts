import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { applyDesignPreset, DESIGN_PRESETS } from "@/lib/inspection/design-presets";
import { applyCommercialPreset, COMMERCIAL_PRESETS } from "@/lib/inspection/commercial-presets";
import { applyLocationPreset, LOCATION_PRESETS } from "@/lib/inspection/location-presets";
import { inspectionStore } from "@/lib/inspection/storage";
import type { InspectionRecord, InspectionValues } from "@/lib/inspection/types";
import { resolveValuerProfile } from "@/lib/report/valuerProfiles";
import { applyZoningToHbuVacant } from "@/lib/inspection/visibility";

/**
 * Sign-off fields that mirror an earlier answer until the valuer edits them
 * by hand. Source field name -> sign-off field name.
 */
const MIRRORED_FIELDS: Record<string, string> = {
  insp_valuer: "sign_name",
  insp_date: "sign_date",
  /** Default instructing party to registered owner; user may overwrite. */
  prop_owner: "instr_from_name",
  /** Usable site area defaults to Site Area until overwritten. */
  prop_sitearea: "prop_usable_sitearea",
  /** HBU as vacant defaults to the zoning classification until Other is chosen. */
  prop_zoning: "prop_hbu_vacant",
};

function asText(v: InspectionValues[string]): string {
  return typeof v === "string" ? v : "";
}

/** Pre-fills empty sign-off fields from their source field. */
function applyMirrors(values: InspectionValues): InspectionValues {
  let next = values;
  for (const [source, target] of Object.entries(MIRRORED_FIELDS)) {
    const from = asText(values[source]);
    if (from && !asText(values[target])) next = { ...next, [target]: from };
  }
  const vacantResOld =
    "Vacant residential land (including subdivided lots under special valuation provisions)";
  if (asText(next["prop_type_residential"]) === vacantResOld) {
    next = { ...next, prop_type_residential: "Vacant residential land" };
  }
  if (!Array.isArray(next["site_ident"])) {
    next = { ...next, site_ident: ["ident_street"] };
  }
  return applyZoningToHbuVacant(next);
}

/** Loads a record on the client and autosaves value changes. */
export function useInspection(id: string, opts?: { readOnly?: boolean }) {
  const readOnly = Boolean(opts?.readOnly);
  const [record, setRecord] = useState<InspectionRecord | null>(null);
  const [values, setValues] = useState<InspectionValues>({});
  const valuesRef = useRef<InspectionValues>({});
  valuesRef.current = values;
  const [loaded, setLoaded] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    inspectionStore
      .get(id)
      .then((found) => {
        if (cancelled) return;
        setRecord(found ?? null);
        setValues(applyMirrors(found?.values ?? {}));
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load inspection");
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const flush = useCallback(
    async (next: InspectionValues) => {
      if (readOnly) return;
      try {
        const current = await inspectionStore.get(id);
        const stored = current?.values ?? {};
        const merged = { ...stored, ...next };
        (Object.keys(stored) as (keyof InspectionValues)[]).forEach((key) => {
          const kept = stored[key];
          const incoming = next[key];
          const incomingEmpty =
            incoming == null ||
            incoming === "" ||
            (Array.isArray(incoming) && incoming.length === 0);
          const storedFilled =
            kept != null &&
            kept !== "" &&
            !(Array.isArray(kept) && kept.length === 0);
          if (incomingEmpty && storedFilled && (incoming == null || !(key in next))) merged[key] = kept;
        });
        if (Object.keys(next).length === 0 && Object.keys(stored).length > 0) {
          return;
        }
        await inspectionStore.save(id, merged);
        setSavedAt(new Date().toISOString());
        setError(null);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to save";
        setError(message);
        throw err instanceof Error ? err : new Error(message);
      }
    },
    [id, readOnly],
  );

  const setValue = useCallback(
    (key: string, value: InspectionValues[string]) => {
      setValues((prev) => {
        let next: InspectionValues = { ...prev, [key]: value };

        // Mirror selected source fields into sign-off until the user edits them.
        const target = MIRRORED_FIELDS[key];
        if (target) {
          const current = asText(prev[target]);
          if (!current || current === asText(prev[key])) {
            next = { ...next, [target]: typeof value === "string" ? value : "" };
          }
        }
        if (key === "prop_zoning" || key === "prop_hbu_vacant") {
          next = applyZoningToHbuVacant(next);
        }

        // When Design / Style is chosen, pre-fill typical construction features
        // that are still empty. Existing answers are never overwritten.
        if (key === "prop_type_commercial" && typeof value === "string" && value && COMMERCIAL_PRESETS[value]) {
          const before = next;
          next = applyCommercialPreset(next, value);
          if (next !== before) {
            toast.success(`Typical features for “${value.split(":")[0]}” pre-selected. Adjust any that do not apply.`);
          }
        }

        if (key === "imp_design" && typeof value === "string" && value && DESIGN_PRESETS[value]) {
          const before = next;
          next = applyDesignPreset(next, value);
          if (next !== before) {
            toast.success(`Typical features for “${value}” pre-selected. Adjust any that do not apply.`);
          }
        }

        // When Location is chosen, pre-fill typical neighbourhood / site features.
        if (key === "nbhd_location" && typeof value === "string" && value && LOCATION_PRESETS[value]) {
          const before = next;
          next = applyLocationPreset(next, value);
          if (next !== before) {
            toast.success(`Typical ${value.toLowerCase()} neighbourhood and site features pre-selected. Adjust any that do not apply.`);
          }
        }

        // Report type Phil / Murray → valuer, firm, membership for letterhead & sign-off
        if (key === "prop_assignment" && typeof value === "string" && value) {
          const profile = resolveValuerProfile(value);
          if (profile.id === "phil" || profile.id === "murray") {
            next = {
              ...next,
              insp_valuer: profile.displayName,
              insp_firm: profile.firm,
              sign_member: profile.membershipLine,
              sign_name: profile.displayName,
            };
          }
        }

        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          void flush(next).catch(() => {
            /* error state set in flush */
          });
        }, 400);
        return next;
      });
    },
    [flush],
  );

  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (readOnly) {
      const message =
        "This job is read-only on this device. Take over editing to save.";
      setError(message);
      throw new Error(message);
    }
    await flush(valuesRef.current);
  }, [flush, readOnly]);

  useEffect(() => {
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void flush(valuesRef.current).catch(() => {
          /* error state set in flush */
        });
      }
    };
  }, [flush]);

  // iPad / hotspot: flush answers when backgrounded or network returns
  useEffect(() => {
    const flushNow = () => {
      if (!loaded) return;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      void flush(valuesRef.current).catch(() => {
        /* error state set in flush */
      });
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flushNow();
    };
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", flushNow);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", flushNow);
    };
  }, [flush, loaded]);

  return { record, values, setValue, saveNow, savedAt, loaded, error };
}

export function useInspectionList() {
  const [records, setRecords] = useState<InspectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const sync = () => {
      setLoading(true);
      inspectionStore
        .list()
        .then((list) => {
          if (cancelled) return;
          setRecords(list);
          setError(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : "Failed to list inspections");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    sync();
    return inspectionStore.subscribe(sync);
  }, []);

  return { records, loading, error };
}
