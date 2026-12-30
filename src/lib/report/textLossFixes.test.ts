import { describe, expect, test } from "bun:test";
import {
  mergeNarrativeOnLoad,
  mergeNarrativeOnSave,
  type CloudNarrativeSync,
  type LocalNarrativeSync,
} from "./narrativeSync";
import { withoutSourceNotes } from "./sourceNotes";
import type { ComparableSale } from "./types";

const keys = ["capitalisationApproach", "salesComments"];

describe("newer edits win over older saved text", () => {
  test("newer local text beats older cloud text on load", () => {
    const localSync: LocalNarrativeSync = {
      fields: { capitalisationApproach: 2_000 },
      baseRev: 1,
      base: { capitalisationApproach: "Old wording." },
      pending: true,
    };
    const cloudSync: CloudNarrativeSync = {
      rev: 1,
      fields: { capitalisationApproach: 1_000 },
    };
    const result = mergeNarrativeOnLoad({
      cloud: { capitalisationApproach: "Old wording." },
      local: { capitalisationApproach: "Newer wording, including the 10-year bond rise." },
      backup: null,
      cloudSync,
      localSync,
      keys,
    });
    expect(result.narrative.capitalisationApproach).toBe(
      "Newer wording, including the 10-year bond rise.",
    );
    expect(result.pushLocal).toBe(true);
  });

  test("newer cloud text still beats older local text on load", () => {
    const result = mergeNarrativeOnLoad({
      cloud: { capitalisationApproach: "Edited later on the iPad." },
      local: { capitalisationApproach: "Earlier desktop text." },
      backup: null,
      cloudSync: { rev: 3, fields: { capitalisationApproach: 5_000 }, prev: { capitalisationApproach: "Earlier desktop text." } },
      localSync: { fields: { capitalisationApproach: 1_000 }, baseRev: 2, base: { capitalisationApproach: "Earlier desktop text." }, pending: false },
      keys,
    });
    expect(result.narrative.capitalisationApproach).toBe("Edited later on the iPad.");
  });

  test("older incoming text does not overwrite newer stored text on save", () => {
    const result = mergeNarrativeOnSave({
      stored: { capitalisationApproach: "Newer text saved from the other device." },
      incoming: { capitalisationApproach: "Older text from a stale tab." },
      storedSync: { rev: 4, fields: { capitalisationApproach: 9_000 } },
      incomingSync: {
        fields: { capitalisationApproach: 3_000 },
        baseRev: 2,
        base: { capitalisationApproach: "Older text from a stale tab." },
      },
    });
    expect(result.narrative.capitalisationApproach).toBe("Newer text saved from the other device.");
    expect(result.keptStored).toBe(true);
    // The stale tab's text is preserved rather than lost.
    expect(result.conflicts.some((c) => c.text === "Older text from a stale tab.")).toBe(true);
  });

  test("a stale copy without a base cannot overwrite newer timed text", () => {
    const result = mergeNarrativeOnSave({
      stored: { salesComments: "Newer comments." },
      incoming: { salesComments: "Stale comments." },
      storedSync: { rev: 2, fields: { salesComments: 8_000 } },
      incomingSync: { fields: { salesComments: 1_000 }, baseRev: null, base: null },
    });
    expect(result.narrative.salesComments).toBe("Newer comments.");
  });

  test("a newer edit on this device is saved over older stored text", () => {
    const result = mergeNarrativeOnSave({
      stored: { salesComments: "Before." },
      incoming: { salesComments: "After, edited here." },
      storedSync: { rev: 2, fields: { salesComments: 1_000 } },
      incomingSync: { fields: { salesComments: 4_000 }, baseRev: 2, base: { salesComments: "Before." } },
    });
    expect(result.narrative.salesComments).toBe("After, edited here.");
  });

  test("an intentional clear stays cleared", () => {
    const saved = mergeNarrativeOnSave({
      stored: { salesComments: "Text the valuer deleted." },
      incoming: { salesComments: "" },
      storedSync: { rev: 2, fields: { salesComments: 1_000 } },
      incomingSync: { fields: { salesComments: 5_000 }, baseRev: 2, base: { salesComments: "Text the valuer deleted." } },
    });
    expect(saved.narrative.salesComments).toBe("");

    const loaded = mergeNarrativeOnLoad({
      cloud: { salesComments: "" },
      local: { salesComments: "Text the valuer deleted." },
      backup: { salesComments: "Text the valuer deleted." },
      cloudSync: { rev: 3, fields: { salesComments: 5_000 } },
      localSync: { fields: { salesComments: 1_000 }, baseRev: 2, base: { salesComments: "Text the valuer deleted." }, pending: false },
      keys,
    });
    expect(loaded.narrative.salesComments).toBe("");

    const legacyClear = mergeNarrativeOnLoad({
      cloud: { salesComments: "" },
      local: { salesComments: "" },
      backup: { salesComments: "" },
      cloudSync: null,
      localSync: null,
      keys,
    });
    expect(legacyClear.narrative.salesComments).toBe("");
  });

  test("both sides changed the same field: newer kept, other preserved", () => {
    const result = mergeNarrativeOnSave({
      stored: { salesComments: "Cloud edit." },
      incoming: { salesComments: "Local edit, later." },
      storedSync: { rev: 5, fields: { salesComments: 6_000 } },
      incomingSync: { fields: { salesComments: 7_000 }, baseRev: 3, base: { salesComments: "Common start." } },
    });
    expect(result.narrative.salesComments).toBe("Local edit, later.");
    expect(result.conflicts.some((c) => c.text === "Cloud edit.")).toBe(true);
  });
});

describe("print filter keeps the valuer's own narrative", () => {
  const sales = [
    {
      id: "s1",
      comments:
        "The 5.37% yield is likely a little low in today's market, given that interest rates have risen over the past year, and as a result, expected yields have increased slightly.",
    },
  ] as unknown as ComparableSale[];

  test("a sentence about interest rates that overlaps a sale comment still prints", () => {
    const text =
      "Interest rates have risen over the past year, and as a result expected yields have increased slightly. A capitalisation rate of 5.7% was applied.";
    expect(withoutSourceNotes(text, sales)).toBe(text);
  });

  test("a line explicitly marked as a source note is still removed", () => {
    const text = "The sales indicate a firm yield.\nSource note: vendor advised urgent sale.\n\nSecond paragraph.";
    expect(withoutSourceNotes(text, sales)).toBe("The sales indicate a firm yield.\n\nSecond paragraph.");
  });
});
