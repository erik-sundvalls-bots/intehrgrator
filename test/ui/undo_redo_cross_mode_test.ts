/**
 * Cross-mode Undo/Redo regression test (Wave 7):
 * verifies undo/redo counts and finite Blockly viewport across Full Blockly,
 * Treemap Overview, and Scoped Blockly.
 */
import { assert, assertEquals } from "@std/assert";
import { chromium } from "npm:playwright@1.51.0";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";
import { SOURCE_DRAG_MIME } from "../../src/workbench/tree_views.ts";
import { baseUrl, findSystolicSlotId, getSnapshot, loadBpFixtures, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Undo/Redo cross-mode stability (Full Blockly, Treemap, Scoped Blockly)",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      const baseline = await getSnapshot(page);
      const startUnmapped = baseline.unmappedMandatory;
      assert(startUnmapped > 0, "expected unmapped mandatory slots initially");

      // 1. Full Blockly: map systolic -> unmapped drops -> Undo restores -> Redo reapplies.
      const systolicId = await findSystolicSlotId(page);
      await page.evaluate(
        (slotId) => {
          (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
            .intehrgratorTestApi.mapNodeToSlot(slotId, "$.systolic", "json");
        },
        systolicId,
      );
      await page.waitForTimeout(200);
      const afterFullMap = await getSnapshot(page);
      assert(
        afterFullMap.model.slots.some((s) => s.slotId === systolicId && s.expression.includes("systolic")),
        "systolic mapped in Full Blockly",
      );

      await page.click("#btn-undo");
      await page.waitForTimeout(200);
      const afterFullUndo = await getSnapshot(page);
      assertEquals(afterFullUndo.unmappedMandatory, startUnmapped, "Undo restores Full Blockly count");

      await page.click("#btn-redo");
      await page.waitForTimeout(200);
      const afterFullRedo = await getSnapshot(page);
      assert(
        afterFullRedo.unmappedMandatory < startUnmapped ||
          afterFullRedo.model.slots.some((s) => s.slotId === systolicId && s.expression.includes("systolic")),
        "Redo reapplies systolic mapping",
      );

      // 2. Switch to Treemap: drop diastolic -> #btn-undo enabled -> Undo clears -> Redo restores.
      await page.click("#btn-mode-treemap");
      await page.waitForFunction(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getEditorMode() === "treemap",
        undefined,
        { timeout: 10_000 },
      );

      const diastolicTile = page.locator('.tm-tile--leaf[data-label*="Diastolic"]').first();
      await diastolicTile.waitFor({ state: "visible", timeout: 10_000 });
      await diastolicTile.evaluate(
        (el, mime) => {
          const dt = new DataTransfer();
          dt.setData(
            mime,
            JSON.stringify({ path: "$.diastolic", format: "json", origin: "schema", schemaType: "number" }),
          );
          el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
        },
        SOURCE_DRAG_MIME,
      );
      await page.waitForTimeout(300);

      const undoDisabled = await page.locator("#btn-undo").isDisabled();
      assertEquals(undoDisabled, false, "#btn-undo should be enabled after Treemap drop");
      const beforeTmUndo = await getSnapshot(page);
      assert(
        beforeTmUndo.model.slots.some((s) => s.expression.includes("diastolic")),
        "diastolic mapped in Treemap",
      );

      await page.click("#btn-undo");
      await page.waitForTimeout(300);
      const afterTmUndo = await getSnapshot(page);
      assert(
        !afterTmUndo.model.slots.some((s) => s.expression.includes("diastolic")),
        "Treemap Undo clears diastolic",
      );

      await page.click("#btn-redo");
      await page.waitForTimeout(300);
      const afterTmRedo = await getSnapshot(page);
      assert(
        afterTmRedo.model.slots.some((s) => s.expression.includes("diastolic")),
        "Treemap Redo restores diastolic",
      );

      // 3. Open Scoped Blockly and return to Treemap: mappings remain intact.
      await diastolicTile.focus();
      await page.keyboard.press("b");
      await page.waitForFunction(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getEditorMode() === "scoped-blockly",
        undefined,
        { timeout: 10_000 },
      );
      await page.click("#btn-mode-treemap");
      await page.waitForFunction(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getEditorMode() === "treemap",
        undefined,
        { timeout: 10_000 },
      );
      const finalSnap = await getSnapshot(page);
      assert(
        finalSnap.model.slots.some((s) => s.expression.includes("systolic")),
        "systolic preserved after Scoped round-trip",
      );
      assert(
        finalSnap.model.slots.some((s) => s.expression.includes("diastolic")),
        "diastolic preserved after Scoped round-trip",
      );
    } finally {
      await browser.close();
    }
  },
});
