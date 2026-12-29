/**
 * Editable workspace editors for auto-generated report blocks:
 * - Capitalisation-rate justification block (Item 2)
 * - Adopted metrics summary table (Item 3)
 * - Cost-approach usable-space table & land-value conclusion (Item 4)
 *
 * Every manual edit/override is stored separately from the auto-generated output
 * so regenerating never silently overwrites the student's work, and every block
 * can be accepted, edited, reset, or deleted without affecting any other section.
 */
import { PausedInput, PausedTextarea } from "./PausedTextarea";
import {
  buildAdoptedMetricsRows,
  buildExecutiveKeyMetrics,
  buildUsableSpaceRows,
  effectiveCapRateJustification,
  effectiveLandValueConclusion,
  effectiveTitleAssumption,
  effectiveUsableSpace,
  hasAdoptedMetricsContent,
  STANDARD_TITLE_ASSUMPTION,
} from "@/lib/report/reportGenerators";
import type {
  AdoptedMetricKey,
  ComparableSale,
  ExecutiveMetricKey,
  InspectionValues,
  ReportMeta,
} from "@/lib/report/types";

export function CapRateJustificationEditor({
  sales,
  meta,
  onMeta,
}: {
  sales: ComparableSale[];
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const { text, autoText, isManual, isDeleted, isAccepted } = effectiveCapRateJustification(sales, meta);

  if (!autoText && !isManual && !isDeleted) {
    return null;
  }

  function patchBlock(patch: Partial<NonNullable<ReportMeta["capRateJustification"]>>) {
    onMeta({
      capRateJustification: {
        ...(meta.capRateJustification ?? {}),
        ...patch,
      },
    });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Capitalisation-rate justification block omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() => patchBlock({ deleted: false })}
        >
          Restore block
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Capitalisation-rate justification</h3>
          <p className="text-xs text-muted-foreground">
            Prints after the sales-evidence section.{" "}
            {isManual ? "Manual override active." : "Auto-generated from stored sales yields and qualitative adjustments."}
            {isAccepted ? " Accepted." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {!isAccepted ? (
            <button
              type="button"
              className="rounded border border-emerald-600/40 bg-emerald-50 px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
              onClick={() => patchBlock({ accepted: true, text: text || autoText })}
            >
              Accept
            </button>
          ) : (
            <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">Accepted</span>
          )}
          {isManual ? (
            <button
              type="button"
              className="rounded border border-input bg-background px-2 py-1 text-foreground hover:bg-muted"
              onClick={() => patchBlock({ manual: false, text: autoText, accepted: false })}
            >
              Reset to auto
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-background px-2 py-1 text-destructive hover:bg-destructive/10"
            onClick={() => patchBlock({ deleted: true })}
          >
            Delete block
          </button>
        </div>
      </div>
      <PausedTextarea
        value={text}
        onCommit={(next) => patchBlock({ text: next, manual: true, accepted: false })}
        placeholder="Capitalisation-rate justification paragraph…"
        className="min-h-[5.5rem] w-full rounded-md border border-input bg-background p-2 text-sm leading-relaxed"
      />
    </div>
  );
}

export function AdoptedMetricsEditor({
  sales,
  meta,
  onMeta,
}: {
  sales: ComparableSale[];
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const isDeleted = meta.adoptedMetrics?.deleted === true;
  const rows = buildAdoptedMetricsRows(sales, meta);
  const hasAnyOverride = rows.some((r) => r.isRangeOverridden || r.isAdoptedOverridden || r.isNotesOverridden);

  if (!hasAdoptedMetricsContent(rows) && !hasAnyOverride && !isDeleted) {
    return null;
  }

  function setOverride(key: AdoptedMetricKey, field: "range" | "adopted" | "notes", value: string) {
    const current = meta.adoptedMetrics?.overrides ?? {};
    const prevRow = current[key] ?? {};
    onMeta({
      adoptedMetrics: {
        ...(meta.adoptedMetrics ?? {}),
        overrides: {
          ...current,
          [key]: { ...prevRow, [field]: value },
        },
      },
    });
  }

  function resetAllOverrides() {
    onMeta({
      adoptedMetrics: {
        ...(meta.adoptedMetrics ?? {}),
        overrides: {},
      },
    });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Adopted metrics summary table omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() => onMeta({ adoptedMetrics: { ...(meta.adoptedMetrics ?? {}), deleted: false } })}
        >
          Restore table
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Adopted metrics summary</h3>
          <p className="text-xs text-muted-foreground">
            Drawn from stored sales, leasing and land records. Prints after sales and leasing evidence. Any cell may be overridden independently.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {hasAnyOverride ? (
            <button
              type="button"
              className="rounded border border-input bg-background px-2 py-1 text-foreground hover:bg-muted"
              onClick={resetAllOverrides}
            >
              Reset overrides
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-background px-2 py-1 text-destructive hover:bg-destructive/10"
            onClick={() => onMeta({ adoptedMetrics: { ...(meta.adoptedMetrics ?? {}), deleted: true } })}
          >
            Delete table
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100 text-left text-slate-700">
              <th className="px-2 py-1.5 font-semibold">Metric</th>
              <th className="px-2 py-1.5 font-semibold">Indicated range</th>
              <th className="px-2 py-1.5 font-semibold">Adopted figure</th>
              <th className="px-2 py-1.5 font-semibold">Notes (optional)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-slate-200">
                <td className="px-2 py-1.5 font-medium text-slate-700">{row.label}</td>
                <td className="px-1.5 py-1">
                  <PausedInput
                    className={`w-full rounded border px-1.5 py-1 text-xs ${row.isRangeOverridden ? "border-amber-400 bg-amber-50/50" : "border-slate-300 bg-white"}`}
                    value={row.range}
                    placeholder={row.autoRange}
                    onCommit={(v) => setOverride(row.key, "range", v)}
                  />
                </td>
                <td className="px-1.5 py-1">
                  <PausedInput
                    className={`w-full rounded border px-1.5 py-1 text-xs font-medium ${row.isAdoptedOverridden ? "border-amber-400 bg-amber-50/50" : "border-slate-300 bg-white"}`}
                    value={row.adopted}
                    placeholder={row.autoAdopted}
                    onCommit={(v) => setOverride(row.key, "adopted", v)}
                  />
                </td>
                <td className="px-1.5 py-1">
                  <PausedInput
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                    value={row.notes}
                    placeholder="Optional note"
                    onCommit={(v) => setOverride(row.key, "notes", v)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function UsableSpaceTableEditor({
  values,
  meta,
  onMeta,
}: {
  values: InspectionValues;
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const { rows, totalArea, isManual, isDeleted } = effectiveUsableSpace(values, meta);

  function patchUsable(patch: Partial<NonNullable<NonNullable<ReportMeta["costApproach"]>["usableSpace"]>>) {
    onMeta({
      costApproach: {
        ...(meta.costApproach ?? {}),
        usableSpace: {
          ...(meta.costApproach?.usableSpace ?? {}),
          ...patch,
        },
      },
    });
  }

  function updateRow(idx: number, field: "category" | "area" | "notes", value: string) {
    const base = rows.map((r, i) => {
      const row = { id: r.id, category: r.category, area: r.area, notes: r.notes ?? "" };
      return i === idx ? { ...row, [field]: value } : row;
    });
    patchUsable({ manual: true, rows: base });
  }

  function addRow() {
    const base = rows.map((r) => ({ id: r.id, category: r.category, area: r.area, notes: r.notes ?? "" }));
    base.push({ id: `custom-${Date.now()}`, category: "", area: "", notes: "" });
    patchUsable({ manual: true, rows: base });
  }

  function removeRow(idx: number) {
    const base = rows
      .filter((_, i) => i !== idx)
      .map((r) => ({ id: r.id, category: r.category, area: r.area, notes: r.notes ?? "" }));
    patchUsable({ manual: true, rows: base });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Usable-space summary table omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() => patchUsable({ deleted: false })}
        >
          Restore table
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">Usable space summary (before summation)</h4>
          <p className="text-[0.7rem] text-slate-500">
            {isManual ? "Manual override active." : "Auto-generated from stored area categories."} Every row is editable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100"
            onClick={addRow}
          >
            + Add category
          </button>
          {isManual ? (
            <button
              type="button"
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100"
              onClick={() => {
                const auto = buildUsableSpaceRows(values, meta).map((r) => ({ id: r.id, category: r.category, area: r.area, notes: r.notes ?? "" }));
                patchUsable({ manual: false, rows: auto });
              }}
            >
              Reset to auto
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-white px-2 py-0.5 text-destructive hover:bg-destructive/10"
            onClick={() => patchUsable({ deleted: true })}
          >
            Delete table
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">No area categories entered yet. Enter areas in the inspection or summation table below, or click “+ Add category”.</p>
      ) : (
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 text-left text-slate-600">
              <th className="py-1 pr-2">Category</th>
              <th className="w-28 py-1 pr-2 text-right">Area (m²)</th>
              <th className="py-1 pr-2">Notes</th>
              <th className="w-14 py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-b border-slate-200">
                <td className="py-1 pr-2">
                  <PausedInput
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
                    value={r.category}
                    placeholder="e.g. Warehouse"
                    onCommit={(v) => updateRow(i, "category", v)}
                  />
                </td>
                <td className="py-1 pr-2">
                  <PausedInput
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right text-xs"
                    value={r.area}
                    placeholder="0"
                    onCommit={(v) => updateRow(i, "area", v)}
                  />
                </td>
                <td className="py-1 pr-2">
                  <PausedInput
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
                    value={r.notes ?? ""}
                    placeholder="Optional"
                    onCommit={(v) => updateRow(i, "notes", v)}
                  />
                </td>
                <td className="py-1 text-right">
                  <button
                    type="button"
                    className="text-[0.7rem] text-slate-500 underline hover:text-destructive"
                    onClick={() => removeRow(i)}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            <tr className="bg-slate-100 font-semibold">
              <td className="py-1 pr-2">Total usable / recorded area</td>
              <td className="py-1 pr-2 text-right">{Math.round(totalArea).toLocaleString("en-AU")} m²</td>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

export function LandValueConclusionEditor({
  meta,
  onMeta,
}: {
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const { text, autoText, isManual, isDeleted, isAccepted } = effectiveLandValueConclusion(meta);

  if (!autoText && !isManual && !isDeleted) {
    return null;
  }

  function patchConclusion(patch: Partial<NonNullable<NonNullable<ReportMeta["costApproach"]>["landValueConclusion"]>>) {
    onMeta({
      costApproach: {
        ...(meta.costApproach ?? {}),
        landValueConclusion: {
          ...(meta.costApproach?.landValueConclusion ?? {}),
          ...patch,
        },
      },
    });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Land-value conclusion omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() => patchConclusion({ deleted: false })}
        >
          Restore conclusion
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">Land-value conclusion (from vacant land sales)</h4>
          <p className="text-[0.7rem] text-slate-500">
            {isManual ? "Manual override active." : "Auto-generated from stored vacant land sales and adopted land rate."}
            {isAccepted ? " Accepted." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {!isAccepted ? (
            <button
              type="button"
              className="rounded border border-emerald-600/40 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 hover:bg-emerald-100"
              onClick={() => patchConclusion({ accepted: true, text: text || autoText })}
            >
              Accept
            </button>
          ) : (
            <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">Accepted</span>
          )}
          {isManual ? (
            <button
              type="button"
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100"
              onClick={() => patchConclusion({ manual: false, text: autoText, accepted: false })}
            >
              Reset to auto
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-white px-2 py-0.5 text-destructive hover:bg-destructive/10"
            onClick={() => patchConclusion({ deleted: true })}
          >
            Delete
          </button>
        </div>
      </div>
      <PausedTextarea
        value={text}
        onCommit={(next) => patchConclusion({ text: next, manual: true, accepted: false })}
        placeholder="Land-value conclusion…"
        className="min-h-[4.5rem] w-full rounded border border-slate-300 bg-white p-2 text-xs leading-relaxed"
      />
    </div>
  );
}

export function ExecutiveKeyMetricsEditor({
  values,
  meta,
  onMeta,
}: {
  values: InspectionValues;
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const isDeleted = meta.executiveKeyMetrics?.deleted === true;
  const rows = buildExecutiveKeyMetrics(values, meta);
  const hasAnyOverride = rows.some((r) => r.isOverridden);

  function setOverride(key: ExecutiveMetricKey, nextValue: string) {
    const overrides = { ...(meta.executiveKeyMetrics?.overrides ?? {}) };
    overrides[key] = nextValue;
    onMeta({
      executiveKeyMetrics: {
        ...(meta.executiveKeyMetrics ?? {}),
        deleted: false,
        overrides,
      },
    });
  }

  function clearOverride(key: ExecutiveMetricKey) {
    const overrides = { ...(meta.executiveKeyMetrics?.overrides ?? {}) };
    delete overrides[key];
    onMeta({
      executiveKeyMetrics: {
        ...(meta.executiveKeyMetrics ?? {}),
        overrides,
      },
    });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Executive summary key metrics table omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() =>
            onMeta({
              executiveKeyMetrics: {
                ...(meta.executiveKeyMetrics ?? {}),
                deleted: false,
              },
            })
          }
        >
          Restore table
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-2 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Executive summary — key metrics table</h3>
          <p className="text-xs text-muted-foreground">
            Drawn automatically from stored valuation data; blank rows are omitted when printed. Manual edits are stored separately and preserved on regeneration.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {hasAnyOverride ? (
            <button
              type="button"
              className="rounded border border-input bg-background px-2 py-1 text-foreground hover:bg-muted"
              onClick={() =>
                onMeta({
                  executiveKeyMetrics: {
                    ...(meta.executiveKeyMetrics ?? {}),
                    overrides: {},
                  },
                })
              }
            >
              Reset all to auto
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-background px-2 py-1 text-destructive hover:bg-destructive/10"
            onClick={() =>
              onMeta({
                executiveKeyMetrics: {
                  ...(meta.executiveKeyMetrics ?? {}),
                  deleted: true,
                },
              })
            }
          >
            Delete table
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="py-1.5 pr-2 font-medium">Metric</th>
              <th className="py-1.5 pr-2 font-medium">Auto value</th>
              <th className="py-1.5 pr-2 font-medium">Printed value (override)</th>
              <th className="py-1.5 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-border/60">
                <td className="py-1.5 pr-2 font-medium text-foreground">{row.label}</td>
                <td className="py-1.5 pr-2 text-muted-foreground">{row.autoValue || "—"}</td>
                <td className="py-1.5 pr-2">
                  <PausedInput
                    value={row.isOverridden ? (meta.executiveKeyMetrics?.overrides?.[row.key] ?? "") : row.value}
                    placeholder={row.autoValue || "Blank (omitted)"}
                    onCommit={(val) => {
                      const trimmed = val.trim();
                      if (trimmed === row.autoValue) {
                        clearOverride(row.key);
                      } else {
                        setOverride(row.key, val);
                      }
                    }}
                    className={`w-full rounded border px-2 py-1 text-xs ${row.isOverridden ? "border-amber-400 bg-amber-50/60" : "border-input bg-background"}`}
                  />
                </td>
                <td className="py-1.5 text-right">
                  {row.isOverridden ? (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline hover:text-foreground"
                      onClick={() => clearOverride(row.key)}
                    >
                      Reset
                    </button>
                  ) : (
                    <span className="text-muted-foreground">Auto</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TitleAssumptionEditor({
  meta,
  onMeta,
}: {
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
}) {
  const { text, isManual, isDeleted } = effectiveTitleAssumption(meta);
  const isAccepted = meta.titleAssumption?.accepted === true;

  function patchBlock(patch: Partial<NonNullable<ReportMeta["titleAssumption"]>>) {
    onMeta({
      titleAssumption: {
        ...(meta.titleAssumption ?? {}),
        ...patch,
      },
    });
  }

  if (isDeleted) {
    return (
      <div className="flex items-center justify-between rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>Standard title-particulars assumption sentence omitted from report.</span>
        <button
          type="button"
          className="rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground hover:bg-muted"
          onClick={() => patchBlock({ deleted: false })}
        >
          Restore sentence
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-2 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Title particulars — standard assumption</h3>
          <p className="text-xs text-muted-foreground">
            Prints directly beneath the Title Particulars table.{" "}
            {isManual ? "Manual override active (preserved on regeneration)." : "Standard wording."}
            {isAccepted ? " Accepted." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {!isAccepted ? (
            <button
              type="button"
              className="rounded border border-emerald-600/40 bg-emerald-50 px-2 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
              onClick={() => patchBlock({ accepted: true, text: text || STANDARD_TITLE_ASSUMPTION })}
            >
              Accept
            </button>
          ) : (
            <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">Accepted</span>
          )}
          {isManual ? (
            <button
              type="button"
              className="rounded border border-input bg-background px-2 py-1 text-foreground hover:bg-muted"
              onClick={() => patchBlock({ manual: false, text: STANDARD_TITLE_ASSUMPTION, accepted: false })}
            >
              Reset to standard
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-destructive/40 bg-background px-2 py-1 text-destructive hover:bg-destructive/10"
            onClick={() => patchBlock({ deleted: true })}
          >
            Delete sentence
          </button>
        </div>
      </div>
      <PausedTextarea
        value={text}
        onCommit={(next) => patchBlock({ text: next, manual: true, accepted: false })}
        placeholder={STANDARD_TITLE_ASSUMPTION}
        className="min-h-[4rem] w-full rounded-md border border-input bg-background p-2 text-sm leading-relaxed"
      />
    </section>
  );
}
