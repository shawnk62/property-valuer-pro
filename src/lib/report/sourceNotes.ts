import type { ComparableSale } from "./types";

/** A line the valuer explicitly marked as an internal note, e.g. "Source note: ..." or "[Working note] ...". */
const MARKED_NOTE = /^\s*(?:\[\s*(?:source|working)\s+notes?\s*\]|(?:source|working)\s+notes?\s*:)/i;

/**
 * Source notes and working notes are internal. They must not appear on a
 * printed Shawn report.
 *
 * Only lines explicitly marked as a source or working note are removed. Text the
 * valuer typed is never dropped because it shares words with a stored note.
 * When no line is marked, the text is returned unchanged.
 */
export function withoutSourceNotes(text: string, _sales: ComparableSale[]): string {
  if (!text || !text.split("\n").some((line) => MARKED_NOTE.test(line))) return text;
  const kept = text
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .filter((line) => !MARKED_NOTE.test(line))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
  return kept.join("\n\n");
}

/** Printed sale comment. Working-grid narrative, then the comment field. */
export function printedSaleComment(sale: ComparableSale): string {
  return sale.narrative?.trim() || sale.comments?.trim() || "";
}
