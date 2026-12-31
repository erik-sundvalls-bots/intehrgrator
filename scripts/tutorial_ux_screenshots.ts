/**
 * Capture screenshots for the UX Waves 1–10 features:
 * - ai-menu.png (refreshed AI menu showing AI guesswork level)
 * - ai-first-questions-and-review.png (Questions tab + Review chip + AI badge)
 * - wide-layout-test-run.png (1920x1080 wide desktop layout with Test Run visible)
 * - onboarding-and-learning-path.png (Welcome card + Example Sets L1–L7 badges)
 * - offline-tutorial-viewer.png (bundled offline tutorial.html viewer)
 *
 * Run against a running build:
 *   UI_TEST_BASE_URL=http://127.0.0.1:5185 deno run -A scripts/tutorial_ux_screenshots.ts
 */
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, loadBpFixtures, waitForTestApi } from "../test/ui/helpers.ts";

const out = new URL("../docs/assets/tutorial/", import.meta.url).pathname;

const browser = await chromium.launch({ headless: true });
try {
  // 1. Onboarding welcome card + Example Sets Learning Path (L1–L7 badges)
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${baseUrl}/?testMode=1&showOnboarding=1`, { waitUntil: "networkidle" });
    await waitForTestApi(page);
    await page.locator("#onboarding-welcome-card").waitFor({ state: "visible", timeout: 10_000 });
    await page.click("#btn-example-sets");
    await page.locator("#menu-example-sets").waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}onboarding-and-learning-path.png` });
    await page.close();
  }

  // 2. AI menu showing AI guesswork level selector
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "networkidle" });
    await waitForTestApi(page);
    await loadBpFixtures(page);
    await page.click("#btn-copy-ai");
    const menu = page.locator("#menu-copy-ai");
    await menu.waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(300);
    const box = await menu.boundingBox();
    if (box) {
      await page.screenshot({
        path: `${out}ai-menu.png`,
        clip: {
          x: Math.max(0, box.x - 16),
          y: Math.max(0, box.y - 52),
          width: Math.min(1440 - Math.max(0, box.x - 16), box.width + 32),
          height: Math.min(900 - Math.max(0, box.y - 52), box.height + 68),
        },
      });
    } else {
      await menu.screenshot({ path: `${out}ai-menu.png` });
    }
    await page.close();
  }

  // 3. AI-first Questions tab + Review chip + AI-marked slots
  {
    const page = await browser.newPage({ viewport: { width: 1536, height: 960 } });
    await page.goto(`${baseUrl}/?testMode=1&defaultEditorView=treemap`, { waitUntil: "networkidle" });
    await waitForTestApi(page);
    await loadBpFixtures(page);
    const { sys, dia } = await page.evaluate(() => {
      const api = (globalThis as unknown as {
        intehrgratorTestApi: { findSlotIdBySuffix: (s: string) => string | null };
      }).intehrgratorTestApi;
      return {
        sys: api.findSlotIdBySuffix("items/at0004/value/value/value"),
        dia: api.findSlotIdBySuffix("items/at0005/value/value/value"),
      };
    });
    const envelope = {
      format: "intehrgrator-suggestions",
      version: "2",
      suggestions: [
        ...(sys
          ? [{
            slotId: sys,
            block: { type: "source_query_number", fields: { EXPRESSION: "$.systolic" } },
            confidence: 95,
          }]
          : []),
        ...(dia
          ? [{
            slotId: dia,
            block: { type: "source_query_number", fields: { EXPRESSION: "$.diastolic" } },
            confidence: 68,
            note: "Verify cuff position matches supine vs sitting",
          }]
          : []),
      ],
    };
    await page.click("#btn-copy-ai");
    await page.click("#btn-import-ai");
    await page.waitForSelector("#dialog-import-ai[open]");
    await page.fill(
      "#import-ai-text",
      "```intehrgrator-suggestions\n" + JSON.stringify(envelope, null, 2) + "\n```",
    );
    await page.click("#import-ai-confirm");
    await page.locator("#import-ai-report", { hasText: "Imported:" }).waitFor({ timeout: 5_000 });
    await page.click("#import-ai-cancel").catch(() => page.keyboard.press("Escape"));
    await page.click("#tab-questions");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}ai-first-questions-and-review.png` });
    await page.close();
  }

  // 4. Wide desktop layout (1920x1080) with Treemap, Source, and Test Run visible simultaneously
  {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${baseUrl}/?testMode=1&defaultEditorView=treemap`, { waitUntil: "networkidle" });
    await waitForTestApi(page);
    await loadBpFixtures(page);
    await page.evaluate(() => {
      const api = (globalThis as unknown as {
        intehrgratorTestApi: {
          findSlotIdBySuffix: (s: string) => string | null;
          mapNodeToSlot: (slotId: string, path: string, format: "json") => void;
          runTest: () => void;
        };
      }).intehrgratorTestApi;
      const sys = api.findSlotIdBySuffix("items/at0004/value/value/value");
      if (sys) api.mapNodeToSlot(sys, "$.systolic", "json");
      const dia = api.findSlotIdBySuffix("items/at0005/value/value/value");
      if (dia) api.mapNodeToSlot(dia, "$.diastolic", "json");
      api.runTest();
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}wide-layout-test-run.png` });
    await page.close();
  }

  // 5. Offline bundled tutorial viewer
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await page.goto(`${baseUrl}/tutorial.html?doc=tutorial/ai-first-in-vscode-and-antigravity.md`, {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}offline-tutorial-viewer.png` });
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(`Wrote UX tutorial screenshots to ${out}`);
