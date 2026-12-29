/**
 * Sensitivity, break-even and scenario comparison for feasibility studies.
 * Includes Static (MDC, Profit, RLV) and DCF (Levered IRR, NPV) metrics plus Cap Rate sensitivity for Build-to-Hold.
 */

import { runDcfFeasibility, type DcfResult } from "./dcfEngine";
import { runStaticFeasibility, solveResidualLandValue, type StaticResult } from "./staticEngine";
import type { ResolvedContext } from "./model";
import type { FeasibilityScenario, RevenueItem } from "./types";

export type SensitivityMetric = "mdcPct" | "profit" | "rlv" | "leveredIrrPaPct" | "npv";

export interface SensitivityPoint {
  label: string;
  change: number;
  mdcPct: number | null;
  profit: number;
  rlv: number;
  leveredIrrPaPct: number | null;
  npv: number;
}

function scaleRevenue(scenario: FeasibilityScenario, factor: number): FeasibilityScenario {
  const revenueItems: RevenueItem[] = scenario.revenueItems.map((item) => {
    if (item.kind === "build-to-sell") {
      const next = { ...item };
      if (next.pricePerUnit != null) next.pricePerUnit = next.pricePerUnit * factor;
      if (next.pricePerM2 != null) next.pricePerM2 = next.pricePerM2 * factor;
      return next;
    }
    return {
      ...item,
      grossRentPerM2Pa: item.grossRentPerM2Pa * factor,
      ...(item.outgoingsPerM2Pa != null ? { outgoingsPerM2Pa: item.outgoingsPerM2Pa * factor } : {}),
    };
  });
  return { ...scenario, revenueItems };
}

function scaleConstruction(scenario: FeasibilityScenario, factor: number): FeasibilityScenario {
  const c = { ...scenario.construction };
  if (c.baseCost != null) c.baseCost = c.baseCost * factor;
  if (c.ratePerM2 != null) c.ratePerM2 = c.ratePerM2 * factor;
  if (c.siteworksAndCivil != null) c.siteworksAndCivil = c.siteworksAndCivil * factor;
  return { ...scenario, construction: c };
}

function shiftInterest(scenario: FeasibilityScenario, deltaPctPoints: number): FeasibilityScenario {
  const current = scenario.funding?.interestRatePa ?? 0;
  return {
    ...scenario,
    funding: { ...(scenario.funding ?? {}), interestRatePa: Math.max(0, current + deltaPctPoints) },
  };
}

function shiftCapRate(scenario: FeasibilityScenario, deltaPctPoints: number): FeasibilityScenario {
  const revenueItems: RevenueItem[] = scenario.revenueItems.map((item) => {
    if (item.kind !== "build-to-hold") return item;
    return { ...item, capRatePct: Math.max(0.5, item.capRatePct + deltaPctPoints) };
  });
  return { ...scenario, revenueItems };
}

function delayProgram(scenario: FeasibilityScenario, months: number): FeasibilityScenario {
  if (months === 0) return scenario;
  const revenueItems: RevenueItem[] = scenario.revenueItems.map((item) => {
    if (item.kind === "build-to-sell") {
      return {
        ...item,
        settlementMonth: item.settlementMonth + months,
        ...(item.startSaleMonth != null ? { startSaleMonth: item.startSaleMonth + months } : {}),
      };
    }
    return { ...item, completionMonth: item.completionMonth + months };
  });
  const program = { ...(scenario.program ?? {}) };
  if (program.totalMonths != null) program.totalMonths = program.totalMonths + months;
  return {
    ...scenario,
    revenueItems,
    construction: {
      ...scenario.construction,
      startMonth: (scenario.construction.startMonth ?? 0) + months,
    },
    program,
  };
}

function point(label: string, change: number, scenario: FeasibilityScenario, ctx: ResolvedContext): SensitivityPoint {
  const r = runStaticFeasibility(scenario, ctx);
  const d = runDcfFeasibility(scenario, ctx);
  const rlv = solveResidualLandValue(scenario, ctx);
  return {
    label,
    change,
    mdcPct: r.marginOnCostPct,
    profit: r.netProfit,
    rlv: rlv.residualLandValue,
    leveredIrrPaPct: d.leveredIrrPaPct,
    npv: d.npv,
  };
}

export interface OneWaySensitivity {
  grv: SensitivityPoint[];
  constructionCost: SensitivityPoint[];
  interestRate: SensitivityPoint[];
  programDelay: SensitivityPoint[];
  /** Cap-rate sensitivity (±25 bps, ±50 bps) when Build-to-Hold items exist; empty otherwise. */
  capRate: SensitivityPoint[];
}

export function oneWaySensitivity(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): OneWaySensitivity {
  const grvChanges = [-10, -5, 0, 5, 10];
  const costChanges = [-5, 0, 5, 10, 15];
  const rateChanges = [-1, 0, 1, 2];
  const delays = [0, 3, 6];
  const capChanges = [-0.5, -0.25, 0, 0.25, 0.5];
  const hasHold = scenario.revenueItems.some((it) => it.kind === "build-to-hold");

  return {
    grv: grvChanges.map((c) => point(`GRV ${c > 0 ? "+" : ""}${c}%`, c, scaleRevenue(scenario, 1 + c / 100), ctx)),
    constructionCost: costChanges.map((c) =>
      point(`Construction ${c > 0 ? "+" : ""}${c}%`, c, scaleConstruction(scenario, 1 + c / 100), ctx),
    ),
    interestRate: rateChanges.map((c) =>
      point(`Interest ${c > 0 ? "+" : ""}${c}%`, c, shiftInterest(scenario, c), ctx),
    ),
    programDelay: delays.map((c) => point(`Delay +${c} months`, c, delayProgram(scenario, c), ctx)),
    capRate: hasHold
      ? capChanges.map((c) =>
          point(`Cap Rate ${c > 0 ? "+" : ""}${c.toFixed(2)}%`, c, shiftCapRate(scenario, c), ctx),
        )
      : [],
  };
}

export interface MatrixCell {
  grvChangePct: number;
  constructionChangePct: number;
  mdcPct: number | null;
  profit: number;
  rlv: number;
  leveredIrrPaPct: number | null;
  npv: number;
}

export interface TwoWayMatrix {
  grvChangesPct: number[];
  constructionChangesPct: number[];
  /** rows follow grvChangesPct, columns follow constructionChangesPct. */
  rows: MatrixCell[][];
}

export function twoWaySensitivity(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): TwoWayMatrix {
  const grvChangesPct = [-10, -5, 0, 5, 10];
  const constructionChangesPct = [-5, 0, 5, 10, 15];
  const rows = grvChangesPct.map((g) =>
    constructionChangesPct.map((c) => {
      const s = scaleConstruction(scaleRevenue(scenario, 1 + g / 100), 1 + c / 100);
      const r = runStaticFeasibility(s, ctx);
      const d = runDcfFeasibility(s, ctx);
      const rlv = solveResidualLandValue(s, ctx);
      return {
        grvChangePct: g,
        constructionChangePct: c,
        mdcPct: r.marginOnCostPct,
        profit: r.netProfit,
        rlv: rlv.residualLandValue,
        leveredIrrPaPct: d.leveredIrrPaPct,
        npv: d.npv,
      };
    }),
  );
  return { grvChangesPct, constructionChangesPct, rows };
}

export interface BreakEvenResult {
  /** Maximum percentage fall in GRV before profit reaches zero. Null if profit is negative at base or no break-even exists within the search range. */
  grvDropPct: number | null;
  /** Maximum percentage rise in construction cost before profit reaches zero. */
  constructionRisePct: number | null;
  baseProfit: number;
}

function solveFactor(
  profitAt: (factor: number) => number,
  direction: "down" | "up",
): number | null {
  const base = profitAt(1);
  if (!(base > 0)) return null;
  if (direction === "down") {
    let lo = 0;
    let hi = 1;
    if (profitAt(lo) > 0) return null;
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (profitAt(mid) > 0) hi = mid;
      else lo = mid;
    }
    return (1 - (lo + hi) / 2) * 100;
  }
  let lo = 1;
  let hi = 2;
  for (let i = 0; i < 40 && profitAt(hi) > 0; i++) hi *= 2;
  if (profitAt(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (profitAt(mid) > 0) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2 - 1) * 100;
}

export function breakEven(scenario: FeasibilityScenario, ctx: ResolvedContext = {}): BreakEvenResult {
  const baseProfit = runStaticFeasibility(scenario, ctx).netProfit;
  return {
    baseProfit,
    grvDropPct: solveFactor((f) => runStaticFeasibility(scaleRevenue(scenario, f), ctx).netProfit, "down"),
    constructionRisePct: solveFactor((f) => runStaticFeasibility(scaleConstruction(scenario, f), ctx).netProfit, "up"),
  };
}

export interface ScenarioComparisonRow {
  id: string;
  name: string;
  developmentType: FeasibilityScenario["developmentType"];
  grv: number;
  netProfit: number;
  marginOnCostPct: number | null;
  residualLandValue: number;
  unleveredIrrPaPct: number | null;
  leveredIrrPaPct: number | null;
  npv: number;
  peakDebt: number;
  static: StaticResult;
  dcf: DcfResult;
}

export function compareScenarios(
  scenarios: FeasibilityScenario[],
  ctx: ResolvedContext = {},
): ScenarioComparisonRow[] {
  return scenarios.map((scenario) => {
    const s = runStaticFeasibility(scenario, ctx);
    const d = runDcfFeasibility(scenario, ctx);
    const rlv = solveResidualLandValue(scenario, ctx);
    return {
      id: scenario.id,
      name: scenario.name,
      developmentType: scenario.developmentType,
      grv: s.grv,
      netProfit: s.netProfit,
      marginOnCostPct: s.marginOnCostPct,
      residualLandValue: rlv.residualLandValue,
      unleveredIrrPaPct: d.unleveredIrrPaPct,
      leveredIrrPaPct: d.leveredIrrPaPct,
      npv: d.npv,
      peakDebt: d.peakDebt,
      static: s,
      dcf: d,
    };
  });
}

export const sensitivityTransforms = { scaleRevenue, scaleConstruction, shiftInterest, shiftCapRate, delayProgram };
