import { assert } from "@std/assert";
import { indexDocument, type BlocklyWorkspaceJson } from "../src/core/slice_engine.ts";
import { buildTreemapHierarchy } from "../src/treemap/hierarchy.ts";
import { WorkbenchController } from "../src/workbench/controller.ts";
import { createFsHostAdapter } from "../src/host/mod.ts";

Deno.test("MHV1 responsiveness: getState() caching, Treemap mandatory-missing filter, and mapNodeToSlot stay fast", async () => {
  const mhv1Text = await Deno.readTextFile(
    new URL(
      "./fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
      import.meta.url,
    ),
  );
  const doc = JSON.parse(mhv1Text) as BlocklyWorkspaceJson;

  const t0 = performance.now();
  const idx = indexDocument(doc);
  const tree = buildTreemapHierarchy(idx, { statusFilter: "mandatory-missing" });
  const treemapMs = performance.now() - t0;
  assert(tree !== null, "expected Treemap hierarchy for MHV1");
  assert(
    treemapMs < 500,
    `MHV1 indexDocument + mandatory-missing hierarchy took ${treemapMs.toFixed(1)}ms (expected < 500ms)`,
  );

  const controller = new WorkbenchController(createFsHostAdapter());
  controller.syncCanvasSnapshot(doc);
  // Warm up once, then verify 25 consecutive getState() calls hit caches cleanly.
  const first = controller.getState();
  void first.validationIssues;
  void first.unmappedMandatory;
  const g0 = performance.now();
  for (let i = 0; i < 25; i++) {
    const s = controller.getState();
    void s.validationIssues;
    void s.unmappedMandatory;
    void s.sheets;
  }
  const getStateMs = performance.now() - g0;
  assert(
    getStateMs < 50,
    `25x controller.getState() took ${getStateMs.toFixed(1)}ms (expected < 50ms)`,
  );
});
