import { Component, useEffect, useState, type ReactNode } from "react";
import {
  downloadBlob,
  generateValuationDocx,
  suggestedDocxFilename,
} from "@/lib/report/generateDocx";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { NarrativeSection } from "@/components/report/NarrativeSection";
import { PhotosSection } from "@/components/report/PhotosSection";
import { ReportPreview } from "@/components/report/ReportPreview";
import { SalesSection } from "@/components/report/SalesSection";
import { SubjectSection } from "@/components/report/SubjectSection";
import { FinalReconciliationSection } from "@/components/report/FinalReconciliationSection";
import { costApproachCalc, finalValueReasonStarter, marketApproachCalc } from "@/lib/report/commercialCalculations";
import { getSalesMissingYieldOverrideNote } from "@/lib/report/reportGenerators";
import { EditLockBanner } from "@/components/EditLockBanner";
import { useEditLock } from "@/hooks/useEditLock";
import { useReportDraft } from "@/hooks/useReportDraft";
import { inspectionStore } from "@/lib/inspection/storage";
import { isAppliedSignature, SignaturePad } from "@/components/SignaturePad";
import { get } from "@/lib/report/schema";
import { fillExamTocPages } from "@/lib/report/tocPages";
import { isShawnReportAssignment } from "@/lib/narrative/neighbourhoodAssist";
import { SHAWN_EXAM_STYLE } from "@/lib/report/shawnExamStyle";
import { getReportTypeConfig, isShawnExamType } from "@/lib/report/reportTypes";
import { resolveValuerProfile } from "@/lib/report/valuerProfiles";
import type { ReportDraft, ReportMeta } from "@/lib/report/types";

/**
 * Valuation company name printed in the bottom-left page margin.
 * Mirrors the company name each report style prints on its cover / signature.
 */
function printedValuationCompany(draft: ReportDraft): string {
  const assignment = get(draft.values, "prop_assignment");
  if (isShawnExamType(getReportTypeConfig(assignment).id) || /shawn/i.test(assignment)) {
    return SHAWN_EXAM_STYLE.firmName;
  }
  const profile = resolveValuerProfile(assignment);
  if (profile.id === "phil" || profile.id === "murray") return profile.firm;
  return (
    (draft.reportMeta.firmName || "").trim() ||
    get(draft.values, "insp_firm").trim() ||
    profile.firm
  );
}

/** Quote text as a CSS string literal (for generated content in @page margin boxes). */
function cssStringLiteral(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n\f]+/g, " ")
    .replace(/</g, "\\3c ");
  return '"' + escaped + '"';
}

function ValuersPanel({
  meta,
  onMeta,
  primaryName,
  disabled,
}: {
  meta: ReportMeta;
  onMeta: (patch: Partial<ReportMeta>) => void;
  primaryName: string;
  disabled?: boolean;
}) {
  const valuers = Array.isArray(meta.valuers) ? meta.valuers : [];
  function update(id: string, patch: Partial<(typeof valuers)[number]>) {
    onMeta({ valuers: valuers.map((v) => (v.id === id ? { ...v, ...patch } : v)) });
  }
  function add() {
    onMeta({
      valuers: [
        ...valuers,
        { id: crypto.randomUUID(), name: "", role: "Co-signatory", include: true },
      ],
    });
  }
  function remove(id: string) {
    onMeta({ valuers: valuers.filter((v) => v.id !== id) });
  }
  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-foreground">Additional valuers</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        The primary valuer is {primaryName || "the signing valuer"}. Add co-signatories here. Each included valuer prints a signature block.
      </p>
      {valuers.map((v) => (
        <div key={v.id} className="mt-3 rounded border border-slate-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={v.include !== false}
                onChange={(e) => update(v.id, { include: e.target.checked })}
              />
              Include on this report
            </label>
            <button type="button" className="text-xs text-red-600" onClick={() => remove(v.id)}>
              Remove
            </button>
          </div>
          <input
            className="mb-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
            value={v.name}
            placeholder="Valuer name"
            onChange={(e) => update(v.id, { name: e.target.value })}
          />
          <input
            className="mb-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
            value={v.role ?? ""}
            placeholder="Role, e.g. Co-signatory"
            onChange={(e) => update(v.id, { role: e.target.value })}
          />
          <input
            className="mb-2 w-full rounded border border-slate-300 px-2 py-1 text-sm"
            value={v.registration ?? ""}
            placeholder="Registration number (optional)"
            onChange={(e) => update(v.id, { registration: e.target.value })}
          />
          <SignaturePad
            value={v.signature ?? ""}
            height={100}
            disabled={disabled}
            onChange={(sig) => update(v.id, { signature: sig })}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="mt-3 rounded border border-input bg-card px-3 py-1.5 text-xs font-medium"
      >
        Add valuer
      </button>
    </div>
  );
}

const TABS = [
  { id: "subject", label: "Subject & purpose" },
  { id: "narrative", label: "Narrative" },
  { id: "photos", label: "Photos" },
  { id: "market", label: "Market evidence" },
  { id: "income", label: "Income approach" },
  { id: "cost", label: "Cost approach" },
  { id: "final", label: "Final reconciliation" },
  { id: "maps", label: "Maps" },
  { id: "signature", label: "Signature" },
  { id: "preview", label: "Preview" },
] as const;

type TabId = (typeof TABS)[number]["id"];

class SectionGuard extends Component<
  { children: ReactNode },
  { error: string }
> {
  state = { error: "" };

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: message || "This section failed to render." };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-md border border-amber-400 bg-amber-50 p-4 text-sm text-foreground">
          <p className="font-medium">This section hit an error and was stopped.</p>
          <p className="mt-1 text-xs text-muted-foreground">{this.state.error}</p>
          <button
            type="button"
            className="mt-3 rounded-md border border-input bg-card px-3 py-1 text-xs"
            onClick={() => this.setState({ error: "" })}
          >
            Show it again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ReportBuilder({ inspectionId }: { inspectionId: string }) {
  const navigate = useNavigate();
  const lock = useEditLock(inspectionId);
  const controller = useReportDraft(inspectionId, { readOnly: !lock.canEdit });
  const { draft, dirty, savedAt, save, loaded, loadError, setValue, setNarrative, setMeta } = controller;
  const primarySigned = isAppliedSignature(draft.values["sign_sig"]);
  const coValuers = (draft.reportMeta.valuers ?? []).filter((row) => row.include !== false && (row.name || row.signature));
  const coValuersSigned = coValuers.every((row) => isAppliedSignature(row.signature));
  const reportSigned = primarySigned && (coValuers.length === 0 || coValuersSigned);
  const editsLocked = !lock.canEdit || reportSigned;
  const reasonPending = (() => {
    const adopted = Number(String(draft.reportMeta.valueAmount ?? "").replace(/[^0-9.]/g, ""));
    const market = marketApproachCalc(draft.reportMeta, draft.values)?.adopted ?? draft.reportMeta.marketApproachValue;
    const income = draft.reportMeta.incomeApproachValue ?? draft.reportMeta.ciAdoptedValueOverride;
    const cost = costApproachCalc(draft.reportMeta)?.adopted ?? draft.reportMeta.costApproachValue;
    const indicated = [market, income, cost].map((n) => Number(String(n ?? "").replace(/[^0-9.]/g, ""))).filter((n) => n > 0);
    if (!(adopted > 0) || indicated.includes(adopted)) return false;
    const starter = finalValueReasonStarter(draft.reportMeta);
    const current = draft.narrative.finalValueReason ?? "";
    const edited = current.trim() !== "" && current.trim() !== starter.trim();
    return !(draft.reportMeta.finalValueReasonAccepted === true || edited);
  })();
  const [tab, setTab] = useState<TabId>("subject");
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (tab !== "preview") return;
    const t = window.setTimeout(() => fillExamTocPages(), 300);
    return () => window.clearTimeout(t);
  }, [tab, draft]);

  // Company name for the printed bottom-left margin box when printing via the browser (Ctrl/Cmd+P).
  const printCompany = loaded ? printedValuationCompany(draft) : "";
  useEffect(() => {
    if (!loaded) return;
    const root = document.documentElement;
    root.style.setProperty("--print-company", cssStringLiteral(printCompany));
    return () => {
      root.style.removeProperty("--print-company");
    };
  }, [loaded, printCompany]);

  const missingYieldNotes = getSalesMissingYieldOverrideNote(draft.sales, draft.reportMeta.ciLeaseComps);

  function blockIfMissingYieldOverrideNote(actionLabel: string): boolean {
    const missing = getSalesMissingYieldOverrideNote(controller.draft.sales, controller.draft.reportMeta.ciLeaseComps);
    if (missing.length === 0) return false;
    const list = missing.map((m) => `Sale ${m.index} (${m.address})`).join(", ");
    toast.error(
      `Manual yield override requires a short note before ${actionLabel}: ${list}. Add a note in the Sales tab or reset to the calculated yield.`,
    );
    return true;
  }

  async function handleDownloadWord() {
    if (blockIfMissingYieldOverrideNote("exporting to Word")) return;
    setDownloading(true);
    try {
      try {
        await save();
      } catch {
        /* still export current in-memory draft */
      }
      const blob = await generateValuationDocx(controller.draft);
      downloadBlob(blob, suggestedDocxFilename(controller.draft));
      toast.success("Word report downloaded");
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to generate Word report");
    } finally {
      setDownloading(false);
    }
  }

  /**
   * PDF via the browser print dialog of the live Preview sheet.
   * Must call window.print() synchronously in the click handler. Any setState,
   * toast, or await before print() drops the user-gesture token on iOS Safari
   * and the sheet opens without a Save-as-PDF destination.
   */
  function handleDownloadPdf() {
    if (blockIfMissingYieldOverrideNote("printing or exporting PDF")) return;
    const sheet = document.getElementById("report-preview-sheet");
    if (!sheet) {
      toast.error("Report preview is not ready. Open the Preview tab and try again.");
      return;
    }

    void save().catch(() => {});

    const previousTitle = document.title;
    const fileNo =
      typeof draft.values.insp_file_no === "string"
        ? draft.values.insp_file_no.trim()
        : "";
    const safeFileName = fileNo
      ? fileNo.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim()
      : "";
    document.title = safeFileName || "\u00A0";

    const pageStyle = document.createElement("style");
    pageStyle.setAttribute("data-ppv-page-numbers", "1");
    const companyLiteral = cssStringLiteral(printedValuationCompany(draft));
    pageStyle.textContent = `
      @page {
        size: A4 portrait;
        margin: 14mm 12mm 18mm 12mm;
        @top-left {
          content: "";
        }
        @top-right {
          content: "";
        }
        @bottom-left {
          content: ${companyLiteral};
          font-family: Arial, Helvetica, sans-serif;
          font-size: 10pt;
          color: #000;
        }
        @bottom-right {
          content: "Page " counter(page);
          font-family: Arial, Helvetica, sans-serif;
          font-size: 10pt;
          color: #000;
        }
      }
    `;
    document.head.appendChild(pageStyle);

    const restore = () => {
      document.title = previousTitle;
      pageStyle.remove();
      window.removeEventListener("afterprint", restore);
      window.removeEventListener("pageshow", restore);
      lock.endPrint();
      setPrinting(false);
    };
    window.addEventListener("afterprint", restore);
    window.addEventListener("pageshow", restore);

    lock.beginPrint();
    fillExamTocPages();
    window.print();
  }

  const heading =
    [get(draft.values, "prop_address"), get(draft.values, "prop_suburb")]
      .filter(Boolean)
      .join(", ") || "Untitled inspection";

  if (!loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading inspection…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-center">
        <div>
          <p className="text-sm text-muted-foreground">{loadError}</p>
          <Link to="/reports" className="mt-3 inline-block text-sm font-medium text-primary underline">
            Back to report workspace
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="no-print">
        <EditLockBanner
          checking={lock.checking}
          canEdit={lock.canEdit}
          heldBy={lock.heldBy}
          setupRequired={lock.setupRequired}
          onTakeOver={() => {
            void lock.takeOver().then(() => {
              toast.success("This device now has editing. You can change the report.");
            });
          }}
          onRefresh={() => void lock.refresh()}
        />
        {lock.canEdit && reportSigned ? (
          <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-foreground">
            All signatures are applied, so the report tabs are locked. Open the Signature tab and
            remove a signature to edit.
          </div>
        ) : lock.canEdit && primarySigned && coValuers.length > 0 && !coValuersSigned ? (
          <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-foreground">
            Your signature is applied. The report stays open until the co-valuer has signed.
          </div>
        ) : null}
      </div>
      <header className="no-print sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 items-center gap-4">
              {isShawnReportAssignment(String(draft.values["prop_assignment"] ?? "")) ||
              isShawnExamType(
                getReportTypeConfig(String(draft.values["prop_assignment"] ?? "")).id,
              ) ? (
                <img
                  src={SHAWN_EXAM_STYLE.logoSrc}
                  alt="Kelly & Company"
                  className="h-8 w-auto max-w-[10rem] shrink-0 object-contain object-left"
                />
              ) : (
                <img
                  src="/ppv-logo.jpeg"
                  alt="Peterson Property Valuations"
                  className="h-8 w-auto max-w-[7rem] shrink-0 object-contain object-left"
                />
              )}
              <nav className="flex items-center gap-x-4 text-sm">
                <Link
                  to="/reports"
                  className="whitespace-nowrap text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  &larr; Report workspace
                </Link>
                <Link
                  to="/inspect/$id"
                  params={{ id: inspectionId }}
                  className="whitespace-nowrap text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Inspection form
                </Link>
              </nav>
            </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="hidden max-w-[13rem] truncate text-sm text-muted-foreground xl:inline">
              {dirty
                ? "Unsaved changes"
                : savedAt
                  ? `Saved ${savedAt}`
                  : draft.photos.length || draft.sales.length || Object.values(draft.narrative).some((s) => String(s || "").trim())
                    ? "Saved report"
                    : "New draft"}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                const active = document.activeElement;
                if (active instanceof HTMLElement) active.blur();
                setSaving(true);
                void save()
                  .then(() => toast.success("Draft saved — available on all devices"))
                  .catch((err: unknown) =>
                    toast.error(err instanceof Error ? err.message : "Save failed"),
                  )
                  .finally(() => setSaving(false));
              }}
              className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save draft"}
            </button>
            <button
              type="button"
              disabled={duplicating}
              title="Create a full copy for another unit or house in the same complex"
              onClick={() => {
                void (async () => {
                  setDuplicating(true);
                  try {
                    try {
                      await save();
                    } catch {
                      /* still duplicate current cloud+local state best-effort */
                    }
                    const copy = await inspectionStore.duplicate(inspectionId);
                    toast.success("Saved as new job", {
                      description: "Update the unit/address on the new inspection, then continue the report.",
                    });
                    void navigate({
                      to: "/report/$inspectionId",
                      params: { inspectionId: copy.id },
                    });
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Could not save as new job",
                    );
                  } finally {
                    setDuplicating(false);
                  }
                })();
              }}
              className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60"
            >
              {duplicating ? "Copying…" : "Save as new job"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("preview");
                window.setTimeout(() => fillExamTocPages(), 50);
              }}
              className="rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Refresh preview
            </button>
            <button
              type="button"
              disabled={printing}
              onClick={handleDownloadPdf}
              className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60"
              title="Opens the system print sheet. On iPhone use the share icon on the preview to save a PDF."
            >
              {printing ? "Preparing PDF…" : "Download PDF"}
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadWord()}
              className="rounded-md border border-input bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60"
              title="Editable Word document (layout is approximate vs Preview)"
            >
              {downloading ? "Preparing Word…" : "Download Word"}
            </button>
          </div>
          </div>
          <h1 className="truncate text-lg font-semibold text-foreground">{heading}</h1>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
                tab === t.id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main
        className={`${tab === "preview" ? "bg-muted/50 py-8" : "py-8"}${
          !lock.canEdit || (reportSigned && tab !== "signature" && tab !== "preview")
            ? " pointer-events-none select-none opacity-70"
            : ""
        }`}
      >
        <div
          className={
            tab === "preview" ? "px-2 sm:px-6" : "mx-auto max-w-7xl px-4 sm:px-6"
          }
        >
          {tab === "subject" ? (
            <SectionGuard>
              <SubjectSection controller={controller} />
            </SectionGuard>
          ) : null}
          <div className={tab === "narrative" ? "" : "hidden"} aria-hidden={tab !== "narrative"}>
            <SectionGuard>
              <NarrativeSection controller={controller} />
            </SectionGuard>
          </div>
          {tab === "photos" ? (
            <SectionGuard>
              <PhotosSection controller={controller} />
            </SectionGuard>
          ) : null}
          {tab === "market" ? (
            <SectionGuard>
              <SalesSection controller={controller} panel="market" />
            </SectionGuard>
          ) : null}
          {tab === "income" ? (
            <SectionGuard>
              <SalesSection controller={controller} panel="income" />
            </SectionGuard>
          ) : null}
          {tab === "cost" ? (
            <SectionGuard>
              <SalesSection controller={controller} panel="cost" />
            </SectionGuard>
          ) : null}
          {tab === "final" ? (
            <SectionGuard>
              <FinalReconciliationSection controller={controller} />
            </SectionGuard>
          ) : null}
          {tab === "maps" ? (
            <SectionGuard>
              <SalesSection controller={controller} panel="maps" />
            </SectionGuard>
          ) : null}
          {tab === "signature" ? (
            <SectionGuard>
              <div className="mx-auto max-w-xl space-y-4 rounded-lg border border-border bg-card p-5">
                <h2 className="text-lg font-semibold text-foreground">Final signature</h2>
                <p className="text-sm text-muted-foreground">
                  Apply your signature to lock this report. Remove the signature to unlock and
                  edit again. Same signature is used on the inspection form sign-off.
                </p>
                {reasonPending ? (
                  <div className="rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-800">
                    The final figure is not one of the indicated values, and the reason has not been accepted.
                    <button type="button" className="ml-2 font-semibold underline" onClick={() => { setTab("final"); requestAnimationFrame(() => document.getElementById("final-value-reason")?.scrollIntoView({ behavior: "smooth", block: "center" })); }}>Go to the reason</button>
                  </div>
                ) : null}
                <SignaturePad
                  disabled={reasonPending}
                  value={
                    typeof draft.values["sign_sig"] === "string"
                      ? draft.values["sign_sig"]
                      : ""
                  }
                  onChange={(v) => {
                    setValue("sign_sig", v);
                    if (v) {
                      const waiting = (draft.reportMeta.valuers ?? []).some((row) => row.include !== false && (row.name || row.signature) && !isAppliedSignature(row.signature));
                      toast.success(waiting ? "Signature applied — waiting for the co-valuer" : "Signature applied — report locked");
                    } else {
                      toast.success("Signature removed — report unlocked");
                    }
                  }}
                />
                <ValuersPanel
                  meta={draft.reportMeta}
                  onMeta={setMeta}
                  primaryName={draft.reportMeta.valuerName || String(draft.values["insp_valuer"] ?? "")}
                  disabled={reasonPending}
                />
              </div>
            </SectionGuard>
          ) : null}
          {/* Always mounted so Download PDF never prints a blank page when another tab is active */}
          <div
            className={
              tab === "preview"
                ? "report-print-host"
                : "report-print-host hidden"
            }
            aria-hidden={tab !== "preview"}
          >
            <SectionGuard>
              <ReportPreview draft={draft} />
            </SectionGuard>
          </div>
        </div>
      </main>
    </div>
  );
}
