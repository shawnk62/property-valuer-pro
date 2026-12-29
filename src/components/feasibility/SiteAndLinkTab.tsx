import { useState } from "react";
import { Building2, Link2, RefreshCw, Unlink } from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  linkStudyToInspection,
  siteFromSnapshot,
  unlinkStudyFromInspection,
  type DevelopmentType,
  type FeasibilityScenario,
  type FeasibilityStudy,
  type SitePlanningEnvelope,
} from "@/lib/feasibility";
import type { ExistingInspectionOption } from "@/lib/feasibility/storage";
import { formatAud, formatNumber, parseOptionalNumber } from "./formatters";

interface SiteAndLinkTabProps {
  study: FeasibilityStudy;
  scenario: FeasibilityScenario;
  inspections: ExistingInspectionOption[];
  inspectionsLoading: boolean;
  onChangeStudy: (next: FeasibilityStudy) => void;
  onChangeScenario: (next: FeasibilityScenario) => void;
}

export function SiteAndLinkTab({
  study,
  scenario,
  inspections,
  inspectionsLoading,
  onChangeStudy,
  onChangeScenario,
}: SiteAndLinkTabProps) {
  const site = study.site;
  const snap = study.linkedInspectionSnapshot;
  const [evidenceTab, setEvidenceTab] = useState<"sales" | "land" | "leases">("sales");

  type SitePatch = { [K in keyof SitePlanningEnvelope]?: SitePlanningEnvelope[K] | undefined };
  const updateSite = (patch: SitePatch) => {
    const next: SitePlanningEnvelope = { ...site };
    for (const [k, v] of Object.entries(patch) as [keyof SitePlanningEnvelope, unknown][]) {
      if (v === undefined) delete next[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    if (next.gfaM2 && next.gfaM2 > 0 && next.nsaM2 != null) {
      next.efficiencyRatio = Math.round((next.nsaM2 / next.gfaM2) * 1000) / 10;
    } else if (next.gfaM2 == null || next.nsaM2 == null) {
      delete next.efficiencyRatio;
    }
    onChangeStudy({ ...study, site: next });
  };

  const handleSiteAreaChange = (raw: string) => {
    const area = parseOptionalNumber(raw);
    const patch: SitePatch = { siteAreaM2: area };
    if (area != null && area > 0 && site.fsr != null && site.fsr > 0) {
      patch.gfaM2 = Math.round(area * site.fsr);
    }
    updateSite(patch);
  };

  const handleFsrChange = (raw: string) => {
    const fsr = parseOptionalNumber(raw);
    const patch: SitePatch = { fsr };
    if (fsr != null && fsr > 0 && site.siteAreaM2 != null && site.siteAreaM2 > 0) {
      patch.gfaM2 = Math.round(site.siteAreaM2 * fsr);
    }
    updateSite(patch);
  };

  const handleGfaChange = (raw: string) => {
    const gfa = parseOptionalNumber(raw);
    const patch: SitePatch = { gfaM2: gfa };
    if (gfa != null && gfa > 0 && site.siteAreaM2 != null && site.siteAreaM2 > 0) {
      patch.fsr = Math.round((gfa / site.siteAreaM2) * 100) / 100;
    }
    updateSite(patch);
  };

  const activeGfa = scenario.gfaM2 ?? site.gfaM2;
  const activeGlaNla = scenario.glaNlaM2 ?? site.nsaM2;
  const effPct =
    activeGfa && activeGfa > 0 && activeGlaNla != null
      ? ((activeGlaNla / activeGfa) * 100).toFixed(1)
      : site.efficiencyRatio != null
        ? site.efficiencyRatio.toFixed(1)
        : "—";

  const salesList = snap?.comparableSales ?? [];
  const landList = snap?.landSales ?? [];
  const leaseList = snap?.leaseEvidence ?? [];
  const totalEvidence = salesList.length + landList.length + leaseList.length;

  return (
    <div className="space-y-6">
      {/* Scenario Setup Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-4" />
            Scenario Setup — {scenario.name}
          </CardTitle>
          <CardDescription>
            Scenario-level development type and optional area overrides (blank falls back to the Study Site envelope below).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="scen-dev-type">Development Type</Label>
            <Select
              value={scenario.developmentType}
              onValueChange={(v) => onChangeScenario({ ...scenario, developmentType: v as DevelopmentType })}
            >
              <SelectTrigger id="scen-dev-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="residential">Residential</SelectItem>
                <SelectItem value="commercial">Commercial / Industrial</SelectItem>
                <SelectItem value="mixed-use">Mixed-Use</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="scen-gfa">Scenario GFA (m²)</Label>
            <Input
              id="scen-gfa"
              type="number"
              min={0}
              placeholder={site.gfaM2 ? `Site default (${formatNumber(site.gfaM2)} m²)` : "e.g. 2,000"}
              value={scenario.gfaM2 ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...scenario };
                if (v == null) delete next.gfaM2;
                else next.gfaM2 = v;
                onChangeScenario(next);
              }}
            />
          </div>
          <div>
            <Label htmlFor="scen-gla-nla">Scenario GLA / NLA (m²)</Label>
            <Input
              id="scen-gla-nla"
              type="number"
              min={0}
              placeholder={site.nsaM2 ? `Site default (${formatNumber(site.nsaM2)} m²)` : "e.g. 1,700"}
              value={scenario.glaNlaM2 ?? ""}
              onChange={(e) => {
                const v = parseOptionalNumber(e.target.value);
                const next = { ...scenario };
                if (v == null) delete next.glaNlaM2;
                else next.glaNlaM2 = v;
                onChangeScenario(next);
              }}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Site & Planning Envelope */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Site &amp; Planning Envelope</CardTitle>
            <CardDescription>
              Shared across all scenarios in this study. Changing FSR or Site Area calculates GFA automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="site-address">Property Address</Label>
              <Input
                id="site-address"
                placeholder="e.g. 42 Mary Street, Gympie QLD 4570"
                value={site.address ?? ""}
                onChange={(e) => updateSite({ address: e.target.value || undefined })}
              />
            </div>

            <div>
              <Label htmlFor="site-area">Site Area (m²)</Label>
              <Input
                id="site-area"
                type="number"
                min={0}
                value={site.siteAreaM2 ?? ""}
                onChange={(e) => handleSiteAreaChange(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="site-zoning">Zoning</Label>
              <Input
                id="site-zoning"
                placeholder="e.g. Medium Density Residential"
                value={site.zoning ?? ""}
                onChange={(e) => updateSite({ zoning: e.target.value || undefined })}
              />
            </div>

            <div>
              <Label htmlFor="site-height">Max Height</Label>
              <Input
                id="site-height"
                placeholder="e.g. 15m / 4 storeys"
                value={site.maxHeight ?? ""}
                onChange={(e) => updateSite({ maxHeight: e.target.value || undefined })}
              />
            </div>

            <div>
              <Label htmlFor="site-fsr">Floor Space Ratio (FSR)</Label>
              <Input
                id="site-fsr"
                type="number"
                step="0.05"
                min={0}
                placeholder="e.g. 1.5"
                value={site.fsr ?? ""}
                onChange={(e) => handleFsrChange(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="site-gfa">Gross Floor Area — GFA (m²)</Label>
              <Input
                id="site-gfa"
                type="number"
                min={0}
                value={site.gfaM2 ?? ""}
                onChange={(e) => handleGfaChange(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="site-nsa">GLA / NLA (m²)</Label>
              <Input
                id="site-nsa"
                type="number"
                min={0}
                value={site.nsaM2 ?? ""}
                onChange={(e) => updateSite({ nsaM2: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="sm:col-span-2 flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Building Efficiency Ratio (GLA/NLA ÷ GFA)</span>
              <span className="font-semibold tabular-nums">{effPct === "—" ? "—" : `${effPct}%`}</span>
            </div>
          </CardContent>
        </Card>

        {/* Link to Inspection */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="size-4" />
              Link to Inspection / Valuation Report
            </CardTitle>
            <CardDescription>
              Select a saved Property Valuer-Pro inspection to import site details and attach its market evidence.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label>Existing Inspection</Label>
              <Select
                value={study.linkedInspectionId ?? "__none__"}
                onValueChange={(val) => {
                  if (val === "__none__") {
                    onChangeStudy(unlinkStudyFromInspection(study));
                    return;
                  }
                  const opt = inspections.find((i) => i.pickerItem.inspectionId === val);
                  if (opt) {
                    onChangeStudy(linkStudyToInspection(study, opt.snapshot));
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={inspectionsLoading ? "Loading inspections…" : "Select an inspection (optional)"}
                  />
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
              <div className="space-y-3 rounded-md border border-border bg-muted/40 p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {study.linkedInspectionLabel || study.linkedInspectionId}
                    </p>
                    {snap?.localGovernmentArea ? (
                      <p className="text-xs text-muted-foreground">
                        {snap.localGovernmentArea}
                        {snap.lotPlan ? ` · ${snap.lotPlan}` : ""}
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
                      <dd className="font-medium">{salesList.length}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Land / Leases</dt>
                      <dd className="font-medium">
                        {landList.length} / {leaseList.length}
                      </dd>
                    </div>
                  </dl>
                ) : null}

                <div className="flex flex-col gap-2">
                  {snap ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() =>
                        onChangeStudy({
                          ...study,
                          presetOrigin: null,
                          site: siteFromSnapshot(snap, study.site, { overwrite: true }),
                        })
                      }
                    >
                      <RefreshCw className="size-3.5" />
                      Apply Inspection Site Details
                    </Button>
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
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {inspections.length === 0 && !inspectionsLoading
                  ? "No saved inspections found in Supabase for this account."
                  : "Linking populates site fields automatically (including replacing preset placeholders) and attaches sales, land sales and lease evidence."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Read-only Linked Market Evidence */}
      {snap && totalEvidence > 0 ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Imported Inspection Market Evidence (Read-Only)</CardTitle>
              <CardDescription>
                Snapshot from {snap.label} — reference evidence for setting revenue, land value and rent assumptions.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant={evidenceTab === "sales" ? "default" : "outline"}
                onClick={() => setEvidenceTab("sales")}
              >
                Sales ({salesList.length})
              </Button>
              <Button
                size="sm"
                variant={evidenceTab === "land" ? "default" : "outline"}
                onClick={() => setEvidenceTab("land")}
              >
                Land Sales ({landList.length})
              </Button>
              <Button
                size="sm"
                variant={evidenceTab === "leases" ? "default" : "outline"}
                onClick={() => setEvidenceTab("leases")}
              >
                Lease Evidence ({leaseList.length})
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            {evidenceTab === "leases" ? (
              leaseList.length === 0 ? (
                <p className="px-6 py-4 text-sm text-muted-foreground">No lease comparables recorded in this inspection.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Address</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">GLA / NLA</TableHead>
                      <TableHead className="text-right">Net Rent p.a.</TableHead>
                      <TableHead className="text-right">$/m² p.a.</TableHead>
                      <TableHead>Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="tabular-nums text-xs">
                    {leaseList.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium">{l.address}</TableCell>
                        <TableCell>{l.leaseDate || "—"}</TableCell>
                        <TableCell className="text-right">{l.areaM2 != null ? `${formatNumber(l.areaM2)} m²` : "—"}</TableCell>
                        <TableCell className="text-right">{l.netRentPa != null ? formatAud(l.netRentPa) : "—"}</TableCell>
                        <TableCell className="text-right">{l.netRentPerM2Pa != null ? formatAud(l.netRentPerM2Pa) : "—"}</TableCell>
                        <TableCell className="max-w-xs truncate text-muted-foreground">{l.comments || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            ) : (
              (() => {
                const list = evidenceTab === "sales" ? salesList : landList;
                if (list.length === 0) {
                  return (
                    <p className="px-6 py-4 text-sm text-muted-foreground">
                      No {evidenceTab === "sales" ? "comparable sales" : "land sales"} recorded in this inspection.
                    </p>
                  );
                }
                return (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Address</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                        <TableHead className="text-right">Land Area</TableHead>
                        <TableHead className="text-right">$/m² Land</TableHead>
                        <TableHead>Notes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums text-xs">
                      {list.map((s) => {
                        const rate =
                          s.salePrice != null && s.landAreaM2 != null && s.landAreaM2 > 0
                            ? s.salePrice / s.landAreaM2
                            : null;
                        return (
                          <TableRow key={s.id}>
                            <TableCell className="font-medium">
                              {s.address}
                              {s.isListing ? <Badge variant="outline" className="ml-1.5 text-[10px]">Listing</Badge> : null}
                            </TableCell>
                            <TableCell>{s.saleDate || "—"}</TableCell>
                            <TableCell className="text-right">{s.salePrice != null ? formatAud(s.salePrice) : "—"}</TableCell>
                            <TableCell className="text-right">{s.landAreaM2 != null ? `${formatNumber(s.landAreaM2)} m²` : "—"}</TableCell>
                            <TableCell className="text-right">{rate != null ? formatAud(rate) : "—"}</TableCell>
                            <TableCell className="max-w-xs truncate text-muted-foreground">{s.comments || "—"}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                );
              })()
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
