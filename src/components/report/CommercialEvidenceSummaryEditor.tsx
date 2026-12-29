import { PausedInput, PausedTextarea } from "./PausedTextarea";
import { findLinkedLeaseForSale, resolveSaleYield, syncSaleYieldPatch } from "@/lib/report/reportGenerators";
import {
  buildLeaseSummaryRow,
  buildSaleSummaryRow,
  patchSummaryOverride,
  printedLeases,
  type EvidenceSummaryKind,
  type EvidenceSummaryRow,
  type SummaryOverrideKey,
} from "./commercialEvidenceSummary";
import type { SheetPools } from "./comparableSheetHelpers";
import type {
  ComparableSale,
  EvidenceSummaryOverrides,
  InspectionValues,
  ReportMeta,
} from "@/lib/report/types";
import { salesOnReport } from "@/lib/report/types";

const SALE_HEADERS = [
  "No.",
  "Address",
  "Sale price",
  "Sale date",
  "Distance",
  "Building area",
  "Price/m² bldg",
  "Land area",
  "Price/m² land",
  "Indicated yield",
  "Overall rating",
] as const;

const LEASE_HEADERS = [
  "No.",
  "Address",
  "Date",
  "Distance",
  "Land area",
  "Building area",
  "Lease amount",
  "Rent/m²",
  "Basis",
  "Term",
] as const;

const COL_CLASSES = [
  "ci-col-num",
  "ci-col-address",
  "ci-col-price",
  "ci-col-date",
  "ci-col-bldg",
  "ci-col-bldg-rate",
  "ci-col-land",
  "ci-col-land-rate",
  "ci-col-yield",
  "ci-col-rating",
] as const;

const SALE_EDIT_KEYS: SummaryOverrideKey[] = [
  "price",
  "date",
  "proximity",
  "buildingArea",
  "pricePerM2Building",
  "landArea",
  "pricePerM2Land",
  "indicatedYield",
  "overallRating",
];
const LEASE_EDIT_KEYS: SummaryOverrideKey[] = [
  "date",
  "proximity",
  "landArea",
  "buildingArea",
  "price",
  "pricePerM2Building",
];

const INPUT_CLASS =
  "w-full min-w-0 rounded border border-slate-300 bg-white px-1 py-0.5 text-[0.7rem] text-slate-800";

function fieldValue(row: EvidenceSummaryRow, key: SummaryOverrideKey): string {
  return row[key] ?? "";
}

export function CommercialEvidenceSummaryEditor({
  kind,
  sales,
  leases,
  values,
  meta,
  pools,
  onSalePatch,
  onSaleYieldPatch,
  onLeasePatch,
}: {
  kind: EvidenceSummaryKind;
  sales?: ComparableSale[];
  leases?: NonNullable<ReportMeta["ciLeaseComps"]>;
  values: InspectionValues;
  meta: ReportMeta;
  pools: SheetPools;
  onSalePatch?: (id: string, summaryOverrides: EvidenceSummaryOverrides) => void;
  onSaleYieldPatch?: (id: string, patch: Partial<ComparableSale>) => void;
  onLeasePatch?: (id: string, summaryOverrides: EvidenceSummaryOverrides) => void;
}) {
  const records =
    kind === "sales"
      ? salesOnReport(sales).map((sale, idx) => ({
          row: buildSaleSummaryRow(sale, idx + 1, meta, pools),
          overrides: sale.summaryOverrides,
          sale,
        }))
      : printedLeases(leases).map((lease, idx) => ({
          row: buildLeaseSummaryRow(lease, idx + 1, values, meta, pools),
          overrides: lease.summaryOverrides,
          sale: undefined as ComparableSale | undefined,
        }));
  if (records.length === 0) return null;

  const headers = kind === "sales" ? SALE_HEADERS : LEASE_HEADERS;
  const title = kind === "sales" ? "Sales evidence summary" : "Lease evidence summary";
  const photoAlt = kind === "sales" ? "Comparable" : "Lease comparable";

  function commit(id: string, current: EvidenceSummaryOverrides | undefined, key: SummaryOverrideKey, value: string) {
    const next = patchSummaryOverride(current, key, value);
    if (kind === "sales") onSalePatch?.(id, next);
    else onLeasePatch?.(id, next);
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Figures fill from the comparable record, linked evidence and the subject’s indicated value.
          Every cell stays editable. Comments come from the full-page sheet description.
        </p>
      </div>
      <div className="overflow-x-auto">
        <div className="sales-evidence-list min-w-[52rem] space-y-3">
          {records.map(({ row, overrides, sale }) => (
            <table
              key={row.id}
              className="sales-evidence-item sales-evidence-ci w-full border-collapse text-[0.8125rem]"
            >
              <colgroup>
                {COL_CLASSES.map((cls) => (
                  <col key={cls} className={cls} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {headers.map((h) => (
                    <th
                      key={h}
                      className="border border-slate-300 bg-[#324758] px-2 py-1.5 text-left font-semibold text-white"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-300 px-2 py-1.5 align-top whitespace-nowrap font-semibold">
                    {row.number}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 align-top">{row.address || "—"}</td>
                  {(kind === "leases" ? LEASE_EDIT_KEYS : SALE_EDIT_KEYS).map((key) => {
                    if (kind === "sales" && key === "indicatedYield" && sale) {
                      const linked = findLinkedLeaseForSale(sale, pools.leases);
                      const resolved = resolveSaleYield(sale, linked);
                      return (
                        <td key={key} className="border border-slate-300 px-1 py-1 align-top">
                          <div className="space-y-1">
                            <PausedInput
                              className={`${INPUT_CLASS} ${resolved.isManualOverride ? "border-amber-400 bg-amber-50/60" : ""}`}
                              value={resolved.value}
                              onCommit={(value) => {
                                if (!onSaleYieldPatch) return;
                                const trimmed = value.trim();
                                if (!trimmed) {
                                  onSaleYieldPatch(sale.id, syncSaleYieldPatch(sale, { saleYieldManual: false, saleYieldOverrideNote: "" }, linked));
                                } else {
                                  onSaleYieldPatch(sale.id, { saleYield: trimmed.replace(/%$/, ""), saleYieldManual: true });
                                }
                              }}
                            />
                            {resolved.isManualOverride ? (
                              <div className="space-y-0.5">
                                <div className="flex items-center justify-between gap-1 text-[0.6rem]">
                                  <span className="font-medium text-amber-700">Override</span>
                                  {onSaleYieldPatch ? (
                                    <button
                                      type="button"
                                      className="text-slate-500 underline hover:text-slate-800"
                                      onClick={() => onSaleYieldPatch(sale.id, syncSaleYieldPatch(sale, { saleYieldManual: false, saleYieldOverrideNote: "" }, linked))}
                                    >
                                      Reset
                                    </button>
                                  ) : null}
                                </div>
                                <PausedInput
                                  className={`w-full min-w-0 rounded border px-1 py-0.5 text-[0.65rem] ${resolved.missingOverrideNote ? "border-amber-500 bg-amber-50" : "border-slate-300 bg-white"}`}
                                  value={sale.saleYieldOverrideNote ?? ""}
                                  placeholder="Short override note (required)"
                                  onCommit={(note) => onSaleYieldPatch?.(sale.id, { saleYieldOverrideNote: note })}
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
                    }
                    return (
                      <td key={key} className="border border-slate-300 px-1 py-1 align-top">
                        <PausedInput
                          className={INPUT_CLASS}
                          value={fieldValue(row, key)}
                          onCommit={(value) => commit(row.id, overrides, key, value)}
                        />
                      </td>
                    );
                  })}
                  {kind === "leases" ? (
                    <>
                      <td className="border border-slate-300 px-1 py-1 align-top">
                        <PausedInput className={INPUT_CLASS} value={fieldValue(row, "rentBasis") || "Ex GST"} onCommit={(value) => commit(row.id, overrides, "rentBasis", value)} />
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top">{row.term || "—"}</td>
                    </>
                  ) : null}
                </tr>
                <tr>
                  <td className="border border-slate-300 px-2 py-1.5 align-top" colSpan={2}>
                    {row.photoUrl ? (
                      <img
                        src={row.photoUrl}
                        alt={`${photoAlt} ${row.number}`}
                        className="mx-auto block h-auto max-h-36 w-full object-contain"
                      />
                    ) : (
                      <span className="text-[0.7rem] text-slate-400">No photo</span>
                    )}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 align-top" colSpan={kind === "leases" ? 8 : 9}>
                    <PausedTextarea
                      className="min-h-[5rem] w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[0.75rem] leading-relaxed text-slate-800"
                      value={row.comments}
                      placeholder="Comments (from the full-page sheet description)"
                      onCommit={(value) => commit(row.id, overrides, "comments", value)}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          ))}
        </div>
      </div>
    </div>
  );
}
