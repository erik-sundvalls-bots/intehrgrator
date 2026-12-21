/**
 * Browser UI test (#372): unified Code | Document view switch with GitHub Octicons,
 * CodeMirror format selector (Raw + ZipEHR) with corner overlay, and clean Document iframe.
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
  name: "UI (#372): openEHR Conversion Test Run supports unified Code | Document view switch",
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

      // Default view must stay Code (Raw) with GitHub-style SVG icons and standard corner overlay.
      const viewSwitch = page.locator("#test-output-view-switch");
      await viewSwitch.waitFor({ state: "visible", timeout: 5_000 });
      const codeBtn = page.locator("#btn-test-view-code");
      const docBtn = page.locator("#btn-test-view-document");
      assertEquals(await codeBtn.getAttribute("aria-pressed"), "true");
      assertEquals(await docBtn.getAttribute("aria-pressed"), "false");
      assertEquals((await codeBtn.innerText()).trim(), "Code");
      assertEquals((await docBtn.innerText()).trim(), "Document");
      assertEquals(await codeBtn.locator("svg").count(), 1);
      assertEquals(await docBtn.locator("svg").count(), 1);

      // Removed inner sub-switch and chrome clipboard/download buttons must not exist.
      assertEquals(await page.locator("#btn-copy-zipehr").count(), 0);
      assertEquals(await page.locator("#btn-download-zipehr").count(), 0);
      assertEquals(await page.locator("#btn-zipehr-doc").count(), 0);
      assertEquals(await page.locator("#btn-zipehr-code").count(), 0);
      assertEquals(await page.locator("#test-zipehr-code").count(), 0);

      await page.locator("#test-output-format-bar").waitFor({ state: "visible", timeout: 5_000 });
      assertEquals(await page.locator("#test-code-format").isVisible(), true);
      assertEquals(await page.locator("#test-code-format").inputValue(), "raw");
      assertEquals(await page.locator("#test-zipehr-variant").isVisible(), false);
      assertEquals(await page.locator("#test-zipehr-css").isVisible(), false);
      assertEquals(await page.locator("#test-output").isVisible(), true);
      assertEquals(await page.locator("#test-output-zipehr").isVisible(), false);
      assertEquals(
        await page.locator("#test-output .cm-editor > #test-output-toolbar").count(),
        1,
      );

      // Select zipehr.html5.short in Code view: renders inside CodeMirror with the corner overlay.
      await page.selectOption("#test-code-format", "zipehr.html5.short");
      await page.waitForFunction(() => {
        const text = document.querySelector("#test-output .cm-content")?.textContent ?? "";
        return text.includes("<o-");
      }, undefined, { timeout: 10_000 });
      assertEquals(await page.locator("#test-output").isVisible(), true);
      assertEquals(await page.locator("#test-output-zipehr").isVisible(), false);
      assertEquals(
        await page.locator("#test-output .cm-editor > #test-output-toolbar").isVisible(),
        true,
      );
      const htmlShortCode = await page.locator("#test-output .cm-content").innerText();
      assertStringIncludes(htmlShortCode, "<o-");

      // Select zipehr.json in Code view: renders valid ZipEHR JSON inside CodeMirror.
      await page.selectOption("#test-code-format", "zipehr.json");
      await page.waitForFunction(() => {
        const text = document.querySelector("#test-output .cm-content")?.textContent?.trim() ?? "";
        return text.startsWith("{") && !text.includes("archetype_node_id");
      }, undefined, { timeout: 10_000 });
      const jsonCode = await page.locator("#test-output .cm-content").innerText();
      const parsedZipJson = JSON.parse(jsonCode) as Record<string, unknown>;
      assert(parsedZipJson && typeof parsedZipJson === "object");

      // Switch to Document view: defaults to zipehr.html5.short + Quiet (structure in tooltip), no overlay.
      await page.click("#btn-test-view-document");
      await page.locator("#test-output-zipehr").waitFor({ state: "visible", timeout: 10_000 });
      assertEquals(await page.locator("#test-output").isVisible(), false);
      assertEquals(await docBtn.getAttribute("aria-pressed"), "true");
      assertEquals(await codeBtn.getAttribute("aria-pressed"), "false");
      assertEquals(await page.locator("#test-code-format").isVisible(), false);
      assertEquals(await page.locator("#test-zipehr-variant").isVisible(), true);
      assertEquals(await page.locator("#test-zipehr-css").isVisible(), true);
      assertEquals(await page.locator("#test-zipehr-variant").inputValue(), "zipehr.html5.short");
      assertEquals(
        await page.locator("#test-zipehr-css").inputValue(),
        "zipehr-html5-quiet-structure.css",
      );
      assertEquals(
        await page.locator("#test-output-zipehr .editor-action-toolbar").count(),
        0,
      );

      const docFrame = page.locator("#test-zipehr-document");
      await docFrame.waitFor({ state: "visible", timeout: 10_000 });
      const quietSandbox = await docFrame.getAttribute("sandbox");
      assertEquals(quietSandbox, "allow-scripts");
      assertFalse((quietSandbox ?? "").includes("allow-same-origin"));

      const quietSrcdoc = (await docFrame.getAttribute("srcdoc")) ?? "";
      assertStringIncludes(quietSrcdoc, "<o-");
      assertStringIncludes(quietSrcdoc, "<script");

      // Switch stylesheet to "default": sandbox must drop allow-scripts when quiet tooltips script is off.
      await page.selectOption("#test-zipehr-css", "default");
      await page.waitForFunction(() => {
        const iframe = document.getElementById("test-zipehr-document");
        return iframe?.getAttribute("sandbox") === "";
      }, undefined, { timeout: 5_000 });
      assertEquals(await docFrame.getAttribute("sandbox"), "");

      // Switch back to Code view and choose Raw format.
      await page.click("#btn-test-view-code");
      await page.locator("#test-output").waitFor({ state: "visible", timeout: 5_000 });
      assertEquals(await page.locator("#test-output-zipehr").isVisible(), false);
      assertEquals(await codeBtn.getAttribute("aria-pressed"), "true");
      await page.selectOption("#test-code-format", "raw");
      await page.waitForFunction(() => {
        const text = document.querySelector("#test-output .cm-content")?.textContent?.trim() ?? "";
        return text.startsWith("{") && text.includes("archetype_node_id");
      }, undefined, { timeout: 10_000 });
    } finally {
      await browser.close();
    }
  },
});
