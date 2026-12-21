import { assert, assertEquals } from "@std/assert";
// deno-lint-ignore no-import-prefix
import { chromium, type Locator, type Page } from "npm:playwright@1.51.0";
import { baseUrl, fixtureText, waitForTestApi } from "./helpers.ts";
import type { IntehrgratorTestApi } from "../../src/ui_test/test_api.ts";

Deno.test("UI: In-browser semantic search (Treemap switch, inline candidate ranking, and Source/Target pane find) matches across Swedish and English (#399)", async () => {
  const bpOpt = await fixtureText("test/fixtures/blood_pressure.opt");
  const swedishSourceSchema = JSON.stringify({
    type: "object",
    properties: {
      kroppsvikt: { type: "number", description: "Patientens kroppsvikt i kg" },
      overtryck_mmhg: { type: "number", description: "Systoliskt artärtryck i mmHg" },
      undertryck_mmhg: { type: "number", description: "Diastoliskt artärtryck i mmHg" },
      fri_anteckning: { type: "string", description: "Klinisk kommentar och fritext" },
    },
  });

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(15_000);
    await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
    await waitForTestApi(page);

    // Inject a deterministic multilingual mock EmbeddingProvider so CI tests
    // exercise the real SemanticVectorIndex + UI pipeline without downloading
    // ~200 MB ONNX weights.
    await page.evaluate(({ opt, schema }) => {
      const w = globalThis as unknown as {
        intehrgratorTestApi: IntehrgratorTestApi;
        __intehrgratorSetSemanticProvider?: (p: {
          modelId: string;
          dims: number;
          embed: (texts: readonly string[]) => Promise<Float32Array[]>;
        }) => void;
      };
      const axes = [
        /(systolic|systolisk|overtryck|övertryck)/i,
        /(diastolic|diastolisk|undertryck)/i,
        /(weight|vikt|kroppsvikt)/i,
        /(comment|kommentar|anteckning|fritext)/i,
      ];
      w.__intehrgratorSetSemanticProvider?.({
        modelId: "mock/embeddinggemma-ui-test",
        dims: 8,
        embed(texts) {
          const out = texts.map((t) => {
            const v = new Float32Array(8);
            for (let i = 0; i < axes.length; i++) {
              if (axes[i]!.test(t)) v[i] = 1;
            }
            let sum = 0;
            for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!;
            if (sum === 0) {
              v[7] = 1;
              sum = 1;
            }
            const inv = 1 / Math.sqrt(sum);
            for (let i = 0; i < v.length; i++) v[i] = v[i]! * inv;
            return v;
          });
          return Promise.resolve(out);
        },
      });
      w.intehrgratorTestApi.loadTemplate("blood_pressure.opt", opt);
      w.intehrgratorTestApi.loadSchema("swedish-vitals.schema.json", schema);
    }, { opt: bpOpt, schema: swedishSourceSchema });

    await page.waitForTimeout(300);

    // Switch to Treemap Overview.
    await page.locator("#btn-mode-treemap").click();
    await page.locator("#treemap-host .tm-tile--leaf").first().waitFor({ state: "visible" });

    // Local search model indicator starts Not loaded and Preload is enabled before semantic search runs (#401).
    assertEquals(await page.locator("#btn-copy-ai").getAttribute("data-local-model-state"), "unloaded");
    await page.click("#btn-copy-ai");
    await page.locator("#btn-preload-local-model").waitFor({ state: "visible" });
    assertEquals(await page.locator("#btn-preload-local-model").isDisabled(), false);
    assertEquals(
      await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
      "unloaded",
    );
    assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Not loaded");
    await page.locator("#btn-unload-local-model").waitFor({ state: "visible" });
    assertEquals(await page.locator("#btn-unload-local-model").isDisabled(), true);
    await page.keyboard.press("Escape");
    await page.locator("#menu-copy-ai").waitFor({ state: "hidden" });

    // 1. Treemap search: Swedish "övertryck" yields 0 hits in Lexical mode,
    //    then surfaces English "Systolic" with a 🧠 XX% badge in Semantic mode.
    await page.fill("#treemap-search", "övertryck");
    await page.waitForTimeout(100);
    assertEquals(
      await page.locator("#treemap-host .tm-tile--leaf").count(),
      0,
      "Lexical mode should not match Swedish 'övertryck' against English template labels",
    );

    await page.click('#treemap-search-mode .tm-search-mode-btn[data-tm-search-mode="semantic"]');
    const systolicTile = page.locator(
      '#treemap-host .tm-tile--leaf[aria-label*="Systolic"]',
    ).first();
    await systolicTile.waitFor({ state: "visible" });
    const pie = systolicTile.locator(".tm-semantic-pie");
    await pie.waitFor({ state: "visible" });
    const pieScore = Number(await pie.getAttribute("data-tm-semantic-score"));
    assert(pieScore >= 50, `expected semantic confidence pie score >= 50, got ${pieScore}`);
    const pieBox = await pie.boundingBox();
    assert(pieBox && pieBox.width <= 18, `confidence pie must stay compact (<=18px), got ${pieBox?.width}`);

    // Verify compact hit navigator replaced the old "matches (cached)" pill and focuses hit #1.
    const hitCountText = await page.locator("#treemap-hit-count").innerText();
    assert(
      /^\d+\s*\/\s*\d+$/.test(hitCountText.trim()) && hitCountText.startsWith("1 /"),
      `expected compact "1 / N" hit counter, got "${hitCountText}"`,
    );
    const sortBtn = page.locator("#treemap-hit-sort");
    assertEquals(await sortBtn.getAttribute("data-sort"), "relevance");
    await sortBtn.click();
    assertEquals(await sortBtn.getAttribute("data-sort"), "document");
    await sortBtn.click();
    assertEquals(await sortBtn.getAttribute("data-sort"), "relevance");
    assert(
      await page.locator("#treemap-host .tm-tile--search-focus").count() >= 1,
      "active search hit must be highlighted with .tm-tile--search-focus",
    );

    // Double-clicking a node in the Source Schema tree fills #treemap-search and runs the search.
    const sourceDiastolicRow = page.locator('#schema-tree .tree-row[data-path="$.undertryck_mmhg"]').first();
    await sourceDiastolicRow.dblclick();
    await page.waitForFunction(() => {
      const inp = document.getElementById("treemap-search") as HTMLInputElement | null;
      return Boolean(inp?.value.includes("undertryck"));
    }, undefined, { timeout: 5_000 });
    await page.locator('#treemap-host .tm-tile--leaf[aria-label*="Diastolic"]').first().waitFor({ state: "visible" });

    // Restore "övertryck" search so Step 2 clicks Systolic cleanly.
    await page.fill("#treemap-search", "övertryck");
    await systolicTile.waitFor({ state: "visible" });

    // 2. Inline Mapping Popover: click English "Systolic" leaf, verify "→ AI chat" label,
    //    run 🧠 Semantic candidate ranking over the Swedish source schema -> switch back to
    //    🔍 Lexical search cleanly -> switch back to 🧠 Semantic and bind $.overtryck_mmhg.
    await systolicTile.click();
    const popover = page.locator(".tm-inline-popover");
    await popover.waitFor({ state: "visible" });
    const askAiBtn = popover.locator('button[data-tm-pop-action="ask-ai"]');
    assertEquals((await askAiBtn.innerText()).trim(), "→ AI chat");

    const lexBtn = popover.locator('button[data-tm-pop-action="lexical-search"]');
    const semBtn = popover.locator('button[data-tm-pop-action="semantic-search"]');
    await semBtn.click();

    const firstCand = popover.locator(".tm-pop-cand-row").first();
    await firstCand.waitFor({ state: "visible" });
    assertEquals(await semBtn.getAttribute("aria-pressed"), "true");
    assertEquals(await lexBtn.getAttribute("aria-pressed"), "false");

    // Switching back from Semantic to Lexical must clear semantic hits and highlight Lexical.
    await lexBtn.click();
    assertEquals(await lexBtn.getAttribute("aria-pressed"), "true");
    assertEquals(await semBtn.getAttribute("aria-pressed"), "false");
    assertEquals(
      await popover.locator('.tm-pop-cand-row[data-tm-cand-origin="semantic"], .tm-pop-cand-row[data-tm-cand-origin="hybrid"]').count(),
      0,
      "switching back from Semantic to Lexical must not keep showing semantic/hybrid rows",
    );

    // Switching back to Semantic reuses cached hits and ranks $.overtryck_mmhg #1.
    await semBtn.click();
    await firstCand.waitFor({ state: "visible" });
    // Verify popover is viewport-free (mounted on document.body, fixed, resizable) and shows percentage wording (no raw 'cos ').
    const popMeta = await popover.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        inBody: el.parentElement === document.body,
        position: cs.position,
        resize: cs.resize,
        text: el.textContent ?? "",
      };
    });
    assertEquals(popMeta.inBody, true, "inline popover must be mounted on document.body (not clipped by treemap host)");
    assertEquals(popMeta.position, "fixed", "inline popover must use position: fixed for full viewport freedom");
    assertEquals(popMeta.resize, "both", "inline popover must be resizable");
    assert(!popMeta.text.includes("cos "), `candidate list must present percentages instead of raw cos: ${popMeta.text}`);

    const candPath = await firstCand.getAttribute("data-tm-cand-path");
    assertEquals(
      candPath,
      "$.overtryck_mmhg",
      "Semantic candidate ranking should rank Swedish $.overtryck_mmhg #1 for English Systolic",
    );
    const originBadge = await firstCand.locator(".tm-pop-cand-origin").innerText();
    assert(
      originBadge.includes("🧠"),
      `expected semantic/hybrid origin badge on top candidate, got "${originBadge}"`,
    );

    await firstCand.click();
    await popover.waitFor({ state: "hidden" });

    const boundJson = await page.evaluate(() => {
      const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
        .intehrgratorTestApi;
      return api.getBlocklyStateJson();
    });
    assert(
      boundJson.includes("overtryck_mmhg"),
      "Clicking semantic candidate must bind $.overtryck_mmhg in canonical Blockly JSON",
    );

    // 3. Source Schema pane find bar: toggle 🧠 Semantic and search English "weight"
    //    to jump straight to Swedish $.kroppsvikt.
    await page.locator('button[data-pane-find="source-schema"]').click();
    const schemaFind = page.locator('.pane-find-panel[data-pane-find="source-schema"]');
    await schemaFind.waitFor({ state: "visible" });
    await schemaFind.locator('input[data-find-option="semantic"]').check();
    await schemaFind.locator(".pane-find-input").fill("weight");

    await page.waitForFunction(() => {
      const row = document.querySelector("#schema-tree .pane-find-row-current");
      return row?.getAttribute("data-path") === "$.kroppsvikt";
    }, { timeout: 10_000 });

    const srcCountText = await schemaFind.locator(".pane-find-count").innerText();
    assert(
      srcCountText.includes("🧠") && srcCountText.includes("%"),
      `expected semantic match score in Source Schema pane find count, got "${srcCountText}"`,
    );
    await schemaFind.locator(".pane-find-input").press("Escape");

    // 4. Target Schema pane find bar: toggle 🧠 Semantic and search Swedish "kommentar"
    //    to jump straight to English Comment row.
    await page.locator('button[data-pane-find="target-schema"]').click();
    const targetFind = page.locator('.pane-find-panel[data-pane-find="target-schema"]');
    await targetFind.waitFor({ state: "visible" });
    await targetFind.locator('input[data-find-option="semantic"]').check();
    await targetFind.locator(".pane-find-input").fill("kommentar");

    await page.waitForFunction(() => {
      const cnt = document.querySelector('.pane-find-panel[data-pane-find="target-schema"] .pane-find-count')?.textContent ?? "";
      return cnt.includes("🧠") || cnt === "No matches";
    }, undefined, { timeout: 10_000 });

    const tgtCountText = await targetFind.locator(".pane-find-count").innerText();
    const curTargetRow = await page.evaluate(() =>
      document.querySelector("#target-schema-tree .pane-find-row-current")?.textContent ?? null
    );
    assert(
      Boolean(curTargetRow?.includes("Comment")),
      `expected Target Schema current row to include Comment, got row=${JSON.stringify(curTargetRow)} count=${JSON.stringify(tgtCountText)}`,
    );
    assert(
      tgtCountText.includes("🧠") && tgtCountText.includes("%"),
      `expected semantic match score in Target Schema pane find count, got "${tgtCountText}"`,
    );
    await targetFind.locator(".pane-find-input").press("Escape");

    // Loaded indicator and Unload are now active; Preload is disabled while loaded.
    assertEquals(await page.locator("#btn-copy-ai").getAttribute("data-local-model-state"), "loaded");
    await page.click("#btn-copy-ai");
    await page.locator("#btn-preload-local-model").waitFor({ state: "visible" });
    assertEquals(await page.locator("#btn-preload-local-model").isDisabled(), true);
    assertEquals(
      await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
      "loaded",
    );
    assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Loaded");
    await page.locator("#btn-unload-local-model").waitFor({ state: "visible" });
    assertEquals(await page.locator("#btn-unload-local-model").isDisabled(), false);
    await page.click("#btn-unload-local-model");
    await page.waitForFunction(() => {
      const text = document.getElementById("status-main")?.textContent ?? "";
      return text.includes("Local search model unloaded");
    }, undefined, { timeout: 5_000 });
    assertEquals(await page.locator("#btn-copy-ai").getAttribute("data-local-model-state"), "unloaded");
    await page.click("#btn-copy-ai");
    assertEquals(await page.locator("#btn-unload-local-model").isDisabled(), true);
    assertEquals(await page.locator("#btn-preload-local-model").isDisabled(), false);
    assertEquals(
      await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
      "unloaded",
    );
    assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Not loaded");

    // Clicking Preload EmbeddingGemma reloads the local model and updates status + indicator.
    await page.click("#btn-preload-local-model");
    await page.waitForFunction(() => {
      const text = document.getElementById("status-main")?.textContent ?? "";
      return text.includes("Local search model loaded");
    }, undefined, { timeout: 5_000 });
    assertEquals(await page.locator("#btn-copy-ai").getAttribute("data-local-model-state"), "loaded");
    await page.click("#btn-copy-ai");
    assertEquals(await page.locator("#btn-preload-local-model").isDisabled(), true);
    assertEquals(
      await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
      "loaded",
    );
    assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Loaded");
    assertEquals(await page.locator("#btn-unload-local-model").isDisabled(), false);
    await page.keyboard.press("Escape");
    await page.locator("#menu-copy-ai").waitFor({ state: "hidden" });

    // 5. Inline DV_TEXT ▾ / DV_CODED_TEXT ▾ switcher on a DV_TEXT leaf ("Comment") in Treemap popover.
    await page.fill("#treemap-search", "");
    await page.click('#treemap-search-mode .tm-search-mode-btn[data-tm-search-mode="lexical"]');
    // Let the Treemap settle in plain lexical mode (empty query) before clicking a tile.
    await page.waitForFunction(() => {
      const lex = document.querySelector('#treemap-search-mode [data-tm-search-mode="lexical"]');
      const q = (document.getElementById("treemap-search") as HTMLInputElement | null)?.value ?? "";
      return lex?.getAttribute("aria-pressed") === "true" && q === "";
    });
    const commentTile = page.locator('#treemap-host .tm-tile--leaf[aria-label*="Comment"]').first();
    await commentTile.waitFor({ state: "visible" });
    await openLeafPopoverWithRmSwitch(page, commentTile, "Comment");
    const rmSelect = popover.locator('select[data-tm-pop-rm-switch="1"]');
    assertEquals(await rmSelect.inputValue(), "DV_TEXT");
    await rmSelect.selectOption("DV_CODED_TEXT");
    await popover.locator('input[name="codeSourcePath"]').waitFor({ state: "visible" });
    await popover.locator('input[name="sourcePath"]').fill("$.kommentar");
    await popover.locator('input[name="codeSourcePath"]').fill("$.code");
    await popover.locator('input[name="terminologySourcePath"]').fill("ICD-10");
    await popover.locator('button[type="submit"]').click();
    await popover.waitFor({ state: "hidden" });

    // Re-opening Comment now shows DV_CODED_TEXT (Bug B fix) and preserves dynamic code fields.
    await openLeafPopoverWithRmSwitch(page, commentTile, "Comment");
    assertEquals(await popover.locator('select[data-tm-pop-rm-switch="1"]').inputValue(), "DV_CODED_TEXT");
    assertEquals(await popover.locator('input[name="codeSourcePath"]').inputValue(), "$.code");
    await popover.locator(".tm-pop-close").click();

    // 6. Treemap right-click context menu: verify Blockly-parity actions & Delete block.
    const commentId = await commentTile.getAttribute("data-block-id");
    assert(commentId, "Comment tile must carry data-block-id");
    await commentTile.click({ button: "right" });
    const ctxMenu = page.locator(".tm-context-menu");
    await ctxMenu.waitFor({ state: "visible" });
    assert(await ctxMenu.locator('[data-tm-ctx-action="open-scoped-blockly"]').isVisible());
    assert(await ctxMenu.locator('[data-tm-ctx-action="duplicate-block"]').isVisible());
    assert(await ctxMenu.locator('[data-tm-ctx-action="delete-block"]').isVisible());
    await ctxMenu.locator('[data-tm-ctx-action="delete-block"]').click();
    await ctxMenu.waitFor({ state: "hidden" });
    assertEquals(
      await page.locator(`#treemap-host .tm-tile[data-block-id="${commentId}"]`).count(),
      0,
      "Delete block from Treemap context menu must remove the tile",
    );

    // 7. Empty generic container tile (e.g. protocol / state): not squished, and clicking it
    //    jumps to Scoped Blockly with the corresponding block selected!
    const emptyTile = page.locator("#treemap-host .tm-tile--empty-container").first();
    if (await emptyTile.count() > 0) {
      const box = await emptyTile.boundingBox();
      const emptyBlockId = await emptyTile.getAttribute("data-block-id");
      assert(box && box.width >= 72, `empty container tile should have generous width, got ${box?.width}`);
      await emptyTile.click();
      await page.waitForFunction(() => {
        const api = (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi })
          .intehrgratorTestApi;
        return api.getEditorMode() === "scoped-blockly";
      }, undefined, { timeout: 8_000 });
      const selectedAfterJump = await page.evaluate(() => {
        const api = (globalThis as unknown as {
          intehrgratorTestApi: IntehrgratorTestApi & { getSnapshot(): { selectedBlockId: string | null } };
        }).intehrgratorTestApi;
        return api.getSnapshot().selectedBlockId;
      });
      assertEquals(
        selectedAfterJump,
        emptyBlockId,
        "clicking an empty container tile in Treemap must select that block in Scoped Blockly",
      );
    }
  } finally {
    await browser.close();
  }
});

Deno.test({
  name: "UI: AI menu surfaces EmbeddingGemma preload failure cleanly and allows retry",
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const browser = await chromium.launch({
      headless: true,
      args: ["--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage();
      await page.goto(`${baseUrl}/?testMode=1`, { waitUntil: "domcontentloaded" });
      await waitForTestApi(page);

      const errorMsg = "Simulated worker WASM init failure (blob invalid URL)";
      await page.evaluate((msg) => {
        const listeners = new Set<(loaded: boolean) => void>();
        const api = globalThis as unknown as {
          __intehrgratorSetSemanticProvider?: (provider: {
            modelId: string;
            dims: number;
            isLoaded: () => boolean;
            onStateChange: (fn: (loaded: boolean) => void) => () => void;
            preload: (
              onProgress?: (p: {
                phase: string;
                progressPct: number;
                message: string;
              }) => void,
            ) => Promise<void>;
            embed: (texts: string[]) => Promise<Float32Array[]>;
            unload: () => void;
          }) => void;
        };
        api.__intehrgratorSetSemanticProvider?.({
          modelId: "test/failing-embeddinggemma",
          dims: 4,
          isLoaded: () => false,
          onStateChange: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          async preload(onProgress) {
            onProgress?.({
              phase: "loading_model",
              progressPct: 20,
              message: "Using cached model files (loading runtime)…",
            });
            await new Promise((r) => setTimeout(r, 20));
            throw new Error(msg);
          },
          embed: () => Promise.reject(new Error(msg)),
          unload: () => {},
        });
      }, errorMsg);

      await page.click("#btn-copy-ai");
      await page.locator("#btn-preload-local-model").waitFor({ state: "visible", timeout: 5_000 });
      await page.click("#btn-preload-local-model");

      await page.waitForFunction(
        () =>
          document.querySelector("#btn-copy-ai")?.getAttribute("data-local-model-state") === "error",
        undefined,
        { timeout: 10_000 },
      );

      assertEquals(await page.locator("#status-main").isVisible(), true);
      const statusMainText = await page.locator("#status-main").innerText();
      assert(
        statusMainText.includes(errorMsg),
        `expected #status-main to include "${errorMsg}", got "${statusMainText}"`,
      );

      if (await page.locator("#menu-copy-ai").isHidden()) {
        await page.click("#btn-copy-ai");
        await page.locator("#menu-copy-ai").waitFor({ state: "visible", timeout: 5_000 });
      }
      assertEquals(
        await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
        "error",
      );
      assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Failed");
      assertEquals(await page.locator("#ai-local-model-error").isVisible(), true);
      const inlineErrText = await page.locator("#ai-local-model-error").innerText();
      assert(
        inlineErrText.includes(errorMsg),
        `expected #ai-local-model-error to include "${errorMsg}", got "${inlineErrText}"`,
      );
      assertEquals(await page.locator("#btn-preload-local-model").isDisabled(), false);

      // Swap in a healthy mock provider and retry from the AI menu.
      await page.evaluate(() => {
        let loaded = false;
        const listeners = new Set<(loaded: boolean) => void>();
        const api = globalThis as unknown as {
          __intehrgratorSetSemanticProvider?: (provider: {
            modelId: string;
            dims: number;
            isLoaded: () => boolean;
            onStateChange: (fn: (loaded: boolean) => void) => () => void;
            preload: (
              onProgress?: (p: {
                phase: string;
                progressPct: number;
                message: string;
              }) => void,
            ) => Promise<void>;
            embed: (texts: string[]) => Promise<Float32Array[]>;
            unload: () => void;
          }) => void;
        };
        api.__intehrgratorSetSemanticProvider?.({
          modelId: "test/working-embeddinggemma",
          dims: 4,
          isLoaded: () => loaded,
          onStateChange: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          async preload(onProgress) {
            onProgress?.({ phase: "loading_model", progressPct: 65, message: "Initializing…" });
            await new Promise((r) => setTimeout(r, 20));
            loaded = true;
            for (const fn of listeners) fn(true);
            onProgress?.({ phase: "done", progressPct: 100, message: "Loaded" });
          },
          embed: (texts) => Promise.resolve(texts.map(() => Float32Array.from([1, 0, 0, 0]))),
          unload: () => {
            loaded = false;
            for (const fn of listeners) fn(false);
          },
        });
      });

      if (await page.locator("#menu-copy-ai").isHidden()) {
        await page.click("#btn-copy-ai");
        await page.locator("#menu-copy-ai").waitFor({ state: "visible", timeout: 5_000 });
      }
      await page.click("#btn-preload-local-model");

      await page.waitForFunction(
        () =>
          document.querySelector("#btn-copy-ai")?.getAttribute("data-local-model-state") === "loaded",
        undefined,
        { timeout: 10_000 },
      );

      if (await page.locator("#menu-copy-ai").isHidden()) {
        await page.click("#btn-copy-ai");
        await page.locator("#menu-copy-ai").waitFor({ state: "visible", timeout: 5_000 });
      }
      assertEquals(
        await page.locator("#ai-local-model-indicator").getAttribute("data-model-state"),
        "loaded",
      );
      assertEquals((await page.locator("#ai-local-model-status-text").innerText()).trim(), "Loaded");
      assertEquals(await page.locator("#ai-local-model-error").isVisible(), false);
    } finally {
      await browser.close();
    }
  },
});

/**
 * Click a Treemap leaf and wait until the inline popover is open *for that leaf*
 * with its DV_TEXT/DV_CODED_TEXT switch rendered. On failure, report what the
 * popover showed instead (title + RM meta) so CI logs explain the cause; run
 * 50341688266 only said the switch never became visible.
 */
async function openLeafPopoverWithRmSwitch(page: Page, tile: Locator, title: string): Promise<void> {
  await tile.click();
  try {
    await page.waitForFunction((expected) => {
      const pop = document.querySelector<HTMLElement>(".tm-inline-popover");
      if (!pop || pop.hidden) return false;
      const t = pop.querySelector(".tm-pop-title")?.textContent?.trim();
      const sel = pop.querySelector<HTMLSelectElement>('select[data-tm-pop-rm-switch="1"]');
      return t === expected && Boolean(sel && sel.offsetParent !== null);
    }, title, { timeout: 10_000 });
  } catch {
    const state = await page.evaluate(() => {
      const pop = document.querySelector<HTMLElement>(".tm-inline-popover");
      return JSON.stringify({
        hidden: pop?.hidden,
        title: pop?.querySelector(".tm-pop-title")?.textContent,
        meta: pop?.querySelector(".tm-pop-meta")?.textContent,
      });
    });
    throw new Error("inline popover for " + JSON.stringify(title) + " with RM switch did not open; popover state " + state);
  }
}
