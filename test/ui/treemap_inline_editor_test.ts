import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, fixtureText, loadBpFixtures, waitForTestApi } from "./helpers.ts";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";

Deno.test("UI: Lean 2-mode Treemap Inline Card supports auto-expanded AI drafts, pre-filled Weight/units, Click-to-Map, Constant mode, and Scoped Blockly escalation", async () => {
  const mhv1Text = await fixtureText(
    "test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
  );
  const simpleSchema = JSON.stringify({
    type: "object",
    properties: {
      patientWeight: { type: "number" },
      clinicalNote: { type: "string" },
    },
  });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);

    await page.evaluate(({ schema, rawJson }) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      api.loadSchema("simple.schema.json", schema);
      api.loadBlocklyState(JSON.parse(rawJson));
    }, { schema: simpleSchema, rawJson: mhv1Text });

    // 1. Filtering by AI Draft auto-expands all 6 AI draft leaves without needing to zoom.
    await page.click('.tm-filter-chip[data-tm-filter="ai-draft"]');
    const aiLeafTiles = page.locator("#treemap-host .tm-tile--leaf.tm-status--ai-draft");
    await aiLeafTiles.first().waitFor({ state: "visible" });
    assertEquals(await aiLeafTiles.count(), 6, "AI Draft filter must auto-expand all 6 MHV1 draft leaves");

    // Clicking the DV_QUANTITY AI-draft leaf opens the lean 2-mode card with real source path & "kg" units pre-filled.
    await aiLeafTiles.first().click();
    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });
    assertEquals(
      await popover.locator(".tm-pop-tab").count(),
      2,
      "inline popover must have exactly 2 tabs (Source and Constant)",
    );
    const prefilledPath = await popover.locator('input[name="sourcePath"]').inputValue();
    const prefilledUnits = await popover.locator('input[name="units"]').inputValue();
    assert(prefilledPath.length > 0, "Weight source path input must be pre-filled from canonical JSON");
    assertEquals(prefilledUnits, "kg", "Weight units input must be pre-filled with kg");
    await popover.locator(".tm-pop-close").click();
    await popover.waitFor({ state: "hidden" });

    // Reset filter to All and drill into "Lifestyle risk factors" so multiple leaf ELEMENT tiles are visible.
    await page.click('.tm-filter-chip[data-tm-filter="all"]');
    const containerHeader = page.locator('#treemap-host .tm-tile--container[aria-label*="Lifestyle"] > .tm-header').first();
    await containerHeader.click();
    await page.waitForTimeout(100);

    const leafTiles = page.locator('#treemap-host .tm-tile[data-rm-type="ELEMENT"]');
    const leafCount = await leafTiles.count();
    assert(leafCount >= 3, `expected >=3 visible ELEMENT tiles after drill-in, got ${leafCount}`);

    // 2. Apply 1:1 Source Binding manually on leaf 0.
    await leafTiles.nth(0).click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('.tm-pop-tab[data-tm-pop-tab="source"]').click();
    await popover.locator('input[name="sourcePath"]').fill("$.inline_source_field");
    await popover.locator('button[type="submit"]').click();
    await popover.waitFor({ state: "hidden" });

    // 3. Apply 2-click Click-to-Map on leaf 1 by clicking a node in the Source Schema tree while popover is open.
    await leafTiles.nth(1).click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('.tm-pop-tab[data-tm-pop-tab="source"]').click();
    const sourceRow = page.locator('#schema-tree .tree-row[data-path="$.clinicalNote"]').first();
    await sourceRow.waitFor({ state: "visible" });
    await sourceRow.click();
    await popover.waitFor({ state: "hidden" });

    // 4. Apply Constant / Terminology binding on leaf 2 via the Constant tab.
    await leafTiles.nth(2).click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('.tm-pop-tab[data-tm-pop-tab="constant"]').click();
    const hasCodeSys = await popover.locator('input[name="codeSystem"]').count();
    if (hasCodeSys > 0) {
      await popover.locator('input[name="codeSystem"]').fill("SNOMED-CT");
      await popover.locator('input[name="code"]').fill("271649006");
      await popover.locator('input[name="display"]').fill("Systolic BP");
    } else {
      const litInput = popover.locator('[name="literalValue"]');
      const tagName = await litInput.evaluate((e) => e.tagName.toLowerCase());
      if (tagName === "select") {
        await litInput.selectOption("true");
      } else {
        const inputType = await litInput.getAttribute("type");
        await litInput.fill(inputType === "number" ? "42" : "InlineConstantText");
      }
    }
    await popover.locator('button[type="submit"]').click();
    await popover.waitFor({ state: "hidden" });

    // Verify bottom Mapping Spec & canonical JSON reflect both manual Source and 2-click Click-to-Map edits.
    const afterInline = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return {
        canonicalJson: api.getBlocklyStateJson(),
        specText: api.getMappingSpecDocument(),
      };
    });
    assert(afterInline.canonicalJson.includes("$.inline_source_field"), "canonical JSON must have manual source binding");
    assert(afterInline.canonicalJson.includes("clinicalNote"), "canonical JSON must have Click-to-Map source binding");
    assert(afterInline.specText.includes("$.inline_source_field"), "Mapping Spec must reflect inline source binding");
    assert(afterInline.specText.includes("clinicalNote"), "Mapping Spec must reflect Click-to-Map source binding");

    // 5. Escalate to Scoped Blockly from popover on leaf 0 and verify visual blocks match.
    await leafTiles.nth(0).click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('[data-tm-pop-action="escalate-blockly"]').click();
    await page.waitForTimeout(150);

    const scopedCheck = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      const snap = api.getSnapshot();
      return {
        mode: api.getEditorMode(),
        blockTypes: snap.blocklyBlocks.map((b) => b.type),
      };
    });
    assertEquals(scopedCheck.mode, "scoped-blockly");
    assert(
      scopedCheck.blockTypes.includes("source_query"),
      `expected inline-edited source_query block in Scoped Blockly, got ${scopedCheck.blockTypes.join(", ")}`,
    );
  } finally {
    await browser.close();
  }
});

Deno.test("UI: Treemap Inline Card renders 1-click template Value-set hint chips on Blood Pressure Position", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);
    await loadBpFixtures(page);

    // Switch small BP template to Treemap Overview and search for "Position" (auto-expands the leaf).
    await page.click("#btn-mode-treemap");
    await page.locator("#treemap-search").fill("Position");
    const posTile = page.locator('#treemap-host .tm-tile--leaf[aria-label*="Position"]').first();
    await posTile.waitFor({ state: "visible" });
    await posTile.click();

    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });
    const standingChip = popover.locator(".tm-pop-hint-chip", { hasText: "Standing" });
    await standingChip.waitFor({ state: "visible" });
    await standingChip.click();
    await popover.waitFor({ state: "hidden" });

    const afterChip = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return {
        canonicalJson: api.getBlocklyStateJson(),
        specText: api.getMappingSpecDocument(),
      };
    });
    assert(afterChip.canonicalJson.includes("Standing"), "canonical JSON must include clicked Value-set hint term");
    assert(afterChip.specText.includes("Standing"), "Mapping Spec must include clicked Value-set hint term");
  } finally {
    await browser.close();
  }
});
