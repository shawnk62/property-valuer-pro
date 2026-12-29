import { describe, expect, test } from "bun:test";
import { importSalesFromCsv } from "@/lib/report/importSalesCsv";
import { comparableSiteRate } from "@/lib/report/adjustmentGrid";
import { adjustmentFeaturesForProperty } from "@/lib/report/adjustmentGrid";
import { buildSaleSummaryRow } from "@/components/report/commercialEvidenceSummary";
import {
  areaBasisLabel,
  isImprovedCommercialOrIndustrial,
  reportCoverTitle,
} from "@/lib/report/areaBasis";

const OFFICE = { prop_type_commercial: "Offices and professional suites" };
const RETAIL = { prop_type_commercial: "Retail: single shops, small shopping groups, supermarkets, neighbourhood/regional shopping centres, retail warehouses" };
const INDUSTRIAL = { prop_type_industrial: "Warehouses and bulk stores" };
const VACANT_COMMERCIAL = { prop_type_commercial: "Vacant commercial land" };
const VACANT_INDUSTRIAL = { prop_type_industrial: "Vacant industrial land" };

describe("CSV land-area units", () => {
  test("hectare header stores landUnit ha and rates per hectare", () => {
    const res = importSalesFromCsv("Address,Sale Price,Land Area (ha)\n1 Rural Rd,$2000000,45.5");
    const s = res.sales[0]!;
    expect(s.landArea).toBe("45.5");
    expect(s.landUnit).toBe("ha");
    const rate = comparableSiteRate(s);
    expect(rate.area).toBe("45.5 ha");
    expect(rate.rate).toMatch(/\/ha$/);
  });

  test("hectares header and cell unit are recognised", () => {
    expect(importSalesFromCsv("Address,Sale Price,Site Area hectares\n1 Rural Rd,$2000000,12").sales[0]!.landUnit).toBe("ha");
    expect(importSalesFromCsv("Address,Sale Price,Land Area\n1 Rural Rd,$2000000,12 ha").sales[0]!.landUnit).toBe("ha");
  });

  test("acres are converted to hectares", () => {
    const s = importSalesFromCsv("Address,Sale Price,Land Area (acres)\n1 Rural Rd,$2000000,100").sales[0]!;
    expect(s.landUnit).toBe("ha");
    expect(Number(s.landArea)).toBeCloseTo(40.4686, 3);
  });

  test("square-metre land areas are unchanged", () => {
    const s = importSalesFromCsv("Address,Sale Price,Land Area\n1 St,$800000,650").sales[0]!;
    expect(s.landArea).toBe("650");
    expect(s.landUnit).toBeUndefined();
  });

  test("commercial summary rates a hectare sale on the converted area", () => {
    const s = importSalesFromCsv("Address,Sale Price,Land Area (ha)\n1 Rural Rd,$2000000,45.5").sales[0]!;
    const row = buildSaleSummaryRow(s, 1, {}, { sales: [s] });
    expect(row.landArea).toContain("ha");
    expect(row.pricePerM2Land.replace(/\s/g, "")).toBe("$4/m²");
  });
});

describe("CSV building-area priority", () => {
  test("prefers GLA, then NLA, then building/floor area, then GBA", () => {
    const all = importSalesFromCsv("Address,Sale Price,GBA,Floor Area,NLA,GLA\n1 St,$1,900,800,700,600").sales[0]!;
    expect(all.gla).toBe("600");
    const noGla = importSalesFromCsv("Address,Sale Price,GBA,Floor Area,NLA\n1 St,$1,900,800,700").sales[0]!;
    expect(noGla.gla).toBe("700");
    const floor = importSalesFromCsv("Address,Sale Price,GBA,Building Area\n1 St,$1,900,800").sales[0]!;
    expect(floor.gla).toBe("800");
    const gba = importSalesFromCsv("Address,Sale Price,GBA\n1 St,$1,900").sales[0]!;
    expect(gba.gla).toBe("900");
  });
});

describe("CSV rent basis", () => {
  test("per-area rents are not imported", () => {
    for (const h of ["Passing Rent psm", "Rent per sqm", "Net Rent /sqm", "Passing Rent pm2", "Market Rent psm"]) {
      const s = importSalesFromCsv(`Address,Sale Price,${h}\n1 St,$1,250`).sales[0]!;
      expect(s.passingRent).toBeUndefined();
      expect(s.marketRent).toBeUndefined();
    }
  });

  test("gross rent is not imported as passing rent", () => {
    const s = importSalesFromCsv("Address,Sale Price,Gross Rent\n1 St,$1,120000").sales[0]!;
    expect(s.passingRent).toBeUndefined();
  });

  test("bare Rent is skipped; annual or net rent is imported", () => {
    expect(importSalesFromCsv("Address,Sale Price,Rent\n1 St,$1,500").sales[0]!.passingRent).toBeUndefined();
    expect(importSalesFromCsv("Address,Sale Price,Rent pa\n1 St,$1,90000").sales[0]!.passingRent).toBe("90000");
    expect(importSalesFromCsv("Address,Sale Price,Net Rent\n1 St,$1,90000").sales[0]!.passingRent).toBe("90000");
  });

  test("explicit Passing Rent beats Net Rent regardless of column order", () => {
    const s = importSalesFromCsv("Address,Sale Price,Net Rent,Passing Rent\n1 St,$1,80000,95000").sales[0]!;
    expect(s.passingRent).toBe("95000");
  });
});

describe("area basis and property type", () => {
  test("office is NLA; retail and industrial are GLA", () => {
    expect(areaBasisLabel(OFFICE)).toBe("NLA");
    expect(areaBasisLabel(RETAIL)).toBe("GLA");
    expect(areaBasisLabel(INDUSTRIAL)).toBe("GLA");
  });

  test("commercial adjustment grid labels the building area by basis and has one condition row", () => {
    const office = adjustmentFeaturesForProperty(OFFICE);
    expect(office.find((f) => f.id === "grossLivingArea")?.label).toBe("Building area (NLA)");
    const retail = adjustmentFeaturesForProperty(RETAIL);
    expect(retail.find((f) => f.id === "grossLivingArea")?.label).toBe("Building area (GLA)");
    expect(retail.filter((f) => f.id === "condition").length).toBe(1);
    expect(retail.some((f) => f.label === "Condition / age")).toBe(false);
  });

  test("vacant commercial or industrial land is not treated as improved commercial", () => {
    expect(isImprovedCommercialOrIndustrial(VACANT_COMMERCIAL)).toBe(false);
    expect(isImprovedCommercialOrIndustrial(VACANT_INDUSTRIAL)).toBe(false);
    expect(isImprovedCommercialOrIndustrial(RETAIL)).toBe(true);
    expect(isImprovedCommercialOrIndustrial(INDUSTRIAL)).toBe(true);
    expect(isImprovedCommercialOrIndustrial({ prop_type_residential: "Detached houses / single-unit dwellings" })).toBe(false);
  });

  test("cover title follows the property type", () => {
    expect(reportCoverTitle({ prop_type_residential: "Detached houses / single-unit dwellings" })).toBe("Residential Valuation Report");
    expect(reportCoverTitle(RETAIL)).toBe("Commercial Valuation Report");
    expect(reportCoverTitle(INDUSTRIAL)).toBe("Industrial Valuation Report");
    expect(reportCoverTitle(VACANT_COMMERCIAL)).toBe("Vacant Land Valuation Report");
  });
});

