/**
 * Shared project model: resolves a scenario into revenue lines, cost totals and timing.
 * Used by both the static engine and the monthly DCF engine so the two agree on inputs.
 */

import { finite, gstOnSale, nonNegative, qldLandTax, qldTransferDuty, qleaveLevy } from "./qldStatutory";
import type {
  BuildToHoldItem,
  BuildToSellItem,
  DrawdownCurve,
  FeasibilityScenario,
  GstBasis,
  HoldDisposition,
  RevenueItem,
} from "./types";

export interface ResolvedContext {
  /** Study-level GFA, used when construction or commercial infrastructure is priced per m² and the scenario has no GFA. */
  studyGfaM2?: number;
  /** Study-level site area, used for residual land rates. */
  siteAreaM2?: number;
}

export interface RevenueLine {
  name: string;
  kind: RevenueItem["kind"];
  category: string;
  /** Disposition for build-to-hold items ("retain" vs "sell"). Undefined for build-to-sell. */
  disposition?: HoldDisposition;
  /** True for build-to-sell items and build-to-hold items with disposition === "sell". */
  isSold: boolean;
  /** True when ATO GST-at-settlement withholding applies (new residential premises / potential residential land). */
  isResidentialWithholding: boolean;
  /** Number of sale transactions / units represented. */
  units: number;
  grossValue: number;
  gstBasis: GstBasis;
  allocatedLandCost: number;
  gst: number;
  /** GST-inclusive presale value (kept for reference). */
  presaleValue: number;
  /** Ex-GST presale value (used for presale debt cover against ex-GST peak debt). */
  presaleNetValue: number;
  realisationMonth: number;
  marketingStartMonth: number;
}

export interface RevenueSummary {
  lines: RevenueLine[];
  /** Gross realisation value (build-to-sell GST-inclusive; retained build-to-hold ex-GST). */
  grv: number;
  /** Gross realisation value of sold items only (excludes retained build-to-hold assets). */
  sellableGrv: number;
  gst: number;
  /** Net GRV (ex-GST): GRV minus GST. */
  netGrv: number;
  /** GST-inclusive presale value. */
  presaleValue: number;
  /** Ex-GST presale value (consistent with ex-GST peak debt). */
  presaleNetValue: number;
  /** Number of actual sale transactions (excludes retained build-to-hold assets). */
  saleTransactions: number;
  units: number;
}

const RESIDENTIAL_CATEGORIES = new Set([
  "lot",
  "townhouse",
  "apartment",
  "duplex",
  "house",
  "unit",
  "residential",
]);

function isResidentialSaleLine(scenario: FeasibilityScenario, item: BuildToSellItem): boolean {
  if (scenario.developmentType === "residential") return true;
  if (item.gstBasis === "margin-scheme") return true;
  return RESIDENTIAL_CATEGORIES.has((item.category || "").trim().toLowerCase());
}

export function sellItemGross(item: BuildToSellItem): number {
  const count = nonNegative(item.count);
  if (item.pricePerUnit != null && Number.isFinite(item.pricePerUnit)) {
    return count * Math.max(0, item.pricePerUnit);
  }
  if (item.pricePerM2 != null && Number.isFinite(item.pricePerM2)) {
    return count * nonNegative(item.areaM2) * Math.max(0, item.pricePerM2);
  }
  return 0;
}

export interface HoldValuation {
  annualGrossRent: number;
  vacancyAllowance: number;
  outgoings: number;
  netOperatingIncome: number;
  capitalisedValue: number;
  lettingUpAllowance: number;
  incentiveAllowance: number;
  lettingFee: number;
  value: number;
}

/**
 * Build-to-hold value (ex-GST):
 *   NOI = gross rent × (1 − structural vacancy) − outgoings
 *   value = NOI / cap rate − letting-up vacancy (months) − incentive (months) − letting fee (% of annual gross rent)
 */
export function holdItemValuation(item: BuildToHoldItem): HoldValuation {
  const nla = nonNegative(item.nlaM2);
  const annualGrossRent = nla * nonNegative(item.grossRentPerM2Pa);
  const vacancyAllowance = annualGrossRent * (nonNegative(item.vacancyPct) / 100);
  const outgoings = nla * nonNegative(item.outgoingsPerM2Pa);
  const netOperatingIncome = annualGrossRent - vacancyAllowance - outgoings;
  const cap = finite(item.capRatePct) / 100;
  const capitalisedValue = cap > 0 ? Math.max(0, netOperatingIncome) / cap : 0;
  const lettingUpAllowance = annualGrossRent * (nonNegative(item.lettingUpVacancyMonths) / 12);
  const incentiveAllowance = annualGrossRent * (nonNegative(item.leasingIncentiveMonths) / 12);
  const lettingFee = annualGrossRent * (nonNegative(item.lettingFeePct) / 100);
  const value = Math.max(0, capitalisedValue - lettingUpAllowance - incentiveAllowance - lettingFee);
  return {
    annualGrossRent,
    vacancyAllowance,
    outgoings,
    netOperatingIncome,
    capitalisedValue,
    lettingUpAllowance,
    incentiveAllowance,
    lettingFee,
    value,
  };
}

/**
 * Margin-scheme land allocation and revenue summary.
 * Retained Build-to-Hold assets are valued ex-GST (no 1/11th GST deduction, no sale transaction).
 */
export function summariseRevenue(scenario: FeasibilityScenario, landPriceOverride?: number): RevenueSummary {
  const landPrice = landPriceOverride ?? nonNegative(scenario.land.purchasePrice);
  const marginLand =
    scenario.land.originalLandCostForMarginScheme != null && landPriceOverride == null
      ? nonNegative(scenario.land.originalLandCostForMarginScheme)
      : scenario.land.originalLandCostForMarginScheme != null && landPriceOverride != null
        ? nonNegative(scenario.land.originalLandCostForMarginScheme) *
          (nonNegative(scenario.land.purchasePrice) > 0
            ? landPrice / nonNegative(scenario.land.purchasePrice)
            : 1)
        : landPrice;

  const raw = scenario.revenueItems.map((item) => {
    if (item.kind === "build-to-sell") {
      const count = nonNegative(item.count);
      const gross = sellItemGross(item);
      const presale = Math.min(count, nonNegative(item.presaleCount));
      const presaleFraction = count > 0 ? presale / count : 0;
      return {
        name: item.name,
        kind: item.kind,
        category: item.category,
        disposition: undefined as HoldDisposition | undefined,
        isSold: true,
        isResidentialWithholding: isResidentialSaleLine(scenario, item),
        units: count,
        grossValue: gross,
        gstBasis: item.gstBasis,
        presaleFraction,
        presaleValue: gross * presaleFraction,
        realisationMonth: Math.max(0, Math.round(finite(item.settlementMonth))),
        marketingStartMonth: Math.max(0, Math.round(finite(item.startSaleMonth))),
        transactions: count,
      };
    }
    const v = holdItemValuation(item);
    const disposition: HoldDisposition = item.disposition ?? "retain";
    const isSold = disposition === "sell";
    return {
      name: item.name,
      kind: item.kind,
      category: item.category,
      disposition,
      isSold,
      isResidentialWithholding: false,
      units: 1,
      grossValue: v.value,
      // Retained build-to-hold assets are already capitalised ex-GST — never deduct 1/11th GST.
      gstBasis: isSold ? item.valuationGstBasis : ("exempt" as GstBasis),
      presaleFraction: 0,
      presaleValue: 0,
      realisationMonth: Math.max(0, Math.round(finite(item.completionMonth))),
      marketingStartMonth: Math.max(0, Math.round(finite(item.completionMonth))),
      transactions: isSold ? 1 : 0,
    };
  });

  const totalGross = raw.reduce((s, r) => s + r.grossValue, 0);
  const marginLines = raw.filter((r) => r.gstBasis === "margin-scheme").length;

  const lines: RevenueLine[] = raw.map((r) => {
    let allocated = 0;
    if (r.gstBasis === "margin-scheme") {
      if (totalGross > 0) allocated = marginLand * (r.grossValue / totalGross);
      else if (marginLines > 0) allocated = marginLand / marginLines;
    }
    const gst = r.isSold
      ? gstOnSale({ grossSale: r.grossValue, basis: r.gstBasis, allocatedLandCost: allocated })
      : 0;
    const presaleNetValue = Math.max(0, r.grossValue - gst) * r.presaleFraction;
    return {
      name: r.name,
      kind: r.kind,
      category: r.category,
      ...(r.disposition ? { disposition: r.disposition } : {}),
      isSold: r.isSold,
      isResidentialWithholding: r.isResidentialWithholding && gst > 0,
      units: r.units,
      grossValue: r.grossValue,
      gstBasis: r.gstBasis,
      allocatedLandCost: allocated,
      gst,
      presaleValue: r.presaleValue,
      presaleNetValue,
      realisationMonth: r.realisationMonth,
      marketingStartMonth: r.marketingStartMonth,
    };
  });

  const grv = lines.reduce((s, l) => s + l.grossValue, 0);
  const sellableGrv = lines.reduce((s, l) => s + (l.isSold ? l.grossValue : 0), 0);
  const gst = lines.reduce((s, l) => s + l.gst, 0);
  return {
    lines,
    grv,
    sellableGrv,
    gst,
    netGrv: grv - gst,
    presaleValue: lines.reduce((s, l) => s + l.presaleValue, 0),
    presaleNetValue: lines.reduce((s, l) => s + l.presaleNetValue, 0),
    saleTransactions: raw.reduce((s, r) => s + r.transactions, 0),
    units: raw.reduce((s, r) => s + r.units, 0),
  };
}

export interface CostSummary {
  landPrice: number;
  transferDuty: number;
  landLegal: number;
  landTotal: number;
  constructionBase: number;
  siteworksAndCivil: number;
  contingency: number;
  constructionTotal: number;
  consultants: number;
  councilDaBaFees: number;
  infrastructureCharges: number;
  qleave: number;
  statutoryTotal: number;
  holdingRatesAndOther: number;
  landTaxAnnual: number;
  landTaxEvents: number;
  landTaxTotal: number;
  holdingTotal: number;
  agentCommission: number;
  marketing: number;
  sellingLegal: number;
  sellingTotal: number;
}

export function resolvedScenarioGfa(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): number {
  const gfa = scenario.construction.gfaM2 ?? scenario.gfaM2 ?? ctx.studyGfaM2;
  return nonNegative(gfa);
}

export function constructionBaseCost(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): number {
  const c = scenario.construction;
  if (c.baseCost != null && Number.isFinite(c.baseCost)) return nonNegative(c.baseCost);
  const gfa = resolvedScenarioGfa(scenario, ctx);
  return nonNegative(c.ratePerM2) * gfa;
}

export function hasItemisedConsultants(scenario: FeasibilityScenario): boolean {
  const items = scenario.consultants?.items;
  return items != null && Object.values(items).some((v) => typeof v === "number" && Number.isFinite(v));
}

export function constructionEndMonth(scenario: FeasibilityScenario): number {
  const start = Math.max(0, Math.round(finite(scenario.construction.startMonth)));
  const duration = Math.max(0, Math.round(finite(scenario.construction.durationMonths)));
  return start + duration;
}

export function programMonths(scenario: FeasibilityScenario): number {
  const explicit = scenario.program?.totalMonths;
  let latest = constructionEndMonth(scenario);
  latest = Math.max(latest, Math.round(finite(scenario.land.settlementMonth)));
  for (const item of scenario.revenueItems) {
    latest = Math.max(latest, Math.round(finite(item.kind === "build-to-sell" ? item.settlementMonth : item.completionMonth)));
  }
  if (explicit != null && Number.isFinite(explicit)) latest = Math.max(latest, Math.round(explicit));
  return Math.max(1, latest);
}

/**
 * Project months (1..totalMonths) at which the developer holds the land at midnight on 30 June.
 *
 * QLD Land Tax Act 2010: liability is assessed on land owned at midnight 30 June.
 * - Land must have settled on or before month m (m >= landSettlement).
 * - If all stock is sold (no retained Build-to-Hold assets) and the final sale settles in or before
 *   a June month m (m >= latestSaleMonth), the developer no longer owns the land at midnight 30 June,
 *   so land tax is not charged in that June settlement month.
 */
export function landTaxAssessmentMonths(scenario: FeasibilityScenario, totalMonths = programMonths(scenario)): number[] {
  const startCal = Math.min(12, Math.max(1, Math.round(finite(scenario.program?.startCalendarMonth, 7))));
  const landSettlement = Math.max(0, Math.round(finite(scenario.land.settlementMonth)));

  const hasRetainedHold = scenario.revenueItems.some(
    (it) => it.kind === "build-to-hold" && (it.disposition ?? "retain") === "retain",
  );
  const soldItems = scenario.revenueItems.filter(
    (it) => it.kind === "build-to-sell" || (it.kind === "build-to-hold" && it.disposition === "sell"),
  );
  const latestDisposalMonth =
    !hasRetainedHold && soldItems.length > 0
      ? Math.max(
          ...soldItems.map((it) =>
            Math.max(0, Math.round(finite(it.kind === "build-to-sell" ? it.settlementMonth : it.completionMonth))),
          ),
        )
      : null;

  const months: number[] = [];
  for (let m = 1; m <= totalMonths; m++) {
    // Calendar month at the END of project month m.
    const calMonth = ((startCal - 1 + m - 1) % 12) + 1;
    if (calMonth !== 6) continue;
    if (m < landSettlement) continue;
    if (latestDisposalMonth != null && m >= latestDisposalMonth) continue;
    months.push(m);
  }
  return months;
}

export function summariseCosts(
  scenario: FeasibilityScenario,
  revenue: RevenueSummary,
  ctx: ResolvedContext = {},
  landPriceOverride?: number,
): CostSummary {
  const landPrice = landPriceOverride ?? nonNegative(scenario.land.purchasePrice);
  const residentialLand = scenario.land.residentialLandForAfad ?? scenario.developmentType !== "commercial";
  const transferDuty =
    scenario.land.transferDutyOverride != null
      ? nonNegative(scenario.land.transferDutyOverride)
      : qldTransferDuty(landPrice, {
          isForeignAcquirer: scenario.land.isForeignAcquirer ?? false,
          residentialLand,
        }).totalDuty;
  const landLegal = nonNegative(scenario.land.legalAndDueDiligence);

  const constructionBase = constructionBaseCost(scenario, ctx);
  const siteworks = nonNegative(scenario.construction.siteworksAndCivil);
  const baseAndCivil = constructionBase + siteworks;
  const contingency = baseAndCivil * (nonNegative(scenario.construction.contingencyPct) / 100);
  const constructionTotal = baseAndCivil + contingency;

  const items = scenario.consultants?.items;
  const itemised = items
    ? nonNegative(items.architect) +
      nonNegative(items.planner) +
      nonNegative(items.engineers) +
      nonNegative(items.qs) +
      nonNegative(items.pm) +
      nonNegative(items.legal) +
      nonNegative(items.valuation) +
      nonNegative(items.other)
    : 0;
  const consultants = hasItemisedConsultants(scenario)
    ? itemised
    : baseAndCivil * (nonNegative(scenario.consultants?.feePctOfConstruction) / 100);

  const st = scenario.statutory;
  const councilDaBaFees = nonNegative(st?.councilDaBaFees);
  const dwellingCount =
    st?.dwellingCount != null
      ? nonNegative(st.dwellingCount)
      : scenario.revenueItems.reduce((s, r) => s + (r.kind === "build-to-sell" ? nonNegative(r.count) : 1), 0);
  const gfaForInfra = resolvedScenarioGfa(scenario, ctx);
  const infrastructureCharges =
    st?.infrastructureCharges != null
      ? nonNegative(st.infrastructureCharges)
      : st?.infrastructureRatePerM2Gfa != null
        ? nonNegative(st.infrastructureRatePerM2Gfa) * gfaForInfra
        : nonNegative(st?.infrastructureRatePerDwelling) * dwellingCount;

  // QLeave applies to ex-GST base build + civil cost (excluding contingency) when >= $150,000.
  const qleave = st?.qleaveOverride != null ? nonNegative(st.qleaveOverride) : qleaveLevy(baseAndCivil);

  const h = scenario.holding;
  const totalMonths = programMonths(scenario);
  const landSettlement = Math.max(0, Math.round(finite(scenario.land.settlementMonth)));
  const holdingMonths = Math.max(0, totalMonths - landSettlement);
  const annualHolding =
    nonNegative(h?.councilRatesPa) +
    nonNegative(h?.waterRatesPa) +
    nonNegative(h?.insurancePa) +
    nonNegative(h?.securityAndMaintenancePa);
  const holdingRatesAndOther = annualHolding * (holdingMonths / 12);

  const entity = h?.landTaxEntity ?? "company-trust";
  const landValueForTax = h?.landValueForTax != null ? nonNegative(h.landValueForTax) : landPrice;
  const landTaxAnnual =
    h?.landTaxOverride != null
      ? nonNegative(h.landTaxOverride)
      : qldLandTax(landValueForTax, entity, { isForeignOwner: h?.isForeignOwner ?? false }).totalTax;
  const landTaxEvents = entity === "exempt" && h?.landTaxOverride == null ? 0 : landTaxAssessmentMonths(scenario, totalMonths).length;
  const landTaxTotal = landTaxAnnual * landTaxEvents;

  const selling = scenario.selling;
  // Retained Build-to-Hold assets incur no selling commission or selling legal fees.
  const agentCommission = revenue.sellableGrv * (nonNegative(selling?.agentCommissionPct) / 100);
  const marketing = nonNegative(selling?.marketingBudget);
  const sellingLegal = nonNegative(selling?.legalPerSale) * revenue.saleTransactions;

  return {
    landPrice,
    transferDuty,
    landLegal,
    landTotal: landPrice + transferDuty + landLegal,
    constructionBase,
    siteworksAndCivil: siteworks,
    contingency,
    constructionTotal,
    consultants,
    councilDaBaFees,
    infrastructureCharges,
    qleave,
    statutoryTotal: councilDaBaFees + infrastructureCharges + qleave,
    holdingRatesAndOther,
    landTaxAnnual,
    landTaxEvents,
    landTaxTotal,
    holdingTotal: holdingRatesAndOther + landTaxTotal,
    agentCommission,
    marketing,
    sellingLegal,
    sellingTotal: agentCommission + marketing + sellingLegal,
  };
}

/** Normalised monthly drawdown weights for a construction period of `n` months. Sums to 1. */
export function drawdownWeights(curve: DrawdownCurve, n: number): number[] {
  const months = Math.max(0, Math.round(n));
  if (months === 0) return [];
  if (months === 1) return [1];
  const raw: number[] = [];
  for (let i = 0; i < months; i++) {
    switch (curve) {
      case "linear":
        raw.push(1);
        break;
      case "front-loaded":
        raw.push(months - i);
        break;
      case "back-loaded":
        raw.push(i + 1);
        break;
      case "s-curve":
      default: {
        const t1 = (i + 1) / months;
        const t0 = i / months;
        const c1 = 3 * t1 * t1 - 2 * t1 * t1 * t1;
        const c0 = 3 * t0 * t0 - 2 * t0 * t0 * t0;
        raw.push(c1 - c0);
        break;
      }
    }
  }
  const sum = raw.reduce((s, w) => s + w, 0);
  if (!(sum > 0)) return raw.map(() => 1 / months);
  return raw.map((w) => w / sum);
}

export function safeDiv(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  const r = numerator / denominator;
  return Number.isFinite(r) ? r : null;
}
