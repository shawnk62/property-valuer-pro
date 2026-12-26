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

export function FundingTab({ scenario, dcfResult, onChange }: FundingTabProps) {
  const f = scenario.funding ?? {};
  const h = scenario.hurdles ?? {};
  const p = scenario.program ?? {};

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Development Program &amp; Drawdown Curve</CardTitle>
          <CardDescription>
            Controls monthly DCF cash-flow timing, construction spend shape and optional cost escalation.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Capital Stack &amp; Senior Debt Facility</CardTitle>
          <CardDescription>
            Equity-first waterfall, then Senior Debt up to the lesser of LVR (% of Net GRV) and LTC (% of TDC ex-finance).
            {dcfResult.facilityLimit != null
              ? ` Current facility limit: ${formatAud(dcfResult.facilityLimit)} · Required equity: ${formatAud(dcfResult.committedEquity)}.`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Max LVR (% of Net GRV)</Label>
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
            <Label>Line Fee (% p.a. undrawn)</Label>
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
            <Label>Pre-sale Debt Cover Target (%)</Label>
            <Input
              type="number"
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
          <div className="sm:col-span-2 flex items-center gap-2 pt-1">
            <Checkbox
              id="capitalise-interest"
              checked={f.capitaliseInterest ?? true}
              onCheckedChange={(checked) =>
                onChange({ ...scenario, funding: { ...f, capitaliseInterest: checked === true } })
              }
            />
            <Label htmlFor="capitalise-interest" className="font-normal">
              Capitalise monthly interest &amp; line fees into senior debt facility
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Return Hurdle Rates</CardTitle>
          <CardDescription>
            Used for Go/No-Go colour coding, Residual Land Value solving, and DCF NPV discounting.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label>Target Margin on Cost — MDC (%)</Label>
            <Input
              type="number"
              step="0.5"
              value={h.targetMdcPct ?? 20}
              onChange={(e) =>
                onChange({ ...scenario, hurdles: { ...h, targetMdcPct: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Target Project IRR (% p.a.)</Label>
            <Input
              type="number"
              step="0.5"
              value={h.targetIrrPaPct ?? 18}
              onChange={(e) =>
                onChange({ ...scenario, hurdles: { ...h, targetIrrPaPct: parseNumber(e.target.value) } })
              }
            />
          </div>
          <div>
            <Label>Unlevered Discount Rate (% p.a.)</Label>
            <Input
              type="number"
              step="0.5"
              value={h.discountRatePaPct ?? 15}
              onChange={(e) =>
                onChange({ ...scenario, hurdles: { ...h, discountRatePaPct: parseNumber(e.target.value) } })
              }
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
