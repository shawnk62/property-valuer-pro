import { describe, it } from "node:test";
import assert from "node:assert/strict";

function expect(actual: unknown) {
  return {
    toBe(expected: unknown) {
      assert.equal(actual, expected);
    },
    toEqual(expected: unknown) {
      assert.deepEqual(actual, expected);
    },
    toBeCloseTo(expected: number, digits = 2) {
      const tol = Math.pow(10, -digits) / 2;
      assert.equal(typeof actual, "number");
      assert.ok(Math.abs((actual as number) - expected) < tol, `${String(actual)} not close to ${expected}`);
    },
    toBeGreaterThan(expected: number) {
      assert.equal(typeof actual, "number");
      assert.ok((actual as number) > expected, `${String(actual)} not > ${expected}`);
    },
    toBeLessThan(expected: number) {
      assert.equal(typeof actual, "number");
      assert.ok((actual as number) < expected, `${String(actual)} not < ${expected}`);
    },
    toBeNull() {
      assert.equal(actual, null);
    },
    not: {
      toBeNull() {
        assert.notEqual(actual, null);
      },
    },
    toHaveLength(n: number) {
      assert.ok(actual != null && typeof actual === "object" && "length" in actual);
      assert.equal((actual as { length: number }).length, n);
    },
    toBeUndefined() {
      assert.equal(actual, undefined);
    },
  };
}

import {
  breakEven,
  compareScenarios,
  createDefaultScenario,
  drawdownWeights,
  gstOnSale,
  holdItemValuation,
  monthlyIrr,
  oneWaySensitivity,
  qldLandTax,
  qldTransferDuty,
  qleaveLevy,
  runDcfFeasibility,
  runStaticFeasibility,
  solveDcfResidualLandValue,
  solveResidualLandValue,
  twoWaySensitivity,
  createDefaultStudy,
  defaultGstBasis,
  snapshotFromInspection,
  linkStudyToInspection,
  unlinkStudyFromInspection,
} from "./index";
import type { FeasibilityScenario } from "./types";

function townhouse(gst: "standard" | "margin-scheme" | "exempt" = "margin-scheme"): FeasibilityScenario {
  return createDefaultScenario({
    id: "th",
    name: "Townhouses",
    developmentType: "residential",
    revenueItems: [
      {
        kind: "build-to-sell",
        name: "Townhouses",
        category: "townhouse",
        count: 10,
        pricePerUnit: 1_050_000,
        gstBasis: gst,
        presaleCount: 6,
        startSaleMonth: 2,
        salesPerMonth: 1,
        settlementMonth: 20,
      },
    ],
    land: { purchasePrice: 1_800_000, settlementMonth: 0, legalAndDueDiligence: 15_000 },
    construction: {
      baseCost: 4_200_000,
      siteworksAndCivil: 300_000,
      contingencyPct: 5,
      startMonth: 4,
      durationMonths: 14,
      drawdownCurve: "s-curve",
    },
    consultants: { feePctOfConstruction: 8 },
    statutory: { councilDaBaFees: 25_000, infrastructureRatePerDwelling: 28_000 },
    holding: {
      councilRatesPa: 12_000,
      waterRatesPa: 6_000,
      insurancePa: 4_000,
      landTaxEntity: "company-trust",
    },
    selling: { agentCommissionPct: 2.5, marketingBudget: 80_000, legalPerSale: 1_500 },
    funding: {
      equityContribution: 1_500_000,
      seniorDebtMaxLvrPct: 65,
      seniorDebtMaxLtcPct: 75,
      interestRatePa: 8,
      lineFeePctPa: 1,
      establishmentFeePct: 1,
      valuationAndQsFees: 12_000,
      capitaliseInterest: true,
    },
    hurdles: { targetMdcPct: 20, targetIrrPaPct: 18, discountRatePaPct: 15 },
    program: { startCalendarMonth: 7 },
  });
}

function commercialHold(): FeasibilityScenario {
  return createDefaultScenario({
    id: "com",
    name: "Commercial hold",
    developmentType: "commercial",
    revenueItems: [
      {
        kind: "build-to-hold",
        name: "Office",
        category: "commercial",
        nlaM2: 2_000,
        grossRentPerM2Pa: 450,
        outgoingsPerM2Pa: 90,
        capRatePct: 6.5,
        vacancyPct: 5,
        leasingIncentiveMonths: 6,
        lettingFeePct: 12,
        completionMonth: 22,
        valuationGstBasis: "exempt",
      },
    ],
    land: { purchasePrice: 2_500_000, settlementMonth: 0, legalAndDueDiligence: 20_000 },
    construction: {
      baseCost: 6_000_000,
      contingencyPct: 5,
      startMonth: 4,
      durationMonths: 16,
      drawdownCurve: "s-curve",
    },
    consultants: { feePctOfConstruction: 10 },
    statutory: { councilDaBaFees: 40_000, infrastructureCharges: 180_000 },
    holding: { councilRatesPa: 20_000, landTaxEntity: "company-trust" },
    selling: { agentCommissionPct: 1.5, marketingBudget: 40_000, legalPerSale: 5_000 },
    funding: { equityContribution: 3_000_000, interestRatePa: 7.5, capitaliseInterest: true },
    program: { startCalendarMonth: 7 },
  });
}

function mixedUse(): FeasibilityScenario {
  return createDefaultScenario({
    id: "mix",
    name: "Mixed use",
    developmentType: "mixed-use",
    revenueItems: [
      {
        kind: "build-to-sell",
        name: "Apartments",
        category: "apartment",
        count: 20,
        pricePerUnit: 720_000,
        gstBasis: "margin-scheme",
        presaleCount: 12,
        startSaleMonth: 3,
        settlementMonth: 26,
      },
      {
        kind: "build-to-hold",
        name: "Retail",
        category: "retail",
        nlaM2: 600,
        grossRentPerM2Pa: 550,
        outgoingsPerM2Pa: 120,
        capRatePct: 6,
        vacancyPct: 3,
        leasingIncentiveMonths: 3,
        lettingFeePct: 10,
        completionMonth: 26,
        valuationGstBasis: "standard",
      },
    ],
    land: { purchasePrice: 3_200_000, settlementMonth: 1, legalAndDueDiligence: 25_000 },
    construction: {
      baseCost: 9_500_000,
      siteworksAndCivil: 400_000,
      contingencyPct: 5,
      startMonth: 5,
      durationMonths: 18,
      drawdownCurve: "s-curve",
    },
    consultants: { feePctOfConstruction: 9 },
    statutory: { councilDaBaFees: 55_000, infrastructureRatePerDwelling: 25_000, dwellingCount: 21 },
    holding: { councilRatesPa: 18_000, insurancePa: 8_000, landTaxEntity: "company-trust" },
    selling: { agentCommissionPct: 2.2, marketingBudget: 150_000, legalPerSale: 1_800 },
    funding: {
      equityContribution: 4_000_000,
      seniorDebtMaxLvrPct: 60,
      seniorDebtMaxLtcPct: 70,
      interestRatePa: 8.25,
      lineFeePctPa: 1.25,
      establishmentFeePct: 0.75,
      capitaliseInterest: true,
    },
    program: { startCalendarMonth: 7 },
  });
}

describe("QLD statutory calculators", () => {
  it("matches the QRO transfer duty example of $850,000 = $31,275", () => {
    expect(qldTransferDuty(850_000).baseDuty).toBe(31_275);
  });

  it("applies nil duty at or below $5,000 and rounds part hundreds up", () => {
    expect(qldTransferDuty(5_000).baseDuty).toBe(0);
    expect(qldTransferDuty(5_001).baseDuty).toBe(1.5);
    expect(qldTransferDuty(75_000).baseDuty).toBe(1_050);
    expect(qldTransferDuty(1_000_000).baseDuty).toBe(38_025);
    expect(qldTransferDuty(1_000_001).baseDuty).toBe(38_025 + 5.75);
  });

  it("adds 8% AFAD for foreign acquirers of residential land only", () => {
    const r = qldTransferDuty(1_000_000, { isForeignAcquirer: true, residentialLand: true });
    expect(r.afad).toBe(80_000);
    expect(r.totalDuty).toBe(38_025 + 80_000);
    expect(qldTransferDuty(1_000_000, { isForeignAcquirer: true, residentialLand: false }).afad).toBe(0);
  });

  it("calculates company/trust and individual land tax tiers", () => {
    expect(qldLandTax(349_999, "company-trust").totalTax).toBe(0);
    expect(qldLandTax(350_000, "company-trust").totalTax).toBe(1_450);
    expect(qldLandTax(1_000_000, "company-trust").baseTax).toBeCloseTo(1_450 + 0.017 * 650_000, 2);
    expect(qldLandTax(599_999, "individual").totalTax).toBe(0);
    expect(qldLandTax(600_000, "individual").totalTax).toBe(500);
    expect(qldLandTax(2_000_000, "individual").baseTax).toBeCloseTo(4_500 + 0.0165 * 1_000_000, 2);
    expect(qldLandTax(5_000_000, "exempt").totalTax).toBe(0);
  });

  it("adds the 3% foreign surcharge above $350,000", () => {
    const r = qldLandTax(1_000_000, "company-trust", { isForeignOwner: true });
    expect(r.surcharge).toBeCloseTo(0.03 * 650_000, 2);
  });

  it("charges QLeave only above $150,000", () => {
    expect(qleaveLevy(150_000)).toBe(0);
    expect(qleaveLevy(150_001)).toBeCloseTo(150_001 * 0.0075, 2);
    expect(qleaveLevy(1_000_000)).toBe(7_500);
  });

  it("calculates GST bases", () => {
    expect(gstOnSale({ grossSale: 1_100_000, basis: "standard" })).toBeCloseTo(100_000, 6);
    expect(gstOnSale({ grossSale: 1_100_000, basis: "margin-scheme", allocatedLandCost: 550_000 })).toBeCloseTo(50_000, 6);
    expect(gstOnSale({ grossSale: 500_000, basis: "margin-scheme", allocatedLandCost: 800_000 })).toBe(0);
    expect(gstOnSale({ grossSale: 1_100_000, basis: "exempt" })).toBe(0);
  });
});

describe("static feasibility", () => {
  it("margin scheme GST is lower than standard GST on the townhouse project", () => {
    const margin = runStaticFeasibility(townhouse("margin-scheme"));
    const standard = runStaticFeasibility(townhouse("standard"));
    const exempt = runStaticFeasibility(townhouse("exempt"));
    expect(margin.grv).toBe(10_500_000);
    expect(standard.gst).toBeCloseTo(10_500_000 / 11, 4);
    expect(margin.gst).toBeGreaterThan(0);
    expect(margin.gst).toBeLessThan(standard.gst);
    expect(exempt.gst).toBe(0);
    expect(margin.netProfit).toBeGreaterThan(standard.netProfit);
    expect(margin.costs.transferDuty).toBe(qldTransferDuty(1_800_000).totalDuty);
    expect(margin.costs.qleave).toBeCloseTo(margin.costs.constructionTotal * 0.0075, 2);
    expect(Number.isFinite(margin.tdc)).toBe(true);
    expect(margin.marginOnCostPct).not.toBeNull();
  });

  it("values a commercial build-to-hold asset from NOI and cap rate", () => {
    const v = holdItemValuation({
      kind: "build-to-hold",
      name: "Office",
      category: "commercial",
      nlaM2: 2_000,
      grossRentPerM2Pa: 450,
      outgoingsPerM2Pa: 90,
      capRatePct: 6.5,
      vacancyPct: 5,
      leasingIncentiveMonths: 6,
      lettingFeePct: 12,
      completionMonth: 22,
      valuationGstBasis: "exempt",
    });
    const gross = 2_000 * 450;
    const noi = gross * 0.95 - 2_000 * 90;
    const expected = noi / 0.065 - gross * (6 / 12) - gross * 0.12;
    expect(v.value).toBeCloseTo(expected, 4);
    const r = runStaticFeasibility(commercialHold());
    expect(r.grv).toBeCloseTo(expected, 4);
    expect(r.gst).toBe(0);
    expect(Number.isFinite(r.netProfit)).toBe(true);
  });

  it("combines build-to-sell and build-to-hold revenue for mixed use", () => {
    const r = runStaticFeasibility(mixedUse());
    expect(r.revenue.lines).toHaveLength(2);
    const apartments = 20 * 720_000;
    expect(r.revenue.lines[0]?.grossValue).toBe(apartments);
    expect(r.grv).toBeGreaterThan(apartments);
    expect(r.gst).toBeGreaterThan(0);
    expect(r.revenue.lines[0]?.gstBasis).toBe("margin-scheme");
    // Land is apportioned, so allocated land on the margin-scheme line is less than the full land cost.
    expect(r.revenue.lines[0]?.allocatedLandCost).toBeLessThan(3_200_000);
    expect(r.revenue.lines[0]?.allocatedLandCost).toBeGreaterThan(0);
  });

  it("does not produce NaN on an empty scenario", () => {
    const r = runStaticFeasibility(createDefaultScenario({ id: "e", name: "empty" }));
    for (const v of [r.grv, r.tdc, r.netProfit, r.peakDebt]) expect(Number.isFinite(v)).toBe(true);
    expect(r.marginOnCostPct === null || Number.isFinite(r.marginOnCostPct)).toBe(true);
  });
});

describe("residual land value", () => {
  it("converges to the target margin on cost", () => {
    const s = townhouse("margin-scheme");
    const rlv = solveResidualLandValue(s, { siteAreaM2: 2_000 });
    expect(rlv.converged).toBe(true);
    expect(rlv.achievedMdcPct).not.toBeNull();
    expect(Math.abs((rlv.achievedMdcPct ?? 0) - 20)).toBeLessThan(0.01);
    expect(rlv.landRatePerSiteM2).toBeCloseTo(rlv.residualLandValue / 2_000, 6);
    expect(rlv.landRatePerUnit).toBeCloseTo(rlv.residualLandValue / 10, 6);
    const at = runStaticFeasibility(s, { landPrice: rlv.residualLandValue });
    expect(Math.abs((at.marginOnCostPct ?? 0) - 20)).toBeLessThan(0.01);
  });

  it("returns a higher residual when the target margin is lower", () => {
    const s = townhouse();
    const high = solveResidualLandValue(s, { targetMdcPct: 15 });
    const low = solveResidualLandValue(s, { targetMdcPct: 25 });
    expect(high.residualLandValue).toBeGreaterThan(low.residualLandValue);
  });
});

describe("monthly DCF", () => {
  it("normalises drawdown curves to 100%", () => {
    for (const curve of ["s-curve", "linear", "front-loaded", "back-loaded"] as const) {
      const w = drawdownWeights(curve, 14);
      expect(w).toHaveLength(14);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    }
    const s = drawdownWeights("s-curve", 12);
    expect(s[0] ?? 0).toBeLessThan(s[5] ?? 0);
    expect(s[11] ?? 0).toBeLessThan(s[5] ?? 0);
  });

  it("returns null IRR when cash flows do not change sign", () => {
    expect(monthlyIrr([1, 2, 3])).toBeNull();
    expect(monthlyIrr([-1, -2])).toBeNull();
    expect(monthlyIrr([])).toBeNull();
  });

  it("solves a known monthly IRR", () => {
    // -100 now, +110 in 12 months => 10% annual.
    const cf = new Array<number>(13).fill(0);
    cf[0] = -100;
    cf[12] = 110;
    const rm = monthlyIrr(cf);
    expect(rm).not.toBeNull();
    const annual = (Math.pow(1 + (rm ?? 0), 12) - 1) * 100;
    expect(annual).toBeCloseTo(10, 4);
  });

  it("builds a monthly schedule with IRR, NPV and peak debt for the townhouse project", () => {
    const d = runDcfFeasibility(townhouse("margin-scheme"));
    expect(d.months.length).toBe(d.totalMonths + 1);
    expect(d.months[0]?.month).toBe(0);
    const drawn = d.months.reduce((s, m) => s + m.construction, 0);
    expect(drawn).toBeCloseTo(d.costs.constructionTotal, 2);
    expect(d.peakDebt).toBeGreaterThan(0);
    expect(d.unleveredIrrPaPct).not.toBeNull();
    expect(Number.isFinite(d.npv)).toBe(true);
    expect(d.endingDebtBalance).toBeLessThan(1);
    for (const m of d.months) {
      expect(Number.isFinite(m.debtBalance)).toBe(true);
      expect(Number.isFinite(m.projectCashFlow)).toBe(true);
    }
  });

  it("runs commercial and mixed-use DCF without non-finite outputs", () => {
    for (const s of [commercialHold(), mixedUse()]) {
      const d = runDcfFeasibility(s);
      expect(Number.isFinite(d.peakDebt)).toBe(true);
      expect(Number.isFinite(d.npv)).toBe(true);
      expect(Number.isFinite(d.tdc)).toBe(true);
      expect(d.unleveredIrrPaPct === null || Number.isFinite(d.unleveredIrrPaPct)).toBe(true);
    }
  });

  it("converges DCF residual land value to zero unlevered NPV", () => {
    const r = solveDcfResidualLandValue(townhouse(), { siteAreaM2: 2_000 });
    expect(r.converged).toBe(true);
    expect(Math.abs(r.npvAtResidual)).toBeLessThan(50);
    expect(r.residualLandValue).toBeGreaterThan(0);
  });


  it("auto-calculates required equity when equityContribution is omitted, eliminating artificial shortfall", () => {
    const s = townhouse();
    const { equityContribution: _omit, ...restFunding } = s.funding ?? {};
    s.funding = restFunding;
    const d = runDcfFeasibility(s);
    expect(d.committedEquity).toBeGreaterThan(0);
    expect(d.equityShortfall).toBe(0);
    expect(d.facilityLimit).not.toBeNull();
    expect(d.peakDebt).toBeLessThan((d.facilityLimit ?? 0) + 1);
    expect(d.leveredIrrPaPct).not.toBeNull();
  });

  it("records an equity shortfall when equity and the facility cannot fund the project", () => {
    const s = townhouse();
    s.funding = { ...(s.funding ?? {}), equityContribution: 0, seniorDebtMaxLvrPct: 5, seniorDebtMaxLtcPct: 5 };
    const d = runDcfFeasibility(s);
    expect(d.equityShortfall).toBeGreaterThan(0);
  });
});

describe("sensitivity", () => {
  it("builds one-way tables and a 2-way GRV x construction matrix", () => {
    const s = townhouse();
    const one = oneWaySensitivity(s);
    expect(one.grv.map((p) => p.change)).toEqual([-10, -5, 0, 5, 10]);
    expect(one.constructionCost.map((p) => p.change)).toEqual([-5, 0, 5, 10, 15]);
    expect(one.interestRate).toHaveLength(4);
    expect(one.programDelay.map((p) => p.change)).toEqual([0, 3, 6]);
    const base = one.grv.find((p) => p.change === 0);
    const up = one.grv.find((p) => p.change === 10);
    expect((up?.profit ?? 0)).toBeGreaterThan(base?.profit ?? 0);

    const m = twoWaySensitivity(s);
    expect(m.rows).toHaveLength(5);
    expect(m.rows[0]).toHaveLength(5);
    const centre = m.rows[2]?.[1];
    expect(centre?.grvChangePct).toBe(0);
    expect(centre?.constructionChangePct).toBe(0);
    expect(centre?.profit).toBeCloseTo(runStaticFeasibility(s).netProfit, 4);
  });

  it("finds break-even GRV drop and construction rise", () => {
    const s = townhouse();
    const b = breakEven(s);
    expect(b.baseProfit).toBeGreaterThan(0);
    expect(b.grvDropPct).not.toBeNull();
    expect(b.constructionRisePct).not.toBeNull();
    expect(b.grvDropPct ?? 0).toBeGreaterThan(0);
    expect(b.constructionRisePct ?? 0).toBeGreaterThan(0);
  });

  it("compares scenarios side by side", () => {
    const rows = compareScenarios([townhouse(), commercialHold(), mixedUse()]);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.developmentType)).toEqual(["residential", "commercial", "mixed-use"]);
    for (const r of rows) expect(Number.isFinite(r.residualLandValue)).toBe(true);
  });
});

describe("defaults and inspection linking", () => {
  it("uses common Queensland defaults", () => {
    const s = createDefaultScenario({ id: "d", name: "Default" });
    expect(s.construction.contingencyPct).toBe(5);
    expect(s.consultants?.feePctOfConstruction).toBe(10);
    expect(s.selling?.agentCommissionPct).toBe(2.5);
    expect(s.funding?.seniorDebtMaxLvrPct).toBe(65);
    expect(s.funding?.seniorDebtMaxLtcPct).toBe(75);
    expect(s.hurdles?.targetMdcPct).toBe(20);
    expect(s.hurdles?.targetIrrPaPct).toBe(18);
    expect(s.holding?.landTaxEntity).toBe("company-trust");
    expect(s.land.transferDutyOverride).toBeUndefined();
    expect(s.statutory?.qleaveOverride).toBeUndefined();
    expect(defaultGstBasis("residential", "build-to-sell")).toBe("margin-scheme");
    expect(defaultGstBasis("commercial", "build-to-sell")).toBe("standard");
    expect(defaultGstBasis("mixed-use", "build-to-sell")).toBe("margin-scheme");
    const study = createDefaultStudy({ id: "s", name: "Study" });
    expect(study.linkedInspectionId).toBeNull();
  });

  it("snapshots an inspection and links it without overwriting entered site data", () => {
    const snap = snapshotFromInspection({
      inspectionId: "insp-1",
      values: {
        prop_address: "12 Example St",
        prop_suburb: "Gympie",
        prop_state: "QLD",
        prop_sitearea: "2,000",
        prop_areaunit: "m2",
        prop_zoning: "Medium density residential",
      },
      sales: [{ id: "c1", address: "4 Sale St", salePrice: "$900,000", landArea: "600" }],
    });
    expect(snap.label).toBe("12 Example St, Gympie");
    expect(snap.siteAreaM2).toBe(2000);
    expect(snap.comparableSales?.[0]?.salePrice).toBe(900000);
    const study = linkStudyToInspection(createDefaultStudy({ id: "s", name: "Study", site: { zoning: "User zoning" } }), snap);
    expect(study.linkedInspectionId).toBe("insp-1");
    expect(study.site.siteAreaM2).toBe(2000);
    expect(study.site.zoning).toBe("User zoning");
    expect(unlinkStudyFromInspection(study).linkedInspectionId).toBeNull();
  });
});
