import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  qldTransferDuty,
  type FeasibilityScenario,
  type StaticResult,
} from "@/lib/feasibility";
import { formatAud, parseNumber, parseOptionalNumber } from "./formatters";

interface AcquisitionTabProps {
  scenario: FeasibilityScenario;
  staticResult: StaticResult;
  onChange: (next: FeasibilityScenario) => void;
}

export function AcquisitionTab({ scenario, staticResult, onChange }: AcquisitionTabProps) {
  const residentialLand = scenario.land.residentialLandForAfad ?? scenario.developmentType !== "commercial";
  const autoDuty = qldTransferDuty(scenario.land.purchasePrice, {
    isForeignAcquirer: scenario.land.isForeignAcquirer ?? false,
    residentialLand,
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Land &amp; Acquisition (QLD Transfer Duty)</CardTitle>
          <CardDescription>
            Standard QLD transfer duty (QRO rates) is auto-calculated from land purchase price unless overridden.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label htmlFor="acq-price">Land Purchase Price ($)</Label>
            <Input
              id="acq-price"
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
            <Label htmlFor="acq-settle">Settlement Month</Label>
            <Input
              id="acq-settle"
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
            <Label htmlFor="acq-legal">Legal &amp; Due Diligence ($)</Label>
            <Input
              id="acq-legal"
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
            <Label htmlFor="acq-duty">
              Transfer Duty Override ($){" "}
              <span className="font-normal text-muted-foreground">Auto: {formatAud(autoDuty.totalDuty)}</span>
            </Label>
            <Input
              id="acq-duty"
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

          <div className="sm:col-span-2">
            <Label htmlFor="acq-margin-land">
              Original Land Cost for GST Margin Scheme ($){" "}
              <span className="font-normal text-muted-foreground">Blank = Purchase Price</span>
            </Label>
            <Input
              id="acq-margin-land"
              type="number"
              min={0}
              placeholder={`Default (${formatAud(scenario.land.purchasePrice)})`}
              value={scenario.land.originalLandCostForMarginScheme ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const land = { ...scenario.land };
                if (v == null) delete land.originalLandCostForMarginScheme;
                else land.originalLandCostForMarginScheme = v;
                onChange({ ...scenario, land });
              }}
            />
          </div>

          <div className="sm:col-span-2 flex flex-col justify-center gap-2 pt-2">
            <div className="flex items-center gap-2">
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
                Foreign acquirer (adds 8% AFAD on residential land — QRO)
              </Label>
            </div>
            {scenario.land.isForeignAcquirer ? (
              <div className="flex items-center gap-2 pl-6">
                <Checkbox
                  id="afad-res-land"
                  checked={residentialLand}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...scenario,
                      land: { ...scenario.land, residentialLandForAfad: checked === true },
                    })
                  }
                />
                <Label htmlFor="afad-res-land" className="font-normal text-xs text-muted-foreground">
                  Land is residential land for AFAD purposes (AFAD: {formatAud(autoDuty.afad)})
                </Label>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Acquisition Summary */}
      <Card>
        <CardContent className="grid gap-4 py-4 sm:grid-cols-4 tabular-nums text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Land Purchase Price</p>
            <p className="font-semibold">{formatAud(staticResult.costs.landPrice)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">QLD Transfer Duty{autoDuty.afad > 0 ? " (incl. AFAD)" : ""}</p>
            <p className="font-semibold">{formatAud(staticResult.costs.transferDuty)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Legal &amp; Due Diligence</p>
            <p className="font-semibold">{formatAud(staticResult.costs.landLegal)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total Acquisition Cost</p>
            <p className="font-semibold">{formatAud(staticResult.costs.landTotal)}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
