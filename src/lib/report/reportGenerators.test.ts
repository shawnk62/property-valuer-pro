import { describe, expect, test } from "bun:test";
import { incomeBoilerplate, incomeStatement } from "./commercialCalculations";
import {
  analyseCapRateEvidence,
  buildAdoptedMetricsRows,
  buildCapRateJustification,
  buildCapRateCrossReference,
  buildExecutiveKeyMetrics,
  buildFourPartHighestBestUse,
  buildPurposeAndReliance,
  buildStandardAssumptions,
  effectiveTitleAssumption,
  nonBlankExecutiveKeyMetrics,
  STANDARD_TITLE_ASSUMPTION,
  buildLandValueConclusion,
  buildUsableSpaceRows,
  effectiveCapRateJustification,
  effectiveLandValueConclusion,
  effectiveUsableSpace,
  hasAdoptedMetricsContent,
  getSalesMissingYieldOverrideNote,
  resolveSaleYield,
  syncSalesYields,
  syncSaleYieldPatch,
} from "./reportGenerators";
import { buildSaleSummaryRow } from "@/components/report/commercialEvidenceSummary";
import { effectiveSaleSheet } from "@/components/report/comparableSheetHelpers";
import { costApproachCalc } from "./commercialCalculations";
import type { ComparableSale, InspectionValues, ReportMeta } from "./types";

function makeSale(partial: Partial<ComparableSale>): ComparableSale {
  return {
    id: partial.id ?? "s1",
    address: partial.address ?? "10 Industrial Way, Maroochydore QLD",
    saleDate: partial.saleDate ?? "2026-03-01",
    salePrice: partial.salePrice ?? "$2,000,000",
    landArea: partial.landArea ?? "1500",
    gla: partial.gla ?? "600",
    comments: partial.comments ?? "",
    ...partial,
  };
}

function makeMeta(partial: Partial<ReportMeta> = {}): ReportMeta {
  return {
    valueAmount: "",
    valueDate: "2026-12-01",
    inspectionDate: "2026-12-01",
    valuerName: "Shawn",
    firmName: "Bond",
    ...partial,
  };
}

describe("Item 1: Single source of truth for calculated yields", () => {
  test("calculates once from stored salePrice and net income and matches summary table and comparable card", () => {
    const baseSale = makeSale({ salePrice: "$2,000,000", marketRent: "$130,000" });
    const synced = { ...baseSale, ...syncSaleYieldPatch(baseSale, {}) };
    expect(synced.saleYield).toBe("6.50");
    expect(synced.saleYieldCalculated).toBe("6.50");

    const resolved = resolveSaleYield(synced);
    expect(resolved.value).toBe("6.50%");
    expect(resolved.isManualOverride).toBe(false);

    const meta = makeMeta();
    // Even if a stale summaryOverrides.indicatedYield exists, the single source of truth wins
    const withStaleOverride: ComparableSale = {
      ...synced,
      summaryOverrides: { indicatedYield: "9.99%" },
    };
    const summaryRow = buildSaleSummaryRow(withStaleOverride, 1, meta, { sales: [withStaleOverride] });
    const cardData = effectiveSaleSheet(withStaleOverride, 1, { sales: [withStaleOverride] });

    expect(summaryRow.indicatedYield).toBe("6.50% (market)");
    expect(cardData.indicatedYield).toBe("6.50% (market)");
  });

  test("flags manual yield override and requires a short note", () => {
    const sale = makeSale({
      salePrice: "$2,000,000",
      marketRent: "$130,000",
      saleYield: "6.75",
      saleYieldManual: true,
    });
    const rMissing = resolveSaleYield(sale);
    expect(rMissing.value).toBe("6.75%");
    expect(rMissing.calculated).toBe("6.50%");
    expect(rMissing.isManualOverride).toBe(true);
    expect(rMissing.missingOverrideNote).toBe(true);

    const rWithNote = resolveSaleYield({ ...sale, saleYieldOverrideNote: "Adjusted for rent-free incentive" });
    expect(rWithNote.missingOverrideNote).toBe(false);
    expect(rWithNote.overrideNote).toBe("Adjusted for rent-free incentive");
  });

  test("recalculates stored yield on price/rent change unless manual override is set", () => {
    const sale = makeSale({ salePrice: "$2,000,000", marketRent: "$120,000" });
    const p1 = syncSaleYieldPatch(sale, { salePrice: "$2,400,000" });
    expect(p1.saleYield).toBe("5.00");

    const manualSale = { ...sale, saleYield: "6.25", saleYieldManual: true, saleYieldOverrideNote: "Verified net" };
    const p2 = syncSaleYieldPatch(manualSale, { salePrice: "$2,400,000" });
    expect(p2.saleYield).toBeUndefined(); // manual value preserved
    expect(p2.saleYieldCalculated).toBe("5.00");
  });
});

describe("Item 2: Capitalisation-rate justification block", () => {
  const sales = [
    makeSale({ id: "1", address: "1 Alpha St", salePrice: "$2,000,000", marketRent: "$120,000", printRating: "Superior" }), // 6.00%
    makeSale({ id: "2", address: "2 Beta St", salePrice: "$2,000,000", marketRent: "$140,000", printRating: "Inferior" }), // 7.00%
    makeSale({ id: "3", address: "3 Archived St", salePrice: "$1,000,000", marketRent: "$95,000", omitFromReport: true }), // excluded
  ];

  test("brackets implied range and labels optimistic, midpoint, conservative, and outside range honestly", () => {
    expect(analyseCapRateEvidence(sales, makeMeta({ ciCapRate: "6.20" })).positionLabel).toBe("optimistic");
    expect(analyseCapRateEvidence(sales, makeMeta({ ciCapRate: "6.50" })).positionLabel).toBe("midpoint");
    expect(analyseCapRateEvidence(sales, makeMeta({ ciCapRate: "6.85" })).positionLabel).toBe("conservative");
    expect(analyseCapRateEvidence(sales, makeMeta({ ciCapRate: "5.50" })).positionLabel).toBe("outside_below");
    expect(analyseCapRateEvidence(sales, makeMeta({ ciCapRate: "7.50" })).positionLabel).toBe("outside_above");

    const text = buildCapRateJustification(sales, makeMeta({ ciCapRate: "6.50" }));
    expect(text).toContain("6.00%");
    expect(text).toContain("7.00%");
    expect(text).not.toContain("Archived St");
    expect(text).toContain("midpoint");

    const outsideText = buildCapRateJustification(sales, makeMeta({ ciCapRate: "5.50" }));
    expect(outsideText).toContain("below the indicated range");
  });

  test("stores manual override and delete state separately without losing auto generation", () => {
    const metaManual = makeMeta({
      ciCapRate: "6.50",
      capRateJustification: { manual: true, text: "Custom valuer justification." },
    });
    const eff = effectiveCapRateJustification(sales, metaManual);
    expect(eff.text).toBe("Custom valuer justification.");
    expect(eff.autoText).toContain("6.00%");

    const metaDeleted = makeMeta({
      ciCapRate: "6.50",
      capRateJustification: { deleted: true, manual: true, text: "Custom" },
    });
    expect(effectiveCapRateJustification(sales, metaDeleted).text).toBe("");
  });
});

describe("Item 3: Adopted metrics summary table", () => {
  test("draws all four metrics from stored records and supports per-cell overrides", () => {
    const sales = [
      makeSale({ id: "1", salePrice: "$1,800,000", gla: "600", marketRent: "$108,000" }), // $3,000/m², 6.00%
      makeSale({ id: "2", salePrice: "$2,400,000", gla: "600", marketRent: "$168,000" }), // $4,000/m², 7.00%
    ];
    const meta = makeMeta({
      ciCapRate: "6.50",
      ciAdoptedRentPerM2: "210",
      marketAdoptedRate: "3500",
      costApproach: { landRate: "450" },
      ciLeaseComps: [
        { id: "l1", address: "1 Lease St", date: "2026-01", nla: "500", netRentPerM2: "190", term: "5y", incentives: "", outgoings: "", notes: "" },
        { id: "l2", address: "2 Lease St", date: "2026-02", nla: "500", netRentPerM2: "230", term: "5y", incentives: "", outgoings: "", notes: "" },
      ],
      ciLandSales: [
        { id: "ls1", address: "1 Land Rd", date: "2026-01", price: "$400,000", landArea: "1000", notes: "" },
        { id: "ls2", address: "2 Land Rd", date: "2026-02", price: "$500,000", landArea: "1000", notes: "" },
      ],
      adoptedMetrics: {
        overrides: {
          netRentPerM2: { adopted: "$215/m²", notes: "Adjusted for office fit-out" },
        },
      },
    });

    const rows = buildAdoptedMetricsRows(sales, meta);
    expect(hasAdoptedMetricsContent(rows)).toBe(true);
    expect(rows.find((r) => r.key === "netRentPerM2")?.range).toBe("$190/m² – $230/m²");
    expect(rows.find((r) => r.key === "netRentPerM2")?.adopted).toBe("$215/m²");
    expect(rows.find((r) => r.key === "netRentPerM2")?.isAdoptedOverridden).toBe(true);
    expect(rows.find((r) => r.key === "landValuePerM2")?.range).toBe("$400/m² – $500/m²");
    expect(rows.find((r) => r.key === "landValuePerM2")?.adopted).toBe("$450/m²");
    expect(rows.find((r) => r.key === "buildingValuePerM2")?.range).toBe("$3,000/m² – $4,000/m²");
    expect(rows.find((r) => r.key === "buildingValuePerM2")?.adopted).toBe("$3,500/m²");
    expect(rows.find((r) => r.key === "capitalisationRate")?.range).toBe("6.00% – 7.00%");
    expect(rows.find((r) => r.key === "capitalisationRate")?.adopted).toBe("6.50%");
  });
});

describe("Item 4: Cost-approach generators & summation override", () => {
  test("generates usable-space table, land-value conclusion, and supports per-line overrideValue", () => {
    const values: InspectionValues = {
      prop_type_industrial: "Industrial warehouse",
      comm_gba: "800",
      comm_hardstand: "400",
    };
    const meta = makeMeta({
      ciLandSales: [
        { id: "ls1", address: "5 Lot St", date: "2026-01", price: "$600,000", landArea: "1500", notes: "" }, // $400/m²
        { id: "ls2", address: "9 Lot St", date: "2026-02", price: "$900,000", landArea: "1800", notes: "" }, // $500/m²
      ],
      costApproach: {
        variant: "industrial",
        landArea: "2000",
        landRate: "450",
        mainBuilding: [
          { name: "Main warehouse/factory area", area: "650", rate: "1500", depreciation: "20" },
          { name: "Office and amenities", area: "150", rate: "2200", depreciation: "10", overrideValue: "300000" },
          { name: "Mezzanine storage", area: "80", rate: "700", depreciation: "15" },
        ],
        ancillary: [
          { name: "Hardstand", area: "400", rate: "120", depreciation: "10" },
          { name: "Bollards", area: "10", rate: "300", depreciation: "0" },
        ],
      },
    });

    const usable = buildUsableSpaceRows(values, meta);
    expect(usable.map((r) => r.category)).toEqual([
      "Main warehouse/factory area",
      "Office and amenities",
      "Mezzanine storage",
      "Hardstand",
    ]);
    expect(effectiveUsableSpace(values, meta).totalArea).toBe(1280);

    const landConc = buildLandValueConclusion(meta);
    expect(landConc).toContain("$400/m²");
    expect(landConc).toContain("$500/m²");
    expect(landConc).toContain("$450/m²");
    expect(landConc).toContain("$900,000");

    // Verify manual override on landValueConclusion is kept separately
    const effLand = effectiveLandValueConclusion({
      ...meta,
      costApproach: { ...meta.costApproach, landValueConclusion: { manual: true, text: "Valuer land note." } },
    });
    expect(effLand.text).toBe("Valuer land note.");

    // Verify summation respects overrideValue on Office (300,000 instead of 297,000)
    const calc = costApproachCalc(meta);
    // Land: 900,000; Warehouse: 650*1500*0.8 = 780,000; Office override: 300,000; Mezz: 80*700*0.85 = 47,600; Hardstand: 400*120*0.9 = 43,200; Bollards: 3,000
    expect(calc?.land).toBe(900000);
    expect(calc?.improvements).toBe(780000 + 300000 + 47600 + 43200 + 3000);
  });
});

describe("Item 5: Four-part Highest and Best Use expansion", () => {
  test("produces all four tests from entered zoning, overlays, and market data without inventing facts", () => {
    const values: InspectionValues = {
      prop_sitearea: "2000",
      prop_areaunit: "m²",
      prop_shape: "Regular",
      prop_topography: "Level",
      prop_zoning: "Medium Impact Industry",
      prop_lga: "Sunshine Coast Council",
      prop_flood: "Low flood hazard overlay",
      prop_type_industrial: "Industrial warehouse",
      comm_gba: "850",
      comm_occupancy: "Leased",
    };
    const meta = makeMeta({ ciAdoptedRentPerM2: "210" });
    const hbu = buildFourPartHighestBestUse(values, meta);

    expect(hbu).toContain("Physically possible:");
    expect(hbu).toContain("Legally permissible:");
    expect(hbu).toContain("Financially feasible:");
    expect(hbu).toContain("Maximally productive:");
    expect(hbu).toContain("Medium Impact Industry");
    expect(hbu).toContain("Low flood hazard overlay");
    expect(hbu).toContain("$210/m²");
  });

  test("preserves clean output on minimal / legacy residential drafts with missing fields", () => {
    const minimal: InspectionValues = { prop_type_residential: "Detached dwelling" };
    const hbu = buildFourPartHighestBestUse(minimal);
    expect(hbu).toContain("Physically possible:");
    expect(hbu).toContain("Legally permissible:");
    expect(hbu).toContain("Financially feasible:");
    expect(hbu).toContain("Maximally productive:");
    expect(buildCapRateJustification([], makeMeta())).toBe("");
    expect(buildLandValueConclusion(makeMeta())).toBe("");
    expect(hasAdoptedMetricsContent(buildAdoptedMetricsRows([], makeMeta()))).toBe(false);
  });
});

describe("Additional items: Purpose & reliance, Executive key metrics, Assumptions, Yield transparency, Title assumption", () => {
  test("Purpose and reliance inserts purpose when present and flags missing purpose clearly", () => {
    const withPurpose = buildPurposeAndReliance({
      prop_purpose: "Mortgage Security",
      instr_from_name: "ABC Bank Pty Ltd",
    });
    expect(withPurpose.missingPurpose).toBe(false);
    expect(withPurpose.text).toContain("Mortgage Security purposes only");
    expect(withPurpose.text).toContain("ABC Bank Pty Ltd");
    expect(withPurpose.text).toContain("written authorisation");

    const missing = buildPurposeAndReliance({ instr_from_name: "Jane Smith" });
    expect(missing.missingPurpose).toBe(true);
    expect(missing.text).toContain("VALUATION PURPOSE NOT RECORDED");
  });

  test("Executive summary key metrics table uses GLA and omits blank rows", () => {
    const values: InspectionValues = { comm_nla: "800", comm_passing_rent: "150000" };
    const meta = makeMeta({
      ciCapRate: "6.50",
      ciAdoptedRentPerM2: "200",
      marketAdoptedRate: "3200",
      costApproach: { landRate: "450" },
    });
    const rows = nonBlankExecutiveKeyMetrics(values, meta);
    expect(rows.map((r) => r.label)).toEqual([
      "Passing income",
      "Market income",
      "Adopted yield",
      "$/m² GLA",
      "Land rate",
    ]);
    expect(rows.find((r) => r.key === "passingIncome")?.value).toBe("$150,000 p.a.");
    expect(rows.find((r) => r.key === "marketIncome")?.value).toBe("$160,000 p.a.");
    expect(rows.find((r) => r.key === "ratePerSqmGla")?.value).toBe("$3,200/m²");

    // Blank rows are omitted when data is missing
    const sparse = nonBlankExecutiveKeyMetrics({}, makeMeta({ ciCapRate: "7.00" }));
    expect(sparse.length).toBe(1);
    expect(sparse[0]?.label).toBe("Adopted yield");
    expect(buildExecutiveKeyMetrics({}, makeMeta()).length).toBe(5);
  });

  test("Standard assumptions covers all five required headings", () => {
    const text = buildStandardAssumptions();
    expect(text).toContain("Building approvals and structural integrity:");
    expect(text).toContain("Environmental condition:");
    expect(text).toContain("Lease interpretation:");
    expect(text).toContain("Market movement:");
    expect(text).toContain("Specialist expertise:");
  });

  test("Yield transparency exposes net rent used alongside canonical single yield", () => {
    const sale = makeSale({ salePrice: "$2,000,000", marketRent: "$130,000" });
    const ry = resolveSaleYield(sale);
    expect(ry.value).toBe("6.50%");
    expect(ry.netIncomeUsed).toBe(130000);
    expect(ry.netIncomeDisplay).toBe("$130,000 p.a.");
  });

  test("Title assumption returns standard sentence and respects manual override or delete", () => {
    expect(effectiveTitleAssumption(makeMeta()).text).toBe(STANDARD_TITLE_ASSUMPTION);
    expect(
      effectiveTitleAssumption(makeMeta({ titleAssumption: { manual: true, text: "Custom title note." } })).text,
    ).toBe("Custom title note.");
    expect(
      effectiveTitleAssumption(makeMeta({ titleAssumption: { deleted: true } })).text,
    ).toBe("");
  });
});

describe("Review fixes: stored yield resolution, lease sync, override note enforcement, and areaToM2 regex", () => {
  test("resolveSaleYield uses stored saleYieldCalculated without recalculating on read", () => {
    const sale: ComparableSale = {
      id: "s-stored",
      address: "100 Stored St",
      saleDate: "2026-01-10",
      salePrice: "$3,000,000", // changed without sync; would calculate 4.33%
      passingRent: "$130,000",
      landArea: "1000",
      gla: "500",
      saleYieldCalculated: "6.50",
      saleYield: "6.50",
      comments: "",
    };
    const r = resolveSaleYield(sale);
    expect(r.value).toBe("6.50%");
    expect(r.calculated).toBe("6.50%");
    expect(r.isManualOverride).toBe(false);
  });

  test("syncSalesYields updates stored yields when linked lease changes and preserves legacy manual yields", () => {
    const sales: ComparableSale[] = [
      {
        id: "s-linked",
        address: "12 Industrial Rd",
        saleDate: "2026-02-01",
        salePrice: "$2,000,000",
        landArea: "2000",
        gla: "900",
        comments: "",
      },
      {
        id: "s-legacy-manual",
        address: "14 Legacy Rd",
        saleDate: "2025-11-01",
        salePrice: "$2,000,000",
        passingRent: "$130,000", // calculates 6.50%
        saleYield: "7.15", // legacy manual entry without saleYieldManual/saleYieldCalculated
        landArea: "2000",
        gla: "900",
        comments: "",
      },
    ];
    const leases = [
      {
        id: "l-1",
        linkedSaleId: "s-linked",
        address: "12 Industrial Rd",
        date: "2026-02-01",
        leaseAmount: "$140,000",
        nla: "900",
        netRentPerM2: "156",
        notes: "",
      },
    ];

    const loaded = syncSalesYields(sales, leases, { preserveLegacyManual: true });
    expect(loaded.changed).toBe(true);
    expect(loaded.sales[0]!.saleYieldCalculated).toBe("7.00");
    expect(loaded.sales[0]!.saleYield).toBe("7.00");
    // Legacy manual yield preserved without triggering missing-note block
    expect(loaded.sales[1]!.saleYield).toBe("7.15");
    expect(loaded.sales[1]!.saleYieldManual).toBe(true);
    expect(loaded.sales[1]!.saleYieldCalculated).toBe("6.50");
    expect(resolveSaleYield(loaded.sales[1]!).missingOverrideNote).toBe(false);

    // Now update the linked lease rent to $160,000 -> stored yield must update to 8.00
    const updatedLeases = [{ ...leases[0]!, leaseAmount: "$160,000" }];
    const afterLeaseEdit = syncSalesYields(loaded.sales, updatedLeases);
    expect(afterLeaseEdit.changed).toBe(true);
    expect(afterLeaseEdit.sales[0]!.saleYieldCalculated).toBe("8.00");
    expect(afterLeaseEdit.sales[0]!.saleYield).toBe("8.00");
  });

  test("getSalesMissingYieldOverrideNote enforces required note on active manual overrides only", () => {
    const sales: ComparableSale[] = [
      {
        id: "s-1",
        address: "1 Alpha St",
        saleDate: "2026-01-01",
        salePrice: "$2,000,000",
        passingRent: "$130,000",
        saleYield: "6.80",
        saleYieldCalculated: "6.50",
        saleYieldManual: true,
        saleYieldOverrideNote: "",
        landArea: "1000",
        gla: "500",
        comments: "",
      },
      {
        id: "s-2",
        address: "2 Beta St",
        saleDate: "2026-01-01",
        salePrice: "$2,000,000",
        passingRent: "$130,000",
        saleYield: "6.80",
        saleYieldCalculated: "6.50",
        saleYieldManual: true,
        saleYieldOverrideNote: "Adjusted for incentive",
        landArea: "1000",
        gla: "500",
        comments: "",
      },
      {
        id: "s-3",
        address: "3 Omitted St",
        saleDate: "2026-01-01",
        salePrice: "$2,000,000",
        saleYield: "6.80",
        saleYieldManual: true,
        omitFromReport: true,
        landArea: "1000",
        gla: "500",
        comments: "",
      },
    ];
    const missing = getSalesMissingYieldOverrideNote(sales);
    expect(missing).toHaveLength(1);
    expect(missing[0]!.id).toBe("s-1");
  });

  test("areaToM2 parses hectare strings properly in land value conclusion", () => {
    const meta: ReportMeta = {
      valueDate: "2026-01-01", inspectionDate: "2026-01-01", valuerName: "Test", firmName: "Firm",
      ciLandSales: [
        {
          id: "ls-ha",
          address: "50 Acreage Way",
          date: "2026-01-15",
          price: "$1,500,000",
          landArea: "1.5 ha",
          notes: "",
        },
      ],
      costApproach: { landArea: "10000", landRate: "100" },
    };
    const conclusion = buildLandValueConclusion(meta);
    // $1,500,000 / 15,000 m² = $100/m²
    expect(conclusion).toContain("$100/m²");
  });

  test("buildPurposeAndReliance uses edited instr_from_name, defaults to prop_owner when blank, and strips wrappers", () => {
    const res1 = buildPurposeAndReliance({
      prop_purpose: "To assess the market value of the property for mortgage security purposes.",
      prop_owner: "Owner Pty Ltd",
    });
    expect(res1.missingPurpose).toBe(false);
    expect(res1.text).toContain("for mortgage security purposes only");
    expect(res1.text).not.toContain("purposes. purposes");
    expect(res1.text).not.toContain("To assess");
    expect(res1.text).toContain("solely by Owner Pty Ltd");

    const res2 = buildPurposeAndReliance({
      insp_purpose: "Valuation for financial reporting.",
      prop_owner: "Owner Pty Ltd",
      instr_from_name: "Acme Holdings",
    });
    expect(res2.text).toContain("for financial reporting purposes only");
    expect(res2.text).toContain("solely by Acme Holdings");
    expect(res2.text).not.toContain("Owner Pty Ltd");

    const res3 = buildPurposeAndReliance({
      insp_purpose: "Stamp duty",
    });
    expect(res3.text).toContain("solely by the instructing party");
  });

  test("resolveSaleYield distinguishes market vs passing yieldBasis and labels valueWithBasis", () => {
    const marketSale: ComparableSale = {
      id: "ym-1",
      address: "10 Market St",
      saleDate: "2026-01-01",
      salePrice: "$2,000,000",
      marketRent: "$125,000",
      passingRent: "$110,000",
      landArea: "1000",
      gla: "500",
      comments: "",
    };
    const rMarket = resolveSaleYield(marketSale);
    expect(rMarket.value).toBe("6.25%");
    expect(rMarket.yieldBasis).toBe("market");
    expect(rMarket.valueWithBasis).toBe("6.25% (market)");

    const passingSale: ComparableSale = {
      id: "yp-1",
      address: "20 Passing Rd",
      saleDate: "2026-01-01",
      salePrice: "$2,000,000",
      passingRent: "$118,000",
      landArea: "1000",
      gla: "500",
      comments: "",
    };
    const rPassing = resolveSaleYield(passingSale);
    expect(rPassing.value).toBe("5.90%");
    expect(rPassing.yieldBasis).toBe("passing");
    expect(rPassing.valueWithBasis).toBe("5.90% (passing)");

    const just = buildCapRateJustification([marketSale, passingSale], makeMeta({ ciCapRate: "6.05" }));
    expect(just).toContain("6.25% (market)");
    expect(just).toContain("5.90% (passing)");
    expect(just).toContain("midpoint");
  });

  test("incomeStatement below-the-line arithmetic adds nonCoreIncomePv, applies signed rentDifferencePv, and deducts capex", () => {
    // NOI = 100,000; Cap rate = 10% -> Capitalised = 1,000,000
    // Capex = 50,000 (deducted -> -50,000)
    // Rent diff PV = +30,000 (over-rented gain -> +30,000)
    // Non-core income PV = 25,000 (added -> +25,000)
    // Expected = 1,000,000 - 50,000 + 30,000 + 25,000 = 1,005,000
    const overRented = incomeStatement(
      { comm_nla: "1000" },
      makeMeta({
        ciMarketRent: "100",
        ciCapRate: "10",
        ciCapex: "50000",
        ciRentDifferencePv: "30000",
        ciNonCoreIncomePv: "25000",
      }),
    );
    expect(overRented.capitalisedValue).toBe(1_000_000);
    expect(overRented.adoptedValue).toBe(1_005_000);

    // Under-rented: rentDifferencePv = -40,000 -> 1,000,000 - 50,000 - 40,000 + 25,000 = 935,000
    const underRented = incomeStatement(
      { comm_nla: "1000" },
      makeMeta({
        ciMarketRent: "100",
        ciCapRate: "10",
        ciCapex: "50000",
        ciRentDifferencePv: "-40000",
        ciNonCoreIncomePv: "25000",
      }),
    );
    expect(underRented.adoptedValue).toBe(935_000);
  });

  test("incomeBoilerplate branches for below-market, above-market, at-market, and vacant properties", () => {
    const base = {
      ciAreaOverride: "1000",
      ciAdoptedRentPerM2: "100",
      ciCapRate: "8",
      ciRemainingYears: "3",
      incomeApproachValue: "1200000",
    };
    const below = incomeBoilerplate(makeMeta({ ...base, occupancyStatus: "leased", ciPassingRentOverride: "80000" }));
    expect(below).toContain("After deducting");
    expect(below).toContain("below market");

    const above = incomeBoilerplate(makeMeta({ ...base, occupancyStatus: "leased", ciPassingRentOverride: "120000" }));
    expect(above).toContain("After adding");
    expect(above).toContain("above market");
    expect(above).not.toContain("$-");

    const atMarket = incomeBoilerplate(makeMeta({ ...base, occupancyStatus: "leased", ciPassingRentOverride: "100000" }));
    expect(atMarket).toContain("aligned with market rent");

    const vacant = incomeBoilerplate(makeMeta({ ...base, occupancyStatus: "vacant" }));
    expect(vacant).toContain("property is vacant");
  });
});

describe("Capitalisation rate cross-reference", () => {
  const sales = [makeSale({ marketRent: "$135,000" })];

  test("uses the supplied section number and existing report heading", () => {
    const meta = makeMeta({ ciCapRate: "6.75" });
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, meta), meta.ciCapRate, "8.1"))
      .toBe("The adopted capitalisation rate of 6.75% is derived from the analysed sales yields at Section 8.1 (Capitalisation-rate justification).");
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, meta), meta.ciCapRate, "9"))
      .toContain("Section 9 (Capitalisation-rate justification)");
  });

  test("retains the reference for manual overrides and omits it for deleted or empty blocks", () => {
    const manual = makeMeta({ ciCapRate: "6.75", capRateJustification: { manual: true, text: "Custom justification." } });
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, manual), manual.ciCapRate, "8.1")).toContain("Section 8.1");
    const deleted = makeMeta({ ciCapRate: "6.75", capRateJustification: { deleted: true, manual: true, text: "Custom" } });
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, deleted), deleted.ciCapRate, "8.1")).toBe("");
    const empty = makeMeta({ ciCapRate: "6.75", capRateJustification: { manual: true, text: "  " } });
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, empty), empty.ciCapRate, "8.1")).toBe("");
    expect(buildCapRateCrossReference({ text: "Stale text", isDeleted: true }, "6.75", "8.1")).toBe("");
  });

  test("does not invent an adopted rate when none is recorded", () => {
    const meta = makeMeta();
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, meta), meta.ciCapRate, "8.1"))
      .toBe("The derivation of the capitalisation rate from the analysed sales yields is set out at Section 8.1 (Capitalisation-rate justification).");
    expect(buildCapRateCrossReference(effectiveCapRateJustification(sales, meta), meta.ciCapRate, "")).toBe("");
  });
});
