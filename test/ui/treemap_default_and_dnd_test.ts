/**
 * Browser UI test (Wave 6): always-Treemap default view, Settings selector,
 * drag-and-drop onto Treemap leaf tiles, and roving-tabindex keyboard nav.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { chromium } from "npm:playwright@1.51.0";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";
import { SOURCE_DRAG_MIME } from "../../src/workbench/tree_views.ts";
import { baseUrl, loadBpFixtures, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Wave 6 Treemap default view, drop-on-tile, and keyboard navigation",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${baseUrl}/?testMode=1&defaultEditorView=treemap`, {
        waitUntil: "domcontentloaded",
      });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      const mode = await page.evaluate(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getEditorMode()
      );
      assertEquals(mode, "treemap", "small BP template should open in Treemap mode");

      // Settings selector exists and reflects preference.
      await page.click("#btn-menu-settings");
      const sel = page.locator("#select-default-editor-view");
      await sel.waitFor({ state: "visible" });
      assertEquals(await sel.inputValue(), "treemap");
      await sel.selectOption("full-blockly");
      const stored = await page.evaluate(() =>
        globalThis.localStorage.getItem("intehrgrator.defaultEditorView")
      );
      assertEquals(stored, "full-blockly");
      await page.keyboard.press("Escape");

      // Drag-and-drop onto the Systolic leaf tile binds $.systolic -> Test Run outputs 120.
      const systolicTile = page.locator('.tm-tile--leaf[data-label*="Systolic"]').first();
      await systolicTile.waitFor({ state: "visible", timeout: 10_000 });
      await systolicTile.evaluate(
        (el, mime) => {
          const dt = new DataTransfer();
          dt.setData(
            mime,
            JSON.stringify({
              path: "$.systolic",
              format: "json",
              origin: "schema",
              schemaType: "number",
            }),
          );
          el.dispatchEvent(
            new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }),
          );
          el.dispatchEvent(
            new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
          );
        },
        SOURCE_DRAG_MIME,
      );

      await page.waitForTimeout(250);
      await page.click("#tab-test-run");
      await page.click("#btn-run-test");
      await page.waitForFunction(() => {
        const api = (globalThis as unknown as { intehrgratorTestApi?: IntehrgratorTestApi })
          .intehrgratorTestApi;
        const raw = api?.getSnapshot().testResult?.output;
        const out = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
        return out.includes("120");
      }, undefined, { timeout: 15_000 });
      const snap = await page.evaluate(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getSnapshot()
      );
      const rawOut = snap.testResult?.output;
      assertStringIncludes(
        typeof rawOut === "string" ? rawOut : JSON.stringify(rawOut ?? ""),
        "120",
      );

      // Keyboard navigation: focus first focusable tile, ArrowDown, press B -> scoped-blockly.
      const firstFocusable = page.locator('[data-tm-focusable="1"]').first();
      await firstFocusable.focus();
      await page.keyboard.press("ArrowDown");
      const focusedId = await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.dataset.blockId ?? ""
      );
      assert(focusedId.length > 0, "expected ArrowDown to move focus to a Treemap tile");
      await page.keyboard.press("b");
      await page.waitForFunction(() =>
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.getEditorMode() === "scoped-blockly",
        undefined,
        { timeout: 10_000 },
      );
    } finally {
      await browser.close();
    }
  },
});
