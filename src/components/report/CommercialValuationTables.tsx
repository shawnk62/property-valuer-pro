/**
 * Working valuation tables for Shawn Full commercial and industrial only.
 * Subject facts come from the inspection form. Rates and adopted figures are entered here.
 * Residential reports do not use this component.
 */
import type { ComparableSale, InspectionValues, ReportMeta } from "@/lib/report/types";
import { findLinkedLeaseForSale, resolveSaleYield, syncSaleYieldPatch } from "@/lib/report/reportGenerators";
import { attachComparablePhoto } from "@/lib/report/attachComparablePhoto";
import { RELATIVITY_OPTIONS, relativitySelectClass, type Relativity } from "@/lib/report/adjustmentGrid";
import { areaBasisLabel } from "@/lib/report/areaBasis";
import { sheetPersistFieldsFromSale } from "@/components/report/comparableSheetHelpers";

function imageFileFromClipboard(e: React.ClipboardEvent): File | null {
  const items = e.clipboardData?.items;
  if (items) {
    for (const item of Array.from(items)) {
      if (item.kind !== "file") continue;
      const f = item.getAsFile();
      if (f && (f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name))) return f;
      if (item.type.startsWith("image/") && f && f.size > 0) {
        const ext = item.type.split("/")[1] || "png";
        return new File([f], `screenshot.${ext}`, { type: item.type });
      }
    }
  }
  const files = e.clipboardData?.files;
  if (files) {
    for (const f of Array.from(files)) {
      if (f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)) return f;
    }
  }
  return null;
}

function normAddr(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

import { toast } from "sonner";
import {
  costIndication,
  formatCostLines,
  formatIncomeLines,
  incomeStatement,
} from "@/lib/report/commercialCalculations";
import { useMemo, useRef, useState } from "react";

function num(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const s = String(raw).replace(/[^0-9.-]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function landAreaInM2(sale: ComparableSale): string {
  const a = num(sale.landArea);
  if (a == null) return "";
  return (sale.landUnit ?? "m2") === "ha" ? String(a * 10000) : String(a);
}

function formatCurrency(raw: string): string {
  const n = num(raw);
  if (n == null) return raw.trim();
  return n.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
}

function rate(price: string | undefined, area: string | undefined): string {
  const p = num(price);
  const a = num(area);
  if (p == null || a == null || a === 0) return "—";
  return `$${(p / a).toLocaleString("en-AU", { maximumFractionDigits: 0 })}`;
}

function adjustedBuildingRate(sale: ComparableSale): string {
  const base = num(rate(sale.salePrice, sale.gla));
  if (base == null) return "—";
  const pcts = Object.values(sale.rateAdjustments ?? {}).map(num).filter((n): n is number => n != null);
  const totalPct = pcts.reduce((a, b) => a + b, 0);
  const adjusted = base * (1 + totalPct / 100);
  return adjusted.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
}


function money(n: number | null): string {
  if (n == null) return "—";
  return n.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
}

interface Props {
  values: InspectionValues;
  sales: ComparableSale[];
  meta: ReportMeta;
  onSales: (next: ComparableSale[]) => void;
  onMeta: (patch: Partial<ReportMeta>) => void;
  subjectPhotoUrl?: string;
  inspectionId?: string;
}

export function CommercialValuationTables({ values, sales, meta, onSales, onMeta, subjectPhotoUrl, inspectionId }: Props) {
  const [expandedNotesId, setExpandedNotesId] = useState<string | null>(null);
  const [agentCallId, setAgentCallId] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoTargetRef = useRef<string | null>(null);
  async function attachSalePhoto(saleId: string, file: File) {
    if (!inspectionId) return;
    try {
      const result = await attachComparablePhoto({ inspectionId, photoId: `sale-${saleId}-front`, file });
      patchSale(saleId, { photoUrl: result.photoUrl, photoLocalKey: result.photoLocalKey, photoStoragePath: result.photoStoragePath });
      toast[result.synced ? "success" : "message"](result.synced ? "Photo attached and synced" : "Photo saved on this device only");
      const sale = sales.find((s) => s.id === saleId);
      if (sale) {
        const match = (meta.ciLeaseComps ?? []).find((c) => normAddr(c.address) === normAddr(sale.address) && c.address.trim());
        if (match) {
          toast.message("Matching lease found", { action: { label: "Also apply to lease", onClick: () => {
            const next = (meta.ciLeaseComps ?? []).map((c) => c.id === match.id ? { ...c, photoUrl: result.photoUrl, photoLocalKey: result.photoLocalKey, photoStoragePath: result.photoStoragePath } : c);
            onMeta({ ciLeaseComps: next });
            toast.success("Applied to lease");
          }}});
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read photo");
    }
  }

  const subjectAddress = [values["prop_address"], values["prop_suburb"]].filter(Boolean).join(", ") || "Subject";
  const subjectLand = String(values["prop_usable_sitearea"] ?? values["prop_sitearea"] ?? "");
  const subjectBuilding = String(values["comm_nla"] ?? values["comm_gba"] ?? "");
  const subjectClear = String(values["comm_clear_height"] ?? "");
  const subjectHardstand = String(values["comm_hardstand"] ?? "");
  const subjectLoading = String(values["comm_loading_config"] ?? "");
  const subjectOfficeRaw = String(values["comm_office_split"] ?? "");
  const subjectOffice = /\d|%|office/i.test(subjectOfficeRaw) ? subjectOfficeRaw : "";
  const subjectQuality = String(values["imp_quality"] ?? "");
  const subjectCondition = String(values["overall_cond"] ?? "");

  const income = useMemo(() => incomeStatement(values, meta), [values, meta]);

  const adoptedBuildingRate = num(meta.ciAdoptedBuildingRate);
  const adoptedLandRate = num(meta.ciAdoptedLandRate);
  const buildingIndication = adoptedBuildingRate != null && num(subjectBuilding) != null
    ? adoptedBuildingRate * num(subjectBuilding)!
    : null;
  const landIndication = adoptedLandRate != null && num(subjectLand) != null
    ? adoptedLandRate * num(subjectLand)!
    : null;

  const cost = useMemo(() => costIndication(values, meta, landIndication), [values, meta, landIndication]);

  function patchSale(id: string, patch: Partial<ComparableSale>) {
    onSales(sales.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function moveSale(id: string, direction: -1 | 1) {
    const visible = sales.filter((s) => s.omitFromReport !== true);
    const idx = visible.findIndex((s) => s.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= visible.length) return;
    const a = visible[idx];
    const b = visible[target];
    const next = [...sales];
    const ia = next.findIndex((s) => s.id === a.id);
    const ib = next.findIndex((s) => s.id === b.id);
    [next[ia], next[ib]] = [next[ib], next[ia]];
    onSales(next);
  }

  function archiveSale(id: string) {
    onSales(sales.map((s) => (s.id === id ? { ...s, omitFromReport: true } : s)));
  }

  function deleteSale(id: string) {
    if (!window.confirm("Delete this comparable from the working file?")) return;
    onSales(sales.filter((s) => s.id !== id));
    onMeta({ ciLeaseComps: (meta.ciLeaseComps ?? []).filter((c) => c.id !== id) });
  }

  function addBlankSale() {
    onSales([
      ...sales,
      {
        id: `sale-${Math.random().toString(36).slice(2, 10)}`,
        address: "",
        proximity: "",
        saleDate: "",
        isListing: false,
        salePrice: "",
        landArea: "",
        landUnit: "m2",
        gla: "",
        clearHeight: "",
        loading: "",
        officeRatio: "",
        condition: "",
        hardstand: "",
        passingRent: "",
        marketRent: "",
        saleYield: "",
        comments: "",
      },
    ]);
  }

  function toggleLeaseEvidence(sale: ComparableSale, checked: boolean) {
    const existing = meta.ciLeaseComps ?? [];
    if (checked) {
      if (existing.some((c) => c.id === sale.id)) return;
      const created = {
        id: sale.id,
        address: sale.address,
        date: sale.saleDate,
        leaseAmount: sale.passingRent ?? "",
        nla: sale.gla ?? "",
        landArea: sale.landArea,
        landUnit: sale.landUnit,
        netRentPerM2: "",
        term: "",
        incentives: "",
        outgoings: "",
        notes: sale.comments ?? "",
        proximity: sale.proximity ?? "",
        clearHeight: sale.clearHeight ?? "",
        loading: sale.loading ?? "",
        officeRatio: sale.officeRatio ?? "",
        condition: sale.condition ?? "",
        hardstand: sale.hardstand ?? "",
      };
      Object.assign(created, sheetPersistFieldsFromSale(sale), sale.photoUrl ? { photoUrl: sale.photoUrl } : {});
      onMeta({
        ciLeaseComps: [...existing, created],
      });
    } else {
      onMeta({ ciLeaseComps: existing.filter((c) => c.id !== sale.id) });
    }
  }


  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">Sales comparison</h3>
        <div className="mb-2 flex flex-wrap gap-4 text-xs">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={meta.printAdjustmentGrid !== false}
              onChange={(e) => onMeta({ printAdjustmentGrid: e.target.checked })}
            />
            Include adjustment grid in report
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={meta.printCommercialAdjustments !== false}
              onChange={(e) => onMeta({ printCommercialAdjustments: e.target.checked })}
            />
            Include adjustments in report
          </label>
        </div>
        <p className="text-xs text-muted-foreground mb-2">
          Subject facts are from the inspection. Enter sale details. Rates are calculated. Adopt a rate; the table multiplies.
        </p>
        <button
          type="button"
          onClick={addBlankSale}
          className="mb-2 rounded-md border border-input bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
        >
          Add comparable sale
        </button>
        <input ref={photoInputRef} type="file" accept="image/*" className="sr-only" onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = photoTargetRef.current;
          if (file && targetId) void attachSalePhoto(targetId, file);
        }} />
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="sticky left-0 z-20 bg-white py-1 pr-2 min-w-[6rem]">Item</th>
                <th className="sticky left-[6rem] z-20 bg-white py-1 pr-2 min-w-[8rem]">
                  <div className="text-xs font-medium text-foreground">{subjectAddress}</div>
                  <div className="text-[0.6rem] text-slate-400">Subject</div>
                </th>
                {sales.filter((s) => s.omitFromReport !== true).map((s, idx, arr) => (
                  <th key={s.id} className="py-1 pr-2 min-w-[8rem]">
                    <div className="text-[0.65rem] font-semibold text-slate-500 uppercase">Comparable sale {idx + 1}</div>
                    <input
                      className="w-full border border-slate-300 rounded px-1 py-0.5 text-xs font-medium text-foreground"
                      value={s.address}
                      placeholder={s.isListing ? "Listing address" : "Sale address"}
                      onChange={(e) => patchSale(s.id, { address: e.target.value })}
                    />
                    <select
                      className="mt-0.5 w-full border border-slate-300 rounded px-0.5 py-0.5 text-[0.6rem]"
                      value={s.isListing ? "listing" : "sale"}
                      onChange={(e) => {
                        const isListing = e.target.value === "listing";
                        patchSale(s.id, isListing ? { isListing: true, saleDate: "" } : { isListing: false });
                      }}
                    >
                      <option value="sale">Sale</option>
                      <option value="listing">Listing</option>
                    </select>
                    <div className="mt-0.5 flex gap-1 text-[0.65rem] font-normal">
                      <button type="button" className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-slate-600" onClick={() => setAgentCallId(s.id)}>Agent call</button>
                      <button type="button" disabled={idx === 0} className="text-slate-500 disabled:opacity-30" onClick={() => moveSale(s.id, -1)}>←</button>
                      <button type="button" disabled={idx === arr.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => moveSale(s.id, 1)}>→</button>
                      <button type="button" className="text-slate-500" onClick={() => archiveSale(s.id)} title="Hold in working file">Archive</button>
                      <button type="button" className="text-red-500" onClick={() => deleteSale(s.id)}>×</button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Proximity to Subject</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <input
                      className="w-full border border-slate-300 rounded px-1 py-0.5"
                      value={s.proximity ?? ""}
                      placeholder="e.g. 1.2 km N"
                      onChange={(e) => patchSale(s.id, { proximity: e.target.value })}
                    />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Photo</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  {subjectPhotoUrl ? <img src={subjectPhotoUrl} alt="Subject" className="w-full max-h-28 rounded object-contain bg-slate-50" /> : "—"}
                </td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    {s.photoUrl ? (
                      <div className="relative">
                        <img src={s.photoUrl} alt={s.address} className="w-full max-h-28 rounded object-contain bg-slate-50" />
                        <button type="button" className="absolute right-0.5 top-0.5 rounded bg-white/90 px-1 text-[0.6rem] text-red-600" onClick={() => patchSale(s.id, { photoUrl: "" })}>Remove</button>
                      </div>
                    ) : (
                      <div role="button" tabIndex={0} className="flex h-20 w-full cursor-pointer items-center justify-center rounded border border-dashed border-slate-300 text-[0.65rem] text-slate-400 hover:bg-slate-50" onClick={() => { photoTargetRef.current = s.id; photoInputRef.current?.click(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); photoTargetRef.current = s.id; photoInputRef.current?.click(); } }} onPaste={(e) => { const f = imageFileFromClipboard(e); if (f) { e.preventDefault(); e.stopPropagation(); void attachSalePhoto(s.id, f); return; } e.preventDefault(); e.stopPropagation(); void (async () => { try { if (!navigator.clipboard?.read) { toast.error("Paste not available — tap the tile, then paste, or choose a file."); return; } const items = await navigator.clipboard.read(); for (const item of items) { for (const type of item.types) { if (type.startsWith("image/")) { const blob = await item.getType(type); const file = new File([blob], "pasted.png", { type }); void attachSalePhoto(s.id, file); return; } } } toast.error("No image on the clipboard"); } catch { toast.error("Could not read clipboard"); } })(); }}>
                        Add photo
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Use as lease evidence</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => {
                  const linked = (meta.ciLeaseComps ?? []).some((c) => c.id === s.id);
                  return (
                    <td key={s.id} className="py-1 pr-1 text-center">
                      <input
                        type="checkbox"
                        checked={linked}
                        onChange={(e) => toggleLeaseEvidence(s, e.target.checked)}
                      />
                      {linked ? (
                        <div className="mt-0.5 text-[0.6rem] text-slate-500">Also in lease evidence</div>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Date</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={s.saleDate} onChange={(e) => patchSale(s.id, { saleDate: e.target.value })} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Price</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  <select className="mb-0.5 w-full border border-slate-300 rounded px-0.5 py-0.5 text-[0.6rem]" value={meta.subjectValueKind ?? "assessed"} onChange={(e) => onMeta({ subjectValueKind: e.target.value as "sale" | "assessed" })}>
                    <option value="sale">Sale price</option>
                    <option value="assessed">Assessed value</option>
                  </select>
                  <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={meta.subjectAskingPrice ?? ""} placeholder="Optional" onChange={(e) => onMeta({ subjectAskingPrice: e.target.value })} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) onMeta({ subjectAskingPrice: f }); }} />
                </td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <div className="text-[0.6rem] text-slate-400">{s.isListing ? "Asking price" : "Sale price"}</div>
                    <input
                      className="w-full border border-slate-300 rounded px-1 py-0.5"
                      value={s.salePrice}
                      onChange={(e) => patchSale(s.id, syncSaleYieldPatch(s, { salePrice: e.target.value }, findLinkedLeaseForSale(s, meta.ciLeaseComps)))}
                      onBlur={(e) => {
                        const formatted = formatCurrency(e.target.value);
                        if (formatted !== e.target.value) patchSale(s.id, { salePrice: formatted });
                      }}
                    />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Land area</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{subjectLand || "—"}</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <div className="flex gap-1">
                      <input
                        className="w-full border border-slate-300 rounded px-1 py-0.5"
                        value={s.landArea}
                        onChange={(e) => patchSale(s.id, { landArea: e.target.value })}
                      />
                      <select
                        className="border border-slate-300 rounded px-0.5 py-0.5 text-[0.65rem]"
                        value={s.landUnit ?? "m2"}
                        onChange={(e) => patchSale(s.id, { landUnit: e.target.value as "m2" | "ha" })}
                      >
                        <option value="m2">m²</option>
                        <option value="ha">ha</option>
                      </select>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100 bg-slate-50">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Land rate $/m²</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{meta.subjectAskingPrice ? rate(meta.subjectAskingPrice, subjectLand) : "—"}</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-2">{rate(s.salePrice, landAreaInM2(s))}</td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Building area</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{subjectBuilding || "—"}</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <div className="flex items-center gap-1">
                      <input
                        className="w-full border border-slate-300 rounded px-1 py-0.5"
                        value={s.gla ?? ""}
                        onChange={(e) => {
                          const gla = e.target.value;
                          patchSale(s.id, { gla });
                          const linked = meta.ciLeaseComps?.find(c => c.id === s.id || c.linkedSaleId === s.id);
                          if (linked && !linked.nla) onMeta({ ciLeaseComps: (meta.ciLeaseComps ?? []).map(c => c.id === linked.id ? { ...c, nla: gla } : c) });
                        }}
                      />
                      <span className="text-slate-500 text-[0.65rem] whitespace-nowrap">m²</span>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100 bg-slate-50">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Building rate $/m²</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{meta.subjectAskingPrice ? rate(meta.subjectAskingPrice, subjectBuilding) : "—"}</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-2">{rate(s.salePrice, s.gla)}</td>
                ))}
              </tr>
              {[
                { id: "quality", label: "Overall quality", subject: subjectQuality, saleKey: "quality" as const },
                { id: "condition", label: "Overall condition", subject: subjectCondition, saleKey: "condition" as const },
                { id: "clearHeight", label: "Clear height", subject: subjectClear, saleKey: "clearHeight" as const },
                { id: "loading", label: "Loading", subject: subjectLoading, saleKey: "loading" as const },
                { id: "officeRatio", label: "Office ratio", subject: subjectOffice, saleKey: "officeRatio" as const },
                { id: "hardstand", label: "Hardstand", subject: subjectHardstand, saleKey: "hardstand" as const },
              ].map((feature) => (
                <tr key={feature.id} className="border-b border-slate-100">
                  <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">{feature.label}</td>
                  <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                    <input
                      className="w-full border border-slate-300 rounded px-1 py-0.5"
                      value={meta.ciSubjectFeatures?.[feature.id] ?? feature.subject}
                      placeholder={feature.subject || "Subject"}
                      onChange={(e) => onMeta({ ciSubjectFeatures: { ...(meta.ciSubjectFeatures ?? {}), [feature.id]: e.target.value } })}
                    />
                  </td>
                  {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                    <td key={s.id} className="py-1 pr-1">
                      <div className="flex flex-col gap-0.5">
                        <input
                          className="w-full border border-slate-300 rounded px-1 py-0.5"
                          value={(s[feature.saleKey] as string | undefined) ?? ""}
                          placeholder={feature.label}
                          onChange={(e) => patchSale(s.id, { [feature.saleKey]: e.target.value })}
                        />
                        <select
                          className={relativitySelectClass(s.adjustments?.[feature.id]?.relativity)}
                          value={s.adjustments?.[feature.id]?.relativity ?? "similar"}
                          onChange={(e) => patchSale(s.id, { adjustments: { ...(s.adjustments ?? {}), [feature.id]: { ...(s.adjustments?.[feature.id] ?? { amount: 0 }), relativity: e.target.value as Relativity } } })}
                        >
                          {RELATIVITY_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          <input
                            className="w-full border border-slate-300 rounded px-1 py-0.5"
                            value={s.rateAdjustments?.[feature.id] ?? ""}
                            placeholder="0"
                            onChange={(e) => patchSale(s.id, { rateAdjustments: { ...(s.rateAdjustments ?? {}), [feature.id]: e.target.value } })}
                          />
                          <span className="text-slate-500 text-[0.65rem]">%</span>
                        </div>
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-b border-slate-200 bg-slate-100 font-medium">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-700 min-w-[6rem]">Adjusted rate $/m²</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-2">{adjustedBuildingRate(s)}</td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Passing rent</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={meta.subjectPassingRent ?? formatCurrency(String(values["comm_passing_rent"] ?? ""))} onChange={(e) => {
                    const passing = e.target.value;
                    onMeta({ subjectPassingRent: passing });
                  }} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) onMeta({ subjectPassingRent: f }); }} />
                </td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={s.passingRent ?? ""} onChange={(e) => {
                      const passingRent = e.target.value;
                      patchSale(s.id, syncSaleYieldPatch(s, { passingRent }, findLinkedLeaseForSale(s, meta.ciLeaseComps)));
                      const linked = meta.ciLeaseComps?.find(c => c.id === s.id || c.linkedSaleId === s.id);
                      if (linked && !linked.leaseAmountManual) {
                        onMeta({ ciLeaseComps: (meta.ciLeaseComps ?? []).map(c => c.id === s.id ? { ...c, leaseAmount: passingRent } : c) });
                      }
                    }} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) {
                      patchSale(s.id, { passingRent: f });
                      const linked = meta.ciLeaseComps?.find(c => c.id === s.id || c.linkedSaleId === s.id);
                      if (linked && !linked.leaseAmountManual) onMeta({ ciLeaseComps: (meta.ciLeaseComps ?? []).map(c => c.id === s.id ? { ...c, leaseAmount: f } : c) });
                    }}} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Market rent</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={meta.subjectMarketRent ?? ""} onChange={(e) => onMeta({ subjectMarketRent: e.target.value })} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) onMeta({ subjectMarketRent: f }); }} />
                </td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={s.marketRent ?? ""} onChange={(e) => {
                      const marketRent = e.target.value;
                      patchSale(s.id, syncSaleYieldPatch(s, { marketRent }, findLinkedLeaseForSale(s, meta.ciLeaseComps)));
                    }} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) patchSale(s.id, { marketRent: f }); }} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100 bg-slate-50">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Yield %</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  {(() => {
                    const price = num(meta.subjectAskingPrice);
                    const rent = num(meta.subjectMarketRent);
                    const calculated = price && rent ? ((rent / price) * 100).toFixed(2) : "";
                    const shown = meta.subjectYieldManual ? (meta.subjectYield ?? "") : (calculated || meta.subjectYield || "");
                    return (
                      <div className="flex items-center gap-1">
                        <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={shown} onChange={(e) => onMeta({ subjectYield: e.target.value, subjectYieldManual: true })} title={meta.subjectYieldManual ? "Manual override" : "Calculated from market rent"} />
                        <span className="text-slate-500 text-[0.65rem] whitespace-nowrap">%</span>
                      </div>
                    );
                  })()}
                </td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => {
                  const linked = findLinkedLeaseForSale(s, meta.ciLeaseComps);
                  const resolved = resolveSaleYield(s, linked);
                  const shown = s.saleYieldManual
                    ? (s.saleYield ?? "")
                    : (resolved.value ? resolved.value.replace(/%$/, "") : "");
                  return (
                    <td key={s.id} className="py-1 pr-1 align-top">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1">
                          <input
                            className={`w-full rounded border px-1 py-0.5 ${resolved.isManualOverride ? "border-amber-400 bg-amber-50/60" : "border-slate-300"}`}
                            value={shown}
                            onChange={(e) => patchSale(s.id, { saleYield: e.target.value, saleYieldManual: true })}
                            title={resolved.isManualOverride ? `Manual override (calculated: ${resolved.calculated || "—"})` : "Calculated from sale price and net income"}
                          />
                          <span className="text-slate-500 text-[0.65rem] whitespace-nowrap">%{resolved.yieldBasis ? ` (${resolved.yieldBasis})` : ""}</span>
                        </div>
                        {resolved.isManualOverride ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center justify-between gap-1 text-[0.6rem]">
                              <span className="font-medium text-amber-700">Override{resolved.calculated ? ` (calc ${resolved.calculated})` : ""}</span>
                              <button
                                type="button"
                                className="text-slate-500 underline hover:text-slate-800"
                                onClick={() => patchSale(s.id, syncSaleYieldPatch(s, { saleYieldManual: false, saleYieldOverrideNote: "" }, linked))}
                              >
                                Reset
                              </button>
                            </div>
                            <input
                              required
                              aria-invalid={resolved.missingOverrideNote}
                              className={`w-full rounded border px-1 py-0.5 text-[0.65rem] ${resolved.missingOverrideNote ? "border-amber-500 bg-amber-50" : "border-slate-300 bg-white"}`}
                              value={s.saleYieldOverrideNote ?? ""}
                              placeholder="Short override note (required)"
                              onChange={(e) => patchSale(s.id, { saleYieldOverrideNote: e.target.value })}
                            />
                            {resolved.missingOverrideNote ? (
                              <span className="block text-[0.6rem] font-medium text-amber-800">
                                Note required before printing or exporting
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Notes</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {sales.filter((s) => s.omitFromReport !== true).map((s) => (
                  <td key={s.id} className="py-1 pr-1">
                    <textarea
                      className={`border border-slate-300 rounded px-1 py-0.5 ${expandedNotesId === s.id ? "fixed inset-4 z-50 min-h-[50vh] bg-white shadow-lg" : "w-full min-h-[4rem]"}`}
                      value={s.comments}
                      onFocus={() => setExpandedNotesId(s.id)}
                      onBlur={() => setExpandedNotesId(null)}
                      onChange={(e) => patchSale(s.id, { comments: e.target.value })}
                    />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-xs">
          <label className="flex items-center gap-1">
            <span className="text-slate-500">Adopted building rate $/m²</span>
            <input className="w-20 border border-slate-300 rounded px-1 py-0.5" value={meta.ciAdoptedBuildingRate ?? ""} onChange={(e) => onMeta({ ciAdoptedBuildingRate: e.target.value })} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) onMeta({ ciAdoptedBuildingRate: f }); }} />
          </label>
          <span className="text-slate-600">→ {money(buildingIndication)}</span>
          
        </div>
        {sales.some((s) => s.omitFromReport === true) ? (
          <div className="mt-2 text-xs text-slate-500">
            <div className="font-medium mb-1">Archived (not on report)</div>
            {sales.filter((s) => s.omitFromReport === true).map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <span className="truncate">{s.address || "Sale"}</span>
                <button type="button" className="underline" onClick={() => patchSale(s.id, { omitFromReport: false })}>Restore</button>
                <button type="button" className="text-red-500" onClick={() => deleteSale(s.id)}>×</button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {agentCallId ? (
        <SaleAgentSheet
          sale={sales.find(s => s.id === agentCallId)!}
          areaBasis={areaBasisLabel(values)}
          lease={meta.ciLeaseComps?.find(c => c.id === agentCallId)}
          onSale={(patch) => patchSale(agentCallId, patch)}
          onIncludeLease={(include) => {
            const s = sales.find(x => x.id === agentCallId);
            if (s) toggleLeaseEvidence(s, include);
          }}
          onLease={(patch) => {
            const existing = meta.ciLeaseComps ?? [];
            const found = existing.find(c => c.id === agentCallId);
            if (found) onMeta({ ciLeaseComps: existing.map(c => c.id === agentCallId ? { ...c, ...patch } : c) });
          }}
          onClose={() => setAgentCallId(null)}
        />
      ) : null}
    </div>

  );
}


function SaleAgentSheet({
  sale,
  areaBasis,
  lease,
  onSale,
  onIncludeLease,
  onLease,
  onClose,
}: {
  sale: ComparableSale;
  areaBasis: "NLA" | "GLA";
  lease?: { netRentPerM2: string; term: string; incentives: string; outgoings: string; notes: string; date: string; nla: string };
  onSale: (patch: Partial<ComparableSale>) => void;
  onIncludeLease: (include: boolean) => void;
  onLease: (patch: Partial<{ netRentPerM2: string; term: string; incentives: string; outgoings: string; notes: string; date: string; nla: string }>) => void;
  onClose: () => void;
}) {
  const f = (label: string, value: string, onChange: (v: string) => void, placeholder?: string) => (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <input className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-base" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-lg font-semibold text-slate-800">Agent call — {sale.address || "Sale"}</div>
          <button type="button" className="rounded border border-slate-300 px-3 py-1 text-sm" onClick={onClose}>Close</button>
        </div>
        <div className="space-y-3">
          {f("Sale price", sale.salePrice ?? "", (v) => onSale({ salePrice: v }))}
          {f("Sales or financing concession", sale.concession ?? "", (v) => onSale({ concession: v }))}
          {f("Sale date", sale.saleDate ?? "", (v) => onSale({ saleDate: v }))}
          {f("Land area", sale.landArea ?? "", (v) => onSale({ landArea: v }))}
          <div className="block">
            <span className="text-sm font-medium text-slate-700">Is the property leased?</span>
            <div className="mt-1 flex gap-2">
              <button type="button" className={"rounded px-4 py-2 text-sm " + (lease ? "bg-slate-800 text-white" : "border border-slate-300")} onClick={() => onIncludeLease(true)}>Yes</button>
              <button type="button" className={"rounded px-4 py-2 text-sm " + (!lease ? "bg-slate-800 text-white" : "border border-slate-300")} onClick={() => onIncludeLease(false)}>No</button>
            </div>
          </div>
          {lease ? (
            <>
              <div className="border-t pt-3 text-sm font-semibold text-slate-600">Lease details</div>
              {f(`Area (${areaBasis})`, lease.nla, (v) => onLease({ nla: v }))}
              {f("Lease start date", lease.date, (v) => onLease({ date: v }))}
              {f("Term and options", lease.term, (v) => onLease({ term: v }))}
              {f("How long to lease", "", () => {})}
              {f("Outgoings", lease.outgoings, (v) => onLease({ outgoings: v }))}
              {f("Incentives", lease.incentives, (v) => onLease({ incentives: v }))}
              {f("Agreed rent $/m²", lease.netRentPerM2, (v) => onLease({ netRentPerM2: v }))}
            </>
          ) : null}
          {f("Passing rent", sale.passingRent ?? "", (v) => onSale({ passingRent: v }))}
          {f("Market rent", sale.marketRent ?? "", (v) => onSale({ marketRent: v }))}
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Notes</span>
            <textarea className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-base min-h-[8rem]" value={sale.comments ?? ""} onChange={(e) => onSale({ comments: e.target.value })} />
          </label>
        </div>
        <div className="mt-4 text-right">
          <button type="button" className="rounded bg-slate-800 px-4 py-2 text-sm text-white" onClick={onClose}>Save and close</button>
        </div>
      </div>
    </div>
  );
}
