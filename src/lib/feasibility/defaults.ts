import type {
  BuildToHoldItem,
  BuildToSellItem,
  DevelopmentType,
  FeasibilityScenario,
  FeasibilityStudy,
  GstBasis,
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
 * - QLeave: 0.75% of ex-GST construction cost when that cost exceeds $150,000
 * - land tax: company / trustee scale (liable from $350,000 taxable value)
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
} as const;

/** Residential new-stock sales commonly use the GST margin scheme; commercial realisations are usually standard-rated or going-concern exempt. */
export function defaultGstBasis(
  developmentType: DevelopmentType,
  kind: "build-to-sell" | "build-to-hold",
): GstBasis {
  if (kind === "build-to-hold") return developmentType === "residential" ? "standard" : "exempt";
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
    completionMonth: 18,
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
    ...partial,
  };
}
