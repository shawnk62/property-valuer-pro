import { Plus, Trash2 } from "lucide-react";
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
  type DevelopmentType,
  type FeasibilityScenario,
  type GstBasis,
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
      leasingIncentiveMonths: 6,
      lettingFeePct: 12,
    });
    onChange({ ...scenario, revenueItems: [...scenario.revenueItems, item] });
  };

  const sellEntries = scenario.revenueItems
    .map((item, idx) => ({ item, idx }))
    .filter((e): e is { item: BuildToSellItem; idx: number } => e.item.kind === "build-to-sell");

  const holdEntries = scenario.revenueItems
    .map((item, idx) => ({ item, idx }))
    .filter((e): e is { item: BuildToHoldItem; idx: number } => e.item.kind === "build-to-hold");

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Development Type &amp; Revenue Streams</CardTitle>
            <CardDescription>
              Combine build-to-sell stock (lots, townhouses, apartments, strata) and build-to-hold income assets in any scenario.
            </CardDescription>
          </div>
          <div className="w-full sm:w-56">
            <Select
              value={scenario.developmentType}
              onValueChange={(v) => onChange({ ...scenario, developmentType: v as DevelopmentType })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="residential">Residential</SelectItem>
                <SelectItem value="commercial">Commercial / Industrial</SelectItem>
                <SelectItem value="mixed-use">Mixed-Use</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
      </Card>

      {/* Build-to-Sell */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Build-to-Sell Schedule</CardTitle>
            <CardDescription>
              Prices are GST-inclusive where GST applies. Residential defaults to ATO GST Margin Scheme; commercial to Standard (1/11th).
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={addSellItem}>
            <Plus className="size-4" />
            Add Sell Line
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {sellEntries.length === 0 ? (
            <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              No build-to-sell revenue lines yet. Click &ldquo;Add Sell Line&rdquo; to add lots, dwellings or strata units.
            </p>
          ) : (
            sellEntries.map(({ item, idx }) => {
              const gross = sellItemGross(item);
              const priceMode = item.pricePerUnit != null ? "unit" : "m2";
              return (
                <div key={idx} className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">Build-to-Sell</Badge>
                      <span className="text-sm font-semibold tabular-nums">Gross: {formatAud(gross)}</span>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => removeItem(idx)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <Label>Line Name</Label>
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
                      <Label>Area per Unit (m²)</Label>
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
                      <Label>GST Basis</Label>
                      <Select
                        value={item.gstBasis}
                        onValueChange={(v) => updateItem(idx, { ...item, gstBasis: v as GstBasis })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="margin-scheme">GST Margin Scheme</SelectItem>
                          <SelectItem value="standard">Standard GST (1/11th)</SelectItem>
                          <SelectItem value="exempt">GST-Exempt / Going Concern</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Pricing Mode</Label>
                      <Select
                        value={priceMode}
                        onValueChange={(mode) => {
                          const next = { ...item };
                          if (mode === "unit") {
                            next.pricePerUnit =
                              item.pricePerUnit ??
                              Math.round((item.pricePerM2 ?? 0) * (item.areaM2 ?? 0));
                            delete next.pricePerM2;
                          } else {
                            next.pricePerM2 =
                              item.pricePerM2 ??
                              (item.areaM2 && item.areaM2 > 0
                                ? Math.round((item.pricePerUnit ?? 0) / item.areaM2)
                                : 0);
                            delete next.pricePerUnit;
                          }
                          updateItem(idx, next);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unit">$ per Unit</SelectItem>
                          <SelectItem value="m2">$ per m²</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>{priceMode === "unit" ? "Price / Unit ($)" : "Price / m² ($)"}</Label>
                      <Input
                        type="number"
                        min={0}
                        value={priceMode === "unit" ? (item.pricePerUnit ?? 0) : (item.pricePerM2 ?? 0)}
                        onChange={(e) => {
                          const n = parseNumber(e.target.value);
                          if (priceMode === "unit") {
                            const next = { ...item, pricePerUnit: n };
                            delete next.pricePerM2;
                            updateItem(idx, next);
                          } else {
                            const next = { ...item, pricePerM2: n };
                            delete next.pricePerUnit;
                            updateItem(idx, next);
                          }
                        }}
                      />
                    </div>

                    <div>
                      <Label>Pre-sale Count</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.presaleCount ?? ""}
                        onChange={(e) => {
                          const v = parseOptionalNumber(e.target.value);
                          const next = { ...item };
                          if (v == null) delete next.presaleCount;
                          else next.presaleCount = v;
                          updateItem(idx, next);
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Sale Start (m)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={item.startSaleMonth ?? 0}
                          onChange={(e) =>
                            updateItem(idx, { ...item, startSaleMonth: parseNumber(e.target.value) })
                          }
                        />
                      </div>
                      <div>
                        <Label>Settle (m)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={item.settlementMonth}
                          onChange={(e) =>
                            updateItem(idx, { ...item, settlementMonth: parseNumber(e.target.value) })
                          }
                        />
                      </div>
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
              Capitalises Net Operating Income (gross rent less vacancy &amp; outgoings) at the adopted cap rate, deducting leasing incentives and letting fees.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={addHoldItem}>
            <Plus className="size-4" />
            Add Hold Asset
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {holdEntries.length === 0 ? (
            <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              No build-to-hold assets. Click &ldquo;Add Hold Asset&rdquo; for commercial, industrial or retail income components.
            </p>
          ) : (
            holdEntries.map(({ item, idx }) => {
              const val = holdItemValuation(item);
              return (
                <div key={idx} className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">Build-to-Hold</Badge>
                      <span className="text-xs text-muted-foreground">
                        NOI: <strong className="text-foreground">{formatAud(val.netOperatingIncome)}/yr</strong>
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        Capitalised Value: {formatAud(val.value)}
                      </span>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => removeItem(idx)}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="lg:col-span-2">
                      <Label>Asset Name</Label>
                      <Input
                        value={item.name}
                        onChange={(e) => updateItem(idx, { ...item, name: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>NLA (m²)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.nlaM2}
                        onChange={(e) => updateItem(idx, { ...item, nlaM2: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Gross Rent ($/m²/yr)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.grossRentPerM2Pa}
                        onChange={(e) =>
                          updateItem(idx, { ...item, grossRentPerM2Pa: parseNumber(e.target.value) })
                        }
                      />
                    </div>
                    <div>
                      <Label>Outgoings ($/m²/yr)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.outgoingsPerM2Pa ?? 0}
                        onChange={(e) =>
                          updateItem(idx, { ...item, outgoingsPerM2Pa: parseNumber(e.target.value) })
                        }
                      />
                    </div>

                    <div>
                      <Label>Cap Rate (%)</Label>
                      <Input
                        type="number"
                        step="0.05"
                        min={0.1}
                        value={item.capRatePct}
                        onChange={(e) => updateItem(idx, { ...item, capRatePct: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Vacancy (%)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={item.vacancyPct ?? 0}
                        onChange={(e) => updateItem(idx, { ...item, vacancyPct: parseNumber(e.target.value) })}
                      />
                    </div>
                    <div>
                      <Label>Incentive (months)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.leasingIncentiveMonths ?? 0}
                        onChange={(e) =>
                          updateItem(idx, { ...item, leasingIncentiveMonths: parseNumber(e.target.value) })
                        }
                      />
                    </div>
                    <div>
                      <Label>Letting Fee (%)</Label>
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
                      <div>
                        <Label>GST</Label>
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
                            <SelectItem value="exempt">Exempt</SelectItem>
                            <SelectItem value="standard">Standard</SelectItem>
                            <SelectItem value="margin-scheme">Margin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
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
