# Expert workflows and shortcuts

> *Goal:* Move quickly through medium and large templates using keyboard navigation, **Command Palette**, **Mapping Run**, **Slot Inspector**, and **Review run**.
> *You need:* [Basic mapping](basic-mapping.md) and [Large templates: Treemap Overview](treemap.md) · *Example Set:* *Dummy vitals (JSON Schema → openEHR Template) — unmapped* · *Time:* 10 minutes.

Back to the [tutorial index](../TUTORIAL.md).

## 1. Fast keyboard loop

Start a mapping pass by pressing **`N`** (next unmapped mandatory slot) or clicking **Mapping Run** above the canvas:

| Key | Action |
|-----|--------|
| `Ctrl+K` / `Cmd+K` | Open Command Palette (jump to any slot, source field, or command) |
| `N` / `Shift+N` | Next / previous unmapped slot |
| `E` / `Shift+E` | Next / previous validation error slot |
| `H` | Next value-set hint slot |
| `Esc` | Cancel listening mode (or stop the active run) |
| `?` | Show the keyboard shortcuts reference |
| `Ctrl+S` / `Cmd+S` | Save / export snapshot |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |

When a slot is selected on the Blockly canvas, block keys also work directly:

| Key | Block action |
|-----|--------------|
| `C` | Collapse / expand block |
| `Shift+C` / `Shift+E` | Collapse / expand children |
| `D` | Duplicate block |
| `Shift+D` | Disable / enable block |
| `I` | Toggle inline / external inputs |
| `M` | Add or edit comment |
| `A` | Add block to AI chat (or accept in *Review run*) |
| `R` | Mark AI suggestion reviewed (or reject in *Review run*) |
| `F` | Extract selection to a Function |

## 2. Re-mapping and keeping your place

- Plain-clicking a mapped slot selects it without risking accidental overwrites.
- Hold `Alt` and click (or use the context menu *Re-map from source…*) to replace an existing binding cleanly.
- In the **Source** tree, toggle **Unused only** to see fields you have not wired yet; in **Target**, toggle **Unmapped only** to focus strictly on remaining work.

## 3. Slot Inspector, bulk mapping, and pop-out panes

Open **Inspector** in the lower Mapping Editors pane to inspect a single slot's path, datatype, live value across Example Instances, and AI review state. Use **Copy**, **Paste**, and *Map siblings like this…* (one undoable step) when repeating branches share the same mapping pattern.

In **Treemap Overview**, right-click any container header and choose **Bulk-map subtree…** to review lexical match proposals for unmapped leaves and apply selected bindings in a single undoable step. On dual-monitor setups, click **Pop out Test Run** or **Pop out Mapping Spec** (`↗`) to keep live previews open in a separate browser window synchronized via `BroadcastChannel`.

<img src="../assets/tutorial/wide-layout-test-run.png" alt="Wide desktop layout showing Source, Treemap Overview, and Test Run side by side" />

*On wide monitors (`>= 1800 px`), **Conversion Test Run(s)** stays visible below Target & Previews without switching tabs.*

## 4. Review pass for AI-generated drafts

Every agent write stays unreviewed until a human confirms it. Click `✦ Review: done / total` in the progress strip to step through failing examples first, then mandatory slots, then lowest-confidence drafts:

- Press **`A`** to accept (records human review) and jump to the next draft.
- Press **`R`** to reject/revert and jump to the next draft.
- Click **Set checkpoint** after a review pass; newer agent writes light up the `Δ Since review` chip.
- Answer logged questions in the **Questions** tab and check **Save as project convention** for rules that apply across future sessions.

## Check yourself

1. Press `Ctrl+K`, type `systolic`, and jump directly to the systolic slot.
2. Bind it from the **Source** tree and verify **Advance to next slot after mapping** moves listening mode forward automatically.
3. Press `?` to verify the full shortcut sheet opens cleanly.
