/**
 * Static feasibility and residual land value engine.
 *
 * Static method (API ANZPGP 205): today's dollars, no escalation, lump-sum interest approximation.
 * Interest approximation:
 *   - 100% of land acquisition cost (price + duty + legal) for the holding period (land settlement → project end)
 *   - 50% of construction + consultants + statutory costs for the construction period
 *   - plus establishment fee, line fee on the facility, and lender valuation / QS fees.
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
  lvrPct: number | null;
  ltcPct: number | null;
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
  void constructionEndMonth;

  const interestOnLand = costs.landTotal * rate * (holdingMonths / 12);
  const softAndBuild = costs.constructionTotal + costs.consultants + costs.statutoryTotal;
  const interestOnConstruction = 0.5 * softAndBuild * rate * (buildMonths / 12);

  const sellingCosts = costs.sellingTotal;
  const netRealisation = revenue.grv - revenue.gst - sellingCosts;
  const tdcExFinance =
    costs.landTotal +
    costs.constructionTotal +
    costs.consultants +
    costs.statutoryTotal +
    costs.holdingTotal +
    sellingCosts;

  // Facility limit: min of LVR cap on Net GRV and LTC cap on TDC excluding finance.
  const caps: number[] = [];
  if (f.seniorDebtMaxLvrPct != null && Number.isFinite(f.seniorDebtMaxLvrPct)) {
    caps.push(revenue.netGrv * (Math.max(0, f.seniorDebtMaxLvrPct) / 100));
  }
  if (f.seniorDebtMaxLtcPct != null && Number.isFinite(f.seniorDebtMaxLtcPct)) {
    caps.push(tdcExFinance * (Math.max(0, f.seniorDebtMaxLtcPct) / 100));
  }
  const facilityLimit = caps.length ? Math.min(...caps) : null;

  // Fees are charged on the facility. If no cap is set, approximate the facility by the debt requirement.
  const feeBaseGuess = facilityLimit ?? tdcExFinance;
  const establishmentFee = feeBaseGuess * (nonNegative(f.establishmentFeePct) / 100);
  const lineFee = feeBaseGuess * (nonNegative(f.lineFeePctPa) / 100) * (totalMonths / 12);
  const valuationAndQsFees = nonNegative(f.valuationAndQsFees);
  const financeTotal = interestOnLand + interestOnConstruction + establishmentFee + lineFee + valuationAndQsFees;

  const tdc = tdcExFinance + financeTotal;
  const netProfit = revenue.grv - revenue.gst - tdc;

  const equityProvided = f.equityContribution != null && Number.isFinite(f.equityContribution);
  const equity = equityProvided ? nonNegative(f.equityContribution) : 0;
  let peakDebt = Math.max(0, tdc - equity);
  if (facilityLimit != null) peakDebt = Math.min(peakDebt, facilityLimit);
  const equityUsed = Math.max(0, tdc - peakDebt);

  const targetMdcPct = pct(scenario.hurdles?.targetMdcPct, 20);
  const marginOnCost = safeDiv(netProfit, tdc);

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
    ltcPct: (() => {
      const r = safeDiv(peakDebt, tdc);
      return r == null ? null : r * 100;
    })(),
    presaleDebtCoverPct: (() => {
      const r = safeDiv(revenue.presaleValue, peakDebt);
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
 * Bisection over a bracket that is expanded until it contains the root.
 * Duty, margin-scheme GST, land tax and land interest are recomputed at every trial price.
 */
export function solveResidualLandValue(
  scenario: FeasibilityScenario,
  options: ResidualOptions = {},
): ResidualLandValueResult {
  const target = options.targetMdcPct ?? pct(scenario.hurdles?.targetMdcPct, 20);
  const tol = options.tolerance ?? 0.01;
  const maxIter = options.maxIterations ?? 200;

  const marginAt = (price: number): number => {
    const r = runStaticFeasibility(scenario, { ...options, landPrice: price });
    // If TDC is zero, treat margin as zero.
    return r.marginOnCostPct ?? 0;
  };

  // g(price) = margin − target. Decreasing in price in normal cases.
  const g = (price: number): number => marginAt(price) - target;

  let iterations = 0;
  let lo = -Math.max(1_000_000, nonNegative(scenario.land.purchasePrice) * 2, 1);
  let hi = Math.max(1_000_000, nonNegative(scenario.land.purchasePrice) * 2, 1);

  // Expand upward until margin falls to target or below.
  for (let i = 0; i < 60 && g(hi) > 0; i++) hi *= 2;
  // Expand downward until margin rises to target or above.
  for (let i = 0; i < 60 && g(lo) < 0; i++) lo *= 2;

  let price: number;
  let converged = false;
  const gLo = g(lo);
  const gHi = g(hi);
  if (gLo < 0) {
    // Even a large negative land price cannot reach the target.
    price = lo;
  } else if (gHi > 0) {
    price = hi;
  } else {
    for (let i = 0; i < maxIter; i++) {
      iterations++;
      const mid = (lo + hi) / 2;
      const gm = g(mid);
      if (Math.abs(hi - lo) <= tol) {
        converged = true;
        lo = mid;
        hi = mid;
        break;
      }
      if (gm >= 0) lo = mid;
      else hi = mid;
    }
    price = (lo + hi) / 2;
    converged = converged || Math.abs(hi - lo) <= tol || Math.abs(g(price)) < 1e-6;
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
