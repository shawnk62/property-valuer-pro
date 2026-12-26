/**
 * Data model for the Australian / Queensland development feasibility engine.
 *
 * Conventions
 * - All money amounts are AUD.
 * - Revenue prices and capitalised values are GST-INCLUSIVE where GST applies.
 * - All cost inputs are EX-GST (input tax credits are assumed claimable).
 * - Percentages are stored as percent numbers (e.g. 20 means 20%), not decimals.
 * - Months are integer project months; month 0 is the project start month.
 */

export type DevelopmentType = "residential" | "commercial" | "mixed-use";

/** GST treatment of a sale / realisation. */
export type GstBasis = "standard" | "margin-scheme" | "exempt";

export type DrawdownCurve = "s-curve" | "linear" | "front-loaded" | "back-loaded";

export type LandTaxEntity = "company-trust" | "individual" | "exempt";

/** Revenue from selling completed product (lots, dwellings, strata units, commercial stock). */
export interface BuildToSellItem {
  kind: "build-to-sell";
  name: string;
  /** e.g. "lot", "townhouse", "apartment", "commercial-strata", "industrial". */
  category: string;
  count: number;
  /** Area per unit (m²). Used when pricePerM2 is supplied. */
  areaM2?: number;
  /** GST-inclusive price per unit. Takes precedence over pricePerM2. */
  pricePerUnit?: number;
  /** GST-inclusive price per m² of areaM2. */
  pricePerM2?: number;
  gstBasis: GstBasis;
  /** Number of units pre-sold (for pre-sale debt cover). */
  presaleCount?: number;
  startSaleMonth?: number;
  /** Sales rate used to spread marketing spend. Settlements still occur at settlementMonth. */
  salesPerMonth?: number;
  /** Month sale proceeds are received. */
  settlementMonth: number;
}

/** Revenue from retaining and capitalising completed income-producing product. */
export interface BuildToHoldItem {
  kind: "build-to-hold";
  name: string;
  category: string;
  nlaM2: number;
  grossRentPerM2Pa: number;
  outgoingsPerM2Pa?: number;
  /** Capitalisation rate, percent (e.g. 6.5). */
  capRatePct: number;
  /** Structural vacancy allowance, percent of gross rent. */
  vacancyPct?: number;
  /** Rent-free / incentive allowance in months of gross rent, deducted from value. */
  leasingIncentiveMonths?: number;
  /** Letting fee, percent of annual gross rent, deducted from value. */
  lettingFeePct?: number;
  /** Month the completed asset is realised (sold or valued as complete). */
  completionMonth: number;
  valuationGstBasis: GstBasis;
}

export type RevenueItem = BuildToSellItem | BuildToHoldItem;

export interface LandInputs {
  purchasePrice: number;
  settlementMonth?: number;
  legalAndDueDiligence?: number;
  /** If omitted, QLD transfer duty is calculated automatically. */
  transferDutyOverride?: number;
  isForeignAcquirer?: boolean;
  /**
   * Whether the land is "residential land" for Additional Foreign Acquirer Duty.
   * Defaults to true unless the development type is commercial.
   */
  residentialLandForAfad?: boolean;
  /** Land cost used for the GST margin scheme. Defaults to purchasePrice. */
  originalLandCostForMarginScheme?: number;
}

export interface ConstructionInputs {
  /** Lump-sum base build cost (ex-GST). Takes precedence over ratePerM2. */
  baseCost?: number;
  ratePerM2?: number;
  /** GFA used with ratePerM2. Defaults to the study site GFA when evaluated through a study. */
  gfaM2?: number;
  siteworksAndCivil?: number;
  contingencyPct?: number;
  startMonth?: number;
  durationMonths?: number;
  drawdownCurve?: DrawdownCurve;
  /** Annual cost escalation, percent. Applied in the monthly DCF only. */
  escalationPctPa?: number;
}

export interface ConsultantItems {
  architect?: number;
  planner?: number;
  engineers?: number;
  qs?: number;
  pm?: number;
  legal?: number;
  valuation?: number;
  other?: number;
}

export interface ConsultantInputs {
  /** Percent of construction cost excluding contingency. Used when no itemised amounts are given. */
  feePctOfConstruction?: number;
  items?: ConsultantItems;
}

export interface StatutoryInputs {
  councilDaBaFees?: number;
  /** Total infrastructure charges. Takes precedence over ratePerDwelling. */
  infrastructureCharges?: number;
  infrastructureRatePerDwelling?: number;
  /** Dwelling / lot count for infrastructure charges. Defaults to total build-to-sell units plus one per hold item. */
  dwellingCount?: number;
  /** If omitted, QLeave is 0.75% of ex-GST construction cost (incl. contingency) when that cost exceeds $150,000. */
  qleaveOverride?: number;
}

export interface HoldingInputs {
  councilRatesPa?: number;
  waterRatesPa?: number;
  insurancePa?: number;
  securityAndMaintenancePa?: number;
  landTaxEntity?: LandTaxEntity;
  /** Taxable land value. Defaults to the land purchase price. */
  landValueForTax?: number;
  /** Annual land tax override. */
  landTaxOverride?: number;
  isForeignOwner?: boolean;
}

export interface SellingInputs {
  agentCommissionPct?: number;
  marketingBudget?: number;
  legalPerSale?: number;
}

export interface FundingInputs {
  /** Equity contributed before senior debt is drawn. If omitted, required equity is auto-calculated above the senior debt facility limit. Explicit 0 is honoured. */
  equityContribution?: number;
  /** Senior debt cap as % of Net GRV. Omitted = unconstrained. */
  seniorDebtMaxLvrPct?: number;
  /** Senior debt cap as % of TDC excluding finance. Omitted = unconstrained. */
  seniorDebtMaxLtcPct?: number;
  interestRatePa?: number;
  lineFeePctPa?: number;
  establishmentFeePct?: number;
  valuationAndQsFees?: number;
  /** DCF: capitalise interest and line fees into the loan (default true). If false they are paid in cash monthly. */
  capitaliseInterest?: boolean;
  presaleDebtCoverTargetPct?: number;
}

export interface HurdleInputs {
  targetMdcPct?: number;
  targetIrrPaPct?: number;
  discountRatePaPct?: number;
}

export interface ProgramInputs {
  /** If omitted, derived from the latest settlement / completion / construction end. */
  totalMonths?: number;
  /** Project start month, 1 = January ... 12 = December. Default 7 (July), so 30 June falls at months 12, 24, ... */
  startCalendarMonth?: number;
  /** DCF: months between paying / collecting GST and the BAS settlement. Default 0. */
  gstCashFlowLagMonths?: number;
}

export interface FeasibilityScenario {
  id: string;
  name: string;
  developmentType: DevelopmentType;
  revenueItems: RevenueItem[];
  land: LandInputs;
  construction: ConstructionInputs;
  consultants?: ConsultantInputs;
  statutory?: StatutoryInputs;
  holding?: HoldingInputs;
  selling?: SellingInputs;
  funding?: FundingInputs;
  hurdles?: HurdleInputs;
  program?: ProgramInputs;
}

export interface SitePlanningEnvelope {
  address?: string;
  siteAreaM2?: number;
  zoning?: string;
  maxHeight?: string;
  fsr?: number;
  gfaM2?: number;
  nsaM2?: number;
  efficiencyRatio?: number;
}

export interface FeasibilityStudy {
  id: string;
  name: string;
  /** @deprecated Use linkedInspectionId. Kept so early drafts that stored inspectionId still load. */
  inspectionId?: string;
  /** Existing inspection / valuation report this study is linked to. Null when unlinked. */
  linkedInspectionId?: string | null;
  /** Display label (usually the property address) of the linked inspection. */
  linkedInspectionLabel?: string | null;
  /** Optional copy of site and evidence taken from the linked inspection at link time. */
  linkedInspectionSnapshot?: LinkedInspectionSnapshot | null;
  site: SitePlanningEnvelope;
  scenarios: FeasibilityScenario[];
}

/** One row in the inspection picker used to link a feasibility study to an existing report. */
export interface InspectionPickerItem {
  inspectionId: string;
  label: string;
  address?: string;
  suburb?: string;
  status?: string;
  updatedAt?: string;
}

export interface LinkedComparableSnapshot {
  id: string;
  address: string;
  saleDate?: string;
  salePrice?: number;
  landAreaM2?: number;
  isListing?: boolean;
  comments?: string;
}

export interface LinkedLeaseSnapshot {
  id: string;
  address: string;
  netRentPa?: number;
  areaM2?: number;
  netRentPerM2Pa?: number;
  leaseDate?: string;
  comments?: string;
}

/**
 * Site, planning and market evidence imported from an existing inspection / valuation report.
 * Phase 2/3 maps Supabase inspection rows and report drafts into this shape.
 */
export interface LinkedInspectionSnapshot {
  inspectionId: string;
  label: string;
  capturedAt?: string;
  address?: string;
  suburb?: string;
  state?: string;
  postcode?: string;
  lotPlan?: string;
  localGovernmentArea?: string;
  siteAreaM2?: number;
  zoning?: string;
  zoningDescription?: string;
  planningScheme?: string;
  comparableSales?: LinkedComparableSnapshot[];
  landSales?: LinkedComparableSnapshot[];
  leaseEvidence?: LinkedLeaseSnapshot[];
}
