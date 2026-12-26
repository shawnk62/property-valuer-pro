import { Link2, Unlink } from "lucide-react";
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
  linkStudyToInspection,
  unlinkStudyFromInspection,
  type FeasibilityStudy,
  type SitePlanningEnvelope,
} from "@/lib/feasibility";
import type { ExistingInspectionOption } from "@/lib/feasibility/storage";
import { formatNumber, parseOptionalNumber } from "./formatters";

interface SiteAndLinkTabProps {
  study: FeasibilityStudy;
  inspections: ExistingInspectionOption[];
  inspectionsLoading: boolean;
  onChangeStudy: (next: FeasibilityStudy) => void;
}

export function SiteAndLinkTab({
  study,
  inspections,
  inspectionsLoading,
  onChangeStudy,
}: SiteAndLinkTabProps) {
  const site = study.site;

  const updateSite = (patch: Partial<SitePlanningEnvelope>) => {
    const nextSite: SitePlanningEnvelope = { ...site, ...patch };
    if (nextSite.gfaM2 && nextSite.gfaM2 > 0 && nextSite.nsaM2 != null) {
      nextSite.efficiencyRatio = Math.round((nextSite.nsaM2 / nextSite.gfaM2) * 1000) / 10;
    }
    onChangeStudy({ ...study, site: nextSite });
  };

  const handleLinkInspection = (inspectionId: string) => {
    if (!inspectionId || inspectionId === "__none__") {
      onChangeStudy(unlinkStudyFromInspection(study));
      return;
    }
    const found = inspections.find((i) => i.pickerItem.inspectionId === inspectionId);
    if (!found) return;
    onChangeStudy(linkStudyToInspection(study, found.snapshot));
  };

  const snap = study.linkedInspectionSnapshot;
  const effPct =
    site.gfaM2 && site.gfaM2 > 0 && site.nsaM2 != null
      ? ((site.nsaM2 / site.gfaM2) * 100).toFixed(1)
      : site.efficiencyRatio != null
        ? site.efficiencyRatio.toFixed(1)
        : "—";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Site &amp; Planning Envelope</CardTitle>
          <CardDescription>
            Physical site metrics and planning controls used for yield, GFA/NSA efficiency and residual land rates.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="site-address">Property Address</Label>
            <Input
              id="site-address"
              placeholder="e.g. 42 Mary Street, Gympie QLD 4570"
              value={site.address ?? ""}
              onChange={(e) => updateSite({ address: e.target.value })}
            />
          </div>

          <div>
            <Label htmlFor="site-area">Site Area (m²)</Label>
            <Input
              id="site-area"
              type="number"
              min={0}
              value={site.siteAreaM2 ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next: SitePlanningEnvelope = { ...site };
                if (v == null) delete next.siteAreaM2;
                else next.siteAreaM2 = v;
                onChangeStudy({ ...study, site: next });
              }}
            />
          </div>

          <div>
            <Label htmlFor="site-zoning">Zoning</Label>
            <Input
              id="site-zoning"
              placeholder="e.g. Medium Density Residential"
              value={site.zoning ?? ""}
              onChange={(e) => updateSite({ zoning: e.target.value })}
            />
          </div>

          <div>
            <Label htmlFor="site-height">Max Building Height</Label>
            <Input
              id="site-height"
              placeholder="e.g. 15m / 4 storeys"
              value={site.maxHeight ?? ""}
              onChange={(e) => updateSite({ maxHeight: e.target.value })}
            />
          </div>

          <div>
            <Label htmlFor="site-fsr">Floor Space Ratio (FSR)</Label>
            <Input
              id="site-fsr"
              type="number"
              step="0.1"
              min={0}
              value={site.fsr ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next: SitePlanningEnvelope = { ...site };
                if (v == null) delete next.fsr;
                else next.fsr = v;
                onChangeStudy({ ...study, site: next });
              }}
            />
          </div>

          <div>
            <Label htmlFor="site-gfa">Gross Floor Area — GFA (m²)</Label>
            <Input
              id="site-gfa"
              type="number"
              min={0}
              value={site.gfaM2 ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next: SitePlanningEnvelope = { ...site };
                if (v == null) delete next.gfaM2;
                else next.gfaM2 = v;
                if (next.gfaM2 && next.gfaM2 > 0 && next.nsaM2 != null) {
                  next.efficiencyRatio = Math.round((next.nsaM2 / next.gfaM2) * 1000) / 10;
                }
                onChangeStudy({ ...study, site: next });
              }}
            />
          </div>

          <div>
            <Label htmlFor="site-nsa">Net Saleable / Lettable Area — NSA/NLA (m²)</Label>
            <Input
              id="site-nsa"
              type="number"
              min={0}
              value={site.nsaM2 ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next: SitePlanningEnvelope = { ...site };
                if (v == null) delete next.nsaM2;
                else next.nsaM2 = v;
                if (next.gfaM2 && next.gfaM2 > 0 && next.nsaM2 != null) {
                  next.efficiencyRatio = Math.round((next.nsaM2 / next.gfaM2) * 1000) / 10;
                }
                onChangeStudy({ ...study, site: next });
              }}
            />
          </div>

          <div className="sm:col-span-2 flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
            <span className="text-muted-foreground">Building Efficiency Ratio (NSA / GFA)</span>
            <span className="font-semibold tabular-nums">{effPct === "—" ? "—" : `${effPct}%`}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Link2 className="size-4" />
            Link to Inspection / Valuation Report
          </CardTitle>
          <CardDescription>
            Optional. Select an existing Property Valuer-Pro inspection to populate blank site fields and attach its comparables snapshot.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Existing Inspection</Label>
            <Select
              value={study.linkedInspectionId ?? "__none__"}
              onValueChange={handleLinkInspection}
              disabled={inspectionsLoading}
            >
              <SelectTrigger>
                <SelectValue placeholder={inspectionsLoading ? "Loading inspections…" : "Select an inspection…"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Not linked (standalone)</SelectItem>
                {inspections.map((opt) => (
                  <SelectItem key={opt.pickerItem.inspectionId} value={opt.pickerItem.inspectionId}>
                    {opt.pickerItem.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {study.linkedInspectionId ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-foreground">
                    {study.linkedInspectionLabel || snap?.label || study.linkedInspectionId}
                  </p>
                  {snap?.capturedAt ? (
                    <p className="text-xs text-muted-foreground">
                      Linked {new Date(snap.capturedAt).toLocaleDateString("en-AU")}
                    </p>
                  ) : null}
                </div>
                <Badge variant="secondary">Linked</Badge>
              </div>

              {snap ? (
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Site Area</dt>
                    <dd className="font-medium">{snap.siteAreaM2 ? `${formatNumber(snap.siteAreaM2)} m²` : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Zoning</dt>
                    <dd className="font-medium truncate">{snap.zoning || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Comparable Sales</dt>
                    <dd className="font-medium">{snap.comparableSales?.length ?? 0}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Land / Leases</dt>
                    <dd className="font-medium">
                      {(snap.landSales?.length ?? 0) + (snap.leaseEvidence?.length ?? 0)}
                    </dd>
                  </div>
                </dl>
              ) : null}

              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => onChangeStudy(unlinkStudyFromInspection(study))}
              >
                <Unlink className="size-3.5" />
                Unlink Inspection
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {inspections.length === 0 && !inspectionsLoading
                ? "No saved inspections found in Supabase for this account."
                : "Linking copies address, site area and zoning only into blank fields."}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
