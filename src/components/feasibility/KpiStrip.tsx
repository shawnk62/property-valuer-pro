import type { DcfResult, ResidualLandValueResult, StaticResult } from "@/lib/feasibility";
import { formatAud, formatPct } from "./formatters";

interface KpiStripProps {
  staticResult: StaticResult;
  dcfResult: DcfResult;
  rlvResult: ResidualLandValueResult;
}

export function KpiStrip({ staticResult, dcfResult, rlvResult }: KpiStripProps) {
  const mdc = staticResult.marginOnCostPct;
  const targetMdc = staticResult.targetMdcPct;
  const mdcTone =
    mdc == null
      ? "text-muted-foreground"
      : mdc >= targetMdc
        ? "text-emerald-700 dark:text-emerald-400"
        : mdc >= targetMdc * 0.75
          ? "text-amber-700 dark:text-amber-400"
          : "text-destructive";

  const profitTone =
    staticResult.netProfit >= 0
      ? "text-foreground"
      : "text-destructive";

  const items = [
    { label: "GRV (incl. GST)", value: formatAud(staticResult.grv) },
    { label: "Net Realisation", value: formatAud(staticResult.netRealisation) },
    { label: "TDC (Static)", value: formatAud(staticResult.tdc) },
    { label: "Net Profit", value: formatAud(staticResult.netProfit), tone: profitTone },
    {
      label: `MDC (target ${targetMdc}%)`,
      value: formatPct(mdc),
      tone: mdcTone,
    },
    { label: "Unlevered IRR", value: formatPct(dcfResult.unleveredIrrPaPct) },
    { label: "Levered IRR", value: formatPct(dcfResult.leveredIrrPaPct) },
    { label: "Static RLV", value: formatAud(rlvResult.residualLandValue) },
    { label: "Peak Debt (DCF)", value: formatAud(dcfResult.peakDebt) },
  ];

  return (
    <div className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="mx-auto grid max-w-7xl grid-cols-3 gap-2 px-4 py-2.5 sm:grid-cols-5 lg:grid-cols-9">
        {items.map((item) => (
          <div key={item.label} className="min-w-0 rounded-md border border-border/60 bg-background/70 px-2.5 py-1.5">
            <p className="truncate text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {item.label}
            </p>
            <p className={`truncate text-sm font-semibold tabular-nums ${item.tone ?? "text-foreground"}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
