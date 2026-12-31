# Large templates: Treemap Overview and Scoped Blockly

A large template (MHV1 prenatal visit, the TakeCare Lung MDT form) has hundreds of blocks. Drawing all of them on the Blockly canvas takes seconds and is hard to read. **Treemap Overview** shows the whole template as nested tiles instead, with what is mapped and what is missing. You map simple leaves right there, and open one section at a time in **Scoped Blockly** for real logic.

Back to the [tutorial index](../TUTORIAL.md). Assumes [Basic mapping](basic-mapping.md).

## Switch between the three views

The switch next to the **Mapping Editors** title has three views of the same mapping:

| View | What it shows |
|------|---------------|
| **Treemap Overview** | The whole target as tiles. Opens by itself when the template has more than 400 blocks. |
| **Scoped Blockly** | Ordinary Blockly for one section (an ENTRY, CLUSTER or container) of the template. Edits are written back into the whole mapping. |
| **Total Blockly ⏳** | The whole template on one Blockly canvas. The default for small templates; on a large one it can take several seconds. |

All three edit the same mapping. Undo, the Mapping Spec, Test Run and autosave do not depend on the view. Small templates open in **Total Blockly**, and you can still switch to **Treemap Overview** for a summary.

Try it with the Example Set **Obstetric MHV1 generic entry (Simplified FLAT, Web Template) — mapped**. It opens in Treemap Overview.

<img src="../assets/tutorial/treemap-overview.png" width="760" alt="Treemap Overview of the MHV1 prenatal visit: search field, status filter chips, Columns and Pack, and section tiles such as General information and Social summary with mapped counts and Blockly buttons" />

## Read the tiles

- A **container tile** (SECTION, ENTRY, CLUSTER, or an XML/JSON element with children) has a header: its status glyph, the label, and a **done/total** count of its leaves. Hover or focus the container to reveal **Blockly ↗** and **−** (collapse to a small blob).
- A **leaf tile** is one value slot (an ELEMENT, an AI-reviewed/errored RM attribute such as Composer or Event time, or a field of an XML or JSON target).
- The colour of the left edge follows the reference-model type. The glyph is the mapping status: **○** unmapped, **⚠** mandatory and still missing, **✦** an AI draft, **✓** mapped, **✕** a validation error (from live Test Run output validation), and **+** an optional node that is not scaffolded (Sparse mode, below). Tiles wrapped in a loop or condition show `↻` / `?`; AI-authored slots show a subtle `AI` pill; and slots leased by a desktop MCP agent show a dashed coloured outline with `🔒`.
- Small numbers (1, 2, 3…) show output order — on top-level sections in openEHR templates, and at every level in XML / JSON Schema targets where sibling order matters. Hover a number to highlight its siblings.
- Hover any tile to see a one-line summary in the status bar, such as `Height/Length (OBSERVATION) · #2/4 · ○ Unmapped · Optional`.

## Find what to map

- **Search** (*Search label, archetype, path…*) keeps the tiles whose label, archetype or path matches, and their parents. Every nesting level is expanded by default so matching leaves are immediately clickable.
- The **filter chips** keep tiles by status (with live leaf counts): **All**, **⚠ Mandatory Missing**, **○ Unmapped**, **✦ AI Draft**, **✓ Mapped**, **ƒx Logic**, and (shown automatically when errors exist) **✕ Errors**. **⚠ Mandatory Missing** flags genuinely required slots (unconditionally mandatory paths and mandatory fields inside sections you have started mapping) rather than unmapped optional sections.
- The **Helpers** strip above the canvas provides one-click chips for **Defaults**, existing Functions and tables, and **+ fn** to create a Function in Scoped Blockly.
- Search supports **Lex** (exact/substring), **🧠 Sem** (local EmbeddingGemma semantic search), and **🧠 Hybrid** modes with hit stepping.
- **Columns** (the default) lists the outermost tiles top to bottom in columns, in output order (see the **→N output order** legend); scroll sideways for more. **Pack** fills the available space instead, which shows more at once but loses the reading order. On deep unfiltered templates (> 3 levels), a compact **Depth** slider lets you temporarily fold deeper containers for a compact overview (default: **All**).

<img src="../assets/tutorial/treemap-filter.png" width="760" alt="The same overview filtered with Mandatory Missing: only tiles with a warning triangle remain" />

## Zoom in and out

Click a container header to zoom into it. The breadcrumb under the controls shows where you are (`MHV1- Encounter.v1 › Social summary`); click a part of it to go back up. **−** collapses a container in place; click the blob to open it again. When zoomed into a section (or editing in Scoped Blockly), the bottom Mapping Spec automatically scopes to that section with a one-click toggle to show the full spec.

## Map a leaf in place

Click a leaf tile. An inline editor opens next to it, pre-filled with any existing mapping (and any existing AI-suggested expression), and the Mapping Spec scrolls to the same slot. If the template defines allowed codes or units for that slot, one-click chips appear at the top of the card. Assist buttons sit above the form:

- **🔍 Lexical search** searches the loaded Source Schema / Example fields by name, clinical context and data type, showing a scrollable list of candidate suggestions with likelihood percentages; click any candidate to apply it in one click.
- **→ AI chat** opens the AI chat pane, attaches this target slot as a context chip, and pre-fills a mapping help starter prompt (including any current mapping and top lexical candidates). You can also right-click any container or leaf tile in Treemap Overview and choose **Add to AI chat** to scope an AI prompt to a single clinical section.

The card has three tabs:

| Tab | What it writes |
|-----|----------------|
| **Source** | A source query. Click any field in the Source pane while the card is open to bind it in one click, drag a node onto the input, or type/pick a path (`$.patient.weight`, an XPath). For `DV_QUANTITY` slots, you can edit the **Units** inline too. **Apply Source Binding**. |
| **Constant** | A constant matching the slot's data type — text, number (plus **Units** for `DV_QUANTITY`), boolean, or terminology code system, code and display term (**Constant / Code** for `DV_CODED_TEXT`). **Apply Constant** / **Apply Terminology Binding**. |
| **Null flavour** | An openEHR null flavour code (for example `unknown` or `no information`) applied directly to the slot. **Apply Null Flavour**. |

**Clear** removes the mapping on that slot. For expressions, lookups, or conditionals, click **Edit in Scoped Blockly →** to open the slot's section in Blockly. When the slot already holds complex logic (a loop, a decision table, a Function call), the editor warns **Complex Blockly logic** and does not replace it unless you tick **Allow replacing complex logic from inline editor**. Usually you want Scoped Blockly instead.

<img src="../assets/tutorial/treemap-inline-editor.png" width="760" alt="Inline editor on a leaf tile with Source, Constant and Null flavour tabs, Apply Source Binding, Clear and Edit in Scoped Blockly" />

Every apply is recorded as one attributed Undo/Redo step (use the top-bar Undo/Redo buttons or `Ctrl+Z` / `Ctrl+Y`), the same as an edit on the canvas.

## AI drafts

Mappings that an AI chat or an IDE agent wrote, and that nobody has looked at yet, are **✦ AI drafts** — covering both clinical `ELEMENT` leaves and RM attributes (`COMPOSITION.category`/`composer`, `EVENT_CONTEXT`, `POINT_EVENT.time`, `HISTORY.origin`). The inline editor of a draft leaf shows the proposed expression, confidence, rationale, and **✓ Accept** / **✕ Reject**. Use the **✦ AI Draft** chip to list every draft leaf and review them directly; a container whose drafts are all visible also reveals **✓ AI** on hover (with a confirmation naming the count and lowest confidence). AI chat edits and imported suggestions update the Treemap and Mapping Spec live without leaving Treemap Overview.

## Open a section in Scoped Blockly

Click **Blockly ↗** on a container, or double-click a tile. That exact container opens in **Scoped Blockly**: the ordinary toolbox and canvas, with only that part of the template. Loops, Include when, decision tables and Functions are edited here, as in the other lectures.

<img src="../assets/tutorial/treemap-scoped-blockly.png" width="760" alt="Scoped Blockly on Living arrangement, with the breadcrumb ← Treemap › MHV1- Encounter.v1 › Social summary › Living arrangement above the canvas" />

The breadcrumb above the canvas starts with **← Treemap**. Click it, or **Treemap Overview** in the switch, to go back; your edits are kept.

## Sparse templates

**Load target & default context map** offers **Template scaffolding**: **Full template (default)** puts every path on the canvas, **Sparse (mandatory only)** only the mandatory ones. In Treemap Overview the optional paths of a sparse template show as faint **+** tiles. Click any **+** ghost tile to add that optional section directly into the mapping in one click (with Undo), without leaving Treemap Overview. You can also drag paths from the **Target schema** tab onto the Blockly canvas, as in [Optional RM fields](optional-rm.md).
