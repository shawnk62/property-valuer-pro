import { Children, type ReactElement, type ReactNode } from "react";
import { australianiseSpelling } from "@/lib/report/australianEnglish";
import { formatNarrativeDate, formatNarrativeDateOr } from "@/lib/report/dates";
import { stripLeadingHeading } from "@/lib/report/printText";
import { BOILERPLATE } from "@/lib/report/boilerplate";
import {
  coverLotPlan,
  formatHbuVacant,
  formatPropertyType,
  formatSiteDimensions,
  formatUsableSiteAreaIfDifferent,
  get,
  hasValue,
  joinValues,
  labelFor,
  pick,
  PROPERTY_PLANNING_FIELDS,
  PROP_TYPE_FIELDS,
  valuedInterestPhrase,
} from "@/lib/report/schema";
import { A4DocumentAnnex } from "@/components/report/A4DocumentAnnex";
import { AdjustmentGridPrint } from "@/components/report/AdjustmentGridPrint";
import { SalesEvidenceSchedule } from "@/components/report/SalesEvidenceSchedule";
import { CommercialEvidenceSchedule } from "@/components/report/CommercialEvidenceSchedule";
import { isVacantLand } from "@/lib/inspection/visibility";
import { defaultPropertyDescription, isImprovedCommercialOrIndustrial } from "@/lib/report/areaBasis";
import {
  printAdjustmentGridEnabled,
  printSalesEvidenceEnabled,
} from "@/lib/report/adjustmentGrid";
import { MAP_SLOTS, PHOTO_SLOTS, annexPageLabel, cadastralPhotosOnReport, extraAnnexGroupsOnReport, isCadastralAnnexPhoto, isExtraAnnexPhoto, isMapAnnexPhoto, isSurveyAnnexPhoto, isTitleAnnexPhoto, photoIsOnReport, salesOnReport, surveyPhotosOnReport, titlePhotosOnReport, type ReportDraft } from "@/lib/report/types";
import {
  getReportTypeConfig,
  isJointFamilyLawPhilType,
  isMurrayReportType,
  isPhilReportType,
  isShawnExamType,
  purposeOfValuation,
} from "@/lib/report/reportTypes";
import { annexureById, resolveAnnexures, surveyPlanAnnexureLabel } from "@/lib/report/annexures";
import { narrativePrints } from "@/lib/narrative/neighbourhoodAssist";
import {
  buildPhilRemarks,
  buildMurrayRemarks,
  buildSummaryDescription,
  buildClientInstructions,
  executiveSummaryBriefText,
  isMurrayAssignment,
  section61PhysicalText,
  buildSiteIdentification,
} from "@/lib/report/narrative";
import { cleanSaleProse, formatCurrencyDisplay } from "@/lib/report/salesRelativity";
import { parseOverlayList } from "@/lib/report/overlays";
import { ShawnExamPreview } from "@/components/report/ShawnExamPreview";
import {
  letterheadFromProfile,
  resolveValuerProfile,
} from "@/lib/report/valuerProfiles";

/* ---------- primitives ---------- */

function Section({
  id,
  number,
  title,
  children,
}: {
  id: string;
  number: string;
  title: string;
  children: React.ReactNode;
}) {
  const items = Children.toArray(children);
  const first = items[0];
  const rest = items.slice(1);
  return (
    <section
      id={id}
      className={`report-section mt-8 scroll-mt-24${id === "sec-sales" ? " report-section-sales" : ""}`}
    >
      <div className="report-h-block">
        <h2 className="report-h2 report-heading-lead border-b border-[var(--rule)] pb-1 uppercase tracking-wide">
          <span className="mr-3 tabular-nums">{number}</span>
          {title}
        </h2>
        {first ? <div className="mt-3 space-y-3">{first}</div> : null}
      </div>
      {rest.length > 0 ? <div className="mt-3 space-y-3">{rest}</div> : null}
    </section>
  );
}

/** Template-aligned TOC entries. `fields` / narrative / sales drive visibility. */
type TocEntry = {
  id: string;
  number: string;
  title: string;
  /** Always shown (boilerplate-only sections). */
  always?: boolean;
  fields?: string[];
  /** Require non-empty narrative key. */
  narrativeKey?: keyof import("@/lib/report/types").ReportNarrative;
  /** Require at least one comparable sale. */
  requireSales?: boolean;
};

function getTocEntries(murray: boolean): TocEntry[] {
  if (murray) {
    return [
      {
        id: "sec-instructions",
        number: "1.",
        title: "Introduction",
        fields: ["prop_assignment", "prop_rights", "insp_date"],
      },
      {
        id: "sec-property",
        number: "2.",
        title: "Property Details",
        fields: [
          "prop_type_residential",
          "prop_type_commercial",
          "prop_type_industrial",
          "prop_type_rural",
          "prop_type_specialised",
          ...PROPERTY_PLANNING_FIELDS,
          "prop_address",
          "prop_suburb",
          "prop_state",
          "prop_postcode",
          "prop_lotplan",
          "prop_legal",
          "prop_title",
          "prop_parish",
          "prop_lga",
          "prop_owner",
          "prop_occupant",
        ],
      },
      {
        id: "sec-statutory",
        number: "3.",
        title: "Statutory Information",
        fields: [
          "prop_lga",
          "prop_site_value",
          "prop_sv_date",
          "prop_offered",
          "prop_offer_details",
          "prop_contract_price",
          "prop_contract_date",
          "prop_seller_owner",
          "prop_assistance",
          "prop_assistance_details",
        ],
      },
      {
        id: "sec-planning",
        number: "4.",
        title: "Town Planning",
        fields: ["prop_zoning", "prop_zoning_desc", "prop_zoning_comp", "prop_hbu"],
      },
      {
        id: "sec-location",
        number: "5.",
        title: "Location",
        fields: [
          "nbhd_description",
          "nbhd_market_conditions",
          "nbhd_location",
          "nbhd_builtup",
          "nbhd_growth",
          "nbhd_values",
          "nbhd_demand",
          "nbhd_marketing",
          "nbhd_price_range",
          "nbhd_age",
          "offsite_road_type",
          "offsite_road_surface",
          "offsite_carriageway",
          "offsite_kerb",
          "offsite_footpaths",
        ],
        narrativeKey: "location",
      },
      {
        id: "sec-site",
        number: "6.",
        title:
          "Site Details Including Council Overlays, Environmental & Other Matters",
        fields: [
          "prop_sitearea",
          "prop_areaunit",
          "prop_dimensions",
          "prop_shape",
          "prop_lot_position",
          "topo",
          "adj_props",
          "adj_props_interface",
          "adj_props_notes",
          "land",
          "va",
          "va_surface",
          "fence",
          "exc",
          "prop_view",
          "svc_water_type",
          "svc_sewer_type",
          "svc_elec_type",
          "svc_storm_type",
          "svc_tel_type",
          "prop_flood",
        ],
        narrativeKey: "sitePhysical",
      },
      {
        id: "sec-improvements",
        number: "7.",
        title: "Improvements",
        fields: [
          "imp_design",
          "imp_lowset",
          "imp_storeys",
          "imp_yearbuilt",
          "imp_effage",
          "imp_quality",
          "imp_gla",
          "ext",
          "win_mat",
          "win_type",
          "win_glaze",
          "rc",
          "rd",
          "foundations",
          "floor_structure",
          "flr",
          "overall_cond",
          "imp_rooms",
          "imp_beds",
          "imp_baths",
          "accom",
          "park",
          "anc",
        ],
        narrativeKey: "improvements",
      },
      { id: "sec-basis", number: "8.", title: "Basis of Valuation", always: true },
      { id: "sec-sales", number: "9.", title: "Sales Evidence", requireSales: true },
      {
        id: "sec-remarks",
        number: "10.",
        title: "Remarks",
        narrativeKey: "remarks",
        fields: ["other_notes", "defects_notes"],
      },
      {
        id: "sec-limitations",
        number: "11.",
        title: "Critical Assumptions & Limitations",
        always: true,
      },
      {
        id: "sec-valuation",
        number: "12.",
        title: "Valuation Assessment Statement",
        always: true,
      },
    ];
  }
  return [
{
    id: "sec-instructions",
    number: "1.",
    title: "Instructions and Purpose",
    fields: ["prop_assignment", "prop_rights", "insp_date"],
  },
  {
    id: "sec-property",
    number: "2.",
    title: "Property Details",
    fields: [
      "prop_type_residential",
      "prop_type_commercial",
      "prop_type_industrial",
      "prop_type_rural",
      "prop_type_specialised",
      ...PROPERTY_PLANNING_FIELDS,
      "prop_address",
      "prop_suburb",
      "prop_state",
      "prop_postcode",
      "prop_lotplan",
      "prop_legal",
      "prop_title",
      "prop_parish",
      "prop_lga",
      "prop_owner",
      "prop_occupant",
    ],
  },
  {
    id: "sec-statutory",
    number: "3.",
    title: "Statutory Information",
    fields: [
      "prop_lga",
      "prop_site_value",
      "prop_sv_date",
      "prop_offered",
      "prop_offer_details",
      "prop_contract_price",
      "prop_contract_date",
      "prop_seller_owner",
      "prop_assistance",
      "prop_assistance_details",
    ],
  },
  {
    id: "sec-planning",
    number: "4.",
    title: "Town Planning",
    fields: ["prop_zoning", "prop_zoning_desc", "prop_zoning_comp", "prop_hbu"],
  },
  {
    id: "sec-location",
    number: "5.",
    title: "Location",
    fields: [
      "nbhd_description",
      "nbhd_market_conditions",
      "nbhd_location",
      "nbhd_builtup",
      "nbhd_growth",
      "nbhd_values",
      "nbhd_demand",
      "nbhd_marketing",
      "nbhd_price_range",
      "nbhd_age",
      "offsite_road_type",
      "offsite_road_surface",
      "offsite_carriageway",
      "offsite_kerb",
      "offsite_footpaths",
    ],
  },
  {
    id: "sec-site",
    number: "6.",
    title: "Site Details",
    fields: [
      "prop_sitearea",
      "prop_areaunit",
      "prop_dimensions",
      "prop_shape",
      "prop_lot_position",
      "topo",
      "land",
      "va",
      "va_surface",
      "fence",
      "exc",
      "prop_view",
      "svc_water_type",
      "svc_sewer_type",
      "svc_elec_type",
      "svc_storm_type",
      "svc_tel_type",
      "prop_flood",
    ],
  },
  {
    id: "sec-improvements",
    number: "7.",
    title: "Improvements",
    fields: [
      "imp_design",
      "imp_lowset",
      "imp_storeys",
      "imp_yearbuilt",
      "imp_effage",
      "imp_quality",
      "imp_gla",
      "ext",
      "win_mat",
      "win_type",
      "win_glaze",
      "rc",
      "rd",
      "foundations",
      "floor_structure",
      "flr",
      "overall_cond",
    ],
    narrativeKey: "improvements",
  },
  {
    id: "sec-accommodation",
    number: "8.",
    title: "Accommodation – Fixtures and Fittings",
    fields: ["imp_rooms", "imp_beds", "imp_baths", "accom", "park", "anc"],
    narrativeKey: "accommodation",
  },
  {
    id: "sec-other",
    number: "9.",
    title: "Improvements – Other Valuation Issues",
    fields: ["other_notes", "defects_notes", "overall_site_cond"],
  },
  {
    id: "sec-environmental",
    number: "10.",
    title: "Environmental Matters",
    fields: ["prop_flood", "prop_flood_map", "prop_adverse_site"],
  },
  { id: "sec-basis", number: "11.", title: "Basis of Valuation", always: true },
  { id: "sec-sales", number: "12.", title: "Sales Evidence", requireSales: true },
  {
    id: "sec-remarks",
    number: "13.",
    title: "Remarks",
    narrativeKey: "remarks",
    fields: ["other_notes", "defects_notes"],
  },
  { id: "sec-limitations", number: "14.", title: "Limitations", always: true },
  { id: "sec-assumptions", number: "15.", title: "Critical Assumptions", always: true },
  { id: "sec-valuation", number: "16.", title: "Valuation Statement", always: true },
  ];
}

function sectionHasContent(
  entry: TocEntry,
  draft: ReportDraft,
): boolean {
  if (entry.always) return true;
  if (entry.requireSales) {
    return salesOnReport(draft.sales).some(
      (s) =>
        s.address.trim() ||
        s.saleDate.trim() ||
        s.salePrice.trim() ||
        s.landArea.trim() ||
        s.comments.trim() ||
        Boolean(s.narrative?.trim()),
    );
  }
  if (entry.narrativeKey) {
    const text = draft.narrative[entry.narrativeKey];
    if (typeof text === "string" && text.trim()) return true;
  }
  if (entry.fields?.length) {
    if (entry.fields.some((name) => hasValue(draft.values[name]))) return true;
  }
  // Meta dates count for instructions when values are sparse
  if (entry.id === "sec-instructions") {
    if (draft.reportMeta.inspectionDate.trim() || draft.reportMeta.valueDate.trim()) {
      return true;
    }
  }
  return false;
}

function TableOfContents({
  draft,
  murray,
}: {
  draft: ReportDraft;
  murray: boolean;
}) {
  const entries = getTocEntries(murray).filter((e) => sectionHasContent(e, draft));
  if (entries.length === 0) return null;

  return (
    <nav id="table-of-contents" className="report-toc mt-10" aria-label="Table of contents">
      <h2 className="report-h2 border-b border-[var(--rule)] pb-1 uppercase tracking-wide">
        Table of Contents
      </h2>
      <ol className="mt-4 space-y-1.5 text-[0.9375rem]">
        {entries.map((entry) => (
          <li key={entry.id} className="flex gap-2">
            <span className="w-8 shrink-0 tabular-nums text-[var(--page-foreground)]/70">
              {entry.number}
            </span>
            <a
              href={`#${entry.id}`}
              className="flex-1 border-b border-dotted border-[var(--rule)] pb-0.5 text-[var(--page-foreground)] no-underline transition-colors hover:text-primary hover:border-primary"
            >
              {entry.title}
            </a>
            <a href={`#${entry.id}`} className="exam-toc-page w-8 shrink-0 text-right tabular-nums" data-toc-id={entry.id}>
              <span className="toc-fallback" />
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <div className="report-keep-block">
      <h3 className="report-h2 text-[0.9375rem] font-semibold">{title}</h3>
      <div className="mt-1 space-y-2">{children}</div>
    </div>
  );
}

function Para({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="text-justify">{children}</p>;
}

function Prose({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <>
      {australianiseSpelling(text)
        .replace(/\r\n/g, "\n")
        .split(/\n{2,}/)
        .map((block) => block.replace(/[ \t]+\n/g, "\n").trim())
        .filter(Boolean)
        .map((block, i) => (
          <p key={i} className="report-prose-para text-justify whitespace-pre-line">
            {block}
          </p>
        ))}
    </>
  );
}

/**
 * Shared signature + name block for summary pages and closing statement.
 *
 * Layout matches a handwritten signature on a rule:
 * - Fixed-height stage; image bottom-aligned so trimmed ink sits on the line
 * - Rule drawn through the lower edge of the stage (pen-on-paper)
 * - Name tight under the rule
 */
function SignatureBlock({
  values,
  meta,
  className = "report-signature mt-8",
  showFirm = false,
}: {
  values: ReportDraft["values"];
  meta: ReportDraft["reportMeta"];
  className?: string;
  showFirm?: boolean;
}) {
  const sig =
    typeof values["sign_sig"] === "string" && values["sign_sig"].startsWith("data:image")
      ? values["sign_sig"]
      : "";
  const extras = (meta.valuers ?? []).filter((v) => v.include !== false && (v.name || v.signature));
  return (
    <div className={className}>
      {sig ? (
        <div className="report-sig-stage">
          <img src={sig} alt="Valuer signature" className="report-sig-image" />
          <div className="report-sig-line" aria-hidden />
        </div>
      ) : (
        <div className="report-sig-stage report-sig-stage--empty">
          <div className="report-sig-line" aria-hidden />
        </div>
      )}
      <p className="report-sig-name font-semibold">
        {meta.valuerName || get(values, "insp_valuer")}
      </p>
      {get(values, "sign_member") ? (
        <p className="text-sm">{get(values, "sign_member")}</p>
      ) : null}
      {showFirm ? (
        <p className="text-sm">
          {(() => {
            const profile = resolveValuerProfile(
              typeof values["prop_assignment"] === "string"
                ? values["prop_assignment"]
                : "",
            );
            if (profile.id === "phil" || profile.id === "murray") return profile.firm;
            return meta.firmName || get(values, "insp_firm") || profile.firm;
          })()}
        </p>
      ) : null}
      {extras.map((v) => (
        <div key={v.id} className="mt-4">
          {v.signature ? (
            <div className="report-sig-stage">
              <img src={v.signature} alt={`${v.name} signature`} className="report-sig-image" />
              <div className="report-sig-line" aria-hidden />
            </div>
          ) : (
            <div className="report-sig-stage report-sig-stage--empty">
              <div className="report-sig-line" aria-hidden />
            </div>
          )}
          <p className="report-sig-name font-semibold">{v.name}</p>
          {v.role ? <p className="text-sm">{v.role}</p> : null}
          {v.registration ? <p className="text-sm">{v.registration}</p> : null}
        </div>
      ))}
    </div>
  );
}

/** Two rows of two photographs per printed page so each photo stays with its caption. */
const PHOTO_ANNEX_PER_PAGE = 4;

function PhotoAnnexPages({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean) as ReactElement[];
  const pages: ReactElement[][] = [];
  for (let i = 0; i < items.length; i += PHOTO_ANNEX_PER_PAGE) {
    pages.push(items.slice(i, i + PHOTO_ANNEX_PER_PAGE));
  }
  return (
    <>
      {pages.map((pageItems, pi) => (
        <div key={`annex-page-${pi}`} className="photo-annex-page">
          <h2 className="photo-annex-heading">{heading}</h2>
          <div className="photo-annex-grid">
            {pageItems.map((cell, ci) => (
              <div key={cell.key ?? `annex-cell-${pi}-${ci}`} className="photo-annex-cell">
                {cell}
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/** Two-column fact rows. Empty fields are dropped entirely. */
function Facts({
  values,
  fields,
  extra = [],
}: {
  values: ReportDraft["values"];
  fields: string[];
  extra?: { label: string; value: string }[];
}) {
  const rows = [
    ...pick(values, fields).map((r) => ({
      label: (PROP_TYPE_FIELDS as readonly string[]).includes(r.name)
        ? "Property type"
        : r.label,
      value:
        r.name === "prop_dimensions"
          ? formatSiteDimensions(values) || r.value
          : r.value,
    })),
    ...extra.filter((r) => r.value.trim()),
  ];
  if (fields.includes("prop_dimensions")) {
    const dim = formatSiteDimensions(values);
    if (dim && !rows.some((r) => /dimension/i.test(r.label))) {
      rows.push({ label: "Dimensions", value: dim });
    }
  }
  if (rows.length === 0) return null;
  return (
    <table className="w-full border-collapse">
      <tbody>
        {rows.map((row, i) => (
          <tr key={`${row.label}-${i}`} className="align-top">
            <th className="w-[38%] border-b border-[var(--rule)]/60 py-1.5 pr-4 text-left font-normal text-[var(--page-foreground)]/70">

              {row.label}
            </th>
            <td className="border-b border-[var(--rule)]/60 py-1.5 whitespace-pre-line">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- report ---------- */


/** Map/photo slot inline in body — renders nothing when empty. */
function InlineMap({
  photos,
  slot,
  caption,
}: {
  photos: ReportDraft["photos"];
  slot: string;
  caption?: string;
}) {
  const photo = photos.find((p) => p.slot === slot && photoIsOnReport(p));
  if (!photo?.url) return null;
  return (
    <figure className="my-4 break-inside-avoid">
      <img
        src={photo.url}
        alt={caption || photo.caption || "Map"}
        className="mx-auto max-h-[22rem] w-auto max-w-full border border-[var(--rule)] object-contain"
        loading="eager"
        decoding="sync"
      />
      {(caption || photo.caption) ? (
        <figcaption className="mt-1.5 text-center text-xs text-[var(--page-foreground)]/80">
          {caption || photo.caption}
        </figcaption>
      ) : null}
    </figure>
  );
}


/** Cover title date: "6th of AUGUST 2026" */
function instructionsFromLine(values: ReportDraft["values"]): string {
  const name = String(get(values, "instr_from_name") || "").trim();
  if (name) return `This report prepared as per instructions from ${name}`;
  return "This report prepared as per instructions from";
}

function contactDetailsLine(values: ReportDraft["values"]): string {
  return [
    get(values, "instr_from_email")
      ? `Email: ${get(values, "instr_from_email")}`
      : "",
    get(values, "instr_from_mobile")
      ? `Mobile: ${get(values, "instr_from_mobile")}`
      : "",
  ]
    .filter(Boolean)
    .join("  ·  ");
}

function formatCoverDate(raw: string | undefined | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/\d{1,2}(st|nd|rd|th)\s+of\s+/i.test(s)) {
    return s.replace(/\bof\b/i, "of");
  }
  const ord = (n: number) => {
    const j = n % 10;
    const k = n % 100;
    if (j === 1 && k !== 11) return `${n}st`;
    if (j === 2 && k !== 12) return `${n}nd`;
    if (j === 3 && k !== 13) return `${n}rd`;
    return `${n}th`;
  };
  const months = [
    "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
    "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
  ];
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1]!, 10);
    const month = parseInt(dmy[2]!, 10) - 1;
    let year = parseInt(dmy[3]!, 10);
    if (year < 100) year += 2000;
    if (month >= 0 && month < 12 && day >= 1 && day <= 31) {
      return `${ord(day)} of ${months[month]} ${year}`;
    }
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && /\d{4}/.test(s)) {
    return `${ord(parsed.getDate())} of ${months[parsed.getMonth()]} ${parsed.getFullYear()}`;
  }
  return s;
}

export function ReportPreview({
  draft,
  onNarrativeChange,
}: {
  draft: ReportDraft;
  onNarrativeChange?: (patch: Partial<ReportDraft["narrative"]>) => void;
}) {
  const v = draft.values;
  const printedSales = salesOnReport(draft.sales);
  const m = draft.reportMeta;
  const reportType = getReportTypeConfig(get(v, "prop_assignment"));
  if (
    isShawnExamType(reportType.id) ||
    /shawn/i.test(String(get(v, "prop_assignment") ?? ""))
  ) {
    return <ShawnExamPreview draft={draft} />;
  }
  const murray = isMurrayReportType(reportType.id);

  const addressLine = [
    get(v, "prop_address"),
    [get(v, "prop_suburb"), get(v, "prop_state"), get(v, "prop_postcode")]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(", ");

  const siteArea = joinValues(v, ["prop_sitearea", "prop_areaunit"], "");
  const usableSiteArea = formatUsableSiteAreaIfDifferent(v);
  const annexurePhotos = [
    ...PHOTO_SLOTS.map(({ slot, label }) => {
      const found = draft.photos.find((p) => p.slot === slot && photoIsOnReport(p));
      return found ? { ...found, caption: found.caption || label } : null;
    }).filter(Boolean),
    ...draft.photos.filter(
      (p) =>
        p.slot === null &&
        !isMapAnnexPhoto(p) &&
        !isTitleAnnexPhoto(p) &&
        !isSurveyAnnexPhoto(p) &&
        !isCadastralAnnexPhoto(p) &&
        !isExtraAnnexPhoto(p) &&
        photoIsOnReport(p),
    ),
  ] as typeof draft.photos;

  // Maps shown inline in the body. Overlay / landslide maps are annex-only.
  const bodyMapSlotSet = new Set([
    "map_location",
    "map_aerial",
    "map_site_dimensions",
    "map_zoning",
    "map_flood",
    "map_bushfire",
  ]);
  const mapPhotos = [
    ...MAP_SLOTS.map(({ slot, label }) => {
      if (bodyMapSlotSet.has(slot)) return null;
      const found = draft.photos.find((p) => p.slot === slot && photoIsOnReport(p));
      return found ? { ...found, caption: found.caption || label } : null;
    }).filter(Boolean),
    ...draft.photos.filter((p) => p.slot === null && p.kind === "map" && photoIsOnReport(p)),
  ] as typeof draft.photos;

  const annexures = resolveAnnexures(draft);
  const photosAnnex = annexureById(annexures, "photos");
  const mapsAnnex = annexureById(annexures, "maps");
  const placeAnnex = annexureById(annexures, "placeBased");
  const titleAnnex = annexureById(annexures, "title");
  const surveyAnnex = annexureById(annexures, "survey");
  const titlePages = titlePhotosOnReport(draft.photos);
  const surveyPages = surveyPhotosOnReport(draft.photos);
  const cadastralPages = cadastralPhotosOnReport(draft.photos);
  const extraAnnexGroups = extraAnnexGroupsOnReport(draft.photos);

  const frontPhoto = draft.photos.find((p) => p.slot === "front" && photoIsOnReport(p));
  // Letterhead + credentials follow Report Type (Phil vs Murray)
  const valuerProfile = resolveValuerProfile(get(v, "prop_assignment"));
  const lh = letterheadFromProfile(valuerProfile);
  const coverValuerName = (m.valuerName || get(v, "insp_valuer") || "").trim();
  const coverMember = (get(v, "sign_member") || "").trim();
  // Prefer profile credentials for Phil/Murray so letterhead stays correct even if meta is thin
  const coverValuerLine =
    valuerProfile.id === "phil" || valuerProfile.id === "murray"
      ? lh.defaultValuer
      : coverValuerName
        ? coverMember && !/registered\s*valuer/i.test(coverMember)
          ? `${coverValuerName}, ${coverMember}`
          : coverValuerName
        : lh.defaultValuer;
  const coverRegLine =
    valuerProfile.id === "phil" || valuerProfile.id === "murray"
      ? lh.defaultRegistration
      : coverMember && /registered\s*valuer/i.test(coverMember)
        ? coverMember
        : lh.defaultRegistration;


  return (
    <article
      id="report-preview-sheet"
      className={
        "report-sheet mx-auto max-w-[52rem] px-8 py-10 shadow-sm sm:px-12 sm:py-14" +
        (isPhilReportType(reportType.id) ? " report-type-phil" : "")
      }
    >
      {/* ---- Cover: photo letterhead page (all report types) ---- */}
      <div id="report-cover" className="report-cover cover-photo-page">
        {/* Top third: logo (left) + letterhead text (right), sample wording/colours */}
        <header className="cover-letterhead">
          <img
            src="/ppv-logo.png"
            alt="Peterson Property Valuations"
            className="cover-logo"
          />
          <div className="cover-firm-block">
            <p className="cover-firm-title">{lh.tradingAs}</p>
            <p className="cover-firm-company">
              {lh.company}
              {"   "}
              ACN {lh.acn}
              {"   "}
              ABN {lh.abn}
            </p>
            <p className="cover-firm-valuer">{coverValuerLine}</p>
            {coverRegLine ? (
              <p className="cover-firm-reg">{coverRegLine}</p>
            ) : null}
            {lh.postal ? (
              <p className="cover-firm-gap cover-firm-postal">{lh.postal}</p>
            ) : null}
            {lh.phone || lh.mobile ? (
              <p className="cover-firm-phones">
                {[lh.phone, lh.mobile].filter(Boolean).join("    ")}
              </p>
            ) : null}
            <p className="cover-firm-web">{lh.web}</p>
            <p className="cover-firm-email">
              Email:{" "}
              <span className="cover-firm-email-addr">{lh.emailAddress}</span>
            </p>
          </div>
        </header>

        <div className="cover-photo-band">
          <div className="cover-photo-frame">
            {frontPhoto ? (
              <img
                src={frontPhoto.url}
                alt="Subject property"
                className="cover-front-photo"
              />
            ) : (
              <div className="cover-photo-placeholder">Front photo not set</div>
            )}
          </div>
        </div>

        <div className="cover-title-block">
          <p>REPORT AND VALUATION</p>
          {isJointFamilyLawPhilType(reportType.id) ? (
            <p>ON A JOINTLY APPOINTED BASIS</p>
          ) : null}
          {m.valueDate || m.inspectionDate ? (
            <p>
              {/retrospective/i.test(reportType.id)
                ? "RETROSPECTIVELY DATED"
                : "DATED"}{" "}
              {formatNarrativeDate(m.valueDate || m.inspectionDate)}
            </p>
          ) : null}
          <p>
            {isJointFamilyLawPhilType(reportType.id)
              ? "RESIDENTIAL DWELLING SITUATED AT"
              : "RESIDENTIAL PROPERTY SITUATED AT"}
          </p>
          {addressLine ? <p>{addressLine}</p> : null}
          {coverLotPlan(v) ? <p>{coverLotPlan(v)}</p> : null}
        </div>
      </div>

      {/* ---- Page 2: valuation summary (Phil and non-Phil) ---- */}
      {isPhilReportType(reportType.id) ? (
        <div className="phil-summary-page report-cover-summary">
          {get(v, "insp_file_no") ? (
            <p className="report-file-no">{get(v, "insp_file_no")}</p>
          ) : null}
          <h1 className="report-h1 text-center text-xl text-[var(--phil-green)]">
            Valuation Summary
          </h1>

          <div className="mt-6">
            <Facts
              values={v}
              fields={[]}
              extra={[
                { label: "PROPERTY ADDRESS", value: addressLine },
                {
                  label: "DESCRIPTION",
                  value:
                    executiveSummaryBriefText({ brief: draft.narrative.brief }) ||
                    buildSummaryDescription(v) ||
                    [
                      get(v, "imp_design") || defaultPropertyDescription(v),
                      siteArea ? `on a ${siteArea} allotment.` : "",
                    ]
                      .filter(Boolean)
                      .join(" "),
                },
                { label: "REGISTERED OWNER", value: get(v, "prop_owner") },
                {
                  label: "REAL PROPERTY DESCRIPTION",
                  value: get(v, "prop_lotplan"),
                },
                { label: "LAND AREA", value: siteArea },
                { label: "ESTIMATED USABLE SITE AREA", value: usableSiteArea },
                { label: "ZONING", value: get(v, "prop_zoning") },
                {
                  label: isJointFamilyLawPhilType(reportType.id)
                    ? "JOINT INSTRUCTIONS"
                    : "INSTRUCTIONS",
                  value: isJointFamilyLawPhilType(reportType.id)
                    ? get(v, "instr_from_name") || instructionsFromLine(v)
                    : instructionsFromLine(v),
                },
                {
                  label: "CONTACT DETAILS",
                  value: contactDetailsLine(v),
                },
                {
                  label: "PURPOSE OF VALUATION",
                  value: purposeOfValuation(get(v, "prop_assignment"), v),
                },
              ].filter((r) => r.value && String(r.value).trim())}
            />
          </div>

          <div className="mt-8 border-y-2 border-[var(--page-foreground)]/80 py-6 text-center">
            <p className="text-sm uppercase tracking-wide text-[var(--page-foreground)]/70">
              VALUATION STATEMENT
            </p>
            {reportType.valuationDisplay === "see-remarks" ? (
              <p className="mt-3 text-xl font-bold uppercase tracking-wide">
                See remarks in this report
              </p>
            ) : (
              <>
                <p className="mt-3 text-sm text-justify leading-relaxed">
                  The abovementioned land and the permanent improvements thereon were
                  inspected
                  {m.inspectionDate
                    ? ` on ${formatNarrativeDate(m.inspectionDate)}`
                    : ""}
                  , and the{" "}
                  {/retrospective/i.test(reportType.id)
                    ? "retrospective market value"
                    : "market value"}{" "}
                  of the {valuedInterestPhrase(v)} therein is assessed
                  {m.valueDate
                    ? ` as at ${formatNarrativeDate(m.valueDate)}`
                    : " as of the date of valuation"}{" "}
                  at:
                </p>
                <p className="mt-3 text-2xl font-bold">
                  {m.valueAmount
                    ? `$${formatCurrencyDisplay(m.valueAmount)}`
                    : "—"}
                </p>
                {m.valueAmount ? (
                  <p className="mt-1 text-sm font-medium">
                    {/* amount in words left for valuer; numeric shown above */}
                  </p>
                ) : null}
              </>
            )}
          </div>

          <div className="mt-6 text-center">
            <p className="font-semibold text-[var(--phil-green)]">
              {valuerProfile.id === "phil" || valuerProfile.id === "murray"
                ? valuerProfile.firm
                : m.firmName ||
                  get(v, "insp_firm") ||
                  "PETERSON PROPERTY VALUATIONS PTY LTD"}
            </p>
            <p className="text-sm text-[var(--phil-green)]">Real Estate Valuers</p>
          </div>

          <div className="phil-summary-close">
            <SignatureBlock values={v} meta={m} className="report-signature mt-6" />

            <div className="summary-disclaimer mt-4 border-t border-[var(--rule)] pt-3">
              <p className="text-sm italic text-[var(--page-foreground)]/75">
                {BOILERPLATE.summaryDisclaimer}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="report-cover-summary">
          {get(v, "insp_file_no") ? (
            <p className="report-file-no">{get(v, "insp_file_no")}</p>
          ) : null}
          <header className="text-center">
            <h1 className="report-h1 mt-2 text-2xl">Valuation Summary</h1>
            <p className="mt-1 text-sm uppercase tracking-[0.18em] text-[var(--page-foreground)]/70">
              {reportType.coverSubtitle}
            </p>
          </header>

          <div className="mt-8 border-y-2 border-[var(--page-foreground)]/80 py-6 text-center">
            {addressLine ? (
              <p className="text-xl font-bold uppercase tracking-wide">
                {addressLine}
              </p>
            ) : null}
            {get(v, "prop_lotplan") ? (
              <p className="mt-1 text-sm">{get(v, "prop_lotplan")}</p>
            ) : null}
            <p className="mt-5 text-2xl font-bold">
              Market Value: {m.valueAmount ? `$${formatCurrencyDisplay(m.valueAmount)}` : "—"}
            </p>
            {m.valueDate ? (
              <p className="mt-1 text-sm">As at {formatNarrativeDate(m.valueDate)}</p>
            ) : null}
          </div>

          <div className="mt-6">
            <Facts
              values={v}
              fields={["prop_assignment", "prop_owner", "prop_rights"]}
              extra={[
                {
                  label: "INSTRUCTIONS",
                  value: instructionsFromLine(v),
                },
                {
                  label: "CONTACT DETAILS",
                  value: contactDetailsLine(v),
                },
                { label: "Date of inspection", value: formatNarrativeDate(m.inspectionDate) },
                { label: "Date of valuation", value: formatNarrativeDate(m.valueDate) },
                { label: "Valuer", value: m.valuerName },
                { label: "Prepared by", value: m.firmName },
              ]}
            />
          </div>

          <Prose
            text={
              executiveSummaryBriefText({ brief: draft.narrative.brief }) ||
              buildSummaryDescription(v)
            }
          />

          <div className="phil-summary-close">
            <SignatureBlock
              values={v}
              meta={m}
              className="report-signature mt-6"
              showFirm
            />
            <div className="summary-disclaimer mt-4 border-t border-[var(--rule)] pt-3">
              <p className="text-sm italic text-[var(--page-foreground)]/75">
                {BOILERPLATE.summaryDisclaimer}
              </p>
            </div>
          </div>
        </div>
      )}

      <TableOfContents draft={draft} murray={murray} />

      {/* ---- 1. Instructions & purpose ---- */}
      {isPhilReportType(reportType.id) ? (
        <Section
          id="sec-instructions"
          number="1."
          title={
            murray
              ? "Introduction"
              : isJointFamilyLawPhilType(reportType.id)
                ? "Joint Instructions and Purpose"
                : "Instructions and Purpose"
          }
        >
          <Sub
            title={
              isJointFamilyLawPhilType(reportType.id)
                ? "1.1  Joint Instructions"
                : "1.1  Instructions"
            }
          >
            {draft.narrative.instructions?.trim() ? (
              <Prose text={draft.narrative.instructions} />
            ) : isJointFamilyLawPhilType(reportType.id) ? (
              <Para>{get(v, "instr_from_name") || "As jointly instructed."}</Para>
            ) : (
              <Prose text={buildClientInstructions(v)} />
            )}
          </Sub>
          <Sub title="1.2  Purpose of Valuation">
            <Prose text={purposeOfValuation(get(v, "prop_assignment"), v)} />
          </Sub>
          <Sub title="1.3  Nature of Interest to be Valued">
            <Para>{BOILERPLATE.natureOfInterest}</Para>
          </Sub>
          <Sub title="1.4  Date of Inspection">
            <Para>{formatNarrativeDate(m.inspectionDate) || "—"}</Para>
          </Sub>
          <Sub title="1.5  Date of Valuation">
            <Para>{formatNarrativeDate(m.valueDate) || "—"}</Para>
          </Sub>
          <Sub title="1.6  Basis of Valuation">
            <Para>{BOILERPLATE.basisOfValuation}</Para>
          </Sub>
          <Sub title="1.7  Market Value Definition">
            <Para>{BOILERPLATE.marketValueDefinition}</Para>
          </Sub>
          <Sub title="1.8  Highest and Best Use">
            {draft.narrative.highestBestUse?.trim() ? (
              <Prose text={draft.narrative.highestBestUse} />
            ) : (
              <Para>{BOILERPLATE.highestAndBestUse}</Para>
            )}
          </Sub>
          <Sub title="1.9  Assumptions and Limitations">
            <Para>{BOILERPLATE.assumptionsAndLimitations}</Para>
          </Sub>
        </Section>
      ) : (
        <Section id="sec-instructions" number="1." title="Instructions and Purpose of Valuation">
          <Facts
            values={v}
            fields={["prop_assignment", "prop_rights"]}
            extra={[
              { label: "Purpose of valuation", value: purposeOfValuation(get(v, "prop_assignment"), v) },
              { label: "Date of inspection", value: formatNarrativeDate(m.inspectionDate) },
              { label: "Date of valuation", value: formatNarrativeDate(m.valueDate) },
            ]}
          />
          <Para>{BOILERPLATE.natureOfInterest}</Para>
        </Section>
      )}

      {/* ---- 2. Property details ---- */}
      <Section id="sec-property" number="2." title="Property Details">
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="2.1  Real Property Description">
              <Para>{[get(v, "prop_lotplan"), get(v, "prop_lga")].filter(Boolean).join("  ") || "—"}</Para>
            </Sub>
            <Sub title="2.2  Land Area">
              <Para>{siteArea || "—"}</Para>
              {usableSiteArea ? (
                <Para>Estimated usable site area: {usableSiteArea}</Para>
              ) : null}
            </Sub>
            <Sub title="2.3  Registered Owner">
              <Para>
                {[
                  get(v, "instr_from_name")
                    ? `This report prepared as per instructions from ${get(v, "instr_from_name")}.`
                    : "",
                  get(v, "instr_from_email")
                    ? `Email: ${get(v, "instr_from_email")}`
                    : "",
                  get(v, "instr_from_mobile")
                    ? `Mobile: ${get(v, "instr_from_mobile")}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ") || "—"}
              </Para>
            </Sub>
            <Sub title="2.4  Property Type">
              <Para>{formatPropertyType(v) || "—"}</Para>
            </Sub>
            <Sub title="2.5  Planning, encumbrances and site factors">
              <Para>
                {[
                  formatHbuVacant(v) ? `Highest & Best Use as vacant: ${formatHbuVacant(v)}` : "",
                  ...pick(v, [...PROPERTY_PLANNING_FIELDS]).map((row) => `${row.label}: ${row.value}`),
                ]
                  .filter(Boolean)
                  .join(". ") || "—"}
              </Para>
            </Sub>
          </>
        ) : (
          <Facts
            values={v}
            extra={
              formatHbuVacant(v)
                ? [{ label: "Highest & Best Use as vacant", value: formatHbuVacant(v) }]
                : []
            }
            fields={[
              "prop_type_residential",
              "prop_type_commercial",
              "prop_type_industrial",
              "prop_type_rural",
              "prop_type_specialised",
              ...PROPERTY_PLANNING_FIELDS,
              "prop_address",
              "prop_suburb",
              "prop_state",
              "prop_postcode",
              "prop_lotplan",
              "prop_legal",
              "prop_title",
              "prop_parish",
              "prop_lga",
              "prop_owner",
              "prop_occupant",
            ]}
          />
        )}
      </Section>

      {/* ---- 3. Statutory ---- */}
      <Section id="sec-statutory" number="3." title="Statutory Information">
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="3.1  Local Authority">
              <Para>{get(v, "prop_lga") || "Local authority not recorded"}</Para>
            </Sub>
            <Sub title="3.2  Statutory Valuation">
              <Para>
                {[
                  get(v, "prop_site_value")
                    ? `$${formatCurrencyDisplay(get(v, "prop_site_value"))}`
                    : "",
                  get(v, "prop_sv_date"),
                ]
                  .filter(Boolean)
                  .join(" — ") || "Site value as assessed by the local authority."}
              </Para>
            </Sub>
          </>
        ) : (
          <Facts
            values={v}
            fields={[
              "prop_lga",
              "prop_site_value",
              "prop_sv_date",
              "prop_offered",
              "prop_offer_details",
              "prop_contract_price",
              "prop_contract_date",
              "prop_seller_owner",
              "prop_assistance",
              "prop_assistance_details",
            ]}
          />
        )}
      </Section>

      {/* ---- 4. Town planning ---- */}
      <Section id="sec-planning" number="4." title="Town Planning">
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="4.1  Current Zone">
              <Para>{get(v, "prop_zoning") || "—"}</Para>
            </Sub>
            <Sub title="4.2  Town Planning Consent">
              <Para>
                The current use of the property is an "As of Right" use under the applicable
                planning scheme.
              </Para>
            </Sub>
          </>
        ) : (
          <>
            <Facts
              values={v}
              fields={["prop_zoning", "prop_zoning_desc", "prop_zoning_comp", "prop_hbu"]}
            />
            <Para>{BOILERPLATE.townPlanningConsent}</Para>
            <Sub title="Development potential">
              <Para>{BOILERPLATE.developmentPotential}</Para>
            </Sub>
          </>
        )}
        <InlineMap
          photos={draft.photos}
          slot="map_zoning"
          caption="Zones"
        />
      </Section>

      {/* ---- 5. Location ---- */}
      <Section
        id="sec-location"
        number="5."
        title={isPhilReportType(reportType.id) ? "Location" : "Location and Neighbourhood"}
      >
        {isPhilReportType(reportType.id) ? (
          <>
            {narrativePrints(draft.reportMeta, "location") ? (
            <Sub title="5.1  Location">
              {draft.narrative.location?.trim() ? (
                <Prose text={stripLeadingHeading(draft.narrative.location, "Location")} />
              ) : (
                <Para>
                  {addressLine ? `The property is located at ${addressLine}.` : "—"}
                </Para>
              )}
            </Sub>
            ) : null}
            {narrativePrints(draft.reportMeta, "neighbourhood") ? (
            <Sub title="5.2  Neighbourhood">
              {narrativePrints(draft.reportMeta, "neighbourhood") && (draft.narrative.neighbourhood?.trim() || get(v, "nbhd_description")) ? (
                <Prose
                  text={
                    draft.narrative.neighbourhood?.trim() || get(v, "nbhd_description")
                  }
                />
              ) : (
                <Para>—</Para>
              )}
            </Sub>
            ) : null}
            <Sub title="5.3  Property Location">
              <Para>
                {addressLine
                  ? `The property is located at ${addressLine}.`
                  : "—"}
              </Para>
              <InlineMap photos={draft.photos} slot="map_location" caption="Property location" />
            </Sub>
            <Sub title="5.4  Transport Patterns">
              <Para>
                {[get(v, "offsite_road_type"), get(v, "offsite_road_surface")]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </Para>
            </Sub>
          </>
        ) : (
          <>
            <Sub title="Location">
              {narrativePrints(draft.reportMeta, "location") ? (
                draft.narrative.location?.trim() ? (
                  <Prose text={stripLeadingHeading(draft.narrative.location, "Location")} />
                ) : addressLine ? (
                  <Para>{`The property is located at ${addressLine}.`}</Para>
                ) : null
              ) : null}
            </Sub>
            <Sub title="Neighbourhood">
              {narrativePrints(draft.reportMeta, "neighbourhood") ? (
              <Prose
                text={
                  draft.narrative.neighbourhood?.trim() ||
                  get(v, "nbhd_description") ||
                  ""
                }
              />
              ) : null}
            </Sub>
            <Prose text={get(v, "nbhd_market_conditions")} />
            <Facts
              values={v}
              fields={[
                "nbhd_location",
                "nbhd_builtup",
                "nbhd_growth",
                "nbhd_values",
                "nbhd_demand",
                "nbhd_marketing",
                "nbhd_price_range",
                "nbhd_age",
              ]}
            />
            <Sub title="Property location map">
              <InlineMap photos={draft.photos} slot="map_location" caption="Property location" />
            </Sub>
            <Sub title="Off-site improvements">
              <Facts
                values={v}
                fields={[
                  "offsite_road_type",
                  "offsite_road_surface",
                  "offsite_carriageway",
                  "offsite_kerb",
                  "offsite_footpaths",
                  "offsite_verge",
                  "offsite_lighting",
                  "offsite_drainage",
                ]}
              />
            </Sub>
          </>
        )}
      </Section>

      {/* ---- 6. Site ---- */}
      <Section
        id="sec-site"
        number="6."
        title={
          murray
            ? "Site Details Including Council Overlays, Environmental & Other Matters"
            : "Site Details"
        }
      >
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="6.1  Physical Description">
              {section61PhysicalText({
                sitePhysical: draft.narrative.sitePhysical,
                values: v,
              }) ? (
                <Prose
                  text={section61PhysicalText({
                    sitePhysical: draft.narrative.sitePhysical,
                    values: v,
                  })}
                />
              ) : (
                <Para>
                  {[
                    get(v, "prop_shape"),
                    get(v, "prop_lot_position"),
                    get(v, "topo"),
                    formatSiteDimensions(v, surveyPlanAnnexureLabel(draft)),
                    get(v, "prop_orientation") &&
                      `Orientation ${get(v, "prop_orientation")}`,
                  ]
                    .filter(Boolean)
                    .join(". ") || "—"}
                </Para>
              )}
              <Prose
                text={
                  draft.narrative.siteIdentification?.trim() ||
                  buildSiteIdentification(v)
                }
              />
              <InlineMap
                photos={draft.photos}
                slot="map_aerial"
                caption="Aerial view of subject site"
              />
              <A4DocumentAnnex heading="Cadastral plan" pages={cadastralPages} />
              <InlineMap
                photos={draft.photos}
                slot="map_site_dimensions"
                caption="Site dimensions"
              />
            </Sub>
            <Sub title="6.2  Services/Amenities">
              {draft.narrative.servicesAmenities?.trim() ? (
                <Prose text={draft.narrative.servicesAmenities} />
              ) : (
                <Para>
                  {[
                    get(v, "svc_water_type") && `Water: ${get(v, "svc_water_type")}`,
                    get(v, "svc_sewer_type") && `Sewerage: ${get(v, "svc_sewer_type")}`,
                    get(v, "svc_elec_type") && `Electricity: ${get(v, "svc_elec_type")}`,
                    get(v, "svc_gas_type") && `Gas: ${get(v, "svc_gas_type")}`,
                    get(v, "svc_storm_type") && `Stormwater: ${get(v, "svc_storm_type")}`,
                    get(v, "svc_tel_type") && `Telephone: ${get(v, "svc_tel_type")}`,
                    get(v, "svc_internet_type") &&
                      `Internet: ${get(v, "svc_internet_type")}`,
                  ]
                    .filter(Boolean)
                    .join(". ") || "—"}
                </Para>
              )}
            </Sub>
            <Sub title="6.3  Flood Inquiry">
              <Para>
                {get(v, "prop_flood") === "Yes"
                  ? `The property is subject to flood hazard${get(v, "prop_flood_map") ? ` (${get(v, "prop_flood_map")})` : ""}.`
                  : get(v, "prop_flood") === "No"
                    ? "The property is not subject to flood."
                    : get(v, "prop_flood") || "—"}
              </Para>
              <InlineMap photos={draft.photos} slot="map_flood" caption="Flood hazard map" />
            </Sub>
            <Sub title="6.4  Bushfire Hazard">
              <Para>
                {draft.photos.some((p) => p.slot === "map_bushfire" && p.url)
                  ? "See bushfire hazard map below."
                  : get(v, "prop_adverse_site")?.toLowerCase().includes("bushfire")
                    ? get(v, "prop_adverse_site")
                    : "See attached bushfire mapping if applicable."}
              </Para>
              <InlineMap
                photos={draft.photos}
                slot="map_bushfire"
                caption="Bushfire hazard map"
              />
            </Sub>
            {(() => {
              const overlays = parseOverlayList(get(v, "prop_adverse_site"));
              const hasOverlayAnnexMaps = draft.photos.some(
                (p) =>
                  (p.slot === "map_overlays" || p.slot === "map_landslide") && photoIsOnReport(p),
              );
              const annexRef = mapsAnnex
                ? `Refer to ${mapsAnnex.heading} for the associated mapping.`
                : "";
              return (
                <Sub title="6.5  Overlays">
                  {overlays.length > 0 ? (
                    <ul className="ml-6 list-disc space-y-0.5">
                      {overlays.map((name) => (
                        <li key={name}>{name}</li>
                      ))}
                    </ul>
                  ) : (
                    <Para>No planning overlays recorded for the subject.</Para>
                  )}
                  {hasOverlayAnnexMaps && annexRef ? <Para>{annexRef}</Para> : null}
                </Sub>
              );
            })()}
          </>
        ) : (
          <>
            <Sub title="6.1  Physical Description">
              {section61PhysicalText({
                sitePhysical: draft.narrative.sitePhysical,
                values: v,
              }) ? (
                <Prose
                  text={section61PhysicalText({
                    sitePhysical: draft.narrative.sitePhysical,
                    values: v,
                  })}
                />
              ) : (
                <Facts
                  values={v}
                  fields={[
                    "prop_dimensions",
                    "prop_orientation",
                    "prop_shape",
                    "prop_lot_position",
                    "topo",
                    "land",
                    "va",
                    "va_surface",
                    "fence",
                    "exc",
                    "prop_view",
                  ]}
                  extra={[
                    ...(siteArea
                      ? [{ label: labelFor("prop_sitearea"), value: siteArea }]
                      : []),
                    ...(usableSiteArea
                      ? [{ label: "Estimated usable site area", value: usableSiteArea }]
                      : []),
                  ]}
                />
              )}
            </Sub>
            <Sub title="Services">
              <Facts
                values={v}
                fields={[
                  "svc_water_type",
                  "svc_sewer_type",
                  "svc_elec_type",
                  "svc_storm_type",
                  "svc_tel_type",
                  "svc_internet_type",
                  "svc_gas_type",
                ]}
              />
            </Sub>
            <Sub title="Aerial / site plan">
              <Prose
                text={
                  draft.narrative.siteIdentification?.trim() ||
                  buildSiteIdentification(v)
                }
              />
              <InlineMap
                photos={draft.photos}
                slot="map_aerial"
                caption="Aerial view of subject site"
              />
              <A4DocumentAnnex heading="Cadastral plan" pages={cadastralPages} />
              <InlineMap
                photos={draft.photos}
                slot="map_site_dimensions"
                caption="Site dimensions"
              />
            </Sub>
            <Sub title="Flood Inquiry">
              <Para>
                {get(v, "prop_flood") === "Yes"
                  ? `The property is subject to flood hazard${get(v, "prop_flood_map") ? ` (${get(v, "prop_flood_map")})` : ""}.`
                  : get(v, "prop_flood") === "No"
                    ? "The property is not subject to flood."
                    : get(v, "prop_flood") || "—"}
              </Para>
              <InlineMap photos={draft.photos} slot="map_flood" caption="Flood hazard map" />
            </Sub>
            <Sub title="Bushfire Hazard">
              <InlineMap
                photos={draft.photos}
                slot="map_bushfire"
                caption="Bushfire hazard map"
              />
            </Sub>
            {(() => {
              const overlays = parseOverlayList(get(v, "prop_adverse_site"));
              const hasOverlayAnnexMaps = draft.photos.some(
                (p) =>
                  (p.slot === "map_overlays" || p.slot === "map_landslide") && photoIsOnReport(p),
              );
              const annexRef = mapsAnnex
                ? `Refer to ${mapsAnnex.heading} for the associated mapping.`
                : "";
              return (
                <Sub title="Overlays">
                  {overlays.length > 0 ? (
                    <ul className="ml-6 list-disc space-y-0.5">
                      {overlays.map((name) => (
                        <li key={name}>{name}</li>
                      ))}
                    </ul>
                  ) : (
                    <Para>—</Para>
                  )}
                  {hasOverlayAnnexMaps && annexRef ? <Para>{annexRef}</Para> : null}
                </Sub>
              );
            })()}
            <Sub title="Encroachments">
              <Para>{BOILERPLATE.encroachments}</Para>
            </Sub>
          </>
        )}
      </Section>

      {/* ---- 7. Improvements ---- */}
      {!isVacantLand(v) ? (
      <Section id="sec-improvements" number="7." title="Improvements">
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="7.1  General Description">
              <Para>
                {(draft.narrative.improvements || "").trim().split("\n")[0] ||
                  get(v, "imp_design") ||
                  `${defaultPropertyDescription(v)}`}
              </Para>
            </Sub>
            <Sub title="7.2  Floor Areas (approx)">
              <Facts values={v} fields={["imp_gla"]} />
            </Sub>
            <Sub title="7.3  General Construction">
              <Facts
                values={v}
                fields={["foundations", "floor_structure", "ext", "win_mat", "win_type", "win_glaze", "il", "ceil", "rc"]}
              />
            </Sub>
            {murray ? (
              <>
                <Sub title="7.4  Accommodation Details">
                  <Prose text={draft.narrative.accommodation} />
                  <Facts values={v} fields={["imp_beds", "imp_baths", "accom", "park"]} />
                </Sub>
                <Sub title="7.5  Ancillary (Ground) Improvements">
                  <Facts values={v} fields={["anc", "pool", "land", "fence", "va", "va_surface"]} />
                </Sub>
                <Sub title="7.6  Condition of Improvements">
                  {draft.narrative.conditionImprovements?.trim() ? (
                    <Prose text={draft.narrative.conditionImprovements} />
                  ) : (
                    <Prose
                      text={get(v, "defects_notes") || get(v, "other_notes") || ""}
                    />
                  )}
                  <Para>
                    Our assessment of the condition of the improvements was based on
                    visual inspection. We have not sighted current building/engineering
                    reports. No liability is assumed for the structural soundness of the
                    built improvements. It must be clearly understood this report is a
                    valuation report and not a structural survey/building inspection.
                  </Para>
                </Sub>
              </>
            ) : null}
          </>
        ) : (
          <>

        <Sub title="7.1  General description">
          <Prose text={draft.narrative.improvements} />
        </Sub>
        <Facts
          values={v}
          fields={[
            "imp_design",
            "imp_storeys",
            "imp_yearbuilt",
            "imp_effage",
            "imp_quality",
            "ext",
            "win_mat",
            "win_type",
            "win_glaze",
            "rc",
            "rd",
            "foundations",
            "floor_structure",
            "flr",
            "il",
            "ceil",
            "vent",
            "imp_gla",
            "imp_add_features",
          ]}
        />
        <Sub title="7.2  Kitchen and bathrooms">
          <Prose text={get(v, "kit_overall_notes")} />
          <Prose text={get(v, "bath_overall_notes")} />
          <Facts
            values={v}
            fields={[
              "kit_bench_type",
              "kit_cab_type",
              "kit_splash_type",
              "bath_vanity_type",
              "bath_tiles_type",
              "bath_tapware_type",
            ]}
          />
        </Sub>
        <Sub title="7.3  Condition of improvements">
          <Facts values={v} fields={["overall_cond", "overall_site_cond"]} />
          <Para>{BOILERPLATE.conditionOfImprovements}</Para>
        </Sub>
          </>
        )}
      </Section>
      ) : null}

      {/* ---- 8. Accommodation ---- */}
      {!murray && !isVacantLand(v) ? (
      <Section id="sec-accommodation" number="8." title="Accommodation – Fixtures and Fittings">
        {isPhilReportType(reportType.id) ? (
          /* Samples: short prose only — rooms/beds/baths as brief facts, no outdoor areas */
          <>
            <Prose text={draft.narrative.accommodation} />
            <Facts
              values={v}
              fields={["imp_beds", "imp_baths"]}
            />
          </>
        ) : (
          <>
            <Prose text={draft.narrative.accommodation} />
            <Facts
              values={v}
              fields={["imp_rooms", "imp_beds", "imp_baths", "accom", "park", "anc"]}
            />
          </>
        )}
      </Section>
      ) : null}

      {/* ---- 9. Other issues ---- */}
      {!murray ? (
      <Section id="sec-other" number="9." title="Improvements – Other Valuation Issues">
        {isPhilReportType(reportType.id) ? (
          <>
            <Sub title="9.1  Encroachments">
              <Para>{BOILERPLATE.encroachments}</Para>
            </Sub>
            {!isVacantLand(v) ? (
            <Sub title="9.2  Condition of Improvements">
              {draft.narrative.conditionImprovements?.trim() ? (
                <Prose text={draft.narrative.conditionImprovements} />
              ) : (
                <Prose text={get(v, "defects_notes") || get(v, "other_notes") || ""} />
              )}
              <Para>
                Our assessment of the condition of the improvements was based on visual
                inspection. No liability is assumed for the soundness of the structure
                since no engineering tests were made. This report is a valuation report
                and not a structural survey.
              </Para>
            </Sub>
            ) : null}
            <Sub title="9.3  Development Potential">
              <Para>{BOILERPLATE.developmentPotential}</Para>
            </Sub>
          </>
        ) : (
          <>
            <Prose text={get(v, "other_notes")} />
            <Prose text={get(v, "defects_notes")} />
            <Para>{BOILERPLATE.addedValue}</Para>
          </>
        )}
      </Section>
      ) : null}

      {/* ---- 10. Environmental ---- */}
      {!murray ? (
      <Section id="sec-environmental" number="10." title="Environmental Matters">
        <Facts values={v} fields={["prop_flood", "prop_flood_map", "prop_adverse_site"]} />
        <Para>{BOILERPLATE.contaminatedLand}</Para>
        <Para>{BOILERPLATE.heritageListing}</Para>
        <Para>{BOILERPLATE.vegetationProtection}</Para>
        <Para>{BOILERPLATE.asbestos}</Para>
      </Section>
      ) : null}

      {/* ---- 11. Basis of valuation ---- */}
      <Section id="sec-basis" number={murray ? "8." : "11."} title="Basis of Valuation">
        <Para>{BOILERPLATE.basisOfValuation}</Para>
        <Sub title="Market value">
          <Para>{BOILERPLATE.marketValueDefinition}</Para>
        </Sub>
        <Sub title="Highest and best use">
          {draft.narrative.highestBestUse?.trim() ? (
            <Prose text={draft.narrative.highestBestUse} />
          ) : (
            <Para>{BOILERPLATE.highestAndBestUse}</Para>
          )}
        </Sub>
        <Sub title="Method of valuation">
          <Para>{BOILERPLATE.directComparisonIntro}</Para>
          {BOILERPLATE.directComparisonBody.map((line) => (
            <Para key={line}>{line}</Para>
          ))}
          <ul className="ml-6 list-disc space-y-0.5">
            {BOILERPLATE.directComparisonFactors.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Para>{BOILERPLATE.directComparisonClose}</Para>
        </Sub>
      </Section>

      {/* ---- 12. Sales evidence ---- */}
      <Section id="sec-sales" number={murray ? "9." : "12."} title="Sales Evidence">
        {printedSales.length === 0 ? (
          <Para>No sales evidence has been recorded.</Para>
        ) : (
          <div className="space-y-6">
            {draft.reportMeta.salesMapUrl ? (
              <div className="sales-map">
                <p className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-[var(--page-foreground)]/70">
                  Sales map
                </p>
                <img
                  src={draft.reportMeta.salesMapUrl}
                  alt="Comparable sales map"
                  className="mx-auto max-h-[28rem] w-auto max-w-full border border-[var(--rule)] object-contain"
                />
              </div>
            ) : null}

            {printSalesEvidenceEnabled(draft.reportMeta) ? (
            isImprovedCommercialOrIndustrial(v) ? (
            <CommercialEvidenceSchedule
              kind="sales"
              sales={printedSales}
              values={v}
              meta={draft.reportMeta}
              pools={{
                sales: draft.sales,
                leases: draft.reportMeta.ciLeaseComps,
                landSales: draft.reportMeta.ciLandSales,
              }}
              headerClassName="bg-[var(--page-foreground)]/5"
            />
            ) : (
            <SalesEvidenceSchedule
              sales={printedSales}
              headerClassName="bg-[var(--page-foreground)]/5"
            />
            )
            ) : null}
            {printAdjustmentGridEnabled(draft.reportMeta) ? (
              <AdjustmentGridPrint
                sales={printedSales}
                values={v}
                meta={draft.reportMeta}
                subjectAddress={addressLine}
              />
            ) : null}
          </div>
        )}
        {narrativePrints(draft.reportMeta, "salesComments") && Boolean(draft.narrative.salesComments?.trim()) ? (
          <>
            <h3 id="sec-sales-comments" className="report-h2 report-heading-lead mt-4 text-sm font-semibold">
              Comments on comparable sales
            </h3>
            <Prose text={draft.narrative.salesComments?.trim() || ""} />
          </>
        ) : null}
        {narrativePrints(draft.reportMeta, "valueReconciliation") && Boolean(draft.narrative.valueReconciliation?.trim()) ? (
          <>
            <h3 id="sec-sales-reconciliation" className="report-h2 report-heading-lead mt-4 text-sm font-semibold">
              Final reconciliation of value
            </h3>
            <Prose text={draft.narrative.valueReconciliation?.trim() || ""} />
          </>
        ) : null}
      </Section>

      {/* ---- 13. Remarks ---- */}
      <Section id="sec-remarks" number={murray ? "10." : "13."} title="Remarks">
        <Prose
          text={
            (draft.narrative.remarks && draft.narrative.remarks.trim()) ||
            (isMurrayAssignment(v)
              ? buildMurrayRemarks(v, {
                  salesCount: printedSales.length,
                  valueAmount: m.valueAmount,
                  brief: draft.narrative.brief,
                })
              : isPhilReportType(reportType.id)
                ? buildPhilRemarks(v, {
                    salesCount: printedSales.length,
                    valueAmount: m.valueAmount,
                    brief: draft.narrative.brief,
                  })
                : BOILERPLATE.remarksDefault)
          }
        />
      </Section>

      {/* ---- 14. Limitations ---- */}
      <Section id="sec-limitations" number={murray ? "11." : "14."} title={murray ? "Critical Assumptions & Limitations" : "Limitations"}>
        <Para>{BOILERPLATE.assumptionsAndLimitations}</Para>
        {BOILERPLATE.limitations.map((l) => (
          <Para key={l}>{l}</Para>
        ))}
        {murray ? (
          <>
            <Para>{BOILERPLATE.criticalAssumptionsIntro}</Para>
            <ol className="ml-6 list-decimal space-y-2">
              {BOILERPLATE.criticalAssumptions.map((a, i) => (
                <li key={i} className="text-justify">
                  {a}
                </li>
              ))}
            </ol>
          </>
        ) : null}
      </Section>

      {/* ---- 15. Critical assumptions ---- */}
      {!murray ? (
      <Section id="sec-assumptions" number="15." title="Critical Assumptions">
        <Para>{BOILERPLATE.criticalAssumptionsIntro}</Para>
        <ol className="ml-6 list-decimal space-y-2">
          {BOILERPLATE.criticalAssumptions.map((a) => (
            <li key={a} className="text-justify">
              {a}
            </li>
          ))}
        </ol>
        <Para>{BOILERPLATE.criticalAssumptionsClose}</Para>
      </Section>
      ) : null}

      {/* ---- 16. Valuation statement ---- */}
      <Section id="sec-valuation" number={murray ? "12." : "16."} title={murray ? "Valuation Assessment Statement" : "Valuation Statement"}>
        <div className="report-result-sign">
        {reportType.valuationDisplay === "see-remarks" ? (
          <>
            <Para>
              Having regard to the foregoing, the assessed values and apportionments for the
              subject property
              {addressLine ? `, ${addressLine},` : ""} as at{" "}
              {formatNarrativeDateOr(m.valueDate, "the date of valuation")} are set out in the Remarks section of
              this report.
            </Para>
            <p className="py-3 text-center text-lg font-bold uppercase tracking-wide">
              See remarks in this report
            </p>
          </>
        ) : (
          <>
            <Para>
              Having regard to the foregoing, I am of the opinion that the market value of the
              {valuedInterestPhrase(v)} in the subject property
              {addressLine ? `, ${addressLine},` : ""} as at{" "}
              {formatNarrativeDateOr(m.valueDate, "the date of valuation")} is:
            </Para>
            {m.valueAmount ? (
              <p className="py-3 text-center text-xl font-bold">
                ${formatCurrencyDisplay(m.valueAmount)}
              </p>
            ) : null}
          </>
        )}
        <SignatureBlock
          values={v}
          meta={m}
          className="report-signature mt-8"
          showFirm
        />
        </div>
        {annexures.length > 0 ? (
          <div className="mt-6">
            {annexures.map((a) => (
              <p key={a.id} className="text-sm">
                {a.listLine}
              </p>
            ))}
          </div>
        ) : null}
      </Section>

      {/* ---- Subject photographs (repeating page heading) ---- */}
      {annexurePhotos.length > 0 ? (
        <section id="report-annexure-photos" className="report-annexure report-annexure-subject mt-12">
          <PhotoAnnexPages heading="Subject Photographs">
            {annexurePhotos.map((photo) => (
              <figure key={photo.id} className="report-photo-figure">
                <img
                  src={photo.url}
                  alt={photo.caption || "Photograph"}
                  className="aspect-4/3 w-full border border-[var(--rule)] object-cover"
                  loading="eager"
                  decoding="sync"
                />
                <figcaption className="mt-1.5 text-center text-sm">{photo.caption}</figcaption>
              </figure>
            ))}
          </PhotoAnnexPages>
        </section>
      ) : null}

      {/* ---- Comparable sale photographs (new page, heading repeats) ---- */}
      {printedSales.some((s) => s.photoUrl) ? (
        <section id="report-annexure-comp-photos" className="report-annexure report-annexure-comps mt-12">
          <PhotoAnnexPages heading="Comparable Sale Photographs">
            {printedSales.map((s, idx) =>
              s.photoUrl ? (
                <figure key={s.id} className="report-photo-figure">
                  <img
                    src={s.photoUrl}
                    alt={
                      s.address
                        ? `Comparable ${idx + 1} — ${s.address}`
                        : `Comparable ${idx + 1}`
                    }
                    className="w-full border border-[var(--rule)] object-contain"
                    loading="eager"
                    decoding="sync"
                  />
                  <figcaption className="mt-1.5 text-center text-sm font-medium">
                    Comparable {idx + 1}
                    {s.address ? ` — ${s.address}` : ""}
                  </figcaption>
                </figure>
              ) : null,
            )}
          </PhotoAnnexPages>
        </section>
      ) : null}

      <A4DocumentAnnex
        heading={titleAnnex?.heading ?? "Annexure — Certificate of Title"}
        pages={titlePages}
      />
      <A4DocumentAnnex
        heading={surveyAnnex?.heading ?? "Annexure — Survey Plan"}
        pages={surveyPages}
      />
      {extraAnnexGroups.map((g) => (
        <A4DocumentAnnex
          key={g.id}
          heading={g.title}
          pages={g.pages}
          pageHeading={(_page, index) => annexPageLabel(g.title, index)}
        />
      ))}

      {/* ---- Maps annexure (only filled map slots) ---- */}
      {mapPhotos.length > 0 ? (
        <section id="report-annexure-maps" className="report-annexure mt-12">
          <h2 className="report-h1 text-center">{mapsAnnex?.heading ?? "Annexure — Maps & planning layers"}</h2>
          <div className="mt-6">
            {mapPhotos.map((photo) => (
              <figure key={photo.id} className="report-map-figure">
                <img src={photo.url} alt={photo.caption || "Map"} />
                <figcaption className="mt-1.5 text-center text-sm font-medium">
                  {photo.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      {get(v, "prop_place_based")?.trim() ? (
        <section id="report-annexure-place-based" className="report-annexure mt-12">
          <h2 className="report-h1 text-center">{placeAnnex?.heading ?? "Annexure — Place-based plans"}</h2>
          <div className="mt-6 space-y-3 text-sm leading-relaxed">
            {get(v, "prop_place_based")!
              .split(/\n+/)
              .map((para) => para.trim())
              .filter(Boolean)
              .map((para, i) => (
                <p key={i}>{para}</p>
              ))}
          </div>
          <InlineMap
            photos={draft.photos}
            slot="map_place_based"
            caption="Place-based plans map"
          />
        </section>
      ) : null}
    </article>
  );
}
