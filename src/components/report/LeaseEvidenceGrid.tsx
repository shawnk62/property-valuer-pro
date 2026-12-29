/**
 * Lease evidence grid for commercial / industrial Shawn Full.
 * Column-per-comparable layout matching the sales comparison table.
 * No sale price and no yield. Subject facts come from the inspection form.
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { EvidenceSummaryOverrides, InspectionValues, ReportMeta } from "@/lib/report/types";
import { attachComparablePhoto } from "@/lib/report/attachComparablePhoto";
import { areaBasisLabel } from "@/lib/report/areaBasis";
import { RELATIVITY_OPTIONS, relativitySelectClass, type Relativity } from "@/lib/report/adjustmentGrid";
import type { ComparableSale } from "@/lib/report/types";
import { ensureSaleAdjustments } from "@/lib/report/adjustmentGrid";
import { CommercialEvidenceSummaryEditor } from "@/components/report/CommercialEvidenceSummaryEditor";
import { ComparableSheet } from "@/components/report/ComparableSheet";
import {
  effectiveLeaseSheet,
  leaseFromSheetPatch,
  normAddr,
  sheetPersistFieldsFromLease,
} from "@/components/report/comparableSheetHelpers";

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
function num(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}
function formatCurrency(raw: string): string {
  const n = num(raw);
  if (n == null) return raw.trim();
  return n.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
}


export interface LeaseComp {
  id: string;
  address: string;
  date: string;
  nla: string;
  landArea?: string;
  landUnit?: "m2" | "ha";
  netRentPerM2: string;
  term: string;
  incentives: string;
  outgoings: string;
  notes: string;
  proximity?: string;
  photoUrl?: string;
  photoLocalKey?: string;
  photoStoragePath?: string;
  clearHeight?: string;
  loading?: string;
  officeRatio?: string;
  condition?: string;
  quality?: string;
  hardstand?: string;
  rateAdjustments?: Record<string, string>;
  adjustments?: Record<string, { relativity: string; amount?: number; detail?: string }>;
  agentName?: string;
  agency?: string;
  tenantUse?: string;
  timeToLease?: string;
  rentBasis?: "net" | "gross";
  /** When set, this lease is also present in the sales comparison grid. */
  linkedSaleId?: string;
  leaseAmount?: string;
  description?: string;
  extraPhotos?: Array<{ url: string; include?: boolean }>;
  includeSheet?: boolean;
  acceptedFields?: Record<string, boolean>;
  fieldOverrides?: Record<string, string>;
  verificationLink?: string;
  summaryOverrides?: EvidenceSummaryOverrides;
  omitFromReport?: boolean;
}

function blank(): LeaseComp {
  return {
    id: crypto.randomUUID(),
    address: "",
    date: "",
    nla: "",
    landArea: "",
    landUnit: "m2",
    netRentPerM2: "",
    term: "",
    incentives: "",
    outgoings: "",
    notes: "",
    proximity: "",
    photoUrl: "",
    clearHeight: "",
    loading: "",
    officeRatio: "",
    condition: "",
    hardstand: "",
  };
}

export function LeaseEvidenceGrid({
  values,
  meta,
  onMeta,
  subjectPhotoUrl,
  inspectionId,
  sales,
  onSales,
}: {
  values: InspectionValues;
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
  subjectPhotoUrl?: string;
  inspectionId?: string;
  sales?: ComparableSale[];
  onSales?: (next: ComparableSale[]) => void;
}) {
  const comps = meta.ciLeaseComps ?? [];
  const visibleComps = comps.filter((c) => c.omitFromReport !== true);
  const archivedComps = comps.filter((c) => c.omitFromReport === true);
  const [expandedNotesId, setExpandedNotesId] = useState<string | null>(null);
  const [agentCallId, setAgentCallId] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoTargetRef = useRef<string | null>(null);
  const subjectAddress = [values["prop_address"], values["prop_suburb"]].filter(Boolean).join(", ") || "Subject";
  const subjectLand = String(values["prop_usable_sitearea"] ?? values["prop_sitearea"] ?? "");
  const subjectBuilding = String(values["comm_nla"] ?? values["comm_gba"] ?? "");
  const subjectClear = String(values["comm_clear_height"] ?? "");
  const subjectHardstand = String(values["comm_hardstand"] ?? "");
  const subjectLoading = String(values["comm_loading_config"] ?? "");
  const subjectOfficeRaw = String(values["comm_office_split"] ?? "");
  const subjectOffice = /\d|%|office/i.test(subjectOfficeRaw) ? subjectOfficeRaw : "";
  const subjectCondition = String(values["overall_cond"] ?? "");


  async function attachLeasePhoto(compId: string, file: File) {
    if (!inspectionId) return;
    try {
      const result = await attachComparablePhoto({ inspectionId, photoId: `lease-${compId}-front`, file });
      update(compId, { photoUrl: result.photoUrl, photoLocalKey: result.photoLocalKey, photoStoragePath: result.photoStoragePath });
      toast[result.synced ? "success" : "message"](result.synced ? "Photo attached and synced" : "Photo saved on this device only");
      const comp = comps.find((c) => c.id === compId);
      if (comp && sales) {
        const match = sales.find((s) => normAddr(s.address) === normAddr(comp.address) && s.address.trim());
        if (match && onSales) {
          toast.message("Matching sale found", { action: { label: "Also apply to sale", onClick: () => {
            onSales(sales!.map((s) => s.id === match.id ? { ...s, photoUrl: result.photoUrl, photoLocalKey: result.photoLocalKey, photoStoragePath: result.photoStoragePath } : s));
            toast.success("Applied to sale");
          }}});
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read photo");
    }
  }

  function update(id: string, patch: Partial<LeaseComp>) {
    onMeta({
      ciLeaseComps: comps.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function move(id: string, direction: -1 | 1) {
    const visible = comps.filter((c) => c.omitFromReport !== true);
    const idx = visible.findIndex((c) => c.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= visible.length) return;
    const a = visible[idx];
    const b = visible[target];
    const next = [...comps];
    const ia = next.findIndex((c) => c.id === a.id);
    const ib = next.findIndex((c) => c.id === b.id);
    [next[ia], next[ib]] = [next[ib], next[ia]];
    onMeta({ ciLeaseComps: next });
  }

  function archive(id: string) {
    update(id, { omitFromReport: true });
  }

  function toggleInSales(comp: LeaseComp, on: boolean) {
    if (!onSales || !sales) return;
    if (on) {
      const saleId = comp.linkedSaleId || `sale-${Math.random().toString(36).slice(2, 10)}`;
      const fromLease: ComparableSale = ensureSaleAdjustments({
        id: saleId,
        address: comp.address,
        saleDate: comp.date,
        salePrice: comp.leaseAmount || "",
        landArea: comp.landArea ?? "",
        landUnit: comp.landUnit ?? "m2",
        gla: comp.nla,
        comments: comp.notes,
        ...(comp.proximity !== undefined ? { proximity: comp.proximity } : {}),
        ...(comp.photoUrl !== undefined ? { photoUrl: comp.photoUrl } : {}),
        ...(comp.photoLocalKey !== undefined ? { photoLocalKey: comp.photoLocalKey } : {}),
        ...(comp.photoStoragePath !== undefined ? { photoStoragePath: comp.photoStoragePath } : {}),
        ...(comp.clearHeight !== undefined ? { clearHeight: comp.clearHeight } : {}),
        ...(comp.loading !== undefined ? { loading: comp.loading } : {}),
        ...(comp.officeRatio !== undefined ? { officeRatio: comp.officeRatio } : {}),
        ...(comp.condition !== undefined ? { condition: comp.condition } : {}),
        ...(comp.quality !== undefined ? { quality: comp.quality } : {}),
        ...(comp.hardstand !== undefined ? { hardstand: comp.hardstand } : {}),
        ...(comp.leaseAmount !== undefined ? { passingRent: comp.leaseAmount } : {}),
        marketRent: comp.netRentPerM2 && comp.nla ? String(Number(comp.netRentPerM2) * Number(comp.nla.replace(/[^0-9.]/g, "")) || "") : "",
      });
      Object.assign(fromLease, sheetPersistFieldsFromLease(comp));
      const exists = sales.some((s) => s.id === saleId);
      onSales(exists ? sales.map((s) => (s.id === saleId ? { ...s, ...fromLease } : s)) : [...sales, fromLease]);
      update(comp.id, { linkedSaleId: saleId });
    } else if (comp.linkedSaleId) {
      onSales(sales.filter((s) => s.id !== comp.linkedSaleId));
      update(comp.id, { linkedSaleId: undefined });
    }
  }

  function remove(id: string) {
    if (!window.confirm("Delete this lease comparable from the working file?")) return;
    onMeta({ ciLeaseComps: comps.filter((c) => c.id !== id) });
  }

  return (
    <div className="mt-2">
      <div className="text-sm font-semibold text-slate-700 mb-1">Lease evidence</div>
      <p className="text-xs text-slate-500 mb-2">
        Subject facts are from the inspection. Enter lease details. Adopt a net equivalent market rent from the evidence.
      </p>
      <button
        type="button"
        onClick={() => onMeta({ ciLeaseComps: [...comps, blank()] })}
        className="mb-2 rounded-md border border-input bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
      >
        Add lease comparable
      </button>
      <input ref={photoInputRef} type="file" accept="image/*" className="sr-only" onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = photoTargetRef.current;
          if (file && targetId) void attachLeasePhoto(targetId, file);
        }} />
      {comps.length === 0 ? (
        <p className="text-xs text-slate-400 mb-2">No lease comparables yet.</p>
      ) : visibleComps.length > 0 ? (
        <>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="sticky left-0 z-20 bg-white py-1 pr-2 min-w-[6rem]">Item</th>
                <th className="sticky left-[6rem] z-20 bg-white py-1 pr-2 min-w-[8rem]">
                  <div className="text-xs font-medium text-foreground">{subjectAddress}</div>
                  <div className="text-[0.6rem] text-slate-400">Subject</div>
                </th>
                {visibleComps.map((c, idx, arr) => (
                  <th key={c.id} className="py-1 pr-2 min-w-[8rem]">
                    <div className="text-[0.65rem] font-semibold text-slate-500 uppercase">Lease {idx + 1}</div>
                    <input
                      className="w-full border border-slate-300 rounded px-1 py-0.5 text-xs font-medium text-foreground"
                      value={c.address}
                      placeholder="Lease address"
                      onChange={(e) => update(c.id, { address: e.target.value })}
                    />
                    <div className="mt-0.5 flex gap-1 text-[0.65rem] font-normal">
                      <button type="button" className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-slate-600" onClick={() => setAgentCallId(c.id)}>Agent call</button>
                      <button type="button" disabled={idx === 0} className="text-slate-500 disabled:opacity-30" onClick={() => move(c.id, -1)}>←</button>
                      <button type="button" disabled={idx === arr.length - 1} className="text-slate-500 disabled:opacity-30" onClick={() => move(c.id, 1)}>→</button>
                      <button type="button" className="text-slate-500" onClick={() => archive(c.id)} title="Hold in working file">Archive</button>
                      <button type="button" className="text-red-500" onClick={() => remove(c.id)}>×</button>
                    </div>
                    <label className="mt-1 flex items-center gap-1 text-[0.65rem] text-slate-600">
                      <input type="checkbox" checked={Boolean(c.linkedSaleId)} onChange={(e) => toggleInSales(c, e.target.checked)} />
                      Also in sales comparison
                    </label>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Photo</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">
                  {subjectPhotoUrl ? <img src={subjectPhotoUrl} alt="Subject" className="w-full max-h-28 rounded object-contain bg-slate-50" /> : "—"}
                </td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    {c.photoUrl ? (
                      <div className="relative">
                        <img src={c.photoUrl} alt={c.address} className="w-full max-h-28 rounded object-contain bg-slate-50" />
                        <button type="button" className="absolute right-0.5 top-0.5 rounded bg-white/90 px-1 text-[0.6rem] text-red-600" onClick={() => update(c.id, { photoUrl: "" })}>Remove</button>
                      </div>
                    ) : (
                      <div role="button" tabIndex={0} className="flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded border border-dashed border-slate-300 text-[0.65rem] text-slate-400 hover:bg-slate-50" onClick={(e) => { if ((e.target as HTMLElement).tagName === "BUTTON") return; (e.currentTarget as HTMLElement).focus(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); } }} onPaste={(e) => { const f = imageFileFromClipboard(e); if (f) { e.preventDefault(); e.stopPropagation(); void attachLeasePhoto(c.id, f); return; } e.preventDefault(); e.stopPropagation(); void (async () => { try { if (!navigator.clipboard?.read) { toast.error("Paste not available — tap the tile, then paste, or choose a file."); return; } const items = await navigator.clipboard.read(); for (const item of items) { for (const type of item.types) { if (type.startsWith("image/")) { const blob = await item.getType(type); const file = new File([blob], "pasted.png", { type }); void attachLeasePhoto(c.id, file); return; } } } toast.error("No image on the clipboard"); } catch { toast.error("Could not read clipboard"); } })(); }}>
                        <span>Paste photo</span>
                        <button type="button" className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[0.6rem] text-slate-600" onClick={(e) => { e.stopPropagation(); photoTargetRef.current = c.id; photoInputRef.current?.click(); }}>Choose file</button>
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Proximity to Subject</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.proximity ?? ""} placeholder="e.g. 1.2 km N" onChange={(e) => update(c.id, { proximity: e.target.value })} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Lease date</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.date} onChange={(e) => update(c.id, { date: e.target.value })} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Lease amount</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => {
                  const linked = sales?.find(s => s.id === c.id);
                  const shown = c.leaseAmountManual ? (c.leaseAmount ?? "") : (linked?.passingRent || c.leaseAmount || "");
                  return (
                    <td key={c.id} className="py-1 pr-1">
                      <input
                        className="w-full border border-slate-300 rounded px-1 py-0.5"
                        value={shown}
                        onChange={(e) => {
                          const leaseAmount = e.target.value;
                          update(c.id, { leaseAmount, leaseAmountManual: true });
                          if (linked && onSales && sales) {
                            onSales(sales.map(s => s.id === c.id ? { ...s, passingRent: leaseAmount } : s));
                          }
                        }}
                        onBlur={(e) => {
                          const f = formatCurrency(e.target.value);
                          if (f !== e.target.value) {
                            update(c.id, { leaseAmount: f });
                            if (linked && onSales && sales) onSales(sales.map(s => s.id === c.id ? { ...s, passingRent: f } : s));
                          }
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Land area</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{subjectLand || "—"}</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <div className="flex gap-1">
                      <input
                        className="w-full border border-slate-300 rounded px-1 py-0.5"
                        value={c.landArea ?? ""}
                        onChange={(e) => update(c.id, { landArea: e.target.value })}
                      />
                      <select
                        className="border border-slate-300 rounded px-0.5 py-0.5 text-[0.65rem]"
                        value={c.landUnit ?? "m2"}
                        onChange={(e) => update(c.id, { landUnit: e.target.value as "m2" | "ha" })}
                      >
                        <option value="m2">m²</option>
                        <option value="ha">ha</option>
                      </select>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Building area</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">{subjectBuilding || "—"}</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <div className="flex items-center gap-1">
                      <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.nla} onChange={(e) => update(c.id, { nla: e.target.value })} />
                      <span className="text-slate-500 text-[0.65rem] whitespace-nowrap">m²</span>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Net rent $/m²</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => {
                  const linked = sales?.find(s => s.id === c.id);
                  const amount = c.leaseAmountManual ? num(c.leaseAmount) : num(linked?.passingRent || c.leaseAmount);
                  const area = num(c.nla);
                  const calculated = amount != null && area && area > 0 ? formatCurrency(String(amount / area)) : "";
                  const shown = c.netRentManual ? (c.netRentPerM2 ?? "") : (calculated || c.netRentPerM2 || "");
                  return (
                    <td key={c.id} className="py-1 pr-1">
                      <input
                        className="w-full border border-slate-300 rounded px-1 py-0.5"
                        value={shown}
                        onChange={(e) => update(c.id, { netRentPerM2: e.target.value, netRentManual: true })}
                        onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) update(c.id, { netRentPerM2: f }); }}
                        title={c.netRentManual ? "Manual override" : "Calculated from lease amount and area"}
                      />
                    </td>
                  );
                })}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Term</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.term} onChange={(e) => update(c.id, { term: e.target.value })} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Incentives</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.incentives} onChange={(e) => update(c.id, { incentives: e.target.value })} />
                  </td>
                ))}
              </tr>
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Outgoings</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <input className="w-full border border-slate-300 rounded px-1 py-0.5" value={c.outgoings} onChange={(e) => update(c.id, { outgoings: e.target.value })} />
                  </td>
                ))}
              </tr>
              {[
                { id: "quality", label: "Overall quality", subject: String(values["imp_quality"] ?? ""), key: "quality" as const },
                { id: "condition", label: "Overall condition", subject: subjectCondition, key: "condition" as const },
                { id: "clearHeight", label: "Clear height", subject: subjectClear, key: "clearHeight" as const },
                { id: "loading", label: "Loading", subject: subjectLoading, key: "loading" as const },
                { id: "officeRatio", label: "Office ratio", subject: subjectOffice, key: "officeRatio" as const },
                { id: "hardstand", label: "Hardstand", subject: subjectHardstand, key: "hardstand" as const },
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
                  {visibleComps.map((c) => (
                    <td key={c.id} className="py-1 pr-1">
                      <div className="flex flex-col gap-0.5">
                        <input
                          className="w-full border border-slate-300 rounded px-1 py-0.5"
                          value={(c[feature.key] as string | undefined) ?? ""}
                          placeholder={feature.label}
                          onChange={(e) => update(c.id, { [feature.key]: e.target.value })}
                        />
                        <select
                          className={relativitySelectClass(c.adjustments?.[feature.id]?.relativity)}
                          value={c.adjustments?.[feature.id]?.relativity ?? "similar"}
                          onChange={(e) => update(c.id, { adjustments: { ...(c.adjustments ?? {}), [feature.id]: { ...(c.adjustments?.[feature.id] ?? {}), relativity: e.target.value as Relativity } } })}
                        >
                          {RELATIVITY_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          <input
                            className="w-full border border-slate-300 rounded px-1 py-0.5"
                            value={c.rateAdjustments?.[feature.id] ?? ""}
                            placeholder="0"
                            onChange={(e) => update(c.id, { rateAdjustments: { ...(c.rateAdjustments ?? {}), [feature.id]: e.target.value } })}
                          />
                          <span className="text-slate-500 text-[0.65rem]">%</span>
                        </div>
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-b border-slate-100">
                <td className="sticky left-0 z-10 bg-white py-1 pr-2 text-slate-500 min-w-[6rem]">Notes</td>
                <td className="sticky left-[6rem] z-10 bg-white py-1 pr-2 min-w-[8rem]">—</td>
                {visibleComps.map((c) => (
                  <td key={c.id} className="py-1 pr-1">
                    <textarea
                      className={`border border-slate-300 rounded px-1 py-0.5 ${expandedNotesId === c.id ? "fixed inset-4 z-50 min-h-[50vh] bg-white shadow-lg" : "w-full min-h-[4rem]"}`}
                      value={c.notes}
                      onFocus={() => setExpandedNotesId(c.id)}
                      onBlur={() => setExpandedNotesId(null)}
                      onChange={(e) => update(c.id, { notes: e.target.value })}
                    />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        </>
      ) : null}
      {archivedComps.length > 0 ? (
        <div className="rounded-md border border-dashed border-border bg-muted/20 p-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground">
              Working file — omitted from report
            </h4>
            <p className="mt-1 text-xs text-muted-foreground">
              These leases stay on the job with notes, photos and adjustments. They
              are not printed and do not leave a gap in the grid. Tick Include on report
              to put one back.
            </p>
          </div>
          <ul className="space-y-2">
            {archivedComps.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-start gap-3 rounded border border-border bg-card p-2"
              >
                {c.photoUrl ? (
                  <img
                    src={c.photoUrl}
                    alt=""
                    className="h-14 w-16 shrink-0 rounded border border-border object-cover"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {c.address.trim() || "Untitled lease"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[c.date, c.leaseAmount || (c.netRentPerM2 ? `${c.netRentPerM2}/m²` : ""), c.nla ? `${c.nla} m²` : ""].filter(Boolean).join(" · ") ||
                      "No lease facts entered"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => update(c.id, { omitFromReport: false })}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    Include on report
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    className="rounded-md border border-input px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-destructive"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-2 flex items-center gap-3">
        <label className="flex items-center gap-1 text-xs">
          <span className="text-slate-500">Adopted net rent $/m²</span>
          <input
            className="w-20 border border-slate-300 rounded px-1 py-0.5"
            value={meta.ciAdoptedRentPerM2 ?? ""}
            onChange={(e) => onMeta({ ciAdoptedRentPerM2: e.target.value })} onBlur={(e) => { const f = formatCurrency(e.target.value); if (f !== e.target.value) onMeta({ ciAdoptedRentPerM2: f }); }}
          />
        </label>
      </div>
      <div className="mt-3">
        <div className="text-xs font-medium text-slate-600 mb-1">Lease evidence map</div>
        {meta.ciLeaseMapUrl ? (
          <div className="relative">
            <img src={meta.ciLeaseMapUrl} alt="Lease evidence map" className="max-h-48 w-full rounded object-contain bg-slate-50" />
            <button type="button" className="absolute right-1 top-1 rounded bg-white/90 px-1.5 py-0.5 text-[0.65rem] text-red-600" onClick={() => onMeta({ ciLeaseMapUrl: "" })}>Remove</button>
          </div>
        ) : (
          <label className="flex h-20 cursor-pointer items-center justify-center rounded border border-dashed border-slate-300 text-xs text-slate-400 hover:bg-slate-50">
            Add lease map
            <input type="file" accept="image/*" className="hidden" onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => onMeta({ ciLeaseMapUrl: String(reader.result ?? "") });
              reader.readAsDataURL(file);
            }} />
          </label>
        )}
      </div>
      {visibleComps.filter((c) => c.address || c.leaseAmount || c.netRentPerM2 || c.nla).map((c, idx) => (
        <ComparableSheet
          key={c.id}
          inspectionId={inspectionId}
          data={effectiveLeaseSheet(c, idx + 1, {
            sales,
            leases: comps,
            landSales: meta.ciLandSales,
          })}
          values={values}
          onChange={(patch) => update(c.id, leaseFromSheetPatch(c, patch))}
        />
      ))}
      <div className="mt-4">
        <CommercialEvidenceSummaryEditor
          kind="leases"
          leases={visibleComps}
          values={values}
          meta={meta}
          pools={{
            sales,
            leases: comps,
            landSales: meta.ciLandSales,
          }}
          onLeasePatch={(id, summaryOverrides) => update(id, { summaryOverrides })}
        />
      </div>
      {agentCallId ? (
        <AgentCallSheet
          comp={comps.find((c) => c.id === agentCallId)!}
          areaBasis={areaBasisLabel(values)}
          onChange={(patch) => update(agentCallId, patch)}
          onClose={() => setAgentCallId(null)}
        />
      ) : null}
    </div>
  );
}

function AgentCallSheet({
  comp,
  areaBasis,
  onChange,
  onClose,
}: {
  comp: LeaseComp;
  areaBasis: "NLA" | "GLA";
  onChange: (patch: Partial<LeaseComp>) => void;
  onClose: () => void;
}) {
  const field = (label: string, value: string, key: keyof LeaseComp, placeholder?: string) => (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <input
        className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-base"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-lg font-semibold text-slate-800">Agent call — {comp.address || "Lease"}</div>
          <button type="button" className="rounded border border-slate-300 px-3 py-1 text-sm" onClick={onClose}>Close</button>
        </div>
        <div className="space-y-3">
          {field("Agent name", comp.agentName ?? "", "agentName")}
          {field("Agency", comp.agency ?? "", "agency")}
          {field("Property use", comp.tenantUse ?? "", "tenantUse", "e.g. warehouse, office")}
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Land area</span>
            <div className="mt-1 flex gap-1">
              <input
                className="w-full rounded border border-slate-300 px-3 py-2 text-base"
                value={comp.landArea ?? ""}
                onChange={(e) => onChange({ landArea: e.target.value })}
              />
              <select
                className="rounded border border-slate-300 px-2 py-2 text-sm"
                value={comp.landUnit ?? "m2"}
                onChange={(e) => onChange({ landUnit: e.target.value as "m2" | "ha" })}
              >
                <option value="m2">m²</option>
                <option value="ha">ha</option>
              </select>
            </div>
          </label>
          {field(`Area (${areaBasis})`, comp.nla, "nla", "m²")}
          {field("Lease start date", comp.date, "date")}
          {field("Term and options", comp.term, "term", "e.g. 5 + 5")}
          {field("How long to lease", comp.timeToLease ?? "", "timeToLease", "e.g. 3 months")}
          {field("Outgoings", comp.outgoings, "outgoings")}
          {field("Incentives", comp.incentives, "incentives", "rent-free, fitout")}
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Rent basis</span>
            <select className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-base" value={comp.rentBasis ?? ""} onChange={(e) => onChange({ rentBasis: e.target.value as "net" | "gross" })}>
              <option value="">—</option>
              <option value="net">Net</option>
              <option value="gross">Gross</option>
            </select>
          </label>
          {field("Agreed rent $/m²", comp.netRentPerM2, "netRentPerM2")}
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Notes</span>
            <textarea className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-base" rows={3} value={comp.notes} onChange={(e) => onChange({ notes: e.target.value })} />
          </label>
        </div>
        <div className="mt-4 text-right">
          <button type="button" className="rounded bg-slate-800 px-4 py-2 text-sm text-white" onClick={onClose}>Save and close</button>
        </div>
      </div>
    </div>
  );
}
