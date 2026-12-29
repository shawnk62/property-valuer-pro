/**
 * Queensland statutory and Australian GST calculators used by the feasibility engine.
 *
 * Official sources (verified Dec 2026)
 * - QLD Transfer Duty & AFAD (8% on foreign residential land acquisitions):
 *   https://qro.qld.gov.au/duties/transfer-duty/calculate/rates/
 * - QLD Land Tax — Individuals (resident, $600,000 threshold, assessed at midnight 30 June):
 *   https://qro.qld.gov.au/land-tax/calculate/individual/
 * - QLD Land Tax — Absentees (foreign individuals, $350,000 threshold + 3% absentee surcharge):
 *   https://qro.qld.gov.au/land-tax/calculate/absentee/
 * - QLD Land Tax — Companies & Trusts / Foreign Companies & Trusts ($350,000 threshold + 3% foreign surcharge):
 *   https://qro.qld.gov.au/land-tax/calculate/foreign-company-trust/
 * - QLeave Building & Construction Industry Levy (0.575% on work valued at $150,000 or more, ex-GST):
 *   https://www.qleave.qld.gov.au/building-and-construction/levy-payers/paying-the-levy/levy-calculator
 * - Australian GST (1/11th; Margin Scheme Div 75; Div 81 GST-free statutory fees; GST at settlement Subdiv 14-E):
 *   https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/in-detail/your-industry/property/gst-at-settlement
 */

import type { GstBasis, LandTaxEntity } from "./types";

export function finite(n: number | null | undefined, fallback = 0): number {
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

export function nonNegative(n: number | null | undefined): number {
  return Math.max(0, finite(n));
}

/** Round to cents, avoiding binary artefacts such as 1.005. */
export function roundCents(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON * Math.sign(n) * Math.abs(n)) * 100) / 100;
}

/** Number of $100 units, or part thereof (QRO duty is charged per $100 or part of $100). */
function hundredsOrPart(amount: number): number {
  if (amount <= 0) return 0;
  return Math.ceil(amount / 100 - 1e-9);
}

export interface TransferDutyOptions {
  isForeignAcquirer?: boolean;
  /** AFAD applies only to residential land. Default true. */
  residentialLand?: boolean;
}

export interface TransferDutyResult {
  dutiableValue: number;
  baseDuty: number;
  afad: number;
  totalDuty: number;
}

export function qldTransferDuty(dutiableValue: number, options: TransferDutyOptions = {}): TransferDutyResult {
  const v = nonNegative(dutiableValue);
  let base = 0;
  if (v <= 5000) base = 0;
  else if (v <= 75000) base = 1.5 * hundredsOrPart(v - 5000);
  else if (v <= 540000) base = 1050 + 3.5 * hundredsOrPart(v - 75000);
  else if (v <= 1000000) base = 17325 + 4.5 * hundredsOrPart(v - 540000);
  else base = 38025 + 5.75 * hundredsOrPart(v - 1000000);

  const afad = options.isForeignAcquirer && (options.residentialLand ?? true) ? 0.08 * v : 0;
  return {
    dutiableValue: v,
    baseDuty: roundCents(base),
    afad: roundCents(afad),
    totalDuty: roundCents(base + afad),
  };
}

export interface LandTaxOptions {
  /** Foreign / absentee owner flag. */
  isForeignOwner?: boolean;
}

export interface LandTaxResult {
  taxableValue: number;
  baseTax: number;
  surcharge: number;
  totalTax: number;
}

const FOREIGN_SURCHARGE_THRESHOLD = 350000;
const FOREIGN_SURCHARGE_RATE = 0.03;

/**
 * Queensland Land Tax (assessed on Valuer-General statutory land value held at midnight 30 June).
 * - Resident individual: https://qro.qld.gov.au/land-tax/calculate/individual/ ($600k threshold)
 * - Foreign / absentee individual: https://qro.qld.gov.au/land-tax/calculate/absentee/ ($350k threshold + 3% surcharge)
 * - Company / trustee (incl. foreign): https://qro.qld.gov.au/land-tax/calculate/foreign-company-trust/ ($350k threshold + 3% surcharge if foreign)
 */
export function qldLandTax(
  taxableValue: number,
  entity: LandTaxEntity = "company-trust",
  options: LandTaxOptions = {},
): LandTaxResult {
  const v = nonNegative(taxableValue);
  const isForeign = Boolean(options.isForeignOwner);
  let base = 0;

  if (entity === "exempt") {
    base = 0;
  } else if (entity === "individual" && !isForeign) {
    // Resident individual scale ($600,000 threshold)
    if (v < 600000) base = 0;
    else if (v < 1000000) base = 500 + 0.01 * (v - 600000);
    else if (v < 3000000) base = 4500 + 0.0165 * (v - 1000000);
    else if (v < 5000000) base = 37500 + 0.0125 * (v - 3000000);
    else if (v < 10000000) base = 62500 + 0.0175 * (v - 5000000);
    else base = 150000 + 0.0225 * (v - 10000000);
  } else if (entity === "individual" && isForeign) {
    // QRO Absentee individual scale ($350,000 threshold)
    // Source: https://qro.qld.gov.au/land-tax/calculate/absentee/
    if (v < 350000) base = 0;
    else if (v < 2250000) base = 1450 + 0.017 * (v - 350000);
    else if (v < 5000000) base = 33750 + 0.015 * (v - 2250000);
    else if (v < 10000000) base = 75000 + 0.02 * (v - 5000000);
    else base = 175000 + 0.025 * (v - 10000000);
  } else {
    // Company & trustee scale ($350,000 threshold)
    // Source: https://qro.qld.gov.au/land-tax/calculate/foreign-company-trust/
    if (v < 350000) base = 0;
    else if (v < 2250000) base = 1450 + 0.017 * (v - 350000);
    else if (v < 5000000) base = 33750 + 0.015 * (v - 2250000);
    else if (v < 10000000) base = 75000 + 0.0225 * (v - 5000000);
    else base = 187500 + 0.0275 * (v - 10000000);
  }

  const surcharge =
    entity !== "exempt" && isForeign && v >= FOREIGN_SURCHARGE_THRESHOLD
      ? FOREIGN_SURCHARGE_RATE * (v - FOREIGN_SURCHARGE_THRESHOLD)
      : 0;

  return {
    taxableValue: v,
    baseTax: roundCents(base),
    surcharge: roundCents(surcharge),
    totalTax: roundCents(base + surcharge),
  };
}

/**
 * QLeave Building & Construction Industry Levy (effective from 1 July 2020):
 * - Threshold: $150,000 (ex-GST) or above
 * - Rate: 0.575% (0.35% Long Service Leave + 0.10% CSQ Training + 0.125% WHSQ)
 * - Base: Base build + siteworks/civil cost, ex-GST, excluding contingency.
 * Source: https://www.qleave.qld.gov.au/building-and-construction/levy-payers/paying-the-levy/levy-calculator
 */
export const QLEAVE_THRESHOLD = 150000;
export const QLEAVE_RATE = 0.00575;

/** QLeave levy: 0.575% of ex-GST base build + civil cost when valued at $150,000 or more, otherwise nil. */
export function qleaveLevy(constructionCostExGst: number): number {
  const c = nonNegative(constructionCostExGst);
  return c >= QLEAVE_THRESHOLD ? roundCents(c * QLEAVE_RATE) : 0;
}

export interface GstOnSaleInput {
  /** GST-inclusive consideration. */
  grossSale: number;
  basis: GstBasis;
  /** Land cost allocated to this supply (margin scheme only). */
  allocatedLandCost?: number;
}

/** GST payable on a sale. Standard: 1/11 of price. Margin scheme: 1/11 of (price − allocated land), floored at 0. Exempt: 0. */
export function gstOnSale(input: GstOnSaleInput): number {
  const sale = nonNegative(input.grossSale);
  switch (input.basis) {
    case "standard":
      return sale / 11;
    case "margin-scheme":
      return Math.max(0, sale - nonNegative(input.allocatedLandCost)) / 11;
    case "exempt":
      return 0;
    default:
      return 0;
  }
}

export const GST_RATE = 0.1;

/** GST component included in a GST-inclusive amount that bears GST at 10%. */
export function gstComponent(gstInclusiveAmount: number): number {
  return nonNegative(gstInclusiveAmount) / 11;
}
