import { assertEquals } from "@std/assert";
import { blocklyJsonDocument } from "@intehrgrator/workbench/mapping_spec/project.ts";
import {
  groupSpecOverviewTicks,
  specOverviewTickTopPx,
  specWarningMarkers,
} from "@intehrgrator/workbench/mapping_spec/overview.ts";

Deno.test("spec overview tick uses document pixel ratio not character offset", () => {
  assertEquals(specOverviewTickTopPx(0, 18, 1800, 180, 6), 0);
  assertEquals(specOverviewTickTopPx(891, 18, 1800, 180, 6), 87);
  assertEquals(specOverviewTickTopPx(1794, 18, 1800, 180, 6), 174);
});

Deno.test("spec warning markers sit at widget positions for constraint warnings", () => {
  const state = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "element",
          id: "ok",
          fields: { NAME: "ok" },
        },
        {
          type: "element",
          id: "warn",
          fields: { NAME: "warn" },
        },
      ],
    },
  };
  const doc = blocklyJsonDocument(state);
  const markers = specWarningMarkers(doc, { warn: "Unmapped mandatory value" });
  assertEquals(markers.length, 1);
  assertEquals(markers[0]?.blockId, "warn");
  assertEquals(markers[0]?.message, "Unmapped mandatory value");
  const warnWidget = doc.widgets.find(
    (item) => item.line.blockId === "warn" && item.line.kind !== "header",
  );
  assertEquals(markers[0]?.from, warnWidget?.from);
});

Deno.test("groupSpecOverviewTicks merges nearby warning markers into counted groups", () => {
  const groups = groupSpecOverviewTicks([
    { topPx: 40, marker: { blockId: "b", from: 10, message: "Second" } },
    { topPx: 12, marker: { blockId: "a", from: 0, message: "First" } },
    { topPx: 17, marker: { blockId: "a2", from: 5, message: "First neighbor" } },
    { topPx: 45, marker: { blockId: "c", from: 15, message: "Third" } },
    { topPx: 80, marker: { blockId: "d", from: 25, message: "Isolated" } },
  ], 10);
  assertEquals(groups.length, 3);
  assertEquals(groups[0]?.count, 2);
  assertEquals(groups[0]?.markers[0]?.blockId, "a");
  assertEquals(groups[1]?.count, 2);
  assertEquals(groups[2]?.count, 1);
});
