# Treemap Mode Analysis: Manual & AI-Assisted Mapping for Medical Informaticians

This analysis examines intEHRgrator's **Treemap Mode + Scoped Blockly** architecture across source code ([`src/treemap/`](../../src/treemap/mod.ts), [`src/core/slice_engine.ts`](../../src/core/slice_engine.ts), [`src/core/json_patch_helpers.ts`](../../src/core/json_patch_helpers.ts), [`web/main.ts`](../../web/main.ts)) and live headless-browser probes against real clinical fixtures (**MHV1 Prenatal Visit**, 1,296 blocks / 308 elements / 13 AI reviews; and **TakeCare Chemotherapy Symptoms XML**).

---

## 1. Executive Verdict

**Is the core concept right?** **Yes — decisively.** Mounting a 1,200+ block openEHR operational template into a single Blockly `WorkspaceSvg` freezes the browser for 30+ seconds. Keeping **canonical Blockly JSON** as the single source of truth, rendering a fast DOM cascaded treemap (`0` mounted SVG blocks), and mounting only a **30–70 block adaptive slice** into **Scoped Blockly** on demand is architecturally sound and solves a real clinical-scale wall.

**Is it currently both efficient and understandable to a medical informatician?** **Not yet.** Today, Treemap Mode suffers from three concrete problems that make it harder to trust and slower to use than it should be:

1. **Inverted visual signal-to-noise:** On a valid, mapped MHV1 composition that passes strict openEHR validation, **80 of 100 tiles flash amber `⚠ Mandatory missing`** (because mandatory fields inside *unmapped optional* clinical sections propagate upward), while aggressive chrome and underestimated text widths truncate short clinical names down to `1 ▲ T...`, `2 ▲ Stat...`, and `1 ▲ Me...`.
2. **Broken core workflows in Treemap Mode (empirically verified):**
   - **Click-to-Map** does not work when a Treemap leaf or inline popover is open.
   - **Undo / Redo** (`#btn-undo`, `Ctrl+Z`) stays **disabled** after Treemap inline edits.
   - **AI Suggestions Import & AI Chat** do not sync model updates into `canonicalBlocklyState` in Treemap Mode (`hasProbeInCanonical: false` on live MHV1; note that [#390](https://github.com/regionstockholm/intehrgrator/issues/390) guarded `persistBlocklyCanvas` from overwriting with an empty canvas, but `syncBlocklyWorkspace` still applies model expressions onto the unmounted `workspace` instead of `canonicalBlocklyState`).
   - **54% of AI reviews on MHV1 (7 of 13)** live on non-`ELEMENT` RM attributes (`COMPOSITION.composer`, `POINT_EVENT.time`, `EVENT_CONTEXT.*`) and are **completely invisible** in the Treemap.
3. **Redundant UI instead of simplification:** The center pane displays **four stacked control/header bars** leaving only ~365 px of canvas height, shows **three parallel views of the same target tree** at once (Treemap + full Mapping Spec + Target schema), and embeds a 4-tab mini-IDE popover that duplicates existing workbench capabilities poorly.

> [!TIP]
> **Guiding principle for improvements:** Do *less* inside Treemap Mode. Make Treemap a **calm, scannable clinical map** for navigation, honest status triage, 2-click Click-to-Map, and **section-scoped AI prompting** — and remove redundant buttons, numbers, and mini-forms rather than piling on features.

---

## 2. Visual Walkthrough of Treemap Mode

### Overview Layouts (`Columns` vs. `Pack`) and Non-openEHR Targets

**MHV1 in default Columns layout:** 100 tiles rendered with 0 Blockly SVG blocks mounted, but 80/100 tiles show amber mandatory-missing warnings and horizontal scrolling spans 2,686 px inside an 812 px viewport.

![MHV1 in default Columns layout](treemap-analysis-assets/01_mhv1_treemap_columns.png)

**MHV1 in Pack layout with sibling order badge hovered:** dashed arrows connect `1 → 2 → 3 → 4`, while skyline packing leaves dead gray gaps under Section 1.

![MHV1 in Pack layout with sibling order badge hovered](treemap-analysis-assets/02_mhv1_treemap_pack_order.png)

**TakeCare ProfdocHISMessage XML in Treemap Mode:** mostly mapped green leaves look much cleaner, though repeating `TextKeyWord` TermId discriminators get truncated to `TextKeyWord · 16...`.

![TakeCare ProfdocHISMessage XML in Treemap Mode](treemap-analysis-assets/07_takecare_xml_treemap.png)

### Drilling In, Inline Popover, AI Filtering & Scoped Blockly

**MHV1 filtered by `✦ AI Draft`:** collapses 1,296 blocks to 4 clinical sections, but 3 of the 4 sections remain collapsed blobs hiding their drafts behind blind `✓ AI` bulk-accept buttons.

![MHV1 filtered by AI Draft](treemap-analysis-assets/03_mhv1_ai_draft_filter.png)

**Inline Editor Popover opened on Weight (`DV_QUANTITY`):** covers the entire 365 px treemap viewport, displays an empty `Source` input despite an active binding, and has no `units` field.

![Inline Editor Popover opened on Weight](treemap-analysis-assets/04_mhv1_ai_inline_popover.png)

**Zoomed into Lifestyle risk factors:** shows all 5 clinical entries at a glance, but short names truncate to `T...`, `Stat...`, `Ro...` and `Blockly ↗` repeats 17 times.

![Zoomed into Lifestyle risk factors](treemap-analysis-assets/05_mhv1_zoomed_lifestyle.png)

**Scoped Blockly opened on Tobacco smoking summary:** mounts only 31 of 1,296 blocks instantaneously with breadcrumb back to Treemap.

![Scoped Blockly opened on Tobacco smoking summary](treemap-analysis-assets/06_mhv1_scoped_blockly.png)

---

## 3. Understandability for a Medical Informatician

### What Works Well
- **Instant orientation on giant templates:** Zero SVG mount on load; clicking `Blockly ↗` on `Tobacco smoking summary` mounts just **31 blocks** instead of 1,296 ([`computeAdaptiveSliceTarget`](../../src/core/slice_engine.ts#L950-L1024)).
- **Clinical grammar over RM plumbing:** Flattening `HISTORY`, `POINT_EVENT`, and `ITEM_TREE` in [`TRANSPARENT_WRAPPERS`](../../src/treemap/hierarchy.ts#L60-L72) keeps the visible hierarchy aligned with how informaticians think (`SECTION → ENTRY → CLUSTER → ELEMENT`), and TermViz RM accent colors distinguish `OBSERVATION`, `EVALUATION`, `CLUSTER`, etc.
- **Cross-format reach:** Works across openEHR OPT/WT, JSON Schema, and XSD targets (e.g., TakeCare `TextKeyWord` discriminator labels in [`schemaDiscriminatorSuffix`](../../src/core/slice_engine.ts#L498-L510)).

### Where Understandability Breaks Down

| Issue | Visual / Empirical Evidence | Root Cause in Code |
|---|---|---|
| **1. "Wall of Fake Mandatory Warnings"** | On valid, mapped MHV1: **80/100 tiles** show `⚠ Mandatory missing` and **0 tiles** show green `✓ Mapped`. All **266/266** mandatory `ELEMENT`s sit inside *optional* `SECTION`/`ENTRY` ancestors. | [`rollup()`](../../src/core/slice_engine.ts#L900-L928) treats any `mandatoryMissingLeaves > 0` inside an unmapped optional container as `mandatory-missing` all the way to the root. |
| **2. Severe Label Truncation** | `1 ▲ T...`, `2 ▲ Stat...`, `3 ▲ Ro...`; `1 ▲ Me...`, `2 ▲ Estimate...`; `TextKeyWord · 16...`. | [`estimateTextWidth`](../../src/treemap/hierarchy.ts#L402-L417) underestimates padding/border/icon widths, AND every nested header packs 6 controls (`#`, glyph, title, `n/m`, `✓ AI`, `Blockly ↗`, `−`) into 19 px height. |
| **3. Sibling Order Clutter (`1, 2, 3…`)** | Every openEHR section, entry, cluster, and leaf starts with a number (`1 ▲ Descript...`) plus a toolbar legend `1→N output order`. | Rendered unconditionally whenever `siblingCount > 1` in [`renderer.ts`](../../src/treemap/renderer.ts#L291-L344). Helpful for XSD `<xs:sequence>`, mostly visual noise in openEHR `ITEM_TREE`s. |
| **4. Invisible Guards, Loops & Context** | MHV1's `INCLUDE_WHEN` guards on Weight, LMP, EDD, and Snus are completely invisible; `EVENT_CONTEXT` lands as column #12 off-screen right; `DEFAULT CONTEXT MAP` and `TEXT_CODE` helpers are absent. | `INCLUDE_WHEN` and `FOR_EACH_LIST` are silently stripped in [`TRANSPARENT_WRAPPERS`](../../src/treemap/hierarchy.ts#L69-L70); [`indexDocument`](../../src/core/slice_engine.ts#L700-L936) walks `COMPOSITION.inputs` in serialized key order (`ATTR_content` before `ATTR_context`) and skips non-`ELEMENT` RM attributes. |
| **5. Three Parallel Target Trees & Tight Viewport** | Out of 900 px height, Treemap gets **365 px (40%)** due to 4 stacked top bars + bottom Mapping Spec, while Target Schema sits open on the right. | Full Mapping Spec (`1,296` rows) and full Target Schema (`2,340` rows) remain mounted alongside Treemap. |
| **6. No Localization** | All Treemap chrome (`Treemap Overview`, `Mandatory Missing`, `Columns`, `Pack`, popover labels) is hardcoded English, even when UI language is Swedish (`sv`). | Zero keys in [`src/ui/chrome_en.ts`](../../src/ui/chrome_en.ts) or the other 5 locales. |

---

## 4. Manual Mapping Analysis

Running live probes against MHV1 in Chromium surfaced **six real manual-mapping friction points**:

1. **Click-to-Map is disconnected (Verified):**
   - Clicking a row in the Example Instance tree while a Treemap inline popover is open does nothing (`before: ""`, `after: ""`). [`handleSourceSelection`](../../web/main.ts#L1697-L1718) only talks to Blockly's `listeningSourceBlockId` / `controller.bindFromNode`, never to Treemap's selected tile or open popover.
2. **Undo / Redo is disabled after Treemap edits (Verified):**
   - Applying an edit via the inline popover leaves `#btn-undo` and `#btn-redo` disabled (`undoDisabled: true`). [`refreshUndoButtons`](../../web/main.ts#L2674-L2686) and `#btn-undo` (`workspace.undo(false)`) inspect Blockly's `WorkspaceSvg` undo stack, which is **empty** in Treemap Mode.
3. **Inline Popover fails to display existing `DV_*` bindings & lacks units/value-set hints:**
   - `Weight` (`DV_QUANTITY`) is mapped to `magnitude=$["generic-obstetrix-..."]`, yet the popover's `Source` field is **blank** because [`inline_popover.ts`](../../src/treemap/inline_popover.ts#L223-L225) checks `datum.mappingSummary.startsWith("$") || startsWith("/")` — failing whenever `analyzeValueSubtree` prefixes `magnitude=`, `numerator=`, etc.
   - `DV_QUANTITY` has no `units` input; `Terminology` hardcodes `"SNOMED-CT"` free-text inputs while ignoring intEHRgrator's existing **Value-set hints** (`Hints 💡 121` in [`src/core/hints/value_set_hint.ts`](../../src/core/hints/value_set_hint.ts)) and built-in `term_pick` catalog.
4. **Bottom Mapping Spec bulk actions silently fail & don't follow zoom:**
   - Clicking **Mark warned optional** / **Delete marked** in Mapping Spec runs [`specRowBlockIdsEligibleForBulkMark(workspace, ...)`](../../web/main.ts#L475-L482) against the empty `workspace` (silent no-op), and warning triangles disappear from Mapping Spec in Treemap Mode.
   - Zooming into a section or opening Scoped Blockly leaves Mapping Spec stuck at line 1 (`DEFAULT CONTEXT MAP`).
5. **Sparse Mode ghost tiles lead to a dead-end:**
   - [`onGhostClick`](../../web/main.ts#L2414-L2418) tells the user to *"pull it from the Target schema tab to add it"* — onto a Blockly canvas that is hidden (`#treemap-host` accepts no drops).
6. **Main-thread layout freeze on huge templates:**
   - Even with `0` Blockly SVG blocks mounted, loading MHV1 with its Web Template + Source Schema + Mapping blocked the browser main thread for **12.5 s** after JS execution because the workbench eagerly renders all **2,340 Target Schema DOM nodes** and **1,296 Mapping Spec CodeMirror widgets** upfront.

---

## 5. AI-Assisted Mapping Analysis

### Critical Bugs & Safety Gaps

> [!CAUTION]
> **1. AI Suggestions Import & AI Chat do NOT sync model updates into `canonicalBlocklyState` in Treemap Mode (Verified on live MHV1).**
> - Running **Import AI suggestions** while in Treemap Mode on MHV1 reported `"Imported: 1 mapping applied"` — yet **`hasProbeInCanonical: false`** and Treemap stayed unchanged.
> - **Why:** `WorkbenchService` wraps the browser controller with `liveCanvas = true`, so [`syncBlocklyFromModel()`](../../src/workbench/service.ts#L1140-L1146) returns early expecting `syncBlocklyWorkspace()` ([`web/main.ts`](../../web/main.ts#L3480-L3493)) to apply model expressions to `workspace`. In Treemap Mode, `workspace` is empty (`#390` guarded `persistBlocklyCanvas` from overwriting with an empty canvas, but `syncBlocklyWorkspace` still tries to apply expressions onto the unmounted `workspace`).

> [!WARNING]
> **2. Clinical safety blind spot: 7 of 13 MHV1 AI review items (54%) are invisible in Treemap.**
> Inspecting all 13 `aiReview` markers in [`MHV1/mapping/mapping.blockly.json`](../../test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json) shows that **7 live on RM attributes**, not `ELEMENT`s:
> - `COMPOSITION.category` (*"template's fixed local code is not the clinical category"*)
> - `COMPOSITION.composer` (**70% confidence** — *"identifier type 'local' is a guess"*)
> - `POINT_EVENT.time` (**65% confidence** — *"No weight timestamp; reuses context/start_time"*)
> - `HISTORY.origin` (**65% confidence**)
> - `EVENT_CONTEXT.setting`, `EVENT_CONTEXT.start_time`, `EVENT_CONTEXT.health_care_facility`
>
> Because [`indexDocument`](../../src/core/slice_engine.ts#L768-L778) only creates leaves for `element` blocks, an informatician triaging the `✦ AI Draft` filter sees only 6 clinical leaves and silently misses 7 low-confidence timestamp/provenance assumptions.

3. **Unsafe blind bulk-accept (`✓ AI`) on collapsed containers:**
   - Clicking `✓ AI` on `2 Current ...` approves drafts inside collapsed blobs (`Estimated date of delivery`, 60% confidence) that the user never inspected, with **no Reject button** on container headers and **no Undo**.
4. **Disconnected from ADR 0014 attribution, Context Chips, and Leases:**
   - **Right-click → Add to AI chat** is missing on Treemap tiles (`ctxMenuVisible: false`; [`installAddToAiChatMenus`](../../web/main.ts#L5527-L5588) only attaches to Blockly and the 3 tree panes).
   - **AI author markers (`aiAuthor`)** are ignored by [`indexDocument`](../../src/core/slice_engine.ts#L233-L253) (only `aiReview` is read).
   - **MCP Slot Leases** ([`showLeases`](../../web/main.ts#L2705-L2708)) render only on Blockly SVG, not on Treemap tiles.
   - **Output Validation errors** (`validationErrorIds`) are supported by `indexDocument()`'s 2nd parameter, yet every call site in [`web/main.ts`](../../web/main.ts#L1809) omits it — so `validation-error` red borders never light up in the live UI.

### The Untapped AI Superpower of Treemap Mode
Treemap Mode is **uniquely suited to AI-assisted mapping** of huge clinical templates once wired into existing AI Chat & Context Chip seams:
- Asking an LLM to map a 308-element template like MHV1 in one shot burns massive tokens and hallucinates paths.
- Letting the medical informatician **select/right-click a clinical section** (`Lifestyle risk factors`, 22 leaves) in the Treemap and send it to AI Chat as a **Context Chip** scopes the LLM to one coherent clinical topic → higher mapping accuracy, 10× fewer tokens, and immediate visual verification on the Treemap tiles as the AI streams `map_slot` calls.

---

## 6. Phased Improvement Roadmap (Simplification-First, Zero Bloat)

Every recommendation below **reduces UI clutter, deletes redundant code, or reuses an existing seam** instead of inventing parallel machinery.

### Phase A — Simplify & De-clutter First (High UX Impact, Net Code Reduction)

1. **Honest Mandatory Status Rollup (`src/core/slice_engine.ts`):**
   - Track whether each node has an **unbroken mandatory ancestor chain** from the root.
   - An unmapped optional `SECTION`/`ENTRY`/`CLUSTER` (`mandatory === false` and `mappedLeaves === 0 && aiDraftLeaves === 0`) stays calm **`unmapped`**, rather than bubbling locally-mandatory child elements up as `⚠ Mandatory missing`.
   - Only unconditionally mandatory leaves *or* mandatory leaves inside a container that already has ≥ 1 mapped/AI-draft descendant trigger `mandatory-missing` (`⚠`).
2. **Declutter Tile Headers, Fix Label Legibility & Auto-Expand on Filter (`src/treemap/`, `web/styles.css`, `deno.json`):**
   - Reveal `Blockly ↗` and `−` on **hover / focus-within** instead of permanently reserving ~70 px in every nested header (reclaiming room for clinical labels; double-click still opens Scoped Blockly).
   - Hide sibling ordinal numbers (`1, 2, 3…`) by default on openEHR targets where clinical order is secondary (keeping them on order-sensitive XML/JSON Schema targets and hover/order legend only when relevant).
   - Fix [`estimateTextWidth`](../../src/treemap/hierarchy.ts#L402-L417) chrome allowance so short labels (`Type`, `Status`, `Route`, `MsgType`) and discriminated XSD labels (`TextKeyWord · 16183`) don't truncate prematurely.
   - Auto-expand (`maxDepth = 6`) whenever a search query or non-`"all"` status filter (`✦ AI Draft`, `⚠ Mandatory Missing`, `✓ Mapped`) is active so matching leaves are immediately visible instead of hidden inside collapsed blobs.
   - Remove unused `d3-hierarchy` dependency from [`deno.json`](../../deno.json#L51).
3. **Simplify the Inline Popover + Wire 2-Click Click-to-Map + Safe AI Triage (`src/treemap/inline_popover.ts`, `web/main.ts`):**
   - **Wire Click-to-Map directly to Treemap leaves:** clicking a leaf opens the lean inline card and listens for Source Pane clicks — clicking any Source Schema or Example Instance node binds that path immediately.
   - **Fix existing binding display:** extract the real source/literal expression (and `DV_QUANTITY` `units`) directly from canonical Blockly JSON rather than fragile `mappingSummary.startsWith("$")`.
   - **Replace the 4-tab mini-IDE (`Source | Literal | Terminology | Expression`) with a single lean, datatype-aware card:**
     - Source path (with Click-to-Map + drop + datalist) or Literal constant, plus `units` for `DV_QUANTITY`.
     - Reuse existing **Value-set hints** (`controller.getValueSetHints()`) as 1-click allowed code/unit chips when the slot is constrained (instead of a hardcoded free-text `SNOMED-CT` form).
     - Prominent AI draft bar (`confidence%`, `note`, `✓ Accept`, `✕ Reject`) when present.
     - `Clear` + `Edit in Scoped Blockly →` for complex logic (conditionals, loops, arithmetic, decision tables).
   - **Remove blind bulk `✓ AI` on collapsed containers:** only allow accepting drafts whose tiles are visible/expanded, or require a confirmation showing count + lowest confidence.

### Phase B — Restore Single Write Path, Trust & Safety (Must-Have Fixes)

4. **Unify AI / Model Sync & Attributed Undo Across All Modes (ADR 0014):**
   - Route `syncBlocklyWorkspace` (`slotSignature !== blocklySlotSignature`) through the existing headless [`syncModelToBlocklyState(canonicalBlocklyState, s.model, s.skeleton)`](../../src/workbench/service.ts#L1144) when `editorMode !== "full-blockly"`, updating `canonicalBlocklyState`, `canonicalDocIndex`, Mapping Spec, and Treemap immediately.
   - Wire `#btn-undo` / `#btn-redo` / `Ctrl+Z` in Treemap Mode to the existing attributed history (`chatService().undo()` / `redo()` on web; `/api/v1/undo` on desktop).
5. **Close RM-Attribute, Attribution, Lease & Validation Blind Spots:**
   - Surface non-`ELEMENT` mapped/AI-reviewed RM attributes (`COMPOSITION` header fields, `EVENT_CONTEXT` ordered **first** before `ATTR_content`, and `EVENT.time` / `HISTORY.origin` when carrying AI reviews or warnings) as a compact **Header / Context** tile group — making **13/13** MHV1 AI reviews visible.
   - Pass live **Output validation error slot IDs** into `indexDocument(canonicalBlocklyState, validationErrorIds)` so `validation-error` red borders work in live UI.
   - Read `aiAuthor` alongside `aiReview` in [`indexDocument`](../../src/core/slice_engine.ts#L233-L253) and render active **MCP slot leases** on Treemap tiles.
   - Show subtle `↻` (loop) and `?` (conditional) badges on containers wrapped by `for_each_list` / `include_when` instead of silently hiding them.

### Phase C — High-Leverage Workflow Polish

6. **Right-Click → "Add to AI chat" on Treemap Tiles (Section-Scoped AI Mapping):**
   - Extend [`installAddToAiChatMenus`](../../web/main.ts#L5527-L5588) to `#treemap-host .tm-tile` (reusing the exact same context menu and [`ContextChip`](../../src/core/ai/chat_context.ts#L10-L34) model) so informaticians can scope AI mapping one clinical section at a time.
7. **Scope Mapping Spec to Active Zoom/Slice, Lazy Target Schema, Sparse 1-Click Add & i18n:**
   - When zoomed into a Treemap container or editing a Scoped Blockly slice, project only that subtree (with a *"Show full spec"* toggle) in Mapping Spec, and lazy-expand Target Schema sections beyond depth 1 — eliminating the 12.5 s layout freeze and keeping panes synchronized.
   - In **Sparse Mode**, let clicking a ghost tile directly instantiate that single optional path into `canonicalBlocklyState` (with Undo) instead of telling the user to drag onto a hidden canvas.
   - Localize Treemap UI strings across `chrome_{en,sv,de,es,ca,fr}.ts`.

---

## Summary Priority Matrix

| Phase | Priority | Change | Net Complexity | Impact for Medical Informatician |
|---|---|---|---|---|
| **B** | **P0** | Fix AI Chat / Import Suggestions sync & Undo/Redo in Treemap Mode | **Simplifies** (reuses `syncModelToBlocklyState` & ADR 0014 history) | Makes AI-assisted + manual mapping safe & trustworthy |
| **A** | **P0** | Fix mandatory rollup (don't flag unmapped optional subtrees as `⚠ Mandatory missing`) | **~15 LOC** in `slice_engine.ts` | Transforms 80% false amber noise into a clear, readable map |
| **B** | **P0** | Surface RM-attribute AI reviews (`EVENT_CONTEXT`, `composer`, `EVENT.time`) + validation errors | **Small** in `slice_engine.ts` | Closes 54% AI-review clinical safety blind spot |
| **A** | **P1** | Hover-only `Blockly ↗`/`−`, hide openEHR ordinal numbers, fix label width & auto-expand on filter | **Deletes chrome** | Eliminates `T...`/`Stat...` truncation; dramatically calmer UI |
| **A** | **P1** | Replace 4-tab popover with 2-click **Click-to-Map** + single lean card reusing Value-set hints | **Deletes ~200 LOC** | Restores core Click-to-Map speed without a duplicate mini-IDE |
| **C** | **P1** | Right-click Treemap tile → **Add to AI chat** (section-scoped AI mapping) | **~25 LOC** reusing existing menu | Turns Treemap into the best AI scoping tool for huge templates |
| **C** | **P2** | Scope Mapping Spec to active zoom/slice + lazy Target Schema + i18n + Sparse 1-click add | **Moderate** | Eliminates 12.5 s load freeze; aligns all panes to current clinical focus |
