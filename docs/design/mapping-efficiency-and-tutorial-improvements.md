# Mapping efficiency, usability and tutorial improvements

**Status:** Proposed · **Baseline:** `main` at `d920f37` (v0.14.0 + Unreleased) · **Date:** 2026-12-30

This document collects usability and efficiency improvements for the intEHRgrator workbench. It focuses on the **medical informatician who maps many fields** (tens to hundreds per template), on **AI-first users in VS Code and Antigravity** who let an agent do the first pass and then review it ([§4.8](#48-ai-first-workflow-in-vs-code-and-antigravity)), and on the user tutorial. Terms follow [CONTEXT.md](../../CONTEXT.md).

It builds on, and does not repeat, earlier work:

- [plan-to-improve-usability-for-large-target-templates.md](../prd/plan-to-improve-usability-for-large-target-templates.md)
- [treemap_mode_analysis.md](treemap_mode_analysis.md)
- [karda-admin-mapping-benchmark.md](karda-admin-mapping-benchmark.md)
- [constants-and-runtime-context-redesign.md](constants-and-runtime-context-redesign.md)
- [function-test-harnesses.md](../future/function-test-harnesses.md)

Ideas already filed as issues are referenced, not proposed again (see [§9](#9-relation-to-open-issues-and-earlier-designs)).

## Contents

1. [Method](#1-method)
2. [The mapping loop and where time goes](#2-the-mapping-loop-and-where-time-goes)
3. [Top recommendations](#3-top-recommendations)
4. [Workbench findings and proposals](#4-workbench-findings-and-proposals)
5. [Responsiveness on large templates](#5-responsiveness-on-large-templates)
6. [Onboarding and in-app help](#6-onboarding-and-in-app-help)
7. [Tutorial improvements](#7-tutorial-improvements)
8. [Measuring efficiency](#8-measuring-efficiency)
9. [Relation to open issues and earlier designs](#9-relation-to-open-issues-and-earlier-designs)
10. [Phased plan](#10-phased-plan)
11. [Open questions](#11-open-questions)

## 1. Method

Four strands of evidence, all against `d920f37`:

| Strand | What was done |
|--------|---------------|
| **Hands-on walkthrough** | Dev server (`deno task dev`), Chromium at **1280×712**, which is the *laptop* screen class (user group 2 below). Tasks: first view; load *Dummy vitals (JSON Schema → openEHR Template) — unmapped*; click-to-map 3–4 fields on the canvas and in the Mapping Spec; read Conversion Test Run(s); large sets (*Obstetric MHV1 … — unmapped*, *Medication order data … Karda … — unmapped*) in Treemap Overview and Scoped Blockly; Help, Settings, ⓘ; Save / Export. |
| **Code audit** | `web/main.ts`, `src/workbench/`, `src/treemap/`, `src/blockly/`, `src/ui/`. Click-to-map, keyboard, navigation, feedback, reuse, render paths. |
| **Tutorial review** | [TUTORIAL.md](../TUTORIAL.md) and all of `docs/tutorial/`, checked against UI strings in `src/ui/chrome_en.ts`, `web/index.html` and `web/main.ts`. |
| **Prior-work survey** | PRDs, design docs, `docs/future/`, ADRs, CHANGELOG and open issues. |

> [!NOTE]
> The walkthrough ran in a sandboxed browser with modest CPU. Some timings (especially the MHV1 Treemap freeze in §5) need confirming on a normal workstation. Findings marked *observed* came from the walkthrough. Findings with a `file:line` reference were checked in code.

### User groups and screen classes

The proposals are prioritised for three user groups. The same three groups are recorded in [UI_ARCHITECTURE.md § Target users and screen classes](../UI_ARCHITECTURE.md#target-users-and-screen-classes).

| Priority | User group | Typical screen | Layout today |
|----------|------------|----------------|--------------|
| **1 (main)** | Informaticians at Karolinska doing day-to-day mapping work | **Large desktop monitors**, often more than one. For example 2560×1440, 3440×1440 ultrawide or 4K with OS scaling. Mouse and keyboard, Windows and Edge. | Three side-by-side panes, with a lot of unused space |
| **2** | The same people, or occasional mappers, on a **laptop** | About 1280–1536 CSS px wide (for example 1920×1080 at 125–150 % scaling). Trackpad or mouse. | Three side-by-side panes, cramped |
| **3 (lowest)** | Someone reviewing or making small edits on an **older iPad or a modern iPad mini** | Under 1100 px wide, touch, often portrait | Panes **stacked in a column** (the `max-width: 1100px` rules in `web/styles.css`) |

**Consequences for this document:**

- **Efficiency proposals target group 1 first.** Keyboard navigation, mapping runs, multi-pane visibility and using the screen width all pay off most on a large monitor with a keyboard.
- **Laptop findings stay in the document.** They are real, but layout fixes that only matter at 1280 px rank below the group 1 layout work.
- **The walkthrough did not cover group 1.** Repeat it at 2560×1440 and 3840×2160 at 150 % before finalising [§4.6](#46-layout-per-user-group).
- **For group 3 the aim is "nothing breaks and review is comfortable"**, not mapping throughput.

### Work modes: hand mapping and AI-first review

Screen class is one axis. How the mapping gets made is another, and it cuts across all three groups.

| Work mode | Who | What the user mostly does | Where |
|-----------|-----|---------------------------|-------|
| **Hand mapping** | Informaticians mapping in the web or desktop app, sometimes with the in-app AI chat | Find slot, bind, check, next ([§2](#2-the-mapping-loop-and-where-time-goes)) | §4.1–§4.7 |
| **AI-first review** | Users in **VS Code or Antigravity** who have plenty of AI credits | Ask the agent for a first pass, **answer the agent's questions** about missing background, then **inspect, refine and validate** the agent's mapping in intEHRgrator | [§4.8](#48-ai-first-workflow-in-vs-code-and-antigravity), tutorial [§7.6](#76-ai-first-path-vs-code-and-antigravity-track-d) |

AI-first users are expected to be mostly group 1 (large screens), with the IDE's agent chat beside the workbench. Most hand-mapping proposals still help them, because refining is hand mapping on a smaller set of slots. The review proposals in §4.8 also help hand mappers who use the in-app AI chat.

## 2. The mapping loop and where time goes

An informatician repeats one loop per field:

```mermaid
flowchart LR
  A["Find target slot"] --> B["Find source field"]
  B --> C["Bind"]
  C --> D["Check result"]
  D --> E["Go to next slot"]
  E --> A
```

The time per field is the sum of these five steps. The workbench is good at **Bind** (one click on a source node). Most of the time goes into **Find target slot**, **Check result** and **Go to next slot**.

**What the walkthrough measured:**

| Editor | Actions per field | What costs the time |
|--------|-------------------|---------------------|
| Total Blockly | **3–5** | Canvas search (Ctrl+F, type, step through matches, Esc), then the source node. The canvas is about 460 px wide at 1280 px, so `magnitude` slots sit under the zoom buttons. |
| Mapping Spec | **2** once the row is on screen | After every bind the spec **scrolls back to the top** (`DEFAULT CONTEXT MAP`). Each next field needs a scroll or a search again. |
| Treemap inline card | **2** (tile, then source node) | The card closes after each apply ([inline_popover.ts:263-276](../../src/treemap/inline_popover.ts)). There is no "next". |

**What is missing in every mode** (checked in code):

- There is **no auto-advance** to the next empty slot. A grep for next/advance/focusNext finds nothing.
- `mapNodeToSlot` clears listening mode ([controller.ts:1403-1404](../../src/workbench/controller.ts)).

So for a 300-leaf template, the bind itself is about 300 clicks, and finding the slots adds 600–1200 more actions.

![Listening mode at 1280×712: magnitude slot clipped under the zoom controls, status bar truncated to “Listenin…”](mapping-efficiency-assets/listening-mode-1280.png)

*Total Blockly in listening mode at 1280×712 (laptop class). The armed Systolic `magnitude` slot is partly hidden under the zoom controls, and the status bar truncates the listening message.*

## 3. Top recommendations

Ordered by expected gain in mapping throughput against effort (S < 1 day, M = days, L = weeks).

| # | Recommendation | Impact | Effort | Section |
|---|----------------|--------|--------|---------|
| 1 | **Mapping run:** after a bind, arm the next unmapped slot (mandatory first) in every mode, keeping scroll and selection | High | S–M | [4.1](#41-the-bind-step) |
| 2 | **Keep your place:** no spec scroll reset, no viewport loss in Scoped Blockly, a sensible first viewport | High | S | [4.3](#43-keeping-your-place) |
| 3 | **Next-unmapped / next-error navigation** (keys, plus a clickable status and progress chip) | High | S | [4.2](#42-finding-the-next-target-slot) |
| 4 | **Render batching and memoized state:** one render per interaction | High | S–M | [5](#5-responsiveness-on-large-templates) |
| 5 | **Errors jump to the slot**, not only to the output line | High | M | [4.4](#44-checking-the-result) |
| 6 | **Ctrl+K "Go to"** over target slots, source fields and commands, in every mode | High | M | [4.2](#42-finding-the-next-target-slot) |
| 7 | **Slot inspector:** candidates, hints and live example values for the selected slot, outside Treemap too | High | M | [4.5](#45-reuse-and-bulk-work) |
| 8 | **Copy / paste mapping** and **"map siblings like this"** | High | M | [4.5](#45-reuse-and-bulk-work) |
| 9 | **Layouts per screen class.** Large screens first: Test Run always visible, Spec beside the canvas, no early truncation, second-monitor pop-outs. Laptops: lower panes and AI chat folded until needed. iPad: stacked sanity. | High (large screens) / Medium (laptop) | M | [4.6](#46-layout-per-user-group) |
| 10 | **Tutorial:** fix stale labels now, then restructure into tracks with exercises built on Example Sets, and publish per version | High (onboarding) | S → M | [7](#7-tutorial-improvements) |
| 11 | **AI-first in VS Code and Antigravity:** the extension serves MCP for the open file project, Create File Project sets up the agent, Antigravity plugin (#403), plus a clearly marked tutorial path with install links | High (IDE users) | S (docs, skill) → M–L | [4.8.3](#483-plugin-readiness-proposals), [7.6](#76-ai-first-path-vs-code-and-antigravity-track-d) |
| 12 | **Review and grilling:** a Questions log kept with the project, review state on every agent write, a Review run (Accept / Reject & Next), sign-off progress | High (IDE users), Medium (in-app AI chat) | M | [4.8.4](#484-grilling-a-questions-channel-that-is-kept), [4.8.5](#485-a-review-centred-workbench) |

## 4. Workbench findings and proposals

### 4.1 The bind step

**Findings**

- **No auto-advance.** See §2.
- **Mapped slots cannot be re-armed by clicking.**
  - [`listeningTargetFromBlock`](../../src/blockly/listening.ts) returns `null` for mapped blocks (listening.ts:62-89).
  - To change a binding you must drag, edit the expression text, or delete the mapping first.
  - Drag-drop *does* overwrite ([main.ts:5843-5847](../../web/main.ts)), so the two gestures behave differently.
- **Double-click trap.**
  - Double-clicking a source row fills the centre search ([main.ts:3823-3838](../../web/main.ts)).
  - A dblclick is preceded by two `click` events. If a slot is armed, the first click **binds it** before the search runs.
- **Esc does not cancel listening mode.** Only a click on empty canvas does ([main.ts:4606-4610](../../web/main.ts)). *Observed:* Esc closes the canvas Find but leaves listening mode active.
- **The status line shows the raw path.**
  - The text is `Listening for source path → ${slotId}` ([controller.ts:1337](../../src/workbench/controller.ts)).
  - The status bar truncates it to "Listenin…" at 1280 px (see screenshot), so the user cannot see what is armed.
- **No keyboard bind.** You cannot focus a source row and press Enter.

**Proposals**

1. **Mapping run (auto-advance)**, controlled by Settings → *Advance after map* (default on, *mandatory first*).
   - After a bind, arm the next unmapped value slot in skeleton order and flash it. In Blockly, pan to it.
   - In the Mapping Spec, scroll to and outline it.
   - In Treemap, reopen the inline card on the next leaf, inside the current zoom and filter.
   - A small banner in the editor header shows "Mapping run · 7 of 23 mandatory · Skip (Tab) · Stop (Esc)".
   - **Skip** leaves the slot empty and moves on.
   - This extends the stepping that #411 proposes for AI drafts to manual binds. Both should share one "next leaf" iterator.
2. **Re-map on click.** Alt+click a mapped slot, or use a context-menu item **Re-map from source…**, to arm it. The next source click replaces the binding as one undo step.
3. **Fix the dblclick trap.** Delay the bind until the dblclick window has passed (about 250 ms), or cancel the bind when a `dblclick` follows. A cheaper alternative: bind only when the click lands on the label text, and search on Alt+click.
4. **Esc cancels listening.** The status line shows the slot **label and breadcrumb** (for example *Blood pressure › Systolic*). Give the listening message its own non-truncating chip near the editor header, not the shared status bar.
5. **Keyboard bind.** Arrow keys move through source tree rows (roving `tabindex`, `role="tree"`/`treeitem`), and Enter binds to the armed slot. This also helps the Windows/Edge keyboard and accessibility target in [UI_ARCHITECTURE.md](../UI_ARCHITECTURE.md).

### 4.2 Finding the next target slot

**Findings**

- **Search differs by mode.**
  - Treemap Overview has a Lex / Sem / Hybrid search with hit stepping.
  - Total and Scoped Blockly have Ctrl+F substring Find ([pane_find.ts](../../src/ui/pane_find.ts)), which highlights but does not filter.
  - Neither is available in the other mode.
- **The Target schema tree cannot be clicked.**
  - `render()` passes `undefined` as `onSelect` ([main.ts:7509-7519](../../web/main.ts)), and the default is a no-op ([target_schema_tree.ts:142](../../src/workbench/target_schema_tree.ts)).
  - It shows no mapped or unmapped state. It is only a drag source.
- **Nothing to step through.**
  - There is no "next unmapped mandatory", "next warning" or "next error" command.
  - The status-bar text "12 unmapped mandatory · 3 value-set hints" is plain text and cannot be clicked ([main.ts:7451-7465](../../web/main.ts)).
- **Overview is limited.**
  - The Blockly zoom is clamped to 0.6–1.8 ([main.ts:1636-1644](../../web/main.ts)).
  - Only Treemap and Scoped modes have a breadcrumb. Total Blockly has none.
- **Source trees are always fully expanded** ([tree_views.ts](../../src/workbench/tree_views.ts)). Example instances with repeating arrays get very long.

**Proposals**

1. **Ctrl+K "Go to".** One fuzzy box (reusing the `hierarchy.ts` and `lexical_match.ts` scoring) that lists:
   - **target slots** by label, path or archetype: go there and arm the slot;
   - **source fields**: bind to the armed slot;
   - **commands**: switch mode, Run Test, filter, Export, open a tutorial page.

   It drives whichever editor mode is active, so all modes share one search.
2. **Navigation keys.** These work in all three modes when focus is not in a text input. Show them in a **`?` shortcut overlay**.
   - `N` / `Shift+N`: next / previous unmapped (mandatory first).
   - `E` / `Shift+E`: next / previous error or warning.
   - `H`: next value-set hint.
3. **Clickable progress chip** in the Mapping Editors header: `⚠ 12 mandatory ▸ · 💡 3 ▸ · ✕ 2 errors ▸`. Each segment steps to the next item. Add a thin bar showing mandatory mapped / total and all leaves mapped / total.
4. **Clickable Target schema tree.**
   - Clicking a node goes to the slot and arms it.
   - Rows show ✓ / ⚠ marks, plus an **Unmapped only** filter.
   - This is the target-side twin of #412 (source coverage).
5. **Collapsible source tree nodes**, with remembered expansion and "show first array item only".
6. **Lower the Blockly minimum zoom** to about 0.25. Add **Zoom to fit** and **Zoom to selection**, and a breadcrumb in Total Blockly.

### 4.3 Keeping your place

**Findings**

- *Observed:* **the Mapping Spec jumps to the top after every bind.** This is the largest single cost on the spec path.
- **Scoped Blockly reloads its slice on every model change** with `workspace.clear()` + `load` ([main.ts:4991-5002](../../web/main.ts)). Each bind loses selection and scroll.
- *Observed:* **a loaded example set opens on the Default context map block**, not on the clinical content, in *Dummy vitals → openEHR*.
- *Observed:* **Undo and Redo jumped the canvas into empty space.** The unmapped count then changed inconsistently (9 → 11 on Undo, 10 on Redo). This needs reproduction.
- **View state is not persisted.** Editor mode, Treemap filter, layout, depth and zoom root, and the last Scoped target are kept only in module variables. They are lost on reload.

**Proposals**

1. **Spec scroll:** keep the scroll anchor (the top visible row id) across re-renders. During a mapping run, scroll to the newly armed row instead.
2. **Scoped Blockly:** patch the changed block in place. As a first step, save and restore scroll, zoom and selection around the reload.
3. **First viewport after load:** centre on the first unmapped mandatory clinical slot (or the first ENTRY), not on the Default context map. Consider starting that block collapsed, as the Get-defaults blocks already do.
4. **Undo / redo:** keep the viewport unless the undone change is off-screen; if it is, pan to the change. Investigate the count drift.
5. **Persist view state per project** in the bundle's UI section: mode, filter, zoom root and scoped target.

### 4.4 Checking the result

**Findings**

- **Validation items link to the output JSON line** (raw code view), not to the slot or block that caused the error ([main.ts:7749-7816](../../web/main.ts)).
- **The error-to-slot mapping already exists.** `currentValidationErrorIds` resolves error paths to Treemap leaves ([main.ts:2584-2597](../../web/main.ts)).
- **The `validation-error` filter is implemented but has no chip.** It is in [hierarchy.ts:24 and :318](../../src/treemap/hierarchy.ts), while index.html lists only All, Mandatory Missing, Unmapped, AI Draft, Mapped and Logic. #410 already asks for an auto-shown "✕ Errors (N)" chip, and only the button is missing.
- **Filter chips show no counts.**
- *Observed:* **Test Run and the status bar disagree.** On `bp-inst.json`, *Template validation* listed only `/context/setting/` while the status bar said 9 unmapped mandatory.
  - The two use different notions of "missing". Users read this as "the mapping is nearly valid".
  - Explain the difference in the panel, or show a "9 mandatory slots unmapped (not in output)" line.
- **Auto-run is debounced 500 ms but re-runs all examples on the main thread** ([controller.ts:1728-1746](../../src/workbench/controller.ts)).
![Conversion Test Run(s): validation items link to output lines](mapping-efficiency-assets/test-run-validation.png)

*Conversion Test Run(s) in a narrow right pane. The validation list links to output line numbers, not to the slot that caused the error.*

- **Known open follow-ups** (from earlier designs):
  - a banner when Mapping preview and TypeScript validation counts differ ([mapping-preview-vs-typescript.md](mapping-preview-vs-typescript.md) L27);
  - a **slot inspector** and an **all-examples pass/fail table** ([function-test-harnesses.md](../future/function-test-harnesses.md) L167-181).

**Proposals**

1. **Error → slot.** Each validation item gets a primary action **Go to slot**, which selects and pans to it in every mode. *View in output* becomes the secondary action.
2. **All-examples matrix.** A compact table with examples as rows and ✅ / ⚠ / ✕ as columns, at the top of Conversion Test Run(s). Clicking a cell opens that example's errors. Edge-case and named-invalid examples then work as a test suite.
3. **Counts on filter chips**, coordinated with the #410 Errors chip.
4. **Settings → Auto-run scope:** *active example only* (fast, the default for templates above the Treemap threshold) or *all examples*.
5. **Preview ≠ TypeScript banner**, as already designed.

### 4.5 Reuse and bulk work

**Findings**

- **Reuse already exists in several forms:**
  - Duplicate (`D`) and Extract to Function (`F`): [block_menu_shortcuts.ts](../../src/blockly/block_menu_shortcuts.ts);
  - the Function library;
  - the Treemap Helpers strip;
  - Value-set hints (constant, decision table, sheet lookup);
  - "✓ AI" bulk accept per Treemap container.
- **The Treemap tile menu has no copy or paste of a mapping** ([main.ts:3529-3580](../../web/main.ts)).
- **Nothing maps a sibling group in one step.** Many templates repeat a pattern (`…/systolic`, `…/diastolic`, `…/mean_arterial`). Wildcard mapping is deferred ([wildcard-source-mapping.md](../future/wildcard-source-mapping.md)).
- **Candidate suggestions and hint chips exist only in the Treemap inline card.** On the canvas and in the Mapping Spec, the expert has to search by hand.

**Proposals**

1. **Slot inspector.** A side panel (or the bottom pane) that follows the selected or armed slot in every mode. It shows:
   - label, breadcrumb, RM type and cardinality;
   - the current binding with its **live example value** for the active example;
   - ranked **source candidates** (lexical / semantic), each with its sample value;
   - **value-set hint chips** and the slot's validation messages.

   The candidate and sample-value requirements are scoped in #409 for Treemap. This proposal generalises them so the efficient path does not depend on Treemap mode.
2. **Copy mapping / Paste mapping** on Treemap tiles, Spec rows and value blocks. Pasting onto a selection of leaves rebases relative paths under loops.
3. **Map siblings like this.** After binding `…/Blood pressure/Systolic ← $.systolic`, offer to bind sibling slots whose labels match sibling source fields (`diastolic`, `mean_arterial`). Show a preview list with per-row checkboxes and apply it as one undo step.
4. **Bulk map by name.** Select a source subtree and a target container, auto-pair children by score, then review the result in the same preview.
5. **Recent sources** (the last 10 bound source paths) at the top of the inline card and of Ctrl+K.

### 4.6 Layout per user group

The layout should adapt to the three screen classes in [§1](#user-groups-and-screen-classes). Today there are two layouts: side-by-side above 1100 px and stacked below. One set of split ratios is stored for the whole side-by-side range, so a 4K monitor and a 1280 px laptop share the same proportions.

The proposal is three **screen classes**, each with its own default split ratios and its own saved user ratios. The `.stacked-resize-handle` heights are already stored separately from the desktop ratios, which is the same idea.

| Class | Rule (CSS px, after OS scaling) | Who |
|-------|---------------------------------|-----|
| `wide` | ≥ 1800 px wide | Group 1: large monitors |
| `laptop` | 1100–1799 px | Group 2: laptops |
| `stacked` | < 1100 px, or a coarse pointer in portrait | Group 3: iPad (existing rules) |

Persist the class-specific layout per browser. The project bundle stays layout-free.

#### 4.6.1 Large screens (group 1, main priority)

On a large monitor the problem is not missing space. It is **space the workbench does not use**, plus **long mouse travel** between panes. All of these proposals help efficiency directly.

1. **Test Run always visible.**
   - In `wide`, split the right pane vertically: Target schema (or Generated script) on top, **Conversion Test Run(s) below**.
   - The user then sees the effect of each bind without switching tabs.
   - The current tab group stays as a fallback in `laptop`.
2. **Mapping Spec beside the canvas, as an option.**
   - On wide monitors (especially 21:9), horizontal space is plentiful and vertical space is not.
   - A layout toggle puts the Mapping Spec **to the right of the canvas** instead of below it.
   - The canvas and the Spec are then both full height, and the Spec rows are no longer cut off horizontally.
3. **Slot inspector as a permanent column.** The panel from [§4.5](#45-reuse-and-bulk-work) gets its own column in `wide` and is not a tab. Candidates, live example values and hints then sit next to the slot being edited.
4. **Do not shorten labels and paths early.**
   - Blockly source-path labels, Treemap tile labels and Spec columns should use the width that is actually available.
   - Today, reading mode abbreviates paths even when the screen has room.
   - This builds on #416 (middle ellipsis, full-path tooltips). The width budget should come from the pane width, not a fixed character count.
5. **Scale defaults to the screen.**
   - Blockly `startScale` and the Treemap tile size follow the class.
   - Add a **UI size** setting (compact / normal / large). Large monitors are often used at a distance or with OS scaling, and informaticians differ in what they find comfortable.
6. **Less mouse travel.** On a 3440 px screen, the Source tree (far left) and a canvas slot can be about 1500 px apart. That makes click-to-map tiring and drag-and-drop worse. Ways to shorten it:
   - keyboard binding and Ctrl+K ([§4.1](#41-the-bind-step), [§4.2](#42-finding-the-next-target-slot));
   - **source candidates next to the slot** in the slot inspector;
   - an optional **Source column next to the canvas** in `wide`, with Target & Previews on the far right.
7. **Second-monitor pop-outs.**
   - Many informaticians have two monitors.
   - **Open viewer window** already opens a live canvas, with the agent legend and history, in a separate window ([agent_observer.ts](../../src/web/agent_observer.ts)).
   - Extend the same mechanism to **pop out Conversion Test Run(s), the Mapping Spec, or Tables & Sheets** to a second window, kept in sync the same way the agent observer is.
   - Mapping happens on one monitor and verification on the other.
8. **Show all bottom tabs at once.** When the bottom pane is tall enough, show Mapping Spec, Tables & Sheets and Hints **side by side** in `wide`, instead of as tabs.

#### 4.6.2 Laptops (group 2)

On a laptop the canvas is the bottleneck. At 1280×712 the canvas is about 460 px wide and about 300 px tall, once the lower Mapping Editors pane and the right pane take their share. The core proposal is to **fold away the lower panes until they are needed**.

```mermaid
stateDiagram-v2
  [*] --> Folded
  Folded --> Peek: click a tab in the folded strip
  Folded --> Peek: app needs the pane, e.g. Sheet or decision table edit, Hints apply, Block details, Spec-only Go to
  Peek --> Folded: Esc, or back to the canvas when not pinned
  Peek --> Pinned: pin
  Pinned --> Folded: unpin and fold
```

1. **Lower Mapping Editors pane (Mapping Spec / Tables & Sheets / Hints).**
   - **Folded** is the default in `laptop`: only the tab strip (about 28 px) is visible, with counts (for example `Hints 💡 3`, `⚠ 2`).
   - **Clicking a tab** slides the pane up (**Peek**). It overlays or pushes the canvas, depending on the user's choice.
   - **It also slides up automatically** when the task needs it:
     - opening or editing a Sheet or decision table (for example from a decision-table block, the Helpers strip, or the hit-policy ⓘ);
     - applying a value-set hint as a decision table or sheet lookup;
     - **Block details**;
     - a Ctrl+K or error target that exists only in the Spec.
   - **It folds back** on Esc, or when the user returns to the canvas, unless pinned 📌.
   - The pin and the peek height are remembered for the `laptop` class.
2. **AI chat (lower right).**
   - It already starts collapsed and remembers its state ([ai_chat_panel.ts `readCollapsed`](../../src/ui/ai_chat_panel.ts), `intehrgrator.ai.chatCollapsed`).
   - In `laptop`, make the collapsed state a slim header (title, unread or running indicator, ↑). When it expands, it **slides up as an overlay** over the Target & Previews tabs instead of squeezing the Target schema.
   - It slides up automatically when the user adds a context chip (**Add to AI chat**, `A`) or when a running turn asks a question. It folds back like the bottom pane.
3. **Test Run summary in the pane header.** "Conversion Test Run(s)" is hidden behind a `>` tab-scroll arrow at 1280 px. A ✅ / ⚠ count in the Target & Previews header, with shorter tab labels ("Script", "Test Run"), keeps the result visible.
4. **Other laptop findings**, all *observed* at 1280×712:

| Finding | Proposal |
|---------|----------|
| `magnitude` slots and their source blocks are clipped under the `+`/`−` zoom controls, also in Scoped Blockly. | Move the zoom controls to the bottom-left, or make them auto-hide. Folding the lower pane (item 1) and sliding Source away also help. |
| Floating 🔍 📋 ⬇ buttons overlap tree rows and Spec rows (for example over "simple-diagnose-and-vitals COMPOSITION"). | Put them in the pane header row, or reserve a gutter. This applies to every class. |
| The Treemap inline card can overlap the top menu. | Clamp the card's position below the toolbar. |
| The status bar truncates its most useful parts ("Listenin…", "Loaded …"). | Split it into fixed segments: counts on the left, a transient message chip, save state. Show the full text on hover. This applies to every class. |
| In Scoped Blockly, "Tables & Sheets" and "Hints 💡 2" wrap onto two lines. | Use compact tab labels or an overflow menu. |

These findings apply to every class, but they were most visible on the laptop:

| Finding | Proposal |
|---------|----------|
| The Mapping Spec ⓘ **Block details** opens a near-full-screen raw Blockly JSON dump. | Show a readable summary by default (label, path, RM type, expression, warnings), with the JSON behind a "Show JSON" toggle. |
| Overview-ruler warning ticks in the Spec overlap and cannot be clicked. | Merge ticks that are closer than their height, and show "×N". |

#### 4.6.3 iPad and iPad mini (group 3, lowest priority)

The `stacked` layout already exists: panes in a column, generous heights, touch resize handles, and long-press menus (CHANGELOG 0.14 and Unreleased). The aim is to keep it working and to make **review and small fixes** comfortable, not to optimise throughput.

1. **Click-to-map without scrolling away.** When a slot is armed in `stacked`, open the source tree (with search) as a **bottom sheet** over the current pane. Then the user does not have to scroll up to the Source pane and lose sight of the slot.
2. **No hover-only controls.** Treemap container controls and some tooltips are hover-only. Every one needs a tap or long-press equivalent. The progress chip ([§4.2](#42-finding-the-next-target-slot)) gives touch users the `N` / `E` navigation that keyboard users get.
3. **Fold the lower panes as on laptops.** The folded tab strip and peek behaviour from [4.6.2](#462-laptops-group-2) suit the stacked layout too. The Mapping Spec does not need its own tall stacked block by default.
4. **Regression coverage only.** Add one Playwright smoke test at 768×1024 (older iPad, portrait) and one at 744×1133 (iPad mini portrait). They load an Example Set, map one field and read the Test Run. Today 42 of the 45 UI-test viewports are 1400–1600 px wide. One each is 1100, 1280 and 1300 px.

### 4.7 Projects, saving and menus

| Finding | Proposal |
|---------|----------|
| *Observed:* "Save as" (browser storage) and "Export Project" (file download) are hard to tell apart, and there is no plain "Save". | Rename to **Save snapshot…** and **Export to file (.intehrgrator)…**. Add **Ctrl+S**, which forces an autosave or snapshot. The web app has no Ctrl+S today; only the desktop file-project editor does ([file_project_editor.ts:229-252](../../src/workbench/file_project_editor.ts)). |
| **Export filenames are UUIDs.** `bundleFilename(this.projectId)` ([controller.ts:1880-1884](../../src/workbench/controller.ts)) gives names like `9792ad61-….intehrgrator`. | Use the project or template name plus the date, for example `OrdineradMedicinskOnkologiskBehandling_2026-12-30.intehrgrator`. Confirm the export in the status bar. |
| *Observed:* "Save as" on an empty workspace does nothing, with no explanation. | Disable it and add a tooltip ("Load a target first"). |
| *Observed:* the workspace shows "unsaved changes" right after an example set loads, before any edit. | Mark the workspace clean after a load (to be confirmed in code). |
| The autosave badge cannot be clicked. | Clicking it opens Load Project or History. |
| **Example Sets** is a flat menu of 30 long titles that overflows the viewport. | Group the menu by family, with unmapped and mapped side by side. Add a filter box and a **Learning** group (see [7.5](#75-example-sets-as-graded-exercises)). |
| Settings has only **Animations**, defaulting to *Always on*. | Default to **Follow system**. Add *Advance after map*, *Keep inline card open*, *Auto-run scope* and *Default search mode*. |
| The Help menu mixes end-user and developer content ("FHIRconnect design plan", "Design plans & architecture"). | Move the developer items under a "For developers" divider. |

### 4.8 AI-first workflow in VS Code and Antigravity

This section is for the AI-first work mode ([§1](#work-modes-hand-mapping-and-ai-first-review)). The user works in **VS Code or Antigravity** with plenty of AI credits. The agent does the first pass, asks the user for the background it is missing, and the user's main job is to **inspect, refine and validate** in intEHRgrator.

#### 4.8.1 The loop

```mermaid
flowchart LR
  U1["User: 'map this template from this source'"] --> A1["Agent: inspect, map confident slots"]
  A1 --> Q["Agent asks: codes, units, defaults, source meaning"]
  Q --> U2["User answers (or 'don't know')"]
  U2 --> A2["Agent: map the rest, Test Run, fix"]
  A2 --> R["User: review run in the workbench"]
  R -- "reject / question" --> A2
  R --> V["Validate: all examples, project:run --check"]
  V --> C["Commit file project + Questions log"]
```

Compared with hand mapping ([§2](#2-the-mapping-loop-and-where-time-goes)), the expensive steps move. *Find target slot* and *Bind* become the agent's job. **Check result** becomes most of the user's time, and two new steps appear: **answering questions** and **deciding what to trust**. The workbench therefore has to be good at showing *what the agent did, why, and what is still unreviewed*.

#### 4.8.2 Where things stand today

| Environment | How intEHRgrator runs there | Can the IDE agent drive the canvas? |
|-------------|-----------------------------|-------------------------------------|
| **VS Code + intEHRgrator extension** | Custom editor for file projects (`intehrgrator.json`, `mapping/main.mapping.json`, `output/`), see [VS_CODE.md](../VS_CODE.md) | **No.** [extension/extension.ts](../../extension/extension.ts) and `file_project.ts` have no Agent API or MCP; the webview only talks to the extension host through `intehrgrator:host-request` messages. An agent can only hand-edit the Blockly JSON in `main.mapping.json`, which bypasses slot ids, validation and attributed History. |
| **Antigravity IDE** (built on VS Code) | Presumably the same VSIX. *To verify.* Reads MCP servers from `.agents/mcp_config.json` and plugins from `.agents/plugins/` ([Antigravity MCP docs](https://antigravity.google/docs/mcp)) | No, for the same reason |
| **VS Code + Antigravity extension** | The intEHRgrator extension as above, next to the Antigravity agent panel ([Antigravity for VS Code](https://antigravity.google/docs/ide/extensions/vscode)) | No |
| **Antigravity App** | Nothing yet. #403 proposes a plugin with an MCP App UI | No |
| **Desktop app + Local MCP server** | **AI → Desktop → Local MCP server…** gives an `mcp.json` snippet (`intEHRgrator --mcp`), see [desktop-and-local-ai.md](../tutorial/desktop-and-local-ai.md) | **Yes**, the desktop canvas. The snippet's `mcpServers` shape fits Antigravity's `mcp_config.json` as is; VS Code's `.vscode/mcp.json` uses a `servers` key instead |
| **Headless** (`--headless`, `deno task mcp`) | Embedded `WorkbenchService` | Yes, without a UI. `--load` takes a Project Bundle (`.intehrgrator`) or JSON ([cli.ts:37](../../src/desktop/cli.ts)), **not a file project folder** |

So the only working AI-first path today drives the **desktop app**, while the repository-friendly **file project** lives in VS Code with no agent access. That split is the main thing that stops intEHRgrator from "working properly as a plugin" in VS Code and Antigravity.

**What already helps review** (checked in code):

- `map_slot` takes `note` and `confidence` ([AGENT_WORKFLOW.md](../AGENT_WORKFLOW.md)). They are stored in the expression block's `data` and survive save, load and export ([ai_review.ts](../../src/blockly/ai_review.ts)).
- While unreviewed, a block with a note or low confidence gets a dashed outline, an `NN%` badge and a comment. **Mark as reviewed** or an edit records `outcome` (`reviewed` / `edited`) and `outcomeAt`, and hides the marker.
- History attributes each edit to an agent or the user (ADR 0014). Treemap has a **✦ AI Draft** filter.

**Gaps for review:**

- A confident agent write with no note shows **no marker at all**, so it is easy to miss.
- There is **no list of unreviewed agent writes** outside the Treemap filter, and no way to step through them.
- `outcome` does not record **who** reviewed, and an agent edit after review does not reopen the slot.
- **Agent questions have nowhere to live.** The yellow Notes / Questions box with **Answer** exists only in the in-app AI chat, whose history is kept per project in browser storage ([ai_chat_panel.ts](../../src/ui/ai_chat_panel.ts) L5). An IDE agent asks in its own chat, and the answers are lost when that chat ends. The next agent session, or a colleague, asks again.
- The `intehrgrator-mapping` skill told agents how to map but not **when to ask the user**. This change adds that step (see 4.8.4).
- **Desktop work does not reach the repository.** There is no import from a Project Bundle into a file project, so the AI-first tutorial has to tell users to rebuild the file project by hand.

#### 4.8.3 Plugin readiness proposals

1. **Agent API and MCP for the open file project (VS Code extension).** *(High / M–L)*
   - The extension host serves the existing agent tools (`AGENT_TOOLS` / `callAgentTool`) on a loopback port with a per-window token.
   - Each call is forwarded to the open webview's `WorkbenchController` over the existing host channel. Every write then goes through the one write path (ADR 0014), pulses the canvas and lands in attributed History, exactly as on the desktop.
   - The MCP side reuses the stdio proxy (`src/agent/mcp_stdio.ts`) with `INTEHR_AGENT_URL` set by the extension.
   - Registration: VS Code's MCP server definition provider API, so GitHub Copilot agent mode sees the server with no manual config (*check the current VS Code API before building*). Other agents get config files, see Step 2.
   - With no file project open, tools return a clear "open an intEHRgrator file project" error.
   - Fits the Host adapter work in [plugin-and-host-seams.md](plugin-and-host-seams.md).
2. **Create File Project sets up the agent.** *(High / S)* A *Set up for AI agents* option writes:
   - `.vscode/mcp.json` (VS Code) and `.agents/mcp_config.json` (Antigravity);
   - the `intehrgrator-mapping` skill under `.agents/skills/`;
   - a short `mapping/BACKGROUND.md` stub (source system, target template, conventions) that the skill tells agents to read first and that answers can be added to.
   Antigravity keeps repository `mcp_config.json` files blocked until the workspace is trusted, so the tutorial must say so.
3. **Headless and MCP understand file projects.** *(Medium / S–M)* `intEHRgrator --headless --load <folder with intehrgrator.json>` and `deno task mcp --project <folder>`, writing back to the same files. Cloud and CI agents can then work on the repository without a GUI, and the user reviews the result in VS Code. Add **Create File Project from `.intehrgrator`…** too: today a mapping made with the desktop agent can only be moved into a file project by rebuilding it by hand ([VS_CODE.md](../VS_CODE.md) L26-30 describes the same gap for old extension projects).
4. **Antigravity plugin (#403).** *(Medium / M)* A plugin folder with `plugin.json`, the skill, and `mcp_config.json` (using `${PLUGIN_ROOT}`). Installed from the Marketplace, with `agy plugin install <github-url>`, or by copying it into `.agents/plugins/` ([Antigravity plugins](https://antigravity.google/docs/plugins)). Two MCP App surfaces ([MCP Apps](https://antigravity.google/docs/mcp-apps)) fit the AI-first loop:
   - an **`aux_pane` review panel** beside the conversation: the review queue and open questions from 4.8.4–4.8.5;
   - a **`file` viewer** for `.intehrgrator` bundles (and `.mapping.json`, if multi-part extensions are supported; *to verify*).
   CI runs `agy plugin validate --strict`.
5. **Parity checklist for the VS Code webview.** Before calling the extension "AI-first ready", check against the web app: Test Run in every Conversion script language, local semantic search model loading under the webview content security policy, AI chat credentials, Open viewer window, History (VS Code undo replaces Undo-to-here today, per VS_CODE.md), Ctrl+S output regeneration. Record the result in VS_CODE.md.
6. **Extension agent test, run in CI.** *(Medium / S–M)* Extend the existing real-extension-host test (`deno task test:vscode`, `scripts/test-vscode.ts`, today run by hand with `VSCODE_EXECUTABLE`): open a fixture file project, call `list_slots`, `map_slot` and `run_test` over MCP, save, and check that `main.mapping.json` and `output/status.json` changed. Run it in CI on pull requests that touch `extension/` or `src/agent/`.

#### 4.8.4 Grilling: a questions channel that is kept

1. **Ask before guessing (skill, shipped in this change).** After inspecting and before mapping, the agent lists what it cannot know from the files: local codes and code systems, units, which example is authoritative, default context, the meaning of ambiguous source fields. It asks **one question at a time with a recommended answer**, like the `/grill-me` style, maps the confident slots meanwhile, and marks guesses with a low `confidence` and a `note`.
2. **Questions log in the project.** *(High / M)* Store questions and answers with the mapping, for example `mapping/questions.json`. Each entry has the question, why it matters, linked slot ids, options, the recommended answer, the answer, who answered, and a status (*open*, *answered*, *obsolete*). In a file project it is diffable and reviewable like the mapping. Until the tools below exist, the skill keeps the same content as a plain `mapping/questions.md`.
3. **Agent tools** `ask_question`, `list_questions` and `answer_question`, with HTTP, MCP and in-app chat parity (ADR 0014). The in-app chat's Notes / Questions box writes to the same log, so both paths share one history.
4. **Questions tab in the workbench.** *(Medium / M)* A lower-pane tab next to Mapping Spec / Tables & Sheets / Hints, with an open-count badge. Rows link to their slots (Go to). Slots with an open question get a `?` marker. Answering in the UI is picked up by the agent's next `list_questions`. On laptops the tab auto-peeks when the agent asks, like Sheets ([4.6.2](#462-laptops-group-2)).
5. **Background that carries over.** Answers marked *convention* (for example "composer is always the signing clinician") go into `mapping/BACKGROUND.md`, which agents read first in every later session. Whether this should also exist per organisation is open question 9.

#### 4.8.5 A review-centred workbench

1. **Review state per slot.** *(High / S–M)* Extend the existing `aiReview` data with `reviewedBy` and *changed after review*. Every agent write gets review data, even without a note or confidence, so nothing confident slips through unseen. An agent edit after review reopens the slot.
2. **Review run.** *(High / M)* The sibling of the mapping run ([4.1](#41-the-bind-step)), over unreviewed agent writes, sharing the "next leaf" iterator with #411 (Treemap Accept & Next).
   - Order: slots behind failing examples first, then mandatory, then lowest confidence.
   - Each step shows the slot inspector ([4.5](#45-reuse-and-bulk-work)) with the agent's note, the question and answer behind it, and the value it produces in every example.
   - Keys: `A` accept (marks reviewed) and next, `R` reject (reverts that slot's agent edit) and next, `Enter` edit (arms listening), `Q` ask the agent a question about this slot (writes to the Questions log).
3. **Progress you can sign off on.** A clickable chip, part of the [4.2](#42-finding-the-next-target-slot) progress chip: *Reviewed 37 / 120 · 4 open questions · 2 failing examples*. The same numbers go into `output/status.json`, so CI and pull-request review can see them. Sign-off means all reviewed, no open questions, and `project:run --check` passing.
4. **What changed since my last review.** History already attributes edits per agent. Add a *since my last review* filter and a Mapping Spec diff, so a second agent pass is reviewed as a delta rather than from scratch.
5. **Fix loop through the agent.** Errors jump to the slot ([4.4](#44-checking-the-result)), and *Ask AI to fix* (#410) goes to whichever agent is connected: the in-app chat, or the IDE agent through the Questions log.
6. **Layout for review.**
   - Large screens: workbench in the editor area, the IDE's agent chat in the side bar, Test Run always visible ([4.6.1](#461-large-screens-group-1-main-priority)). When an IDE agent is connected, the workbench's own AI chat can fold away for the Questions tab (open question 11).
   - Antigravity App: the `aux_pane` review panel beside the conversation (Step 4 above).
   - Laptops: the review run works with the lower pane folded; the slot inspector opens as an overlay.

## 5. Responsiveness on large templates

Every bind triggers several full re-renders. That is tolerable on Dummy vitals but costly on MHV1-sized templates. All findings below are from the code.

- **`controller.getState()` rebuilds the whole state each time** ([controller.ts:358-413](../../src/workbench/controller.ts)), and `web/main.ts` has 82 call sites. Each call:
  - serializes the full canvas into `specText` with `formatBlocklyState(getBlocklyState())`, which in Total Blockly calls `Blockly.serialization.workspaces.save`;
  - runs `validateModel` and `countUnmappedMandatory`;
  - clones Sheets;
  - rebuilds the example validations.
- **`notifyChange()` is synchronous and unbatched** ([controller.ts:354-356](../../src/workbench/controller.ts)). Arming a slot alone calls it (controller.ts:1334-1339). One click-to-map gives at least three full `render()` passes: arm, map, and auto-run about 500 ms later.
- **Every `render()` rebuilds all three trees with `innerHTML = ""`.**
  - The trees are source schema, example instance and target schema ([main.ts:7487-7560](../../web/main.ts)).
  - It also calls `collectValueSetHints` twice (main.ts:7462, :7604) and walks the workspace for constraints (main.ts:7613).
- **Selecting a block serializes the whole workspace** to find the spec anchor ([main.ts:4586](../../web/main.ts)).
- **Treemap search re-renders the whole Treemap on every keystroke**, with no debounce ([main.ts:3787-3795](../../web/main.ts)).
- *Observed:* **the MHV1 unmapped set (678+ tiles) made the tab unresponsive** in Treemap Overview. Clicking "⚠ Mandatory Missing" timed out after 40 s. Confirm this on a workstation. The Karda set (about 40 mandatory leaves) was fluid.

![Treemap Overview, Karda medication order, Mandatory Missing filter](mapping-efficiency-assets/treemap-mandatory-missing.png)

*Treemap Overview with ⚠ Mandatory Missing on the Karda set: compact and readable. The filter chips have no counts, and the right pane hides most of the Test Run.*

**Proposals, in order:**

1. **Cache `getState()` by revision**, and make `specText` and the validations lazy getters. *(High / M)*
2. **One `requestAnimationFrame` render per interaction.** `armSlot` and `clearListening` update only the listening highlight, without a full render. *(High / S–M)*
3. **Skip tree rebuilds when their inputs are unchanged.** Update highlights in place. *(High / S)*
4. **Debounce Treemap search** (about 120 ms). Use the cached block index for the spec anchor. *(Medium / S)*
5. **Auto-run:** run the active example first. Run the others in a Worker or yield between them. *(Medium / M)*
6. **Add a performance regression test**: render ms per bind on the MHV1 fixture, using the Playwright UI seam described in [TESTING.md](../TESTING.md). This keeps items 1–3 from regressing. *(Medium / S)*

## 6. Onboarding and in-app help

**Findings**

- **The first view gives no guidance.**
  - It shows three panes, a lone *Default context map* block ("no entries — add via cogwheel or New", with no "New" nearby), and four separate empty-state strings.
  - There is no first-run guidance.
  - The only "New here? Read the tutorial" prompt ([chrome_en.ts:328](../../src/ui/chrome_en.ts)) appears only to users who are *not* on the recommended version.
- **The empty states are inert text** ("Load a schema file.", "Load a target schema or template.").
- **Only 7 places have an ⓘ tip.** There is none on Treemap, Hints, Mapping Spec, Tables & Sheets, Test Run (Validate as, Code / Document) or History.
- **Help → User tutorial opens `github.com/…/blob/main/docs/TUTORIAL.md`.**
  - It does not work offline or in the desktop app, which is the air-gapped case in clinics.
  - Users of a pinned version (`/v0.x/`, `/recommended/`) read docs for a newer UI.
- **Some in-app strings are stale:**
  - The AI chat ⓘ mentions "Revert last AI turn", which no longer exists; it is now History → Revert ([chrome_en.ts:605, :725](../../src/ui/chrome_en.ts)).
  - The Undo tooltip refers to an "Open canvas (observer)" control, which is now **Open viewer window** and **History** (chrome_en.ts:176).

![First view at 1280×712: no onboarding, inert empty states](mapping-efficiency-assets/first-view-empty.png)

*First view. The canvas shows only the Default context map block. The empty states are plain text.*

**Proposals**

1. **First-run card for everyone** (dismissible, remembered). It shows:
   - *Load an Example Set* (opens the Learning group);
   - *Load your own source and target*;
   - *Open the tutorial*;
   - *Take the 2-minute tour*.
2. **Actionable empty states.** Each one gets a button: *Load Schema*, *Try an Example Set*, *Add example*.
3. **Short guided tour** (5–7 steps) using the existing anchored menus: Source → Mapping Editors and modes → click-to-map → Test Run → Save / Export. Keep it optional and replayable from Help.
4. **ⓘ on every major panel**, each deep-linking to the matching tutorial section. The [sheets_i18n.ts:47](../../src/ui/sheets_i18n.ts) hit-policy link already follows this pattern.
5. **Bundle the tutorial with each build** (see [7.4](#74-publishing-and-in-app-links)), so the Help link matches the running version and works offline.
6. **Fix the stale strings** in all six locales.

## 7. Tutorial improvements

### 7.1 Quick accuracy fixes (P0)

| Where | Now says | Should say / add |
|-------|----------|------------------|
| [treemap.md](../tutorial/treemap.md) L48 | **✦ Ask AI** | **→ AI chat** ([inline_popover.ts:74](../../src/treemap/inline_popover.ts), chrome_en.ts:787) |
| treemap.md L34 | Filter chips: All / Mandatory / Unmapped / AI Draft / Mapped | Add **ƒx Logic**, the **Helpers** strip (Defaults, + fn), **Lex / 🧠 Sem / 🧠 Hybrid** search and the "→N output order" legend |
| treemap.md L50-55 | The inline card has two tabs (Source, Constant) | Add the third tab, **Null flavour** (Apply Null Flavour) |
| [sheets-and-decision-tables.md](../tutorial/sheets-and-decision-tables.md) L12 | Drawer **Logic** | **Loops & Logic** |
| [desktop-and-local-ai.md](../tutorial/desktop-and-local-ai.md) L12, L66 | **Call AI** | **AI chat** / **Send** (ADR 0013) |
| [basic-mapping.md](../tutorial/basic-mapping.md) L158 | Help: tutorial, Report a bug, Request a feature | List the actual items, or move the developer items out of the menu (§4.7) |
| basic-mapping.md L119-122 | Combined obstetric rows ("Simplified FLAT or Canonical JSON, OPT2 or Web Template") | The menu shows separate titles. Use the real titles |
| [ai-in-the-web-app.md](../tutorial/ai-in-the-web-app.md) L7 | AI menu screenshot and description | Add **Preload EmbeddingGemma (local search)** and **Unload local search model** |
| [tests-and-export.md](../tutorial/tests-and-export.md) | Test Run basics only | Add the **Code / Document / Raw** switch, the ZipEHR viewer, **Validate as** presets and **Instance encoding** |

**Remove issue numbers, status notes and developer detail from user pages**, and move them to `docs/agents/` or README_DEVELOPERS.md:

- TUTORIAL.md L22 (issue 41);
- basic-mapping.md L105 (#166), L134 (agent audit link), L136 (#135);
- parallel-agents.md L70 (ADR), L76-91 (screenshot scripts, pen.dev);
- desktop-and-local-ai.md L17-37 (source-checkout config);
- functions.md L19-62 and L103-118 (export-language limits, Java constructors, goldens).

### 7.2 From reference to learning path (P1)

**The problem.**

- The index says "Each page stands on its own" ([TUTORIAL.md](../TUTORIAL.md) L5). In practice the tutorial is a **feature reference**.
- Lectures have no goals, prerequisites, time estimates or exercises.
- The novice page, basic-mapping.md, is the longest (about 2,400 words). It mixes install channels, a 12-row catalog matrix, export-language parity notes and Settings.
- Jargon appears before it is defined: "mouths", "listening mode", "Default point", "VMS-Mustache", "slot tree".
- The only openEHR primer is written for AI agents ([OPENEHR_PRIMER.md](../OPENEHR_PRIMER.md) L1).

**Proposed structure: three tracks for hand mapping, plus Track D for AI-first IDE users** ([§7.6](#76-ai-first-path-vs-code-and-antigravity-track-d)), which has its own entry at the top of the index.

```mermaid
flowchart TD
  subgraph A["Track A · First mapping (about 1 h)"]
    A0["0 Tour of the workbench"] --> A1["1 openEHR in 10 minutes for mappers"]
    A1 --> A2["2 Basic mapping (trimmed)"]
    A2 --> A3["3 Value-set hints"]
    A3 --> A4["4 Test Run and checking a mapping"]
  end
  subgraph B["Track B · Real templates"]
    B1["Default context"] --> B2["Optional RM and Instance encoding"]
    B2 --> B3["Loops and Include when"]
    B3 --> B4["Large templates: Treemap"]
    B4 --> B5["Sheets and decision tables"]
    B5 --> B6["Functions: create, reuse, share"]
  end
  subgraph C["Track C · Expert and automation"]
    C1["Expert workflows and shortcuts (new)"] --> C2["Mapping a 500-leaf template (new)"]
    C2 --> C3["AI-assisted bulk mapping, reviewed (new)"]
    C3 --> C4["Test-driven mapping (new)"]
    C4 --> C5["Desktop, IDE and parallel agents"]
  end
  A --> B --> C
```

**Lecture template.** Every lecture starts with a header block:

> **Goal** · **You need** (prior lectures) · **Example Set to load** · **Time**

It ends with **Check yourself** (the expected Test Run values or ✅ state) and **Try next**. The pattern already exists in basic-mapping.md L124-132 (120 / 80 / mm[Hg]). Extend it to every page.

**Split the oversized pages:**

- **basic-mapping.md** → *Get the app* (install channels), *Example Sets reference* (catalog and naming), *Workbench preferences* (language, Settings). Basic mapping keeps only the first-mapping steps, ending with a full-workbench screenshot.
- **functions.md** → the user part (*Create with Extract to function / `F` or the Functions drawer, save, reuse, share*). Move the export-language limits to a developer doc. Today the page never explains how to create a Function.
- **Short user glossary** (or a "Words you'll see" box per lecture) for value slot, mouth, Template Skeleton, listening mode, Default point and Mapping Spec, instead of sending novices to CONTEXT.md (452 lines).

### 7.3 New expert lectures (P2)

Expert efficiency skills are the main gap. The existing lectures describe tools one at a time and never describe **workflows**.

1. **Expert workflows and shortcuts.**
   - The shortcut table: block keys `D M I C F A R`, `Shift+E/C/D`; per-pane Ctrl+F, F3 and 🧠 Semantic find; Esc; Ctrl+Z/Y.
   - Minimap, toolbox **Search**, **Expand all / Collapse all**.
   - Pruning a large template with **Mark warned optional → Delete marked**.
   - **Hardcode default context mapping entry**.
   - Refreshing the source or target without losing mappings (the merge report).
   - Mapping Spec **List / Tabbed view** and Upload / Download.
   - Later: Ctrl+K, `N` / `E` navigation and mapping runs, once implemented.
2. **Mapping a 500-leaf template in an afternoon.**
   - The workflow: Sparse scaffold → Treemap **⚠ Mandatory Missing** filter → candidates (Lex / Sem) → inline apply → Hints → Scoped Blockly for logic → AI for the remaining sections → review the ✦ drafts.
   - Exercise: *Obstetric MHV1 … — unmapped*, with the mapped sibling as the answer key.
3. **AI-assisted bulk mapping, reviewed.**
   - Context chips and section chips, stored **Prompts ▾**, the budget, **Notes / Questions**, confidence badges, **Mark as reviewed**, Accept / Reject, **History → Revert**, Run Test.
   - When to use the in-app chat, copy-paste or an IDE over MCP. IDE users follow Track D ([§7.6](#76-ai-first-path-vs-code-and-antigravity-track-d)) instead.
4. **Test-driven mapping.**
   - Write edge-case and named-invalid examples first, keep Auto-run on, read ✅ / ⚠ per example, use **Validate as** presets and the **Document** view.
   - Then move to VS Code file projects with `--check` in CI.
5. **Reviewing someone else's mapping.** This uses existing tools: History, AI badges, the Mapping Spec, the mandatory filter and per-example outputs. It is not formal verification (#41).

### 7.4 Publishing and in-app links

- **Publish the tutorial with each Pages build** (for example under `/vX.Y/tutorial/` and `/recommended/tutorial/`) and copy it into the desktop bundle. Then **Help → User tutorial** opens the docs for the running version, offline too.
- **Deep links** from ⓘ buttons, empty states and Ctrl+K commands to section anchors.
- **Refresh the screenshots** with the existing scripts (`scripts/tutorial_screenshots.ts` and siblings):
  - The three Treemap images (2026-11-26) predate Treemap phases A–C, the Helpers strip, ƒx Logic, semantic search and Null flavour.
  - ai-menu.png predates the EmbeddingGemma items.
  - Five lectures have no image at all: loops, optional-rm, tests-and-export, functions and desktop-and-local-ai.
  - Basic mapping lacks a full-workbench overview image.
- **Tighten the docs-drift test.** [test/tutorial_docs_test.ts](../../test/tutorial_docs_test.ts) already checks that every **bold UI label** in the tutorials appears in the UI sources. It still lets "Call AI" and "✦ Ask AI" through, because those strings survive elsewhere in the sources (four times in `chrome_en.ts`, once in `inline_popover.ts`). Match labels against visible UI strings only, not comments or old keys.

### 7.5 Example Sets as graded exercises

- **New fields in example-sets.json.** Add `lesson` (tutorial page anchor) and `level` (1–7) to [examples/example-sets.json](../../examples/example-sets.json). The Example Sets menu then shows a **Learning** group in order:

  | Level | Example Set | Teaches |
  |-------|-------------|---------|
  | 1 | Dummy vitals JSON → JSON | click-to-map |
  | 2 | Dummy vitals → openEHR | hints, mandatory |
  | 3 | vitals series | loops |
  | 4 | chemo | default context |
  | 5 | chemo, decision tables | decision tables |
  | 6 | Karda | Sheets and Functions |
  | 7 | MHV1 | Treemap |

- **Unmapped and mapped pairs** already work as *exercise* and *answer key*. A **Compare with answer** action could diff the user's Mapping Spec against the mapped sibling, slot by slot.
- **Missing sets.** Add exercise sets for:
  - optional RM and feeder audit;
  - Include when;
  - a free-text / Handlebars target;
  - building a Function from scratch.

### 7.6 AI-first path: VS Code and Antigravity (Track D)

Users in an IDE with plenty of AI credits ([§1 work modes](#work-modes-hand-mapping-and-ai-first-review)) need a **separate, clearly marked entry** at the top of the tutorial index. They should not have to read Track A first to find out how to connect their agent.

**First version, shipped with this change.** [ai-first-in-vscode-and-antigravity.md](../tutorial/ai-first-in-vscode-and-antigravity.md) sequences what works today: install, connect the IDE agent to the desktop app over MCP, let the agent map, answer its questions, review in the workbench, validate, and keep the result in a repository. [TUTORIAL.md](../TUTORIAL.md) links it in a box above the lecture table. It is honest about the current gap: the agent drives the **desktop app's** canvas, not the file project open in VS Code ([§4.8.2](#482-where-things-stand-today)).

**Target shape, once §4.8.3 lands:**

```mermaid
flowchart TD
  subgraph D["Track D · AI-first in VS Code and Antigravity (about 45 min)"]
    D0["D0 Install: VSIX or Antigravity plugin, plus the skill"] --> D1["D1 Create a file project and check the agent sees it"]
    D1 --> D2["D2 Ask for a first pass (prompt template)"]
    D2 --> D3["D3 Answer the agent's questions"]
    D3 --> D4["D4 Review run: inspect, refine, accept"]
    D4 --> D5["D5 Validate: Test Run on every example, project:run --check in CI"]
    D5 --> D6["D6 Hand over: commit, Questions log, reviewed progress"]
  end
  A2["Track A · 2 Basic mapping"] -. "recommended, 15 min" .-> D4
  D4 -. "refining by hand" .-> B["Track B lectures"]
```

| Lecture | Content | Install links and Example Set |
|---------|---------|-------------------------------|
| **D0 Install** | One page per environment: VS Code (VSIX from Releases, **Extensions: Install from VSIX…**), Antigravity IDE (same VSIX, *to verify*), Antigravity App and the Antigravity extension for VS Code (plugin), desktop app as the fallback | [VS_CODE.md](../VS_CODE.md), [Releases](https://github.com/regionstockholm/intehrgrator/releases), [Antigravity plugins](https://antigravity.google/docs/plugins), [Antigravity for VS Code](https://antigravity.google/docs/ide/extensions/vscode) |
| **D1 Connect** | Create File Project, see the MCP server listed, ask the agent to call `get_snapshot`. Troubleshooting: token, port, workspace trust (Antigravity blocks repository `mcp_config.json` until the workspace is trusted) | *Dummy vitals → openEHR — unmapped* |
| **D2 First pass** | A copyable prompt: "Map this template from this source. Use `map_slot` with `confidence` and `note`. Ask me before guessing." What the agent does on its own (inspect, map, Test Run) and how long it takes | *Karda medication order — unmapped* |
| **D3 Answer questions** | What the agent asks and why (codes, units, defaults, source semantics). Answering one at a time, *don't know* as a valid answer, answers stored in the Questions log | same |
| **D4 Review** | Review run, low confidence first; Accept / Reject / edit; Mark as reviewed; History to see who changed what; refining with click-to-map, Hints and Sheets | same, mapped sibling as answer key |
| **D5 Validate** | Test Run on all examples, Validate as, `deno task project:run … --check` in CI, asking the agent to fix the remaining errors | same |
| **D6 Hand over** | Commit the file project with its Questions log; reading reviewed progress; a colleague reviews (links to *Reviewing someone else's mapping*, §7.3) | — |

**Placement in §7.2.** Track D runs beside Tracks A–C, not after them. Lecture 3 of Track C (*AI-assisted bulk mapping, reviewed*) keeps the in-app chat and copy-paste paths, and points to Track D for IDE users.

## 8. Measuring efficiency

No document has human time or click data. The Karda benchmark measures agent outcomes, and the Treemap work measures render timings. We propose a small, repeatable benchmark so the changes above can be judged.

| Metric | How | Baseline (this review) |
|--------|-----|------------------------|
| Actions per mapped field (canvas, Spec, Treemap) | Playwright script over *Dummy vitals → openEHR — unmapped* and *Karda medication order — unmapped*, counting clicks and keys to map N listed fields. Run it at the `wide` class (2560×1440) as the primary figure and at `laptop` (1280×720) as the secondary one | Laptop: 3–5 / 2 + scroll / 2. Wide: not yet measured |
| Render time per bind | `performance.mark` around `render()`, plus a bind on the MHV1 fixture (UI seam, [TESTING.md](../TESTING.md)) | not yet measured; MHV1 Treemap filter > 40 s (*observed*) |
| Time to first successful mapping (new user) | Moderated session: 3–5 informaticians, think-aloud, starting from the first view, on their own large-screen setup | not yet measured |
| Tutorial task success | Each Track A lecture ends with a Check-yourself; record pass rate in sessions | not yet measured |
| Docs drift | Count of tutorial bold labels not found in UI strings (CI check, §7.4) | at least 6 known |
| AI-first: review time per AI-mapped slot | Seconds from opening a slot in the Review run to Accept / Reject / edit, on *Karda medication order — unmapped* mapped by an agent first | not yet measured (no Review run yet) |
| AI-first: correction rate | Share of agent-mapped slots the reviewer changed or rejected, split by agent `confidence` band. Tells us whether low-confidence-first ordering is worth it | not yet measured |
| AI-first: questions per project | Questions the agent asked, answered and left open at sign-off (Questions log, §4.8.4) | not yet measured |
| AI-first: time from install to first agent edit | Moderated session, VS Code and Antigravity, following the AI-first tutorial path (§7.6) | not yet measured |

## 9. Relation to open issues and earlier designs

The following are **already planned** and are referenced here, not proposed again:

| Issue / doc | Scope | How this document relates |
|-------------|-------|---------------------------|
| #416 | Source highlight from a mapped block, middle ellipsis, full-path tooltips | §4.2 adds target-tree navigation and Ctrl+K on top |
| #412 | Source coverage marks, *Unused only* | §4.2 proposes the target-side twin |
| #411 | Treemap AI drafts: Accept & Next, pulse | §4.1 *mapping run* should share its "next leaf" iterator |
| #410 | ✦ AI section button, ✕ Errors chip, Ask AI to fix | §4.4 notes that the filter already exists, so the chip only needs the button. Error → slot extends this to all modes |
| #409 | Auto-suggest candidates and live example values in the Treemap card | §4.5 slot inspector brings the same content to Blockly and the Spec |
| #209–#212, [constants-and-runtime-context-redesign.md](constants-and-runtime-context-redesign.md) | Constants vs runtime context, editable scaffold targets | The confusing first-view Default context map block (§6) is another reason to do this |
| #251, #214 | AI chat tabs, several source schemas | Out of scope |
| [function-test-harnesses.md](../future/function-test-harnesses.md) | Slot inspector, all-examples Test Run, coverage | §4.4 and §4.5 reuse those designs |
| [mapping-preview-vs-typescript.md](mapping-preview-vs-typescript.md) L27 | Preview ≠ TypeScript banner | Listed in §4.4 |
| [treemap_mode_analysis.md](treemap_mode_analysis.md) L19, L77 | Stacked header bars, three parallel target trees | §4.6 continues this, per screen class |
| [UI_ARCHITECTURE.md](../UI_ARCHITECTURE.md#target-users-and-screen-classes) | Target users and screen classes | Gives the priority order used in §4.6 |
| #403 | Google Antigravity plugin as a release format (MCP server, skill, MCP App UI) | §4.8.3 Step 4 adopts it as the Antigravity half of the AI-first path, and adds the review panel and file viewer use cases |
| #402, [integrated-ai-assist.md](../future/integrated-ai-assist.md) | VS Code Language Model API and other local models | §4.8 uses the IDE's own agent over MCP rather than `vscode.lm`; the two can coexist |
| [vscode-file-projects.md](vscode-file-projects.md), [plugin-and-host-seams.md](plugin-and-host-seams.md) | File projects, Host adapters | §4.8.3 Step 1 adds an Agent API host to the VS Code adapter; it should follow the host seams proposed there |
| #41 | Formal verification | Complements §4.8.5 review; the review state is human sign-off, not proof |

## 10. Phased plan

```mermaid
flowchart LR
  P1["Phase 1 · Quick wins (S)"] --> P2["Phase 2 · Flow (M)"] --> P3["Phase 3 · Power tools (M–L)"]
```

**Phase 1: quick wins.** Each item is S effort and can ship independently.

- Tutorial P0 fixes and stale in-app strings (§7.1, §6).
- Esc cancels listening; label-based listening chip; dblclick trap fix (§4.1).
- Spec scroll anchor; first viewport on clinical content (§4.3).
- Errors chip button (#410 part); counts on filter chips; clickable status segments (§4.2, §4.4).
- Export filename; Save naming; Ctrl+S; Animations default *Follow system* (§4.7).
- Treemap search debounce; skip unchanged tree rebuilds (§5).
- Layout, all classes: floating buttons into pane headers, status-bar segments, card clamp, readable Block details (§4.6).
- Large screens: Test Run summary in the pane header; label and path width from the available pane width (with #416) (§4.6.1).
- AI-first, works today (shipped with this change): the AI-first tutorial path with install links; the *Ask before guessing* step in the `intehrgrator-mapping` skill, with `confidence` and `note` on guesses and questions kept in `mapping/questions.md` (§4.8.4, §7.6).

**Phase 2: flow.**

- Mapping run (auto-advance) in all modes, shared with #411 (§4.1).
- `N` / `E` navigation keys, `?` overlay, progress chip (§4.2).
- Error → slot in all modes; all-examples matrix; auto-run scope (§4.4).
- `getState` caching and rAF batching; Scoped Blockly keeps viewport; perf regression test (§5).
- Clickable target tree with coverage; persisted view state (§4.2, §4.3).
- Tutorial restructure into tracks, lecture template, split pages, publish per version, screenshot refresh (§7.2, §7.4).
- First-run card, actionable empty states, more ⓘ (§6).
- Screen classes (`wide` / `laptop` / `stacked`) with their own saved ratios.
- `wide`: Test Run split below Target schema, optional Spec-beside-canvas, UI size setting.
- `laptop`: folded lower Mapping Editors pane with peek, pin and auto-open; AI chat overlay; zoom-control position; short tab labels (§4.6.1, §4.6.2).
- AI-first: the VS Code extension serves the Agent API and MCP for the open file project; Create File Project writes the MCP and skill config; an extension smoke test in CI (§4.8.3).
- AI-first: review state persisted per slot, the **Review run** (Accept & Next / Reject & Next, sharing the #411 iterator), reviewed-progress chip (§4.8.5).

**Phase 3: power tools.**

- Ctrl+K "Go to" (§4.2).
- Slot inspector in every mode (§4.5, with #409).
- Copy / paste mapping; map siblings like this; bulk map by name (§4.5).
- Keyboard-navigable trees and tiles (§4.1).
- `wide`: slot inspector column, Source-next-to-canvas option, second-monitor pop-outs, side-by-side bottom tabs (§4.6.1).
- `stacked`: source bottom sheet for click-to-map, touch equivalents for hover-only controls, iPad smoke tests (§4.6.3).
- New expert lectures, the Learning group with *Compare with answer*, the guided tour, and the tighter docs-drift test (§7.3–7.5, §6).
- AI-first: the Questions log with its agent tools and lower-pane tab; *changed since last review*; the Antigravity plugin with MCP App side panel and file viewer (#403) (§4.8.3–§4.8.5).

## 11. Open questions

1. **Mapping run order.** Should it follow skeleton order, output order (the Treemap "→N" legend), or source order? Informaticians often work from the source document. A per-run choice may be needed.
2. **Re-map gesture.** Should clicking a mapped slot simply arm it (with a confirm on overwrite), or does that risk accidental rebinds? Alt+click is safe but hard to discover.
3. **Slot inspector placement.** Should it be a right-side panel (which competes with Target & Previews) or a bottom-pane tab next to Mapping Spec / Tables & Sheets / Hints?
4. **Tutorial hosting.** Plain Markdown rendered by a small static page, or a docs generator? The desktop bundle needs it offline either way.
5. **Screen setups.** What resolutions, OS scaling and monitor counts do Karolinska informaticians actually use? This sets the `wide` breakpoint (1800 px is a guess) and decides whether second-monitor pop-outs are worth Phase 3.
6. **Laptop fold behaviour.** When the lower pane peeks, should it overlay the canvas (no reflow, faster) or push it (nothing hidden)? Should it fold back automatically after a Sheet edit?
7. **Moderated sessions.** Who are 3–5 informaticians (Region Stockholm, Karolinska) available for a baseline and a follow-up session around Phase 2?
8. **Which IDE agents matter first?** VS Code with GitHub Copilot, VS Code with the Antigravity extension, the standalone Antigravity IDE, or the Antigravity App? This decides whether Step 1 of [§4.8.3](#483-plugin-readiness-proposals) registers MCP through the VS Code API, through `.agents/mcp_config.json`, or both.
9. **Where does the Questions log live?** A separate `mapping/questions.json` (easy to diff and review) or inside `main.mapping.json` (one file)? And should answers be shared across projects, for example as an organisation-wide *mapping conventions* file that agents read first?
10. **Who may mark a slot reviewed?** Only a human (the agent can never set it), or also a second agent acting as reviewer, with a different badge?
11. **Is the in-app AI chat needed inside an IDE?** Hide it when an IDE agent is connected, or keep it for users without IDE AI?
