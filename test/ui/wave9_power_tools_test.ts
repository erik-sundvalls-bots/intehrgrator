import { assert, assertEquals } from "@std/assert";
import { chromium } from "npm:playwright@1.51.0";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";
import { baseUrl, loadBpFixtures, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Wave 9 bulk-map subtree dialog applies in one undo step and pop-out buttons render",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
      await page.goto(`${baseUrl}/?testMode=1&defaultEditorView=treemap`, {
        waitUntil: "domcontentloaded",
      });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      // Verify pop-out buttons are present and visible
      await page.locator("#btn-popout-mapping-spec").waitFor({ state: "visible", timeout: 5_000 });
      await page.click("#tab-test-run");
      await page.locator("#btn-popout-test-run").waitFor({ state: "visible", timeout: 5_000 });

      // Ensure Treemap mode so container context menu is available
      const mode = await page.evaluate(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi }).intehrgratorTestApi
          .getEditorMode()
      );
      if (mode !== "treemap") {
        await page.click('[data-editor-mode="treemap"]');
        await page.waitForFunction(() =>
          (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi }).intehrgratorTestApi
            .getEditorMode() === "treemap"
        );
      }

      const countMapped = () =>
        page.evaluate(() =>
          (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
            .intehrgratorTestApi.getSnapshot().model.slots.filter((s) =>
              s.expression.trim().length > 0
            ).length
        );

      const beforeMapped = await countMapped();

      // Right-click a Blood pressure container header to open Bulk-map subtree dialog
      const bpHeader = page.locator(".tm-header", { hasText: /Blood pressure/i }).first();
      await bpHeader.waitFor({ state: "visible", timeout: 15_000 });
      await bpHeader.click({ button: "right" });
      const bulkItem = page.locator('[data-tm-ctx-action="bulk-map-subtree"]');
      await bulkItem.waitFor({ state: "visible", timeout: 5_000 });
      await bulkItem.click();

      const dialog = page.locator("#dialog-bulk-map");
      await dialog.waitFor({ state: "visible", timeout: 5_000 });
      const rows = await dialog.locator(".bulk-map-row").count();
      assert(rows >= 1, `Expected at least 1 bulk-map proposal, got ${rows}`);

      await page.click("#btn-bulk-map-apply");
      await dialog.waitFor({ state: "hidden", timeout: 5_000 });

      const afterMapped = await countMapped();
      assert(
        afterMapped >= beforeMapped + rows,
        `Expected mapped slots to increase from ${beforeMapped} by ${rows}, got ${afterMapped}`,
      );

      // Undo once should revert the whole bulk map
      await page.keyboard.press("Control+z");
      await page.waitForFunction(
        (expected) =>
          (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
            .intehrgratorTestApi.getSnapshot().model.slots.filter((s) =>
              s.expression.trim().length > 0
            ).length === expected,
        beforeMapped,
        { timeout: 10_000 },
      );
      const undoneMapped = await countMapped();
      assertEquals(undoneMapped, beforeMapped);
    } finally {
      await browser.close();
    }
  },
});
