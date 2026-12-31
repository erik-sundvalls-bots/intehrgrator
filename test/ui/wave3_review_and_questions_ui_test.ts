import { assert, assertEquals, assertStringIncludes } from "@std/assert";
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
  name: "UI: Wave 3 AI guesswork selector, Questions tab, subtle AI badge, and Review run A-to-accept",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "networkidle" });
      await waitForTestApi(page);
      await loadBpFixtures(page);

      // 1. AI guesswork level defaults to autonomous and persists on change.
      await page.click("#btn-copy-ai");
      const guessworkSel = page.locator("#ai-guesswork-level");
      await guessworkSel.waitFor({ state: "visible" });
      assertEquals(await guessworkSel.inputValue(), "autonomous");
      await guessworkSel.selectOption("balanced");
      assertEquals(await guessworkSel.inputValue(), "balanced");
      await page.keyboard.press("Escape");

      // 2. Questions tab renders open count and empty state cleanly.
      const qCount = page.locator("#questions-count");
      assertEquals(await qCount.textContent(), "0");
      await page.click("#tab-questions");
      await page.locator("#questions-panel .questions-empty").waitFor({ state: "visible" });

      // 3. Import a high-confidence, un-noted AI suggestion: must show subtle ✦ AI badge + Review chip.
      const slotId = await findSystolicSlotId(page);
      const envelope = {
        format: "intehrgrator-suggestions",
        version: "2",
        suggestions: [{
          slotId,
          block: {
            type: "source_query_number",
            fields: { EXPRESSION: "$.systolic" },
          },
          confidence: 95,
        }],
      };
      await page.click("#btn-copy-ai");
      await page.click("#btn-import-ai");
      await page.waitForSelector("#dialog-import-ai[open]");
      await page.fill(
        "#import-ai-text",
        "```intehrgrator-suggestions\n" + JSON.stringify(envelope) + "\n```",
      );
      await page.click("#import-ai-confirm");
      await page.locator("#import-ai-report", { hasText: "Imported: 1 mapping applied" }).waitFor(
        { timeout: 5_000 },
      );
      await page.click("#import-ai-cancel").catch(() => page.keyboard.press("Escape"));

      const subtleBadge = page.locator("#blockly-mount .ai-review-badge--subtle");
      await subtleBadge.first().waitFor({ state: "attached", timeout: 5_000 });

      const chipReview = page.locator("#chip-review-run");
      await chipReview.waitFor({ state: "visible", timeout: 5_000 });
      assertStringIncludes((await chipReview.textContent()) ?? "", "0 / 1");

      // 4. Start Review run and press A to accept as human.
      await chipReview.click();
      await page.waitForTimeout(150);
      await page.keyboard.press("a");
      await page.waitForFunction(
        () => !document.querySelector("#blockly-mount .ai-review-badge--subtle"),
        undefined,
        { timeout: 5_000 },
      );
      assertStringIncludes((await chipReview.textContent()) ?? "", "1 / 1");

      const afterReview = (await getSnapshot(page)).model.slots.find((s) =>
        s.slotId === slotId
      )?.review;
      assertEquals(afterReview?.outcome, "reviewed");
      assertEquals(afterReview?.reviewedBy, "human");
      assert(Boolean(afterReview?.byAgent), "expected byAgent provenance preserved");
    } finally {
      await browser.close();
    }
  },
});
