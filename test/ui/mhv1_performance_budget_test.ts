/**
 * Wave 8 Playwright performance & collapsible trees test:
 * verifies 1st-array-item collapsing in Source/Example tree, Auto-run scope
 * selector in Settings, and Treemap filter latency budget on a large fixture.
 */
import { assert, assertEquals } from "@std/assert";
import { chromium } from "npm:playwright@1.51.0";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";
import { baseUrl, fixtureText, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Wave 8 first-item array collapsing, auto-run scope, and MHV1 filter budget",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);

      // 1. Settings -> Auto-run scope persists to controller settings.
      await page.click("#btn-menu-settings");
      const scopeSel = page.locator("#select-autorun-scope");
      await scopeSel.waitFor({ state: "visible" });
      await scopeSel.selectOption("active");
      assertEquals(await scopeSel.inputValue(), "active");
      await page.keyboard.press("Escape");

      // 2. First-item-only collapses repeating array siblings in #example-tree and expands on click.
      const multiRow = JSON.stringify({
        rows: [
          { code: "A", val: 1 },
          { code: "B", val: 2 },
          { code: "C", val: 3 },
          { code: "D", val: 4 },
        ],
      });
      await page.evaluate((json) => {
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.addExample("multi.json", json);
      }, multiRow);
      await page.waitForTimeout(250);

      const beforeCount = await page.locator("#example-tree .tree-row").count();
      await page.click("#btn-source-first-item-only");
      await page.waitForTimeout(200);
      const collapsedCount = await page.locator("#example-tree .tree-row").count();
      assert(
        collapsedCount < beforeCount,
        `expected 1st-item-only to reduce rows (${beforeCount} -> ${collapsedCount})`,
      );

      const moreBtn = page.locator("#example-tree .tree-array-more").first();
      await moreBtn.waitFor({ state: "visible" });
      await moreBtn.click();
      await page.waitForTimeout(150);
      const expandedCount = await page.locator("#example-tree .tree-row").count();
      assertEquals(expandedCount, beforeCount, "clicking '+N more items' restores all rows");

      // 3. MHV1 Treemap filter switch budget (< 8000ms).
      const opt = await fixtureText(
        "test/fixtures/Obstetrix-MHV1/target/mhv1-prenatal-visit.encounter.v1.opt",
      );
      await page.evaluate((xml) => {
        (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi.loadTemplate("mhv1.opt", xml);
      }, opt);
      await page.waitForFunction(
        () =>
          (globalThis as unknown as { intehrgratorTestApi?: IntehrgratorTestApi })
            .intehrgratorTestApi?.getEditorMode() === "treemap",
        undefined,
        { timeout: 30_000 },
      );
      const elapsedMs = await page.evaluate(async () => {
        const t0 = performance.now();
        document.querySelector<HTMLButtonElement>('[data-tm-filter="mandatory-missing"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        document.querySelector<HTMLButtonElement>('[data-tm-filter="all"]')?.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return Math.round(performance.now() - t0);
      });
      assert(elapsedMs < 8000, `expected MHV1 filter toggle < 8000ms, got ${elapsedMs}ms`);
    } finally {
      await browser.close();
    }
  },
});
