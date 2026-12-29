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
import type { DcfResult, DrawdownCurve, FeasibilityScenario } from "@/lib/feasibility";
import { formatAud, parseNumber, parseOptionalNumber } from "./formatters";

interface FundingTabProps {
  scenario: FeasibilityScenario;
  dcfResult: DcfResult;
  onChange: (next: FeasibilityScenario) => void;
}

const CALENDAR_MONTHS = [
  { value: "1", label: "1 — January" },
  { value: "2", label: "2 — February" },
  { value: "3", label: "3 — March" },
  { value: "4", label: "4 — April" },
  { value: "5", label: "5 — May" },
  { value: "6", label: "6 — June" },
  { value: "7", label: "7 — July (FY Start)" },
  { value: "8", label: "8 — August" },
  { value: "9", label: "9 — September" },
  { value: "10", label: "10 — October" },
  { value: "11", label: "11 — November" },
  { value: "12", label: "12 — December" },
];

export function FundingTab({ scenario, dcfResult, onChange }: FundingTabProps) {
  const f = scenario.funding ?? {};
  const h = scenario.hurdles ?? {};
  const p = scenario.program ?? {};

  return (
    <div className="space-y-6">
      {/* Unified Development Program & Timeline */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Unified Development Program &amp; Timeline</CardTitle>
          <CardDescription>
            Controls project calendar dates (30 June QLD land tax assessments), construction timing, drawdown curve, escalation and GST BAS lag.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Project Start Calendar Month</Label>
            <Select
              value={String(p.startCalendarMonth ?? 7)}
              onValueChange={(v) =>
                onChange({
                  ...scenario,
                  program: { ...p, startCalendarMonth: parseNumber(v, 7) },
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CALENDAR_MONTHS.map((cm) => (
                  <SelectItem key={cm.value} value={cm.value}>
                    {cm.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Land Settlement (month)</Label>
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
            <Label>Construction Start (month)</Label>
            <Input
              type="number"
              min={0}
              value={scenario.construction.startMonth ?? 3}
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
              min={0}
              value={scenario.construction.durationMonths ?? 12}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, durationMonths: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>Total Program Months</Label>
            <Input
              type="number"
              min={1}
              placeholder={`Auto (${dcfResult.totalMonths}m)`}
              value={p.totalMonths ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...p };
                if (v == null) delete next.totalMonths;
                else next.totalMonths = v;
                onChange({ ...scenario, program: next });
              }}
            />
          </div>
          <div>
            <Label>Construction Drawdown Curve</Label>
            <Select
              value={scenario.construction.drawdownCurve ?? "s-curve"}
              onValueChange={(v) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, drawdownCurve: v as DrawdownCurve },
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="s-curve">S-Curve (standard)</SelectItem>
                <SelectItem value="linear">Linear</SelectItem>
                <SelectItem value="front-loaded">Front-Loaded</SelectItem>
                <SelectItem value="back-loaded">Back-Loaded</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Build Cost Escalation (% p.a., DCF)</Label>
            <Input
              type="number"
              step="0.5"
              value={scenario.construction.escalationPctPa ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  construction: { ...scenario.construction, escalationPctPa: parseNumber(e.target.value) },
                })
              }
            />
          </div>
          <div>
            <Label>GST BAS Lag (months, DCF)</Label>
            <Input
              type="number"
              min={0}
              max={6}
              value={p.gstCashFlowLagMonths ?? 0}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  program: { ...p, gstCashFlowLagMonths: parseNumber(e.target.value) },
                })
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Capital Stack & Senior Debt Facility */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Capital Stack &amp; Senior Debt Facility</CardTitle>
          <CardDescription>
            Equity-first waterfall, then Senior Debt up to the lesser of Max LVR (% of Net GRV ex-GST) and Max LTC (% of TDC ex-finance).
            {dcfResult.facilityLimit != null
              ? ` Current facility limit: ${formatAud(dcfResult.facilityLimit)} · Required equity: ${formatAud(dcfResult.committedEquity)}.`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Max LVR (% of Net GRV ex-GST)</Label>
            <Input
              type="number"
              step="1"
              min={0}
              max={100}
              value={f.seniorDebtMaxLvrPct ?? ""}
              placeholder="e.g. 65"
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...f };
                if (v == null) delete next.seniorDebtMaxLvrPct;
                else next.seniorDebtMaxLvrPct = v;
                onChange({ ...scenario, funding: next });
              }}
            />
          </div>
          <div>
            <Label>Max LTC (% of TDC ex-finance)</Label>
            <Input
              type="number"
              step="1"
              min={0}
              max={100}
              value={f.seniorDebtMaxLtcPct ?? ""}
              placeholder="e.g. 75"
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...f };
                if (v == null) delete next.seniorDebtMaxLtcPct;
                else next.seniorDebtMaxLtcPct = v;
                onChange({ ...scenario, funding: next });
              }}
            />
          </div>
          <div>
            <Label>Interest Rate (% p.a.)</Label>
            <Input
              type="number"
              step="0.25"
              min={0}
              value={f.interestRatePa ?? 8}
              onChange={(e) =>
                onChange({ ...scenario, funding: { ...f, interestRatePa: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Undrawn Commitment / Line Fee (% p.a.)</Label>
            <Input
              type="number"
              step="0.1"
              min={0}
              value={f.lineFeePctPa ?? 0}
              onChange={(e) =>
                onChange({ ...scenario, funding: { ...f, lineFeePctPa: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Establishment Fee (%)</Label>
            <Input
              type="number"
              step="0.1"
              min={0}
              value={f.establishmentFeePct ?? 0}
              onChange={(e) =>
                onChange({ ...scenario, funding: { ...f, establishmentFeePct: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Valuation &amp; QS Lender Fees ($)</Label>
            <Input
              type="number"
              min={0}
              value={f.valuationAndQsFees ?? 0}
              onChange={(e) =>
                onChange({ ...scenario, funding: { ...f, valuationAndQsFees: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Equity Contribution ($)</Label>
            <Input
              type="number"
              min={0}
              placeholder={`Auto-calculated (${formatAud(dcfResult.committedEquity)})`}
              value={f.equityContribution ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...f };
                if (v == null) delete next.equityContribution;
                else next.equityContribution = v;
                onChange({ ...scenario, funding: next });
              }}
            />
          </div>
          <div>
            <Label>Pre-sale Debt Cover Target (% ex-GST)</Label>
            <Input
              type="number"
              step="5"
              min={0}
              placeholder="e.g. 100"
              value={f.presaleDebtCoverTargetPct ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...f };
                if (v == null) delete next.presaleDebtCoverTargetPct;
                else next.presaleDebtCoverTargetPct = v;
                onChange({ ...scenario, funding: next });
              }}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2">
            <Checkbox
              id="capitalise-interest"
              checked={f.capitaliseInterest ?? true}
              onCheckedChange={(checked) =>
                onChange({ ...scenario, funding: { ...f, capitaliseInterest: checked === true } })
              }
            />
            <Label htmlFor="capitalise-interest" className="font-normal">
              Capitalise monthly interest &amp; undrawn commitment fees into the senior debt facility (capped at facility limit; any excess funded by equity)
            </Label>
          </div>
        </CardContent>
      </Card>

      {/* Target Hurdles */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Target Return Hurdles</CardTitle>
          <CardDescription>
            Drives Residual Land Value (RLV) target margin, IRR hurdle pass/fail badges, sensitivity colour-coding and DCF NPV discount rate.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label>Target Margin on Cost — MDC (%)</Label>
            <Input
              type="number"
              step="1"
              min={0}
              value={h.targetMdcPct ?? 20}
              onChange={(e) =>
                onChange({ ...scenario, hurdles: { ...h, targetMdcPct: parseNumber(e.target.value, 20) } })
              }
            />
          </div>
          <div>
            <Label>Target Equity IRR (% p.a.)</Label>
            <Input
              type="number"
              step="1"
              min={0}
              value={h.targetIrrPaPct ?? 18}
              onChange={(e) =>
                onChange({ ...scenario, hurdles: { ...h, targetIrrPaPct: parseNumber(e.target.value, 18) } })
              }
            />
          </div>
          <div>
            <Label>DCF Discount Rate (% p.a.)</Label>
            <Input
              type="number"
              step="0.5"
              min={0}
              value={h.discountRatePaPct ?? 15}
              onChange={(e) =>
                onChange({
                  ...scenario,
                  hurdles: { ...h, discountRatePaPct: parseNumber(e.target.value, 15) },
                })
              }
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
