/**
 * Building-area basis labels by property type.
 *
 * Owner decision: office property is compared on net lettable area (NLA);
 * retail, industrial and other commercial property on gross lettable area (GLA).
 * Labels only — stored field names (comm_nla, comm_gba, gla, nla) are unchanged.
 */
import {
  isCommercialType,
  isIndustrialType,
  isVacantLand,
} from "@/lib/inspection/visibility";
import type { InspectionValues } from "./types";

export type AreaBasisLabel = "NLA" | "GLA";

function text(values: InspectionValues, key: string): string {
  const raw = values[key];
  return typeof raw === "string" ? raw.trim() : "";
}

/** True when the commercial subtype is offices / professional suites. */
export function isOfficeProperty(values: InspectionValues): boolean {
  return /\boffices?\b/i.test(text(values, "prop_type_commercial"));
}

/** "NLA" for office property, "GLA" for retail, industrial and other commercial property. */
export function areaBasisLabel(values: InspectionValues): AreaBasisLabel {
  return isOfficeProperty(values) ? "NLA" : "GLA";
}

/** Long form of the area basis, e.g. "net lettable area (NLA)". */
export function areaBasisPhrase(values: InspectionValues): string {
  return areaBasisLabel(values) === "NLA" ? "net lettable area (NLA)" : "gross lettable area (GLA)";
}

/** Improved (not vacant) commercial or industrial job. */
export function isImprovedCommercialOrIndustrial(values: InspectionValues): boolean {
  return (isCommercialType(values) || isIndustrialType(values)) && !isVacantLand(values);
}

/** Short description used where no design or narrative description is recorded. */
export function defaultPropertyDescription(values: InspectionValues): string {
  if (isVacantLand(values)) return "Vacant land";
  if (isCommercialType(values)) return isOfficeProperty(values) ? "An office building" : "A commercial property";
  if (isIndustrialType(values)) return "An industrial property";
  if (text(values, "prop_type_rural")) return "A rural property";
  return "A residential dwelling";
}

/** Word cover subtitle for the standard / Phil / Murray templates. */
export function reportCoverTitle(values: InspectionValues): string {
  if (isVacantLand(values)) return "Vacant Land Valuation Report";
  if (isCommercialType(values)) return "Commercial Valuation Report";
  if (isIndustrialType(values)) return "Industrial Valuation Report";
  if (text(values, "prop_type_rural")) return "Rural Valuation Report";
  return "Residential Valuation Report";
}
