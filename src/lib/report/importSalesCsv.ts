/**
 * Parse an RP Data (or similar) property-export CSV into ComparableSale rows.
 * Shared across all report types — the sales list/grid is report-type agnostic;
 * only report output formatting differs by type.
 */
import { defaultAdjustments } from "./adjustmentGrid";
import type { ComparableSale } from "./types";

export type SalesCsvField =
  | "address"
  | "saleDate"
  | "salePrice"
  | "landArea"
  | "gla"
  | "beds"
  | "baths"
  | "cars"
  | "passingRent"
  | "marketRent"
  | "comments";

/** Normalise header text for matching. */
function normHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Exact header aliases (highest priority).
 */
const EXACT_ALIASES: Record<SalesCsvField, string[]> = {
  address: [
    "address",
    "property address",
    "full address",
    "street address",
    "property",
    "site address",
  ],
  saleDate: [
    "sale date",
    "sold date",
    "contract date",
    "settlement date",
    "date of sale",
    "sale settled",
    "sold",
  ],
  salePrice: [
    "sale price",
    "sold price",
    "price",
    "sale amount",
    "consideration",
    "sold amount",
  ],
  landArea: [
    "land area",
    "land size",
    "site area",
    "lot size",
    "land area m2",
    "land area sqm",
    "land m2",
    "site area m2",
    "land size m2",
  ],
  gla: [
    "gla",
    "nla",
    "gba",
    "floor area",
    "building area",
    "living area",
    "internal area",
    "floor area m2",
    "building area m2",
    "gla m2",
    "nla m2",
    "lettable area",
  ],
  beds: ["beds", "bed", "bedrooms", "bedroom"],
  baths: ["baths", "bath", "bathrooms", "bathroom"],
  cars: ["cars", "car", "car spaces", "carspaces", "parking", "garage", "garages"],
  passingRent: [
    "passing rent",
    "actual rent",
    "net passing rent",
    "current rent",
    "rent pa",
    "net rent",
    "annual rent",
  ],
  marketRent: [
    "market rent",
    "net market rent",
    "estimated market rent",
    "assessed market rent",
    "market income",
  ],
  comments: [
    "comments",
    "comment",
    "notes",
    "description",
    "remarks",
    "property description",
    "summary",
  ],
};

/**
 * Multi-word / unambiguous substring aliases (fallback only when no exact match).
 * Overly broad single words like "area", "land", or "price" are intentionally excluded
 * so headers like "Floor Area" or "Price/m2" are never mis-mapped.
 */
const SUBSTRING_ALIASES: Record<SalesCsvField, string[]> = {
  address: ["property address", "street address", "full address", "site address"],
  saleDate: ["sale date", "sold date", "contract date", "settlement date", "date of sale"],
  salePrice: ["sale price", "sold price", "sale amount", "sold amount", "consideration"],
  landArea: ["land area", "land size", "site area", "lot size", "land m2"],
  gla: ["floor area", "building area", "living area", "internal area", "lettable area", "gla", "nla", "gba"],
  beds: ["bedroom", "beds"],
  baths: ["bathroom", "baths"],
  cars: ["car space", "carspace", "parking", "garage"],
  passingRent: ["passing rent", "actual rent", "current rent", "net rent", "annual rent"],
  marketRent: ["market rent", "market income"],
  comments: ["property description", "comments", "remarks"],
};

const ACRES_TO_HA = 0.40468564224;

function isPerUnitRateHeader(n: string): boolean {
  return /\b(per m2|per sqm|per m|m2|sqm|per ha|rate)\b/.test(n) && /\b(price|sale|sold|rent)\b/.test(n);
}

/** Rent expressed per unit of area (psm, per sqm, /m², pm2 …) — never an annual rent. */
function isPerAreaRentHeader(header: string): boolean {
  const raw = header.toLowerCase();
  const n = normHeader(header);
  if (/\/\s*(m²|m2|sq\.?\s*m|sqm|sq\.?\s*ft|ft)/.test(raw)) return true;
  if (/\bp\.?\s*s\.?\s*m\b|\bp\.?\s*m\.?\s*2\b/.test(raw)) return true;
  return /\b(psm|pm2|per sqm|per sq m|per square metre|per square meter|sqm|m2|per m2|sq m|per ha|rate)\b/.test(n);
}

function isGrossRentHeader(n: string): boolean {
  return /\bgross\b/.test(n) && /\b(rent|rental|income)\b/.test(n);
}

/**
 * Priority of a header as the passing-rent source (lower wins), or null if it is not
 * an annual net rent. A bare "Rent" is ambiguous (it may be weekly) and is skipped.
 */
function passingRentRank(header: string): number | null {
  const n = normHeader(header);
  if (!n || !/\b(rent|rental)\b/.test(n)) return null;
  if (isPerAreaRentHeader(header) || isGrossRentHeader(n)) return null;
  if (/\bmarket\b/.test(n)) return null;
  if (/\b(passing|actual|current)\b/.test(n)) return 0;
  if (/\bnet\b/.test(n)) return 1;
  if (/\b(pa|p a|annual|annum|yearly)\b/.test(n)) return 2;
  return null;
}

function marketRentRank(header: string): number | null {
  const n = normHeader(header);
  if (!n || !/\bmarket\b/.test(n) || !/\b(rent|income)\b/.test(n)) return null;
  if (isPerAreaRentHeader(header) || isGrossRentHeader(n)) return null;
  return 0;
}

/**
 * Priority of a building-area header (lower wins): GLA, then NLA, then
 * building / floor / living / internal / lettable area, then GBA.
 */
function buildingAreaRank(header: string): number | null {
  const n = normHeader(header);
  if (!n) return null;
  if (/\b(land|site|lot)\b/.test(n)) return null;
  if (/\b(per|rate|price)\b/.test(n)) return null;
  if (/\bgla\b|gross lettable area|gross leasable area|gross living area/.test(n)) return 0;
  if (/\bnla\b|net lettable area|net leasable area/.test(n)) return 1;
  if (/\b(building|floor|living|internal|lettable|leasable) area\b/.test(n)) return 2;
  if (/\bgba\b|gross building area|gross floor area/.test(n)) return 3;
  return null;
}

type LandHeaderUnit = "m2" | "ha" | "acre";

function landHeaderUnit(header: string): LandHeaderUnit {
  const raw = header.toLowerCase();
  if (/\bacres?\b|\(ac\)/.test(raw)) return "acre";
  if (/\bhectares?\b|\bha\b/.test(raw)) return "ha";
  return "m2";
}

function matchField(header: string): SalesCsvField | null {
  const n = normHeader(header);
  if (!n) return null;

  // Pass 1: exact match across all fields
  for (const [field, aliases] of Object.entries(EXACT_ALIASES) as [SalesCsvField, string[]][]) {
    if (aliases.includes(n)) return field;
  }

  // Pass 2: unambiguous substring match (skip rate-per-m2 columns for price/rent)
  for (const [field, aliases] of Object.entries(SUBSTRING_ALIASES) as [SalesCsvField, string[]][]) {
    if ((field === "salePrice" || field === "passingRent" || field === "marketRent") && isPerUnitRateHeader(n)) {
      continue;
    }
    for (const a of aliases) {
      if (n.includes(a)) return field;
    }
  }
  return null;
}

function isLandAreaHeader(header: string): boolean {
  const n = normHeader(header);
  if (!n || /\b(price|rate|per)\b/.test(n)) return false;
  return EXACT_ALIASES.landArea.includes(n) || SUBSTRING_ALIASES.landArea.some((a) => n.includes(a));
}

/** Minimal RFC4180-ish CSV parse (quoted fields, commas, newlines in quotes). */
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0;
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, "");

  while (i < s.length) {
    const ch = s[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      i += 1;
      continue;
    }
    if (ch === "\r") {
      if (s[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i += 1;
      continue;
    }
    if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i += 1;
      continue;
    }
    cell += ch;
    i += 1;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `sale-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface SalesCsvImportResult {
  sales: ComparableSale[];
  mapped: Partial<Record<SalesCsvField, string>>;
  unmappedHeaders: string[];
  skippedRows: number;
  warnings: string[];
}

/**
 * Parse a CSV string into ComparableSale rows.
 * Only imports rows that have at least an address, sale price, or sale date.
 */
export function importSalesFromCsv(text: string): SalesCsvImportResult {
  const warnings: string[] = [];
  const table = parseCsvText(text);
  if (table.length < 2) {
    return {
      sales: [],
      mapped: {},
      unmappedHeaders: [],
      skippedRows: 0,
      warnings: ["CSV has no data rows (need a header row and at least one sale)."],
    };
  }

  const headers = table[0]!.map((h) => h.trim());
  const colIndex: Partial<Record<SalesCsvField, number>> = {};
  const mapped: Partial<Record<SalesCsvField, string>> = {};
  const unmappedHeaders: string[] = [];

  // Columns claimed by priority rules (building area, rents) are not reused for other fields.
  const claimed = new Set<number>();
  const pickBest = (rank: (h: string) => number | null): number | undefined => {
    let bestIdx: number | undefined;
    let bestRank = Number.POSITIVE_INFINITY;
    headers.forEach((h, idx) => {
      const r = rank(h);
      if (r != null && r < bestRank) {
        bestRank = r;
        bestIdx = idx;
      }
    });
    return bestIdx;
  };

  const glaIdx = pickBest(buildingAreaRank);
  if (glaIdx !== undefined) {
    colIndex.gla = glaIdx;
    mapped.gla = headers[glaIdx]!;
    claimed.add(glaIdx);
  }
  const passingIdx = pickBest(passingRentRank);
  if (passingIdx !== undefined && !claimed.has(passingIdx)) {
    colIndex.passingRent = passingIdx;
    mapped.passingRent = headers[passingIdx]!;
    claimed.add(passingIdx);
  }
  const marketIdx = pickBest(marketRentRank);
  if (marketIdx !== undefined && !claimed.has(marketIdx)) {
    colIndex.marketRent = marketIdx;
    mapped.marketRent = headers[marketIdx]!;
    claimed.add(marketIdx);
  }

  const priorityFields = new Set<SalesCsvField>(["gla", "passingRent", "marketRent"]);

  // Pass 1: assign exact matches first so they always beat substring matches on earlier columns
  const unmatchedIndices: number[] = [];
  headers.forEach((h, idx) => {
    if (claimed.has(idx)) return;
    const n = normHeader(h);
    let exactField: SalesCsvField | null = null;
    if (n) {
      for (const [field, aliases] of Object.entries(EXACT_ALIASES) as [SalesCsvField, string[]][]) {
        if (priorityFields.has(field)) continue;
        if (aliases.includes(n)) {
          exactField = field;
          break;
        }
      }
    }
    if (exactField && colIndex[exactField] === undefined) {
      colIndex[exactField] = idx;
      mapped[exactField] = h;
    } else {
      unmatchedIndices.push(idx);
    }
  });

  // Pass 2: assign remaining headers via matchField
  for (const idx of unmatchedIndices) {
    const h = headers[idx]!;
    const field = matchField(h);
    if (field && !priorityFields.has(field) && colIndex[field] === undefined) {
      colIndex[field] = idx;
      mapped[field] = h;
    } else if (field === "landArea" && colIndex.landArea !== undefined && isLandAreaHeader(h)) {
      // A second land-area column is a duplicate, not an unmapped header.
    } else if (h) {
      unmappedHeaders.push(h);
    }
  }

  // Land-area column may carry its unit in the header, e.g. "Land Area (ha)".
  if (colIndex.landArea === undefined) {
    const idx = headers.findIndex((h, i) => !claimed.has(i) && isLandAreaHeader(h) && landHeaderUnit(h) !== "m2");
    if (idx >= 0) {
      colIndex.landArea = idx;
      mapped.landArea = headers[idx]!;
      const at = unmappedHeaders.indexOf(headers[idx]!);
      if (at >= 0) unmappedHeaders.splice(at, 1);
    }
  }
  const landUnitFromHeader: LandHeaderUnit =
    colIndex.landArea !== undefined ? landHeaderUnit(headers[colIndex.landArea]!) : "m2";

  if (colIndex.address === undefined && colIndex.salePrice === undefined) {
    warnings.push(
      "Could not find Address or Sale price columns. Check the CSV header names from RP Data.",
    );
  }

  const sales: ComparableSale[] = [];
  let skippedRows = 0;

  for (let r = 1; r < table.length; r++) {
    const cells = table[r]!;
    const get = (f: SalesCsvField) => {
      const idx = colIndex[f];
      if (idx === undefined) return "";
      return String(cells[idx] ?? "").trim();
    };

    const address = get("address");
    const saleDate = get("saleDate");
    const salePrice = get("salePrice");
    const landArea = get("landArea");
    const gla = get("gla");
    const beds = get("beds");
    const baths = get("baths");
    const cars = get("cars");
    const passingRent = get("passingRent");
    const marketRent = get("marketRent");
    const comments = get("comments");

    if (!address && !salePrice && !saleDate) {
      skippedRows += 1;
      continue;
    }

    const land = normaliseImportedLandArea(landArea, landUnitFromHeader);

    sales.push({
      id: newId(),
      address,
      saleDate,
      salePrice,
      landArea: land.landArea,
      ...(land.landUnit ? { landUnit: land.landUnit } : {}),
      ...(gla ? { gla } : {}),
      ...(beds ? { beds } : {}),
      ...(baths ? { baths } : {}),
      ...(cars ? { cars } : {}),
      ...(passingRent ? { passingRent } : {}),
      ...(marketRent ? { marketRent } : {}),
      comments,
      adjustments: defaultAdjustments(),
    });
  }

  if (sales.length === 0) {
    warnings.push("No sale rows could be read from the CSV.");
  }

  return { sales, mapped, unmappedHeaders, skippedRows, warnings };
}

/**
 * Apply the land-area unit from the header (or from the cell itself).
 * Hectares are stored as the hectare figure with landUnit "ha"; acres are
 * converted to hectares (1 acre = 0.40468564224 ha) and stored with landUnit "ha".
 */
export function normaliseImportedLandArea(
  raw: string,
  headerUnit: LandHeaderUnit,
): { landArea: string; landUnit?: "ha" } {
  const text = raw.trim();
  if (!text) return { landArea: text };
  const cellAcres = /\bacres?\b|\bac\b/i.test(text);
  const cellHa = /\bhectares?\b|\bha\b/i.test(text);
  const cellM2 = /m²|\bm2\b|\bsqm\b/i.test(text);
  const n = Number(text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/)?.[0] ?? NaN);

  if (cellAcres && Number.isFinite(n)) {
    return { landArea: formatHa(n * ACRES_TO_HA), landUnit: "ha" };
  }
  if (cellHa) return { landArea: text, landUnit: "ha" };
  if (cellM2) return { landArea: text };
  if (headerUnit === "acre" && Number.isFinite(n)) {
    return { landArea: formatHa(n * ACRES_TO_HA), landUnit: "ha" };
  }
  if (headerUnit === "ha") return { landArea: text, landUnit: "ha" };
  return { landArea: text };
}

function formatHa(n: number): string {
  return String(Number(n.toFixed(4)));
}
