import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  CheckboxRow,
  ConditionSelect,
  FieldLabel,
  SelectInput,
  TextInput,
} from "./primitives";
import { DatePickerField } from "./DatePickerField";
import { REQUIRED_SET } from "@/lib/inspection/required";
import { isFilled } from "@/lib/inspection/validation";
import type { InspectionField, InspectionValues } from "@/lib/inspection/types";
import { cn } from "@/lib/utils";
import { PROP_ASSIGNMENT_OPTIONS } from "@/lib/inspection/schema";
import { TYPE_KEYS } from "@/lib/inspection/visibility";
import { areaBasisLabel } from "@/lib/report/areaBasis";
import { isAppliedSignature, SignaturePad } from "@/components/SignaturePad";

interface Props {
  field: InspectionField;
  values: InspectionValues;
  showErrors: boolean;
  onChange: (key: string, value: InspectionValues[string]) => void;
}

function asString(v: InspectionValues[string]): string {
  return typeof v === "string" ? v : "";
}

function asArray(v: InspectionValues[string]): string[] {
  return Array.isArray(v) ? v : [];
}

function HbuZoningSync({
  active,
  zoning,
  stored,
  onChange,
}: {
  active: boolean;
  zoning: string;
  stored: string;
  onChange: Props["onChange"];
}) {
  useEffect(() => {
    if (!active || !zoning) return;
    if (/^other$/i.test(stored)) return;
    if (stored === zoning) return;
    onChange("prop_hbu_vacant", zoning);
  }, [active, zoning, stored, onChange]);
  return null;
}

export function FieldRenderer({ field, values, showErrors, onChange }: Props) {
  const required = REQUIRED_SET.has(field.name);
  const invalid = showErrors && required && !isFilled(values[field.name]);
  // Office property is measured on NLA; retail / industrial on GLA (label only).
  const fieldLabel =
    field.name === "comm_nla"
      ? `${areaBasisLabel(values) === "NLA" ? "Net lettable area" : "Gross lettable area"} (m²)`
      : field.label;

  // Signature pad — end-of-form sign-off; locks the report when applied
  if (field.name === "sign_sig") {
    const sig = asString(values[field.name]);
    return (
      <div className="space-y-2">
        <FieldLabel htmlFor={field.name} required={required}>
          {field.label}
        </FieldLabel>
        <SignaturePad
          value={sig}
          onChange={(v) => onChange(field.name, v)}
        />
        {isAppliedSignature(sig) ? (
          <p className="text-xs font-medium text-primary">
            Report locked while this signature is applied.
          </p>
        ) : null}
      </div>
    );
  }

  // text + textarea (long notes / place-based plans)
  if (field.type === "text" || field.type === "textarea") {
    const multiline =
      field.type === "textarea" ||
      ("multiline" in field && field.multiline === true);
    return (
      <div className="space-y-2">
        <FieldLabel htmlFor={field.name} required={required}>
          {fieldLabel}
        </FieldLabel>
        <TextInput
          id={field.name}
          value={asString(values[field.name])}
          multiline={multiline}
          invalid={invalid}
          onChange={(v) => onChange(field.name, v)}
        />
      </div>
    );
  }

  if (field.type === "date") {
    return (
      <div className="space-y-2">
        <FieldLabel htmlFor={field.name} required={required}>
          {field.label}
        </FieldLabel>
        <DatePickerField
          id={field.name}
          value={asString(values[field.name])}
          invalid={invalid}
          onChange={(v) => onChange(field.name, v)}
        />
      </div>
    );
  }

  if (field.type === "select") {
    const isDesign = field.name === "imp_design";
    const isLocation = field.name === "nbhd_location";
    const isAssignment = field.name === "prop_assignment";
    const isPropertyType = (TYPE_KEYS as readonly string[]).includes(field.name);
    const isHbuVacant = field.name === "prop_hbu_vacant";
    const zoning = asString(values["prop_zoning"]).trim();
    const storedAssignment = asString(values[field.name]);
    const assignmentDisplay = /^shawn\s*exam$/i.test(storedAssignment)
      ? "Shawn full"
      : storedAssignment;
    const storedHbu = asString(values[field.name]).trim();
    const hbuIsOther = /^other$/i.test(storedHbu);
    const hbuDisplay = isHbuVacant
      ? hbuIsOther
        ? "Other"
        : zoning || storedHbu
      : storedHbu;
    const selectOptions = isAssignment
      ? ([...PROP_ASSIGNMENT_OPTIONS] as string[])
      : isHbuVacant
        ? [...(zoning ? [zoning] : []), ...((field.options ?? []).filter((o) => o !== zoning))]
        : (field.options ?? []);
    return (
      <div className="space-y-2">
        <HbuZoningSync
          active={isHbuVacant}
          zoning={zoning}
          stored={storedHbu}
          onChange={onChange}
        />
        <FieldLabel htmlFor={field.name} required={required}>
          {field.label}
        </FieldLabel>
        <SelectInput
          id={field.name}
          value={isAssignment ? assignmentDisplay : isHbuVacant ? hbuDisplay : asString(values[field.name])}
          options={selectOptions}
          invalid={invalid}
          onChange={(v) => onChange(field.name, v)}
        />
        {isDesign ? (
          <p className="text-xs text-muted-foreground">
            Selecting a style pre-fills typical construction features (foundations, cladding, roof, linings, verandahs, etc.). You can change or clear any item afterwards.
          </p>
        ) : null}
        {isLocation ? (
          <p className="text-xs text-muted-foreground">
            Selecting a location pre-fills typical neighbourhood, street and site features (built-up density, roads, lighting, services, fencing, etc.). You can change or clear any item afterwards.
          </p>
        ) : null}
        {isPropertyType && asString(values[field.name]) ? (
          <button
            type="button"
            className="text-xs font-medium text-primary underline-offset-2 hover:underline"
            onClick={() => {
              for (const key of TYPE_KEYS) onChange(key, "");
            }}
          >
            Change property type
          </button>
        ) : null}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <CheckboxRow
        id={field.name}
        label={field.label}
        checked={values[field.name] === true}
        onChange={(v) => onChange(field.name, v)}
      />
    );
  }

  if (field.type === "single_row") {
    return (
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="font-serif text-base font-medium text-foreground">{field.label}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {field.fields.map((child) =>
            child.type === "select" ? (
              <div key={child.name} className="space-y-1.5">
                <FieldLabel htmlFor={child.name} className="text-xs uppercase tracking-wide text-muted-foreground">
                  {child.label}
                </FieldLabel>
                <SelectInput
                  id={child.name}
                  value={asString(values[child.name])}
                  options={child.options}
                  onChange={(v) => onChange(child.name, v)}
                />
              </div>
            ) : (
              <div key={child.name} className="space-y-1.5">
                <FieldLabel htmlFor={child.name} className="text-xs uppercase tracking-wide text-muted-foreground">
                  {child.label}
                </FieldLabel>
                <TextInput
                  id={child.name}
                  value={asString(values[child.name])}
                  onChange={(v) => onChange(child.name, v)}
                />
              </div>
            ),
          )}
        </div>
      </div>
    );
  }

  if (field.type === "checkbox_group") {
    return <CheckboxGroup field={field} values={values} onChange={onChange} />;
  }

  // Unknown field type — do not crash the wizard
  console.warn("[FieldRenderer] unsupported field type", field.name, (field as { type?: string }).type);
  return (
    <div className="space-y-2 rounded-md border border-dashed border-border p-3">
      <FieldLabel htmlFor={field.name} required={required}>
        {field.label}
      </FieldLabel>
      <TextInput
        id={field.name}
        value={asString(values[field.name])}
        multiline
        invalid={invalid}
        onChange={(v) => onChange(field.name, v)}
      />
      <p className="text-xs text-muted-foreground">Unsupported control type; editing as text.</p>
    </div>
  );
}

function CheckboxGroup({
  field,
  values,
  onChange,
}: {
  field: Extract<InspectionField, { type: "checkbox_group" }>;
  values: InspectionValues;
  onChange: (key: string, value: InspectionValues[string]) => void;
}) {
  const selected = asArray(values[field.name]);
  const [open, setOpen] = useState(selected.length > 0 || field.items.length <= 12);

  const toggle = (id: string) => {
    const next = selected.includes(id)
      ? selected.filter((s) => s !== id)
      : [...selected, id];
    // Keep stored order identical to schema order, not tap order.
    const ordered = field.items.map((i) => i.id).filter((i) => next.includes(i));
    onChange(field.name, ordered);
  };

  const runs = splitIntoRuns(field);

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="font-serif text-base font-medium text-foreground">{field.label}</span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {selected.length > 0 ? (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
              {selected.length} selected
            </span>
          ) : null}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open ? (
        <div className="space-y-4 border-t border-border px-4 py-4">
          <div className="space-y-4">
            {runs.map((run, i) => (
              <div key={run.heading ?? i} className="space-y-2">
                {run.heading ? (
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {run.heading}
                  </p>
                ) : null}
                {/* Column flow: reading down each column follows schema order. */}
                <div className="gap-2 [column-fill:balance] sm:columns-2 lg:columns-3">
                  {run.items.map((item) => (
                    <div key={item.id} className="mb-2 break-inside-avoid">
                      <CheckboxRow
                        id={item.id}
                        label={item.label}
                        checked={selected.includes(item.id)}
                        onChange={() => toggle(item.id)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {field.condition_field || field.notes_field ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {field.condition_field ? (
            <div className="space-y-1.5">
              <FieldLabel
                htmlFor={field.condition_field}
                className="text-xs uppercase tracking-wide text-muted-foreground"
              >
                Condition
              </FieldLabel>
              <ConditionSelect
                id={field.condition_field}
                value={asString(values[field.condition_field])}
                onChange={(v) => onChange(field.condition_field!, v)}
              />
            </div>
            ) : null}
            {field.notes_field ? (
            <div className="space-y-1.5 sm:col-span-2">
              <FieldLabel
                htmlFor={field.notes_field}
                className="text-xs uppercase tracking-wide text-muted-foreground"
              >
                Notes
              </FieldLabel>
              <TextInput
                id={field.notes_field}
                value={asString(values[field.notes_field])}
                multiline
                onChange={(v) => onChange(field.notes_field!, v)}
              />
            </div>
            ) : null}
          </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type CheckboxItem = Extract<InspectionField, { type: "checkbox_group" }>["items"][number];
type Run = { heading?: string; items: CheckboxItem[] };

/**
 * Purely presentational grouping: keeps related runs of options together on
 * screen. Item ids, labels and their schema order are never changed.
 */
const RUN_HEADINGS: Record<string, Record<string, string>> = {
  fence: {
    fence_fenced: "General",
    fence_colorbond: "Materials",
    fence_two_wire: "Rural wire",
    fence_star_picket: "Posts & yards",
    fence_front: "Boundaries",
    fence_vehicle_gates: "Gates",
    fence_other: "Other",
  },
};

function splitIntoRuns(field: Extract<InspectionField, { type: "checkbox_group" }>): Run[] {
  const headings = RUN_HEADINGS[field.name];
  if (!headings) return [{ items: field.items }];

  const runs: Run[] = [];
  for (const item of field.items) {
    const heading = headings[item.id];
    if (heading || runs.length === 0) runs.push({ ...(heading ? { heading } : {}), items: [] });
    runs[runs.length - 1]!.items.push(item);
  }
  return runs;
}
