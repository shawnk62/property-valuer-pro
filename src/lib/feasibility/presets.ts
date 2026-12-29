import { createDefaultScenario, createDefaultStudy, defaultGstBasis } from "./defaults";
import type { FeasibilityStudy } from "./types";

export type FeasibilityPresetKey =
  | "residential-townhouses"
  | "residential-subdivision"
  | "commercial-hold"
  | "commercial-sell"
  | "mixed-use";

export interface FeasibilityPresetMeta {
  key: FeasibilityPresetKey;
  label: string;
  description: string;
  developmentType: "residential" | "commercial" | "mixed-use";
}

export const FEASIBILITY_PRESETS: FeasibilityPresetMeta[] = [
  {
    key: "residential-townhouses",
    label: "Residential Townhouses",
    description: "10-townhouse QLD infill project using GST Margin Scheme & auto statutory rates",
    developmentType: "residential",
  },
  {
    key: "residential-subdivision",
    label: "Land Subdivision",
    description: "12-lot residential land subdivision with civil works & Margin Scheme GST",
    developmentType: "residential",
  },
  {
    key: "commercial-hold",
    label: "Commercial Build-to-Hold",
    description: "Income-producing office/industrial asset capitalised on net rent & cap rate",
    developmentType: "commercial",
  },
  {
    key: "commercial-sell",
    label: "Commercial Build-to-Sell",
    description: "Strata industrial/commercial units with Standard GST (1/11th)",
    developmentType: "commercial",
  },
  {
    key: "mixed-use",
    label: "Mixed-Use Scheme",
    description: "Apartments (Margin Scheme) over ground-floor retail (Build-to-Hold)",
    developmentType: "mixed-use",
  },
];

function newId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createStudyFromPreset(preset: FeasibilityPresetKey): FeasibilityStudy {
  const studyId = newId("feas");
  const scenarioId = newId("scen");

  switch (preset) {
    case "residential-townhouses":
      return createDefaultStudy({
        presetOrigin: "residential-townhouses",
        id: studyId,
        name: "Residential Townhouses Feasibility",
        site: { siteAreaM2: 2000, zoning: "Medium Density Residential", gfaM2: 1850, nsaM2: 1550 },
        scenarios: [
          createDefaultScenario({
            id: scenarioId,
            name: "Base Case (10 Townhouses)",
            developmentType: "residential",
            revenueItems: [
              {
                kind: "build-to-sell",
                name: "3-Bed Townhouses",
                category: "townhouse",
                count: 10,
                areaM2: 155,
                pricePerUnit: 1_050_000,
                gstBasis: defaultGstBasis("residential", "build-to-sell"),
                presaleCount: 6,
                startSaleMonth: 2,
                salesPerMonth: 1,
                settlementMonth: 20,
              },
            ],
            land: { purchasePrice: 1_800_000, settlementMonth: 0, legalAndDueDiligence: 15_000, isForeignAcquirer: false },
            construction: {
              baseCost: 4_200_000,
              siteworksAndCivil: 300_000,
              contingencyPct: 5,
              startMonth: 4,
              durationMonths: 14,
              drawdownCurve: "s-curve",
            },
            consultants: { feePctOfConstruction: 10 },
            statutory: { councilDaBaFees: 25_000, infrastructureRatePerDwelling: 28_000 },
            holding: {
              councilRatesPa: 12_000,
              waterRatesPa: 6_000,
              insurancePa: 4_000,
              landTaxEntity: "company-trust",
              isForeignOwner: false,
            },
            selling: { agentCommissionPct: 2.5, marketingBudget: 80_000, legalPerSale: 1_500 },
            funding: {
              seniorDebtMaxLvrPct: 65,
              seniorDebtMaxLtcPct: 75,
              interestRatePa: 8,
              lineFeePctPa: 1,
              establishmentFeePct: 1,
              valuationAndQsFees: 12_000,
              capitaliseInterest: true,
              presaleDebtCoverTargetPct: 100,
            },
          }),
        ],
      });

    case "residential-subdivision":
      return createDefaultStudy({
        presetOrigin: "residential-subdivision",
        id: studyId,
        name: "Residential Subdivision Feasibility",
        site: { siteAreaM2: 8500, zoning: "Low Density Residential" },
        scenarios: [
          createDefaultScenario({
            id: scenarioId,
            name: "Base Case (12 Lots)",
            developmentType: "residential",
            revenueItems: [
              {
                kind: "build-to-sell",
                name: "Residential Lots",
                category: "lot",
                count: 12,
                areaM2: 550,
                pricePerUnit: 420_000,
                gstBasis: defaultGstBasis("residential", "build-to-sell"),
                presaleCount: 8,
                startSaleMonth: 3,
                salesPerMonth: 1.5,
                settlementMonth: 15,
              },
            ],
            land: { purchasePrice: 1_650_000, settlementMonth: 0, legalAndDueDiligence: 15_000, isForeignAcquirer: false },
            construction: {
              baseCost: 0,
              siteworksAndCivil: 1_200_000,
              contingencyPct: 7.5,
              startMonth: 4,
              durationMonths: 9,
              drawdownCurve: "s-curve",
            },
            consultants: { feePctOfConstruction: 10 },
            statutory: { councilDaBaFees: 30_000, infrastructureRatePerDwelling: 28_000 },
            holding: {
              councilRatesPa: 10_000,
              waterRatesPa: 3_000,
              insurancePa: 3_000,
              landTaxEntity: "company-trust",
              isForeignOwner: false,
            },
            selling: { agentCommissionPct: 2.5, marketingBudget: 45_000, legalPerSale: 1_200 },
            funding: {
              seniorDebtMaxLvrPct: 65,
              seniorDebtMaxLtcPct: 75,
              interestRatePa: 8,
              lineFeePctPa: 1,
              establishmentFeePct: 1,
              valuationAndQsFees: 10_000,
              capitaliseInterest: true,
              presaleDebtCoverTargetPct: 100,
            },
          }),
        ],
      });

    case "commercial-hold":
      return createDefaultStudy({
        presetOrigin: "commercial-hold",
        id: studyId,
        name: "Commercial Build-to-Hold Feasibility",
        site: { siteAreaM2: 3500, zoning: "Industrial / Commercial", gfaM2: 2100, nsaM2: 2000 },
        scenarios: [
          createDefaultScenario({
            id: scenarioId,
            name: "Base Case (Hold Asset)",
            developmentType: "commercial",
            revenueItems: [
              {
                kind: "build-to-hold",
                name: "Commercial / Industrial Facility",
                category: "commercial",
                nlaM2: 2000,
                grossRentPerM2Pa: 480,
                outgoingsPerM2Pa: 85,
                capRatePct: 6.25,
                vacancyPct: 4,
                leasingIncentiveMonths: 6,
                lettingFeePct: 12,
                completionMonth: 22,
                lettingUpVacancyMonths: 3,
                disposition: "retain",
                valuationGstBasis: defaultGstBasis("commercial", "build-to-hold"),
              },
            ],
            land: { purchasePrice: 2_200_000, settlementMonth: 0, legalAndDueDiligence: 20_000, isForeignAcquirer: false },
            construction: {
              baseCost: 5_800_000,
              siteworksAndCivil: 350_000,
              contingencyPct: 5,
              startMonth: 4,
              durationMonths: 15,
              drawdownCurve: "s-curve",
            },
            consultants: { feePctOfConstruction: 10 },
            statutory: { councilDaBaFees: 40_000, infrastructureCharges: 180_000 },
            holding: {
              councilRatesPa: 20_000,
              insurancePa: 8_000,
              landTaxEntity: "company-trust",
              isForeignOwner: false,
            },
            selling: { agentCommissionPct: 1.5, marketingBudget: 40_000, legalPerSale: 5_000 },
            funding: {
              seniorDebtMaxLvrPct: 65,
              seniorDebtMaxLtcPct: 75,
              interestRatePa: 7.75,
              lineFeePctPa: 1,
              establishmentFeePct: 0.75,
              valuationAndQsFees: 15_000,
              capitaliseInterest: true,
            },
          }),
        ],
      });

    case "commercial-sell":
      return createDefaultStudy({
        presetOrigin: "commercial-sell",
        id: studyId,
        name: "Commercial Strata Feasibility",
        site: { siteAreaM2: 4000, zoning: "Medium Impact Industry", gfaM2: 2400, nsaM2: 2200 },
        scenarios: [
          createDefaultScenario({
            id: scenarioId,
            name: "Base Case (8 Strata Units)",
            developmentType: "commercial",
            revenueItems: [
              {
                kind: "build-to-sell",
                name: "Industrial Strata Units",
                category: "industrial",
                count: 8,
                areaM2: 275,
                pricePerM2: 4_800,
                gstBasis: defaultGstBasis("commercial", "build-to-sell"),
                presaleCount: 5,
                startSaleMonth: 3,
                salesPerMonth: 0.8,
                settlementMonth: 20,
              },
            ],
            land: { purchasePrice: 2_100_000, settlementMonth: 0, legalAndDueDiligence: 18_000, isForeignAcquirer: false },
            construction: {
              baseCost: 4_800_000,
              siteworksAndCivil: 400_000,
              contingencyPct: 5,
              startMonth: 4,
              durationMonths: 14,
              drawdownCurve: "s-curve",
            },
            consultants: { feePctOfConstruction: 10 },
            statutory: { councilDaBaFees: 35_000, infrastructureCharges: 160_000 },
            holding: {
              councilRatesPa: 18_000,
              insurancePa: 6_000,
              landTaxEntity: "company-trust",
              isForeignOwner: false,
            },
            selling: { agentCommissionPct: 2.5, marketingBudget: 60_000, legalPerSale: 2_000 },
            funding: {
              seniorDebtMaxLvrPct: 65,
              seniorDebtMaxLtcPct: 75,
              interestRatePa: 8,
              lineFeePctPa: 1,
              establishmentFeePct: 1,
              valuationAndQsFees: 12_000,
              capitaliseInterest: true,
              presaleDebtCoverTargetPct: 100,
            },
          }),
        ],
      });

    case "mixed-use":
      return createDefaultStudy({
        presetOrigin: "mixed-use",
        id: studyId,
        name: "Mixed-Use Development Feasibility",
        site: { siteAreaM2: 1800, zoning: "Principal Centre / Mixed Use", gfaM2: 3400, nsaM2: 2700 },
        scenarios: [
          createDefaultScenario({
            id: scenarioId,
            name: "Base Case (Apartments + Retail)",
            developmentType: "mixed-use",
            revenueItems: [
              {
                kind: "build-to-sell",
                name: "2-Bed Apartments",
                category: "apartment",
                count: 20,
                areaM2: 105,
                pricePerUnit: 820_000,
                gstBasis: defaultGstBasis("mixed-use", "build-to-sell"),
                presaleCount: 12,
                startSaleMonth: 3,
                settlementMonth: 26,
              },
              {
                kind: "build-to-hold",
                name: "Ground-Floor Retail",
                category: "retail",
                nlaM2: 600,
                grossRentPerM2Pa: 620,
                outgoingsPerM2Pa: 120,
                capRatePct: 6,
                vacancyPct: 3,
                leasingIncentiveMonths: 3,
                lettingFeePct: 10,
                completionMonth: 26,
                lettingUpVacancyMonths: 3,
                disposition: "retain",
                valuationGstBasis: defaultGstBasis("mixed-use", "build-to-hold"),
              },
            ],
            land: { purchasePrice: 3_000_000, settlementMonth: 1, legalAndDueDiligence: 25_000, isForeignAcquirer: false },
            construction: {
              baseCost: 9_200_000,
              siteworksAndCivil: 400_000,
              contingencyPct: 5,
              startMonth: 5,
              durationMonths: 18,
              drawdownCurve: "s-curve",
            },
            consultants: { feePctOfConstruction: 10 },
            statutory: { councilDaBaFees: 55_000, infrastructureRatePerDwelling: 25_000, dwellingCount: 21 },
            holding: {
              councilRatesPa: 18_000,
              insurancePa: 8_000,
              landTaxEntity: "company-trust",
              isForeignOwner: false,
            },
            selling: { agentCommissionPct: 2.5, marketingBudget: 150_000, legalPerSale: 1_800 },
            funding: {
              seniorDebtMaxLvrPct: 65,
              seniorDebtMaxLtcPct: 75,
              interestRatePa: 8.25,
              lineFeePctPa: 1,
              establishmentFeePct: 0.75,
              valuationAndQsFees: 18_000,
              capitaliseInterest: true,
              presaleDebtCoverTargetPct: 100,
            },
          }),
        ],
      });
  }
}
