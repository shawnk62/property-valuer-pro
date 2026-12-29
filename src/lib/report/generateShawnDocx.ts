/**
 * Word export for Shawn reports. Follows the API/IVS valuation sequence
 * and matches ShawnExamPreview.tsx.
 */
import {
  AlignmentType,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { formatNarrativeDate, formatNarrativeDateOr } from "@/lib/report/dates";
import { SHAWN_EXAM_STYLE } from "@/lib/report/shawnExamStyle";
import { get } from "@/lib/report/schema";
import { formatCurrencyDisplay } from "@/lib/report/salesRelativity";
import {
  cadastralPhotosOnReport,
  clientAnnexGroupsOnReport,
  isMapAnnexPhoto,
  photoIsOnReport,
  salesOnReport,
  surveyPhotosOnReport,
  titlePhotosOnReport,
  type ReportDraft,
} from "@/lib/report/types";
import {
  buildAdoptedMetricsRows,
  buildCapRateCrossReference,
  CAP_RATE_JUSTIFICATION_HEADING,
  buildPurposeAndReliance,
  buildStandardAssumptions,
  effectiveCapRateJustification,
  effectiveLandValueConclusion,
  effectiveTitleAssumption,
  effectiveUsableSpace,
  findLinkedLeaseForSale,
  hasAdoptedMetricsContent,
  nonBlankExecutiveKeyMetrics,
  resolveSaleYield,
} from "@/lib/report/reportGenerators";
import { referencesForPrint } from "@/lib/report/references";
import {
  costApproachCalc,
  costIndication,
  formatCostLines,
  formatIncomeLines,
  incomeStatement,
  propertyIsLeased,
} from "@/lib/report/commercialCalculations";
import { isVacantLand } from "@/lib/inspection/visibility";
import { isImprovedCommercialOrIndustrial } from "@/lib/report/areaBasis";
import { narrativePrints } from "@/lib/narrative/neighbourhoodAssist";

const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const MARGIN = 1134;

function run(text: string, opts?: { bold?: boolean; italics?: boolean; size?: number }): TextRun {
  return new TextRun({
    text,
    bold: opts?.bold,
    italics: opts?.italics,
    size: opts?.size ?? 22,
    font: "Arial",
  });
}

function p(text: string, opts?: { bold?: boolean; italics?: boolean; size?: number; after?: number; before?: number; center?: boolean }): Paragraph {
  return new Paragraph({
    children: [run(text, opts)],
    alignment: opts?.center ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { after: opts?.after ?? 120, before: opts?.before ?? 0 },
  });
}

function heading(text: string): Paragraph {
  return p(text, { bold: true, size: 28, before: 360, after: 160 });
}

function sub(text: string): Paragraph {
  return p(text, { bold: true, size: 24, before: 240, after: 80 });
}

function prose(body: string): Paragraph[] {
  return body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => p(line, { after: 120 }));
}

export async function generateShawnDocx(draft: ReportDraft): Promise<Blob> {
  const m = draft.reportMeta;
  const v = draft.values;
  const n = draft.narrative;
  const address = [get(v, "prop_address"), get(v, "prop_suburb"), get(v, "prop_state"), get(v, "prop_postcode")]
    .filter(Boolean)
    .join(", ");
  const instructing = get(v, "instr_from_name") || get(v, "prop_owner") || "";
  const commercial = Boolean(String(v["prop_type_commercial"] ?? "").trim());
  const industrial = Boolean(String(v["prop_type_industrial"] ?? "").trim());
  const commercialOrIndustrial = commercial || industrial;
  const isLeasedProperty = propertyIsLeased(m) || /leased|tenanted/i.test(get(v, "comm_occupancy"));
  const interest =
    m.interestValued?.trim()
    || (isLeasedProperty ? "the fee simple interest subject to the existing lease(s)" : "the unencumbered fee simple");
  const gst =
    m.gstTreatment === "inclusive"
      ? "inclusive of GST"
      : m.gstTreatment === "not-applicable"
        ? "GST not being applicable"
        : "exclusive of GST";
  const autoReliance = buildPurposeAndReliance(v, m);
  const children: (Paragraph | Table)[] = [];

  // ---- Cover ----
  children.push(
    p(SHAWN_EXAM_STYLE.firmName, { bold: true, size: 32, center: true, after: 60 }),
    p("Valuation Report", { bold: true, size: 28, center: true, after: 200 }),
    p(address || "—", { bold: true, size: 24, center: true, after: 60 }),
    p(get(v, "prop_lotplan"), { center: true, after: 60 }),
    p(`Prepared for ${instructing || "the instructing party"}`, { center: true, after: 200 }),
  );

  if (m.valueAmount) {
    children.push(p(`Market Value: $${formatCurrencyDisplay(m.valueAmount)}`, { bold: true, size: 26, center: true, before: 200, after: 60 }));
  }
  if (m.valueDate) {
    children.push(p(`As at ${formatNarrativeDate(m.valueDate)}`, { center: true, after: 200 }));
  }

  // ---- Executive Summary (incl. Key Valuation Metrics) ----
  children.push(heading("Executive Summary"));
  if (n.executiveSummary?.trim()) children.push(...prose(n.executiveSummary));
  if (n.brief?.trim()) children.push(...prose(n.brief));
  const keyMetrics = nonBlankExecutiveKeyMetrics(v, m);
  if (keyMetrics.length > 0) {
    children.push(sub("Key Valuation Metrics"));
    for (const km of keyMetrics) {
      children.push(p(`${km.label}: ${km.value}`));
    }
  }

  // ---- 1. Basis of Value (incl. Purpose and Reliance) ----
  let secNo = 1;
  children.push(heading(`${secNo++}. Basis of Value`));
  children.push(sub("1.1 Instructions"));
  if (n.instructions?.trim()) children.push(...prose(n.instructions));
  children.push(sub("1.2 Valuation Standards"));
  children.push(p("The methodological framework for this valuation is grounded in the standards established by the International Valuation Standards Council (IVSC), the Australian Property Institute (API), and the Royal Institution of Chartered Surveyors (RICS). The basis of valuation is Market Value."));
  children.push(p(`The market value reported is ${gst}. The interest valued is ${interest}.`));
  children.push(sub("1.3 Valuer’s Interest"));
  children.push(p("The valuer declares that there is no pecuniary, professional or other interest that would constitute a conflict of interest or otherwise compromise the ability to provide an independent and unbiased valuation."));
  children.push(sub("1.4 Date of Valuation"));
  children.push(p(`The subject property was inspected on ${formatNarrativeDateOr(m.inspectionDate, "the date recorded in this report")}. The valuation is effective as at ${formatNarrativeDateOr(m.valueDate, "the date of valuation")} only.`));
  const relianceText = n.disclaimer?.trim() || get(v, "exam_limitations") || autoReliance.text;
  if (narrativePrints(m, "disclaimer", v) && relianceText) {
    children.push(sub("1.5 Purpose and Reliance"));
    children.push(...prose(relianceText));
  }

  // ---- 2. Title and Property Details ----
  children.push(heading(`${secNo++}. Title and Property Details`));
  children.push(sub("2.1 Property Description"));
  if (n.sitePhysical?.trim()) children.push(...prose(n.sitePhysical));
  children.push(sub("2.2 Title Particulars"));
  if (address) children.push(p(`Street address: ${address}`));
  if (get(v, "prop_lotplan")) children.push(p(`Real property description: ${get(v, "prop_lotplan")}`));
  if (get(v, "prop_title")) children.push(p(`Title reference: ${get(v, "prop_title")}`));
  if (get(v, "prop_owner")) children.push(p(`Registered owner: ${get(v, "prop_owner")}`));
  if (get(v, "prop_rights")) children.push(p(`Nature of interest: ${get(v, "prop_rights")}`));
  if (n.siteIdentification?.trim()) children.push(...prose(n.siteIdentification));
  if (n.encumbrancesSummary?.trim()) {
    children.push(p(`Easements, encumbrances and restrictions: ${n.encumbrancesSummary.trim()}`));
  }
  const titleAssump = effectiveTitleAssumption(m);
  if (!titleAssump.isDeleted && titleAssump.text.trim()) {
    children.push(p(titleAssump.text.trim()));
  }
  if (narrativePrints(m, "titleNotices", v) && n.titleNotices?.trim()) {
    children.push(p("Title notices", { bold: true }));
    children.push(...prose(n.titleNotices));
  }
  children.push(sub("2.3 Particulars of Land and Improvements"));
  if (n.servicesAmenities?.trim()) children.push(...prose(n.servicesAmenities));
  if (n.improvements?.trim()) children.push(...prose(n.improvements));
  if (commercialOrIndustrial) {
    if (n.occupancyOutgoings?.trim()) {
      children.push(p("Occupancy and Outgoings", { bold: true }));
      children.push(...prose(n.occupancyOutgoings));
    } else {
      const occ = String(v["comm_occupancy"] ?? "").trim();
      const rent = String(v["comm_passing_rent"] ?? "").trim();
      const out = String(v["comm_outgoings"] ?? "").trim();
      if (occ || rent || out) {
        children.push(p("Occupancy and Outgoings", { bold: true }));
        children.push(p([occ && `Occupancy is recorded as ${occ.toLowerCase()}.`, rent && `Passing rent is ${rent}.`, out && `Outgoings are recorded as ${out}.`].filter(Boolean).join(" ")));
      }
    }
  }

  // ---- 3. Planning Controls ----
  children.push(heading(`${secNo++}. Planning Controls`));
  if (n.zoningPurpose?.trim()) children.push(...prose(n.zoningPurpose));
  if (get(v, "prop_zoning")) children.push(p(`Zoning: ${get(v, "prop_zoning")}`));
  if (get(v, "prop_planning_scheme")) children.push(p(`Planning scheme: ${get(v, "prop_planning_scheme")}`));
  const rawOverlays = v["plan_overlays"];
  const overlayList = Array.isArray(rawOverlays)
    ? rawOverlays.map(String).filter(Boolean)
    : typeof rawOverlays === "string" && rawOverlays.trim()
      ? rawOverlays.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
      : [];
  if (overlayList.length > 0) {
    children.push(sub("Overlays"));
    children.push(p(`Recorded overlays: ${overlayList.join("; ")}.`));
    const mortgageOverlayNote = /mortgage|security|lending|finance/i.test(autoReliance.purpose)
      ? " For mortgage security purposes, the lender should verify the overlay extent and planning controls against the current planning scheme prior to relying on the security."
      : "";
    children.push(p(`The extent and planning impact of the recorded overlay(s) should be confirmed against the current planning scheme. Any portion of the site constrained or excluded by an overlay is valued as having restricted utility and not fully available for unconstrained development.${mortgageOverlayNote}`));
  }

  // ---- 4. Environmental Issues ----
  children.push(heading(`${secNo++}. Environmental Issues`));
  if (n.envIntro?.trim()) children.push(...prose(n.envIntro));
  if (n.acidSulphate?.trim()) children.push(...prose(n.acidSulphate));
  if (n.floodAssessment?.trim()) children.push(...prose(n.floodAssessment));
  if (n.noiseNuisances?.trim()) children.push(...prose(n.noiseNuisances));

  // ---- 5. Highest and Best Use ----
  if (narrativePrints(m, "highestBestUse", v) && n.highestBestUse?.trim()) {
    children.push(heading(`${secNo++}. Highest and Best Use`));
    children.push(...prose(n.highestBestUse));
  }

  // ---- 6. Locality and Location ----
  children.push(heading(`${secNo++}. Locality and Location`));
  if (n.location?.trim()) children.push(...prose(n.location));
  if (n.neighbourhood?.trim()) children.push(...prose(n.neighbourhood));
  if (n.amenities?.trim()) children.push(...prose(n.amenities));
  if (n.popularDestinations?.trim()) children.push(...prose(n.popularDestinations));

  // ---- 7. Market Commentary ----
  children.push(heading(`${secNo++}. Market Commentary`));
  if (n.marketAustralia?.trim()) children.push(...prose(n.marketAustralia));
  if (n.marketState?.trim()) children.push(...prose(n.marketState));
  if (n.marketRegion?.trim()) children.push(...prose(n.marketRegion));
  if (n.marketLocality?.trim()) children.push(...prose(n.marketLocality));
  if (commercialOrIndustrial && n.swotAnalysis?.trim()) {
    children.push(sub("SWOT Analysis"));
    children.push(...prose(n.swotAnalysis));
  }

  // ---- 8. Risk Assessment ----
  children.push(heading(`${secNo++}. Risk Assessment`));
  if (n.riskAnalysis?.trim()) children.push(...prose(n.riskAnalysis));

  // ---- 9. Valuation Approaches and Methods ----
  const valuationSection = secNo++;
  children.push(heading(`${valuationSection}. Valuation Approaches and Methods`));
  if (n.valuationApproach?.trim()) children.push(...prose(n.valuationApproach));

  // Market Approach
  const sales = salesOnReport(draft.sales);
  const marketApproachTitle = "Market Approach — Comparable Sales";
  const capJust = effectiveCapRateJustification(sales, m);
  const showCapJust = commercialOrIndustrial && !isVacantLand(v) && !capJust.isDeleted && Boolean(capJust.text.trim());
  const capCrossRef = showCapJust
    ? buildCapRateCrossReference(capJust, m.ciCapRate, `${valuationSection}, ${marketApproachTitle}`)
    : "";
  if (sales.length || n.salesComments?.trim()) {
    children.push(sub(marketApproachTitle));
    for (const [i, s] of sales.entries()) {
      const ry = resolveSaleYield(s, findLinkedLeaseForSale(s, m.ciLeaseComps));
      // Indicated yield prints only for improved commercial / industrial property.
      const yieldStr = isImprovedCommercialOrIndustrial(v) ? ry.valueWithBasis || ry.value : "";
      children.push(p(`${i + 1}. ${s.address || "—"} — ${s.salePrice || "—"} — ${s.saleDate || "—"}${yieldStr ? ` — Yield ${yieldStr}${ry.netIncomeDisplay ? ` (Net ${ry.netIncomeDisplay})` : ""}` : ""}`, { bold: true }));
      if (s.narrative?.trim()) children.push(...prose(s.narrative));
    }
    if (n.salesComments?.trim()) {
      children.push(p("Comments on comparable sales", { bold: true }));
      children.push(...prose(n.salesComments));
    }
  }

  if (showCapJust) {
    if (!(sales.length || n.salesComments?.trim())) children.push(sub(marketApproachTitle));
    children.push(p(CAP_RATE_JUSTIFICATION_HEADING, { bold: true }));
    children.push(...prose(capJust.text.trim()));
  }

  // Income Approach
  if (commercialOrIndustrial) {
    const vacant = isVacantLand(v);
    // Vacant land: only the land-rate metric applies (no rent, building or cap-rate metrics).
    const metricRows = m.adoptedMetrics?.deleted !== true
      ? buildAdoptedMetricsRows(sales, m).filter((r) => !vacant || r.key === "landValuePerM2")
      : [];
    const hasMetrics = hasAdoptedMetricsContent(metricRows);
    const income = incomeStatement(v, m);
    const incomeLines = formatIncomeLines(income).filter((l) => l.value !== "—");
    const hasIncomeSection = vacant
      ? hasMetrics
      : Boolean(
        n.leaseEvidence?.trim()
        || hasMetrics
        || incomeLines.length
        || n.capitalisationApproach?.trim()
        || n.dcfApproach?.trim(),
      );
    if (hasIncomeSection && vacant) {
      children.push(sub("Adopted metrics"));
      for (const r of metricRows) {
        children.push(p(`${r.label}: Range ${r.range || "—"} | Adopted ${r.adopted || "—"}${r.notes ? ` (${r.notes})` : ""}`));
      }
    } else if (hasIncomeSection) {
      children.push(sub("Income Approach"));
      if (n.leaseEvidence?.trim()) {
        children.push(p("Lease evidence", { bold: true }));
        children.push(...prose(n.leaseEvidence));
      }
      if (hasMetrics) {
        children.push(p("Adopted metrics", { bold: true }));
        for (const r of metricRows) {
          children.push(p(`${r.label}: Range ${r.range || "—"} | Adopted ${r.adopted || "—"}${r.notes ? ` (${r.notes})` : ""}`));
        }
      }
      if (incomeLines.length) {
        children.push(p("Income capitalisation calculation", { bold: true }));
        if (capCrossRef) children.push(p(capCrossRef));
        for (const line of incomeLines) {
          children.push(p(`${line.label}: ${line.value}`));
        }
      }
      if (n.capitalisationApproach?.trim()) {
        children.push(p("Capitalisation method", { bold: true }));
        if (!incomeLines.length && capCrossRef) children.push(p(capCrossRef));
        children.push(...prose(n.capitalisationApproach));
      }
      if (!incomeLines.length && !n.capitalisationApproach?.trim() && capCrossRef) {
        children.push(p(capCrossRef));
      }
      if (n.dcfApproach?.trim()) {
        children.push(p("Discounted cash flow method", { bold: true }));
        children.push(...prose(n.dcfApproach));
      }
    }
  }

  // Cost Approach
  const showCost =
    narrativePrints(m, "costApproach", v)
    && !isVacantLand(v)
    && Boolean(n.costApproach?.trim() || m.costApproach);
  if (showCost) {
    const landConc = effectiveLandValueConclusion(m);
    const usable = effectiveUsableSpace(v, m);
    const summationLines = [...(m.costApproach?.mainBuilding ?? []), ...(m.costApproach?.ancillary ?? [])].filter(
      (line) =>
        Boolean(
          String(line.area ?? "").trim()
          || String(line.rate ?? "").trim()
          || String(line.nominal ?? "").trim()
          || String(line.overrideValue ?? "").trim(),
        ),
    );
    const costCalc = costApproachCalc(m);
    const costInd = costIndication(v, m, costCalc?.land ?? null);
    const costIndLines = formatCostLines(costInd).filter((l) => l.value !== "—");
    const hasCostContent =
      (!landConc.isDeleted && landConc.text.trim().length > 0)
      || (!usable.isDeleted && usable.rows.length > 0)
      || summationLines.length > 0
      || costCalc != null
      || costIndLines.length > 0
      || Boolean(n.costApproach?.trim());

    if (hasCostContent) {
      children.push(sub("Cost Approach"));
      if (!landConc.isDeleted && landConc.text.trim()) {
        children.push(...prose(landConc.text.trim()));
      }
      if (!usable.isDeleted && usable.rows.length > 0) {
        children.push(p("Usable space summary", { bold: true }));
        const hasNotes = usable.rows.some((r) => Boolean(r.notes?.trim()));
        const cell = (text: string, opts?: { bold?: boolean; right?: boolean }) =>
          new TableCell({
            children: [
              new Paragraph({
                children: [run(text, { bold: opts?.bold, size: 18 })],
                alignment: opts?.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
              }),
            ],
          });
        const usableRows: TableRow[] = [
          new TableRow({
            children: [
              cell("Category", { bold: true }),
              cell("Area (m²)", { bold: true, right: true }),
              ...(hasNotes ? [cell("Notes", { bold: true })] : []),
            ],
          }),
          ...usable.rows.map(
            (r) =>
              new TableRow({
                children: [
                  cell(r.category),
                  cell(r.numericArea != null ? `${Math.round(r.numericArea).toLocaleString("en-AU")} m²` : (r.area || "—"), { right: true }),
                  ...(hasNotes ? [cell(r.notes || "")] : []),
                ],
              }),
          ),
          new TableRow({
            children: [
              cell("Total usable / recorded area", { bold: true }),
              cell(`${Math.round(usable.totalArea).toLocaleString("en-AU")} m²`, { bold: true, right: true }),
              ...(hasNotes ? [cell("")] : []),
            ],
          }),
        ];
        children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: usableRows }));
      }
      if (summationLines.length > 0 || costCalc != null) {
        children.push(p("Summation method", { bold: true, before: 160 }));
        const parseCostNum = (raw: string | undefined): number | null => {
          if (!raw) return null;
          const numVal = Number(String(raw).replace(/[^0-9.-]/g, ""));
          return Number.isFinite(numVal) ? numVal : null;
        };
        const fmtCostAud = (val: number | null): string =>
          val == null ? "—" : val.toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
        const calcLineVal = (line: { area?: string; rate?: string; depreciation?: string; nominal?: string; overrideValue?: string }): number | null => {
          const ov = parseCostNum(line.overrideValue);
          if (ov != null) return ov;
          const nom = parseCostNum(line.nominal);
          const a = parseCostNum(line.area);
          const r = parseCostNum(line.rate);
          const gross = nom ?? (a != null && r != null ? a * r : null);
          if (gross == null) return null;
          const dep = parseCostNum(line.depreciation);
          return dep != null ? gross * (1 - dep / 100) : gross;
        };
        const cell = (text: string, opts?: { bold?: boolean; right?: boolean }) =>
          new TableCell({
            children: [
              new Paragraph({
                children: [run(text, { bold: opts?.bold, size: 18 })],
                alignment: opts?.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
              }),
            ],
          });
        const sumRows: TableRow[] = [
          new TableRow({
            children: [
              cell("Component", { bold: true }),
              cell("Area / qty", { bold: true, right: true }),
              cell("Rate", { bold: true, right: true }),
              cell("Dep %", { bold: true, right: true }),
              cell("Depreciated $", { bold: true, right: true }),
            ],
          }),
          ...summationLines.map(
            (line) =>
              new TableRow({
                children: [
                  cell(line.name || "—"),
                  cell(line.area || "—", { right: true }),
                  cell(line.rate || line.nominal || "—", { right: true }),
                  cell(line.depreciation || "—", { right: true }),
                  cell(fmtCostAud(calcLineVal(line)), { right: true }),
                ],
              }),
          ),
        ];
        if (costCalc?.land) {
          sumRows.push(
            new TableRow({
              children: [
                cell("Assessed market vacant land value"),
                cell(m.costApproach?.landArea || "—", { right: true }),
                cell(m.costApproach?.landRate || "—", { right: true }),
                cell("—", { right: true }),
                cell(fmtCostAud(costCalc.land), { right: true }),
              ],
            }),
          );
        }
        if (costCalc) {
          sumRows.push(
            new TableRow({
              children: [
                cell("Total before rounding", { bold: true }),
                cell(""),
                cell(""),
                cell(""),
                cell(fmtCostAud(costCalc.calculated), { bold: true, right: true }),
              ],
            }),
          );
        }
        if (m.costApproach?.adoptedValue || costCalc) {
          const adoptedDisplay = formatCurrencyDisplay(m.costApproach?.adoptedValue || String(costCalc?.adopted ?? ""));
          sumRows.push(
            new TableRow({
              children: [
                cell(`Adopted, rounded to nearest ${Number(m.costRounding || 10000).toLocaleString("en-AU")}`, { bold: true }),
                cell(""),
                cell(""),
                cell(""),
                cell(adoptedDisplay ? `$${adoptedDisplay}` : "—", { bold: true, right: true }),
              ],
            }),
          );
        }
        children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: sumRows }));
      } else if (costIndLines.length > 0) {
        children.push(p("Cost approach calculation", { bold: true }));
        for (const line of costIndLines) {
          children.push(p(`${line.label}: ${line.value}`));
        }
      }
      if (n.costApproach?.trim()) children.push(...prose(n.costApproach));
    }
  }

  // Final Reconciliation (AFTER Market, Income, and Cost approaches)
  if (n.valueReconciliation?.trim() || n.finalValueReason?.trim()) {
    children.push(sub("Final Reconciliation of Value"));
    if (n.valueReconciliation?.trim()) children.push(...prose(n.valueReconciliation));
    if (n.finalValueReason?.trim()) children.push(...prose(n.finalValueReason));
  }

  // ---- Assumptions and Qualifications (before Valuation Result) ----
  const assumptionsText = n.assumptions?.trim() || get(v, "exam_assumptions") || buildStandardAssumptions();
  if (narrativePrints(m, "assumptions", v) && assumptionsText) {
    children.push(heading(`${secNo++}. Assumptions and Qualifications`));
    children.push(...prose(assumptionsText));
  }

  // ---- Valuation Result ----
  if (m.valueAmount || n.valuationResult?.trim()) {
    children.push(heading("Valuation Result"));
    if (n.valuationResult?.trim()) {
      children.push(...prose(n.valuationResult));
    } else if (m.valueAmount) {
      children.push(p(`It is my opinion that the market value of ${interest} in the subject property as at ${formatNarrativeDateOr(m.valueDate || get(v, "insp_date"), "[date of valuation]")} is $${formatCurrencyDisplay(m.valueAmount)}, ${gst}.`));
    }
  }

  // ---- References ----
  const refs = referencesForPrint(m, n.references, v, Object.values(n).join("\n"));
  if (narrativePrints(m, "references", v) && refs.length > 0) {
    children.push(heading(`${secNo++}. References`));
    for (const ref of refs) {
      const site = ref.site && ref.site.toLowerCase() !== ref.author.toLowerCase() ? `, ${ref.site}` : "";
      children.push(p(`${ref.author} ${ref.year}, ${ref.title}${site}, viewed ${ref.accessed}, <${ref.url}>.`));
    }
  }

  // ---- Annexures (only list items actually attached/present) ----
  const annexItems: string[] = [];
  if (draft.photos.some((ph) => photoIsOnReport(ph) && !isMapAnnexPhoto(ph) && ph.kind !== "title" && ph.kind !== "survey" && ph.kind !== "cadastral" && ph.kind !== "annex")) {
    annexItems.push("Subject photographs");
  }
  if (sales.some((s) => Boolean(s.photoUrl))) {
    annexItems.push("Comparable sale photographs");
  }
  if (draft.photos.some((ph) => photoIsOnReport(ph) && isMapAnnexPhoto(ph))) {
    annexItems.push("Maps");
  }
  if (cadastralPhotosOnReport(draft.photos).length > 0) {
    annexItems.push("Cadastral plan");
  }
  if (titlePhotosOnReport(draft.photos).length > 0) {
    annexItems.push("Title search / Certificate of Title");
  }
  if (surveyPhotosOnReport(draft.photos).length > 0) {
    annexItems.push("Survey plan");
  }
  for (const grp of clientAnnexGroupsOnReport(draft.photos)) {
    if (grp.title) annexItems.push(grp.title);
  }
  if (annexItems.length > 0) {
    children.push(heading(`${secNo++}. Annexures`));
    children.push(p(`The following annexures are attached to this report: ${annexItems.join(", ")}.`));
  }

  const doc = new Document({
    creator: SHAWN_EXAM_STYLE.firmName,
    sections: [
      {
        properties: {
          page: { size: { width: PAGE_WIDTH, height: PAGE_HEIGHT }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } },
        },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
