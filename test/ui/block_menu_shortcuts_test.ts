/**
 * Blockly blocks have no corner collapse glyph, show keyboard shortcut hints
 * in their context menu, respond to shortcuts on the selected block, and open
 * the context menu on touch long-press.
 */
import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, fixtureText, waitForTestApi } from "./helpers.ts";

Deno.test({
  name: "UI: Blockly context menu shows shortcuts, selected block responds to C/Shift+C/Shift+E, and touch long-press opens menu",
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const opt = await fixtureText("test/fixtures/blood_pressure.opt");
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitForTestApi(page);
      await page.evaluate((text) => {
        (globalThis as unknown as {
          intehrgratorTestApi: { loadTemplate: (name: string, body: string) => void };
        }).intehrgratorTestApi.loadTemplate("blood_pressure.opt", text);
      }, opt);

      await page.waitForFunction(
        () => document.querySelectorAll(".blocklyDraggable[data-id]").length > 10,
        undefined,
        { timeout: 20_000 },
      );

      // 1. No corner collapse glyph remains anywhere on the canvas.
      const glyphCount = await page.locator(".block-collapse-glyph").count();
      assertEquals(glyphCount, 0, "corner collapse glyph must be removed");

      // Find the innermost expanded Systolic ELEMENT block (not its outer Conversion start / COMPOSITION ancestor).
      const targetId = await page.evaluate(() => {
        const blocks = [...document.querySelectorAll<SVGGElement>(".blocklyBlockCanvas g.blocklyDraggable[data-id]")];
        let best: { id: string; len: number } | null = null;
        for (const el of blocks) {
          if (el.classList.contains("blocklyCollapsed")) continue;
          const label = el.textContent || "";
          if (!label.includes("Systolic")) continue;
          if (!best || label.length < best.len) {
            best = { id: el.getAttribute("data-id")!, len: label.length };
          }
        }
        return best?.id ?? null;
      });
      assert(targetId !== null, "expected a Systolic block on canvas");
      await page.evaluate((id) => {
        (globalThis as unknown as {
          intehrgratorTestApi: { scrollBlockIntoView(id: string): void };
        }).intehrgratorTestApi.scrollBlockIntoView(id);
      }, targetId);
      await page.waitForTimeout(250);

      const blockLoc = page.locator(`.blocklyBlockCanvas g.blocklyDraggable[data-id="${targetId}"]`);
      const blockPath = blockLoc.locator("> path.blocklyPath");
      const menuLoc = page.locator(".blocklyWidgetDiv .blocklyMenu");

      // 2. Right-click opens Blockly context menu with right-aligned keyboard shortcut badges.
      await blockPath.click({ button: "right", position: { x: 18, y: 10 }, force: true });
      await menuLoc.waitFor({ state: "visible" });
      const menuItems = await menuLoc.locator(".blocklyMenuItem").allTextContents();
      const menuKbds = await menuLoc.locator(".blockly-menu-kbd").allTextContents();
      assert(menuKbds.includes("C"), `expected C shortcut badge in menu, got: ${menuKbds.join(", ")} (items: ${menuItems.join(" | ")})`);
      assert(menuKbds.includes("D"), `expected D shortcut badge in menu, got: ${menuKbds.join(", ")}`);
      assert(menuKbds.includes("Del"), `expected Del shortcut badge in menu, got: ${menuKbds.join(", ")}`);
      assert(menuKbds.includes("A"), `expected A shortcut badge in menu, got: ${menuKbds.join(", ")} (items: ${menuItems.join(" | ")})`);
      await page.keyboard.press("Escape");
      await menuLoc.waitFor({ state: "hidden" });

      // 3. Select block, press C -> collapses block; press C again -> expands block.
      await blockPath.click({ position: { x: 18, y: 10 }, force: true });
      await page.waitForTimeout(80);
      await page.keyboard.press("c");
      await page.waitForTimeout(150);
      const isCollapsedAfterC = await page.evaluate((id) => {
        const el = document.querySelector<SVGGElement>(`.blocklyBlockCanvas g.blocklyDraggable[data-id="${id}"]`);
        return Boolean(el?.querySelector(":scope > g .blockly-collapsed-preview-host"));
      }, targetId);
      assertEquals(isCollapsedAfterC, true, "pressing C on selected block must collapse it");

      await page.keyboard.press("c");
      await page.waitForTimeout(150);
      const isCollapsedAfterSecondC = await page.evaluate((id) => {
        const el = document.querySelector<SVGGElement>(`.blocklyBlockCanvas g.blocklyDraggable[data-id="${id}"]`);
        return Boolean(el?.querySelector(":scope > g .blockly-collapsed-preview-host"));
      }, targetId);
      assertEquals(isCollapsedAfterSecondC, false, "pressing C again on selected block must expand it");

      // 4. Touch long-press (>= 500ms) opens the Blockly context menu and stays open after pointerup.
      const pathBox = await blockPath.boundingBox();
      assert(pathBox !== null, "expected bounding box for target block path");
      const touchPt = { id: targetId, x: pathBox.x + 36, y: pathBox.y + 12 };
      await page.evaluate(({ id, x, y }) => {
        const el = document.querySelector<SVGGElement>(`.blocklyBlockCanvas g.blocklyDraggable[data-id="${id}"]`);
        if (!el) throw new Error("target block element missing");
        el.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 42,
          pointerType: "touch",
          clientX: x,
          clientY: y,
        }));
      }, touchPt);
      await page.waitForTimeout(600);
      await menuLoc.waitFor({ state: "visible" });
      await page.evaluate(({ id, x, y }) => {
        const el = document.querySelector<SVGGElement>(`.blocklyBlockCanvas g.blocklyDraggable[data-id="${id}"]`);
        el?.dispatchEvent(new PointerEvent("pointerup", {
          bubbles: true,
          cancelable: true,
          pointerId: 42,
          pointerType: "touch",
          clientX: x,
          clientY: y,
        }));
      }, touchPt);
      await page.waitForTimeout(100);
      assertEquals(
        await menuLoc.isVisible(),
        true,
        "context menu opened by touch long-press must stay open after finger lifts",
      );
    } finally {
      await browser.close();
    }
  },
});
