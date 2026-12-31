import { assertEquals, assertExists } from "@std/assert";
import type { MappingModel, SkeletonNode } from "../src/types/mod.ts";
import {
  collectNavigableSlots,
  formatMiddleEllipsis,
  resolveValidationPathToSlotId,
  stepNavigableSlot,
} from "../src/workbench/slot_navigation.ts";

const sampleSkeleton: SkeletonNode[] = [
  {
    slotId: "tpl//content/bp",
    kind: "container",
    blockType: "observation",
    rmType: "OBSERVATION",
    label: "Blood pressure",
    mandatory: true,
    children: [
      {
        slotId: "tpl//content/bp/items/at0004/value/value/value",
        kind: "value",
        blockType: "element",
        rmType: "DV_QUANTITY",
        label: "Systolic",
        mandatory: true,
        children: [],
      },
      {
        slotId: "tpl//content/bp/items/at0005/value/value/value",
        kind: "value",
        blockType: "element",
        rmType: "DV_QUANTITY",
        label: "Diastolic",
        mandatory: true,
        children: [],
      },
      {
        slotId: "tpl//content/bp/items/at0033/value/value",
        kind: "value",
        blockType: "element",
        rmType: "DV_TEXT",
        label: "Comment",
        mandatory: false,
        children: [],
      },
    ],
  },
];

const sampleModel: MappingModel = {
  modelVersion: 3,
  templateId: "tpl",
  slots: [
    {
      slotId: "tpl//content/bp/items/at0004/value/value/value",
      rmType: "DV_QUANTITY",
      expression: 'xpathNumber("$.systolic")',
      returnType: "number",
      review: { confidence: 85 },
    },
    {
      slotId: "tpl//content/bp/items/at0033/value/value",
      rmType: "DV_TEXT",
      expression: 'xpath("$.comment")',
      returnType: "string",
      review: { confidence: 40, note: "ambiguous" },
    },
  ],
};

Deno.test("collectNavigableSlots filters unmapped-mandatory and unmapped-all (mandatory first)", () => {
  const mand = collectNavigableSlots({
    skeleton: sampleSkeleton,
    model: sampleModel,
    filter: "unmapped-mandatory",
  });
  assertEquals(mand.map((s) => s.label), ["Diastolic"]);

  const allUnmapped = collectNavigableSlots({
    skeleton: sampleSkeleton,
    model: { modelVersion: 3, templateId: "tpl", slots: [] },
    filter: "unmapped-all",
  });
  assertEquals(allUnmapped.map((s) => s.label), ["Systolic", "Diastolic", "Comment"]);
});

Deno.test("collectNavigableSlots sorts ai-unreviewed by failing-first then mandatory then confidence-asc", () => {
  const reviewQueue = collectNavigableSlots({
    skeleton: sampleSkeleton,
    model: sampleModel,
    filter: "ai-unreviewed",
    order: "confidence-asc",
    failingSlotIds: new Set(["tpl//content/bp/items/at0033/value/value"]),
  });
  assertEquals(reviewQueue.map((s) => s.label), ["Comment", "Systolic"]);
});

Deno.test("stepNavigableSlot wraps forward and backward cleanly", () => {
  const items = collectNavigableSlots({
    skeleton: sampleSkeleton,
    model: { modelVersion: 3, templateId: "tpl", slots: [] },
    filter: "all",
  });
  assertEquals(stepNavigableSlot(items, null, 1)?.label, "Systolic");
  assertEquals(stepNavigableSlot(items, null, -1)?.label, "Comment");
  assertEquals(stepNavigableSlot(items, items[2]!.slotId, 1)?.label, "Systolic");
  assertEquals(stepNavigableSlot(items, items[0]!.slotId, -1)?.label, "Comment");
});

Deno.test("resolveValidationPathToSlotId matches normalized paths and FLAT tails", () => {
  const exact = resolveValidationPathToSlotId(
    "tpl/content/bp/items/at0004/value/value/value",
    sampleSkeleton,
  );
  assertEquals(exact, "tpl//content/bp/items/at0004/value/value/value");

  const flat = resolveValidationPathToSlotId("tpl/blood_pressure/diastolic|unit", sampleSkeleton);
  assertExists(flat);
  assertEquals(flat, "tpl//content/bp/items/at0005/value/value/value");
});

Deno.test("formatMiddleEllipsis preserves start and end when truncating", () => {
  assertEquals(formatMiddleEllipsis("short", 20), "short");
  const out = formatMiddleEllipsis("composition/content/blood_pressure/systolic/magnitude", 24);
  assertEquals(out.length, 24);
  assertEquals(out.includes("…"), true);
  assertEquals(out.endsWith("magnitude"), true);
});
