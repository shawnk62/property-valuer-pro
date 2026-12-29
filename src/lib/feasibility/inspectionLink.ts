/**
 * Helpers for linking a feasibility study to an existing inspection / valuation report.
 * Pure mapping only — no database access.
 */

import type {
  FeasibilityStudy,
  InspectionPickerItem,
  LinkedComparableSnapshot,
  LinkedInspectionSnapshot,
  LinkedLeaseSnapshot,
  SitePlanningEnvelope,
} from "./types";

/** Loose shape of an inspection row / report draft as stored by Property Valuer-Pro. */
export interface InspectionSourceRecord {
  inspectionId?: string | null;
  id?: string | null;
  address?: string | null;
  suburb?: string | null;
  status?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  values?: Record<string, unknown> | null;
  sales?: unknown[] | null;
  landSales?: unknown[] | null;
  leaseEvidence?: unknown[] | null;
}

function text(v: unknown): string | undefined {
  if (typeof v === "string") {
    const t = v.trim();
    return t ? t : undefined;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function numeric(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const cleaned = v.replace(/[^0-9.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function field(values: Record<string, unknown> | null | undefined, key: string): unknown {
  if (!values) return undefined;
  return values[key];
}

function siteAreaM2(values: Record<string, unknown> | null | undefined): number | undefined {
  const area = numeric(field(values, "prop_sitearea"));
  if (area == null) return undefined;
  const unit = (text(field(values, "prop_areaunit")) ?? "m2").toLowerCase();
  if (unit === "ha" || unit.startsWith("hect")) return area * 10000;
  return area;
}

function recordId(source: InspectionSourceRecord): string {
  return text(source.inspectionId) ?? text(source.id) ?? "";
}

function labelFor(source: InspectionSourceRecord): string {
  const values = source.values ?? undefined;
  const address = text(source.address) ?? text(field(values, "prop_address"));
  const suburb = text(source.suburb) ?? text(field(values, "prop_suburb"));
  const parts = [address, suburb].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(", ") : recordId(source) || "Untitled inspection";
}

export function toInspectionPickerItem(source: InspectionSourceRecord): InspectionPickerItem {
  const item: InspectionPickerItem = {
    inspectionId: recordId(source),
    label: labelFor(source),
  };
  const address = text(source.address) ?? text(field(source.values, "prop_address"));
  const suburb = text(source.suburb) ?? text(field(source.values, "prop_suburb"));
  const status = text(source.status);
  const updatedAt = text(source.updatedAt) ?? text(source.updated_at);
  if (address) item.address = address;
  if (suburb) item.suburb = suburb;
  if (status) item.status = status;
  if (updatedAt) item.updatedAt = updatedAt;
  return item;
}

function mapComparable(raw: unknown, index: number): LinkedComparableSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const address = text(r["address"]);
  if (!address) return null;
  const snap: LinkedComparableSnapshot = {
    id: text(r["id"]) ?? "sale-" + String(index + 1),
    address,
  };
  // Supports both ComparableSale (saleDate, salePrice, comments) and ciLandSales (date, price, notes).
  const saleDate = text(r["saleDate"]) ?? text(r["date"]);
  const salePrice = numeric(r["salePrice"]) ?? numeric(r["price"]);
  const landArea = numeric(r["landArea"]);
  const unit = (text(r["landUnit"]) ?? "m2").toLowerCase();
  const comments = text(r["comments"]) ?? text(r["notes"]);
  if (saleDate) snap.saleDate = saleDate;
  if (salePrice != null) snap.salePrice = salePrice;
  if (landArea != null) snap.landAreaM2 = unit === "ha" ? landArea * 10000 : landArea;
  if (r["isListing"] === true) snap.isListing = true;
  if (comments) snap.comments = comments;
  return snap;
}

function mapLease(raw: unknown, index: number): LinkedLeaseSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const address = text(r["address"]);
  if (!address) return null;
  const snap: LinkedLeaseSnapshot = {
    id: text(r["id"]) ?? "lease-" + String(index + 1),
    address,
  };
  // Supports both generic lease records and ReportMeta.ciLeaseComps (nla, leaseAmount, netRentPerM2, date, notes).
  const area = numeric(r["areaM2"]) ?? numeric(r["nla"]) ?? numeric(r["area"]);
  const rent = numeric(r["netRentPa"]) ?? numeric(r["leaseAmount"]) ?? numeric(r["netRent"]) ?? numeric(r["rentPa"]);
  const rate = numeric(r["netRentPerM2Pa"]) ?? numeric(r["netRentPerM2"]) ?? numeric(r["rentPerM2"]);
  const leaseDate = text(r["leaseDate"]) ?? text(r["date"]);
  const comments = text(r["comments"]) ?? text(r["notes"]);
  if (area != null) snap.areaM2 = area;
  if (rent != null) snap.netRentPa = rent;
  if (rate != null) snap.netRentPerM2Pa = rate;
  else if (rent != null && area != null && area > 0) snap.netRentPerM2Pa = rent / area;
  if (leaseDate) snap.leaseDate = leaseDate;
  if (comments) snap.comments = comments;
  return snap;
}

export function snapshotFromInspection(
  source: InspectionSourceRecord,
  capturedAt?: string,
): LinkedInspectionSnapshot {
  const values = source.values ?? undefined;
  const snap: LinkedInspectionSnapshot = {
    inspectionId: recordId(source),
    label: labelFor(source),
  };
  if (capturedAt) snap.capturedAt = capturedAt;
  const address = text(source.address) ?? text(field(values, "prop_address"));
  const suburb = text(source.suburb) ?? text(field(values, "prop_suburb"));
  const state = text(field(values, "prop_state"));
  const postcode = text(field(values, "prop_postcode"));
  const lotPlan = text(field(values, "prop_lotplan"));
  const lga = text(field(values, "prop_lga"));
  const area = siteAreaM2(values);
  const zoning = text(field(values, "prop_zoning"));
  const zoningDescription = text(field(values, "prop_zoning_desc"));
  const planningScheme = text(field(values, "prop_planning_scheme"));
  if (address) snap.address = address;
  if (suburb) snap.suburb = suburb;
  if (state) snap.state = state;
  if (postcode) snap.postcode = postcode;
  if (lotPlan) snap.lotPlan = lotPlan;
  if (lga) snap.localGovernmentArea = lga;
  if (area != null) snap.siteAreaM2 = area;
  if (zoning) snap.zoning = zoning;
  if (zoningDescription) snap.zoningDescription = zoningDescription;
  if (planningScheme) snap.planningScheme = planningScheme;

  const sales = (source.sales ?? []).map(mapComparable).filter((x): x is LinkedComparableSnapshot => x != null);
  const land = (source.landSales ?? []).map(mapComparable).filter((x): x is LinkedComparableSnapshot => x != null);
  const leases = (source.leaseEvidence ?? []).map(mapLease).filter((x): x is LinkedLeaseSnapshot => x != null);
  if (sales.length) snap.comparableSales = sales;
  if (land.length) snap.landSales = land;
  if (leases.length) snap.leaseEvidence = leases;
  return snap;
}

export interface SiteFromSnapshotOptions {
  /** When true, inspection site details overwrite existing values (used for preset studies or explicit re-import). */
  overwrite?: boolean;
}

/** Copy snapshot site details onto the study envelope. Overwrites existing values only when `overwrite: true`. */
export function siteFromSnapshot(
  snapshot: LinkedInspectionSnapshot,
  existing: SitePlanningEnvelope = {},
  options: SiteFromSnapshotOptions = {},
): SitePlanningEnvelope {
  const overwrite = Boolean(options.overwrite);
  const site: SitePlanningEnvelope = { ...existing };
  const parts = [snapshot.address, snapshot.suburb, snapshot.state, snapshot.postcode].filter(
    (p): p is string => Boolean(p),
  );
  if (parts.length && (overwrite || site.address == null || site.address.trim() === "")) {
    site.address = parts.join(", ");
  }
  if (snapshot.siteAreaM2 != null && (overwrite || site.siteAreaM2 == null)) {
    site.siteAreaM2 = snapshot.siteAreaM2;
  }
  if (snapshot.zoning != null && (overwrite || site.zoning == null || site.zoning.trim() === "")) {
    site.zoning = snapshot.zoning;
  }
  return site;
}

export interface LinkStudyOptions {
  /** Force overwriting existing site fields with the inspection's site data. */
  overwriteSite?: boolean;
}

export function linkStudyToInspection(
  study: FeasibilityStudy,
  snapshot: LinkedInspectionSnapshot,
  options: LinkStudyOptions = {},
): FeasibilityStudy {
  // Studies created from presets carry placeholder site values; allow inspection site import to replace them.
  const shouldOverwrite = Boolean(options.overwriteSite || study.presetOrigin);
  return {
    ...study,
    linkedInspectionId: snapshot.inspectionId,
    linkedInspectionLabel: snapshot.label,
    linkedInspectionSnapshot: snapshot,
    presetOrigin: null,
    site: siteFromSnapshot(snapshot, study.site, { overwrite: shouldOverwrite }),
  };
}

export function unlinkStudyFromInspection(study: FeasibilityStudy): FeasibilityStudy {
  return {
    ...study,
    linkedInspectionId: null,
    linkedInspectionLabel: null,
    linkedInspectionSnapshot: null,
  };
}
