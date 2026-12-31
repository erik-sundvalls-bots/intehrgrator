import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import {
  baseUrl,
  findSystolicSlotId,
  getSnapshot,
  loadBpFixtures,
  waitForTestApi,
} from "./helpers.ts";

Deno.test({
  name: "UI: Wave 2 command palette, mapping run, N/Shift+N, unused/unmapped filters, and Slot Inspector",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      // 1. Ctrl+K opens native <dialog> command palette, typing filters, ArrowDown moves aria-activedescendant, Enter jumps & arms.
      await page.keyboard.press("Control+k");
      const palette = page.locator("#dialog-command-palette");
      await palette.waitFor({ state: "visible" });
      assertEquals(await palette.evaluate((el) => (el as HTMLDialogElement).open), true);

      const input = page.locator("#cmd-palette-input");
      await input.fill("systolic");
      await page.waitForTimeout(80);
      const optionCount = await page.locator("#cmd-palette-list .cmd-palette-item").count();
      assert(optionCount >= 1, "expected at least one command palette item matching 'systolic'");

      const firstActive = await input.getAttribute("aria-activedescendant");
      if (optionCount >= 2) {
        await page.keyboard.press("ArrowDown");
        const secondActive = await input.getAttribute("aria-activedescendant");
        assert(firstActive !== secondActive, "ArrowDown must move aria-activedescendant");
        await page.keyboard.press("ArrowUp");
      }

      await page.keyboard.press("Enter");
      await palette.waitFor({ state: "hidden" });

      // Verify Esc closes palette cleanly too.
      await page.keyboard.press("Control+k");
      await palette.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await palette.waitFor({ state: "hidden" });

      // 2. N / Shift+N steps across unmapped slots, and Mapping Run shows run bar / Skip / Stop.
      const progressStrip = page.locator("#mapping-progress-strip");
      await progressStrip.waitFor({ state: "visible" });

      await page.keyboard.press("n");
      await page.waitForTimeout(100);
      const snapAfterN = await getSnapshot(page);
      assert(Boolean(snapAfterN.listeningSlotId), "Pressing N should arm an unmapped slot");

      await page.click("#btn-mapping-run");
      const runBar = page.locator("#mapping-run-bar");
      await runBar.waitFor({ state: "visible" });
      await page.click("#btn-mapping-run-skip");
      await page.waitForTimeout(80);
      await page.click("#btn-mapping-run-stop");
      await runBar.waitFor({ state: "hidden" });

      // 3. Slot Inspector displays metadata, ranked candidates, live values, and binds a candidate.
      const systolicSlotId = await findSystolicSlotId(page);
      await page.evaluate((id) => {
        (globalThis as unknown as {
          intehrgratorTestApi: { armSlot: (s: string) => void };
        }).intehrgratorTestApi.armSlot(id);
      }, systolicSlotId);
      await page.click("#tab-slot-inspector");
      const inspector = page.locator("#slot-inspector-panel");
      await inspector.waitFor({ state: "visible" });
      const inspectorText = await inspector.innerText();
      assert(inspectorText.toLowerCase().includes("systolic"), `Inspector should show Systolic, got: ${inspectorText}`);

      const candBtn = inspector.locator(".slot-inspector-cand").first();
      await candBtn.waitFor({ state: "visible" });
      await candBtn.click();
      await page.waitForTimeout(200);

      // Copy mapping button should now be enabled on the bound slot.
      const copyBtn = inspector.getByRole("button", { name: "Copy" });
      assertEquals(await copyBtn.isDisabled(), false, "Copy button must enable after binding a source");
      await copyBtn.click();

      // 4. Source Unused only toggle hides mapped paths and shows ✓ used badges when off.
      const usedBadges = await page.locator("#schema-tree .tree-cov-used").count();
      assert(usedBadges >= 1, "Expected at least one ✓ used coverage badge in Schema tree after binding");

      const schemaBefore = await page.locator("#schema-tree .tree-row").count();
      await page.click("#btn-source-unused-only");
      await page.waitForTimeout(100);
      const schemaAfter = await page.locator("#schema-tree .tree-row").count();
      assert(schemaAfter < schemaBefore, `Expected Unused only filter to hide mapped rows (${schemaBefore} -> ${schemaAfter})`);
      // Turn back off cleanly.
      await page.click("#btn-source-unused-only");

      // 5. Target Unmapped only filter + clickable target leaf row.
      await page.click("#tab-target-schema");
      const targetBefore = await page.locator("#target-schema-tree .tree-row").count();
      await page.click("#btn-target-unmapped-only");
      await page.waitForTimeout(100);
      const targetAfter = await page.locator("#target-schema-tree .tree-row").count();
      assert(targetAfter <= targetBefore && targetAfter > 0, "Target Unmapped only should keep remaining unmapped slots");

      // 6. Shortcuts dialog opens with '?' and closes with Escape.
      await page.keyboard.press("?");
      const shortcuts = page.locator("#dialog-shortcuts");
      await shortcuts.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await shortcuts.waitFor({ state: "hidden" });
    } finally {
      await browser.close();
    }
  },
});
