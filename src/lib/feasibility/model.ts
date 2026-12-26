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
  RevenueItem,
} from "./types";

export interface ResolvedContext {
  /** Study-level GFA, used when construction is priced per m² and the scenario has no GFA. */
  studyGfaM2?: number;
  /** Study-level site area, used for residual land rates. */
  siteAreaM2?: number;
}

export interface RevenueLine {
  name: string;
  kind: RevenueItem["kind"];
  category: string;
  /** Number of sale transactions / units represented. */
  units: number;
  grossValue: number;
  gstBasis: GstBasis;
  allocatedLandCost: number;
  gst: number;
  presaleValue: number;
  realisationMonth: number;
  marketingStartMonth: number;
}

export interface RevenueSummary {
  lines: RevenueLine[];
  /** Gross realisation value, GST-inclusive where GST applies. */
  grv: number;
  gst: number;
  netGrv: number;
  presaleValue: number;
  saleTransactions: number;
  units: number;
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
  incentiveAllowance: number;
  lettingFee: number;
  value: number;
}

/**
 * Build-to-hold value:
 *   NOI = gross rent × (1 − vacancy) − outgoings
 *   value = NOI / cap rate − incentive (months of gross rent) − letting fee (% of annual gross rent)
 */
export function holdItemValuation(item: BuildToHoldItem): HoldValuation {
  const nla = nonNegative(item.nlaM2);
  const annualGrossRent = nla * nonNegative(item.grossRentPerM2Pa);
  const vacancyAllowance = annualGrossRent * (nonNegative(item.vacancyPct) / 100);
  const outgoings = nla * nonNegative(item.outgoingsPerM2Pa);
  const netOperatingIncome = annualGrossRent - vacancyAllowance - outgoings;
  const cap = finite(item.capRatePct) / 100;
  const capitalisedValue = cap > 0 ? Math.max(0, netOperatingIncome) / cap : 0;
  const incentiveAllowance = annualGrossRent * (nonNegative(item.leasingIncentiveMonths) / 12);
  const lettingFee = annualGrossRent * (nonNegative(item.lettingFeePct) / 100);
  const value = Math.max(0, capitalisedValue - incentiveAllowance - lettingFee);
  return {
    annualGrossRent,
    vacancyAllowance,
    outgoings,
    netOperatingIncome,
    capitalisedValue,
    incentiveAllowance,
    lettingFee,
    value,
  };
}

/**
 * Margin-scheme land allocation.
 * The margin-scheme land cost is apportioned across ALL revenue lines in proportion to gross value,
 * so that land attributable to standard-rated or exempt supplies is not shifted onto margin-scheme supplies.
 * If total gross value is zero, the land cost is split equally across margin-scheme lines.
 */
export function summariseRevenue(scenario: FeasibilityScenario, landPriceOverride?: number): RevenueSummary {
  const landPrice = landPriceOverride ?? nonNegative(scenario.land.purchasePrice);
  const marginLand =
    scenario.land.originalLandCostForMarginScheme != null && landPriceOverride == null
      ? nonNegative(scenario.land.originalLandCostForMarginScheme)
      : scenario.land.originalLandCostForMarginScheme != null && landPriceOverride != null
        ? // When solving for land price, keep the margin land cost proportional to the entered relationship.
          nonNegative(scenario.land.originalLandCostForMarginScheme) *
          (nonNegative(scenario.land.purchasePrice) > 0
            ? landPrice / nonNegative(scenario.land.purchasePrice)
            : 1)
        : landPrice;

  const raw = scenario.revenueItems.map((item) => {
    if (item.kind === "build-to-sell") {
      const count = nonNegative(item.count);
      const gross = sellItemGross(item);
      const presale = Math.min(count, nonNegative(item.presaleCount));
      return {
        name: item.name,
        kind: item.kind,
        category: item.category,
        units: count,
        grossValue: gross,
        gstBasis: item.gstBasis,
        presaleValue: count > 0 ? gross * (presale / count) : 0,
        realisationMonth: Math.max(0, Math.round(finite(item.settlementMonth))),
        marketingStartMonth: Math.max(0, Math.round(finite(item.startSaleMonth))),
        transactions: count,
      };
    }
    const v = holdItemValuation(item);
    return {
      name: item.name,
      kind: item.kind,
      category: item.category,
      units: 1,
      grossValue: v.value,
      gstBasis: item.valuationGstBasis,
      presaleValue: 0,
      realisationMonth: Math.max(0, Math.round(finite(item.completionMonth))),
      marketingStartMonth: Math.max(0, Math.round(finite(item.completionMonth))),
      transactions: 1,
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
    const gst = gstOnSale({ grossSale: r.grossValue, basis: r.gstBasis, allocatedLandCost: allocated });
    return {
      name: r.name,
      kind: r.kind,
      category: r.category,
      units: r.units,
      grossValue: r.grossValue,
      gstBasis: r.gstBasis,
      allocatedLandCost: allocated,
      gst,
      presaleValue: r.presaleValue,
      realisationMonth: r.realisationMonth,
      marketingStartMonth: r.marketingStartMonth,
    };
  });

  const grv = lines.reduce((s, l) => s + l.grossValue, 0);
  const gst = lines.reduce((s, l) => s + l.gst, 0);
  return {
    lines,
    grv,
    gst,
    netGrv: grv - gst,
    presaleValue: lines.reduce((s, l) => s + l.presaleValue, 0),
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

export function constructionBaseCost(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): number {
  const c = scenario.construction;
  if (c.baseCost != null && Number.isFinite(c.baseCost)) return nonNegative(c.baseCost);
  const gfa = c.gfaM2 ?? ctx.studyGfaM2;
  return nonNegative(c.ratePerM2) * nonNegative(gfa);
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

/** Project months (1..totalMonths) at which the land is held at midnight on 30 June. */
export function landTaxAssessmentMonths(scenario: FeasibilityScenario, totalMonths = programMonths(scenario)): number[] {
  const startCal = Math.min(12, Math.max(1, Math.round(finite(scenario.program?.startCalendarMonth, 7))));
  const landSettlement = Math.max(0, Math.round(finite(scenario.land.settlementMonth)));
  const months: number[] = [];
  for (let m = 1; m <= totalMonths; m++) {
    // Calendar month at the END of project month m. Month m covers the m-th month after start.
    // If the project starts at the beginning of startCal, project month m ends at the end of calendar month startCal + m - 1.
    const calMonth = ((startCal - 1 + m - 1) % 12) + 1;
    if (calMonth === 6 && m >= landSettlement) months.push(m);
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
    scenario.land.transferDutyOverride != null && landPriceOverride == null
      ? nonNegative(scenario.land.transferDutyOverride)
      : scenario.land.transferDutyOverride != null && landPriceOverride != null
        ? // Override scales only if it was a fixed figure; keep it fixed.
          nonNegative(scenario.land.transferDutyOverride)
        : qldTransferDuty(landPrice, {
            isForeignAcquirer: scenario.land.isForeignAcquirer ?? false,
            residentialLand,
          }).totalDuty;
  const landLegal = nonNegative(scenario.land.legalAndDueDiligence);

  const constructionBase = constructionBaseCost(scenario, ctx);
  const siteworks = nonNegative(scenario.construction.siteworksAndCivil);
  const contingency = (constructionBase + siteworks) * (nonNegative(scenario.construction.contingencyPct) / 100);
  const constructionTotal = constructionBase + siteworks + contingency;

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
  const hasItemised = items != null && Object.values(items).some((v) => typeof v === "number" && Number.isFinite(v));
  const consultants = hasItemised
    ? itemised
    : (constructionBase + siteworks) * (nonNegative(scenario.consultants?.feePctOfConstruction) / 100);

  const st = scenario.statutory;
  const councilDaBaFees = nonNegative(st?.councilDaBaFees);
  const dwellingCount =
    st?.dwellingCount != null
      ? nonNegative(st.dwellingCount)
      : scenario.revenueItems.reduce((s, r) => s + (r.kind === "build-to-sell" ? nonNegative(r.count) : 1), 0);
  const infrastructureCharges =
    st?.infrastructureCharges != null
      ? nonNegative(st.infrastructureCharges)
      : nonNegative(st?.infrastructureRatePerDwelling) * dwellingCount;
  const qleave = st?.qleaveOverride != null ? nonNegative(st.qleaveOverride) : qleaveLevy(constructionTotal);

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
  const agentCommission = revenue.grv * (nonNegative(selling?.agentCommissionPct) / 100);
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
        // Smoothstep cumulative curve 3t² − 2t³, differenced into monthly increments.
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
