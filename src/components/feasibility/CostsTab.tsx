import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  qldLandTax,
  qleaveLevy,
  resolvedScenarioGfa,
  type ConsultantItems,
  type FeasibilityScenario,
  type LandTaxEntity,
  type StaticResult,
} from "@/lib/feasibility";
import { formatAud, formatNumber, parseNumber, parseOptionalNumber } from "./formatters";

interface CostsTabProps {
  scenario: FeasibilityScenario;
  studyGfaM2?: number;
  staticResult: StaticResult;
  onChange: (next: FeasibilityScenario) => void;
}

const CONSULTANT_KEYS: { key: keyof ConsultantItems; label: string }[] = [
  { key: "architect", label: "Architect" },
  { key: "planner", label: "Town Planner" },
  { key: "engineers", label: "Engineers" },
  { key: "qs", label: "Quantity Surveyor" },
  { key: "pm", label: "Project Manager" },
  { key: "legal", label: "Legal" },
  { key: "valuation", label: "Valuation" },
  { key: "other", label: "Other Consultants" },
];

export function CostsTab({ scenario, studyGfaM2, staticResult, onChange }: CostsTabProps) {
  const buildMode = scenario.construction.baseCost != null ? "lump" : "rate";
  const hasItemisedConsultants =
    scenario.consultants?.items != null &&
    Object.values(scenario.consultants.items).some((v) => typeof v === "number" && Number.isFinite(v));

  const baseAndCivil = staticResult.costs.constructionBase + staticResult.costs.siteworksAndCivil;
  const autoQleave = qleaveLevy(baseAndCivil);

  const entity: LandTaxEntity = scenario.holding?.landTaxEntity ?? "company-trust";
  const landValForTax = scenario.holding?.landValueForTax ?? scenario.land.purchasePrice;
  const autoLandTax = qldLandTax(landValForTax, entity, {
    isForeignOwner: scenario.holding?.isForeignOwner ?? false,
  });

  const resolvedGfa = resolvedScenarioGfa(scenario, studyGfaM2 != null ? { studyGfaM2 } : {});
  const isCommercialInfra =
    scenario.developmentType === "commercial" || scenario.statutory?.infrastructureRatePerM2Gfa != null;

  return (
    <div className="space-y-6">
      {/* Construction */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Construction &amp; Contingency (ex-GST)</CardTitle>
          <CardDescription>
            Enter either a lump-sum base build cost or a rate per m² of GFA, plus siteworks/civil and contingency.
            Program timing (start month, duration, drawdown curve &amp; escalation) is in Step 5.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Build Cost Mode</Label>
            <Select
              value={buildMode}
              onValueChange={(mode) => {
                const c = { ...scenario.construction };
                if (mode === "lump") {
                  const gfa = c.gfaM2 ?? scenario.gfaM2 ?? studyGfaM2 ?? 1000;
                  c.baseCost = c.ratePerM2 ? Math.round(c.ratePerM2 * gfa) : 0;
                  delete c.ratePerM2;
                } else {
                  const gfa = c.gfaM2 ?? scenario.gfaM2 ?? studyGfaM2 ?? 1000;
                  c.gfaM2 = gfa;
                  c.ratePerM2 = c.baseCost && gfa > 0 ? Math.round(c.baseCost / gfa) : 2800;
                  delete c.baseCost;
                }
                onChange({ ...scenario, construction: c });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lump">Lump Sum ($)</SelectItem>
                <SelectItem value="rate">Rate ($/m² GFA)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {buildMode === "lump" ? (
            <div>
              <Label>Base Build Cost ($)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.construction.baseCost ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    construction: { ...scenario.construction, baseCost: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
          ) : (
            <>
              <div>
                <Label>Rate ($/m² GFA)</Label>
                <Input
                  type="number"
                  min={0}
                  value={scenario.construction.ratePerM2 ?? 0}
                  onChange={(e) =>
                    onChange({
                      ...scenario,
                      construction: { ...scenario.construction, ratePerM2: parseNumber(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <Label>GFA (m²)</Label>
                <Input
                  type="number"
                  min={0}
                  placeholder={resolvedGfa ? `Default (${formatNumber(resolvedGfa)} m²)` : "m²"}
                  value={scenario.construction.gfaM2 ?? ""}
                  onChange={(e) => {
                    const v = parseOptionalNumber(e.target.value);
                    const c = { ...scenario.construction };
                    if (v == null) delete c.gfaM2;
                    else c.gfaM2 = v;
                    onChange({ ...scenario, construction: c });
                  }}
                />
              </div>
            </>
          )}

          <div>
            <Label>Siteworks &amp; Civil ($)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.construction.siteworksAndCivil ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, siteworksAndCivil: parseNumber(e.target.value) },
                })
              }
            />
          </div>

          <div>
            <Label>Contingency (%)</Label>
            <Input
              type="number"
              step="0.5"
              min={0}
              value={scenario.construction.contingencyPct ?? 5}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, contingencyPct: parseNumber(e.target.value) },
                })
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Consultants */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Professional Consultants (ex-GST)</CardTitle>
            <CardDescription>
              Either a single percentage of base build + civil (escalates with build cost in DCF) or itemised fixed quotes.
              Current total: {formatAud(staticResult.costs.consultants)}.
            </CardDescription>
          </div>
          <div className="w-full sm:w-52">
            <Select
              value={hasItemisedConsultants ? "itemised" : "pct"}
              onValueChange={(mode) => {
                if (mode === "pct") {
                  onChange({
                    ...scenario,
                    consultants: {
                      feePctOfConstruction: scenario.consultants?.feePctOfConstruction ?? 10,
                    },
                  });
                } else {
                  onChange({
                    ...scenario,
                    consultants: {
                      ...(scenario.consultants ?? {}),
                      items: scenario.consultants?.items ?? {
                        architect: 0,
                        planner: 0,
                        engineers: 0,
                        qs: 0,
                        pm: 0,
                      },
                    },
                  });
                }
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pct">% of Construction</SelectItem>
                <SelectItem value="itemised">Itemised ($)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {!hasItemisedConsultants ? (
            <div className="max-w-xs">
              <Label>Consultant Fees (% of base build + civil)</Label>
              <Input
                type="number"
                step="0.5"
                min={0}
                value={scenario.consultants?.feePctOfConstruction ?? 10}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    consultants: { feePctOfConstruction: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {CONSULTANT_KEYS.map(({ key, label }) => (
                <div key={key}>
                  <Label>{label}</Label>
                  <Input
                    type="number"
                    min={0}
                    value={scenario.consultants?.items?.[key] ?? 0}
                    onChange={(e) =>
                      onChange({
                        ...scenario,
                        consultants: {
                          ...(scenario.consultants ?? {}),
                          items: {
                            ...(scenario.consultants?.items ?? {}),
                            [key]: parseNumber(e.target.value),
                          },
                        },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Statutory & QLeave */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Statutory Charges &amp; QLD QLeave (Div 81 GST-Free)</CardTitle>
          <CardDescription>
            QLeave (0.575% of ex-GST base build + civil ≥ $150,000, excl. contingency — qleave.qld.gov.au) is auto-calculated unless overridden.
            Commercial infrastructure charges are priced per m² GFA; residential per dwelling/lot.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Council DA / BA Fees ($)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.statutory?.councilDaBaFees ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  statutory: { ...(scenario.statutory ?? {}), councilDaBaFees: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>Infrastructure Charges — Total ($)</Label>
            <Input
              type="number"
              min={0}
              placeholder={`Auto (${formatAud(staticResult.costs.infrastructureCharges)})`}
              value={scenario.statutory?.infrastructureCharges ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...(scenario.statutory ?? {}) };
                if (v == null) delete next.infrastructureCharges;
                else next.infrastructureCharges = v;
                onChange({ ...scenario, statutory: next });
              }}
            />
          </div>
          {isCommercialInfra ? (
            <div>
              <Label>
                Commercial Infra Rate ($/m² GFA){" "}
                <span className="font-normal text-muted-foreground">
                  {resolvedGfa > 0 ? `× ${formatNumber(resolvedGfa)} m²` : ""}
                </span>
              </Label>
              <Input
                type="number"
                min={0}
                placeholder="e.g. 90"
                value={scenario.statutory?.infrastructureRatePerM2Gfa ?? ""}
                onChange={(e) => {
                  const v = parseOptionalNumber(e.target.value);
                  const next = { ...(scenario.statutory ?? {}) };
                  if (v == null) delete next.infrastructureRatePerM2Gfa;
                  else next.infrastructureRatePerM2Gfa = v;
                  onChange({ ...scenario, statutory: next });
                }}
              />
            </div>
          ) : (
            <div>
              <Label>Residential Infra Rate ($/dwelling or lot)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.statutory?.infrastructureRatePerDwelling ?? ""}
                onChange={(e) => {
                  const v = parseOptionalNumber(e.target.value);
                  const next = { ...(scenario.statutory ?? {}) };
                  if (v == null) delete next.infrastructureRatePerDwelling;
                  else next.infrastructureRatePerDwelling = v;
                  onChange({ ...scenario, statutory: next });
                }}
              />
            </div>
          )}
          <div>
            <Label>
              QLeave Override ($){" "}
              <span className="font-normal text-muted-foreground">Auto: {formatAud(autoQleave)}</span>
            </Label>
            <Input
              type="number"
              min={0}
              placeholder={`Auto (${formatAud(autoQleave)})`}
              value={scenario.statutory?.qleaveOverride ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...(scenario.statutory ?? {}) };
                if (v == null) delete next.qleaveOverride;
                else next.qleaveOverride = v;
                onChange({ ...scenario, statutory: next });
              }}
            />
          </div>
          {scenario.developmentType === "mixed-use" ? (
            <div>
              <Label>Commercial Infra Rate ($/m² GFA, optional)</Label>
              <Input
                type="number"
                min={0}
                placeholder="Overrides $/dwelling if set"
                value={scenario.statutory?.infrastructureRatePerM2Gfa ?? ""}
                onChange={(e) => {
                  const v = parseOptionalNumber(e.target.value);
                  const next = { ...(scenario.statutory ?? {}) };
                  if (v == null) delete next.infrastructureRatePerM2Gfa;
                  else next.infrastructureRatePerM2Gfa = v;
                  onChange({ ...scenario, statutory: next });
                }}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Holding & Land Tax + Selling */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Holding Costs &amp; QLD Land Tax</CardTitle>
            <CardDescription>
              Land tax assessed on land held at midnight 30 June ({staticResult.costs.landTaxEvents} event
              {staticResult.costs.landTaxEvents === 1 ? "" : "s"} in program · Auto annual: {formatAud(autoLandTax.totalTax)}).
              Council rates, water rates and land tax are Div 81 GST-free.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Council Rates ($/yr)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.holding?.councilRatesPa ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    holding: { ...(scenario.holding ?? {}), councilRatesPa: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <Label>Water Rates ($/yr)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.holding?.waterRatesPa ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    holding: { ...(scenario.holding ?? {}), waterRatesPa: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <Label>Insurance ($/yr)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.holding?.insurancePa ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    holding: { ...(scenario.holding ?? {}), insurancePa: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <Label>Security &amp; Maintenance ($/yr)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.holding?.securityAndMaintenancePa ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    holding: {
                      ...(scenario.holding ?? {}),
                      securityAndMaintenancePa: parseNumber(e.target.value),
                    },
                  })
                }
              />
            </div>
            <div>
              <Label>QLD Land Tax Entity</Label>
              <Select
                value={entity}
                onValueChange={(v) =>
                  onChange({
                    ...scenario,
                    holding: { ...(scenario.holding ?? {}), landTaxEntity: v as LandTaxEntity },
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="company-trust">Company / Trust ($350k threshold)</SelectItem>
                  <SelectItem value="individual">Individual ($600k resident / $350k absentee)</SelectItem>
                  <SelectItem value="exempt">Exempt</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Valuer-General Site Value ($)</Label>
              <Input
                type="number"
                min={0}
                placeholder={`Default: Land price (${formatAud(scenario.land.purchasePrice)})`}
                value={scenario.holding?.landValueForTax ?? ""}
                onChange={(e) => {
                  const v = parseOptionalNumber(e.target.value);
                  const next = { ...(scenario.holding ?? {}) };
                  if (v == null) delete next.landValueForTax;
                  else next.landValueForTax = v;
                  onChange({ ...scenario, holding: next });
                }}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Annual Land Tax Override ($)</Label>
              <Input
                type="number"
                min={0}
                placeholder={`Auto (${formatAud(autoLandTax.totalTax)}/yr)`}
                value={scenario.holding?.landTaxOverride ?? ""}
                onChange={(e) => {
                  const v = parseOptionalNumber(e.target.value);
                  const next = { ...(scenario.holding ?? {}) };
                  if (v == null) delete next.landTaxOverride;
                  else next.landTaxOverride = v;
                  onChange({ ...scenario, holding: next });
                }}
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-2">
              <Checkbox
                id="foreign-owner"
                checked={scenario.holding?.isForeignOwner ?? false}
                onCheckedChange={(checked) =>
                  onChange({
                    ...scenario,
                    holding: { ...(scenario.holding ?? {}), isForeignOwner: checked === true },
                  })
                }
              />
              <Label htmlFor="foreign-owner" className="font-normal">
                Foreign / absentee owner (QRO absentee scale for individuals + 3% surcharge above $350k)
              </Label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Selling &amp; Marketing Costs (ex-GST)</CardTitle>
            <CardDescription>
              Total selling costs: {formatAud(staticResult.costs.sellingTotal)}.
              Applied to sold stock only (retained Build-to-Hold assets incur no selling commission or selling legal fees).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div>
              <Label>Agent Commission (% of sellable GRV)</Label>
              <Input
                type="number"
                step="0.25"
                min={0}
                value={scenario.selling?.agentCommissionPct ?? 2.5}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    selling: { ...(scenario.selling ?? {}), agentCommissionPct: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <Label>Marketing Budget ($)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.selling?.marketingBudget ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    selling: { ...(scenario.selling ?? {}), marketingBudget: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <Label>Legal / Conveyancing per Sale ($)</Label>
              <Input
                type="number"
                min={0}
                value={scenario.selling?.legalPerSale ?? 0}
                onChange={(e) =>
                  onChange({
                    ...scenario,
                    selling: { ...(scenario.selling ?? {}), legalPerSale: parseNumber(e.target.value) },
                  })
                }
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
