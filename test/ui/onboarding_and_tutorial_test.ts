import { assert, assertEquals, assertStringIncludes } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Wave 4 onboarding card, offline tutorial viewer, Learning Path menu, and Compare with answer",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      // 1. Default ?testMode=1 suppresses the welcome card.
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);
      assertEquals(await page.locator("#onboarding-welcome-card").isVisible(), false);

      // 2. ?showOnboarding=1 displays the welcome card and Dismiss persists it.
      await page.goto(`${baseUrl}/?testMode=1&showOnboarding=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);
      const card = page.locator("#onboarding-welcome-card");
      await card.waitFor({ state: "visible" });
      await page.click("#btn-onboarding-dismiss");
      await card.waitFor({ state: "hidden" });

      // 3. Example Sets menu shows Learning Path heading, L1–L7 badges, and filter works while keeping data-example-set-id.
      await page.click("#btn-example-sets");
      const menu = page.locator("#menu-example-sets");
      await menu.waitFor({ state: "visible" });
      const lpText = (await menu.textContent()) ?? "";
      assertStringIncludes(lpText, "Learning Path");
      assert(await menu.locator(".example-set-level-badge").count() >= 10, "expected level badges in Learning Path");

      const filterInput = menu.locator(".example-sets-filter-input");
      await filterInput.fill("Simple-vitals-unmapped");
      await page.waitForTimeout(80);
      const matchingBtn = menu.locator('button[role="menuitem"][data-example-set-id="Simple-vitals-unmapped"]');
      await matchingBtn.waitFor({ state: "visible" });
      await matchingBtn.click();

      // 4. Compare with answer button appears for exercise set and opens native <dialog>.
      const compareBtn = page.locator("#btn-compare-answer");
      await compareBtn.waitFor({ state: "visible", timeout: 20_000 });
      await compareBtn.click();
      const compareDialog = page.locator("#dialog-answer-compare");
      await compareDialog.waitFor({ state: "visible", timeout: 10_000 });
      assertEquals(await compareDialog.evaluate((el) => (el as HTMLDialogElement).open), true);
      assertStringIncludes((await page.locator("#answer-compare-summary").textContent()) ?? "", "unmapped");
      await page.keyboard.press("Escape");
      await compareDialog.waitFor({ state: "hidden" });

      // 5. Offline bundled tutorial viewer renders TUTORAL.md and navigates to a lecture.
      await page.goto(`${baseUrl}/tutorial.html`, { waitUntil: "domcontentloaded" });
      await page.locator("#tut-content h1").waitFor({ state: "visible", timeout: 5_000 });
      assertStringIncludes((await page.locator("#tut-content h1").textContent()) ?? "", "Tutorials");
      assertStringIncludes((await page.locator("#tut-sidebar").textContent()) ?? "", "Track D");
      await page.locator('#tut-sidebar a', { hasText: "Expert workflows" }).click();
      await page.waitForFunction(() =>
        (document.querySelector("#tut-content h1")?.textContent ?? "").includes("Expert workflows")
      );
    } finally {
      await browser.close();
    }
  },
});
