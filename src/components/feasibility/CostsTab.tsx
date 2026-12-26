import { useState } from "react";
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
  qldTransferDuty,
  qleaveLevy,
  type ConsultantItems,
  type FeasibilityScenario,
  type LandTaxEntity,
  type StaticResult,
} from "@/lib/feasibility";
import { formatAud, parseNumber, parseOptionalNumber } from "./formatters";

interface CostsTabProps {
  scenario: FeasibilityScenario;
  studyGfaM2?: number;
  staticResult: StaticResult;
  onChange: (next: FeasibilityScenario) => void;
}

export function CostsTab({ scenario, studyGfaM2, staticResult, onChange }: CostsTabProps) {
  const hasItemised =
    scenario.consultants?.items != null &&
    Object.values(scenario.consultants.items).some((v) => typeof v === "number" && Number.isFinite(v));
  const [consultantMode, setConsultantMode] = useState<"pct" | "itemised">(hasItemised ? "itemised" : "pct");
  const buildMode = scenario.construction.baseCost != null ? "lump" : "rate";

  const residentialLand =
    scenario.land.residentialLandForAfad ?? scenario.developmentType !== "commercial";
  const autoDuty = qldTransferDuty(scenario.land.purchasePrice, {
    isForeignAcquirer: scenario.land.isForeignAcquirer ?? false,
    residentialLand,
  });

  const autoQleave = qleaveLevy(staticResult.costs.constructionTotal);

  const entity: LandTaxEntity = scenario.holding?.landTaxEntity ?? "company-trust";
  const landValForTax = scenario.holding?.landValueForTax ?? scenario.land.purchasePrice;
  const autoLandTax = qldLandTax(landValForTax, entity, {
    isForeignOwner: scenario.holding?.isForeignOwner ?? false,
  });

  const updateConsultantItem = (key: keyof ConsultantItems, raw: string) => {
    const v = parseOptionalNumber(raw);
    const items: ConsultantItems = { ...(scenario.consultants?.items ?? {}) };
    if (v == null) delete items[key];
    else items[key] = v;
    onChange({
      ...scenario,
      consultants: { ...(scenario.consultants ?? {}), items },
    });
  };

  return (
    <div className="space-y-6">
      {/* Land & Acquisition */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Land &amp; Acquisition (QLD Transfer Duty)</CardTitle>
          <CardDescription>
            Standard QRO transfer duty is auto-calculated from the land purchase price unless overridden.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Land Purchase Price ($)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.land.purchasePrice}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  land: { ...scenario.land, purchasePrice: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>Settlement Month</Label>
            <Input
              type="number"
              min={0}
              value={scenario.land.settlementMonth ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  land: { ...scenario.land, settlementMonth: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>Legal &amp; Due Diligence ($)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.land.legalAndDueDiligence ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  land: { ...scenario.land, legalAndDueDiligence: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>
              QLD Transfer Duty Override ($){" "}
              <span className="font-normal text-muted-foreground">Auto: {formatAud(autoDuty.totalDuty)}</span>
            </Label>
            <Input
              type="number"
              min={0}
              placeholder={`Auto (${formatAud(autoDuty.totalDuty)})`}
              value={scenario.land.transferDutyOverride ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const land = { ...scenario.land };
                if (v == null) delete land.transferDutyOverride;
                else land.transferDutyOverride = v;
                onChange({ ...scenario, land });
              }}
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2 pt-1">
            <Checkbox
              id="foreign-acquirer"
              checked={scenario.land.isForeignAcquirer ?? false}
              onCheckedChange={(checked) =>
                onChange({
                  ...scenario,
                  land: { ...scenario.land, isForeignAcquirer: checked === true },
                })
              }
            />
            <Label htmlFor="foreign-acquirer" className="font-normal">
              Foreign acquirer (adds 8% AFAD on residential land{autoDuty.afad > 0 ? ` — ${formatAud(autoDuty.afad)}` : ""})
            </Label>
          </div>
        </CardContent>
      </Card>

      {/* Construction */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Construction &amp; Contingency (ex-GST)</CardTitle>
          <CardDescription>
            Enter either a lump-sum base build cost or a rate per m² of GFA. Total construction: {formatAud(staticResult.costs.constructionTotal)}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Build Cost Mode</Label>
            <Select
              value={buildMode}
              onValueChange={(mode) => {
                const next = { ...scenario.construction };
                if (mode === "lump") {
                  next.baseCost = staticResult.costs.constructionBase;
                  delete next.ratePerM2;
                } else {
                  const gfa = next.gfaM2 ?? studyGfaM2 ?? 1000;
                  next.gfaM2 = gfa;
                  next.ratePerM2 = gfa > 0 ? Math.round(staticResult.costs.constructionBase / gfa) : 0;
                  delete next.baseCost;
                }
                onChange({ ...scenario, construction: next });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lump">Lump Sum ($)</SelectItem>
                <SelectItem value="rate">Rate per m² of GFA</SelectItem>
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
                onChange={(e) => {
                  const next = { ...scenario.construction, baseCost: parseNumber(e.target.value) };
                  delete next.ratePerM2;
                  onChange({ ...scenario, construction: next });
                }}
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
                  onChange={(e) => {
                    const next = { ...scenario.construction, ratePerM2: parseNumber(e.target.value) };
                    delete next.baseCost;
                    onChange({ ...scenario, construction: next });
                  }}
                />
              </div>
              <div>
                <Label>GFA (m²)</Label>
                <Input
                  type="number"
                  min={0}
                  placeholder={studyGfaM2 ? String(studyGfaM2) : "0"}
                  value={scenario.construction.gfaM2 ?? ""}
                  onChange={(e) => {
                    const v = parseOptionalNumber(e.target.value);
                    const next = { ...scenario.construction };
                    if (v == null) delete next.gfaM2;
                    else next.gfaM2 = v;
                    onChange({ ...scenario, construction: next });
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

          <div>
            <Label>Construction Start (month)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.construction.startMonth ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, startMonth: parseNumber(e.target.value) },
                })
              }
            />
          </div>

          <div>
            <Label>Build Duration (months)</Label>
            <Input
              type="number"
              min={1}
              value={scenario.construction.durationMonths ?? 12}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, durationMonths: parseNumber(e.target.value) },
                })
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Consultants */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Professional Consultants (ex-GST)</CardTitle>
            <CardDescription>
              Total consultants: {formatAud(staticResult.costs.consultants)}.
            </CardDescription>
          </div>
          <div className="w-48">
            <Select
              value={consultantMode}
              onValueChange={(mode) => {
                const m = mode as "pct" | "itemised";
                setConsultantMode(m);
                if (m === "pct") {
                  const next = { ...(scenario.consultants ?? {}) };
                  delete next.items;
                  next.feePctOfConstruction = next.feePctOfConstruction ?? 10;
                  onChange({ ...scenario, consultants: next });
                } else {
                  onChange({
                    ...scenario,
                    consultants: {
                      ...(scenario.consultants ?? {}),
                      items: scenario.consultants?.items ?? { architect: 0, engineers: 0, planner: 0, qs: 0 },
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
                <SelectItem value="itemised">Itemised Fees ($)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {consultantMode === "pct" ? (
            <div className="max-w-xs">
              <Label>Consultant Fees (% of base build + civil)</Label>
              <Input
                type="number"
                step="0.5"
                min={0}
                value={scenario.consultants?.feePctOfConstruction ?? 10}
                onChange={(e) => {
                  const next = {
                    ...(scenario.consultants ?? {}),
                    feePctOfConstruction: parseNumber(e.target.value),
                  };
                  delete next.items;
                  onChange({ ...scenario, consultants: next });
                }}
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["architect", "Architect ($)"],
                  ["planner", "Town Planner ($)"],
                  ["engineers", "Engineers ($)"],
                  ["qs", "Quantity Surveyor ($)"],
                  ["pm", "Project Manager ($)"],
                  ["legal", "Legal ($)"],
                  ["valuation", "Valuation ($)"],
                  ["other", "Other ($)"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label>{label}</Label>
                  <Input
                    type="number"
                    min={0}
                    value={scenario.consultants?.items?.[key] ?? ""}
                    onChange={(e) => updateConsultantItem(key, e.target.value)}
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
          <CardTitle className="text-base">Statutory Charges &amp; QLD QLeave</CardTitle>
          <CardDescription>
            QLeave (0.75% of ex-GST construction over $150k) is auto-calculated unless overridden.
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
              placeholder="Or use $/dwelling →"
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
          <div>
            <Label>Infra Rate ($/dwelling or lot)</Label>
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
        </CardContent>
      </Card>

      {/* Holding & Land Tax + Selling */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Holding Costs &amp; QLD Land Tax</CardTitle>
            <CardDescription>
              Assessed at 30 June ({staticResult.costs.landTaxEvents} event{staticResult.costs.landTaxEvents === 1 ? "" : "s"} in program · Auto annual: {formatAud(autoLandTax.totalTax)}).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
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
                  <SelectItem value="individual">Individual ($600k threshold)</SelectItem>
                  <SelectItem value="exempt">Exempt</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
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
            <div className="sm:col-span-2 flex items-center gap-2 pt-1">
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
                Foreign / absentee owner (3% QLD land tax surcharge above $350k)
              </Label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Selling &amp; Marketing Costs (ex-GST)</CardTitle>
            <CardDescription>
              Total selling costs: {formatAud(staticResult.costs.sellingTotal)}.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div>
              <Label>Agent Commission (% of GRV)</Label>
              <Input
                type="number"
                step="0.1"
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
