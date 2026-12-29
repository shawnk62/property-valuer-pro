/**
 * Pure, deterministic report-generation helpers for:
 * 1. Single source of truth for comparable sale calculated yields
 * 2. Capitalisation-rate justification block
 * 3. Adopted metrics summary table
 * 4. Cost-approach generators (usable space table & land-value conclusion)
 * 5. Four-part Highest and Best Use statement
 *
 * All functions are side-effect free, respect `omitFromReport`, never invent
 * missing facts, and keep manual overrides stored separately from auto output.
 */
import { BOILERPLATE } from "./boilerplate";
import {
  salesOnReport,
  type AdoptedMetricKey,
  type ExecutiveMetricKey,
  type ComparableSale,
  type GeneratedBlockState,
  type InspectionValues,
  type ReportMeta,
  type ReportNarrative,
} from "./types";
import { isVacantLand } from "@/lib/inspection/visibility";
import { areaBasisLabel } from "./areaBasis";

export type LeaseRecord = NonNullable<ReportMeta["ciLeaseComps"]>[number];
export type LandSaleRecord = NonNullable<ReportMeta["ciLandSales"]>[number];

function parseNum(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const cleaned = String(raw).replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function areaToM2(raw: string | number | null | undefined, unit?: "m2" | "ha"): number | null {
  const n = parseNum(raw);
  if (n == null || n <= 0) return null;
  if (unit === "ha" || (typeof raw === "string" && /\bha\b|hectare/i.test(raw))) {
    return n * 10000;
  }
  return n;
}

function formatMoney(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-AU", {
    style: "currency",
    currency: "AUD",
    maximumFractionDigits: 0,
  });
}

function formatRatePerM2(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  return `$${Math.round(n).toLocaleString("en-AU")}/m²`;
}

function formatYieldNumber(n: number): string {
  return `${n.toFixed(2)}%`;
}

export function formatYieldPercent(raw: string | number | null | undefined): string {
  if (raw == null) return "";
  const text = String(raw).trim();
  if (!text) return "";
  const n = parseNum(text);
  if (n == null) return text.includes("%") ? text : `${text}%`;
  return formatYieldNumber(n);
}

function normAddr(s: string | undefined): string {
  return String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function addressesMatch(a?: string, b?: string): boolean {
  const na = normAddr(a);
  const nb = normAddr(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(nb) || nb.startsWith(na);
}

export function findLinkedLeaseForSale(
  sale: ComparableSale,
  leases?: LeaseRecord[],
): LeaseRecord | undefined {
  const list = (leases ?? []).filter((l) => l.omitFromReport !== true);
  return (
    list.find((l) => l.linkedSaleId === sale.id || l.id === sale.id)
    ?? list.find((l) => addressesMatch(l.address, sale.address))
  );
}

function annualLeaseIncome(lease: LeaseRecord | undefined): number | null {
  if (!lease) return null;
  const amt = parseNum(lease.leaseAmount);
  if (amt != null && amt > 0) return amt;
  const rate = parseNum(lease.netRentPerM2);
  const nla = parseNum(lease.nla);
  if (rate != null && rate > 0 && nla != null && nla > 0) return rate * nla;
  return null;
}

// ============================================================================
// 1. Single source of truth for calculated yields
// ============================================================================

export interface ResolvedSaleYield {
  /** The single canonical formatted yield string (e.g. "6.50%") or "". */
  value: string;
  /** Numeric percentage (e.g. 6.5) or null. */
  numeric: number | null;
  /** The auto-calculated formatted yield from stored salePrice and net income, or "". */
  calculated: string;
  /** Numeric auto-calculated percentage or null. */
  calculatedNumeric: number | null;
  /** True when the student manually overrode the calculated yield. */
  isManualOverride: boolean;
  /** Trimmed override note explaining the manual yield override. */
  overrideNote: string;
  /** True when manually overridden without a short note. */
  missingOverrideNote: boolean;
  /** Stored net income ($ p.a.) used to calculate the yield, if available. */
  netIncomeUsed: number | null;
  /** Display-ready net income string (e.g. "$130,000 p.a.") or "". */
  netIncomeDisplay: string;
  /** Whether the yield is based on core market rent or initial/passing rent. */
  yieldBasis: "market" | "passing" | null;
  /** Display-ready yield labelled with its basis (e.g. "6.25% (market)" / "5.90% (passing)"). */
  valueWithBasis: string;
}

function resolveNetIncomeAndBasis(
  sale: ComparableSale,
  linkedLease?: LeaseRecord,
): { netIncomeUsed: number | null; netIncomeDisplay: string; yieldBasis: "market" | "passing" | null } {
  const market = parseNum(sale.marketRent);
  if (market != null && market > 0) {
    return { netIncomeUsed: market, netIncomeDisplay: `${formatMoney(market)} p.a.`, yieldBasis: "market" };
  }
  const passing = parseNum(sale.passingRent);
  if (passing != null && passing > 0) {
    return { netIncomeUsed: passing, netIncomeDisplay: `${formatMoney(passing)} p.a.`, yieldBasis: "passing" };
  }
  const leaseInc = annualLeaseIncome(linkedLease);
  if (leaseInc != null && leaseInc > 0) {
    return { netIncomeUsed: leaseInc, netIncomeDisplay: `${formatMoney(leaseInc)} p.a.`, yieldBasis: "passing" };
  }
  return { netIncomeUsed: null, netIncomeDisplay: "", yieldBasis: null };
}

/**
 * Pure calculation of indicated yield from stored salePrice and stored net income
 * (marketRent -> passingRent -> linked lease annual net income).
 * Used ONLY when computing/updating the single stored `saleYieldCalculated` value.
 */
export function calculateSaleYieldFromInputs(
  sale: ComparableSale,
  linkedLease?: LeaseRecord,
): {
  calculated: string;
  calculatedNumeric: number | null;
  netIncomeUsed: number | null;
  netIncomeDisplay: string;
  yieldBasis: "market" | "passing" | null;
} {
  const price = parseNum(sale.salePrice);
  const { netIncomeUsed, netIncomeDisplay, yieldBasis } = resolveNetIncomeAndBasis(sale, linkedLease);
  const calculatedNumeric =
    price != null && price > 0 && netIncomeUsed != null
      ? Number(((netIncomeUsed / price) * 100).toFixed(2))
      : null;
  const calculated = calculatedNumeric != null ? formatYieldNumber(calculatedNumeric) : "";
  return { calculated, calculatedNumeric, netIncomeUsed, netIncomeDisplay, yieldBasis };
}

/**
 * Resolves a comparable sale's single canonical indicated yield from the stored
 * calculated value (or separate manual override).
 * Every table, comparable card, and narrative reference must read from this.
 * Does NOT recalculate over an already-stored `saleYieldCalculated` value on read.
 */
export function resolveSaleYield(
  sale: ComparableSale,
  linkedLease?: LeaseRecord,
): ResolvedSaleYield {
  const { netIncomeUsed, netIncomeDisplay, yieldBasis } = resolveNetIncomeAndBasis(sale, linkedLease);

  const storedCalcRaw = String(sale.saleYieldCalculated ?? "").trim();
  const hasStoredCalcProp = sale.saleYieldCalculated !== undefined;
  const storedLegacyRaw = String(sale.saleYield ?? "").trim();

  // Only compute from inputs if neither saleYieldCalculated nor a legacy saleYield is stored yet
  // (e.g., an unsynced in-memory object before persistence).
  const isManualOverride = sale.saleYieldManual === true;
  let calculated = storedCalcRaw ? formatYieldPercent(storedCalcRaw) : "";
  let calculatedNumeric = storedCalcRaw ? parseNum(storedCalcRaw) : null;
  if (!hasStoredCalcProp && (isManualOverride || !storedLegacyRaw)) {
    const fresh = calculateSaleYieldFromInputs(sale, linkedLease);
    calculated = fresh.calculated;
    calculatedNumeric = fresh.calculatedNumeric;
  }
  const overrideNote = String(sale.saleYieldOverrideNote ?? "").trim();

  if (isManualOverride) {
    const value = storedLegacyRaw ? formatYieldPercent(storedLegacyRaw) : "";
    const numeric = parseNum(value);
    const valueWithBasis = value && yieldBasis ? `${value} (${yieldBasis})` : value;
    return {
      value,
      numeric,
      calculated,
      calculatedNumeric,
      isManualOverride: true,
      overrideNote,
      missingOverrideNote: Boolean(value) && !overrideNote,
      netIncomeUsed,
      netIncomeDisplay,
      yieldBasis,
      valueWithBasis,
    };
  }

  // Use the single stored calculated value; fall back to stored legacy saleYield if present.
  const value = calculated || (storedLegacyRaw ? formatYieldPercent(storedLegacyRaw) : "");
  const numeric = calculatedNumeric ?? parseNum(value);
  const valueWithBasis = value && yieldBasis ? `${value} (${yieldBasis})` : value;

  return {
    value,
    numeric,
    calculated: value,
    calculatedNumeric: numeric,
    isManualOverride: false,
    overrideNote: "",
    missingOverrideNote: false,
    netIncomeUsed,
    netIncomeDisplay,
    yieldBasis,
    valueWithBasis,
  };
}

/**
 * Returns a sale patch that keeps the stored single calculated yield in sync
 * whenever salePrice, passingRent, marketRent, or linked lease changes.
 */
export function syncSaleYieldPatch(
  sale: ComparableSale,
  patch: Partial<ComparableSale>,
  linkedLease?: LeaseRecord,
): Partial<ComparableSale> {
  const merged: ComparableSale = { ...sale, ...patch };
  const calc = calculateSaleYieldFromInputs(merged, linkedLease);
  const nextCalculated = calc.calculatedNumeric != null ? calc.calculatedNumeric.toFixed(2) : "";

  if (merged.saleYieldManual === true) {
    return {
      ...patch,
      saleYieldCalculated: nextCalculated,
    };
  }
  return {
    ...patch,
    saleYieldCalculated: nextCalculated,
    saleYield: nextCalculated,
    saleYieldOverrideNote: "",
  };
}

/**
 * Synchronises stored calculated yields across all sales (e.g., on draft load,
 * any sale mutation, or any linked lease mutation).
 * Preserves explicit manual overrides and (when `preserveLegacyManual` is true
 * on initial load) preserves existing legacy manual yields without clobbering them.
 */
export function syncSalesYields(
  sales: ComparableSale[],
  leases?: LeaseRecord[],
  opts?: { preserveLegacyManual?: boolean },
): { sales: ComparableSale[]; changed: boolean } {
  let changed = false;
  const nextSales = sales.map((sale) => {
    const linked = findLinkedLeaseForSale(sale, leases);
    const calc = calculateSaleYieldFromInputs(sale, linked);
    const nextCalculated = calc.calculatedNumeric != null ? calc.calculatedNumeric.toFixed(2) : "";

    if (sale.saleYieldManual === true) {
      if (sale.saleYieldCalculated !== nextCalculated) {
        changed = true;
        return { ...sale, saleYieldCalculated: nextCalculated };
      }
      return sale;
    }

    const existingRaw = String(sale.saleYield ?? "").trim();
    const existingNum = parseNum(existingRaw);

    // On initial hydration of legacy drafts (never had saleYieldCalculated or saleYieldManual),
    // preserve any existing manual yield that differs from the calculated figure.
    if (
      opts?.preserveLegacyManual
      && sale.saleYieldCalculated === undefined
      && sale.saleYieldManual === undefined
      && existingRaw
    ) {
      if (!nextCalculated) {
        changed = true;
        return { ...sale, saleYieldCalculated: "" };
      }
      if (existingNum != null && calc.calculatedNumeric != null && Math.abs(existingNum - calc.calculatedNumeric) > 0.015) {
        changed = true;
        return {
          ...sale,
          saleYieldCalculated: nextCalculated,
          saleYieldManual: true,
          saleYieldOverrideNote: String(sale.saleYieldOverrideNote ?? "").trim() || "Legacy manual yield",
        };
      }
    }

    if (nextCalculated) {
      if (sale.saleYieldCalculated !== nextCalculated || sale.saleYield !== nextCalculated) {
        changed = true;
        return {
          ...sale,
          saleYieldCalculated: nextCalculated,
          saleYield: nextCalculated,
        };
      }
      return sale;
    }

    // No calculable yield from current inputs: clear saleYieldCalculated, and clear saleYield
    // only if it was previously auto-populated (i.e. matched prior saleYieldCalculated).
    const prevCalc = String(sale.saleYieldCalculated ?? "").trim();
    const shouldClearSaleYield = Boolean(prevCalc) && existingRaw === prevCalc;
    if (sale.saleYieldCalculated !== "" || shouldClearSaleYield) {
      changed = true;
      return {
        ...sale,
        saleYieldCalculated: "",
        ...(shouldClearSaleYield ? { saleYield: "" } : {}),
      };
    }
    return sale;
  });

  return { sales: changed ? nextSales : sales, changed };
}

/**
 * Returns active comparable sales that have a manual yield override without
 * the required short override note.
 */
export function getSalesMissingYieldOverrideNote(
  sales: ComparableSale[],
  leases?: LeaseRecord[],
): Array<{ id: string; address: string; index: number }> {
  const missing: Array<{ id: string; address: string; index: number }> = [];
  salesOnReport(sales).forEach((sale, idx) => {
    const resolved = resolveSaleYield(sale, findLinkedLeaseForSale(sale, leases));
    if (resolved.missingOverrideNote) {
      missing.push({
        id: sale.id,
        address: sale.address?.trim() || `Sale ${idx + 1}`,
        index: idx + 1,
      });
    }
  });
  return missing;
}

// ============================================================================
// 2. Capitalisation-rate justification block
// ============================================================================

type QualitativeDirection = "superior" | "inferior" | "similar" | "unknown";

function parseQualitativeDirection(raw: string | undefined): QualitativeDirection {
  const t = String(raw ?? "").trim().toLowerCase();
  if (!t) return "unknown";
  if (t.includes("sup") || t === "s") return "superior";
  if (t.includes("inf") || t === "i") return "inferior";
  if (t.includes("sim")) return "similar";
  return "unknown";
}

function saleQualitativeDirection(sale: ComparableSale): QualitativeDirection {
  const explicit =
    parseQualitativeDirection(sale.printRating) !== "unknown"
      ? parseQualitativeDirection(sale.printRating)
      : parseQualitativeDirection(sale.summaryOverrides?.overallRating);
  if (explicit !== "unknown") return explicit;

  // Check recorded percentage rate adjustments
  const rateAdj = sale.rateAdjustments ?? {};
  const pctValues = Object.values(rateAdj)
    .map((v) => parseNum(v))
    .filter((n): n is number => n != null && n !== 0);
  if (pctValues.length > 0) {
    const netPct = pctValues.reduce((a, b) => a + b, 0);
    if (Math.abs(netPct) < 0.01) return "similar";
    // Positive adjustment means comparable is inferior to subject; negative means superior.
    return netPct > 0 ? "inferior" : "superior";
  }

  // Check qualitative relativity marks on adjustments
  const adj = Object.values(sale.adjustments ?? {});
  if (adj.length > 0) {
    let score = 0;
    let counted = 0;
    for (const a of adj) {
      if (a.relativity === "superior") { score += 2; counted++; }
      else if (a.relativity === "slightly superior") { score += 1; counted++; }
      else if (a.relativity === "inferior") { score -= 2; counted++; }
      else if (a.relativity === "slightly inferior") { score -= 1; counted++; }
      else if (a.relativity === "similar") { counted++; }
    }
    if (counted > 0) {
      if (score > 0) return "superior";
      if (score < 0) return "inferior";
      return "similar";
    }
  }

  return "unknown";
}

export interface CapRateJustificationAnalysis {
  entries: Array<{
    number: number;
    address: string;
    yieldValue: string;
    yieldNumeric: number;
    yieldBasis: "market" | "passing" | null;
    direction: QualitativeDirection;
  }>;
  rawMin: number | null;
  rawMax: number | null;
  impliedMin: number | null;
  impliedMax: number | null;
  impliedBasis: "bracketed" | "superior_only" | "inferior_only" | "overall";
  adoptedCapRate: number | null;
  positionLabel: "optimistic" | "midpoint" | "conservative" | "outside_below" | "outside_above" | null;
}

export function analyseCapRateEvidence(
  sales: ComparableSale[] | null | undefined,
  meta: ReportMeta,
): CapRateJustificationAnalysis {
  const activeSales = salesOnReport(sales);
  const leases = meta.ciLeaseComps ?? [];
  const entries: CapRateJustificationAnalysis["entries"] = [];

  activeSales.forEach((sale, idx) => {
    const linked = findLinkedLeaseForSale(sale, leases);
    const resolved = resolveSaleYield(sale, linked);
    if (resolved.numeric != null && resolved.numeric > 0) {
      entries.push({
        number: idx + 1,
        address: sale.address?.trim() || `Sale ${idx + 1}`,
        yieldValue: resolved.value,
        yieldNumeric: resolved.numeric,
        yieldBasis: resolved.yieldBasis,
        direction: saleQualitativeDirection(sale),
      });
    }
  });

  if (entries.length === 0) {
    return {
      entries: [],
      rawMin: null,
      rawMax: null,
      impliedMin: null,
      impliedMax: null,
      impliedBasis: "overall",
      adoptedCapRate: parseNum(meta.ciCapRate),
      positionLabel: null,
    };
  }

  const allYields = entries.map((e) => e.yieldNumeric);
  const rawMin = Math.min(...allYields);
  const rawMax = Math.max(...allYields);

  // In valuation theory:
  // - A Superior comparable implies a tighter (lower) yield than the subject -> subject >= superior yield
  // - An Inferior comparable implies a softer (higher) yield than the subject -> subject <= inferior yield
  // - A Similar comparable directly indicates the subject yield
  const superior = entries.filter((e) => e.direction === "superior").map((e) => e.yieldNumeric);
  const inferior = entries.filter((e) => e.direction === "inferior").map((e) => e.yieldNumeric);
  const similar = entries.filter((e) => e.direction === "similar").map((e) => e.yieldNumeric);

  let impliedMin = rawMin;
  let impliedMax = rawMax;
  let impliedBasis: CapRateJustificationAnalysis["impliedBasis"] = "overall";

  if (superior.length > 0 && inferior.length > 0) {
    const low = Math.min(...superior, ...similar);
    const high = Math.max(...inferior, ...similar);
    if (low <= high) {
      // Narrower bracket: highest superior (or similar) to lowest inferior (or similar) if non-inverted
      const tightLow = Math.max(...superior);
      const tightHigh = Math.min(...inferior);
      if (tightLow <= tightHigh) {
        impliedMin = similar.length > 0 ? Math.min(tightLow, ...similar) : tightLow;
        impliedMax = similar.length > 0 ? Math.max(tightHigh, ...similar) : tightHigh;
      } else {
        impliedMin = low;
        impliedMax = high;
      }
      impliedBasis = "bracketed";
    }
  } else if (similar.length > 0 && superior.length > 0) {
    impliedMin = Math.min(...superior, ...similar);
    impliedMax = Math.max(...similar);
    impliedBasis = "bracketed";
  } else if (similar.length > 0 && inferior.length > 0) {
    impliedMin = Math.min(...similar);
    impliedMax = Math.max(...inferior, ...similar);
    impliedBasis = "bracketed";
  } else if (superior.length > 0 && inferior.length === 0 && similar.length === 0) {
    impliedMin = Math.max(...superior);
    impliedMax = rawMax;
    impliedBasis = "superior_only";
  } else if (inferior.length > 0 && superior.length === 0 && similar.length === 0) {
    impliedMin = rawMin;
    impliedMax = Math.min(...inferior);
    impliedBasis = "inferior_only";
  }

  const adoptedCapRate = parseNum(meta.ciCapRate);
  let positionLabel: CapRateJustificationAnalysis["positionLabel"] = null;

  if (adoptedCapRate != null && adoptedCapRate > 0) {
    const eps = 0.005;
    if (adoptedCapRate < impliedMin - eps) {
      positionLabel = "outside_below";
    } else if (adoptedCapRate > impliedMax + eps) {
      positionLabel = "outside_above";
    } else if (Math.abs(impliedMax - impliedMin) < eps) {
      positionLabel = "midpoint";
    } else {
      const ratio = (adoptedCapRate - impliedMin) / (impliedMax - impliedMin);
      if (ratio < 1 / 3) positionLabel = "optimistic";
      else if (ratio > 2 / 3) positionLabel = "conservative";
      else positionLabel = "midpoint";
    }
  }

  return {
    entries,
    rawMin,
    rawMax,
    impliedMin,
    impliedMax,
    impliedBasis,
    adoptedCapRate,
    positionLabel,
  };
}

export function buildCapRateJustification(
  sales: ComparableSale[] | null | undefined,
  meta: ReportMeta,
): string {
  const analysis = analyseCapRateEvidence(sales, meta);
  if (analysis.entries.length === 0) return "";

  const listItems = analysis.entries.map((e) => {
    const tags = [e.yieldBasis, e.direction !== "unknown" ? e.direction : null].filter(Boolean);
    const note = tags.length ? ` (${tags.join(", ")})` : "";
    return `Sale ${e.number} (${e.address}) at ${e.yieldValue}${note}`;
  });
  const listSentence =
    listItems.length === 1
      ? `The comparable sales evidence records an analysed yield for ${listItems[0]}.`
      : `The comparable sales evidence records analysed yields for ${listItems.slice(0, -1).join(", ")} and ${listItems[listItems.length - 1]}.`;

  const rangeText =
    analysis.impliedMin != null && analysis.impliedMax != null
      ? Math.abs(analysis.impliedMax - analysis.impliedMin) < 0.005
        ? formatYieldNumber(analysis.impliedMin)
        : `${formatYieldNumber(analysis.impliedMin)} to ${formatYieldNumber(analysis.impliedMax)}`
      : "";

  let impliedSentence = "";
  if (analysis.impliedBasis === "bracketed") {
    impliedSentence = `Having regard to the qualitative adjustments recorded for the comparable sales, the evidence implies an appropriate capitalisation rate range for the subject property of ${rangeText}.`;
  } else if (analysis.impliedBasis === "superior_only") {
    impliedSentence = `As the analysed comparable sales are rated superior to the subject property, the evidence implies a capitalisation rate at or above ${formatYieldNumber(analysis.impliedMin!)} (analysed range ${formatYieldNumber(analysis.rawMin!)} to ${formatYieldNumber(analysis.rawMax!)}).`;
  } else if (analysis.impliedBasis === "inferior_only") {
    impliedSentence = `As the analysed comparable sales are rated inferior to the subject property, the evidence implies a capitalisation rate at or below ${formatYieldNumber(analysis.impliedMax!)} (analysed range ${formatYieldNumber(analysis.rawMin!)} to ${formatYieldNumber(analysis.rawMax!)}).`;
  } else {
    impliedSentence = `Based on the analysed sales evidence, the indicated capitalisation rate range is ${rangeText}.`;
  }

  let adoptionSentence = "";
  if (analysis.adoptedCapRate != null && analysis.adoptedCapRate > 0) {
    const adoptedStr = formatYieldNumber(analysis.adoptedCapRate);
    if (analysis.positionLabel === "optimistic") {
      adoptionSentence = `The adopted capitalisation rate of ${adoptedStr} sits within the lower third of this implied range and is positioned as optimistic (tighter yield).`;
    } else if (analysis.positionLabel === "midpoint") {
      adoptionSentence = `The adopted capitalisation rate of ${adoptedStr} sits near the middle of this implied range and is positioned as midpoint.`;
    } else if (analysis.positionLabel === "conservative") {
      adoptionSentence = `The adopted capitalisation rate of ${adoptedStr} sits within the upper third of this implied range and is positioned as conservative (softer yield).`;
    } else if (analysis.positionLabel === "outside_below") {
      adoptionSentence = `The adopted capitalisation rate of ${adoptedStr} sits below the indicated range of ${rangeText}, reflecting a more optimistic (tighter) position than the recorded sales evidence alone.`;
    } else if (analysis.positionLabel === "outside_above") {
      adoptionSentence = `The adopted capitalisation rate of ${adoptedStr} sits above the indicated range of ${rangeText}, reflecting a more conservative (softer) position than the recorded sales evidence alone.`;
    }
  }

  return [listSentence, impliedSentence, adoptionSentence].filter(Boolean).join(" ");
}

export function effectiveCapRateJustification(
  sales: ComparableSale[] | null | undefined,
  meta: ReportMeta,
): { text: string; autoText: string; isManual: boolean; isDeleted: boolean; isAccepted: boolean } {
  const state: GeneratedBlockState | undefined = meta.capRateJustification;
  const autoText = buildCapRateJustification(sales, meta);
  const isDeleted = state?.deleted === true;
  const isManual = state?.manual === true;
  const isAccepted = state?.accepted === true;
  const text = isDeleted ? "" : isManual ? (state?.text ?? "") : autoText;
  return { text, autoText, isManual, isDeleted, isAccepted };
}

export const CAP_RATE_JUSTIFICATION_HEADING = "Capitalisation-rate justification";

export function buildCapRateCrossReference(
  justification: Pick<ReturnType<typeof effectiveCapRateJustification>, "text" | "isDeleted">,
  adoptedCapRate: string | null | undefined,
  section: string,
): string {
  if (justification.isDeleted || !justification.text.trim() || !section.trim()) return "";
  const target = `Section ${section.trim()} (${CAP_RATE_JUSTIFICATION_HEADING})`;
  const rate = parseNum(adoptedCapRate);
  if (rate != null && rate > 0) {
    return `The adopted capitalisation rate of ${formatYieldNumber(rate)} is derived from the analysed sales yields at ${target}.`;
  }
  return `The derivation of the capitalisation rate from the analysed sales yields is set out at ${target}.`;
}

// ============================================================================
// 3. Adopted metrics summary table
// ============================================================================

export interface AdoptedMetricRow {
  key: AdoptedMetricKey;
  label: string;
  autoRange: string;
  autoAdopted: string;
  range: string;
  adopted: string;
  notes: string;
  isRangeOverridden: boolean;
  isAdoptedOverridden: boolean;
  isNotesOverridden: boolean;
}

function formatRange(values: number[], formatter: (n: number) => string): string {
  const valid = values.filter((n) => Number.isFinite(n) && n > 0);
  if (valid.length === 0) return "—";
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  if (Math.abs(max - min) < 0.005) return formatter(min);
  return `${formatter(min)} – ${formatter(max)}`;
}

export function buildAdoptedMetricsRows(
  sales: ComparableSale[] | null | undefined,
  meta: ReportMeta,
): AdoptedMetricRow[] {
  const activeSales = salesOnReport(sales);
  const activeLeases = (meta.ciLeaseComps ?? []).filter(
    (l) => l.omitFromReport !== true && Boolean(l.address || l.leaseAmount || l.netRentPerM2 || l.nla),
  );
  const activeLandSales = (meta.ciLandSales ?? []).filter(
    (l) => l.omitFromReport !== true && Boolean(l.address || l.price || l.landArea),
  );

  // 1. Net rent per m² (from lease evidence)
  const leaseRentRates: number[] = [];
  for (const lease of activeLeases) {
    const direct = parseNum(lease.netRentPerM2);
    if (direct != null && direct > 0) {
      leaseRentRates.push(direct);
      continue;
    }
    const amt = parseNum(lease.leaseAmount);
    const nla = parseNum(lease.nla);
    if (amt != null && amt > 0 && nla != null && nla > 0) {
      leaseRentRates.push(amt / nla);
    }
  }
  const adoptedRentNum = parseNum(meta.ciAdoptedRentPerM2) ?? parseNum(meta.ciMarketRent);

  // 2. Land value per m² (from vacant land sales, fallback to comparable sales land $/m²)
  const landRates: number[] = [];
  for (const ls of activeLandSales) {
    const p = parseNum(ls.price);
    const a = areaToM2(ls.landArea, ls.landUnit);
    if (p != null && p > 0 && a != null && a > 0) landRates.push(p / a);
  }
  if (landRates.length === 0) {
    for (const s of activeSales) {
      const p = parseNum(s.salePrice);
      const a = areaToM2(s.landArea, s.landUnit);
      if (p != null && p > 0 && a != null && a > 0) landRates.push(p / a);
    }
  }
  const adoptedLandRateNum = parseNum(meta.costApproach?.landRate) ?? parseNum(meta.ciAdoptedLandRate);

  // 3. Building value per m² (from comparable sales building $/m²)
  const buildingRates: number[] = [];
  for (const s of activeSales) {
    const p = parseNum(s.salePrice);
    const b = parseNum(s.gla);
    if (p != null && p > 0 && b != null && b > 0) buildingRates.push(p / b);
  }
  const adoptedBuildingRateNum = parseNum(meta.marketAdoptedRate) ?? parseNum(meta.ciAdoptedBuildingRate);

  // 4. Capitalisation rate (from canonical single-source sale yields)
  const capRates: number[] = [];
  for (const s of activeSales) {
    const linked = findLinkedLeaseForSale(s, activeLeases);
    const r = resolveSaleYield(s, linked);
    if (r.numeric != null && r.numeric > 0) capRates.push(r.numeric);
  }
  const adoptedCapRateNum = parseNum(meta.ciCapRate);

  const overrides = meta.adoptedMetrics?.overrides ?? {};

  const specs: Array<{
    key: AdoptedMetricKey;
    label: string;
    autoRange: string;
    autoAdopted: string;
  }> = [
    {
      key: "netRentPerM2",
      label: "Net rent per m²",
      autoRange: formatRange(leaseRentRates, formatRatePerM2),
      autoAdopted: adoptedRentNum != null ? formatRatePerM2(adoptedRentNum) : "—",
    },
    {
      key: "landValuePerM2",
      label: "Land value per m²",
      autoRange: formatRange(landRates, formatRatePerM2),
      autoAdopted: adoptedLandRateNum != null ? formatRatePerM2(adoptedLandRateNum) : "—",
    },
    {
      key: "buildingValuePerM2",
      label: "Building value per m²",
      autoRange: formatRange(buildingRates, formatRatePerM2),
      autoAdopted: adoptedBuildingRateNum != null ? formatRatePerM2(adoptedBuildingRateNum) : "—",
    },
    {
      key: "capitalisationRate",
      label: "Capitalisation rate",
      autoRange: formatRange(capRates, formatYieldNumber),
      autoAdopted: adoptedCapRateNum != null ? formatYieldNumber(adoptedCapRateNum) : "—",
    },
  ];

  return specs.map((spec) => {
    const ov = overrides[spec.key];
    const isRangeOverridden = ov != null && Object.prototype.hasOwnProperty.call(ov, "range");
    const isAdoptedOverridden = ov != null && Object.prototype.hasOwnProperty.call(ov, "adopted");
    const isNotesOverridden = ov != null && Object.prototype.hasOwnProperty.call(ov, "notes");
    return {
      key: spec.key,
      label: spec.label,
      autoRange: spec.autoRange,
      autoAdopted: spec.autoAdopted,
      range: isRangeOverridden ? (ov.range ?? "") : spec.autoRange,
      adopted: isAdoptedOverridden ? (ov.adopted ?? "") : spec.autoAdopted,
      notes: isNotesOverridden ? (ov.notes ?? "") : "",
      isRangeOverridden,
      isAdoptedOverridden,
      isNotesOverridden,
    };
  });
}

export function hasAdoptedMetricsContent(rows: AdoptedMetricRow[]): boolean {
  return rows.some(
    (r) =>
      (r.range.trim() !== "" && r.range.trim() !== "—")
      || (r.adopted.trim() !== "" && r.adopted.trim() !== "—"),
  );
}

// ============================================================================
// 4. Cost-approach generators: Usable-space table & Land-value conclusion
// ============================================================================

export interface UsableSpaceRow {
  id: string;
  category: string;
  area: string;
  numericArea: number | null;
  notes?: string | undefined;
}

function strVal(values: InspectionValues, key: string): string {
  const v = values[key];
  return typeof v === "string" ? v.trim() : v != null ? String(v).trim() : "";
}

export function buildUsableSpaceRows(
  values: InspectionValues,
  meta: ReportMeta,
): UsableSpaceRow[] {
  const rows: UsableSpaceRow[] = [];
  const seen = new Set<string>();
  const addRow = (id: string, category: string, rawArea: string | undefined, notes?: string) => {
    const areaNum = parseNum(rawArea);
    if (areaNum == null || areaNum <= 0) return;
    const norm = category.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (seen.has(norm)) return;
    seen.add(norm);
    rows.push({
      id,
      category,
      area: String(Math.round(areaNum)),
      numericArea: areaNum,
      notes,
    });
  };

  const cost = meta.costApproach;
  const mainLines = cost?.mainBuilding ?? [];
  const ancLines = cost?.ancillary ?? [];

  // 1. Pull any area categories already entered in costApproach mainBuilding & ancillary
  mainLines.forEach((line, i) => {
    if (line.name && parseNum(line.area)) {
      addRow(`main-${i}`, line.name, line.area);
    }
  });
  ancLines.forEach((line, i) => {
    if (line.name && parseNum(line.area)) {
      // Include hardstand and any area-measured ancillary spaces (skip pure count items like bollards/lights)
      if (!/bollard|light|gate|landscap|fenc/i.test(line.name)) {
        addRow(`anc-${i}`, line.name, line.area);
      }
    }
  });

  // 2. Fallback to inspection area fields if not already represented
  if (rows.length === 0) {
    const gba = strVal(values, "comm_gba");
    const nla = strVal(values, "comm_nla");
    const hardstand = strVal(values, "comm_hardstand");
    const basis = areaBasisLabel(values);
    const basisName = basis === "NLA" ? "Net lettable area (NLA)" : "Gross lettable area (GLA)";
    if (gba) addRow("comm-gba", "Warehouse / Main building (GBA)", gba);
    else if (nla) addRow("comm-nla", basisName, nla);
    if (hardstand) addRow("comm-hardstand", "Hardstand", hardstand);

    const gla = strVal(values, "imp_gla");
    if (gla && rows.length === 0) {
      addRow("imp-gla", "Gross living area (GLA)", gla);
    }
    const livingUp = strVal(values, "area_living_upstairs");
    const livingDown = strVal(values, "area_living_downstairs");
    const garage = strVal(values, "area_garage");
    const verandahs = strVal(values, "area_verandahs");
    const frontPatio = strVal(values, "area_covered_front_patio");
    const rearPatio = strVal(values, "area_covered_rear_patio");
    if (!gla) {
      if (livingUp) addRow("living-up", "Living (upstairs)", livingUp);
      if (livingDown) addRow("living-down", "Living (downstairs)", livingDown);
      if (garage) addRow("garage", "Garage", garage);
    }
    if (verandahs) addRow("verandahs", "Verandahs", verandahs);
    if (frontPatio) addRow("front-patio", "Covered front patio", frontPatio);
    if (rearPatio) addRow("rear-patio", "Covered rear patio", rearPatio);
  }

  return rows;
}

export function effectiveUsableSpace(
  values: InspectionValues,
  meta: ReportMeta,
): { rows: UsableSpaceRow[]; totalArea: number; isManual: boolean; isDeleted: boolean } {
  const state = meta.costApproach?.usableSpace;
  const isDeleted = state?.deleted === true;
  const isManual = state?.manual === true;
  const autoRows = buildUsableSpaceRows(values, meta);
  const rows: UsableSpaceRow[] = isDeleted
    ? []
    : isManual && state?.rows
      ? state.rows.map((r) => ({ ...r, numericArea: parseNum(r.area) }))
      : autoRows;
  const totalArea = rows.reduce((sum, r) => sum + (r.numericArea ?? 0), 0);
  return { rows, totalArea, isManual, isDeleted };
}

export function buildLandValueConclusion(meta: ReportMeta): string {
  const activeLandSales = (meta.ciLandSales ?? []).filter(
    (l) => l.omitFromReport !== true && Boolean(l.address || l.price || l.landArea),
  );
  const analysed: Array<{ number: number; address: string; rate: number }> = [];
  activeLandSales.forEach((sale, idx) => {
    const p = parseNum(sale.price);
    const a = areaToM2(sale.landArea, sale.landUnit);
    if (p != null && p > 0 && a != null && a > 0) {
      analysed.push({
        number: idx + 1,
        address: sale.address?.trim() || `Land Sale ${idx + 1}`,
        rate: p / a,
      });
    }
  });

  if (analysed.length === 0) return "";

  const rates = analysed.map((a) => a.rate);
  const minRate = Math.min(...rates);
  const maxRate = Math.max(...rates);
  const listText = analysed
    .map((a) => `Land Sale ${a.number} (${a.address}) at ${formatRatePerM2(a.rate)}`)
    .join(analysed.length === 2 ? " and " : ", ");

  const first = analysed[0]!;
  const firstSentence =
    analysed.length === 1
      ? `The vacant land sales evidence indicates an analysed land rate of ${formatRatePerM2(first.rate)} (${first.address}).`
      : `The vacant land sales evidence shows analysed land rates ranging from ${formatRatePerM2(minRate)} to ${formatRatePerM2(maxRate)} (${listText}).`;

  const adoptedRate = parseNum(meta.costApproach?.landRate) ?? parseNum(meta.ciAdoptedLandRate);
  const landArea = parseNum(meta.costApproach?.landArea);
  const landValueOverride = parseNum(meta.costApproach?.landValue);

  let secondSentence = "";
  if (adoptedRate != null && adoptedRate > 0) {
    const computedValue =
      landValueOverride ?? (landArea != null && landArea > 0 ? Math.round(landArea * adoptedRate) : null);
    if (landArea != null && landArea > 0 && computedValue != null) {
      secondSentence = `Having regard to the size, location and planning attributes of the subject site, a land rate of ${formatRatePerM2(adoptedRate)} has been adopted, indicating a land value of ${formatMoney(computedValue)} (${Math.round(landArea).toLocaleString("en-AU")} m² × ${formatRatePerM2(adoptedRate)}).`;
    } else {
      secondSentence = `Having regard to the attributes of the subject site, a land rate of ${formatRatePerM2(adoptedRate)} has been adopted.`;
    }
  } else if (landValueOverride != null && landValueOverride > 0) {
    secondSentence = `Based on the vacant land sales evidence, a land value of ${formatMoney(landValueOverride)} has been adopted.`;
  }

  return [firstSentence, secondSentence].filter(Boolean).join(" ");
}

export function effectiveLandValueConclusion(
  meta: ReportMeta,
): { text: string; autoText: string; isManual: boolean; isDeleted: boolean; isAccepted: boolean } {
  const state = meta.costApproach?.landValueConclusion;
  const autoText = buildLandValueConclusion(meta);
  const isDeleted = state?.deleted === true;
  const isManual = state?.manual === true;
  const isAccepted = state?.accepted === true;
  const text = isDeleted ? "" : isManual ? (state?.text ?? "") : autoText;
  return { text, autoText, isManual, isDeleted, isAccepted };
}

// ============================================================================
// 5. Four-part Highest and Best Use statement
// ============================================================================

function vacantUseLabel(values: InspectionValues): string {
  const notes = strVal(values, "prop_hbu_vacant_notes");
  const selected = strVal(values, "prop_hbu_vacant");
  if (notes && /^other$/i.test(selected)) return notes.replace(/\.$/, "");
  const blob = [
    strVal(values, "prop_type_residential"),
    strVal(values, "prop_type_commercial"),
    strVal(values, "prop_type_industrial"),
    strVal(values, "prop_type_rural"),
    strVal(values, "prop_type_specialised"),
  ]
    .join(" ")
    .toLowerCase();
  if (blob.includes("commercial")) return "commercial development";
  if (blob.includes("industrial")) return "industrial development";
  if (blob.includes("rural") && !blob.includes("residential")) return "rural / primary production use";
  if (blob.includes("rural")) return "rural residential development";
  if (blob.includes("development site")) return "development consistent with the recorded zoning";
  return "development as a single unit dwelling";
}

function collectRecordedOverlays(values: InspectionValues): string[] {
  const overlays: string[] = [];
  const check = (key: string, label: string) => {
    const val = strVal(values, key);
    if (!val || /^(no|none|nil|n\/a|not applicable|not affected)$/i.test(val)) return;
    overlays.push(/^(yes|affected|true)$/i.test(val) ? label : `${label} (${val})`);
  };
  check("prop_flood", "flood hazard");
  check("prop_bushfire", "bushfire hazard");
  check("prop_heritage", "heritage");
  check("prop_acid_sulfate", "acid sulfate soils");
  check("prop_landslide", "landslide hazard");
  check("prop_overlays", "planning overlays");
  check("prop_easements", "easements/encumbrances");
  return overlays;
}

export function buildFourPartHighestBestUse(
  values: InspectionValues,
  meta?: ReportMeta,
  narrative?: Partial<ReportNarrative>,
): string {
  const definition = BOILERPLATE.highestAndBestUse;
  const vacant = isVacantLand(values as Parameters<typeof isVacantLand>[0]);

  // 1. Physically possible
  const siteArea = strVal(values, "prop_usable_sitearea") || strVal(values, "prop_sitearea");
  const areaUnit = strVal(values, "prop_areaunit") || "m²";
  const shape = strVal(values, "prop_shape");
  const topography = strVal(values, "prop_topography") || strVal(values, "prop_slope");
  const buildingArea = strVal(values, "comm_gba") || strVal(values, "comm_nla") || strVal(values, "imp_gla");
  const physParts: string[] = [];
  if (siteArea) {
    physParts.push(`The subject site has a recorded area of ${siteArea} ${/m²|m2|ha/i.test(siteArea) ? "" : areaUnit}`.trim());
  }
  const siteAttrs = [shape && `${shape.toLowerCase()} in shape`, topography && `${topography.toLowerCase()} topography`].filter(Boolean);
  if (siteAttrs.length > 0) {
    physParts.push(`with ${siteAttrs.join(" and ")}`);
  }
  const physicalSentence = physParts.length > 0
    ? `Physically possible: ${physParts.join(" ")}, ${vacant ? "which physically supports development consistent with surrounding properties" : buildingArea ? `and is improved with existing building improvements of ${buildingArea} m² that are physically suited to ongoing occupation` : "and is physically capable of supporting its existing improved use"}.`
    : `Physically possible: The site’s physical dimensions, access and configuration support ${vacant ? "development consistent with surrounding properties" : "continued occupation of the existing improvements"}.`;

  // 2. Legally permissible
  const zoning = strVal(values, "prop_zoning");
  const lga = strVal(values, "prop_lga");
  const overlays = collectRecordedOverlays(values);
  const zonePhrase = zoning
    ? `zoned ${zoning}${lga ? ` under the ${lga} planning scheme` : ""}`
    : lga
      ? `governed by the ${lga} planning scheme`
      : "subject to the prevailing town planning scheme";
  const overlayPhrase = overlays.length > 0
    ? ` Recorded planning constraints and overlays include ${overlays.join(", ")}, which must be observed in any ongoing use or future development.`
    : " No material planning overlays or title restrictions have been recorded that would prevent the permitted use.";
  const legalSentence = `Legally permissible: The property is ${zonePhrase}, under which ${vacant ? vacantUseLabel(values) : "the existing use"} is legally permissible.${overlayPhrase}`;

  // 3. Financially feasible
  const occupancy = strVal(values, "comm_occupancy");
  const passingRent = strVal(values, "comm_passing_rent") || meta?.subjectPassingRent || "";
  const adoptedRent = meta?.ciAdoptedRentPerM2 || meta?.ciMarketRent || "";
  const marketBits: string[] = [];
  if (occupancy) marketBits.push(`recorded occupancy status (${occupancy.toLowerCase()})`);
  if (adoptedRent) marketBits.push(`adopted market rent of $${adoptedRent}/m²`);
  else if (passingRent) marketBits.push(`recorded passing rent of ${passingRent}`);
  const hasMarketNarrative = Boolean(narrative?.marketLocality?.trim() || narrative?.marketRegion?.trim());
  const feasibleSentence = marketBits.length > 0
    ? `Financially feasible: Having regard to the ${marketBits.join(" and ")} and prevailing local market conditions, ${vacant ? vacantUseLabel(values) : "continued operation of the existing use"} generates a positive return sufficient to satisfy market expectations.`
    : `Financially feasible: Having regard to ${hasMarketNarrative ? "the local market evidence recorded in this report" : "prevailing local market conditions"}, ${vacant ? vacantUseLabel(values) : "the existing use"} is economically viable and supported by market demand.`;

  // 4. Maximally productive
  const asImproved = strVal(values, "prop_hbu");
  const zoneTail = zoning
    ? `in accordance with the current ${zoning} zoning`
    : "in accordance with the current town planning scheme";
  let conclusionCore = "";
  if (vacant) {
    const use = vacantUseLabel(values);
    conclusionCore = /^the highest and best use/i.test(use)
      ? use.replace(/\.$/, "")
      : `the highest and best use of the property is for ${use} ${zoneTail}`;
  } else if (asImproved && !/^(yes|no)$/i.test(asImproved)) {
    conclusionCore = `the highest and best use of the property is ${asImproved.replace(/\.$/, "")}`;
  } else {
    const typeBlob = [
      strVal(values, "prop_type_commercial"),
      strVal(values, "prop_type_industrial"),
      strVal(values, "prop_type_residential"),
      strVal(values, "prop_type_rural"),
    ]
      .filter(Boolean)
      .join(" / ");
    conclusionCore = typeBlob
      ? `the highest and best use of the property is its continued improved use (${typeBlob}) ${zoneTail}`
      : `the highest and best use of the property is its current improved use ${zoneTail}`;
  }
  const maximalSentence = `Maximally productive: Among the physically possible, legally permissible and financially feasible uses, ${conclusionCore}.`;

  return [definition, physicalSentence, legalSentence, feasibleSentence, maximalSentence].join("\n\n");
}

// ============================================================================
// 6. Purpose and reliance statement
// ============================================================================

export interface PurposeAndRelianceResult {
  text: string;
  purpose: string;
  instructingParty: string;
  missingPurpose: boolean;
}

export function buildPurposeAndReliance(
  values: InspectionValues,
  _meta?: ReportMeta,
): PurposeAndRelianceResult {
  const rawPurpose =
    strVal(values, "insp_purpose")
    || strVal(values, "prop_purpose")
    || strVal(values, "instr_purpose")
    || strVal(values, "prop_assignment");
  // Clean internal report-type suffixes, leading sentence wrappers, and trailing punctuation
  const cleanedPurpose = rawPurpose
    .replace(/\s*[–—-]\s*(shawn|murray|phil).*$/i, "")
    .replace(/^shawn\s*(exam|full|commercial|industrial)?\s*[–—:-]?\s*/i, "")
    .replace(/^to\s+(?:assess|determine|establish)\s+(?:the\s+)?(?:current\s+)?market\s+value\s+(?:of\s+(?:the\s+)?(?:subject\s+)?property\s+)?for\s+/i, "")
    .replace(/^(?:market\s+)?valuation\s+for\s+/i, "")
    .replace(/^for\s+/i, "")
    .replace(/[.,;:\s]+$/g, "")
    .replace(/\s+only$/i, "")
    .trim();
  // Instructing party defaults to the registered owner when not overridden.
  const instructingParty =
    strVal(values, "instr_from_name") || strVal(values, "prop_owner") || "the instructing party";

  if (!cleanedPurpose) {
    return {
      text: `This valuation has been prepared for [VALUATION PURPOSE NOT RECORDED — enter purpose in inspection form] purposes only and may be relied upon solely by ${instructingParty}. No other party may rely on this report without the valuer’s prior written authorisation.`,
      purpose: "",
      instructingParty,
      missingPurpose: true,
    };
  }

  const purposeDisplay = /purposes?$/i.test(cleanedPurpose)
    ? cleanedPurpose
    : `${cleanedPurpose} purposes`;
  return {
    text: `This valuation has been prepared for ${purposeDisplay} only and may be relied upon solely by ${instructingParty}. No other party may rely on this report without the valuer’s prior written authorisation.`,
    purpose: cleanedPurpose,
    instructingParty,
    missingPurpose: false,
  };
}

// ============================================================================
// 7. Executive summary compact key metrics table (GLA, no blank rows)
// ============================================================================

export interface ExecutiveKeyMetricRow {
  key: ExecutiveMetricKey;
  label: string;
  autoValue: string;
  value: string;
  isOverridden: boolean;
}

export function buildExecutiveKeyMetrics(
  values: InspectionValues,
  meta: ReportMeta,
): ExecutiveKeyMetricRow[] {
  const gla =
    parseNum(meta.marketBuildingArea)
    ?? parseNum(meta.ciAreaOverride)
    ?? parseNum(strVal(values, "comm_nla"))
    ?? parseNum(strVal(values, "comm_gba"))
    ?? parseNum(strVal(values, "imp_gla"));

  const passingIncome =
    parseNum(meta.ciPassingRentOverride)
    ?? parseNum(meta.subjectPassingRent)
    ?? parseNum(meta.ciStartingRent)
    ?? parseNum(strVal(values, "comm_passing_rent"));

  const adoptedRentPerM2 = parseNum(meta.ciAdoptedRentPerM2) ?? parseNum(meta.ciMarketRent);
  const marketIncome =
    parseNum(meta.subjectMarketRent)
    ?? (adoptedRentPerM2 != null && gla != null && gla > 0 ? Math.round(adoptedRentPerM2 * gla) : null);

  const adoptedYield = parseNum(meta.ciCapRate);

  const adoptedValue = parseNum(meta.valueAmount);
  const ratePerSqmGla =
    parseNum(meta.marketAdoptedRate)
    ?? parseNum(meta.ciAdoptedBuildingRate)
    ?? (adoptedValue != null && gla != null && gla > 0 ? Math.round(adoptedValue / gla) : null);

  const landRate = parseNum(meta.costApproach?.landRate) ?? parseNum(meta.ciAdoptedLandRate);

  const overrides = meta.executiveKeyMetrics?.overrides ?? {};

  const specs: Array<{ key: ExecutiveMetricKey; label: string; autoValue: string }> = [
    {
      key: "passingIncome",
      label: "Passing income",
      autoValue: passingIncome != null && passingIncome > 0 ? `${formatMoney(passingIncome)} p.a.` : "",
    },
    {
      key: "marketIncome",
      label: "Market income",
      autoValue: marketIncome != null && marketIncome > 0 ? `${formatMoney(marketIncome)} p.a.` : "",
    },
    {
      key: "adoptedYield",
      label: "Adopted yield",
      autoValue: adoptedYield != null && adoptedYield > 0 ? formatYieldNumber(adoptedYield) : "",
    },
    {
      key: "ratePerSqmGla",
      label: "$/m² GLA",
      autoValue: ratePerSqmGla != null && ratePerSqmGla > 0 ? formatRatePerM2(ratePerSqmGla) : "",
    },
    {
      key: "landRate",
      label: "Land rate",
      autoValue: landRate != null && landRate > 0 ? formatRatePerM2(landRate) : "",
    },
  ];

  return specs.map((spec) => {
    const isOverridden = Object.prototype.hasOwnProperty.call(overrides, spec.key);
    const value = isOverridden ? String(overrides[spec.key] ?? "").trim() : spec.autoValue;
    return {
      key: spec.key,
      label: spec.label,
      autoValue: spec.autoValue,
      value,
      isOverridden,
    };
  });
}

export function nonBlankExecutiveKeyMetrics(
  values: InspectionValues,
  meta: ReportMeta,
): ExecutiveKeyMetricRow[] {
  if (meta.executiveKeyMetrics?.deleted === true) return [];
  return buildExecutiveKeyMetrics(values, meta).filter((r) => r.value.trim() !== "" && r.value.trim() !== "—");
}

// ============================================================================
// 8. Multi-paragraph standard Assumptions block
// ============================================================================

export function buildStandardAssumptions(): string {
  return [
    "Building approvals and structural integrity: This valuation assumes that all buildings and improvements erected on the subject land have been constructed in accordance with all necessary statutory building approvals, planning consents and relevant Australian Standards, and are structurally sound and free from latent defects, pest infestation or hazardous building materials. No structural survey, building inspection or testing of services has been carried out.",
    "Environmental condition: This valuation assumes that the subject land and improvements are free from contamination, hazardous substances or adverse environmental conditions that would materially affect market value or ongoing occupation, other than any matters expressly recorded in this report. No environmental audit or soil testing has been undertaken.",
    "Lease interpretation: Where the property is subject to an existing lease or occupancy arrangement, this valuation relies upon the lease particulars and rental information supplied to the valuer and assumes that all covenants are legally enforceable and complied with by the respective parties. No formal legal review of lease documentation has been conducted.",
    "Market movement: This valuation reflects market conditions prevailing as at the stated date of valuation only. Property markets are subject to ongoing fluctuations arising from economic conditions, interest-rate movements and changes in supply and demand; accordingly, the assessed value may change over time and should not be relied upon beyond the stated reliance period without review.",
    "Specialist expertise: The valuer is not a qualified structural engineer, building certifier, environmental consultant, town planner or legal practitioner and does not purport to provide expert advice in those disciplines. Should the instructing party require verification of any structural, environmental, statutory or legal matter, appropriate independent specialist advice should be obtained.",
  ].join("\n\n");
}

// ============================================================================
// 9. Standard Title Particulars assumption sentence
// ============================================================================

export const STANDARD_TITLE_ASSUMPTION =
  "This valuation assumes that there are no unknown easements, encumbrances or restrictions affecting the title that would materially affect value.";

export function effectiveTitleAssumption(
  meta: ReportMeta,
): { text: string; isManual: boolean; isDeleted: boolean } {
  const state = meta.titleAssumption;
  const isDeleted = state?.deleted === true;
  const isManual = state?.manual === true;
  const text = isDeleted ? "" : isManual ? (state?.text ?? "") : STANDARD_TITLE_ASSUMPTION;
  return { text, isManual, isDeleted };
}
