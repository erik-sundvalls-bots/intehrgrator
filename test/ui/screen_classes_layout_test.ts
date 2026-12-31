import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, loadBpFixtures, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Wave 5 wide (1920x1080), Karolinska laptop (1536x960), and stacked (768x1024) layouts",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      // 1. Wide (1920x1080): Test Run always visible simultaneously below Target schema, plus Spec-beside-canvas & UI size.
      const widePage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      await widePage.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(widePage);
      await loadBpFixtures(widePage);

      assertEquals(await widePage.locator("body").getAttribute("data-screen-class"), "wide");
      await widePage.locator("#target-schema-tree").waitFor({ state: "visible" });
      await widePage.locator("#btn-run-test").waitFor({ state: "visible" });

      await widePage.click("#btn-menu-settings");
      await widePage.selectOption("#select-ui-size", "large");
      assertEquals(await widePage.locator("html").getAttribute("data-ui-size"), "large");
      await widePage.check("#chk-settings-spec-beside");
      await widePage.waitForTimeout(150);

      const besideBoxes = await widePage.evaluate(() => {
        const top = document.getElementById("mapping-top-stage")?.getBoundingClientRect();
        const bottom = document.querySelector(".mapping-bottom")?.getBoundingClientRect();
        return { top, bottom };
      });
      assert(besideBoxes.top && besideBoxes.bottom, "expected top and bottom mapping panes");
      assert(
        besideBoxes.bottom.left >= besideBoxes.top.right - 12,
        `expected Mapping Spec beside canvas (bottom.left=${besideBoxes.bottom.left}, top.right=${besideBoxes.top.right})`,
      );
      await widePage.close();

      // 2. Karolinska laptop (1536x960 = 1920x1200 @ 125%): starts unfolded, supports Fold / Peek / Pin.
      const laptopPage = await browser.newPage({ viewport: { width: 1536, height: 960 } });
      await laptopPage.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(laptopPage);
      await loadBpFixtures(laptopPage);

      assertEquals(await laptopPage.locator("body").getAttribute("data-screen-class"), "laptop");
      const initHeight = await laptopPage.evaluate(() =>
        document.querySelector(".mapping-bottom")?.getBoundingClientRect().height ?? 0
      );
      assert(initHeight > 80, `expected Karolinska 1536x960 lower pane unfolded, got ${initHeight}px`);

      await laptopPage.click("#btn-fold-bottom-pane");
      await laptopPage.waitForTimeout(100);
      const foldedHeight = await laptopPage.evaluate(() =>
        document.querySelector(".mapping-bottom")?.getBoundingClientRect().height ?? 0
      );
      assert(foldedHeight <= 42, `expected folded lower pane <= 42px, got ${foldedHeight}px`);

      await laptopPage.click("#tab-questions");
      await laptopPage.waitForTimeout(100);
      const peekHeight = await laptopPage.evaluate(() =>
        document.querySelector(".mapping-bottom")?.getBoundingClientRect().height ?? 0
      );
      assert(peekHeight > 80, `expected clicking tab to peek/unfold lower pane, got ${peekHeight}px`);

      await laptopPage.click("#btn-pin-bottom-pane");
      assertEquals(await laptopPage.locator("#btn-pin-bottom-pane").getAttribute("aria-pressed"), "true");
      await laptopPage.close();

      // 3. Stacked (768x1024 iPad portrait): armed-slot Source quick-picker bottom sheet binds and closes.
      const stackedPage = await browser.newPage({ viewport: { width: 768, height: 1024 } });
      await stackedPage.goto(`${baseUrl}/?testMode=1&stackedSheet=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(stackedPage);
      await loadBpFixtures(stackedPage);

      assertEquals(await stackedPage.locator("body").getAttribute("data-screen-class"), "stacked");
      await stackedPage.keyboard.press("n");
      const sheet = stackedPage.locator("#stacked-source-sheet");
      await sheet.waitFor({ state: "visible", timeout: 5_000 });
      const firstItem = sheet.locator(".stacked-source-sheet-item").first();
      await firstItem.waitFor({ state: "visible" });
      await firstItem.click();
      await sheet.waitFor({ state: "hidden" });
      await stackedPage.close();
    } finally {
      await browser.close();
    }
  },
});
