/**
 * Monthly discounted cash-flow engine.
 *
 * - Month-by-month schedule from month 0 to the end of the program.
 * - Construction drawn on a normalised curve (S-curve, linear, front-loaded, back-loaded), with optional escalation.
 *   Escalation also flows through to percentage-based consultant fees and auto-calculated QLeave.
 * - GST cash-flow lag applies only to taxable costs (excludes Div 81 GST-free statutory fees, council/water rates,
 *   land tax and transfer duty) and non-withheld sales (residential sales use ATO GST-at-settlement withholding: 0 lag).
 * - Equity-first then senior-debt waterfall, facility limit = min(LVR × Net GRV, LTC × TDC excluding finance).
 * - Capitalised interest and undrawn line fees are capped at facilityLimit; any excess is flagged and funded by equity.
 */

import {
  drawdownWeights,
  hasItemisedConsultants,
  landTaxAssessmentMonths,
  programMonths,
  safeDiv,
  summariseCosts,
  summariseRevenue,
  type CostSummary,
  type ResolvedContext,
  type RevenueSummary,
} from "./model";
import { finite, nonNegative, qleaveLevy, GST_RATE } from "./qldStatutory";
import type { FeasibilityScenario } from "./types";

export interface MonthlyCashFlow {
  month: number;
  land: number;
  construction: number;
  consultants: number;
  statutory: number;
  holding: number;
  selling: number;
  /** GST paid on taxable costs (only when a GST cash-flow lag is modelled). */
  gstPaidOnCosts: number;
  /** Input tax credits refunded (only when a GST cash-flow lag is modelled). */
  gstCreditsReceived: number;
  grossRevenue: number;
  gstOnRevenue: number;
  /** Revenue net of GST remitted in this month. */
  netRevenue: number;
  /** Unlevered project cash flow (before financing). */
  projectCashFlow: number;
  equityDrawn: number;
  debtDrawn: number;
  interestAccrued: number;
  lineFeeAccrued: number;
  financeFees: number;
  debtRepaid: number;
  equityReturned: number;
  /** Additional equity required beyond committed equity and the debt facility. */
  equityShortfall: number;
  debtBalance: number;
  equityBalance: number;
  /** Equity cash flow: injections negative, returns positive. */
  equityCashFlow: number;
}

export interface DcfResult {
  months: MonthlyCashFlow[];
  revenue: RevenueSummary;
  costs: CostSummary;
  totalMonths: number;
  facilityLimit: number | null;
  /** True if capitalised interest/line fees reached facilityLimit and excess was funded by equity. */
  facilityLimitBreached: boolean;
  committedEquity: number;
  peakDebt: number;
  peakEquity: number;
  totalInterest: number;
  totalLineFees: number;
  financeFees: number;
  equityShortfall: number;
  unleveredIrrPaPct: number | null;
  leveredIrrPaPct: number | null;
  npv: number;
  discountRatePaPct: number;
  /** Peak Debt / Net GRV (ex-GST), percent. */
  peakLvrPct: number | null;
  /** Peak Debt / TDC excluding finance, percent (matches Max LTC cap denominator). */
  peakLtcPct: number | null;
  tdc: number;
  netProfit: number;
  marginOnCostPct: number | null;
  /** Ex-GST Presales / Peak Debt, percent. */
  presaleDebtCoverPct: number | null;
  endingDebtBalance: number;
}

export interface DcfOptions extends ResolvedContext {
  landPrice?: number;
}

function add(arr: number[], month: number, amount: number): void {
  if (!Number.isFinite(amount) || amount === 0) return;
  const m = Math.max(0, Math.min(arr.length - 1, Math.round(month)));
  arr[m] = (arr[m] ?? 0) + amount;
}

function spread(arr: number[], from: number, to: number, amount: number): void {
  if (!Number.isFinite(amount) || amount === 0) return;
  const a = Math.max(0, Math.round(from));
  const b = Math.max(a, Math.round(to));
  const n = b - a + 1;
  for (let m = a; m <= b; m++) add(arr, m, amount / n);
}

export function monthlyRateFromAnnual(annualPct: number): number {
  const r = finite(annualPct) / 100;
  if (r <= -1) return -1;
  return Math.pow(1 + r, 1 / 12) - 1;
}

/** NPV of cash flows indexed by month, discounted monthly at the effective monthly equivalent of the annual rate. */
export function npvMonthly(cashFlows: number[], annualDiscountPct: number): number {
  const rm = monthlyRateFromAnnual(annualDiscountPct);
  let npv = 0;
  for (let t = 0; t < cashFlows.length; t++) {
    npv += (cashFlows[t] ?? 0) / Math.pow(1 + rm, t);
  }
  return Number.isFinite(npv) ? npv : 0;
}

/**
 * Monthly IRR via Newton-Raphson, falling back to bracketed bisection.
 * Returns null when cash flows never change sign or no root is found.
 */
export function monthlyIrr(cashFlows: number[]): number | null {
  const cf = cashFlows.map((v) => (Number.isFinite(v) ? v : 0));
  const hasPos = cf.some((v) => v > 1e-9);
  const hasNeg = cf.some((v) => v < -1e-9);
  if (!hasPos || !hasNeg) return null;

  const f = (r: number): number => {
    let s = 0;
    for (let t = 0; t < cf.length; t++) s += (cf[t] ?? 0) / Math.pow(1 + r, t);
    return s;
  };
  const df = (r: number): number => {
    let s = 0;
    for (let t = 1; t < cf.length; t++) s += (-t * (cf[t] ?? 0)) / Math.pow(1 + r, t + 1);
    return s;
  };

  let r = 0.01;
  for (let i = 0; i < 100; i++) {
    const y = f(r);
    const d = df(r);
    if (!Number.isFinite(y) || !Number.isFinite(d) || Math.abs(d) < 1e-14) break;
    const next = r - y / d;
    if (!Number.isFinite(next) || next <= -0.9999) break;
    if (Math.abs(next - r) < 1e-12) {
      r = next;
      if (Math.abs(f(r)) < 1e-4) return r;
      break;
    }
    r = next;
  }
  if (r > -0.9999 && Number.isFinite(r) && Math.abs(f(r)) < 1e-3) return r;

  const grid: number[] = [];
  for (let x = -0.99; x < 1; x += 0.01) grid.push(x);
  for (let x = 1; x <= 10; x += 0.25) grid.push(x);
  for (let i = 0; i < grid.length - 1; i++) {
    let a = grid[i] ?? 0;
    let b = grid[i + 1] ?? 0;
    let fa = f(a);
    const fb = f(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (fa === 0) return a;
    if (fa * fb > 0) continue;
    for (let k = 0; k < 200; k++) {
      const mid = (a + b) / 2;
      const fm = f(mid);
      if (Math.abs(fm) < 1e-7 || b - a < 1e-12) return mid;
      if (fa * fm < 0) {
        b = mid;
      } else {
        a = mid;
        fa = fm;
      }
    }
    return (a + b) / 2;
  }
  return null;
}

export function annualiseMonthlyRate(rm: number | null): number | null {
  if (rm == null || !Number.isFinite(rm) || rm <= -1) return null;
  const a = Math.pow(1 + rm, 12) - 1;
  return Number.isFinite(a) ? a * 100 : null;
}

export function runDcfFeasibility(scenario: FeasibilityScenario, options: DcfOptions = {}): DcfResult {
  const landOverride = options.landPrice;
  const revenue = summariseRevenue(scenario, landOverride);
  const costs = summariseCosts(scenario, revenue, options, landOverride);
  const gstLag = Math.max(0, Math.round(finite(scenario.program?.gstCashFlowLagMonths)));
  const baseMonths = programMonths(scenario);
  const totalMonths = baseMonths + gstLag;
  const N = totalMonths + 1;

  const land = new Array<number>(N).fill(0);
  const construction = new Array<number>(N).fill(0);
  const consultants = new Array<number>(N).fill(0);
  const statutory = new Array<number>(N).fill(0);
  const holdingGstFree = new Array<number>(N).fill(0);
  const holdingTaxable = new Array<number>(N).fill(0);
  const holding = new Array<number>(N).fill(0);
  const selling = new Array<number>(N).fill(0);
  const grossRev = new Array<number>(N).fill(0);
  const gstRev = new Array<number>(N).fill(0);

  const landSettlement = Math.max(0, Math.round(finite(scenario.land.settlementMonth)));
  add(land, landSettlement, costs.landTotal);

  // Construction draws with optional annual escalation.
  const cStart = Math.max(0, Math.round(finite(scenario.construction.startMonth)));
  const duration = Math.max(0, Math.round(finite(scenario.construction.durationMonths)));
  const weights = drawdownWeights(scenario.construction.drawdownCurve ?? "s-curve", duration);
  const esc = finite(scenario.construction.escalationPctPa) / 100;
  if (duration === 0) {
    add(construction, cStart, costs.constructionTotal);
  } else {
    for (let i = 0; i < duration; i++) {
      const m = cStart + i;
      const factor = esc !== 0 ? Math.pow(1 + esc, m / 12) : 1;
      add(construction, m, costs.constructionTotal * (weights[i] ?? 0) * factor);
    }
  }
  const cEnd = cStart + Math.max(duration, 1) - (duration === 0 ? 0 : 1);
  const constructionActual = construction.reduce((s, v) => s + v, 0);
  const escRatio = costs.constructionTotal > 0 ? constructionActual / costs.constructionTotal : 1;

  // Consultants: spread from project start through construction end.
  // Escalation flows through to percentage-based consultants (fixed itemised quotes do not auto-escalate).
  const consultantsActual = hasItemisedConsultants(scenario) ? costs.consultants : costs.consultants * escRatio;
  spread(consultants, 0, Math.max(0, cEnd), consultantsActual);

  // Statutory (Div 81 GST-free): DA/BA at month 0, QLeave at construction start (escalated if auto), infra at completion.
  const qleaveActual =
    scenario.statutory?.qleaveOverride != null
      ? costs.qleave
      : qleaveLevy((costs.constructionBase + costs.siteworksAndCivil) * escRatio);
  add(statutory, 0, costs.councilDaBaFees);
  add(statutory, cStart, qleaveActual);
  add(statutory, cStart + duration, costs.infrastructureCharges);

  // Holding: split Div 81 GST-free (council rates, water rates, land tax) from taxable (insurance, security/maintenance).
  const annualGstFreeHolding =
    nonNegative(scenario.holding?.councilRatesPa) + nonNegative(scenario.holding?.waterRatesPa);
  const annualTaxableHolding =
    nonNegative(scenario.holding?.insurancePa) + nonNegative(scenario.holding?.securityAndMaintenancePa);
  for (let m = landSettlement + 1; m <= baseMonths; m++) {
    add(holdingGstFree, m, annualGstFreeHolding / 12);
    add(holdingTaxable, m, annualTaxableHolding / 12);
  }
  if (costs.landTaxAnnual > 0) {
    for (const m of landTaxAssessmentMonths(scenario, baseMonths)) add(holdingGstFree, m, costs.landTaxAnnual);
  }
  for (let m = 0; m < N; m++) {
    holding[m] = (holdingGstFree[m] ?? 0) + (holdingTaxable[m] ?? 0);
  }

  // Selling & revenue: retained Build-to-Hold assets incur no selling commission, selling legal fees or sale GST.
  // Residential build-to-sell GST is remitted at settlement by the purchaser (ATO Subdiv 14-E withholding: 0 lag).
  let marketingFrom = baseMonths;
  let marketingTo = 0;
  const soldLines = revenue.lines.filter((l) => l.isSold);
  for (const line of revenue.lines) {
    add(grossRev, line.realisationMonth, line.grossValue);
    if (line.gst > 0) {
      const revGstMonth = line.isResidentialWithholding ? line.realisationMonth : line.realisationMonth + gstLag;
      add(gstRev, revGstMonth, line.gst);
    }
    if (line.isSold) {
      const share =
        revenue.sellableGrv > 0 ? line.grossValue / revenue.sellableGrv : 1 / Math.max(1, soldLines.length);
      add(selling, line.realisationMonth, costs.agentCommission * share);
      const tx = line.kind === "build-to-sell" ? line.units : 1;
      add(selling, line.realisationMonth, nonNegative(scenario.selling?.legalPerSale) * tx);
      marketingFrom = Math.min(marketingFrom, line.marketingStartMonth);
      marketingTo = Math.max(marketingTo, line.realisationMonth);
    }
  }
  if (costs.marketing > 0) {
    if (marketingTo < marketingFrom) spread(selling, 0, baseMonths, costs.marketing);
    else spread(selling, marketingFrom, marketingTo, costs.marketing);
  }

  // GST cash-flow lag on TAXABLE costs only (excludes land/stamp duty, Div 81 statutory, council/water rates, land tax).
  const gstPaid = new Array<number>(N).fill(0);
  const gstCredits = new Array<number>(N).fill(0);
  if (gstLag > 0) {
    for (let m = 0; m < N; m++) {
      const taxableCostEx =
        (construction[m] ?? 0) + (consultants[m] ?? 0) + (holdingTaxable[m] ?? 0) + (selling[m] ?? 0);
      const gst = taxableCostEx * GST_RATE;
      gstPaid[m] = gst;
      add(gstCredits, m + gstLag, gst);
    }
  }

  const project: number[] = [];
  for (let m = 0; m < N; m++) {
    const outflow =
      (land[m] ?? 0) +
      (construction[m] ?? 0) +
      (consultants[m] ?? 0) +
      (statutory[m] ?? 0) +
      (holding[m] ?? 0) +
      (selling[m] ?? 0) +
      (gstPaid[m] ?? 0);
    const inflow = (grossRev[m] ?? 0) - (gstRev[m] ?? 0) + (gstCredits[m] ?? 0);
    project.push(inflow - outflow);
  }

  const f = scenario.funding ?? {};
  const tdcExFinanceActual =
    land.reduce((s, v) => s + v, 0) +
    constructionActual +
    consultants.reduce((s, v) => s + v, 0) +
    statutory.reduce((s, v) => s + v, 0) +
    holding.reduce((s, v) => s + v, 0) +
    selling.reduce((s, v) => s + v, 0);

  const caps: number[] = [];
  if (f.seniorDebtMaxLvrPct != null && Number.isFinite(f.seniorDebtMaxLvrPct)) {
    caps.push(revenue.netGrv * (Math.max(0, f.seniorDebtMaxLvrPct) / 100));
  }
  if (f.seniorDebtMaxLtcPct != null && Number.isFinite(f.seniorDebtMaxLtcPct)) {
    caps.push(tdcExFinanceActual * (Math.max(0, f.seniorDebtMaxLtcPct) / 100));
  }
  const facilityLimit = caps.length ? Math.max(0, Math.min(...caps)) : null;

  const monthlyInterest = nonNegative(f.interestRatePa) / 100 / 12;
  const monthlyLineFee = nonNegative(f.lineFeePctPa) / 100 / 12;
  const capitalise = f.capitaliseInterest ?? true;

  const feeBase = facilityLimit ?? tdcExFinanceActual;
  const establishmentFee = feeBase * (nonNegative(f.establishmentFeePct) / 100);
  const valuationAndQsFees = nonNegative(f.valuationAndQsFees);

  const simulateWaterfall = (equityLimit: number) => {
    let debt = 0;
    let equityBalance = 0;
    let equityRemaining = equityLimit;
    let peakDebt = 0;
    let peakEquity = 0;
    let totalInterest = 0;
    let totalLineFees = 0;
    let shortfallTotal = 0;
    let facilityLimitBreached = false;
    const months: MonthlyCashFlow[] = [];
    const equityFlows: number[] = [];

    for (let m = 0; m < N; m++) {
      const openingDebt = debt;
      const interest = openingDebt * monthlyInterest;
      let lineFee = facilityLimit != null ? Math.max(0, facilityLimit - openingDebt) * monthlyLineFee : 0;
      if (m === 0) lineFee = 0;
      const fees = m === landSettlement ? establishmentFee + valuationAndQsFees : 0;

      let cash = project[m] ?? 0;
      let debtDrawn = 0;
      let equityDrawn = 0;
      let debtRepaid = 0;
      let equityReturned = 0;
      let shortfall = 0;

      if (!capitalise) {
        cash -= interest + lineFee;
      }
      cash -= fees;

      // Capitalise opening-balance interest and line fees up to facilityLimit.
      // Any excess above facilityLimit is flagged and pushed into cash to be funded by equity.
      if (capitalise) {
        const capCharge = interest + lineFee;
        if (facilityLimit != null) {
          const capHeadroom = Math.max(0, facilityLimit - debt);
          const capToDebt = Math.min(capHeadroom, capCharge);
          const capExcess = capCharge - capToDebt;
          debt += capToDebt;
          if (capExcess > 1e-6) {
            facilityLimitBreached = true;
            cash -= capExcess;
          }
        } else {
          debt += capCharge;
        }
      }

      if (cash < 0) {
        let need = -cash;
        const eq = Math.min(equityRemaining, need);
        equityDrawn += eq;
        equityRemaining -= eq;
        need -= eq;
        if (need > 0) {
          const headroom = facilityLimit == null ? need : Math.max(0, facilityLimit - debt);
          const dd = Math.min(headroom, need);
          debtDrawn += dd;
          debt += dd;
          need -= dd;
        }
        if (need > 1e-6) {
          shortfall = need;
          equityDrawn += need;
        }
      } else if (cash > 0) {
        let avail = cash;
        const repay = Math.min(debt, avail);
        debtRepaid = repay;
        debt -= repay;
        avail -= repay;
        equityReturned = avail;
      }

      equityBalance += equityDrawn - equityReturned;
      peakDebt = Math.max(peakDebt, debt);
      peakEquity = Math.max(peakEquity, equityBalance);
      totalInterest += interest;
      totalLineFees += lineFee;
      shortfallTotal += shortfall;

      const equityCashFlow = equityReturned - equityDrawn;
      equityFlows.push(equityCashFlow);

      months.push({
        month: m,
        land: land[m] ?? 0,
        construction: construction[m] ?? 0,
        consultants: consultants[m] ?? 0,
        statutory: statutory[m] ?? 0,
        holding: holding[m] ?? 0,
        selling: selling[m] ?? 0,
        gstPaidOnCosts: gstPaid[m] ?? 0,
        gstCreditsReceived: gstCredits[m] ?? 0,
        grossRevenue: grossRev[m] ?? 0,
        gstOnRevenue: gstRev[m] ?? 0,
        netRevenue: (grossRev[m] ?? 0) - (gstRev[m] ?? 0),
        projectCashFlow: project[m] ?? 0,
        equityDrawn,
        debtDrawn,
        interestAccrued: interest,
        lineFeeAccrued: lineFee,
        financeFees: fees,
        debtRepaid,
        equityReturned,
        equityShortfall: shortfall,
        debtBalance: debt,
        equityBalance,
        equityCashFlow,
      });
    }

    return {
      months,
      equityFlows,
      peakDebt,
      peakEquity,
      totalInterest,
      totalLineFees,
      shortfallTotal,
      facilityLimitBreached,
      debt,
    };
  };

  let committedEquity: number;
  if (f.equityContribution != null && Number.isFinite(f.equityContribution)) {
    committedEquity = nonNegative(f.equityContribution);
  } else if (facilityLimit == null) {
    committedEquity = 0;
  } else {
    const zeroPass = simulateWaterfall(0);
    if (zeroPass.shortfallTotal <= 1e-6 && zeroPass.peakDebt <= facilityLimit + 1e-6) {
      committedEquity = 0;
    } else {
      const maxNeed =
        project.reduce((s, cf) => s + (cf < 0 ? -cf : 0), 0) + establishmentFee + valuationAndQsFees;
      let lo = 0;
      let hi = Math.max(0, maxNeed);
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        const pass = simulateWaterfall(mid);
        const ok = pass.shortfallTotal <= 1e-6 && pass.peakDebt <= facilityLimit + 1e-6;
        if (ok) hi = mid;
        else lo = mid;
        if (hi - lo <= 0.01) break;
      }
      committedEquity = Math.ceil(hi * 100) / 100;
    }
  }

  const sim = simulateWaterfall(committedEquity);
  const {
    months,
    equityFlows,
    peakDebt,
    peakEquity,
    totalInterest,
    totalLineFees,
    shortfallTotal,
    facilityLimitBreached,
    debt,
  } = sim;

  const financeCosts = totalInterest + totalLineFees + establishmentFee + valuationAndQsFees;
  const totalCosts = tdcExFinanceActual + financeCosts;
  const netProfit = revenue.grv - revenue.gst - totalCosts;
  const discount = scenario.hurdles?.discountRatePaPct ?? 15;

  return {
    months,
    revenue,
    costs: {
      ...costs,
      consultants: consultantsActual,
      qleave: qleaveActual,
      statutoryTotal: costs.councilDaBaFees + costs.infrastructureCharges + qleaveActual,
    },
    totalMonths,
    facilityLimit,
    facilityLimitBreached,
    committedEquity,
    peakDebt,
    peakEquity,
    totalInterest,
    totalLineFees,
    financeFees: establishmentFee + valuationAndQsFees,
    equityShortfall: shortfallTotal,
    unleveredIrrPaPct: annualiseMonthlyRate(monthlyIrr(project)),
    leveredIrrPaPct: annualiseMonthlyRate(monthlyIrr(equityFlows)),
    npv: npvMonthly(project, discount),
    discountRatePaPct: discount,
    peakLvrPct: (() => {
      const r = safeDiv(peakDebt, revenue.netGrv);
      return r == null ? null : r * 100;
    })(),
    // Consistent with seniorDebtMaxLtcPct cap denominator (TDC excluding finance).
    peakLtcPct: (() => {
      const r = safeDiv(peakDebt, tdcExFinanceActual);
      return r == null ? null : r * 100;
    })(),
    tdc: totalCosts,
    netProfit,
    marginOnCostPct: (() => {
      const r = safeDiv(netProfit, totalCosts);
      return r == null ? null : r * 100;
    })(),
    // Consistent ex-GST presales against ex-GST peak debt.
    presaleDebtCoverPct: (() => {
      const r = safeDiv(revenue.presaleNetValue, peakDebt);
      return r == null ? null : r * 100;
    })(),
    endingDebtBalance: debt,
  };
}

export interface DcfResidualResult {
  residualLandValue: number;
  targetRatePaPct: number;
  npvAtResidual: number;
  converged: boolean;
  iterations: number;
  landRatePerSiteM2: number | null;
  landRatePerUnit: number | null;
}

export interface DcfResidualOptions extends ResolvedContext {
  /** Annual rate at which unlevered NPV is set to zero. Default: discountRatePaPct. */
  targetRatePaPct?: number;
  tolerance?: number;
}

/** Land price at which unlevered NPV equals zero at the target annual discount rate. */
export function solveDcfResidualLandValue(
  scenario: FeasibilityScenario,
  options: DcfResidualOptions = {},
): DcfResidualResult {
  const rate = options.targetRatePaPct ?? scenario.hurdles?.discountRatePaPct ?? 15;
  const tol = options.tolerance ?? 0.01;
  const npvAt = (price: number): number => {
    const r = runDcfFeasibility(scenario, { ...options, landPrice: price });
    return npvMonthly(
      r.months.map((m) => m.projectCashFlow),
      rate,
    );
  };

  let lo = -Math.max(1_000_000, nonNegative(scenario.land.purchasePrice) * 2);
  let hi = Math.max(1_000_000, nonNegative(scenario.land.purchasePrice) * 2, 1);
  for (let i = 0; i < 60 && npvAt(hi) > 0; i++) hi *= 2;
  for (let i = 0; i < 60 && npvAt(lo) < 0; i++) lo *= 2;

  let iterations = 0;
  let converged = false;
  if (npvAt(lo) >= 0 && npvAt(hi) <= 0) {
    for (let i = 0; i < 200; i++) {
      iterations++;
      const mid = (lo + hi) / 2;
      if (npvAt(mid) >= 0) lo = mid;
      else hi = mid;
      if (hi - lo <= tol) {
        converged = true;
        break;
      }
    }
  }
  const price = (lo + hi) / 2;
  const at = runDcfFeasibility(scenario, { ...options, landPrice: price });
  return {
    residualLandValue: price,
    targetRatePaPct: rate,
    npvAtResidual: npvMonthly(
      at.months.map((m) => m.projectCashFlow),
      rate,
    ),
    converged,
    iterations,
    landRatePerSiteM2: options.siteAreaM2 ? safeDiv(price, options.siteAreaM2) : null,
    landRatePerUnit: at.revenue.units > 0 ? safeDiv(price, at.revenue.units) : null,
  };
}
