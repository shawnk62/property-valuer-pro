import { Fragment, useEffect, useRef, useState } from "react";
import { printedBlockNumber } from "@/lib/report/sectionNumbers";
import { flushSync } from "react-dom";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { PausedTextarea } from "@/components/report/PausedTextarea";
import { useFlushPendingText } from "@/lib/report/pendingText";
import {
  buildFourPartHighestBestUse,
  buildPurposeAndReliance,
  buildStandardAssumptions,
} from "@/lib/report/reportGenerators";
import type { ReportDraftController } from "@/hooks/useReportDraft";
import {
  completePrompt,
  generateNarrativeBlock,
  searchMarketFacts,
  searchNeighbourhoodFacts,
} from "@/lib/ai/ai.functions";
import { isAiConfigured, loadAiSettings } from "@/lib/ai/settings";
import {
  buildExecutiveSummaryLead,
  buildPhilRemarks,
  generateNarrative,
  isPhilAssignment,
} from "@/lib/report/narrative";
import { australianiseSpelling } from "@/lib/report/australianEnglish";
import type { ReportNarrative, ReportPhoto } from "@/lib/report/types";
import { photoIsOnReport } from "@/lib/report/types";
import { get } from "@/lib/report/schema";
import {
  buildLocationFacts,
  haversineKm,
  locationFactsFromDraft,
  nearestEmploymentCentreFacts,
  subjectCoordsFromPins,
} from "@/lib/narrative/locationFacts";
import { subjectAddressLine, type SalesMapPin } from "@/lib/maps/salesMapPins";
import { buildBlockPrompt } from "@/lib/narrative/promptBuilders";
import { skipAiNarrativeBlock } from "@/lib/inspection/visibility";
import { isGoogleMapsConfigured, loadGoogleMapsKey } from "@/lib/maps/googleSettings";
import { geocodeGoogleAddresses, fetchNearbyAmenities, fetchPlaceTextSearch, fetchNearestMotorwayAccess } from "@/lib/maps/maps.functions";
import { buildSubjectLocationMap } from "@/lib/maps/generateMaps";
import {
  mergeNbhdClaims,
  ensureAcceptedFactsInProse,
  claimDistanceKm,
  measuredClaim,
  MARKET_ASSIST,
  NBHD_CLAIM_GROUPS,
  neighbourhoodAssistEnabled,
  narrativePrints,
  parseNbhdClaims,
  isShawnReportAssignment,
  type MarketScale,
  type NbhdClaim,
} from "@/lib/narrative/neighbourhoodAssist";
import {
  collectReportReferences,
  referencesProse,
  reformatReferences,
  citeAcceptedNotes,
  type ReportReference,
} from "@/lib/report/references";
import { CannedCommentsBar } from "@/components/report/CannedCommentsBar";
import { defaultAcademicCoverText } from "@/components/report/ShawnExamPreview";
import { RiskRatingsPanel } from "@/components/report/RiskRatingsPanel";
import { isShawnExamType, getReportTypeConfig } from "@/lib/report/reportTypes";

type AmenityHit = {
  name: string;
  lat?: number;
  lng?: number;
  primaryType?: string;
  types?: string[];
};

const NON_K12_TYPE = new Set([
  "fitness_center",
  "gym",
  "sports_club",
  "sports_coaching",
  "sports_school",
  "university",
  "spa",
  "yoga_studio",
  "wellness_center",
]);

const SCHOOL_NAME = /\b(school|college|academy|grammar|kindergarten|kindy)\b/i;
const NOT_SCHOOL_NAME =
  /\b(well[\s-]?beings?|wellbeing|wellness|yoga|meditation|fitness|gym|crossfit|pilates|martial arts|dance|music|studio|tutoring|tutor|coaching|charm|jewellery|jewelry|personal training|sports club|university|tafe|institute of technology)\b/i;
const UNIVERSITY_NAME = /\b(university|tafe|institute of technology)\b/i;
const SCHOOLISH_NAME = /\b(school|college|academy|grammar)\b/i;

function placeKey(place: AmenityHit): string {
  if (place.lat != null && place.lng != null) {
    return `${place.lat.toFixed(4)},${place.lng.toFixed(4)}`;
  }
  return place.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function placeTypes(place: AmenityHit): string[] {
  return [place.primaryType, ...(place.types ?? [])].filter(Boolean) as string[];
}

function isK12School(place: AmenityHit): boolean {
  if (!place.name || place.lat == null || place.lng == null) return false;
  if (NOT_SCHOOL_NAME.test(place.name)) return false;
  if (!SCHOOL_NAME.test(place.name)) return false;
  const types = placeTypes(place);
  if (types.some((type) => NON_K12_TYPE.has(type))) return false;
  return true;
}

function rankedK12Schools(
  origin: { lat: number; lng: number },
  places: AmenityHit[],
) {
  const seen = new Set<string>();
  return places
    .filter(isK12School)
    .filter((place) => {
      const key = placeKey(place);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((place) => ({
      ...place,
      d: claimDistanceKm(origin, { lat: place.lat!, lng: place.lng! }),
    }))
    .sort((a, b) => a.d.km - b.d.km);
}

function isUniversity(place: AmenityHit): boolean {
  if (!place.name || place.lat == null || place.lng == null) return false;
  if (!UNIVERSITY_NAME.test(place.name)) return false;
  if (SCHOOLISH_NAME.test(place.name) && !/\buniversity\b/i.test(place.name)) return false;
  return true;
}

function rankedUniversities(
  origin: { lat: number; lng: number },
  places: AmenityHit[],
) {
  const seen = new Set<string>();
  return places
    .filter(isUniversity)
    .filter((place) => {
      const key = placeKey(place);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((place) => ({
      ...place,
      d: claimDistanceKm(origin, { lat: place.lat!, lng: place.lng! }),
    }))
    .sort((a, b) => a.d.km - b.d.km);
}

function claimUsable(text: string): boolean {
  const t = text.toLowerCase();
  if (NOT_SCHOOL_NAME.test(t) && /\b(nearest school|schools within|nearest is)\b/.test(t)) return false;
  if (/\bnearest university or college is\b/.test(t) && !UNIVERSITY_NAME.test(t)) return false;
  if (/\buniversity or college\b/.test(t) && SCHOOLISH_NAME.test(t) && !/\buniversity\b/.test(t)) return false;
  if (/\bnearest freeway or motorway\b/.test(t) && !/\b(motorway|freeway)\b/.test(t)) return false;
  if (/\bm1\b/.test(t) && /\b(\d{3,})\s*kilomet/.test(t)) return false;
  return true;
}

function overlayNames(values: ReportDraftController["draft"]["values"]): string[] {
  const labels: Record<string, string> = {
    overlay_bushfire: "Bushfire hazard",
    overlay_landslide: "Landslide",
    overlay_wetland: "Wetland / waterway",
    overlay_character: "Neighbourhood character / local plan",
    overlay_airport: "Airport / OLS",
    overlay_coastal: "Coastal",
    overlay_koala: "Koala habitat",
    overlay_infrastructure: "Infrastructure",
    overlay_acid_sulfate: "Acid sulfate soils",
  };
  const raw = values["plan_overlay"];
  const selected = Object.entries(labels)
    .filter(([id]) => {
      if (Array.isArray(raw)) return raw.includes(id);
      if (raw && typeof raw === "object") return Boolean((raw as Record<string, unknown>)[id]);
      return false;
    })
    .map(([, label]) => label);
  const other = Array.isArray(raw)
    ? raw.includes("overlay_other")
    : raw && typeof raw === "object"
      ? Boolean((raw as Record<string, unknown>)["overlay_other"])
      : false;
  if (other) {
    const notes = get(values, "plan_overlay_notes");
    for (const name of notes.split(/[;\n]+/).map((s) => s.replace(/^[-•*\d.)\s]+/, "").trim()).filter((s) => s.length > 1)) {
      if (!selected.some((existing) => existing.toLowerCase() === name.toLowerCase())) selected.push(name);
    }
  }
  return selected;
}

function overlayMap(photos: ReportPhoto[], name: string): ReportPhoto | undefined {
  const lower = name.toLowerCase();
  const dedicated = lower.includes("acid")
    ? "map_acid_sulfate"
    : lower.includes("bushfire")
      ? "map_bushfire"
      : lower.includes("flood")
        ? "map_flood"
        : lower.includes("landslide")
          ? "map_landslide"
          : lower.includes("heritage")
            ? "map_heritage"
            : null;
  const fixed = dedicated ? photos.find((p) => p.slot === dedicated && photoIsOnReport(p) && p.url) : undefined;
  if (fixed) return fixed;
  return photos.find((p) => {
    if (p.kind !== "map" || p.slot || !photoIsOnReport(p) || !p.url) return false;
    const cap = (p.caption || "").toLowerCase().trim();
    return cap && (cap.includes(lower) || lower.includes(cap));
  });
}

function OverlayAnalysesWorkspace({
  values,
  photos,
  analyses,
  onChange,
}: {
  values: ReportDraftController["draft"]["values"];
  photos: ReportPhoto[];
  analyses: Array<{ name: string; criteria?: string; impact?: string }>;
  onChange: (next: Array<{ name: string; criteria?: string; impact?: string }>) => void;
}) {
  const names = overlayNames(values);
  if (names.length === 0) return null;
  function patch(name: string, field: "criteria" | "impact", value: string) {
    const existing = analyses.find((a) => a.name.toLowerCase() === name.toLowerCase());
    const next = existing
      ? analyses.map((a) => (a.name.toLowerCase() === name.toLowerCase() ? { ...a, [field]: value } : a))
      : [...analyses, { name, [field]: value }];
    onChange(next);
  }
  return (
    <div className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs font-medium text-foreground">Overlays — criteria and impact</p>
      <p className="text-[11px] text-muted-foreground">
        One row per selected overlay. Criteria can start from the planning extract; comment and impact are the valuer’s analysis. Manual text is kept.
      </p>
      {names.map((name) => {
        const row = analyses.find((a) => a.name.toLowerCase() === name.toLowerCase());
        const map = overlayMap(photos, name);
        return (
          <div key={name} className="rounded border border-slate-200 bg-white p-2">
            <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-700">
              {map?.url ? <img src={map.url} alt="" className="h-8 w-auto rounded" /> : null}
              <span>{name}</span>
            </div>
            <label className="block text-[11px] text-slate-500">
              Criteria
              <textarea
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                rows={2}
                value={row?.criteria ?? ""}
                placeholder="Scheme criteria and section references"
                onChange={(e) => patch(name, "criteria", e.target.value)}
              />
            </label>
            <label className="mt-1 block text-[11px] text-slate-500">
              Comment / impact
              <textarea
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                rows={2}
                value={row?.impact ?? ""}
                placeholder="Effect on value and marketability, or that there is none"
                onChange={(e) => patch(name, "impact", e.target.value)}
              />
            </label>
          </div>
        );
      })}
    </div>
  );
}

function narrativeBlocks(murray: boolean, shawnExam: boolean): {
  key: keyof ReportNarrative;
  label: string;
  hint: string;
}[] {
  const blocks: {
    key: keyof ReportNarrative;
    label: string;
    hint: string;
  }[] = shawnExam
    ? [
        {
          key: "executiveSummary",
          label: "Executive Summary — opening paragraph",
          hint: "Prints above the Executive Summary grid only. Does not change 1.1 Instructions.",
        },
        {
          key: "brief",
          label: "Executive Summary — Brief Description",
          hint: "Prints in the Brief description row of the Executive Summary grid.",
        },
        {
          key: "instructions",
          label: "1.1 Instructions",
          hint: "Prints under 1.0 Basis of Value only.",
        },
        {
          key: "sitePhysical",
          label: "2.1 Property Description",
          hint: "Prints under 2.0 Title and Property Details.",
        },
        {
          key: "siteIdentification",
          label: "2.2 How the site was identified",
          hint: "Prints in 2.2 Title Particulars. Built from the Site identification ticks.",
        },
        {
          key: "legalAccess",
          label: "2.2 Legal access",
          hint: "Prints under 2.2 Title Particulars. How and where the allotment gains vehicular access, including any easement.",
        },
        {
          key: "titleSearchNarrative",
          label: "2.2 Title search",
          hint: "Prints under Title Particulars only when it adds a fact that is not already in the 2.2 or 2.3 tables. Manual text is kept.",
        },
        {
          key: "encumbrancesSummary",
          label: "2.3 Easements, encumbrances and restrictions",
          hint: "Prints in the easements cell. Uses the recorded interests and the vegetation notice, in the same words as the title narrative. Manual text is kept.",
        },
        {
          key: "physicalAccess",
          label: "2.3 Physical ingress / egress",
          hint: "Prints under 2.3 only if ticked. Defaults off except industrial and commercial.",
        },
        {
          key: "servicesAmenities",
          label: "2.3 Particulars of Land — Utilities",
          hint: "Prints in 2.3 Particulars of Land.",
        },
        {
          key: "zoningPurpose",
          label: "Planning Controls — Zoning purpose",
          hint: "Prints in the zoning purpose cell. Starts from the scheme wording, rewritten as a sentence. Manual text is kept.",
        },
        {
          key: "highestBestUse",
          label: "Highest and Best Use",
          hint: "Prints as its own section after Environmental Issues.",
        },
        {
          key: "envIntro",
          label: "4.0 Environmental Issues",
          hint: "Prints as the opening of 4.0 Environmental Issues.",
        },
        {
          key: "acidSulphate",
          label: "4.1 Acid sulphate soils",
          hint: "Acid sulphate soils only. Other overlays belong in their own sections.",
        },
        {
          key: "floodAssessment",
          label: "4.2 Flood assessment",
          hint: "Prints under 4.2 Flood assessment.",
        },
        {
          key: "noiseNuisances",
          label: "4.3 Noise and other nuisances",
          hint: "Prints under 4.3 Noise and other nuisances.",
        },
        {
          key: "titleNotices",
          label: "4.4 Title notices",
          hint: "Prints under 4.4. Filled from administrative advices on the imported title search, including a Vegetation Management Act VEG NOTICE or restoration notice. Edit the paragraph. Re-import the title search if this is empty.",
        },
        {
          key: "location",
          label: "5.1 Location",
          hint: "Prints under 5.0 Locality and Location.",
        },
        {
          key: "neighbourhood",
          label: "5.2 Locality",
          hint: "Prints under 5.0 Locality and Location. Immediate locality only.",
        },
        {
          key: "amenities",
          label: "5.3 Amenities",
          hint: "Prints under 5.3 Amenities.",
        },
        {
          key: "popularDestinations",
          label: "5.4 Popular destinations",
          hint: "Prints under 5.4 Popular destinations.",
        },
        {
          key: "marketAustralia",
          label: "6.1 Market commentary — Australia",
          hint: "Prints under 6.1 Australia.",
        },
        {
          key: "marketState",
          label: "6.2 Market commentary — State",
          hint: "Prints under 6.2 State.",
        },
        {
          key: "marketRegion",
          label: "6.3 Market commentary — Region",
          hint: "Prints under 6.3 Region.",
        },
        {
          key: "marketLocality",
          label: "6.4 Market commentary — Locality",
          hint: "Prints under 6.4 Locality.",
        },
        {
          key: "swotAnalysis",
          label: "SWOT Analysis",
          hint: "Prints under Market Commentary for commercial and industrial. Strengths, weaknesses, opportunities and threats from recorded market notes. Manual text is kept.",
        },
        {
          key: "occupancyOutgoings",
          label: "Occupancy and Outgoings",
          hint: "Prints for commercial and industrial. Occupancy, passing rent, outgoings and WALE as recorded. Manual text is kept.",
        },
        {
          key: "valuationApproach",
          label: "Valuation approaches and methods",
          hint: "Prints under the Valuation approaches and methods heading. Prints only when this field has text.",
        },
        {
          key: "disclaimer",
          label: "Reliance and terms of use",
          hint: "Prints under its own heading before the references. States who instructed the report, the purpose, who may rely on it, and the terms. Manual text is kept.",
        },
        {
          key: "assumptions",
          label: "Assumptions",
          hint: "Prints after the disclaimer.",
        },
        {
          key: "references",
          label: "9.0 References",
          hint: "Prints under 9.0 References. Choose Harvard or APA. Tick sources to include.",
        },
      ]
    : [
    {
      key: "instructions",
      label: "1.1 Instructions",
      hint: "Section 1.1. Built from the inspection-form instructions and instructing-party fields. Manual text is kept.",
    },
    {
      key: "brief",
      label: "Brief Description of the Property",
      hint: "Prints on the valuation summary.",
    },
    {
      key: "location",
      label: "5.1 Location",
      hint: "Distance and direction from the CBD or nearest main town. Do not describe the locality here.",
    },
    {
      key: "neighbourhood",
      label: "5.2 Neighbourhood",
      hint: "Immediate locality and neighbouring development. No CBD distances, site shape, services or zoning.",
    },
    {
      key: "sitePhysical",
      label: "6.1 Physical Description",
      hint: "Allotment shape, lot position, topography, dimensions and related site fields.",
    },
    {
      key: "siteIdentification",
      label: "How the site was identified",
      hint: "Prints with the site description. Built from the Site identification ticks.",
    },
    {
      key: "servicesAmenities",
      label: "6.2 Services/Amenities",
      hint: "Site services. Saved or edited text is not overwritten by AI.",
    },
    {
      key: "improvements",
      label: "7.1 General Description",
      hint: "Prints under 7. Improvements.",
    },
    {
      key: "accommodation",
      label: murray ? "7.4 Accommodation Details" : "8. Accommodation – Fixtures and Fittings",
      hint: murray
        ? "Prints under 7. Improvements."
        : "Prints as section 8.",
    },
    {
      key: "conditionImprovements",
      label: murray ? "7.6 Condition of Improvements" : "9.2 Condition of Improvements",
      hint: murray
        ? "Prints under 7. Improvements."
        : "Prints under 9. Improvements – Other Valuation Issues.",
    },
    {
      key: "highestBestUse",
      label: murray ? "Highest and Best Use" : "1.8 Highest and Best Use",
      hint: murray
        ? "Prints under Basis of Valuation."
        : "Prints under 1. Instructions and Purpose.",
    },
    {
      key: "valuationApproach",
      label: "Valuation Approach",
      hint: "Direct Comparison Approach and the points of difference considered. Saved text is not overwritten on reopen.",
    },
    {
      key: "salesComments",
      label: "Comments on comparable sales",
      hint: "Prints once, immediately under the sales grids that are included.",
    },
    {
      key: "valuationResult",
      label: "Valuation result — opinion of value",
      hint: "Prints under Valuation result.",
    },
    {
      key: "valuationReliance",
      label: "Valuation result — reliance",
      hint: "Prints under the opinion of value.",
    },
    {
      key: "remarks",
      label: murray ? "10. Remarks" : "13. Remarks",
      hint: murray ? "Prints as section 10." : "Prints as section 13.",
    },
  ];
  return blocks;
}

/** Make inspection values safe for the server function (JSON-serializable, no proxies). */
function serializableValues(
  values: ReportDraftController["draft"]["values"],
): Record<string, string | boolean | string[] | number | null | undefined> {
  const raw = JSON.parse(JSON.stringify(values ?? {})) as Record<string, unknown>;
  const out: Record<string, string | boolean | string[] | number | null | undefined> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null || v === undefined) {
      out[k] = v as null | undefined;
    } else if (typeof v === "string" || typeof v === "boolean" || typeof v === "number") {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v.map((x) => String(x));
    } else {
      out[k] = String(v);
    }
  }
  return out;
}

export function NarrativeSection({ controller }: { controller: ReportDraftController }) {
  const { draft, setNarrative, setMeta, setPhotos, loaded } = controller;
  const murray = /murray/i.test(String(draft.values["prop_assignment"] ?? ""));
  const shawnExam =
    isShawnExamType(getReportTypeConfig(String(draft.values["prop_assignment"] ?? "")).id) ||
    isShawnReportAssignment(String(draft.values["prop_assignment"] ?? ""));
  const BLOCKS = narrativeBlocks(murray, shawnExam).filter((b) => {
    if (!shawnExam) return true;
    const commercial = Boolean(String(draft.values["prop_type_commercial"] ?? "").trim());
    const industrial = Boolean(String(draft.values["prop_type_industrial"] ?? "").trim());
    if (commercial || industrial) return true;
    return !["occupancyOutgoings", "swotAnalysis", "leaseEvidence", "capitalisationApproach", "dcfApproach", "costApproach"].includes(b.key);
  });
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [source, setSource] = useState<"template" | "ai" | null>(null);
  const [busy, setBusy] = useState<"template" | "ai" | keyof ReportNarrative | null>(null);
  const [nbhdAction, setNbhdAction] = useState<"search" | "rewrite" | null>(null);
  const [aiChoiceKey, setAiChoiceKey] = useState<keyof ReportNarrative | null>(null);
  const [lastStatus, setLastStatus] = useState<string | null>(null);
  // Local mirror so the Remarks textarea always updates even if a parent re-render races
  const [localRemarks, setLocalRemarks] = useState(() =>
    String(draft.narrative.remarks ?? ""),
  );
  /** Last non-empty highlight in each block textarea (survives Save-button blur). */
  const [selectionByKey, setSelectionByKey] = useState<
    Partial<Record<keyof ReportNarrative, string>>
  >({});
  useEffect(() => {
    setLocalRemarks(String(draft.narrative.remarks ?? ""));
  }, [draft.narrative.remarks, draft.inspectionId]);
  const autoStarted = useRef(false);
  const summarySeeded = useRef(false);
  useEffect(() => {
    if (!loaded || !shawnExam || summarySeeded.current) return;
    if (String(draft.narrative.executiveSummary ?? "").trim()) {
      summarySeeded.current = true;
      return;
    }
    const lead = buildExecutiveSummaryLead(draft.values);
    if (!lead.trim()) return;
    summarySeeded.current = true;
    setNarrative({ executiveSummary: lead });
  }, [loaded, shawnExam, draft.inspectionId, draft.narrative.executiveSummary, draft.values, setNarrative]);
  const envSeeded = useRef(false);
  useEffect(() => {
    if (!loaded || envSeeded.current) return;
    const analyses = draft.reportMeta.overlayAnalyses ?? [];
    if (analyses.length === 0) return;
    const impactFor = (pattern: RegExp) =>
      analyses.find((a) => pattern.test(a.name))?.impact?.trim() || "";
    const patch: Partial<ReportNarrative> = {};
    if (!String(draft.narrative.acidSulphate ?? "").trim()) {
      const impact = impactFor(/acid\s*sulph/i);
      if (impact) patch.acidSulphate = impact;
    }
    if (!String(draft.narrative.floodAssessment ?? "").trim()) {
      const impact = impactFor(/flood/i);
      if (impact) patch.floodAssessment = impact;
    }
    if (!String(draft.narrative.noiseNuisances ?? "").trim()) {
      const impact = impactFor(/noise|nuisance|transport/i);
      if (impact) patch.noiseNuisances = impact;
    }
    if (Object.keys(patch).length === 0) return;
    envSeeded.current = true;
    setNarrative(patch);
  }, [loaded, draft.inspectionId, draft.reportMeta.overlayAnalyses, draft.narrative.acidSulphate, draft.narrative.floodAssessment, draft.narrative.noiseNuisances, setNarrative]);
  const resultSeeded = useRef(false);
  useEffect(() => {
    if (!loaded || resultSeeded.current) return;
    const address = [draft.values["prop_address"], draft.values["prop_suburb"], draft.values["prop_state"], draft.values["prop_postcode"]].filter((part) => typeof part === "string" && part.trim()).join(", ");
    const date = String(draft.reportMeta.valueDate || "[date of valuation]");
    const amount = String(draft.reportMeta.valueAmount || "").trim();
    const patch: Partial<ReportNarrative> = {};
    if (!String(draft.narrative.valuationResult ?? "").trim()) {
      patch.valuationResult = `Having regard to the sales evidence and market conditions at the date of valuation, it is my opinion that the market value of the unencumbered fee simple interest in the subject property located at ${address || "[property address]"} as at ${date} is${amount ? ` $${amount}.` : " [value in numbers and words]." }`;
    }
    if (!String(draft.narrative.valuationReliance ?? "").trim()) {
      patch.valuationReliance = `The opinion of market value is current as at the date of valuation and is not to be read or relied upon after the expiration of the reliance period without further review by the valuer. The opinion is as at ${date} and is not to be read after the reliance period without a review.`;
    }
    if (Object.keys(patch).length === 0) return;
    resultSeeded.current = true;
    setNarrative(patch);
  }, [loaded, draft.inspectionId, draft.narrative.valuationResult, draft.narrative.valuationReliance, draft.values, draft.reportMeta.valueDate, draft.reportMeta.valueAmount, setNarrative]);
  const approachSeeded = useRef(false);
  useEffect(() => {
    if (!loaded || !shawnExam || approachSeeded.current) return;
    const current = String(draft.narrative.valuationApproach ?? "").trim();
    const commercial = Boolean(String(draft.values["prop_type_commercial"] ?? "").trim());
    const industrial = Boolean(String(draft.values["prop_type_industrial"] ?? "").trim());
    if (!commercial && !industrial) return;
    const oldDefault = current.startsWith("The market value of the subject property has been determined");
    if (current && !oldDefault) {
      approachSeeded.current = true;
      return;
    }
    const next = generateNarrative(draft.values).valuationApproach;
    if (!next.trim() || next === current) return;
    approachSeeded.current = true;
    setNarrative({ valuationApproach: next });
  }, [loaded, shawnExam, draft.inspectionId, draft.narrative.valuationApproach, draft.values, setNarrative]);
  const narrativeRef = useRef(draft.narrative);
  narrativeRef.current = draft.narrative;

  function askBlockAi(key: keyof ReportNarrative) {
    const existing = String(narrativeRef.current[key] ?? "").trim();
    if (!existing) {
      void generateWithAi([key], true, "replace");
      return;
    }
    setAiChoiceKey(key);
  }

  function emptyNarrativeKeys(
    narrative: ReportDraftController["draft"]["narrative"] = narrativeRef.current,
  ): (keyof ReportNarrative)[] {
    return BLOCKS.map((b) => b.key).filter(
      (key) => !String(narrative[key] ?? "").trim(),
    );
  }

  /** Fill only empty keys from the inspection-data template (never overwrites). */
  function locationFacts() {
    return locationFactsFromDraft({
      values: draft.values,
      pins: (draft.reportMeta.salesMapPins as SalesMapPin[] | undefined) ?? null,
      subjectLat: draft.reportMeta.subjectLat,
      subjectLng: draft.reportMeta.subjectLng,
    });
  }

  async function resolveSubjectOrigin(): Promise<{ lat: number; lng: number } | null> {
    const stored =
      subjectCoordsFromPins(
        (draft.reportMeta.salesMapPins as SalesMapPin[] | undefined) ?? null,
      ) ||
      (draft.reportMeta.subjectLat != null &&
      draft.reportMeta.subjectLng != null &&
      Number.isFinite(draft.reportMeta.subjectLat) &&
      Number.isFinite(draft.reportMeta.subjectLng)
        ? { lat: draft.reportMeta.subjectLat, lng: draft.reportMeta.subjectLng }
        : null);
    if (!isGoogleMapsConfigured()) return stored;
    const address = subjectAddressLine(draft.values);
    if (!address) return stored;
    try {
      const geo = await geocodeGoogleAddresses({
        data: { apiKey: loadGoogleMapsKey(), addresses: [address] },
      });
      const hit = geo.results[0];
      if (hit?.lat == null || hit?.lng == null) return stored;
      const geocoded = { lat: hit.lat, lng: hit.lng };
      if (stored && haversineKm(stored, geocoded) <= 10) return stored;
      setMeta({ subjectLat: geocoded.lat, subjectLng: geocoded.lng });
      return geocoded;
    } catch {
      return stored;
    }
  }

  async function locationFactsResolved() {
    const origin = await resolveSubjectOrigin();
    if (!origin) return locationFacts();
    return buildLocationFacts({ values: draft.values, coords: origin });
  }

  async function neighbourhoodContext(acceptedOnly: boolean): Promise<string> {
    const lines: string[] = [];
    const claims = (draft.reportMeta.nbhdClaims ?? []) as NbhdClaim[];
    const use = acceptedOnly ? claims.filter((c) => c.accepted) : claims;
    if (use.length) {
      lines.push(
        `MUST INCLUDE all ${use.length} accepted fact(s) below. Do not omit any name, distance or figure.`,
      );
      use.forEach((c, i) => {
        lines.push(
          `${i + 1}. [${c.kind}] ${c.text}${c.source ? ` (${c.source})` : ""}`,
        );
      });
    } else {
      lines.push("ACCEPTED FACTS: none.");
    }
    return lines.filter(Boolean).join("\n");
  }

  function marketAssistFor(key: keyof ReportNarrative) {
    return MARKET_ASSIST.find((row) => row.key === key);
  }

  function marketClaims(scale: MarketScale): NbhdClaim[] {
    const row = MARKET_ASSIST.find((item) => item.scale === scale);
    if (!row) return [];
    return (draft.reportMeta[row.metaKey] as NbhdClaim[] | undefined) ?? [];
  }

  async function marketContext(scale: MarketScale, acceptedOnly: boolean): Promise<string> {
    const claims = marketClaims(scale);
    const use = acceptedOnly ? claims.filter((c) => c.accepted) : claims;
    if (!use.length) return "ACCEPTED FACTS: none.";
    return [
      `ACCEPTED FACTS (${use.length}). Cover each topic. If several lines give different figures for the same measure, write one range from the lowest to the highest accepted figure — do not list the figures separately.`,
      ...use.map(
        (c, i) => `${i + 1}. [${c.kind}] ${c.text}${c.source ? ` (${c.source})` : ""}`,
      ),
    ].join("\n");
  }

  function applyReferences(items: ReportReference[]) {
    flushSync(() => {
      setMeta({ reportReferences: items });
      setNarrative({ references: referencesProse(items) });
    });
  }

  function refreshReferences(metaPatch?: Partial<typeof draft.reportMeta>) {
    const items = collectReportReferences(
      { ...draft.reportMeta, ...(metaPatch ?? {}) },
      draft.values,
      (draft.reportMeta.reportReferences as ReportReference[] | undefined) ?? [],
    );
    applyReferences(items);
    return items;
  }

  function collectReferencesNow() {
    const items = refreshReferences();
    setLastStatus(
      items.length
        ? `References on file: ${items.length}. All are ticked for print. Untick any you do not want printed.`
        : "No sources were found on the report notes yet.",
    );
    toast.message(
      items.length ? `Collected ${items.length} reference(s)` : "No sources found",
    );
  }

  async function runSwotSearch() {
    const settings = loadAiSettings();
    if (!isAiConfigured(settings)) {
      toast.error("AI is not configured", {
        description: "Open Settings, add an API key, then search again.",
      });
      return;
    }
    setBusy("swotAnalysis");
    setLastStatus("Searching SWOT factors…");
    try {
      const searched = await searchMarketFacts({
        data: {
          settings: {
            provider: settings.provider,
            model: settings.model,
            apiKey: settings.apiKey,
            ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
          },
          scale: "swot",
          suburb: String(draft.values["prop_suburb"] ?? ""),
          city: String(draft.values["prop_lga"] ?? ""),
          state: String(draft.values["prop_state"] ?? "Queensland"),
          address: subjectAddressLine(draft.values),
          propertyKind: String(draft.values["prop_type_industrial"] ?? "").trim()
            ? "industrial"
            : String(draft.values["prop_type_commercial"] ?? "").trim()
              ? "commercial"
              : "residential",
        },
      });
      const incoming = parseNbhdClaims(searched.raw);
      const existing = (draft.reportMeta.swotClaims ?? []) as NbhdClaim[];
      const merged = mergeNbhdClaims(existing, incoming);
      setMeta({ swotClaims: merged });
      refreshReferences({ swotClaims: merged });
      setLastStatus(
        merged.length
          ? `SWOT notes: ${merged.length} on file. Untick what you do not want.`
          : "No SWOT notes were returned.",
      );
      toast.message(
        incoming.length ? `Prepared ${incoming.length} SWOT note(s)` : "No SWOT notes found",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`SWOT search failed: ${message}`);
      toast.error("SWOT search failed", { description: message });
    } finally {
      setBusy(null);
    }
  }

  async function runMarketSearch(scale: MarketScale) {
    const row = MARKET_ASSIST.find((item) => item.scale === scale);
    if (!row) return;
    const settings = loadAiSettings();
    if (!isAiConfigured(settings)) {
      toast.error("AI is not configured", {
        description: "Open Settings, add an API key, then search again.",
      });
      return;
    }
    setBusy(row.key);
    setLastStatus(`Searching ${row.scale} market sources…`);
    try {
      const searched = await searchMarketFacts({
        data: {
          settings: {
            provider: settings.provider,
            model: settings.model,
            apiKey: settings.apiKey,
            ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
          },
          scale,
          suburb: String(draft.values["prop_suburb"] ?? ""),
          city: String(draft.values["prop_lga"] ?? ""),
          state: String(draft.values["prop_state"] ?? "Queensland"),
          address: subjectAddressLine(draft.values),
          propertyKind: String(draft.values["prop_type_industrial"] ?? "").trim()
            ? "industrial"
            : String(draft.values["prop_type_commercial"] ?? "").trim()
              ? "commercial"
              : "residential",
        },
      });
      const incoming = parseNbhdClaims(searched.raw).map((claim) => ({
        ...claim,
        kind: (claim.kind === "other" ? scale : claim.kind) as NbhdClaim["kind"],
      }));
      const merged = mergeNbhdClaims(marketClaims(scale), incoming);
      setMeta({ [row.metaKey]: merged });
      refreshReferences({ [row.metaKey]: merged });
      setLastStatus(
        merged.length
          ? `${row.heading.split(".")[0]}: ${merged.length} on file. Untick what you do not want.`
          : "No market notes were returned.",
      );
      toast.message(
        incoming.length ? `Prepared ${incoming.length} ${scale} note(s)` : "No market notes found",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`Market search failed: ${message}`);
      toast.error("Market search failed", { description: message });
    } finally {
      setBusy(null);
    }
  }

  async function narrativeOpts() {
    const facts = await locationFactsResolved();
    return {
      salesCount: Array.isArray(draft.sales) ? draft.sales.length : 0,
      valueAmount:
        typeof draft.reportMeta?.valueAmount === "string"
          ? draft.reportMeta.valueAmount
          : "",
      brief: String(narrativeRef.current.brief ?? "").trim() || undefined,
      locationSentence: facts.sentence || undefined,
    };
  }

  async function applyTemplateToEmptyKeys(
    keys: (keyof ReportNarrative)[],
  ): Promise<Partial<ReportNarrative>> {
    const full = generateNarrative(draft.values, await narrativeOpts());
    const current = narrativeRef.current;
    const patch: Partial<ReportNarrative> = {};
    for (const key of keys) {
      const currentText = String(current[key] ?? "").trim();
      const thinDisclaimer =
        key === "disclaimer" &&
        /prepared for the stated purpose and the instructing party only/i.test(currentText);
      if ((!currentText || thinDisclaimer) && String(full[key] ?? "").trim()) {
        patch[key] = full[key];
      }
    }
    if (Object.keys(patch).length > 0) {
      setNarrative(patch);
    }
    return patch;
  }

  // Auto-fill only truly empty blocks, and only after the draft has loaded from
  // cloud/local cache — never race AI against a reopened report's saved text.
  // Prefer AI when configured; otherwise use the inspection-data template.
  useEffect(() => {
    if (!loaded) return;
    if (autoStarted.current) return;
    let keys = emptyNarrativeKeys(draft.narrative);
    const thinDisclaimer =
      /prepared for the stated purpose and the instructing party only/i.test(
        String(draft.narrative.disclaimer ?? ""),
      ) && draft.reportMeta.manualNarrative?.disclaimer !== true;
    if (thinDisclaimer && !keys.includes("disclaimer")) keys = [...keys, "disclaimer"];
    if (keys.length === 0) {
      autoStarted.current = true; // mark done so we don't fire later if user clears a block
      return;
    }
    autoStarted.current = true;
    const alreadyWritten = (Object.keys(draft.narrative) as (keyof ReportNarrative)[]).some(
      (k) => String(draft.narrative[k] ?? "").trim(),
    );
    if (alreadyWritten) {
      void applyTemplateToEmptyKeys([
        "envIntro",
        "acidSulphate",
        "floodAssessment",
        "noiseNuisances",
        "amenities",
        "popularDestinations",
        "marketAustralia",
        "marketState",
        "marketRegion",
        "marketLocality",
        "salesAnalysis",
        "disclaimer",
        "assumptions",
        "valuationApproach",
        "legalAccess",
        "physicalAccess",
        "encumbrancesSummary",
      ]);
      return;
    }
    // Remarks always from local builder when empty
    if (keys.includes("remarks")) {
      generateRemarksNow(false);
      keys = keys.filter((k) => k !== "remarks");
    }
    if (keys.length === 0) return;
    void applyTemplateToEmptyKeys(keys).then((patch) => {
      if (Object.keys(patch).length > 0) {
        setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
        setSource("template");
        setLastStatus("Filled empty blocks from inspection data. AI runs only when you ask.");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once after load when empty blocks exist
  }, [loaded, draft.inspectionId]);

  /** Always fills Remarks from local builder (Phil structure or generic template). */
  function generateRemarksNow(overwrite = true) {
    const opts = {
      salesCount: Array.isArray(draft.sales) ? draft.sales.length : 0,
      valueAmount:
        typeof draft.reportMeta?.valueAmount === "string"
          ? draft.reportMeta.valueAmount
          : "",
      brief: String(narrativeRef.current.brief ?? "").trim() || undefined,
      locationSentence: locationFacts().sentence || undefined,
    };
    try {
      const full = generateNarrative(draft.values, opts);
      const text = String(full.remarks ?? "").trim();
      if (!text) {
        setLastStatus("Remarks builder returned empty text.");
        toast.error("Remarks could not be generated");
        return false;
      }
      if (!overwrite && String(localRemarks || narrativeRef.current.remarks || "").trim()) {
        setLastStatus("Remarks already has text — not overwritten.");
        return false;
      }
      // Synchronous write: local textarea + draft narrative in one paint
      flushSync(() => {
        setLocalRemarks(text);
        setNarrative({ remarks: text });
      });
      narrativeRef.current = { ...narrativeRef.current, remarks: text };
      setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
      setSource("template");
      setLastStatus(`Remarks (${text.length} chars): ${text.slice(0, 160)}${text.length > 160 ? "…" : ""}`);
      toast.success("Remarks filled (local builder v36)");
      return true;
    } catch (err) {
      console.error("[remarks]", err);
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`Remarks failed: ${message}`);
      toast.error("Remarks failed", { description: message });
      return false;
    }
  }

  async function runNbhdSearch() {
    const settings = loadAiSettings();
    setBusy("neighbourhood");
    setNbhdAction("search");
    setLastStatus("Collecting measured amenities, transport and locality…");
    try {
      const incoming: NbhdClaim[] = [];
      const origin = await resolveSubjectOrigin();
      const facts = origin
        ? buildLocationFacts({ values: draft.values, coords: origin })
        : locationFacts();
      if (facts.sentence) {
        incoming.push(measuredClaim("city", facts.sentence, "Google geocode / measured centres"));
      }

      const suburb = String(draft.values["prop_suburb"] ?? "");
      const industrial = Boolean(String(draft.values["prop_type_industrial"] ?? "").trim());

      if (origin) {
        for (const line of nearestEmploymentCentreFacts(origin)) {
          incoming.push(measuredClaim("city", line, "measured centres"));
        }
      }

      if (isGoogleMapsConfigured() && origin) {
        const key = loadGoogleMapsKey();
        try {
          const nearby = await fetchNearbyAmenities({
            data: { apiKey: key, lat: origin.lat, lng: origin.lng, radiusM: 5000 },
          });
          let schoolPlaces = [
            ...(nearby.primary_school ?? []),
            ...(nearby.secondary_school ?? []),
            ...(nearby.school ?? []),
          ];
          let k12 = rankedK12Schools(origin, schoolPlaces);
          if (!k12.length || k12[0]!.d.km > 0.4 || !/\b(state school|state high|primary school|secondary)\b/i.test(k12[0]!.name)) {
            try {
              const found = await fetchPlaceTextSearch({
                data: {
                  apiKey: key,
                  query: "state school or state high school",
                  lat: origin.lat,
                  lng: origin.lng,
                  radiusM: 2000,
                },
              });
              schoolPlaces = [...schoolPlaces, ...(found.results ?? [])];
              k12 = rankedK12Schools(origin, schoolPlaces);
            } catch {
              /* text search optional */
            }
          }
          if (k12.length) {
            const nearest = k12[0]!;
            incoming.push(
              measuredClaim(
                "amenities",
                `There are ${k12.length} school${k12.length === 1 ? "" : "s"} within about five kilometres of the property. Nearest is ${nearest.name}, approximately ${nearest.d.label} ${nearest.d.dir} of the property.`,
              ),
            );
          }
          const universities = rankedUniversities(origin, nearby.university ?? []);
          if (universities.length) {
            const nearest = universities[0]!;
            incoming.push(
              measuredClaim(
                "amenities",
                `Nearest university or college is ${nearest.name}, approximately ${nearest.d.label} ${nearest.d.dir} of the property.`,
              ),
            );
          }
          const shop = nearby.supermarket?.[0] || nearby.shopping_mall?.[0];
          if (shop?.name && shop.lat != null && shop.lng != null) {
            const d = claimDistanceKm(origin, { lat: shop.lat, lng: shop.lng });
            incoming.push(
              measuredClaim(
                "amenities",
                `Nearest shopping is ${shop.name}, approximately ${d.label} ${d.dir} of the property.`,
              ),
            );
          } else if (shop?.name) {
            incoming.push(measuredClaim("amenities", `Nearest shopping recorded is ${shop.name}.`));
          }
          const station = nearby.train_station?.[0];
          if (station?.name && station.lat != null && station.lng != null) {
            const d = claimDistanceKm(origin, { lat: station.lat, lng: station.lng });
            incoming.push(
              measuredClaim(
                "transport",
                `${station.name} is approximately ${d.label} ${d.dir} of the property.`,
              ),
            );
          }
          const bus = nearby.bus_station?.[0] || nearby.transit_station?.[0];
          if (bus?.name && bus.lat != null && bus.lng != null) {
            const d = claimDistanceKm(origin, { lat: bus.lat, lng: bus.lng });
            incoming.push(
              measuredClaim(
                "transport",
                `A bus stop at ${bus.name} is approximately ${d.label} ${d.dir} of the property.`,
              ),
            );
          }
        } catch {
          /* Places optional */
        }

        const near = suburb || subjectAddressLine(draft.values) || "Queensland";
        try {
          const access = await fetchNearestMotorwayAccess({
            data: { apiKey: key, lat: origin.lat, lng: origin.lng, suburb: near },
          });
          const hit = access.access;
          if (hit) {
            const d = claimDistanceKm(origin, { lat: hit.lat, lng: hit.lng });
            const drive =
              hit.driveKm < 1
                ? `${Math.round(hit.driveKm * 1000)} metres`
                : `${hit.driveKm.toFixed(1)} kilometres`;
            incoming.push(
              measuredClaim(
                "transport",
                `The nearest freeway or motorway is ${hit.name}. The nearest on-ramp is approximately ${drive} driving distance (${d.label} ${d.dir} of the property).`,
              ),
            );
          }
        } catch {
          /* routes optional */
        }
        if (industrial) {
          for (const q of [`airport near ${near}`, `port near ${near}`]) {
            try {
              const found = await fetchPlaceTextSearch({
                data: { apiKey: key, query: q, lat: origin.lat, lng: origin.lng },
              });
              const hit = found.results[0];
              if (hit?.name && hit.lat != null && hit.lng != null) {
                const d = claimDistanceKm(origin, { lat: hit.lat, lng: hit.lng });
                incoming.push(
                  measuredClaim(
                    "transport",
                    `${hit.name} is approximately ${d.label} ${d.dir} of the property.`,
                  ),
                );
              }
            } catch {
              /* optional */
            }
          }
        }

        const hasLocMap = draft.photos.some((p) => p.slot === "map_location" && p.url);
        if (!hasLocMap) {
          try {
            const built = await buildSubjectLocationMap({
              apiKey: key,
              subject: {
                id: "pin-subject",
                label: subjectAddressLine(draft.values) || suburb || "Subject",
                shortLabel: "S",
                lat: origin.lat,
                lng: origin.lng,
                kind: "subject",
              },
            });
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ""));
              reader.onerror = () => reject(new Error("map read failed"));
              reader.readAsDataURL(built.file);
            });
            setPhotos((prev) => [
              ...prev.filter((p) => p.slot !== "map_location"),
              {
                id: "photo-map-location",
                slot: "map_location",
                caption: `Locality map — subject and ${built.centreName}`,
                url: dataUrl,
                kind: "map",
              },
            ]);
          } catch {
            /* map optional */
          }
        }
      }

      if (isAiConfigured(settings)) {
        setLastStatus("Searching suburb sources…");
        const payload = {
          settings: {
            provider: settings.provider,
            model: settings.model,
            apiKey: settings.apiKey,
            ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
          },
          suburb: suburb || String(draft.values["prop_address"] ?? "subject suburb"),
          city: String(draft.values["prop_lga"] ?? ""),
          address: subjectAddressLine(draft.values),
          estate:
            String(draft.reportMeta.nbhdEstateHint ?? "").trim() ||
            String(draft.values["nbhd_estate"] ?? ""),
        };
        try {
          const suburbResult = await searchNeighbourhoodFacts({
            data: { ...payload, part: "suburb" },
          });
          incoming.push(...parseNbhdClaims(suburbResult.raw));
        } catch (searchErr) {
          console.warn("[nbhd suburb]", searchErr);
        }
        setLastStatus("Searching estate sources…");
        try {
          const estateResult = await searchNeighbourhoodFacts({
            data: { ...payload, part: "estate" },
          });
          incoming.push(...parseNbhdClaims(estateResult.raw));
        } catch (estateErr) {
          console.warn("[nbhd estate]", estateErr);
        }
      } else if (incoming.length === 0) {
        toast.error("AI is not configured", {
          description: "Open Settings, add an API key, then search again.",
        });
      }

      const usable = incoming.filter((c) => claimUsable(c.text));
      const manual = draft.reportMeta.manualNarrative?.neighbourhood === true;
      if (manual) {
        const ok = window.confirm(
          "The neighbourhood has a manual edit. Replace the suburb notes with a fresh search?",
        );
        if (!ok) {
          toast.message("Existing suburb notes kept.");
          return;
        }
      }
      setMeta({ nbhdClaims: usable });
      refreshReferences({ nbhdClaims: usable });
      const estateN = usable.filter((c) => c.kind === "estate").length;
      setLastStatus(
        usable.length
          ? `Notes on file: ${usable.length}. Estate lines: ${estateN}. Untick what you do not want.`
          : "No suburb notes were returned.",
      );
      toast.message(
        usable.length ? `Prepared ${usable.length} suburb note(s)` : "No suburb notes found",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`Suburb search failed: ${message}`);
      toast.error("Suburb search failed", { description: message });
    } finally {
      setBusy(null);
      setNbhdAction(null);
    }
  }

  async function rewriteNeighbourhood() {
    const settings = loadAiSettings();
    if (!isAiConfigured(settings)) {
      toast.error("AI is not configured", {
        description: "Open Settings, add an API key, then try again.",
      });
      return;
    }
    if (draft.reportMeta.manualNarrative?.neighbourhood) {
      const ok = window.confirm(
        "This neighbourhood has a manual edit. Overwrite it with the rewrite from accepted notes?",
      );
      if (!ok) {
        toast.message("Manual neighbourhood kept.");
        return;
      }
    }
    const accepted = ((draft.reportMeta.nbhdClaims as NbhdClaim[] | undefined) ?? []).filter(
      (c) => c.accepted && c.text.trim() && claimUsable(c.text),
    );
    if (!accepted.length) {
      toast.error("Tick at least one suburb note first.");
      return;
    }
    setBusy("neighbourhood");
    setNbhdAction("rewrite");
    setLastStatus("Rewriting neighbourhood from accepted notes…");
    try {
      const facts = accepted
        .slice(0, 24)
        .map((c, i) => `${i + 1}. ${c.text.trim()}`)
        .join("\n");
      const built = buildBlockPrompt("neighbourhood", draft.values, {
        locationContext: `ACCEPTED FACTS. Weave every one of these into the paragraphs. Do not paste them as a trailing list:\n${facts}`,
      });
      const result = await completePrompt({
        data: {
          settings: {
            provider: settings.provider,
            model: settings.model,
            apiKey: settings.apiKey,
            ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
          },
          prompt: `${built.system}\n\n${built.prompt}`.slice(0, 14000),
        },
      });
      if (result.error || !result.text.trim()) {
        throw new Error(result.error || "No neighbourhood text was returned.");
      }
      const text = australianiseSpelling(result.text.trim());
      window.setTimeout(() => {
        setNarrative({ neighbourhood: text });
        narrativeRef.current = { ...narrativeRef.current, neighbourhood: text };
        setMeta({
          manualNarrative: {
            ...(draft.reportMeta.manualNarrative ?? {}),
            neighbourhood: false,
          },
        });
        setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
        setSource("ai");
        setLastStatus("Neighbourhood rewritten from accepted notes.");
        toast.success("Neighbourhood rewritten");
      }, 0);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`Rewrite failed: ${message}`);
      toast.error("Rewrite failed", { description: message });
    } finally {
      setBusy(null);
      setNbhdAction(null);
    }
  }

  async function generateFromTemplate() {
    setBusy("template");
    setLastStatus(null);
    try {
      const full = generateNarrative(draft.values, await narrativeOpts());
      setNarrative(full);
      narrativeRef.current = { ...narrativeRef.current, ...full };
      setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
      setSource("template");
      setLastStatus(
        `Template applied. Remarks length=${String(full.remarks ?? "").length}.`,
      );
      toast.success("Narrative filled from inspection data");
    } catch (err) {
      console.error("[template]", err);
      toast.error(err instanceof Error ? err.message : "Template failed");
    } finally {
      setBusy(null);
    }
  }

  /**
   * @param keys blocks to generate
   * @param overwrite when true (default for single-block), replace existing text
   * @param mode append keeps existing text, incorporate asks AI to combine it, replace writes new text
   */
  async function generateWithAi(
    keys: (keyof ReportNarrative)[] = BLOCKS.map((b) => b.key),
    overwrite = keys.length === 1,
    mode: "append" | "incorporate" | "replace" = "replace",
  ) {
    try {
    // Remarks never go through the AI RPC — always local structured text
    if (keys.length === 1 && keys[0] === "remarks") {
      generateRemarksNow(overwrite);
      return;
    }

    const settings = loadAiSettings();
    const opts =
      keys.length === 1 && keys[0] === "neighbourhood"
        ? {
            salesCount: Array.isArray(draft.sales) ? draft.sales.length : 0,
            valueAmount:
              typeof draft.reportMeta?.valueAmount === "string"
                ? draft.reportMeta.valueAmount
                : "",
            brief: String(narrativeRef.current.brief ?? "").trim() || undefined,
          }
        : await narrativeOpts();

    // If bulk includes remarks, fill it first locally
    if (keys.includes("remarks")) {
      generateRemarksNow(overwrite);
    }
    const remaining = keys.filter((k) => {
      if (k === "remarks" || k === "riskAnalysis" || k === "references") return false;
      if (k === "salesComments" || k === "valueReconciliation") return false;
      if (skipAiNarrativeBlock(draft.values, k)) return false;
      if (!overwrite && draft.reportMeta.manualNarrative?.[k]) return false;
      if (!overwrite && String(narrativeRef.current[k] ?? "").trim()) return false;
      return true;
    });
    const skipped = keys.filter((k) => skipAiNarrativeBlock(draft.values, k));
    if (skipped.length > 0) {
      const skipPatch = await applyTemplateToEmptyKeys(skipped);
      if (overwrite) {
        const full = generateNarrative(draft.values, opts);
        const forced: Partial<ReportNarrative> = {};
        for (const key of skipped) {
          if (String(full[key] ?? "").trim()) forced[key] = full[key];
        }
        if (Object.keys(forced).length > 0) setNarrative(forced);
      } else if (Object.keys(skipPatch).length === 0) {
        /* nothing to fill */
      }
    }
    if (remaining.length === 0) {
      if (skipped.length > 0) {
        setLastStatus("Filled inapplicable blocks from inspection data.");
      }
      return;
    }

    if (!isAiConfigured(settings)) {
      const emptyKeys = remaining.filter(
        (k) => overwrite || !String(narrativeRef.current[k] ?? "").trim(),
      );
      const patch = emptyKeys.length ? await applyTemplateToEmptyKeys(emptyKeys) : {};
      if (Object.keys(patch).length > 0) {
        setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
        setSource("template");
        setLastStatus(`Filled from inspection data: ${Object.keys(patch).join(", ")}.`);
        toast.message("Filled from inspection data");
      } else {
        toast.error("AI is not configured", {
          description: "Open Settings, add an API key, Save, then Test connection.",
        });
      }
      return;
    }

    setBusy(remaining.length === 1 ? remaining[0]! : "ai");
    setLastStatus("Generating…");
    const next: Partial<ReportNarrative> = {};
    const values = serializableValues(draft.values);
    let quotaHit = false;
    let quotaDetail = "";

    const applyInspectionFill = (keysToFill: (keyof ReportNarrative)[]) => {
      const full = generateNarrative(draft.values, opts);
      for (const key of keysToFill) {
        const fallback = String(full[key] ?? "").trim();
        if (!fallback) continue;
        if (overwrite || !String(narrativeRef.current[key] ?? "").trim() || !next[key]) {
          next[key] = fallback;
        }
      }
    };

    try {
      for (const key of remaining) {
        if (quotaHit) break;
        try {
          setLastStatus(`Generating “${key}”…`);
          if (
            key === "neighbourhood" &&
            neighbourhoodAssistEnabled(String(draft.values["prop_assignment"] ?? "")) &&
            !(draft.reportMeta.nbhdClaims ?? []).length
          ) {
            try {
              const suburb = String(draft.values["prop_suburb"] ?? "");
              const aiPayload = {
                settings: {
                  provider: settings.provider,
                  model: settings.model,
                  apiKey: settings.apiKey,
                  ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
                },
                suburb: suburb || String(draft.values["prop_address"] ?? "subject suburb"),
                city: String(draft.values["prop_lga"] ?? ""),
                address: subjectAddressLine(draft.values),
                estate:
                  String(draft.reportMeta.nbhdEstateHint ?? "").trim() ||
                  String(draft.values["nbhd_estate"] ?? ""),
              };
              const claims: NbhdClaim[] = [];
              for (const part of ["suburb", "estate"] as const) {
                setLastStatus(part === "suburb" ? "Searching suburb sources…" : "Searching estate sources…");
                const searched = await searchNeighbourhoodFacts({
                  data: { ...aiPayload, part },
                });
                claims.push(...parseNbhdClaims(searched.raw));
              }
              setMeta({ nbhdClaims: claims });
            } catch (searchErr) {
              console.warn("[nbhd search]", searchErr);
            }
          }
          const result = await generateNarrativeBlock({
            data: {
              settings: {
                provider: settings.provider,
                model: settings.model,
                apiKey: settings.apiKey,
                ...(settings.baseUrl ? { baseUrl: settings.baseUrl } : {}),
              },
              ...(mode === "incorporate" && String(narrativeRef.current[key] ?? "").trim()
                ? {
                    locationContext: `EXISTING VALUER TEXT (keep its facts and wording, then write one combined paragraph that replaces it):\n${String(narrativeRef.current[key]).trim()}`,
                  }
                : {}),
              blockKey: key,
              values,
              ...(key === "location"
                ? { locationContext: (await locationFactsResolved()).promptBlock }
                : {}),
              ...(key === "neighbourhood"
                ? { locationContext: await neighbourhoodContext(true) }
                : {}),
              ...(key === "marketAustralia"
                ? { locationContext: await marketContext("australia", true) }
                : {}),
              ...(key === "marketState"
                ? { locationContext: await marketContext("state", true) }
                : {}),
              ...(key === "marketRegion"
                ? { locationContext: await marketContext("region", true) }
                : {}),
              ...(key === "marketLocality"
                ? { locationContext: await marketContext("locality", true) }
                : {}),
              ...(key === "swotAnalysis"
                ? {
                    locationContext: (() => {
                      const claims = (draft.reportMeta.swotClaims ?? []).filter((c) => c.accepted);
                      if (!claims.length) return "ACCEPTED FACTS: none.";
                      return [
                        `ACCEPTED FACTS (${claims.length}). Cover each topic.`,
                        ...claims.map((c, i) => `${i + 1}. ${c.text}${c.source ? ` (${c.source})` : ""}`),
                      ].join("\n");
                    })(),
                  }
                : {}),
              ...(key === "titleSearchNarrative"
                ? {
                    locationContext: String(draft.values["title_search_text"] ?? "").slice(0, 14000),
                  }
                : {}),
            },
          });

          const text =
            typeof result === "string"
              ? result
              : result && typeof result === "object" && "text" in result
                ? String((result as { text: unknown }).text ?? "")
                : "";
          const blockError =
            result && typeof result === "object" && "error" in result
              ? String((result as { error?: unknown }).error ?? "")
              : "";
          if (blockError && !text.trim()) {
            throw new Error(blockError);
          }

          if (text.trim()) {
            const marketKey = key === "marketAustralia" || key === "marketState" || key === "marketRegion" || key === "marketLocality";
            const swotKey = key === "swotAnalysis";
            const claims = marketKey
              ? ((draft.reportMeta[`marketClaims${key === "marketAustralia" ? "Australia" : key === "marketState" ? "State" : key === "marketRegion" ? "Region" : "Locality"}` as keyof typeof draft.reportMeta] as NbhdClaim[] | undefined) ?? [])
              : swotKey
                ? ((draft.reportMeta.swotClaims ?? []) as NbhdClaim[])
                : [];
            const cited = marketKey || swotKey
              ? citeAcceptedNotes(text.trim(), claims, draft.values, swotKey ? "SWOT analysis" : "Market commentary")
              : text.trim();
            next[key] =
              key === "neighbourhood"
                ? ensureAcceptedFactsInProse(
                    text.trim(),
                    (draft.reportMeta.nbhdClaims as NbhdClaim[] | undefined) ?? [],
                  )
                : cited;
          } else applyInspectionFill([key]);
        } catch (err) {
          console.error("[narrative AI]", key, err);
          const message =
            err instanceof Error
              ? err.message
              : typeof err === "string"
                ? err
                : JSON.stringify(err);
          if (
            /permission-denied|spending limit|available credits|monthly spending|quota|insufficient.?credit/i.test(
              message,
            )
          ) {
            quotaHit = true;
            quotaDetail = message;
            applyInspectionFill(remaining);
            break;
          }
          applyInspectionFill([key]);
        }
      }

      const safe: Partial<ReportNarrative> = {};
      const current = narrativeRef.current;
      for (const [k, v] of Object.entries(next) as [keyof ReportNarrative, string][]) {
        if (!v.trim()) continue;
        const existing = String(current[k] ?? "").trim();
        const generated = australianiseSpelling(v);
        if (mode === "append" && existing) safe[k] = `${existing}\n\n${generated}`;
        else if (overwrite || !existing) safe[k] = generated;
      }

      if (Object.keys(safe).length > 0) {
        setNarrative(safe);
        narrativeRef.current = { ...narrativeRef.current, ...safe };
        const marketKeys = ["marketAustralia", "marketState", "marketRegion", "marketLocality"] as const;
        if (marketKeys.some((k) => safe[k])) {
          const collected = collectReportReferences(draft.reportMeta, draft.values, draft.reportMeta.reportReferences);
          const prose = Object.values({ ...narrativeRef.current, ...safe }).join("\n");
          const ticked = collected.map((ref) => {
            const author = ref.text.split(/[,(]/)[0]?.trim() ?? "";
            const year = ref.text.match(/\b(20\d{2}|19\d{2})\b/)?.[1] ?? "";
            const cited = author && year && new RegExp(`${author.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(?${year}\\)?`, "i").test(prose);
            return { ...ref, accepted: cited };
          });
          setMeta({ reportReferences: ticked });
        }
        setGeneratedAt(new Date().toLocaleTimeString("en-AU", { hour12: false }));
        if (quotaHit) {
          setSource("template");
          setLastStatus(
            `AI credits are used up. Filled from inspection data: ${Object.keys(safe).join(", ")}.`,
          );
          toast.message("AI credits used up — filled from inspection data");
        } else {
          setSource("ai");
          setLastStatus(`Updated: ${Object.keys(safe).join(", ")}.`);
          toast.success(
            remaining.length === 1
              ? `Generated “${remaining[0]}”`
              : "Narrative generated",
          );
        }
      } else if (quotaHit) {
        setSource("template");
        setLastStatus(
          "AI credits are used up. Use Regenerate from inspection data, or add credits in the AI provider account.",
        );
        toast.message("AI credits used up", {
          description: "Use Regenerate from inspection data. Narratives were not overwritten.",
        });
      } else {
        setLastStatus("Existing text was kept.");
      }
    } catch (err) {
      console.error("[narrative AI]", err);
      applyInspectionFill(remaining);
      if (Object.keys(next).length > 0) {
        setNarrative(next);
        narrativeRef.current = { ...narrativeRef.current, ...next };
        setSource("template");
        setLastStatus(`AI failed. Filled from inspection data: ${Object.keys(next).join(", ")}.`);
        toast.message("Filled from inspection data");
      } else {
        const message = err instanceof Error ? err.message : String(err);
        setLastStatus(`Failed: ${message}`);
        toast.error("Generation failed", { description: message });
      }
    } finally {
      setBusy(null);
    }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLastStatus(`Failed: ${message}`);
      toast.error("Generation failed", { description: message });
      setBusy(null);
    }
  }

  const aiBusy = busy === "ai" || (busy !== null && busy !== "template");
  const templateBusy = busy === "template";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">
            Narrative{" "}
            <span className="ml-1 text-[10px] font-normal text-muted-foreground">
              build 10dd1f6
            </span>
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Empty sections generate with AI once after the draft loads (Settings required). Saved text is never overwritten on reopen — use Regenerate or AI this block to replace a block.
            Insert canned appends a labelled paragraph; it does not replace the block. Edit any block before exporting the report.
            {generatedAt ? (
              <>
                {" "}
                Last generated {generatedAt}
                {source ? ` (${source === "ai" ? "AI" : "template"})` : ""}.
              </>
            ) : null}
          </p>
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={draft.reportMeta.includeInTextCitations !== false}
              onChange={(e) => setMeta({ includeInTextCitations: e.target.checked })}
            />
            Include in-text citations in the finished report
          </label>
          <p className="mt-1 text-xs text-muted-foreground">
            AI uses the provider in{" "}
            <Link to="/settings" className="font-medium text-primary underline-offset-2 hover:underline">
              Settings
            </Link>
            . Template does not need an API key.
          </p>
          {lastStatus ? (
            <p className="mt-2 rounded-md bg-muted px-2 py-1.5 text-xs text-foreground whitespace-pre-wrap break-words">
              {lastStatus}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={generateFromTemplate}
            className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60"
          >
            {templateBusy ? "Filling…" : "Regenerate from inspection data"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void generateWithAi(undefined, false)}
            className="rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {busy === "ai" ? "Generating with AI…" : "Generate with AI"}
          </button>
        </div>
      </div>

      {shawnExam ? (
        <div className="rounded-md border border-border bg-card p-4">
          <h3 className="text-sm font-semibold text-foreground">Bond assessment cover sheet</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Required for Bond submissions. Off by default. Tick to place it as the first page of this report only.
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-3.5 shrink-0 rounded border-input"
              checked={draft.reportMeta.includeAcademicCover === true}
              onChange={(e) => setMeta({ includeAcademicCover: e.target.checked })}
            />
            <span>Include the Bond assessment cover sheet</span>
          </label>
          {draft.reportMeta.includeAcademicCover ? (
            <PausedTextarea
              className="mt-3 min-h-64 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={draft.reportMeta.academicCoverText || defaultAcademicCoverText()}
              onCommit={(value) => setMeta({ academicCoverText: value })}
              placeholder="Edit the cover sheet text."
            />
          ) : null}
        </div>
      ) : null}

      {BLOCKS.map((block) => {
        const printedNumber = shawnExam ? printedBlockNumber(draft, block.key) : "";
        const blockLabel = printedNumber
          ? `${printedNumber} ${block.label.replace(/^\d+(?:\.\d+)*\s*/, "")}`
          : block.label;
        const rawStoredText =
          block.key === "remarks"
            ? localRemarks
            : String(draft.narrative[block.key] ?? "");
        const autoReliance =
          block.key === "disclaimer"
            ? buildPurposeAndReliance(draft.values, draft.reportMeta)
            : null;
        const isBlockPrinted = narrativePrints(draft.reportMeta, block.key, draft.values);
        const blockText =
          rawStoredText.trim()
            ? rawStoredText
            : block.key === "disclaimer" && isBlockPrinted
              ? String(draft.values["exam_limitations"] ?? "").trim() || (autoReliance?.text ?? "")
              : block.key === "assumptions" && isBlockPrinted
                ? String(draft.values["exam_assumptions"] ?? "").trim() || buildStandardAssumptions()
                : rawStoredText;
        return (
        <Fragment key={block.key}>
        {shawnExam && block.key === "valuationApproach" ? (
          <RiskRatingsPanel controller={controller} />
        ) : null}
        <div className="block">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{block.label}</span>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={narrativePrints(draft.reportMeta, block.key, draft.values)}
                  onChange={(e) =>
                    setMeta({
                      printNarrative: {
                        ...(draft.reportMeta.printNarrative ?? {}),
                        [block.key]: e.target.checked,
                      },
                    })
                  }
                  className="size-3.5 rounded border-input"
                />
                Include in printed report
              </label>
              <CannedCommentsBar
                section={block.key}
                currentText={blockText}
                selectedText={selectionByKey[block.key]}
                onApply={(next) => {
                  if (block.key === "remarks") setLocalRemarks(next);
                  setNarrative({ [block.key]: next });
                }}
              />
              {block.key === "highestBestUse" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      // Preserve existing Highest and Best Use text (including valuer edits)
                      // unless the valuer explicitly confirms replacement.
                      if (
                        blockText.trim()
                        && !window.confirm(
                          "This Highest and Best Use block already has text. Replace it with the generated 4-part statement?",
                        )
                      ) {
                        toast.message("Existing Highest and Best Use text kept.");
                        return;
                      }
                      const generated = buildFourPartHighestBestUse(draft.values, draft.reportMeta, draft.narrative);
                      setNarrative({ highestBestUse: generated });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), highestBestUse: false },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), highestBestUse: true },
                      });
                    }}
                    className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    title="Generate 4-part Highest and Best Use statement from entered zoning, overlays and market data"
                  >
                    Generate 4-part HBU
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (blockText.trim()) setNarrative({ highestBestUse: blockText });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), highestBestUse: true },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), highestBestUse: true },
                      });
                    }}
                    className="rounded-md border border-emerald-600/40 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                    title="Accept and preserve this Highest and Best Use text"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNarrative({ highestBestUse: "" });
                      setMeta({
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), highestBestUse: false },
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), highestBestUse: true },
                      });
                    }}
                    className="rounded-md border border-destructive/40 bg-card px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                    title="Delete and omit Highest and Best Use without affecting any other section"
                  >
                    Delete
                  </button>
                </>
              ) : null}
              {block.key === "disclaimer" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const res = buildPurposeAndReliance(draft.values, draft.reportMeta);
                      setNarrative({ disclaimer: res.text });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), disclaimer: false },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), disclaimer: true },
                      });
                    }}
                    className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    title="Regenerate Purpose and Reliance statement from stored inspection data"
                  >
                    Reset to generated
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (blockText.trim()) setNarrative({ disclaimer: blockText });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), disclaimer: true },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), disclaimer: true },
                      });
                    }}
                    className="rounded-md border border-emerald-600/40 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                    title="Accept and preserve this Purpose and Reliance text"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNarrative({ disclaimer: "" });
                      setMeta({
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), disclaimer: false },
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), disclaimer: true },
                      });
                    }}
                    className="rounded-md border border-destructive/40 bg-card px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                    title="Delete and omit Purpose and Reliance without affecting any other section"
                  >
                    Delete
                  </button>
                </>
              ) : null}
              {block.key === "assumptions" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setNarrative({ assumptions: buildStandardAssumptions() });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), assumptions: false },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), assumptions: true },
                      });
                    }}
                    className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    title="Reset to standard multi-paragraph Assumptions block"
                  >
                    Reset to standard
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (blockText.trim()) setNarrative({ assumptions: blockText });
                      setMeta({
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), assumptions: true },
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), assumptions: true },
                      });
                    }}
                    className="rounded-md border border-emerald-600/40 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                    title="Accept and preserve this Assumptions text"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNarrative({ assumptions: "" });
                      setMeta({
                        printNarrative: { ...(draft.reportMeta.printNarrative ?? {}), assumptions: false },
                        manualNarrative: { ...(draft.reportMeta.manualNarrative ?? {}), assumptions: true },
                      });
                    }}
                    className="rounded-md border border-destructive/40 bg-card px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                    title="Delete and omit Assumptions without affecting any other section"
                  >
                    Delete
                  </button>
                </>
              ) : null}
              {block.key === "salesComments" || block.key === "valueReconciliation" ? null : (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (block.key === "remarks") {
                    if (String(localRemarks || narrativeRef.current.remarks || "").trim()) {
                      setAiChoiceKey(block.key);
                      return;
                    }
                    generateRemarksNow(true);
                    return;
                  }
                  askBlockAi(block.key);
                }}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
              >
                {busy === block.key ? "Generating…" : "AI this block"}
              </button>
              )}
            </div>
          </div>
          <span className="mb-2 block text-sm text-muted-foreground">{block.hint}</span>
          {block.key === "disclaimer" && isBlockPrinted && !rawStoredText.trim() && autoReliance?.missingPurpose ? (
            <div className="mb-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
              Valuation purpose is not recorded in the inspection form. Enter it in the inspection form or edit the text below before issuing.
            </div>
          ) : null}
          {aiChoiceKey === block.key ? (
            <div className="mb-2 rounded-md border border-border bg-background p-3 text-sm">
              <p className="font-medium text-foreground">This block already has text.</p>
              <p className="mt-1 text-muted-foreground">
                Choose how the new text should be used. Nothing is replaced until you choose.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
                  onClick={() => {
                    const key = block.key;
                    setAiChoiceKey(null);
                    if (key === "remarks") return;
                    void generateWithAi([key], true, "append");
                  }}
                >
                  Add below existing text
                </button>
                <button
                  type="button"
                  className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
                  onClick={() => {
                    const key = block.key;
                    setAiChoiceKey(null);
                    if (key === "remarks") return;
                    void generateWithAi([key], true, "incorporate");
                  }}
                >
                  Combine with existing text
                </button>
                <button
                  type="button"
                  className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
                  onClick={() => {
                    const key = block.key;
                    setAiChoiceKey(null);
                    if (key === "remarks") {
                      generateRemarksNow(true);
                      return;
                    }
                    void generateWithAi([key], true, "replace");
                  }}
                >
                  Replace with new text
                </button>
                <button
                  type="button"
                  className="rounded-md px-2.5 py-1 text-xs text-muted-foreground"
                  onClick={() => setAiChoiceKey(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          <NarrativeField
            narrativeKey={block.key}
            value={blockText}
            rows={
              block.key === "salesComments" || block.key === "valueReconciliation"
                ? 16
                : block.key === "remarks"
                  ? 12
                  : 7
            }
            onCommit={(val) => {
              if (block.key === "remarks") setLocalRemarks(val);
              setNarrative({ [block.key]: val });
              setMeta({
                manualNarrative: {
                  ...(draft.reportMeta.manualNarrative ?? {}),
                  [block.key]: true,
                },
              });
            }}
            onSelectText={(sel) => {
              if (sel.trim()) setSelectionByKey((prev) => ({ ...prev, [block.key]: sel }));
            }}
          />
          {block.key === "neighbourhood" &&
          (neighbourhoodAssistEnabled(String(draft.values["prop_assignment"] ?? "")) ||
            shawnExam) ? (
            <div className="mt-2 space-y-2 rounded-md border border-amber-300/80 bg-amber-50 p-3 dark:bg-amber-950/30">
              <p className="text-xs font-medium text-foreground">
                Suburb notes. Search first, tick the lines you accept, then rewrite the
                paragraph. Unticked lines stay in this working box and do not print.
              </p>
              <label className="block text-xs text-foreground">
                Named estate (optional — improves the estate search)
                <input
                  value={String(draft.reportMeta.nbhdEstateHint ?? "")}
                  onChange={(e) => setMeta({ nbhdEstateHint: e.target.value })}
                  className="mt-1 w-full rounded-md border border-input bg-card px-2 py-1 text-xs"
                  placeholder="e.g. Highland Reserve"
                />
              </label>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runNbhdSearch()}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium disabled:opacity-60"
              >
                {nbhdAction === "search" ? "Searching…" : "Find suburb notes"}
              </button>
              {NBHD_CLAIM_GROUPS.map((group) => {
                const rows = ((draft.reportMeta.nbhdClaims as NbhdClaim[] | undefined) ?? []).filter(
                  (c) => c.kind === group.kind,
                );
                if (!rows.length) return null;
                return (
                  <div key={group.kind} className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.label}
                    </p>
                    {rows.map((claim, index) => (
                <label
                  key={claim.id || `${group.kind}-${index}`}
                  className="flex items-start gap-2 rounded bg-amber-100/80 px-2 py-1.5 text-xs dark:bg-amber-900/40"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 shrink-0 rounded border-input"
                    checked={claim.accepted}
                    onChange={(e) =>
                      setMeta({
                        nbhdClaims: (draft.reportMeta.nbhdClaims as NbhdClaim[]).map((c) =>
                          c.id === claim.id ? { ...c, accepted: e.target.checked } : c,
                        ),
                      })
                    }
                  />
                  <span>
                    <span className="font-medium capitalize">{claim.kind}. </span>
                    {claim.text}
                    {claim.source ? (
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {claim.source}
                      </span>
                    ) : null}
                  </span>
                </label>
                    ))}
                  </div>
                );
              })}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  void rewriteNeighbourhood();
                }}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium disabled:opacity-60"
              >
                {nbhdAction === "rewrite" ? "Rewriting…" : "Rewrite neighbourhood with accepted facts"}
              </button>
            </div>
          ) : null}
          {block.key === "zoningPurpose" && shawnExam ? (
            <OverlayAnalysesWorkspace
              values={draft.values}
              photos={draft.photos}
              analyses={draft.reportMeta.overlayAnalyses ?? []}
              onChange={(next) => setMeta({ overlayAnalyses: next })}
            />
          ) : null}
          {block.key === "swotAnalysis" &&
          (neighbourhoodAssistEnabled(String(draft.values["prop_assignment"] ?? "")) ||
            shawnExam) &&
          (Boolean(String(draft.values["prop_type_commercial"] ?? "").trim()) ||
            Boolean(String(draft.values["prop_type_industrial"] ?? "").trim())) ? (
            <div className="mt-2 space-y-2 rounded-md border border-amber-300/80 bg-amber-50 p-3 dark:bg-amber-950/30">
              <p className="text-xs font-medium text-foreground">
                SWOT notes. Search first, tick the lines you accept, then rewrite. Unticked lines stay in this working box and do not print.
              </p>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runSwotSearch()}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
              >
                {busy === "swotAnalysis" ? "Searching…" : "Find SWOT notes"}
              </button>
              {((draft.reportMeta.swotClaims ?? []) as NbhdClaim[]).map((claim) => (
                <label
                  key={claim.id}
                  className="flex items-start gap-2 rounded bg-amber-100/80 px-2 py-1.5 text-xs dark:bg-amber-900/40"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 shrink-0 rounded border-input"
                    checked={claim.accepted}
                    onChange={(e) => {
                      setMeta({
                        swotClaims: ((draft.reportMeta.swotClaims ?? []) as NbhdClaim[]).map((c) =>
                          c.id === claim.id ? { ...c, accepted: e.target.checked } : c,
                        ),
                      });
                    }}
                  />
                  <span>
                    {claim.text}
                    {claim.source ? (
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {claim.source}
                      </span>
                    ) : null}
                  </span>
                </label>
              ))}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void generateWithAi(["swotAnalysis"])}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
              >
                Rewrite SWOT with accepted facts
              </button>
            </div>
          ) : null}
          {marketAssistFor(block.key) &&
          (neighbourhoodAssistEnabled(String(draft.values["prop_assignment"] ?? "")) ||
            shawnExam) ? (
            <div className="mt-2 space-y-2 rounded-md border border-amber-300/80 bg-amber-50 p-3 dark:bg-amber-950/30">
              <p className="text-xs font-medium text-foreground">
                {marketAssistFor(block.key)!.heading} Unticked lines stay in this working box
                and do not print.
              </p>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runMarketSearch(marketAssistFor(block.key)!.scale)}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
              >
                {busy === block.key
                  ? "Searching…"
                  : marketAssistFor(block.key)!.findLabel}
              </button>
              {marketClaims(marketAssistFor(block.key)!.scale).map((claim) => (
                <label
                  key={claim.id}
                  className="flex items-start gap-2 rounded bg-amber-100/80 px-2 py-1.5 text-xs dark:bg-amber-900/40"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 shrink-0 rounded border-input"
                    checked={claim.accepted}
                    onChange={(e) => {
                      const row = marketAssistFor(block.key)!;
                      setMeta({
                        [row.metaKey]: marketClaims(row.scale).map((c) =>
                          c.id === claim.id ? { ...c, accepted: e.target.checked } : c,
                        ),
                      });
                    }}
                  />
                  <span>
                    {claim.text}
                    {claim.source ? (
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {claim.source}
                      </span>
                    ) : null}
                  </span>
                </label>
              ))}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void generateWithAi([block.key])}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
              >
                {marketAssistFor(block.key)!.rewriteLabel}
              </button>
            </div>
          ) : null}
          {block.key === "references" &&
          (neighbourhoodAssistEnabled(String(draft.values["prop_assignment"] ?? "")) ||
            shawnExam) ? (
            <div className="mt-2 space-y-2 rounded-md border border-amber-300/80 bg-amber-50 p-3 dark:bg-amber-950/30">
              <p className="text-xs font-medium text-foreground">
                Sources used in the report. Each line names the publisher and, where available, the page address so the source can be located. Tick to print.
              </p>
              <div className="flex gap-2">
                {(["harvard", "apa"] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => {
                      const items = reformatReferences(
                        (draft.reportMeta.reportReferences as ReportReference[] | undefined) ?? [],
                        style,
                      );
                      flushSync(() => {
                        setMeta({ referenceStyle: style, reportReferences: items });
                        setNarrative({ references: referencesProse(items) });
                      });
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      (draft.reportMeta.referenceStyle ?? "harvard") === style
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card"
                    }`}
                  >
                    {style === "harvard" ? "Harvard" : "APA"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={collectReferencesNow}
                className="rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium"
              >
                Collect sources from report
              </button>
              {((draft.reportMeta.reportReferences as ReportReference[] | undefined) ?? [])
                .length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No sources on file yet. Only sources that are cited in the report notes are listed. Run Find notes on 5.2 or 6.1–6.4 first, accept the notes that are used, then collect again.
                </p>
              ) : null}
              {(((draft.reportMeta.reportReferences as ReportReference[] | undefined) ??
                []) as ReportReference[]).map((item) => (
                <label
                  key={item.id}
                  className="flex items-start gap-2 rounded bg-amber-100/80 px-2 py-1.5 text-xs dark:bg-amber-900/40"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3.5 shrink-0 rounded border-input"
                    checked={item.accepted !== false}
                    onChange={(e) => {
                      const next = (
                        (draft.reportMeta.reportReferences as ReportReference[] | undefined) ??
                        []
                      ).map((r) =>
                        r.id === item.id ? { ...r, accepted: e.target.checked } : r,
                      );
                      applyReferences(next);
                    }}
                  />
                  <span>{item.text}</span>
                </label>
              ))}
            </div>
          ) : null}
        </div>
        </Fragment>
        );
      })}
      {shawnExam ? (
        <div className="rounded-md border border-border bg-card p-4">
          <h3 className="text-sm font-semibold text-foreground">Review of learning outcomes</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Assignment only. Write this yourself. It is not generated, and it does not print on any other report type. About one page.
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-3.5 shrink-0 rounded border-input"
              checked={draft.reportMeta.printNarrative?.assignmentReflection === true}
              onChange={(e) =>
                setMeta({
                  printNarrative: {
                    ...draft.reportMeta.printNarrative,
                    assignmentReflection: e.target.checked,
                  },
                })
              }
            />
            <span>Include this section in the assignment report</span>
          </label>
          <PausedTextarea
            className="mt-3 min-h-64 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={draft.narrative.assignmentReflection}
            onCommit={(value) => setNarrative({ assignmentReflection: value })}
            placeholder="How you approached the assignment, what was difficult, what you learned, and the skills you gained."
          />
        </div>
      ) : null}
    </div>
  );
}

function NarrativeField({
  narrativeKey,
  value,
  rows,
  onCommit,
  onSelectText,
}: {
  narrativeKey?: string;
  value: string;
  rows: number;
  onCommit: (value: string) => void;
  onSelectText: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  const latest = useRef(value);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  useEffect(() => {
    if (focused.current) return;
    latest.current = value;
    setText(value);
  }, [value]);

  function commit(next: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    commitRef.current(next);
  }

  useFlushPendingText(
    () => commit(latest.current),
    () => timer.current !== null,
  );

  return (
    <textarea
      data-narrative-key={narrativeKey}
      value={text}
      rows={rows}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const next = e.target.value;
        latest.current = next;
        setText(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => commit(next), 400);
      }}
      onBlur={() => {
        focused.current = false;
        commit(latest.current);
      }}
      onSelect={(e) => {
        const el = e.currentTarget;
        onSelectText(el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0));
      }}
      className="w-full rounded-md border border-input bg-card px-3 py-2.5 text-sm leading-relaxed text-foreground outline-none focus:ring-2 focus:ring-ring"
    />
  );
}

