/**
 * Browser UI test (#372): Raw | Compact (ZipEHR) view switch for openEHR Conversion Test Runs.
 */
import { assert, assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { chromium } from "npm:playwright@1.51.0";
import {
  baseUrl,
  clickBlocklyBlock,
  clickExamplePath,
  findElementBlockId,
  findSystolicSlotId,
  loadBpFixtures,
  runTestAndWait,
  waitForMappedSlot,
  waitForTestApi,
} from "./helpers.ts";

Deno.test({
  name: "UI (#372): openEHR Conversion Test Run supports Raw | Compact (ZipEHR) view switch",
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "networkidle" });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      await page.waitForFunction(() => {
        const api = (globalThis as unknown as {
          intehrgratorTestApi?: { getSnapshot: () => { blocklyBlocks: Array<{ type: string }> } };
        }).intehrgratorTestApi;
        return api?.getSnapshot().blocklyBlocks.some((block) => block.type === "composition") === true;
      }, undefined, { timeout: 20_000 });

      const systolicId = await findSystolicSlotId(page);
      await clickBlocklyBlock(page, await findElementBlockId(page, systolicId));
      await clickExamplePath(page, "$.systolic");
      await waitForMappedSlot(page, systolicId, "systolic");

      await runTestAndWait(page);

      // Default view must stay Raw so existing workflows and tests remain unchanged.
      const viewSwitch = page.locator("#test-output-view-switch");
      await viewSwitch.waitFor({ state: "visible", timeout: 5_000 });
      assertEquals(await page.locator("#btn-test-view-raw").getAttribute("aria-pressed"), "true");
      assertEquals(await page.locator("#btn-test-view-zipehr").getAttribute("aria-pressed"), "false");
      assertEquals(await page.locator("#test-output").isVisible(), true);
      assertEquals(await page.locator("#test-output-zipehr").isVisible(), false);

      // Switch to Compact (ZipEHR) view: defaults to zipehr.html5.short + Quiet (structure in tooltip) + Document.
      await page.click("#btn-test-view-zipehr");
      await page.locator("#test-output-zipehr").waitFor({ state: "visible", timeout: 10_000 });
      assertEquals(await page.locator("#test-output").isVisible(), false);
      assertEquals(await page.locator("#btn-test-view-zipehr").getAttribute("aria-pressed"), "true");
      assertEquals(await page.locator("#btn-test-view-raw").getAttribute("aria-pressed"), "false");

      assertEquals(await page.locator("#test-zipehr-variant").inputValue(), "zipehr.html5.short");
      assertEquals(
        await page.locator("#test-zipehr-css").inputValue(),
        "zipehr-html5-quiet-structure.css",
      );
      assertEquals(await page.locator("#btn-zipehr-doc").getAttribute("aria-pressed"), "true");

      const docFrame = page.locator("#test-zipehr-document");
      await docFrame.waitFor({ state: "visible", timeout: 10_000 });
      const quietSandbox = await docFrame.getAttribute("sandbox");
      assertEquals(quietSandbox, "allow-scripts");
      assertFalse((quietSandbox ?? "").includes("allow-same-origin"));

      const quietSrcdoc = (await docFrame.getAttribute("srcdoc")) ?? "";
      assertStringIncludes(quietSrcdoc, "<o-");
      assertStringIncludes(quietSrcdoc, "<script");

      // Switch to Code view and verify custom elements in serialized source.
      await page.click("#btn-zipehr-code");
      await page.locator("#test-zipehr-code").waitFor({ state: "visible", timeout: 5_000 });
      assertEquals(await page.locator("#btn-zipehr-code").getAttribute("aria-pressed"), "true");
      assertEquals(await docFrame.isVisible(), false);
      const htmlShortCode = await page.locator("#test-zipehr-code").innerText();
      assertStringIncludes(htmlShortCode, "<o-");

      // Switch variant to zipehr.json and verify JSON output renders cleanly.
      await page.selectOption("#test-zipehr-variant", "zipehr.json");
      await page.waitForFunction(() => {
        const pre = document.getElementById("test-zipehr-code");
        return Boolean(pre && !pre.hasAttribute("hidden") && pre.textContent?.trim().startsWith("{"));
      }, undefined, { timeout: 5_000 });
      const jsonCode = await page.locator("#test-zipehr-code").innerText();
      const parsedZipJson = JSON.parse(jsonCode) as Record<string, unknown>;
      assert(parsedZipJson && typeof parsedZipJson === "object");

      // Switch back to zipehr.html5.short with "default" stylesheet and Document preview:
      // sandbox must drop allow-scripts when quiet tooltips script is off.
      await page.selectOption("#test-zipehr-variant", "zipehr.html5.short");
      await page.selectOption("#test-zipehr-css", "default");
      await page.click("#btn-zipehr-doc");
      await docFrame.waitFor({ state: "visible", timeout: 5_000 });
      await page.waitForFunction(() => {
        const iframe = document.getElementById("test-zipehr-document");
        return iframe?.getAttribute("sandbox") === "";
      }, undefined, { timeout: 5_000 });
      const defaultSandbox = await docFrame.getAttribute("sandbox");
      assertEquals(defaultSandbox, "");

      // Switch back to Raw view.
      await page.click("#btn-test-view-raw");
      await page.locator("#test-output").waitFor({ state: "visible", timeout: 5_000 });
      assertEquals(await page.locator("#test-output-zipehr").isVisible(), false);
      assertEquals(await page.locator("#btn-test-view-raw").getAttribute("aria-pressed"), "true");
    } finally {
      await browser.close();
    }
  },
});
