import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium } from "npm:playwright@1.51.0";
import { baseUrl, fixtureText, loadBpFixtures, systolicSuffix, waitForTestApi } from "./helpers.ts";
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

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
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

    // 1. Filtering by AI Draft auto-expands all 13 AI draft leaves (6 elements + 7 RM attributes) without needing to zoom.
    await page.click('.tm-filter-chip[data-tm-filter="ai-draft"]');
    const aiLeafTiles = page.locator("#treemap-host .tm-tile--leaf.tm-status--ai-draft");
    await aiLeafTiles.first().waitFor({ state: "visible" });
    assertEquals(await aiLeafTiles.count(), 13, "AI Draft filter must auto-expand all 13 MHV1 draft leaves");

    // Clicking the DV_QUANTITY AI-draft leaf opens the lean 2-mode card with real source path & "kg" units pre-filled.
    await page.locator('#treemap-host .tm-tile--leaf.tm-status--ai-draft[data-rm-type="ELEMENT"]').first().click();
    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });
    assertEquals(
      await popover.locator(".tm-pop-tab").count(),
      3,
      "inline popover on an openEHR ELEMENT must have 3 tabs (Source, Constant, Null flavour)",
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

    // 4b. Apply openEHR Null flavour + optional reason on leaf 2, verify re-open defaults to Null flavour tab.
    await leafTiles.nth(2).click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('.tm-pop-tab[data-tm-pop-tab="null_flavour"]').click();
    await popover.locator('.tm-pop-nf-pill[data-tm-nf-code="253"]').click();
    await popover.locator('input[name="nullReason"]').fill("Not recorded in legacy EHR");
    await popover.locator('button[type="submit"]').click();
    await popover.waitFor({ state: "hidden" });

    // Re-open leaf 2 -> automatically opens Null flavour tab with code 253 & reason pre-filled.
    await leafTiles.nth(2).click();
    await popover.waitFor({ state: "visible" });
    assertEquals(
      await popover.locator('.tm-pop-tab[data-tm-pop-tab="null_flavour"]').getAttribute("aria-selected"),
      "true",
      "re-opening a null-flavoured ELEMENT must auto-select the Null flavour tab",
    );
    assertEquals(
      await popover.locator('input[name="nullReason"]').inputValue(),
      "Not recorded in legacy EHR",
    );
    await popover.locator(".tm-pop-close").click();
    await popover.waitFor({ state: "hidden" });

    // Verify bottom Mapping Spec & canonical JSON reflect manual Source, Click-to-Map, and Null flavour edits.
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
    assert(afterInline.canonicalJson.includes("OPT_null_flavour"), "canonical JSON must have OPT_null_flavour");
    assert(afterInline.canonicalJson.includes("openehr:null_flavours"), "canonical JSON must reference openehr:null_flavours");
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
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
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

Deno.test("UI: Phase B (#36) RM-attribute AI triage, attributed Undo/Redo, lexical candidate search, Ask AI, and headless model sync", async () => {
  const mhv1Text = await fixtureText(
    "test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
  );
  const schema = JSON.stringify({
    type: "object",
    properties: {
      bodyWeightKg: { type: "number" },
      patientName: { type: "string" },
      gestationalAgeWeeks: { type: "number" },
    },
  });

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);

    await page.evaluate(({ schemaText, rawJson }) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      api.loadSchema("obs.schema.json", schemaText);
      api.loadBlocklyState(JSON.parse(rawJson));
    }, { schemaText: schema, rawJson: mhv1Text });

    // 1. RM-attribute AI draft ("Composer") is visible under AI Draft filter, shows proposed expression, and can be accepted.
    await page.click('.tm-filter-chip[data-tm-filter="ai-draft"]');
    const composerTile = page.locator('#treemap-host .tm-tile--leaf[aria-label*="Composer"]').first();
    await composerTile.waitFor({ state: "visible" });
    await composerTile.click();
    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });

    const aiExprText = await popover.locator(".tm-pop-ai-expr").innerText();
    assert(aiExprText.includes("composer|name"), `expected Composer proposed expression, got ${aiExprText}`);

    // Accept Composer AI draft -> AI draft count drops from 13 to 12 and Undo becomes enabled.
    await popover.locator('[data-tm-pop-action="accept-ai"]').click();
    await popover.waitFor({ state: "hidden" });
    const aiLeafTiles = page.locator("#treemap-host .tm-tile--leaf.tm-status--ai-draft");
    assertEquals(await aiLeafTiles.count(), 12, "accepting Composer must reduce AI drafts from 13 to 12");

    // 2. Attributed Undo & Redo in Treemap mode (stays in Treemap mode with 0 mounted blocks).
    const undoBtn = page.locator("#btn-undo");
    assertEquals(await undoBtn.isDisabled(), false, "#btn-undo must be enabled after Treemap edit");
    await undoBtn.click();
    await page.waitForTimeout(150);
    assertEquals(await aiLeafTiles.count(), 13, "Undo must restore Composer AI draft (back to 13)");
    const modeAfterUndo = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return { mode: api.getEditorMode(), mounted: api.getMountedBlockCount() };
    });
    assertEquals(modeAfterUndo.mode, "treemap");
    assertEquals(modeAfterUndo.mounted, 0);

    const redoBtn = page.locator("#btn-redo");
    assertEquals(await redoBtn.isDisabled(), false, "#btn-redo must be enabled after Undo");
    await redoBtn.click();
    await page.waitForTimeout(150);
    assertEquals(await aiLeafTiles.count(), 12, "Redo must re-apply Composer acceptance (12 drafts)");

    // 3. Lexical search button renders scrollable candidate suggestions with likelihood % on real BP Systolic slot.
    await loadBpFixtures(page);
    await page.click("#btn-mode-treemap");
    await page.click('.tm-filter-chip[data-tm-filter="all"]');
    await page.locator("#treemap-search").fill("Systolic");
    const systolicLeaf = page.locator('#treemap-host .tm-tile--leaf[aria-label*="Systolic"]').first();
    await systolicLeaf.waitFor({ state: "visible" });
    await systolicLeaf.click();
    await popover.waitFor({ state: "visible" });

    await popover.locator('[data-tm-pop-action="lexical-search"]').click();
    const candList = popover.locator(".tm-pop-candidates-list");
    await candList.waitFor({ state: "visible" });
    const firstCand = candList.locator('.tm-pop-cand-row[data-tm-cand-origin="lexical"]').first();
    await firstCand.waitFor({ state: "visible" });
    const pctText = await firstCand.locator(".tm-pop-cand-pct").innerText();
    assert(/^\d+%$/.test(pctText.trim()), `expected likelihood percentage badge, got "${pctText}"`);
    const topCandPath = await firstCand.locator(".tm-pop-cand-path").innerText();
    assert(topCandPath.toLowerCase().includes("systolic"), `expected systolic candidate, got "${topCandPath}"`);

    // 4. Ask AI button opens AI chat panel, attaches Context Chip, and pre-fills a mapping-help prompt.
    await popover.locator('[data-tm-pop-action="ask-ai"]').click();
    await popover.waitFor({ state: "hidden" });
    const chatInput = page.locator("#ai-chat-input");
    await chatInput.waitFor({ state: "visible" });
    const chatText = await chatInput.innerText();
    assert(
      chatText.includes("Help me map") && chatText.includes("Systolic"),
      `expected Ask AI starter prompt referencing Systolic, got: ${chatText}`,
    );

    // Re-open Systolic, run lexical search, and click the top lexical candidate to bind it directly.
    await systolicLeaf.click();
    await popover.waitFor({ state: "visible" });
    await popover.locator('[data-tm-pop-action="lexical-search"]').click();
    await candList.locator('.tm-pop-cand-row[data-tm-cand-origin="lexical"]').first().click();
    await popover.waitFor({ state: "hidden" });
    const afterCandClick = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getBlocklyStateJson();
    });
    assert(
      afterCandClick.toLowerCase().includes("systolic"),
      "clicking lexical candidate must bind systolic source path into canonical JSON",
    );

    // 5. Headless AI / model sync in Treemap mode: controller.mapNodeToSlot updates canonical JSON & Spec without leaving Treemap.
    const synced = await page.evaluate((suffix) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      const systolicSlot = api.findSlotIdBySuffix(suffix) ?? "";
      api.mapNodeToSlot(systolicSlot, "$.bp.systolic_headless", "json");
      return {
        systolicSlot,
        mode: api.getEditorMode(),
        canonicalJson: api.getBlocklyStateJson(),
        specText: api.getMappingSpecDocument(),
      };
    }, systolicSuffix);
    assert(synced.systolicSlot.length > 0, "expected BP systolic slot id");
    assertEquals(synced.mode, "treemap");
    assert(
      synced.canonicalJson.includes("$.bp.systolic_headless"),
      "canonical JSON must reflect headless model sync while in Treemap mode",
    );
    assert(
      synced.specText.includes("$.bp.systolic_headless"),
      "Mapping Spec must reflect headless model sync while in Treemap mode",
    );
  } finally {
    await browser.close();
  }
});

Deno.test("UI: Phase C (#37) right-click Add to AI chat, scoped Mapping Spec toggle, Depth slider, stacked badges, and lazy Target Schema", async () => {
  const mhv1Text = await fixtureText(
    "test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
  );
  const mhv1Opt = await fixtureText(
    "test/fixtures/Obstetrix-MHV1/target/mhv1-prenatal-visit.encounter.v1.opt",
  );

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);

    await page.evaluate((optText) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      api.loadTemplate("mhv1.opt", optText);
    }, mhv1Opt);
    await page.waitForFunction(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      const snap = api.getSnapshot();
      return Boolean(snap.templateId) && api.getEditorMode() === "treemap" && snap.taskProgress === null;
    }, undefined, { timeout: 30_000 });
    await page.evaluate((rawJson) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      api.loadBlocklyState(JSON.parse(rawJson));
    }, mhv1Text);

    // 1. Lazy Target Schema collapses large template (>150 nodes) beyond depth 1 with expand chevrons.
    const initialTargetRows = await page.locator("#target-schema-tree .tree-row").count();
    const firstTargetToggle = page.locator("#target-schema-tree .target-tree-toggle").first();
    await firstTargetToggle.waitFor({ state: "visible" });
    assert(
      initialTargetRows < 100,
      `large MHV1 Target Schema should start lazy-collapsed (<100 DOM rows), got ${initialTargetRows}`,
    );
    await firstTargetToggle.click();
    const expandedTargetRows = await page.locator("#target-schema-tree .tree-row").count();
    assert(
      expandedTargetRows > initialTargetRows,
      `clicking Target Schema expand chevron must grow rows (${expandedTargetRows} > ${initialTargetRows})`,
    );

    // 2. Right-click a Treemap container tile -> "→ AI chat" in the Treemap context menu attaches a ContextChip into AI chat input.
    const lifestyleTile = page.locator('#treemap-host .tm-tile--container[aria-label*="Lifestyle"]').first();
    await lifestyleTile.waitFor({ state: "visible" });
    await lifestyleTile.locator("> .tm-header").click({ button: "right" });
    const addMenuItem = page.locator('.tm-context-menu [data-tm-ctx-action="ask-ai"]');
    await addMenuItem.waitFor({ state: "visible" });
    await addMenuItem.click();
    const chatInput = page.locator("#ai-chat-input");
    await chatInput.waitFor({ state: "visible" });
    const chatChipText = await chatInput.innerText();
    assert(
      chatChipText.includes("Lifestyle"),
      `right-click Add to AI chat must attach Lifestyle context chip, got "${chatChipText}"`,
    );

    // 3. Compact Depth slider shows on deep unfiltered MHV1, defaults to All, and folds to blobs at depth 2.
    const depthSlider = page.locator("#treemap-depth");
    await depthSlider.waitFor({ state: "visible" });
    assertEquals(await page.locator("#treemap-depth-val").innerText(), "All");
    assertEquals(await page.locator("#treemap-host .tm-tile--blob").count(), 0);
    await depthSlider.fill("2");
    await depthSlider.dispatchEvent("input");
    assertEquals(await page.locator("#treemap-depth-val").innerText(), "2");
    assert(
      (await page.locator("#treemap-host .tm-tile--blob").count()) > 0,
      "lowering Depth slider to 2 must fold deeper containers into blobs",
    );
    const maxVal = await depthSlider.getAttribute("max") ?? "8";
    await depthSlider.fill(maxVal);
    await depthSlider.dispatchEvent("input");
    assertEquals(await page.locator("#treemap-depth-val").innerText(), "All");

    // 4. Zooming into a section scopes bottom Mapping Spec and reveals "Show full spec" toggle.
    const fullSpecLen = await page.evaluate(() =>
      (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi.getMappingSpecDocument().length
    );
    await lifestyleTile.locator("> .tm-header").click();
    const scopeToggle = page.locator("#btn-spec-scope-toggle");
    await scopeToggle.waitFor({ state: "visible" });
    const scopedSpecLen = await page.evaluate(() =>
      (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi.getMappingSpecDocument().length
    );
    assert(
      scopedSpecLen > 0 && scopedSpecLen < fullSpecLen * 0.5,
      `zoomed Mapping Spec (${scopedSpecLen}) should be much smaller than full spec (${fullSpecLen})`,
    );
    await scopeToggle.click();
    const toggledFullLen = await page.evaluate(() =>
      (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi.getMappingSpecDocument().length
    );
    assertEquals(toggledFullLen, fullSpecLen, "clicking Show full spec must restore full Mapping Spec");

    // 5. Stacked badges layout in inline card (Accept/Reject & likelihood/origin stacked vertically).
    await page.click('.tm-filter-chip[data-tm-filter="ai-draft"]');
    const aiLeaf = page.locator("#treemap-host .tm-tile--leaf.tm-status--ai-draft").first();
    await aiLeaf.waitFor({ state: "visible" });
    await aiLeaf.click();
    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });
    const flexDirs = await popover.evaluate((pop) => {
      const aiBtns = pop.querySelector(".tm-pop-ai-btns");
      const candBadges = pop.querySelector(".tm-pop-cand-badges");
      return {
        aiBtnsDir: aiBtns ? getComputedStyle(aiBtns).flexDirection : null,
        candBadgesDir: candBadges ? getComputedStyle(candBadges).flexDirection : null,
      };
    });
    assertEquals(flexDirs.aiBtnsDir, "column", "Accept/Reject buttons must stack vertically");
    assertEquals(flexDirs.candBadgesDir, "column", "likelihood % and origin badge must stack vertically");
  } finally {
    await browser.close();
  }
});

Deno.test("UI Issue #42: Treemap Control-Flow Ribbons, Helpers strip, logic badges & Logic filter", async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(20_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);

    // Load the real clinical chemo-symptoms decision-tables Example Set
    // (has include_when ribbons, decision tables, clean_free_text Function, formulas, and Defaults).
    await page.click("#btn-example-sets");
    await page.click('[data-example-set-id="chemo-symptoms-flat-to-tc-xml-decision-tables"]');
    await page.waitForFunction(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getEditorMode() === "treemap" &&
        document.querySelectorAll("#treemap-host .tm-tile").length > 10;
    }, undefined, { timeout: 30_000 });

    // 1. Helpers strip is visible with λ clean_free_text, ⊞ decision table(s), ⚙ Defaults, and + fn.
    const helpersBar = page.locator("#treemap-helpers");
    await helpersBar.waitFor({ state: "visible" });
    const fnChip = helpersBar.locator('.tm-helper-chip--fn[data-helper-kind="function"]').first();
    await fnChip.waitFor({ state: "visible" });
    const fnChipText = await fnChip.innerText();
    assert(
      fnChipText.includes("clean_free_text"),
      `expected clean_free_text chip in Helpers strip, got "${fnChipText}"`,
    );
    const tableChip = helpersBar.locator('.tm-helper-chip--table[data-helper-kind="decision-table"]').first();
    await tableChip.waitFor({ state: "visible" });
    const defChip = helpersBar.locator('.tm-helper-chip--def[data-helper-kind="defaults"]');
    await defChip.waitFor({ state: "visible" });
    await helpersBar.locator('.tm-helper-chip--add[data-helper-action="add-function"]').waitFor({
      state: "visible",
    });

    // 2. Dashed Control-Flow Ribbons (include_when) & Option 1 leaf logic badges (ƒx / ⊞ / λ) render.
    const condRibbons = page.locator("#treemap-host .tm-tile--ribbon.tm-tile--cond");
    await condRibbons.first().waitFor({ state: "visible" });
    assert((await condRibbons.count()) >= 1, "expected dashed conditional ribbons in Treemap");
    const logicBadges = page.locator("#treemap-host .tm-logic-badge--fx, #treemap-host .tm-logic-badge--table, #treemap-host .tm-logic-badge--fn");
    assert((await logicBadges.count()) >= 1, "expected ƒx / ⊞ / λ logic badges on algorithmic leaves");

    // 3. Clicking the ƒx Logic filter chip keeps ribbons and algorithmic leaves visible.
    await page.click('.tm-filter-chip[data-tm-filter="logic"]');
    await condRibbons.first().waitFor({ state: "visible" });
    assert((await condRibbons.count()) >= 1, "Logic filter must keep conditional ribbons visible");
    await page.click('.tm-filter-chip[data-tm-filter="all"]');

    // 4. Clicking a ⊞ Decision table chip switches the bottom pane to Tables & Sheets.
    await tableChip.click();
    const sheetsTabActive = await page.locator("#tab-sheets").evaluate((el) =>
      el.classList.contains("active")
    );
    assertEquals(sheetsTabActive, true, "clicking decision-table helper chip must activate Tables & Sheets");

    // 5. Clicking the λ Function chip opens just that Function in Scoped Blockly with ← Treemap breadcrumb.
    await fnChip.click();
    await page.waitForFunction(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getEditorMode() === "scoped-blockly" && api.getMountedBlockCount() >= 1;
    });
    const crumbText = await page.locator("#treemap-breadcrumb").innerText();
    assert(
      crumbText.includes("clean_free_text"),
      `Scoped Blockly breadcrumb must show λ clean_free_text, got "${crumbText}"`,
    );
    await page.click("#treemap-breadcrumb .tm-back-btn");
    await page.waitForFunction(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getEditorMode() === "treemap";
    });

    // 6. Clicking Blockly ↗ on a conditional ribbon slices the include_when wrapper itself.
    const firstRibbon = condRibbons.first();
    const ribbonId = await firstRibbon.getAttribute("data-block-id");
    assert(ribbonId, "conditional ribbon must carry data-block-id");
    await firstRibbon.locator("> .tm-header").hover({ force: true });
    await firstRibbon.locator("> .tm-header .tm-open-blockly-btn").click({ force: true });
    await page.waitForFunction(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getEditorMode() === "scoped-blockly" && api.getMountedBlockCount() >= 1;
    });
    const ribbonMounted = await page.evaluate((id) => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getBlockClientRect(id) !== null;
    }, ribbonId);
    assertEquals(
      ribbonMounted,
      true,
      `slicing a conditional ribbon must mount include_when (${ribbonId}) directly on Scoped Blockly canvas`,
    );
    const ribbonCrumb = await page.locator("#treemap-breadcrumb").innerText();
    assert(
      ribbonCrumb.includes("? "),
      `Scoped Blockly breadcrumb must show conditional ribbon (? …), got "${ribbonCrumb}"`,
    );
  } finally {
    await browser.close();
  }
});



