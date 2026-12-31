import { assert, assertEquals } from "@std/assert";
import { slotReviewFrom } from "../src/core/ai/mod.ts";
import {
  countChangedSinceCheckpoint,
  isSlotChangedSinceCheckpoint,
} from "../src/core/ai/review_summary.ts";
import { proposeSubtreeBulkMappings } from "../src/core/bulk_map.ts";
import type { MappingSlot } from "../src/types/mod.ts";

Deno.test("slotReviewFrom stamps writtenAt when byAgent is set", () => {
  const aiReview = slotReviewFrom("Check unit", 72, "mcp-agent");
  assert(aiReview);
  assertEquals(aiReview.byAgent, "mcp-agent");
  assert(typeof aiReview.writtenAt === "string" && aiReview.writtenAt.length >= 20);

  const manualNoteOnly = slotReviewFrom("Human note", undefined, undefined);
  assertEquals(manualNoteOnly?.writtenAt, undefined);
});

Deno.test("review delta counts only unreviewed AI writes newer than checkpoint", () => {
  const slots: MappingSlot[] = [
    {
      slotId: "a",
      expression: "$.a",
      review: { byAgent: "ai", writtenAt: "2026-12-31T10:00:00.000Z" },
    },
    {
      slotId: "b",
      expression: "$.b",
      review: { byAgent: "ai", writtenAt: "2026-12-31T12:00:00.000Z" },
    },
    {
      slotId: "c",
      expression: "$.c",
      review: {
        byAgent: "ai",
        writtenAt: "2026-12-31T12:05:00.000Z",
        outcome: "reviewed",
        reviewedBy: "human",
      },
    },
    {
      slotId: "d",
      expression: "$.d",
    },
  ];

  assertEquals(countChangedSinceCheckpoint(slots, undefined), 2);
  assertEquals(countChangedSinceCheckpoint(slots, "2026-12-31T11:00:00.000Z"), 1);
  assertEquals(isSlotChangedSinceCheckpoint(slots[0]!, "2026-12-31T11:00:00.000Z"), false);
  assertEquals(isSlotChangedSinceCheckpoint(slots[1]!, "2026-12-31T11:00:00.000Z"), true);
  assertEquals(isSlotChangedSinceCheckpoint(slots[2]!, "2026-12-31T11:00:00.000Z"), false);
  assertEquals(countChangedSinceCheckpoint(slots, "2026-12-31T13:00:00.000Z"), 0);
});

Deno.test("proposeSubtreeBulkMappings matches unmapped leaves and avoids duplicates", () => {
  const proposals = proposeSubtreeBulkMappings({
    slots: [
      {
        slotId: "bp/systolic",
        blockId: "b1",
        label: "Systolic",
        contextLabels: ["Blood pressure"],
        rmType: "DV_QUANTITY",
        mapped: false,
      },
      {
        slotId: "bp/diastolic",
        blockId: "b2",
        label: "Diastolic",
        contextLabels: ["Blood pressure"],
        rmType: "DV_QUANTITY",
        mapped: false,
      },
      {
        slotId: "bp/comment",
        blockId: "b3",
        label: "Comment",
        contextLabels: ["Blood pressure"],
        rmType: "DV_TEXT",
        mapped: true,
      },
    ],
    sourceFields: [
      { path: "$.bp.systolic", label: "systolic", type: "number" },
      { path: "$.bp.diastolic", label: "diastolic", type: "number" },
      { path: "$.bp.comment", label: "comment", type: "string" },
    ],
  });

  assertEquals(proposals.length, 2);
  const bySlot = new Map(proposals.map((p) => [p.slotId, p]));
  assertEquals(bySlot.get("bp/systolic")?.sourcePath, "$.bp.systolic");
  assertEquals(bySlot.get("bp/diastolic")?.sourcePath, "$.bp.diastolic");
  assert((bySlot.get("bp/systolic")?.score ?? 0) >= 0.9);
  assertEquals(bySlot.has("bp/comment"), false);
});
