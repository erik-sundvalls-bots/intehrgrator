import { assertEquals, assertStringIncludes } from "@std/assert";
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
  name: "UI: Wave 1 quick wins (listening chip, Esc cancel, dblclick trap, Ctrl+S, Help divider)",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 712 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);

      // Empty workspace disables Save snapshot with tooltip.
      const emptySave = await page.evaluate(() => {
        const btn = document.getElementById("btn-save-project") as HTMLButtonElement | null;
        return {
          disabled: btn?.disabled,
          title: btn?.title,
          text: btn?.textContent?.trim(),
        };
      });
      assertEquals(emptySave.disabled, true);
      assertEquals(emptySave.title, "Load a target first");
      assertEquals(emptySave.text, "Save snapshot…");

      await loadBpFixtures(page);
      await page.waitForFunction(() => {
        const btn = document.getElementById("btn-save-project") as HTMLButtonElement | null;
        return Boolean(btn && !btn.disabled);
      }, undefined, { timeout: 15_000 });

      const slotId = await findSystolicSlotId(page);
      await page.evaluate((id) => {
        (globalThis as unknown as {
          intehrgratorTestApi: { armSlot: (s: string) => void };
        }).intehrgratorTestApi.armSlot(id);
      }, slotId);

      // Non-truncating listening chip appears with clinical label.
      await page.waitForFunction(() => {
        const chip = document.getElementById("listening-chip");
        return Boolean(chip && !chip.hidden);
      }, undefined, { timeout: 5_000 });
      const chipText = await page.locator("#listening-chip-text").innerText();
      assertStringIncludes(chipText, "Listening:");
      assertStringIncludes(chipText, "Systolic");

      // Escape cancels listening mode.
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => {
        const chip = document.getElementById("listening-chip");
        return Boolean(chip && chip.hidden);
      }, undefined, { timeout: 5_000 });
      assertEquals((await getSnapshot(page)).listeningSlotId, null);

      // Re-arm slot and dblclick a source node: dblclick trap guard prevents accidental bind.
      await page.evaluate((id) => {
        (globalThis as unknown as {
          intehrgratorTestApi: { armSlot: (s: string) => void };
        }).intehrgratorTestApi.armSlot(id);
      }, slotId);
      await page.locator('#example-tree .tree-row[data-path="$.systolic"] .tree-label').dblclick();
      await page.waitForTimeout(150);
      const afterDblclick = (await getSnapshot(page)).model.slots.find((s) => s.slotId === slotId)
        ?.expression ?? "";
      assertEquals(afterDblclick, "", "dblclick on source row must not leave an accidental bind");

      // Status bar unmapped mandatory and hints segments are clickable buttons.
      const chipCount = await page.locator("#status-main button.status-chip").count();
      assertEquals(chipCount, 2);

      // Help menu contains "For developers" divider.
      await page.click("#btn-help");
      const hasDevHeading = await page.locator("#menu-help .split-btn-menu-heading", {
        hasText: "For developers",
      }).isVisible();
      assertEquals(hasDevHeading, true);
      await page.keyboard.press("Escape");

      // Ctrl+S triggers autosave/save snapshot without navigating away.
      await page.keyboard.press("Control+s");
      await page.waitForTimeout(200);
      const stillAlive = await page.evaluate(() => Boolean(document.getElementById("status-main")));
      assertEquals(stillAlive, true);
    } finally {
      await browser.close();
    }
  },
});
