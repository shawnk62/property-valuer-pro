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
  landTaxAssessmentMonths,
  normalizeFeasibilityStudy,
} from "./index";
import { createStudyFromPreset } from "./presets";
import { mapInspectionRow } from "./storage";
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

  it("charges QLeave at 0.575% on ex-GST work of $150,000 or more", () => {
    expect(qleaveLevy(149_999)).toBe(0);
    expect(qleaveLevy(150_000)).toBeCloseTo(150_000 * 0.00575, 2);
    expect(qleaveLevy(1_000_000)).toBe(5_750);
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
    expect(margin.costs.qleave).toBeCloseTo((margin.costs.constructionBase + margin.costs.siteworksAndCivil) * 0.00575, 2);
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

describe("feasibility audit fixes (math, GST, QLD statutory & integration)", () => {
  it("does not deduct 1/11th GST on retained Build-to-Hold assets even if valuationGstBasis is standard", () => {
    const sc = commercialHold();
    sc.revenueItems[0] = {
      ...(sc.revenueItems[0] as Extract<FeasibilityScenario["revenueItems"][number], { kind: "build-to-hold" }>),
      disposition: "retain",
      valuationGstBasis: "standard",
    };
    const r = runStaticFeasibility(sc);
    expect(r.gst).toBe(0);
    expect(r.revenue.netGrv).toBeCloseTo(r.grv, 4);

    // Selling on completion with standard GST DOES apply 1/11th GST.
    sc.revenueItems[0] = { ...sc.revenueItems[0], disposition: "sell", valuationGstBasis: "standard" };
    const sold = runStaticFeasibility(sc);
    expect(sold.gst).toBeCloseTo(sold.grv / 11, 4);
  });

  it("calculates QLeave on base build + civil excluding contingency and flows escalation in DCF", () => {
    const sc = townhouse("margin-scheme");
    sc.construction.baseCost = 2_000_000;
    sc.construction.siteworksAndCivil = 200_000;
    sc.construction.contingencyPct = 10; // contingency = $220k, must be excluded from QLeave
    const s = runStaticFeasibility(sc);
    expect(s.costs.qleave).toBeCloseTo(2_200_000 * 0.00575, 2);

    // With 10% p.a. escalation in DCF, QLeave and %-based consultants escalate.
    const baseDcf = runDcfFeasibility({ ...sc, construction: { ...sc.construction, escalationPctPa: 0 } });
    const escDcf = runDcfFeasibility({ ...sc, construction: { ...sc.construction, escalationPctPa: 10 } });
    expect(escDcf.costs.qleave).toBeGreaterThan(baseDcf.costs.qleave);
    expect(escDcf.costs.consultants).toBeGreaterThan(baseDcf.costs.consultants);
  });

  it("applies QRO absentee scale + 3% surcharge for foreign individuals and excludes June settlement month", () => {
    // QRO official example: $400,000 absentee => $1,450 + 1.7% * $50,000 = $2,300 base + 3% * $50,000 = $1,500 surcharge = $3,800
    const qroExample = qldLandTax(400_000, "individual", { isForeignOwner: true });
    expect(qroExample.baseTax).toBe(2_300);
    expect(qroExample.surcharge).toBe(1_500);
    expect(qroExample.totalTax).toBe(3_800);

    // Above $5M, absentee individual marginal rate is 2.0% (vs 2.25% for company/trust)
    const absentee6m = qldLandTax(6_000_000, "individual", { isForeignOwner: true });
    expect(absentee6m.baseTax).toBe(75_000 + 0.02 * 1_000_000);
    expect(absentee6m.surcharge).toBe(0.03 * (6_000_000 - 350_000));

    // June settlement month timing: start July (month 7), settle all lots at Month 12 (June) => 0 land tax events
    const juneSettle = createDefaultScenario({
      id: "june",
      name: "June settle",
      revenueItems: [
        { kind: "build-to-sell", name: "Lots", category: "lot", count: 4, pricePerUnit: 500_000, gstBasis: "margin-scheme", settlementMonth: 12 },
      ],
      land: { purchasePrice: 1_000_000, settlementMonth: 0 },
      construction: { baseCost: 400_000, startMonth: 2, durationMonths: 8 },
      program: { startCalendarMonth: 7 },
    });
    expect(landTaxAssessmentMonths(juneSettle)).toEqual([]);

    // Settle at Month 18 (Dec next year) => Month 12 (June) IS assessed (1 event)
    juneSettle.revenueItems[0] = { ...juneSettle.revenueItems[0]!, settlementMonth: 18 } as typeof juneSettle.revenueItems[0];
    expect(landTaxAssessmentMonths(juneSettle)).toEqual([12]);
  });

  it("applies no GST lag to Div 81 statutory/holding items and remits residential sales GST at settlement", () => {
    const sc = createDefaultScenario({
      id: "div81",
      name: "Div 81 test",
      developmentType: "residential",
      revenueItems: [
        {
          kind: "build-to-sell",
          name: "Houses",
          category: "townhouse",
          count: 2,
          pricePerUnit: 1_100_000,
          gstBasis: "standard",
          settlementMonth: 12,
        },
      ],
      land: { purchasePrice: 800_000, settlementMonth: 0 },
      construction: { baseCost: 0, siteworksAndCivil: 0, startMonth: 1, durationMonths: 6 },
      consultants: { feePctOfConstruction: 0 },
      statutory: { councilDaBaFees: 50_000, infrastructureCharges: 60_000, qleaveOverride: 5_000 },
      holding: { councilRatesPa: 12_000, waterRatesPa: 6_000, insurancePa: 0, landTaxEntity: "company-trust" },
      selling: { agentCommissionPct: 0, marketingBudget: 0, legalPerSale: 0 },
      program: { startCalendarMonth: 7, gstCashFlowLagMonths: 2 },
    });
    const dcf = runDcfFeasibility(sc);
    // All costs in this scenario are land + Div 81 statutory + Div 81 council/water/land tax => zero GST paid on costs!
    const totalGstPaid = dcf.months.reduce((s, m) => s + m.gstPaidOnCosts, 0);
    expect(totalGstPaid).toBe(0);
    // Residential sale GST is withheld and remitted at settlement (month 12), NOT lagged to month 14.
    expect(dcf.months[12]?.gstOnRevenue).toBeCloseTo(200_000, 2);
    expect(dcf.months[14]?.gstOnRevenue).toBe(0);
  });

  it("charges no selling commission or selling legal fees on retained Build-to-Hold assets and applies letting-up vacancy", () => {
    const sc = commercialHold();
    const hold = sc.revenueItems[0] as Extract<FeasibilityScenario["revenueItems"][number], { kind: "build-to-hold" }>;
    hold.disposition = "retain";
    hold.lettingUpVacancyMonths = 3;
    const s = runStaticFeasibility(sc);
    expect(s.costs.agentCommission).toBe(0);
    expect(s.costs.sellingLegal).toBe(0);
    // Marketing budget (e.g. leasing campaign) is kept if entered, commission & sale legals are 0.
    expect(s.costs.sellingTotal).toBe(40_000);
    const val = holdItemValuation(hold);
    expect(val.lettingUpAllowance).toBeCloseTo((2_000 * 450 * 3) / 12, 2);
  });

  it("caps capitalised interest at facilityLimit and flags facilityLimitBreached", () => {
    const sc = townhouse("margin-scheme");
    // Force a very tight facility limit and zero committed equity so debt hits facilityLimit and capitalised interest would otherwise breach it.
    sc.funding = {
      equityContribution: 0,
      seniorDebtMaxLvrPct: 20,
      seniorDebtMaxLtcPct: 20,
      interestRatePa: 12,
      lineFeePctPa: 1,
      capitaliseInterest: true,
    };
    const dcf = runDcfFeasibility(sc);
    expect(dcf.facilityLimit).not.toBeNull();
    expect(dcf.facilityLimitBreached).toBe(true);
    expect(dcf.peakDebt).toBeLessThan((dcf.facilityLimit ?? 0) + 0.01);
    expect(dcf.equityShortfall).toBeGreaterThan(0);
  });

  it("computes stable negative RLV even when project revenue is below non-land costs", () => {
    const sc = townhouse("standard");
    sc.revenueItems[0] = {
      ...(sc.revenueItems[0] as Extract<FeasibilityScenario["revenueItems"][number], { kind: "build-to-sell" }>),
      pricePerUnit: 250_000, // far below build cost
    };
    const rlv = solveResidualLandValue(sc, { targetMdcPct: 20 });
    expect(rlv.converged).toBe(true);
    expect(Number.isFinite(rlv.residualLandValue)).toBe(true);
    expect(rlv.residualLandValue).toBeLessThan(0);
  });

  it("imports ciLandSales and ciLeaseComps from report_extras.reportMeta and allows preset site import", () => {
    const mapped = mapInspectionRow({
      id: "insp-ci-1",
      status: "draft",
      updated_at: "2026-12-29T00:00:00Z",
      form_values: {
        prop_address: "99 Commercial Rd",
        prop_suburb: "Brisbane",
        prop_sitearea: "3,200",
        prop_areaunit: "m2",
        prop_zoning: "General Industry",
      },
      report_extras: {
        sales: [{ id: "s1", address: "10 Sale Rd", salePrice: "$2,500,000", landArea: "2000" }],
        reportMeta: {
          ciLandSales: [
            { id: "ls1", address: "5 Vacant Way", date: "2026-08-01", price: "$1,400,000", landArea: "2,800", landUnit: "m2", notes: "Level site" },
          ],
          ciLeaseComps: [
            { id: "lc1", address: "8 Lease Ave", date: "2026-09-15", leaseAmount: "$220,000", nla: "1,000", netRentPerM2: "220", notes: "5+5yr" },
          ],
        },
      },
    });
    expect(mapped.snapshot.landSales).toHaveLength(1);
    expect(mapped.snapshot.landSales?.[0]?.salePrice).toBe(1_400_000);
    expect(mapped.snapshot.landSales?.[0]?.saleDate).toBe("2026-08-01");
    expect(mapped.snapshot.leaseEvidence).toHaveLength(1);
    expect(mapped.snapshot.leaseEvidence?.[0]?.netRentPa).toBe(220_000);
    expect(mapped.snapshot.leaseEvidence?.[0]?.netRentPerM2Pa).toBe(220);

    // Linking onto a preset study imports the real inspection site details (not blocked by preset placeholders).
    const presetStudy = createStudyFromPreset("commercial-hold");
    const linked = linkStudyToInspection(presetStudy, mapped.snapshot);
    expect(linked.site.siteAreaM2).toBe(3_200);
    expect(linked.site.zoning).toBe("General Industry");
    expect(linked.site.address).toBe("99 Commercial Rd, Brisbane");
  });

  it("normalises older saved feasibility JSON cleanly without data loss", () => {
    const legacyRaw = {
      id: "legacy-1",
      name: "Old Saved Study",
      inspectionId: "old-insp-42",
      site: { address: "1 Old Rd", siteAreaM2: 1200 },
      scenarios: [
        {
          id: "sc-1",
          name: "Old Scenario",
          developmentType: "commercial" as const,
          revenueItems: [
            {
              kind: "build-to-hold" as const,
              name: "Old Warehouse",
              category: "industrial",
              nlaM2: 800,
              grossRentPerM2Pa: 200,
              capRatePct: 6.5,
              completionMonth: 16,
              valuationGstBasis: "standard" as const,
            },
          ],
          land: { purchasePrice: 900_000 },
          construction: { baseCost: 1_500_000 },
        },
      ],
    };
    const norm = normalizeFeasibilityStudy(legacyRaw);
    expect(norm.linkedInspectionId).toBe("old-insp-42");
    expect(norm.scenarios[0]?.program?.startCalendarMonth).toBe(7);
    const hold = norm.scenarios[0]?.revenueItems[0];
    expect(hold?.kind === "build-to-hold" ? hold.disposition : null).toBe("retain");
    // Runs cleanly through both Static and DCF with no GST deducted on retained asset.
    const st = runStaticFeasibility(norm.scenarios[0]!);
    const dcf = runDcfFeasibility(norm.scenarios[0]!);
    expect(st.gst).toBe(0);
    expect(Number.isFinite(dcf.tdc)).toBe(true);
  });
});
