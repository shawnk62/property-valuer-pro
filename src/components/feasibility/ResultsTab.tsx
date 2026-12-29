import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  breakEven,
  compareScenarios,
  oneWaySensitivity,
  solveDcfResidualLandValue,
  twoWaySensitivity,
  type DcfResult,
  type FeasibilityScenario,
  type ResidualLandValueResult,
  type ResolvedContext,
  type SensitivityMetric,
  type SensitivityPoint,
  type StaticResult,
} from "@/lib/feasibility";
import { formatAud, formatPct } from "./formatters";

interface ResultsTabProps {
  scenario: FeasibilityScenario;
  allScenarios: FeasibilityScenario[];
  ctx: ResolvedContext;
  staticResult: StaticResult;
  dcfResult: DcfResult;
  rlvResult: ResidualLandValueResult;
}

export function ResultsTab({
  scenario,
  allScenarios,
  ctx,
  staticResult,
  dcfResult,
  rlvResult,
}: ResultsTabProps) {
  const [matrixMetric, setMatrixMetric] = useState<SensitivityMetric>("mdcPct");

  const dcfRlv = useMemo(() => solveDcfResidualLandValue(scenario, ctx), [scenario, ctx]);
  const oneWay = useMemo(() => oneWaySensitivity(scenario, ctx), [scenario, ctx]);
  const matrix = useMemo(() => twoWaySensitivity(scenario, ctx), [scenario, ctx]);
  const be = useMemo(() => breakEven(scenario, ctx), [scenario, ctx]);
  const comparison = useMemo(
    () => (allScenarios.length >= 2 ? compareScenarios(allScenarios, ctx) : []),
    [allScenarios, ctx],
  );

  const targetMdc = staticResult.targetMdcPct;
  const targetIrr = scenario.hurdles?.targetIrrPaPct ?? 18;
  const meetsTargetIrr =
    dcfResult.leveredIrrPaPct != null && dcfResult.leveredIrrPaPct >= targetIrr - 1e-9;

  const cellClass = (mdc: number | null, irr: number | null) => {
    if (matrixMetric === "leveredIrrPaPct") {
      if (irr == null) return "bg-muted/30 text-muted-foreground";
      if (irr >= targetIrr) return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
      if (irr >= targetIrr * 0.75) return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
      return "bg-destructive/15 text-destructive";
    }
    if (mdc == null) return "bg-muted/30 text-muted-foreground";
    if (mdc >= targetMdc) return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300";
    if (mdc >= targetMdc * 0.75) return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
    return "bg-destructive/15 text-destructive";
  };

  const tdcRows = [
    { label: "Land Purchase Price", value: staticResult.costs.landPrice },
    { label: "QLD Transfer Duty (incl. AFAD if applicable)", value: staticResult.costs.transferDuty },
    { label: "Land Legal & Due Diligence", value: staticResult.costs.landLegal },
    { label: "Construction (Base + Siteworks)", value: staticResult.costs.constructionBase + staticResult.costs.siteworksAndCivil },
    { label: "Construction Contingency", value: staticResult.costs.contingency },
    { label: "Professional Consultants", value: staticResult.costs.consultants },
    { label: "Council DA/BA & Infrastructure Charges", value: staticResult.costs.councilDaBaFees + staticResult.costs.infrastructureCharges },
    { label: "QLD QLeave Levy (0.575%)", value: staticResult.costs.qleave },
    { label: "Holding Costs (Rates, Water, Insurance, Security)", value: staticResult.costs.holdingRatesAndOther },
    { label: `QLD Land Tax (${staticResult.costs.landTaxEvents} assessment${staticResult.costs.landTaxEvents === 1 ? "" : "s"})`, value: staticResult.costs.landTaxTotal },
    { label: "Selling & Marketing Costs", value: staticResult.costs.sellingTotal },
    { label: "Finance Costs (Static Estimate)", value: staticResult.finance.financeTotal },
  ];

  // Totals for Monthly Cash Flow Schedule
  const cfTotals = useMemo(() => {
    return dcfResult.months.reduce(
      (acc, m) => {
        acc.land += m.land;
        acc.construction += m.construction;
        acc.consultantsAndStat += m.consultants + m.statutory;
        acc.holdingAndSelling += m.holding + m.selling;
        acc.gstCostNet += m.gstCreditsReceived - m.gstPaidOnCosts;
        acc.gstSales += m.gstOnRevenue;
        acc.netRevenue += m.netRevenue;
        acc.projectCashFlow += m.projectCashFlow;
        acc.equityCashFlow += m.equityCashFlow;
        acc.interestAndFees += m.interestAccrued + m.lineFeeAccrued + m.financeFees;
        return acc;
      },
      {
        land: 0,
        construction: 0,
        consultantsAndStat: 0,
        holdingAndSelling: 0,
        gstCostNet: 0,
        gstSales: 0,
        netRevenue: 0,
        projectCashFlow: 0,
        equityCashFlow: 0,
        interestAndFees: 0,
      },
    );
  }, [dcfResult.months]);

  const oneWayTables: [string, SensitivityPoint[]][] = [
    ["GRV Sensitivity", oneWay.grv],
    ["Construction Cost Sensitivity", oneWay.constructionCost],
    ["Interest Rate Sensitivity", oneWay.interestRate],
    ["Program Delay Sensitivity", oneWay.programDelay],
    ...(oneWay.capRate.length > 0 ? [["Cap Rate Sensitivity (Build-to-Hold)", oneWay.capRate] as [string, SensitivityPoint[]]] : []),
  ];

  return (
    <div className="space-y-6">
      {/* Facility Limit / Equity Shortfall Warning */}
      {dcfResult.facilityLimitBreached || dcfResult.equityShortfall > 0 ? (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-semibold">Senior Debt Facility Cap Reached</p>
            {dcfResult.facilityLimitBreached ? (
              <p>
                Capitalised interest and undrawn commitment fees reached the senior debt facility limit
                ({formatAud(dcfResult.facilityLimit)}). Excess interest/fees were capped at the facility limit and funded by equity.
              </p>
            ) : null}
            {dcfResult.equityShortfall > 0 ? (
              <p>
                Additional equity shortfall of <strong>{formatAud(dcfResult.equityShortfall)}</strong> is required above the committed equity contribution.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Static vs Monthly DCF Summary & TDC Breakdown */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Static vs Monthly DCF Summary</CardTitle>
            <CardDescription>
              Side-by-side comparison of static snapshot vs monthly compounding cash flow.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Metric</TableHead>
                  <TableHead className="text-right">Static</TableHead>
                  <TableHead className="text-right">Monthly DCF</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                <TableRow>
                  <TableCell>Gross Realisation Value (GRV)</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.grv)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.revenue.grv)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>GST Payable on Sales</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.gst)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.revenue.gst)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Net GRV (ex-GST)</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.revenue.netGrv)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.revenue.netGrv)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Net Realisation (ex-GST, net of selling)</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.netRealisation)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.revenue.netGrv - dcfResult.costs.sellingTotal)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Total Development Cost (TDC)</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.tdc)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.tdc)}</TableCell>
                </TableRow>
                <TableRow className="font-semibold">
                  <TableCell>Net Development Profit</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.netProfit)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.netProfit)}</TableCell>
                </TableRow>
                <TableRow className="font-semibold">
                  <TableCell>
                    Margin on Cost (MDC % · Target {targetMdc}%)
                  </TableCell>
                  <TableCell className="text-right">
                    <span>{formatPct(staticResult.marginOnCostPct)}</span>
                    <Badge
                      variant={staticResult.meetsTargetMdc ? "secondary" : "destructive"}
                      className="ml-1.5 text-[10px]"
                    >
                      {staticResult.meetsTargetMdc ? "Pass" : "Below"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">{formatPct(dcfResult.marginOnCostPct)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Unlevered Project IRR (% p.a.)</TableCell>
                  <TableCell className="text-right text-muted-foreground">—</TableCell>
                  <TableCell className="text-right">{formatPct(dcfResult.unleveredIrrPaPct)}</TableCell>
                </TableRow>
                <TableRow className="font-semibold">
                  <TableCell>
                    Levered Equity IRR (% p.a. · Target {targetIrr}%)
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">—</TableCell>
                  <TableCell className="text-right">
                    <span>{formatPct(dcfResult.leveredIrrPaPct)}</span>
                    {dcfResult.leveredIrrPaPct != null ? (
                      <Badge
                        variant={meetsTargetIrr ? "secondary" : "destructive"}
                        className="ml-1.5 text-[10px]"
                      >
                        {meetsTargetIrr ? "Pass" : "Below"}
                      </Badge>
                    ) : null}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Unlevered NPV (@ {dcfResult.discountRatePaPct}%)</TableCell>
                  <TableCell className="text-right text-muted-foreground">—</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.npv)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Peak Senior Debt</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.peakDebt)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.peakDebt)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Equity Required / Peak Equity</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.equityUsed)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfResult.peakEquity)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Peak LVR (Net GRV) / Peak LTC (TDC ex-fin)</TableCell>
                  <TableCell className="text-right">
                    {formatPct(staticResult.lvrPct, 1)} / {formatPct(staticResult.ltcPct, 1)}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatPct(dcfResult.peakLvrPct, 1)} / {formatPct(dcfResult.peakLtcPct, 1)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Pre-sale Debt Cover (ex-GST)</TableCell>
                  <TableCell className="text-right">{formatPct(staticResult.presaleDebtCoverPct, 1)}</TableCell>
                  <TableCell className="text-right">{formatPct(dcfResult.presaleDebtCoverPct, 1)}</TableCell>
                </TableRow>
                <TableRow className="font-semibold">
                  <TableCell>Residual Land Value (RLV)</TableCell>
                  <TableCell className="text-right">{formatAud(rlvResult.residualLandValue)}</TableCell>
                  <TableCell className="text-right">{formatAud(dcfRlv.residualLandValue)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Total Development Cost (TDC) Breakdown</CardTitle>
            <CardDescription>
              All costs ex-GST. Residual land rate: {rlvResult.landRatePerSiteM2 ? `${formatAud(rlvResult.landRatePerSiteM2)}/m² site` : "—"}
              {rlvResult.landRatePerUnit ? ` · ${formatAud(rlvResult.landRatePerUnit)}/unit` : ""}.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cost Item</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">% TDC</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {tdcRows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell>{row.label}</TableCell>
                    <TableCell className="text-right">{formatAud(row.value)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {staticResult.tdc > 0 ? formatPct((row.value / staticResult.tdc) * 100, 1) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-semibold">
                  <TableCell>Total Development Cost (Static)</TableCell>
                  <TableCell className="text-right">{formatAud(staticResult.tdc)}</TableCell>
                  <TableCell className="text-right">100.0%</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Break-Even Callouts */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Break-Even Sales Drop (Profit = $0)
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {be.grvDropPct != null ? `-${be.grvDropPct.toFixed(2)}%` : "Unprofitable at base"}
              </p>
            </div>
            <Badge variant={be.grvDropPct != null && be.grvDropPct >= 10 ? "secondary" : "destructive"}>
              GRV Cushion
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Break-Even Build Cost Rise (Profit = $0)
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {be.constructionRisePct != null ? `+${be.constructionRisePct.toFixed(2)}%` : "Unprofitable at base"}
              </p>
            </div>
            <Badge variant={be.constructionRisePct != null && be.constructionRisePct >= 15 ? "secondary" : "destructive"}>
              Cost Cushion
            </Badge>
          </CardContent>
        </Card>
      </div>

      {/* Two-Way Sensitivity Matrix */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Two-Way Sensitivity Matrix (GRV × Construction Cost)</CardTitle>
            <CardDescription>
              {matrixMetric === "leveredIrrPaPct"
                ? `Colour-coded against target Equity IRR (${targetIrr}%): green ≥ target, amber ≥ ${(targetIrr * 0.75).toFixed(1)}%, red below.`
                : `Colour-coded against target MDC (${targetMdc}%): green ≥ target, amber ≥ ${(targetMdc * 0.75).toFixed(1)}%, red below.`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["mdcPct", "MDC %"],
                ["profit", "Profit $"],
                ["rlv", "RLV $"],
                ["leveredIrrPaPct", "Lev. IRR %"],
                ["npv", "DCF NPV $"],
              ] as const
            ).map(([k, label]) => (
              <Button
                key={k}
                size="sm"
                variant={matrixMetric === k ? "default" : "outline"}
                onClick={() => setMatrixMetric(k)}
              >
                {label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>GRV / Build Cost</TableHead>
                {matrix.constructionChangesPct.map((c) => (
                  <TableHead key={c} className="text-right">
                    {c > 0 ? `+${c}%` : `${c}%`}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {matrix.rows.map((row, ri) => {
                const g = matrix.grvChangesPct[ri] ?? 0;
                return (
                  <TableRow key={g}>
                    <TableCell className="font-medium">
                      GRV {g > 0 ? `+${g}%` : `${g}%`}
                    </TableCell>
                    {row.map((cell) => {
                      const val =
                        matrixMetric === "mdcPct"
                          ? formatPct(cell.mdcPct)
                          : matrixMetric === "profit"
                            ? formatAud(cell.profit)
                            : matrixMetric === "rlv"
                              ? formatAud(cell.rlv)
                              : matrixMetric === "leveredIrrPaPct"
                                ? formatPct(cell.leveredIrrPaPct)
                                : formatAud(cell.npv);
                      const isBase = cell.grvChangePct === 0 && cell.constructionChangePct === 0;
                      return (
                        <TableCell
                          key={cell.constructionChangePct}
                          className={`text-right ${cellClass(cell.mdcPct, cell.leveredIrrPaPct)} ${isBase ? "ring-2 ring-inset ring-foreground/40 font-semibold" : ""}`}
                        >
                          {val}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* One-Way Sensitivities (Static + DCF + Cap Rate) */}
      <div className="grid gap-4 md:grid-cols-2">
        {oneWayTables.map(([title, points]) => (
          <Card key={title}>
            <CardHeader className="py-3">
              <CardTitle className="text-sm">{title}</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Case</TableHead>
                    <TableHead className="text-right">MDC %</TableHead>
                    <TableHead className="text-right">Profit</TableHead>
                    <TableHead className="text-right">RLV</TableHead>
                    <TableHead className="text-right">Lev. IRR</TableHead>
                    <TableHead className="text-right">DCF NPV</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums text-xs">
                  {points.map((pt) => (
                    <TableRow key={pt.label} className={pt.change === 0 ? "bg-muted/40 font-medium" : ""}>
                      <TableCell>{pt.label}</TableCell>
                      <TableCell className="text-right">{formatPct(pt.mdcPct)}</TableCell>
                      <TableCell className="text-right">{formatAud(pt.profit)}</TableCell>
                      <TableCell className="text-right">{formatAud(pt.rlv)}</TableCell>
                      <TableCell className="text-right">{formatPct(pt.leveredIrrPaPct, 1)}</TableCell>
                      <TableCell className="text-right">{formatAud(pt.npv)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Multi-Scenario Comparison */}
      {comparison.length >= 2 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Scenario Comparison</CardTitle>
            <CardDescription>Side-by-side comparison across all scenarios in this study.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Scenario</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">GRV</TableHead>
                  <TableHead className="text-right">Profit (Static)</TableHead>
                  <TableHead className="text-right">MDC %</TableHead>
                  <TableHead className="text-right">RLV</TableHead>
                  <TableHead className="text-right">Unlev. IRR</TableHead>
                  <TableHead className="text-right">Lev. IRR</TableHead>
                  <TableHead className="text-right">Peak Debt</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {comparison.map((row) => (
                  <TableRow key={row.id} className={row.id === scenario.id ? "bg-muted/40 font-medium" : ""}>
                    <TableCell>{row.name}</TableCell>
                    <TableCell className="capitalize">{row.developmentType}</TableCell>
                    <TableCell className="text-right">{formatAud(row.grv)}</TableCell>
                    <TableCell className="text-right">{formatAud(row.netProfit)}</TableCell>
                    <TableCell className="text-right">{formatPct(row.marginOnCostPct)}</TableCell>
                    <TableCell className="text-right">{formatAud(row.residualLandValue)}</TableCell>
                    <TableCell className="text-right">{formatPct(row.unleveredIrrPaPct)}</TableCell>
                    <TableCell className="text-right">{formatPct(row.leveredIrrPaPct)}</TableCell>
                    <TableCell className="text-right">{formatAud(row.peakDebt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {/* Monthly Cash Flow Schedule */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Monthly Cash Flow Schedule (DCF)</CardTitle>
          <CardDescription>
            Month 0 to Month {dcfResult.totalMonths}. Total interest: {formatAud(dcfResult.totalInterest)} · Undrawn Commitment / Line Fees: {formatAud(dcfResult.totalLineFees)}
            {dcfResult.equityShortfall > 0 ? ` · Equity shortfall: ${formatAud(dcfResult.equityShortfall)}` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Land</TableHead>
                <TableHead className="text-right">Construction</TableHead>
                <TableHead className="text-right">Consultants &amp; Statutory</TableHead>
                <TableHead className="text-right">Holding &amp; Selling</TableHead>
                <TableHead className="text-right">GST (Costs/ITC)</TableHead>
                <TableHead className="text-right">GST (Sales)</TableHead>
                <TableHead className="text-right">Net Revenue</TableHead>
                <TableHead className="text-right">Project CF</TableHead>
                <TableHead className="text-right">Equity CF</TableHead>
                <TableHead className="text-right">Interest &amp; Fees</TableHead>
                <TableHead className="text-right">Debt Bal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums text-xs">
              {dcfResult.months.map((m) => {
                const gstCostNet = m.gstCreditsReceived - m.gstPaidOnCosts;
                return (
                  <TableRow key={m.month}>
                    <TableCell className="font-medium">M{m.month}</TableCell>
                    <TableCell className="text-right">{m.land ? formatAud(-m.land) : "—"}</TableCell>
                    <TableCell className="text-right">{m.construction ? formatAud(-m.construction) : "—"}</TableCell>
                    <TableCell className="text-right">
                      {m.consultants + m.statutory ? formatAud(-(m.consultants + m.statutory)) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.holding + m.selling ? formatAud(-(m.holding + m.selling)) : "—"}
                    </TableCell>
                    <TableCell className="text-right">{gstCostNet ? formatAud(gstCostNet) : "—"}</TableCell>
                    <TableCell className="text-right">{m.gstOnRevenue ? formatAud(-m.gstOnRevenue) : "—"}</TableCell>
                    <TableCell className="text-right">{m.netRevenue ? formatAud(m.netRevenue) : "—"}</TableCell>
                    <TableCell className={`text-right ${m.projectCashFlow < 0 ? "text-muted-foreground" : "font-medium text-emerald-700 dark:text-emerald-400"}`}>
                      {formatAud(m.projectCashFlow)}
                    </TableCell>
                    <TableCell className="text-right">{formatAud(m.equityCashFlow)}</TableCell>
                    <TableCell className="text-right">
                      {m.interestAccrued + m.lineFeeAccrued + m.financeFees
                        ? formatAud(m.interestAccrued + m.lineFeeAccrued + m.financeFees)
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">{formatAud(m.debtBalance)}</TableCell>
                  </TableRow>
                );
              })}
              <TableRow className="border-t-2 border-border bg-muted/50 font-semibold">
                <TableCell>Totals</TableCell>
                <TableCell className="text-right">{formatAud(-cfTotals.land)}</TableCell>
                <TableCell className="text-right">{formatAud(-cfTotals.construction)}</TableCell>
                <TableCell className="text-right">{formatAud(-cfTotals.consultantsAndStat)}</TableCell>
                <TableCell className="text-right">{formatAud(-cfTotals.holdingAndSelling)}</TableCell>
                <TableCell className="text-right">{formatAud(cfTotals.gstCostNet)}</TableCell>
                <TableCell className="text-right">{formatAud(-cfTotals.gstSales)}</TableCell>
                <TableCell className="text-right">{formatAud(cfTotals.netRevenue)}</TableCell>
                <TableCell className="text-right">{formatAud(cfTotals.projectCashFlow)}</TableCell>
                <TableCell className="text-right">{formatAud(cfTotals.equityCashFlow)}</TableCell>
                <TableCell className="text-right">{formatAud(cfTotals.interestAndFees)}</TableCell>
                <TableCell className="text-right">Peak: {formatAud(dcfResult.peakDebt)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
