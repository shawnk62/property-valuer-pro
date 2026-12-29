import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  createDefaultHoldItem,
  createDefaultSellItem,
  holdItemValuation,
  sellItemGross,
  type BuildToHoldItem,
  type BuildToSellItem,
  type FeasibilityScenario,
  type GstBasis,
  type HoldDisposition,
  type RevenueItem,
} from "@/lib/feasibility";
import { formatAud, parseNumber, parseOptionalNumber } from "./formatters";

interface RevenueTabProps {
  scenario: FeasibilityScenario;
  onChange: (next: FeasibilityScenario) => void;
}

export function RevenueTab({ scenario, onChange }: RevenueTabProps) {
  const updateItem = (idx: number, nextItem: RevenueItem) => {
    const items = scenario.revenueItems.map((it, i) => (i === idx ? nextItem : it));
    onChange({ ...scenario, revenueItems: items });
  };

  const removeItem = (idx: number) => {
    onChange({
      ...scenario,
      revenueItems: scenario.revenueItems.filter((_, i) => i !== idx),
    });
  };

  const addSellItem = () => {
    const item = createDefaultSellItem(scenario.developmentType, {
      name: scenario.developmentType === "commercial" ? "Commercial Strata Unit" : "Residential Unit / Lot",
      count: 4,
      pricePerUnit: 850_000,
    });
    onChange({ ...scenario, revenueItems: [...scenario.revenueItems, item] });
  };

  const addHoldItem = () => {
    const item = createDefaultHoldItem(scenario.developmentType, {
      name: "Commercial / Retail Component",
      nlaM2: 500,
      grossRentPerM2Pa: 450,
      outgoingsPerM2Pa: 85,
      capRatePct: 6.5,
      vacancyPct: 4,
      lettingUpVacancyMonths: 3,
      leasingIncentiveMonths: 6,
      lettingFeePct: 12,
      disposition: "retain",
    });
    onChange({ ...scenario, revenueItems: [...scenario.revenueItems, item] });
  };

  const sellEntries = scenario.revenueItems
    .map((item, idx) => ({ item, idx }))
    .filter((e): e is { item: BuildToSellItem; idx: number } => e.item.kind === "build-to-sell");

  const holdEntries = scenario.revenueItems
    .map((item, idx) => ({ item, idx }))
    .filter((e): e is { item: BuildToHoldItem; idx: number } => e.item.kind === "build-to-hold");

  const commercialMarginSchemeUsed =
    scenario.developmentType === "commercial" &&
    scenario.revenueItems.some(
      (it) =>
        (it.kind === "build-to-sell" && it.gstBasis === "margin-scheme") ||
        (it.kind === "build-to-hold" && it.disposition === "sell" && it.valuationGstBasis === "margin-scheme"),
    );

  return (
    <div className="space-y-6">
      {commercialMarginSchemeUsed ? (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">GST Margin Scheme Warning (Commercial Property)</p>
            <p className="mt-0.5">
              The GST Margin Scheme (Div 75) is generally only available where the land was acquired without a full GST input tax credit
              (e.g. non-taxable supply or under the margin scheme). Most commercial/industrial acquisitions are taxable supplies and ineligible
              for the margin scheme — confirm eligibility or switch to Standard GST (1/11th) or Exempt (going concern).
            </p>
          </div>
        </div>
      ) : null}

      {/* Build-to-Sell */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Build-to-Sell Schedule</CardTitle>
            <CardDescription>
              GST-inclusive sale prices. Enter either Price / Unit or Rate ($/m²) × Area.
            </CardDescription>
          </div>
          <Button size="sm" onClick={addSellItem}>
            <Plus className="size-3.5" /> Add Sell Line
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {sellEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No build-to-sell lines in this scenario.</p>
          ) : (
            sellEntries.map(({ item, idx }) => {
              const gross = sellItemGross(item);
              const priceMode = item.pricePerUnit != null ? "unit" : "m2";
              return (
                <div key={idx} className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Build-to-Sell</Badge>
                      <span className="text-sm font-semibold tabular-nums">Gross: {formatAud(gross)}</span>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => removeItem(idx)} aria-label="Remove line">
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="sm:col-span-2">
                      <Label>Name / Product Type</Label>
                      <Input
                        value={item.name}
                        onChange={(e) => updateItem(idx, { ...item, name: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Units / Lots</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.count}
                        onChange={(e) => updateItem(idx, { ...item, count: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Area / Unit (m²)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.areaM2 ?? ""}
                        onChange={(e) => {
                          const v = parseOptionalNumber(e.target.value);
                          const next = { ...item };
                          if (v == null) delete next.areaM2;
                          else next.areaM2 = v;
                          updateItem(idx, next);
                        }}
                      />
                    </div>

                    <div>
                      <Label>Pricing Mode</Label>
                      <Select
                        value={priceMode}
                        onValueChange={(mode) => {
                          const next = { ...item };
                          if (mode === "unit") {
                            const derived =
                              item.pricePerM2 && item.areaM2 ? Math.round(item.pricePerM2 * item.areaM2) : 800_000;
                            next.pricePerUnit = derived;
                            delete next.pricePerM2;
                          } else {
                            const area = item.areaM2 || 100;
                            next.areaM2 = area;
                            next.pricePerM2 = item.pricePerUnit ? Math.round(item.pricePerUnit / area) : 8_000;
                            delete next.pricePerUnit;
                          }
                          updateItem(idx, next);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unit">Price / Unit ($)</SelectItem>
                          <SelectItem value="m2">Rate ($/m²)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {priceMode === "unit" ? (
                      <div>
                        <Label>Price / Unit ($ incl. GST)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={item.pricePerUnit ?? 0}
                          onChange={(e) => updateItem(idx, { ...item, pricePerUnit: parseNumber(e.target.value) })}
                        />
                      </div>
                    ) : (
                      <div>
                        <Label>Rate ($/m² incl. GST)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={item.pricePerM2 ?? 0}
                          onChange={(e) => updateItem(idx, { ...item, pricePerM2: parseNumber(e.target.value) })}
                        />
                      </div>
                    )}

                    <div>
                      <Label>GST Basis</Label>
                      <Select
                        value={item.gstBasis}
                        onValueChange={(v) => updateItem(idx, { ...item, gstBasis: v as GstBasis })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="margin-scheme">Margin Scheme (Div 75)</SelectItem>
                          <SelectItem value="standard">Standard (1/11th)</SelectItem>
                          <SelectItem value="exempt">Exempt / Input-taxed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Pre-sold Units</Label>
                      <Input
                        type="number"
                        min={0}
                        max={item.count}
                        value={item.presaleCount ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, presaleCount: parseNumber(e.target.value) })}
                      />
                    </div>

                    <div>
                      <Label>Sales Start (month)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.startSaleMonth ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, startSaleMonth: parseNumber(e.target.value) })}
                      />
                    </div>

                    <div>
                      <Label>Settlement (month)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.settlementMonth}
                        onChange={(e) => updateItem(idx, { ...item, settlementMonth: parseNumber(e.target.value) })}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Build-to-Hold */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Build-to-Hold / Income Capitalisation</CardTitle>
            <CardDescription>
              Capitalised value (ex-GST) = NOI ÷ Cap Rate − Letting-up Vacancy − Leasing Incentives − Letting Fee.
              Retained assets incur no sale GST, selling commission, or selling legal fees.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={addHoldItem}>
            <Plus className="size-3.5" /> Add Hold Asset
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {holdEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No build-to-hold income assets in this scenario.</p>
          ) : (
            holdEntries.map(({ item, idx }) => {
              const val = holdItemValuation(item);
              const disposition: HoldDisposition = item.disposition ?? "retain";
              return (
                <div key={idx} className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge variant={disposition === "retain" ? "secondary" : "outline"}>
                        {disposition === "retain" ? "Build-to-Hold (Retained)" : "Build-to-Hold (Sell on Completion)"}
                      </Badge>
                      <span className="text-muted-foreground tabular-nums">
                        NOI: <strong className="text-foreground">{formatAud(val.netOperatingIncome)}/yr</strong>
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        End Value (ex-GST): <strong className="text-foreground">{formatAud(val.value)}</strong>
                      </span>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => removeItem(idx)} aria-label="Remove line">
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="sm:col-span-2">
                      <Label>Asset Name</Label>
                      <Input
                        value={item.name}
                        onChange={(e) => updateItem(idx, { ...item, name: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Disposition</Label>
                      <Select
                        value={disposition}
                        onValueChange={(v) => updateItem(idx, { ...item, disposition: v as HoldDisposition })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="retain">Retain (Hold Asset)</SelectItem>
                          <SelectItem value="sell">Sell on Completion</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>GLA / NLA (m²)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.nlaM2}
                        onChange={(e) => updateItem(idx, { ...item, nlaM2: parseNumber(e.target.value) })}
                      />
                    </div>

                    <div>
                      <Label>Gross Rent ($/m² p.a.)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.grossRentPerM2Pa}
                        onChange={(e) => updateItem(idx, { ...item, grossRentPerM2Pa: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Outgoings ($/m² p.a.)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.outgoingsPerM2Pa ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, outgoingsPerM2Pa: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Cap Rate (%)</Label>
                      <Input
                        type="number"
                        step="0.25"
                        min={0.5}
                        value={item.capRatePct}
                        onChange={(e) => updateItem(idx, { ...item, capRatePct: parseNumber(e.target.value, 6.5) })}
                      />
                    </div>
                    <div>
                      <Label>Structural Vacancy (%)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={item.vacancyPct ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, vacancyPct: parseNumber(e.target.value) })}
                      />
                    </div>

                    <div>
                      <Label>Letting-Up Vacancy (months)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={item.lettingUpVacancyMonths ?? 0}
                        onChange={(e) =>
                          updateItem(idx, { ...item, lettingUpVacancyMonths: parseNumber(e.target.value) })
                        }
                      />
                    </div>
                    <div>
                      <Label>Leasing Incentives (months)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={item.leasingIncentiveMonths ?? 0}
                        onChange={(e) =>
                          updateItem(idx, { ...item, leasingIncentiveMonths: parseNumber(e.target.value) })
                        }
                      />
                    </div>
                    <div>
                      <Label>Letting Fee (% of gross rent)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={item.lettingFeePct ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, lettingFeePct: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Complete (m)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={item.completionMonth}
                          onChange={(e) =>
                            updateItem(idx, { ...item, completionMonth: parseNumber(e.target.value) })
                          }
                        />
                      </div>
                      {disposition === "sell" ? (
                        <div>
                          <Label>Sale GST</Label>
                          <Select
                            value={item.valuationGstBasis}
                            onValueChange={(v) =>
                              updateItem(idx, { ...item, valuationGstBasis: v as GstBasis })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="exempt">Exempt (GC)</SelectItem>
                              <SelectItem value="standard">Standard</SelectItem>
                              <SelectItem value="margin-scheme">Margin</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <div className="flex flex-col justify-end">
                          <span className="rounded-md border border-border bg-background px-2 py-2 text-[11px] text-muted-foreground">
                            No Sale GST
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
