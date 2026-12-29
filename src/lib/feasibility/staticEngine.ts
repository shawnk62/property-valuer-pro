/**
 * Static feasibility and residual land value engine.
 *
 * Static method (API ANZPGP 205): today's dollars, no escalation, lump-sum interest approximation.
 * Interest approximation (equity-first waterfall, aligned with DCF):
 *   - Equity funds land first, then construction / consultants / statutory.
 *   - Debt-funded land carries interest for the holding period (land settlement → project end).
 *   - Debt-funded construction + consultants + statutory carries 50% average drawn during construction
 *     plus 100% during post-completion holding until project end.
 *   - Undrawn commitment / line fee accrues on estimated average undrawn facility limit (matching DCF).
 *   - Reported LTC uses TDC excluding finance (matching the seniorDebtMaxLtcPct cap denominator).
 *   - Presale cover uses ex-GST presale value (matching ex-GST peak debt).
 */

import {
  constructionEndMonth,
  programMonths,
  safeDiv,
  summariseCosts,
  summariseRevenue,
  type CostSummary,
  type ResolvedContext,
  type RevenueSummary,
} from "./model";
import { finite, nonNegative } from "./qldStatutory";
import type { FeasibilityScenario } from "./types";

export interface FinanceSummary {
  interestOnLand: number;
  interestOnConstruction: number;
  establishmentFee: number;
  lineFee: number;
  valuationAndQsFees: number;
  facilityLimit: number | null;
  financeTotal: number;
}

export interface StaticResult {
  revenue: RevenueSummary;
  costs: CostSummary;
  finance: FinanceSummary;
  grv: number;
  gst: number;
  sellingCosts: number;
  /** GRV minus GST minus selling costs. */
  netRealisation: number;
  /** Total development cost including land, selling costs and finance. */
  tdc: number;
  tdcExcludingFinance: number;
  netProfit: number;
  /** Profit / TDC, percent. */
  marginOnCostPct: number | null;
  /** Profit / Net Realisation, percent. */
  marginOnRevenuePct: number | null;
  peakDebt: number;
  equityUsed: number;
  /** Peak Debt / Net GRV (ex-GST), percent. */
  lvrPct: number | null;
  /** Peak Debt / TDC excluding finance, percent (matches Max LTC cap denominator). */
  ltcPct: number | null;
  /** Ex-GST Presales / Peak Debt, percent. */
  presaleDebtCoverPct: number | null;
  presaleDebtCoverTargetPct: number | null;
  totalMonths: number;
  targetMdcPct: number;
  meetsTargetMdc: boolean;
}

export interface StaticOptions extends ResolvedContext {
  /** Override the land purchase price (used by the residual solver). */
  landPrice?: number;
}

function pct(n: number | undefined, fallback: number): number {
  return n != null && Number.isFinite(n) ? n : fallback;
}

export function runStaticFeasibility(scenario: FeasibilityScenario, options: StaticOptions = {}): StaticResult {
  const landOverride = options.landPrice;
  const revenue = summariseRevenue(scenario, landOverride);
  const costs = summariseCosts(scenario, revenue, options, landOverride);
  const totalMonths = programMonths(scenario);

  const f = scenario.funding ?? {};
  const rate = nonNegative(f.interestRatePa) / 100;
  const landSettlement = Math.max(0, Math.round(finite(scenario.land.settlementMonth)));
  const holdingMonths = Math.max(0, totalMonths - landSettlement);
  const buildMonths = Math.max(0, Math.round(finite(scenario.construction.durationMonths)));
  const cEnd = constructionEndMonth(scenario);
  const postCompletionMonths = Math.max(0, totalMonths - cEnd);

  const sellingCosts = costs.sellingTotal;
  const netRealisation = revenue.grv - revenue.gst - sellingCosts;
  const tdcExFinance =
    costs.landTotal +
    costs.constructionTotal +
    costs.consultants +
    costs.statutoryTotal +
    costs.holdingTotal +
    sellingCosts;

  // Facility limit: min of LVR cap on Net GRV (ex-GST) and LTC cap on TDC excluding finance.
  const caps: number[] = [];
  if (f.seniorDebtMaxLvrPct != null && Number.isFinite(f.seniorDebtMaxLvrPct)) {
    caps.push(revenue.netGrv * (Math.max(0, f.seniorDebtMaxLvrPct) / 100));
  }
  if (f.seniorDebtMaxLtcPct != null && Number.isFinite(f.seniorDebtMaxLtcPct)) {
    caps.push(tdcExFinance * (Math.max(0, f.seniorDebtMaxLtcPct) / 100));
  }
  const facilityLimit = caps.length ? Math.max(0, Math.min(...caps)) : null;

  // Equity-first funding estimate for interest & undrawn line fee calculations.
  const equityProvided = f.equityContribution != null && Number.isFinite(f.equityContribution);
  const equityEstimate = equityProvided
    ? nonNegative(f.equityContribution)
    : facilityLimit != null
      ? Math.max(0, tdcExFinance - facilityLimit)
      : 0;

  const debtFundedLand = Math.max(0, costs.landTotal - equityEstimate);
  const remainingEquity = Math.max(0, equityEstimate - costs.landTotal);
  const softAndBuild = costs.constructionTotal + costs.consultants + costs.statutoryTotal;
  const debtFundedBuild = Math.max(0, softAndBuild - remainingEquity);

  const interestOnLand = debtFundedLand * rate * (holdingMonths / 12);
  const interestOnConstruction =
    debtFundedBuild * rate * (0.5 * (buildMonths / 12) + postCompletionMonths / 12);

  // Establishment fee on facility limit (or debt requirement if unconstrained).
  const feeBaseGuess = facilityLimit ?? Math.max(0, tdcExFinance - equityEstimate);
  const establishmentFee = feeBaseGuess * (nonNegative(f.establishmentFeePct) / 100);

  // Undrawn commitment / line fee accrues on estimated average undrawn facility limit (matching DCF).
  let lineFee = 0;
  if (facilityLimit != null && facilityLimit > 0) {
    const avgDrawnDebt = Math.min(
      facilityLimit,
      (debtFundedLand * holdingMonths + debtFundedBuild * (0.5 * buildMonths + postCompletionMonths)) /
        Math.max(1, totalMonths),
    );
    const avgUndrawn = Math.max(0, facilityLimit - avgDrawnDebt);
    lineFee = avgUndrawn * (nonNegative(f.lineFeePctPa) / 100) * (totalMonths / 12);
  }

  const valuationAndQsFees = nonNegative(f.valuationAndQsFees);
  const financeTotal = interestOnLand + interestOnConstruction + establishmentFee + lineFee + valuationAndQsFees;

  const tdc = tdcExFinance + financeTotal;
  const netProfit = revenue.grv - revenue.gst - tdc;

  const equity = equityProvided ? nonNegative(f.equityContribution) : 0;
  let peakDebt = Math.max(0, tdc - equity);
  if (facilityLimit != null) peakDebt = Math.min(peakDebt, facilityLimit);
  const equityUsed = Math.max(0, tdc - peakDebt);

  const targetMdcPct = pct(scenario.hurdles?.targetMdcPct, 20);
  const marginOnCost = tdc > 0 ? safeDiv(netProfit, tdc) : null;

  return {
    revenue,
    costs,
    finance: {
      interestOnLand,
      interestOnConstruction,
      establishmentFee,
      lineFee,
      valuationAndQsFees,
      facilityLimit,
      financeTotal,
    },
    grv: revenue.grv,
    gst: revenue.gst,
    sellingCosts,
    netRealisation,
    tdc,
    tdcExcludingFinance: tdcExFinance,
    netProfit,
    marginOnCostPct: marginOnCost == null ? null : marginOnCost * 100,
    marginOnRevenuePct: (() => {
      const r = safeDiv(netProfit, netRealisation);
      return r == null ? null : r * 100;
    })(),
    peakDebt,
    equityUsed,
    lvrPct: (() => {
      const r = safeDiv(peakDebt, revenue.netGrv);
      return r == null ? null : r * 100;
    })(),
    // Consistent with seniorDebtMaxLtcPct cap denominator (TDC excluding finance).
    ltcPct: (() => {
      const r = safeDiv(peakDebt, tdcExFinance);
      return r == null ? null : r * 100;
    })(),
    // Consistent ex-GST presales against ex-GST peak debt.
    presaleDebtCoverPct: (() => {
      const r = safeDiv(revenue.presaleNetValue, peakDebt);
      return r == null ? null : r * 100;
    })(),
    presaleDebtCoverTargetPct: f.presaleDebtCoverTargetPct ?? null,
    totalMonths,
    targetMdcPct,
    meetsTargetMdc: marginOnCost != null && marginOnCost * 100 >= targetMdcPct - 1e-9,
  };
}

export interface ResidualLandValueResult {
  /** Maximum land purchase price that achieves the target margin on cost. May be negative if the project cannot support any land price. */
  residualLandValue: number;
  targetMdcPct: number;
  achievedMdcPct: number | null;
  converged: boolean;
  iterations: number;
  landRatePerSiteM2: number | null;
  landRatePerUnit: number | null;
  resultAtResidual: StaticResult;
}

export interface ResidualOptions extends ResolvedContext {
  targetMdcPct?: number;
  tolerance?: number;
  maxIterations?: number;
}

/**
 * Solve for the land purchase price at which static MDC equals the target.
 * Solves h(price) = netProfit - (target / 100) * tdc = 0, which is strictly monotonically
 * decreasing in price and remains numerically stable even when land price is negative or TDC <= 0.
 */
export function solveResidualLandValue(
  scenario: FeasibilityScenario,
  options: ResidualOptions = {},
): ResidualLandValueResult {
  const target = options.targetMdcPct ?? pct(scenario.hurdles?.targetMdcPct, 20);
  const targetRatio = target / 100;
  const tol = options.tolerance ?? 0.01;
  const maxIter = options.maxIterations ?? 200;

  // h(price) = netProfit - targetRatio * tdc.
  // For tdc > 0, h(price) >= 0 iff netProfit / tdc >= targetRatio.
  // Remains smooth and monotonic even when price < 0 and tdc <= 0.
  const h = (price: number): number => {
    const r = runStaticFeasibility(scenario, { ...options, landPrice: price });
    return r.netProfit - targetRatio * r.tdc;
  };

  let iterations = 0;
  const scale = Math.max(1_000_000, nonNegative(scenario.land.purchasePrice) * 2, 1);
  let lo = -scale;
  let hi = scale;

  for (let i = 0; i < 60 && h(hi) > 0; i++) hi *= 2;
  for (let i = 0; i < 60 && h(lo) < 0; i++) lo *= 2;

  let price: number;
  let converged = false;
  const hLo = h(lo);
  const hHi = h(hi);
  if (hLo < 0) {
    price = lo;
  } else if (hHi > 0) {
    price = hi;
  } else {
    for (let i = 0; i < maxIter; i++) {
      iterations++;
      const mid = (lo + hi) / 2;
      const hm = h(mid);
      if (Math.abs(hi - lo) <= tol) {
        converged = true;
        lo = mid;
        hi = mid;
        break;
      }
      if (hm >= 0) lo = mid;
      else hi = mid;
    }
    price = (lo + hi) / 2;
    converged = converged || Math.abs(hi - lo) <= tol || Math.abs(h(price)) < 1e-4;
  }

  const resultAtResidual = runStaticFeasibility(scenario, { ...options, landPrice: price });
  const units = resultAtResidual.revenue.units;
  return {
    residualLandValue: price,
    targetMdcPct: target,
    achievedMdcPct: resultAtResidual.marginOnCostPct,
    converged,
    iterations,
    landRatePerSiteM2: options.siteAreaM2 ? safeDiv(price, options.siteAreaM2) : null,
    landRatePerUnit: units > 0 ? safeDiv(price, units) : null,
    resultAtResidual,
  };
}
