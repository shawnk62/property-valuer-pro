import { fieldKeys, labelForField, sections } from "@/lib/inspection/schema";
import type { InspectionField, InspectionValues } from "@/lib/inspection/types";
import { describeLandUseMix, stripLandUsePercentages } from "@/lib/narrative/landUseMix";
import { titleAdviceFacts } from "@/lib/report/titleAdvices";
import { getReportTypeConfig, isShawnExamType } from "@/lib/report/reportTypes";
import { isCommercialType, isIndustrialType } from "@/lib/inspection/visibility";

export interface BlockPrompt {
  system: string;
  prompt: string;
}

function assignmentType(values: InspectionValues): string {
  const v = values["prop_assignment"];
  return typeof v === "string" ? v : "valuation report";
}

function isShawnAssignment(values: InspectionValues): boolean {
  const assignment = assignmentType(values);
  return /shawn/i.test(assignment) || isShawnExamType(getReportTypeConfig(assignment).id);
}

/**
 * Style guide by report type — aligned to issued Peterson samples.
 * Stamp Duty – Murray (Bassett Road sample): moderate detail, factual multi-sentence
 * paragraphs, "subject property / subject allotment" openings, no marketing language.
 * Stamp Duty – Phil: tighter / more compact.
 * CGT: fuller comparison detail.
 */
function styleGuide(type: string): string {
  const t = type.toLowerCase();
  if (t.includes("murray") && t.includes("stamp")) {
    return `
This is a Stamp Duty – Murray valuation. Match Murray Peterson sample style (e.g. Bassett Road stamp duty reports):
- Length: moderate — typically 2–5 sentences per block, or 2–3 short paragraphs for the summary description.
- Openings: prefer "The subject property…", "The subject allotment…", "This is predominantly…".
- Use "allotment" for the subject site (not "lot"), except in fixed legal phrases.
- Include concrete recorded facts (beds/baths, materials, age, ancillary counts, shape, position, topography, orientation, flood where recorded).
- Plain Australian valuation English. Short direct sentences. No marketing language.
- Do not invent facts. Omit unrecorded detail.`;
  }
  if (t.includes("murray") && (t.includes("family") || t.includes("singly"))) {
    return `
This is a Family Law – Murray valuation (Singly Appointed Family Law Matter). Match Murray Peterson sample style (e.g. Woodcliffe Crescent / unit family-law reports):
- Length: moderate detail — summary DESCRIPTION is typically 2–3 short paragraphs.
- Unit/strata: open with "The subject property is a [beds] bedroom, [baths] bathroom unit located in '[complex]'…" including storeys, unit count, level/tower, and complex features (pool, lift, secure parking) when recorded.
- Building construction paragraph: walls, roof, foundations, levels of accommodation, car parking, lift — only as recorded.
- Parent allotment paragraph: "The subject parent allotment is [area], [shape], [inside/corner], facing [orientation]…" plus retaining/topography if recorded.
- Neighbourhood: short (1–3 sentences). Services: one compact sentence.
- Prefer "allotment" / "parent allotment" for site. Plain Australian valuation English. No marketing language. Do not invent facts.`;
  }
  if (t.includes("murray") && t.includes("cgt")) {
    return `
This is a CGT – Murray valuation (including retrospective). Match Murray Peterson CGT sample style (e.g. Gower Street Holland Park West):
- Summary DESCRIPTION: typically TWO short paragraphs only —
  (1) "The subject property is a [set] [materials] dwelling with X bedrooms and Y bathrooms. The dwelling was constructed circa [year]."
  (2) "The subject allotment is [area], [shape] and [inside/corner], facing [orientation]. [Topography / retaining / crossfall if recorded]."
- Neighbourhood: 1–3 short sentences. Site physical: same density as paragraph 2 above.
- Services: one compact sentence. Condition: 1–2 short sentences.
- Sales comments: detailed comparison paragraphs (3–6 sentences) as for CGT.
- Prefer "The subject property…" / "The subject allotment…". Use "allotment" for the site. Plain valuation English. No marketing language. Do not invent facts.`;
  }
  if (t.includes("murray")) {
    return `
This is a Murray Peterson valuation report. Match Murray sample tone (Bassett Road / Woodcliffe Crescent / Gower Street samples):
- Factual, moderately detailed Australian valuation English (2–5 sentences per block; summary description typically 2 short paragraphs for suburban houses, 2–3 for complex/unit).
- Prefer "The subject property…" / "The subject allotment…" / "The subject parent allotment…" openings.
- Use "allotment" for the subject site. Include recorded facts only. No marketing language.`;
  }
  if (t.includes("phil") && t.includes("family") && t.includes("joint")) {
    return `
This is a Joint Family Law – Phil valuation. Match the Currimundi jointly-appointed sample:
- Very compact. Neighbourhood is often one sentence ("This is predominantly a single unit residential area.").
- Site physical: one short sentence. Services: one compact list sentence ("Water, electricity, sewerage and telephone are available.").
- Brief / 7.1: one tight sentence (e.g. "A lowset rendered and tile dwelling.").
- Accommodation: short factual sentences for rooms, cars, pool, solar, HVAC — no marketing.
- Remarks follow the Joint Family Law – Phil sequence (pest recommendation first; no auction closer).
- Use "allotment" for the site. Do not invent facts.`;
  }
  if (t.includes("shawn")) {
    return `
This is a Shawn valuation report.
Neighbourhood / locality is a flowing valuation section, not a list of notes.
Write from the largest area to the smallest, then amenities and transport:
1. Open with the state, the city or regional centre and the local government area in one sentence. Name Australia in that sentence. Do not write "Australia" or "The property is located in Australia" as its own sentence or paragraph.
2. Suburb — one or two paragraphs covering position in the city, character, accepted population and change. Do not restate the same character in five sentences.
3. Immediate locality and named estate if recorded.
4. Neighbouring development in qualitative terms only.
5. Amenities (schools, shopping) — names and measured distances woven into one paragraph.
6. Access to transport — station, bus, the nearest freeway or motorway, airport/port in one paragraph.
Cover each distinct accepted fact once. Merge overlapping character lines. Do not drop unique names, distances or official population figures.
Do not start consecutive sentences with the suburb name. Vary openings (The suburb / The locality / Neighbouring development / Services and amenities / Access).
No brochure language (peaceful lifestyle, lush surroundings, family-friendly feel) unless that wording is the only accepted fact and then tone it down to valuation English.
Do not use numerical values for built-up extent or land use. Use predominantly, mainly, some, a few, limited.`;
  }
  if (t.includes("stamp duty")) {
    return `
This is a Stamp Duty – Phil valuation: prefer concise wording.
Avoid long marketing-style descriptions. One tight paragraph is usually enough.`;
  }
  if (t.includes("cgt")) {
    return `
This is a CGT / full valuation report: allow fuller comparison detail where the data supports it.
Plain valuation English; short sentences preferred over long compounds.`;
  }
  return "";
}

/** @deprecated use styleGuide — kept as alias for any residual calls */
function brevityHint(type: string): string {
  return styleGuide(type);
}

function formatValueLine(label: string, raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null;
    return `${label}: ${raw.map(String).join(", ")}`;
  }
  if (typeof raw === "boolean") {
    return raw ? `${label}: Yes` : null;
  }
  const s = String(raw).trim();
  if (!s || s === "Select" || s === "—") return null;
  return `${label}: ${s}`;
}

/**
 * Collect filled answers for the given schema sections.
 * Walks single_row children and checkbox_group keys (not only the parent name),
 * so values like svc_water_type are included for AI prompts.
 */
function sectionAnswers(values: InspectionValues, sectionIds: string[]): string {
  const relevant = sections.filter((s) => sectionIds.includes(s.id));
  const lines: string[] = [];
  for (const section of relevant) {
    for (const field of section.fields as InspectionField[]) {
      for (const key of fieldKeys(field)) {
        const label =
          field.type === "single_row"
            ? labelForField(key)
            : key === field.name
              ? field.label
              : labelForField(key);
        const line = formatValueLine(label, values[key]);
        if (line) lines.push(line);
      }
    }
  }
  return lines.length ? lines.join("\n") : "No specific details recorded.";
}

/** Explicit site-services lines for §6.2 (always prefers *_type values). */
function siteServicesAnswers(values: InspectionValues): string {
  const keys = [
    "svc_water_type",
    "svc_sewer_type",
    "svc_elec_type",
    "svc_elec_3phase",
    "svc_gas_type",
    "svc_storm_type",
    "svc_tel_type",
    "svc_internet_type",
  ] as const;
  const lines: string[] = [];
  for (const key of keys) {
    const line = formatValueLine(labelForField(key), values[key]);
    if (line) lines.push(line);
  }
  // Also include any other filled section-2 answers (topography, access, etc.)
  const rest = sectionAnswers(values, ["2"]);
  if (rest !== "No specific details recorded.") {
    for (const line of rest.split("\n")) {
      if (!lines.includes(line)) lines.push(line);
    }
  }
  return lines.length ? lines.join("\n") : "No specific details recorded.";
}

/**
 * Component condition ratings + notes for §9.2 Condition of Improvements.
 * Prefer keys ending in _cond / _notes and overall/defects fields.
 */
function conditionOfImprovementsAnswers(values: InspectionValues): string {
  const sectionIds = ["3", "special_design", "3A", "4", "4A", "5", "6"];
  const relevant = sections.filter((s) => sectionIds.includes(s.id));
  const conditionLines: string[] = [];
  const noteLines: string[] = [];
  const otherLines: string[] = [];

  for (const section of relevant) {
    for (const field of section.fields as InspectionField[]) {
      for (const key of fieldKeys(field)) {
        const label =
          field.type === "single_row"
            ? labelForField(key)
            : key === field.name
              ? field.label
              : labelForField(key);
        const line = formatValueLine(label, values[key]);
        if (!line) continue;
        if (/_cond$/i.test(key) || /condition/i.test(label)) {
          conditionLines.push(line);
        } else if (
          /_notes$/i.test(key) ||
          /notes/i.test(label) ||
          key === "defects_notes" ||
          key === "other_notes" ||
          key === "kit_overall_notes" ||
          key === "bath_overall_notes" ||
          key === "design_features_notes"
        ) {
          noteLines.push(line);
        } else if (
          key === "overall_cond" ||
          key === "overall_site_cond" ||
          key === "imp_quality" ||
          key === "imp_effage"
        ) {
          otherLines.push(line);
        }
      }
    }
  }

  const blocks: string[] = [];
  if (otherLines.length) {
    blocks.push("Overall ratings:\n" + otherLines.join("\n"));
  }
  if (conditionLines.length) {
    blocks.push("Component condition ratings:\n" + conditionLines.join("\n"));
  }
  if (noteLines.length) {
    blocks.push("Section notes / defects:\n" + noteLines.join("\n"));
  }
  return blocks.length ? blocks.join("\n\n") : "No specific details recorded.";
}

const BASE_RULES = `
You are writing formal valuation narrative for a Queensland Registered Valuer's report (Peterson Property Valuations style).
Write in plain, professional Australian valuation English suitable for inclusion in the report.
Use Australian spelling only (neighbourhood, analyse, organisation, coloured, practising, metres, kilometres). Never use American spelling.
Describe only what is recorded in the inspection data. Do not invent measurements, materials, values, or conditions.
If a detail is not recorded, omit it rather than guess.
Use third-person, objective tone. Avoid marketing language.
Do not repeat the same content word in a single sentence (e.g. do not write "The subject allotment is hatchet shaped and positioned as an inside allotment" — write "The subject allotment is hatchet shaped and occupies an inside position" or "The subject is a hatchet-shaped inside allotment").
Paragraphing (all report types): use professional report-writing paragraph breaks. Do not dump every sentence into one long paragraph. Start a new paragraph when the topic changes (e.g. dwelling vs allotment; services vs overlays; sales commentary vs value). A short one-sentence paragraph is acceptable when that is all the section requires. Separate paragraphs with a blank line.
When you name a published source, cite it in Harvard author-date form in the same sentence: Author (Year), or (Author Year) if the author is not part of the sentence. Do not invent a source. Do not leave a market figure without its source and year.
`.trim();


/** How to describe improvements in any narrative block, any report type. */
const IMPROVEMENTS_PROSE_RULES = `
Improvements prose rules (all report types):
- One idea per paragraph. Short sentences. New paragraph when the topic changes.
- Paragraph 1 — dwelling only: set/level (lowset/highset), style, wall materials, roof coverings. Do not attach foundations, internals, services, fencing or condition to this sentence.
- Paragraph 2 — structure: foundations and floor structure only. Never write "roof coverings on [foundations]" (that reads as the roof sitting on the stumps). Prefer "timber stump foundations" not "timber stumps foundations".
- Internals (floors, linings, ceilings, storage, lighting, ventilation) in their own paragraph — not glued onto the construction sentence.
- Ground improvements (fencing, landscaping, pool, sheds) in their own paragraph. Do not put fencing in the dwelling sentence.
- Condition in its own sentence/paragraph, or omit it here if a separate condition section exists. Never tack ", in good condition," into a feature list.
- Services belong in the services block, not inside the improvements sentence.
- Do not paste dropdown labels as a comma list ("featuring A, B, C, D, E, in good condition, with F").
- Avoid form-speak where a plain phrase exists (e.g. "mixed natural and artificial lighting" only if that is what was recorded; otherwise name the recorded item once).
`.trim();

export function buildBlockPrompt(
  blockKey: string,
  values: InspectionValues,
  extras?: { locationContext?: string },
): BlockPrompt {
  const type = assignmentType(values);

  switch (blockKey) {
    case "instructions":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 1.1 Instructions from the client for a ${type} valuation report.

Use only these recorded facts:
Instructing party name: ${typeof values["instr_from_name"] === "string" ? values["instr_from_name"] : ""}
Email: ${typeof values["instr_from_email"] === "string" ? values["instr_from_email"] : ""}
Mobile: ${typeof values["instr_from_mobile"] === "string" ? values["instr_from_mobile"] : ""}
Client instructions: ${typeof values["instr_client"] === "string" ? values["instr_client"] : ""}
Purpose: ${typeof values["insp_purpose"] === "string" ? values["insp_purpose"] : type}
Address fields:
${sectionAnswers(values, ["1"])}

Rules:
- One or two short paragraphs.
- Open with who instructed the valuation and of which property.
- Include the client's instructions when recorded. Do not invent a scope of work.
- Do not repeat the heading "Instructions".
- Do not invent contact details.`,
      };
    case "site":
      return {
        system: BASE_RULES,
        prompt: `Write a "Site Details" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["2"])}

Describe the site, topography, access, services to the site, and any site-specific features recorded.`,
      };
    case "improvements-construction":
      return {
        system: BASE_RULES,
        prompt: `Write an "Improvements — Construction" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["3"])}

Describe the construction of the dwelling, roof, walls, foundations, and any special construction features recorded.`,
      };
    case "improvements-internal":
      return {
        system: BASE_RULES,
        prompt: `Write an "Improvements — Internal" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["3A"])}

Describe the internal layout, rooms, finishes, kitchen, bathrooms, and any internal features recorded.`,
      };
    case "services":
      return {
        system: BASE_RULES,
        prompt: `Write a "Building Services" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["4"])}

Describe the services recorded (power, water, sewer, heating/cooling, etc.) and their condition if noted.`,
      };
    case "external":
      return {
        system: BASE_RULES,
        prompt: `Write an "External Areas & Ancillary" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["5"])}

Describe external areas, outbuildings, fencing, driveways, landscaping, pools, and ancillary improvements recorded.`,
      };
    case "overall":
      return {
        system: BASE_RULES,
        prompt: `Write an "Overall Condition & Remarks" paragraph for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["6"])}

Summarise the overall condition and any final remarks or qualifications recorded.`,
      };

    /* ---- Report workspace narrative blocks (Narrative tab) ---- */
    case "location":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 5.1 Location only for a ${type} valuation report.

Location is the position of the property relative to the CBD, nearest main town or regional centre. Distances to schools, public transport or beaches may be noted only if they appear in the inspection data. Do not describe the locality or neighbouring development.

${extras?.locationContext?.trim() || "CALCULATED LOCATION: none. Do not invent kilometres or compass direction."}

Inspection address:
${sectionAnswers(values, ["1"])}

Rules:
- Use the CALCULATED LOCATION sentence unchanged when one is supplied.
- One short paragraph. No neighbourhood character, land use mix, site shape, topography, access, services or zoning.
- Do not invent distances or centres.
- Do not repeat the section number or the heading "Location". Start with the location sentence.`
      };
    case "neighbourhood": {
      const landUse = describeLandUseMix(values);
      const commercialOrIndustrial = isCommercialType(values) || isIndustrialType(values);
      const kindLabel = isIndustrialType(values) ? "industrial" : "commercial";
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 5.2 Neighbourhood / Locality for a ${type} valuation report.

${
  isShawnAssignment(values) && commercialOrIndustrial
    ? `STRUCTURE (mandatory for Shawn commercial and industrial reports). One paragraph per level that has data, then separate paragraphs for amenities and for transport:
1. Open with Queensland, the city or regional centre and the local government area in one sentence. Name Australia in that sentence. Do not write "Australia" or "The property is located in Australia" as its own sentence or paragraph.
2. Suburb or precinct character, accepted population, accepted change. Describe the area as a ${kindLabel} or mixed-employment locality, not as a residential suburb.
3. Immediate locality and named estate or industrial precinct if recorded.
4. Neighbouring development — qualitative land use only. Prefer neighbouring employment uses (warehouse, factory, office, retail, logistics) over dwelling types.
5. Amenities — weave in every accepted amenities fact (school count, named centres, distances and directions).
6. Transport — weave in every accepted transport fact (station, bus, the nearest freeway or motorway, airport/port). Note loading and heavy-vehicle access only if recorded.
Do not open with the street address. Do not compress this into three short paragraphs if accepted facts remain unused.
Professional valuation prose. Start with the state and the local government area, then the suburb or precinct, then the estate. Use qualitative land-use terms (predominantly, a few, some). Do not use exact percentages. Include every ticked accepted fact. Do not append raw facts as their own sentences. Do not invent citations.`
    : isShawnAssignment(values)
    ? `STRUCTURE (mandatory for Shawn reports). One paragraph per level that has data, then separate paragraphs for amenities and for transport:
1. Open with Queensland, the city or regional centre and the local government area in one sentence. Name Australia in that sentence. Do not write "Australia" or "The property is located in Australia" as its own sentence or paragraph.
2. Suburb character, accepted population, accepted change.
3. Immediate locality and named estate if recorded.
4. Neighbouring development — qualitative land use only.
5. Amenities — weave in every accepted amenities fact (school count, named centres, distances and directions).
6. Transport — weave in every accepted transport fact (station, bus, the nearest freeway or motorway, airport/port).
Do not open with the street address. Do not compress this into three short paragraphs if accepted facts remain unused.
Professional valuation prose. Start with the state and the local government area, then the suburb, then the estate. Use qualitative land-use terms (predominantly, a few, some). Do not use exact percentages. Include every ticked accepted fact. Do not append raw facts as their own sentences. Do not invent citations.`
    : `Required content only:
- the immediate locality, and
- neighbouring development,
drawing attention to recorded positive or negative features that may affect value or marketability, including significant demographic change if recorded.`
}

LAND USE MIX (qualitative guide only — do not write percentages or figures):
${landUse || "No land-use mix recorded."}

Inspection data (neighbourhood and character only):
${sectionAnswers(stripLandUsePercentages(values), ["1A"])}

${extras?.locationContext?.trim() || ""}

Rules:
- Do not state CBD or town distances. That belongs under Location unless they appear under ACCEPTED FACTS.
- Do not describe site shape, topography, access, services or zoning.
- Use only qualitative phrases (predominantly, mainly, some, a few). Never quote land-use percentages, built-up percentages, or similar figures. An official suburb population may be used only if it is an ACCEPTED FACT.
- MUST INCLUDE every item listed under ACCEPTED FACTS / MUST INCLUDE. Paraphrase allowed; omission is not.
- Ignore unverified search notes that are not in that list.
- Use GOOGLE / accepted amenity and transport wording as recorded (names, counts, distances, directions). Do not invent extras.
- Name positive or negative features only if they appear in the data.
- ${
  isShawnAssignment(values)
    ? "Shawn: write a complete locality section (typically 6–10 short paragraphs). Brevity rules for Murray or Phil do not apply."
    : "Murray: 1–3 short sentences. Phil Stamp Duty: one tight paragraph if data exists."
}
- No marketing language.`,
      };
    }
    case "marketAustralia":
    case "marketState":
    case "marketRegion":
    case "marketLocality": {
      const scale =
        blockKey === "marketAustralia"
          ? "6.1 Australia"
          : blockKey === "marketState"
            ? "6.2 State"
            : blockKey === "marketRegion"
              ? "6.3 Region"
              : "6.4 Locality";
      const commercialOrIndustrial = isCommercialType(values) || isIndustrialType(values);
      const kindLabel = isIndustrialType(values) ? "industrial" : "commercial";
      const focus =
        commercialOrIndustrial
          ? blockKey === "marketAustralia"
            ? `national Australian ${kindLabel} market conditions only — occupancy, vacancy, net effective rents, incentives, yields, land values and building rates`
            : blockKey === "marketState"
              ? `state ${kindLabel} market conditions only (Queensland unless the inspection records another state) — occupancy, vacancy, net effective rents, incentives, yields, land values and building rates`
              : blockKey === "marketRegion"
                ? `the city or regional ${kindLabel} market that contains the subject suburb — not national commentary and not the street-level locality`
                : `the suburb or immediate locality ${kindLabel} market only — rents, yields, vacancy, demand and supply for similar property, not the 5.2 physical locality description`
          : blockKey === "marketAustralia"
            ? "national Australian residential market conditions only"
            : blockKey === "marketState"
              ? "state residential market conditions only (Queensland unless the inspection records another state)"
              : blockKey === "marketRegion"
                ? "the city or regional market that contains the subject suburb — not national commentary and not the street-level locality"
                : "the suburb or immediate locality market only — prices, demand and supply for similar property, not the 5.2 physical locality description";
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write ${scale} market commentary for a ${type} valuation report. Confine the commentary to ${focus}.

${extras?.locationContext?.trim() || "ACCEPTED FACTS: none."}

Rules:
- Synthesise ACCEPTED FACTS into connected professional paragraphs. Comprehensive, not lengthy. Do not copy the list sentence-by-sentence.
- Use every accepted fact. Do not write that no data was recorded if accepted facts are listed above. Prefer commercial or industrial measures where the job is commercial or industrial, but still use any accepted residential fact that the valuer has ticked.
- Cover every distinct accepted topic. Typical topics, only when present in the accepted facts: macro or micro economic conditions (interest rates, finance availability); supply and demand; state of this class of market versus earlier conditions; incentives; competing or planned estates; estate stages and expected completion; buyer profile; market drivers; environmental events affecting the market; local price range; volume of similar property on the market; mortgagee-sale activity; what typical buyers consider.
- If an accepted fact is an agent's or developer's observation, attribute it as advice received, do not present it as the valuer's unaided opinion.
- When two or more sources give different figures for the same item, cite ONE range from the lowest to the highest accepted figure. Do not list each source's statistic separately.
- Do not invent rates, incentives, estate stages, mortgagee activity or buyer profiles that are not in the accepted facts.
- Name the source and the period in each paragraph that cites a figure. Cite every published source in Harvard author-date form in the same sentence: Author (Year), or (Author Year). Do not leave a market figure without its source and year. Do not invent a source.
- Every sentence that contains a number, percentage, rent, yield, vacancy rate, take-up figure or price must include its source in Harvard form in that same sentence. Do not cite a source for a figure that came from a different accepted fact.
- If an accepted fact has a source, use that source. Do not substitute a different publisher.
- Do not use source notes or working notes.
- Do not describe the subject allotment, overlays, or comparable sales.
- Do not write the 5.2 physical locality / amenity tour here.
- Two to five paragraphs when enough facts exist. Australian spelling.
- No marketing language.`,
      };
    }
        case "brief":
      return {
        system: BASE_RULES + styleGuide(type) + "\n\n" + IMPROVEMENTS_PROSE_RULES,
        prompt: `Write the DESCRIPTION / brief for the valuation summary page of a ${type} report.

Inspection data:
${sectionAnswers(values, ["1", "2", "3", "5", "6"])}

When type includes Murray, match Murray sample structure and density:

CGT – Murray (Gower Street sample) — prefer TWO short paragraphs:
Paragraph 1 — "The subject property is a [set] [materials] dwelling with X bedrooms and Y bathrooms. The dwelling was constructed circa [year]."
Paragraph 2 — "The subject allotment is [area], [shape] and [inside/corner], facing [orientation]. [Benching / retaining / crossfall if recorded]."

House / rural Stamp Duty – Murray (Bassett Road): up to 3 paragraphs (improvements; ancillary; allotment).

Unit / strata Family Law – Murray (Woodcliffe Crescent): unit in complex; building construction; parent allotment.

For Phil Stamp Duty: keep wording concise; still use a new paragraph when the topic changes (e.g. dwelling then allotment).
Use "allotment" / "parent allotment" for the site.
Do not stack construction, internals, fencing, services and condition into one sentence.
If the inspection records vacant land (or a vacant subtype), describe the allotment only. Do not invent a dwelling.
If the inspection records commercial premises (NLA, GBA, occupancy, shopfront), describe those. Do not invent bedrooms or a house.
Do not invent facts.`,
      };
        case "sitePhysical":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 6.1 "Physical Description" of the subject allotment for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["1", "2"])}

Murray sample pattern (use when type includes Murray):
"The subject allotment is [area], [shape] and [inside/corner], facing [orientation]. [Topography sentence]. [Boundary / flood / creek only if recorded]."
Typically 2–4 short sentences. Use "allotment" not "lot". Include allotment shape, lot position, topography, dimensions/orientation, site area and property type/classification when recorded.
If adjoining-property ticks or notes are recorded (adj_props, adj_props_interface, adj_props_notes), include one short sentence on neighbouring uses and any recorded impact (height, reserve, buffer, overlooking). Do not invent adjoining uses.
If title administrative advices are recorded below, do not describe the allotment as unaffected by them. Do not invent a dollar adjustment.
${titleAdviceFacts(values)}`,
      };
        case "siteIdentification":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write a short paragraph on how the subject allotment was identified for a ${type} valuation report.

Inspection data:
site_ident, site_ident_notes, exam_identification and address fields from:
${sectionAnswers(values, ["1", "2"])}

Open with "The subject allotment was identified…". Use only recorded methods (street address, lot and plan, survey pegs, neighbouring known addresses, title, survey plan, cadastral map, aerial imagery, GPS, occupier confirmation). Do not invent methods. One or two sentences.`,
      };
    case "legalAccess":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the legal access paragraph for section 2.2 of a ${type} valuation report.

Inspection data (legal_access, legal_access_from, legal_access_notes, encumbrances, address):
${sectionAnswers(values, ["1", "2"])}

State how and where the allotment gains vehicular access. If a right of way easement or access handle is recorded, say so. Do not describe turning circles or pedestrian ease. One or two sentences. Do not invent an easement.`,
      };
    case "titleSearchNarrative":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the title-search narrative for a ${type} valuation report from the imported Titles Queensland search only.

Full search text:
${String(values.title_search_text ?? extras?.locationContext ?? "").slice(0, 14000) || "(no title search imported)"}

Extracted fields:
${sectionAnswers(values, ["1", "2"])}

Cover only title facts that are not already in the 2.2 Title Particulars table or the 2.3 Particulars of Land table.
Do not mention title reference, lot and plan, local government, fee simple or other estate, registered owner, easements, encumbrances, or the vegetation notice. Those are already in the tables.
If unregistered dealings are NIL, one sentence is enough. If the title creation date is recorded and is not the search date, you may state it. If nothing remains, return an empty string.
Do not invent dealings, easements or owners.`,
      };
    case "physicalAccess":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the physical ingress/egress paragraph for section 2.3 of a ${type} valuation report.

Inspection data (physical_access, physical_access_notes, vehicular access):
${sectionAnswers(values, ["2", "2C", "5"])}

Comment only on recorded vehicle or pedestrian ease of access. Particularly relevant to industrial and commercial property. If nothing relevant is recorded, return an empty string. Do not invent loading docks or B-double access.`,
      };
        case "servicesAmenities":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 6.2 "Services/Amenities" for a ${type} valuation report.

Site services recorded:
${siteServicesAnswers(values)}

Murray sample style: one short factual sentence listing available services, e.g. "Tank water, electricity, septic sewerage and telephone are available."
Use plain service names (town water, sewer, mains power) without parenthetical labels.
Do not invent services.`,
      };
        case "improvements":
      return {
        system: BASE_RULES + styleGuide(type) + "\n\n" + IMPROVEMENTS_PROSE_RULES,
        prompt: `Write the general improvements description (section 7.1) for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["3", "4", "5"])}

Required structure (all types):
1. Dwelling construction only (set/style, walls, roof). Separate sentence for age/beds/baths if recorded.
2. Foundations / floor structure as their own sentence. Do not attach roof to foundations.
3. Internal finishes as their own paragraph if recorded.
4. Ancillary / ground improvements as their own paragraph if recorded.
5. Do not include services or a tacked-on condition clause.

Prefer openings such as "The improvements comprise…" or "The subject property improvements consist of…".
If vacant land is recorded, write that there are no structural improvements other than those actually listed (fencing, services, earthworks). Do not invent a dwelling.
If commercial NLA/GBA/structure/occupancy are recorded, describe the commercial building, not a house.
Do not invent facts.`,
      };
        case "accommodation":
      return {
        system: BASE_RULES + styleGuide(type) + "\n\n" + IMPROVEMENTS_PROSE_RULES,
        prompt: `Write the accommodation narrative for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["3", "4"])}

Murray sample style: short factual sentences — rooms, kitchen/living layout, built-ins, HVAC, outdoor areas only as recorded. Moderate detail, not a room-by-room inventory unless data is rich.
Do not invent facts.`,
      };
        case "conditionImprovements":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 9.2 / condition of improvements for a ${type} valuation report.

Inspection data:
${conditionOfImprovementsAnswers(values)}

Murray sample style: 1–2 short sentences, e.g. "The subject property appears to be in good condition with a level of wear and tear to be expected given the age of the improvements." Reflect overall_cond and component notes only; do not invent defects or engineering conclusions.`,
      };
    case "valuationApproach":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Valuation Approach section for a ${type} valuation report.

State that market value has been assessed by the Direct Comparison Approach unless the inspection records a different method. Then describe how sales are analysed and which points of difference are adjusted for THIS property type (vacant land vs improved residential vs commercial or industrial).

For commercial or industrial property, name direct comparison on a rate per square metre of building and land, capitalisation of net income, and the cost approach as a check. Factors are building area, land area, clear height and loading, office ratio, access and proximity to major transport, zoning, condition and presentation, and the passing and market rent. Do not use residential terms such as accommodation, living area, bedrooms, bathrooms or ancillary improvements.

Inspection data:
${sectionAnswers(values, ["1", "2"])}

Rules:
- Two short paragraphs. Formal valuation English.
- Do not invent a method other than those named above unless the inspection records one.
- Do not quote a dollar value.
- State that the opinion is as at the date of valuation and is not to be read after the reliance period without a review.
- Do not repeat the heading.`,
      };
    case "occupancyOutgoings":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Occupancy and Outgoings section for a commercial or industrial ${type} valuation report.

Use only recorded inspection data. State occupancy, passing rent, outgoings, lease term or WALE, and vacancy if recorded. Do not invent dollar amounts, lease terms, or tenant names.

Inspection data:
Occupancy: ${formatValueLine("Occupancy", values["comm_occupancy"]) || "not recorded"}
Passing rent: ${formatValueLine("Passing rent", values["comm_passing_rent"]) || "not recorded"}
Outgoings: ${formatValueLine("Outgoings", values["comm_outgoings"]) || "not recorded"}
Lease term: ${formatValueLine("Lease term", values["comm_lease_term"]) || "not recorded"}
WALE: ${formatValueLine("WALE", values["comm_wale"]) || "not recorded"}
Vacancy: ${formatValueLine("Vacancy", values["comm_vacancy"]) || "not recorded"}

One or two short professional paragraphs. Do not repeat the heading.`,
      };
    case "swotAnalysis":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write a SWOT analysis for the industrial or commercial property in this ${type} valuation report.

Organise the accepted facts and the subject facts below into four short paragraphs or a compact list under Strengths, Weaknesses, Opportunities and Threats. Strengths and Weaknesses are internal and current. Opportunities and Threats are external and forward-looking. Cite every figure in Harvard author-date form in the same sentence. Do not invent market statistics, vacancy rates, or construction costs. Do not move a fact between quadrants unless the accepted facts support that classification.

Subject facts:
Tenant covenant: ${formatValueLine("Tenant covenant", values["comm_tenant_covenant"]) || "not recorded"}
Remaining lease term: ${formatValueLine("Remaining term", values["comm_remaining_term"]) || "not recorded"}
Condition relative to stock: ${formatValueLine("Condition relative", values["comm_condition_relative"]) || "not recorded"}
Functional adequacy: ${formatValueLine("Functional adequacy", values["func_adequacy"]) || "not recorded"}
Functional notes: ${formatValueLine("Functional notes", values["func_adequacy_notes"]) || "none"}

Accepted external facts:
${extras?.locationContext?.trim() || "ACCEPTED FACTS: none."}

Do not repeat the heading.`,
      };
    case "leaseEvidence":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Lease Evidence commentary for a commercial or industrial ${type} valuation report.

Use only recorded leasing facts. Describe the leasing evidence considered, the adopted net equivalent market rent if recorded, and any material differences. Do not invent rents, incentives, or comparable addresses.

Inspection data:
${sectionAnswers(values, ["2C"])}

One or two short paragraphs. Do not quote a capital value. Do not repeat the heading.`,
      };
    case "capitalisationApproach":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Capitalisation Approach commentary for a commercial or industrial ${type} valuation report.

State that the income approach converts the annual net income into a capital value. Use only recorded rent, outgoings, vacancy, and WALE. Do not invent a capitalisation rate or dollar amounts. If insufficient income data is recorded, write one short sentence that the approach is available where income evidence supports it.

Inspection data:
${sectionAnswers(values, ["2C"])}

One or two short paragraphs. Do not repeat the heading.`,
      };
    case "dcfApproach":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Discounted Cash Flow commentary for a commercial or industrial ${type} valuation report.

State that the DCF projects net cash flows over a holding period and discounts them, with a terminal value from an exit capitalisation rate. Use only recorded rent, outgoings, vacancy, WALE, and any exit rate or horizon recorded in the analysis inputs. Do not invent rates, cash flows, or dollar amounts. If insufficient data is recorded, write one short sentence that the approach is available where multi-year cash flow evidence supports it.

Inspection data:
${sectionAnswers(values, ["2C"])}

One or two short paragraphs. Do not repeat the heading.`,
      };
    case "costApproach":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Cost Approach commentary for a commercial or industrial ${type} valuation report.

Describe the depreciated replacement cost method in one short paragraph. Use only recorded building area, structure, and condition. Do not invent construction costs or depreciation rates. If insufficient data is recorded, write one short sentence that the approach is available as a check method where cost evidence supports it.

Inspection data:
Structure: ${formatValueLine("Structure", values["comm_structure"]) || "not recorded"}
Gross building area: ${formatValueLine("GBA", values["comm_gba"]) || "not recorded"}
Net lettable area: ${formatValueLine("NLA", values["comm_nla"]) || "not recorded"}

Do not repeat the heading.`,
      };
    case "highestBestUse":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Highest and Best Use section for a ${type} valuation report.

Start with the API definition in substance, followed by a concise four-part statement with these exact four short paragraphs drawn ONLY from the recorded inspection and market data:
1. Physically possible: site area, shape/topography and existing improvements (or vacant land).
2. Legally permissible: recorded zoning, planning scheme/LGA, and any recorded overlays/constraints (flood, bushfire, heritage, acid sulfate, easements).
3. Financially feasible: recorded occupancy, rent/market indicators and local demand (do not invent figures).
4. Maximally productive: state the highest and best use conclusion for THIS subject property.

Inspection data:
Zoning: ${formatValueLine("Zoning", values["prop_zoning"]) || "not recorded"}
LGA / Planning scheme: ${formatValueLine("LGA", values["prop_lga"]) || "not recorded"}
Site area: ${formatValueLine("Site area", values["prop_usable_sitearea"] || values["prop_sitearea"]) || "not recorded"}
Shape / Topography: ${[formatValueLine("Shape", values["prop_shape"]), formatValueLine("Topography", values["prop_topography"] || values["prop_slope"])].filter(Boolean).join("; ") || "not recorded"}
Overlays: ${[
          formatValueLine("Flood", values["prop_flood"]),
          formatValueLine("Bushfire", values["prop_bushfire"]),
          formatValueLine("Heritage", values["prop_heritage"]),
          formatValueLine("Acid sulfate", values["prop_acid_sulfate"]),
          formatValueLine("Overlays", values["prop_overlays"]),
          formatValueLine("Easements", values["prop_easements"]),
        ]
          .filter(Boolean)
          .join("; ") || "none recorded"}
Occupancy / Rent: ${[formatValueLine("Occupancy", values["comm_occupancy"]), formatValueLine("Passing rent", values["comm_passing_rent"])].filter(Boolean).join("; ") || "not recorded"}
HBU (improved): ${formatValueLine("HBU", values["prop_hbu"]) || "not recorded"}
HBU as vacant: ${formatValueLine("HBU vacant", values["prop_hbu_vacant"]) || "not recorded"}
HBU vacant notes: ${formatValueLine("HBU notes", values["prop_hbu_vacant_notes"]) || "none"}
Property type: ${[
          values["prop_type_residential"],
          values["prop_type_commercial"],
          values["prop_type_industrial"],
          values["prop_type_rural"],
          values["prop_type_specialised"],
        ]
          .filter(Boolean)
          .join("; ") || "not recorded"}

If the subject is vacant land, conclude the Maximally productive paragraph with:
"The highest and best use of the property is for development as a single unit dwelling in accordance with the current {ZONING} zoning."
Change only the use to match the recorded type (commercial, industrial, rural residential, or primary production). Use the actual zoning name. Do not write "as vacant land".
If zoning is missing, write "in accordance with the current town planning scheme".
Keep each part short (1–2 sentences). Do not invent facts.`,
      };
    case "riskAnalysis":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Property Risk Ratings commentary for a ${type} valuation report.

Use the selected 1–5 scores and the PropertyPRO criteria. One short paragraph per heading, in this order:
Location / Neighbourhood; Land (planning and title); Environmental issues; Improvements; Recent market direction (price); Market volatility; Local / regional economy impact; Market segment conditions.

Selected scores and inspection facts:
${sectionAnswers(values, ["1", "1A", "2", "6"])}
Location rating: ${String(values["risk_location"] ?? "not selected")}
Land rating: ${String(values["risk_land"] ?? "not selected")}
Environment rating: ${String(values["risk_environment"] ?? "not selected")}
Improvements rating: ${String(values["risk_improvements"] ?? "not selected")}
Market direction rating: ${String(values["risk_market_direction"] ?? "not selected")}
Volatility rating: ${String(values["risk_volatility"] ?? "not selected")}
Local economy rating: ${String(values["risk_local_economy"] ?? "not selected")}
Segment rating: ${String(values["risk_segment"] ?? "not selected")}

Rules:
- Name the rating number and label (Low through High) in each paragraph.
- Explain the rating from the official criteria and only recorded facts (flood, overlays, title, condition, vacant land).
- Do not invent market statistics or overlay names.
- Flood commentary must be a complete sentence and must name the flood layer actually checked.
- Omit a heading when no score and no comment are recorded. Do not write "no rating was selected".
- If vacant land is recorded, treat Improvements as vacant-land risk, not a dwelling.
- Do not write percentages.`,
      };
    case "individualCommentary":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 10 Individual Commentary for a ${type} valuation report (student / exam style).

Use only recorded facts:
Address: ${typeof values["prop_address"] === "string" ? values["prop_address"] : ""}
Purpose: ${typeof values["prop_assignment"] === "string" ? values["prop_assignment"] : type}
Property type fields from the inspection.
${sectionAnswers(values, ["1", "3", "5"])}

Write two to four short paragraphs:
- Approach used and why it was appropriate.
- Sources relied on (sales, planning, title) without inventing searches that were not recorded.
- Limitations or what would be checked if more time or information were available.
- A measured statement of confidence in the adopted figure if a value is recorded.

Do not invent sales, overlays, or a value. Do not repeat section headings.`,
      };
    case "remarks": {
      const isPhil = type.toLowerCase().includes("phil");
      const isJointFamilyPhil =
        isPhil && type.toLowerCase().includes("joint") && type.toLowerCase().includes("family");
      if (isJointFamilyPhil) {
        const pool = formatValueLine("Pool", values["pool"]);
        const land = formatValueLine("Landscaping", values["land"]);
        const fence = formatValueLine("Fencing", values["fence"]);
        const overall = formatValueLine("Overall condition", values["overall_cond"]);
        const defects = formatValueLine("Defects", values["defects_notes"]);
        return {
          system: BASE_RULES + styleGuide(type),
          prompt: `Write section 13 Remarks for a Joint Family Law – Phil valuation (Currimundi jointly-appointed sample).

Produce short paragraphs in this exact order. Do not invent facts. Do not add an auction/tender closer. Do not use the “valuation assumes information disclosed…” opening.

1. Exactly: "I recommend that a structural survey and pest inspection be obtained from suitably qualified professionals."
2. Brief description of the dwelling from inspection facts (set/style/materials, bedrooms, notable layout, age if recorded).
3. Car accommodation and ground improvements (garage/carport, fencing, landscaping, pool) only if recorded — each as its own short sentence.
4. Condition: "The dwelling is in {overall condition} condition." If defects/maintenance notes exist, add: "There are a number of building defects/maintenance issues which need attention. See Condition of Improvements in this Report."
5. "I have included N sales." (singular "sale" if 1). Omit if N is unknown.
6. "I assess the value at $X." only if an assessed value is provided; otherwise omit.

Inspection facts:
${sectionAnswers(values, ["2", "3", "4", "5", "6"])}
${overall ? overall + "\n" : ""}${[pool, land, fence].filter(Boolean).join("\n")}
${defects ? defects : ""}
Plain Australian valuation English. Short sentences.`,
        };
      }
      if (isPhil) {
        const pool = formatValueLine("Pool", values["pool"]);
        const land = formatValueLine("Landscaping", values["land"]);
        const fence = formatValueLine("Fencing", values["fence"]);
        const other = formatValueLine("Other notes", values["other_notes"]);
        const defects = formatValueLine("Defects", values["defects_notes"]);
        const overall = formatValueLine(
          "Overall condition",
          values["overall_cond"],
        );
        const groundBits = [pool, land, fence].filter(Boolean).join("\n");
        return {
          system: BASE_RULES + styleGuide(type),
          prompt: `Write section 13 Remarks for a ${type} (Phil / Peterson) valuation report.

You MUST produce paragraphs in this exact order (do not reorder, omit the required fixed lines, or invent facts):

1. Exactly this pattern, substituting the recorded overall condition of improvements (or "good" if not recorded): "The valuation assumes information disclosed by the client, with the overall condition of improvements recorded as {overall condition}, and a full schedule of limitations applies."
2. Exactly: "I recommend that a structural survey and pest inspection be obtained from suitably qualified professionals."
3. A brief property description in the same style as the valuation summary brief description (e.g. "The property comprises a lowset …"). Use only inspection facts below.
4. "The ground improvements include …" drawing only from pool, landscaping and fencing data when present. Skip this sentence if none are recorded.
5. "I have included N comparable sales." (Use singular "sale" if N is 1.) If sales count is unknown, omit this sentence.
6. "I assess the current value at $X." only if an assessed value is provided below; otherwise omit.
7. Any short notes/defects from the data (optional; do not invent).
8. Exactly at the end: "If the property is to be sold it should be offered for sale by Auction or Private Tender."

Inspection facts:
${sectionAnswers(values, ["2", "3", "4", "5", "6"])}
${overall ? overall + "\n" : ""}${groundBits ? groundBits + "\n" : ""}${other ? other + "\n" : ""}${defects ? defects + "\n" : ""}
Write plain professional valuation English. No marketing language. Do not invent structural conclusions.`,
        };
      }
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the Remarks paragraph (report section 13) for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["6"])}

Include only recorded notes, defects, or qualifications. If little is recorded, write one short professional sentence that the valuation assumes information disclosed by the client and that a full schedule of limitations applies. Do not invent defects.`,
      };
    }
    case "titleNotices":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write section 4.4 Title notices for a ${type} valuation report.

Use only the title administrative advices below. If none are recorded, write one sentence that no administrative advice was read from the imported title search.

${titleAdviceFacts(values)}

Rules:
- A VEG NOTICE is not a restoration notice. Restoration notices are entered as RESTORATION.
- A VEG NOTICE is either a property map of assessable vegetation containing a Category A area, or a declared area and its management plan. Do not choose between them unless the dealing image is recorded.
- State the dealing number, lodgement date, status and the Act that applies when recorded.
- Use the looked-up meaning of the advice type. Do not treat an unlisted type as a vegetation notice.
- Assume the advice is confined to land already excluded from the usable area, and say the value should be referred back if the dealing shows it affects usable land.
- Do not invent a dollar adjustment unless a comparable is recorded as not carrying the same notice.
- Do not repeat the heading.`,
      };
    case "salesComments":
      return {
        system: BASE_RULES + styleGuide(type),
        prompt: `Write the comments on comparable sales for a ${type} valuation report.

Inspection data:
${sectionAnswers(values, ["1", "2"])}

Title notices, if any:
${titleAdviceFacts(values)}

If a VEG NOTICE or other administrative advice is recorded, say whether the adopted sales are known to carry the same notice. If that is not recorded, do not make a separate adjustment and say the notice is assumed to be reflected in the estate sales unless a sale is shown to be free of it. Do not invent sale prices or notice status. Do not use source notes or working notes. Do not name a data website or quote an internal note.`,
      };
    default:
      return {
        system: BASE_RULES,
        prompt: `Write a narrative paragraph for the ${blockKey} section of a ${type} valuation report.

Inspection data:
${sectionAnswers(values, [])}
${titleAdviceFacts(values)}`,
      };
  }
}
