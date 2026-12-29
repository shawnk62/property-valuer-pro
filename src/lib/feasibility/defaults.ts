import type {
  BuildToHoldItem,
  BuildToSellItem,
  DevelopmentType,
  FeasibilityScenario,
  FeasibilityStudy,
  GstBasis,
  RevenueItem,
} from "./types";

export const DEFAULT_HURDLES = {
  targetMdcPct: 20,
  targetIrrPaPct: 18,
  discountRatePaPct: 15,
} as const;

/**
 * Common Queensland development assumptions used when a new scenario is created.
 * Statutory amounts left undefined are auto-calculated:
 * - transfer duty: QLD standard (non-home) rates, plus 8% AFAD only if flagged foreign
 * - QLeave: 0.575% of ex-GST base build + civil cost (excl. contingency) when $150,000 or more
 * - land tax: company / trustee scale (liable from $350,000 taxable value; absentee scale for foreign individuals)
 */
export const DEFAULT_ASSUMPTIONS = {
  contingencyPct: 5,
  consultantFeePctOfConstruction: 10,
  agentCommissionPct: 2.5,
  seniorDebtMaxLvrPct: 65,
  seniorDebtMaxLtcPct: 75,
  interestRatePa: 8,
  landTaxEntity: "company-trust",
  startCalendarMonth: 7,
  drawdownCurve: "s-curve",
  lettingUpVacancyMonths: 3,
  leasingIncentiveMonths: 6,
  lettingFeePct: 12,
} as const;

/**
 * Default GST basis by development type and revenue kind.
 * - Build-to-hold: "exempt" (retained assets are valued ex-GST with no sale GST; sold investment assets usually sell as going concerns).
 * - Build-to-sell commercial: "standard" (1/11th).
 * - Build-to-sell residential / mixed-use: "margin-scheme".
 */
export function defaultGstBasis(
  developmentType: DevelopmentType,
  kind: "build-to-sell" | "build-to-hold",
): GstBasis {
  if (kind === "build-to-hold") return "exempt";
  if (developmentType === "commercial") return "standard";
  return "margin-scheme";
}

export function createDefaultSellItem(
  developmentType: DevelopmentType,
  partial: Partial<BuildToSellItem> & Pick<BuildToSellItem, "name">,
): BuildToSellItem {
  return {
    kind: "build-to-sell",
    category: developmentType === "commercial" ? "commercial" : "townhouse",
    count: 1,
    gstBasis: defaultGstBasis(developmentType, "build-to-sell"),
    settlementMonth: 18,
    ...partial,
  };
}

export function createDefaultHoldItem(
  developmentType: DevelopmentType,
  partial: Partial<BuildToHoldItem> & Pick<BuildToHoldItem, "name">,
): BuildToHoldItem {
  return {
    kind: "build-to-hold",
    category: "commercial",
    nlaM2: 0,
    grossRentPerM2Pa: 0,
    capRatePct: 6.5,
    lettingUpVacancyMonths: DEFAULT_ASSUMPTIONS.lettingUpVacancyMonths,
    leasingIncentiveMonths: DEFAULT_ASSUMPTIONS.leasingIncentiveMonths,
    lettingFeePct: DEFAULT_ASSUMPTIONS.lettingFeePct,
    completionMonth: 18,
    disposition: "retain",
    valuationGstBasis: defaultGstBasis(developmentType, "build-to-hold"),
    ...partial,
  };
}

export function createDefaultScenario(
  partial: Partial<FeasibilityScenario> & Pick<FeasibilityScenario, "id" | "name">,
): FeasibilityScenario {
  const base: FeasibilityScenario = {
    id: partial.id,
    name: partial.name,
    developmentType: "residential",
    revenueItems: [],
    land: {
      purchasePrice: 0,
      settlementMonth: 0,
      isForeignAcquirer: false,
    },
    construction: {
      startMonth: 3,
      durationMonths: 12,
      drawdownCurve: DEFAULT_ASSUMPTIONS.drawdownCurve,
      contingencyPct: DEFAULT_ASSUMPTIONS.contingencyPct,
    },
    consultants: { feePctOfConstruction: DEFAULT_ASSUMPTIONS.consultantFeePctOfConstruction },
    statutory: {},
    holding: { landTaxEntity: DEFAULT_ASSUMPTIONS.landTaxEntity, isForeignOwner: false },
    selling: { agentCommissionPct: DEFAULT_ASSUMPTIONS.agentCommissionPct },
    funding: {
      interestRatePa: DEFAULT_ASSUMPTIONS.interestRatePa,
      capitaliseInterest: true,
      seniorDebtMaxLvrPct: DEFAULT_ASSUMPTIONS.seniorDebtMaxLvrPct,
      seniorDebtMaxLtcPct: DEFAULT_ASSUMPTIONS.seniorDebtMaxLtcPct,
    },
    hurdles: { ...DEFAULT_HURDLES },
    program: { startCalendarMonth: DEFAULT_ASSUMPTIONS.startCalendarMonth, gstCashFlowLagMonths: 0 },
  };
  return { ...base, ...partial };
}

export function createDefaultStudy(
  partial: Partial<FeasibilityStudy> & Pick<FeasibilityStudy, "id" | "name">,
): FeasibilityStudy {
  return {
    site: {},
    scenarios: [],
    linkedInspectionId: null,
    linkedInspectionLabel: null,
    linkedInspectionSnapshot: null,
    presetOrigin: null,
    ...partial,
  };
}

function normalizeRevenueItem(item: RevenueItem): RevenueItem {
  if (item.kind === "build-to-hold") {
    return {
      ...item,
      disposition: item.disposition ?? "retain",
      valuationGstBasis: item.valuationGstBasis ?? "exempt",
    };
  }
  return {
    ...item,
    gstBasis: item.gstBasis ?? "standard",
  };
}

function normalizeScenario(raw: FeasibilityScenario): FeasibilityScenario {
  return {
    ...raw,
    developmentType: raw.developmentType ?? "residential",
    revenueItems: Array.isArray(raw.revenueItems) ? raw.revenueItems.map(normalizeRevenueItem) : [],
    land: {
      settlementMonth: 0,
      isForeignAcquirer: false,
      ...(raw.land ?? {}),
      purchasePrice: raw.land?.purchasePrice ?? 0,
    },
    construction: {
      startMonth: 3,
      durationMonths: 12,
      drawdownCurve: DEFAULT_ASSUMPTIONS.drawdownCurve,
      contingencyPct: DEFAULT_ASSUMPTIONS.contingencyPct,
      ...(raw.construction ?? {}),
    },
    consultants: raw.consultants ?? { feePctOfConstruction: DEFAULT_ASSUMPTIONS.consultantFeePctOfConstruction },
    statutory: raw.statutory ?? {},
    holding: {
      landTaxEntity: DEFAULT_ASSUMPTIONS.landTaxEntity,
      isForeignOwner: false,
      ...(raw.holding ?? {}),
    },
    selling: raw.selling ?? { agentCommissionPct: DEFAULT_ASSUMPTIONS.agentCommissionPct },
    funding: {
      interestRatePa: DEFAULT_ASSUMPTIONS.interestRatePa,
      capitaliseInterest: true,
      ...(raw.funding ?? {}),
    },
    hurdles: {
      ...DEFAULT_HURDLES,
      ...(raw.hurdles ?? {}),
    },
    program: {
      startCalendarMonth: DEFAULT_ASSUMPTIONS.startCalendarMonth,
      gstCashFlowLagMonths: 0,
      ...(raw.program ?? {}),
    },
  };
}

/**
 * Normalises a loaded FeasibilityStudy (including older saved JSON) so new fields
 * have safe defaults and deprecated keys (like `inspectionId`) are migrated cleanly.
 */
export function normalizeFeasibilityStudy(raw: FeasibilityStudy): FeasibilityStudy {
  const linkedInspectionId = raw.linkedInspectionId ?? raw.inspectionId ?? null;
  const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios.map(normalizeScenario) : [];
  return {
    ...raw,
    name: raw.name || "Untitled Feasibility",
    linkedInspectionId,
    linkedInspectionLabel: raw.linkedInspectionLabel ?? null,
    linkedInspectionSnapshot: raw.linkedInspectionSnapshot ?? null,
    presetOrigin: raw.presetOrigin ?? null,
    site: raw.site && typeof raw.site === "object" ? { ...raw.site } : {},
    scenarios,
  };
}
