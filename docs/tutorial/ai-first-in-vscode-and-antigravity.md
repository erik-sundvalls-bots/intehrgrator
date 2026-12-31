# AI-first: VS Code and Antigravity

For people who work in VS Code or Antigravity and have an AI agent with plenty of credits. The agent makes the first mapping and asks you what it cannot know from the files. Your job is to answer, then inspect, refine and validate the mapping in intEHRgrator.

Back to the [tutorial index](../TUTORIAL.md). If you would rather map by hand, start with [Basic mapping](basic-mapping.md).

> [!NOTE]
> Today the agent edits the canvas of the **desktop app** over MCP. The VS Code extension keeps a mapping as files in your repository, but an agent cannot yet edit the file project open in VS Code. Both are covered below.

## 1. Install

| You use | Install |
|---------|---------|
| Everyone | The desktop app from the [GitHub Releases](https://github.com/regionstockholm/intehrgrator/releases). The agent works through it. On Linux, see the WebKitGTK note in [Desktop and a local IDE](desktop-and-local-ai.md). |
| VS Code | `intEHRgrator.vsix` from the same release, installed with **Extensions: Install from VSIX…**. Full instructions: [VS Code file projects](../VS_CODE.md). You also need an agent that can use MCP tools, for example GitHub Copilot in agent mode or the [Antigravity extension for VS Code](https://antigravity.google/docs/ide/extensions/vscode/). |
| Antigravity IDE | Antigravity IDE is built on VS Code, so install the same VSIX the same way. If that fails, please report it as an issue. |
| Antigravity App or CLI | Nothing extra yet. Use the desktop app. |

Then add the mapping skill, which tells the agent how to use intEHRgrator and when to ask you:

```bash
npx skills@latest add regionstockholm/intehrgrator --skill intehrgrator-mapping
```

It asks which agent to install for. Or copy the folder [`.agents/skills/intehrgrator-mapping`](https://github.com/regionstockholm/intehrgrator/tree/main/.agents/skills/intehrgrator-mapping) into `.agents/skills/` in your workspace, which Antigravity reads ([Antigravity skills](https://antigravity.google/docs/skills/)).

## 2. Connect the agent

1. Start the desktop app and open **AI → Desktop → Local MCP server…**. Click **Copy configuration**.
2. Paste it into your agent's MCP settings:
   - VS Code: `.vscode/mcp.json` in your workspace. VS Code names the top-level key `servers`, so rename `mcpServers` to `servers`.
   - Antigravity: `.agents/mcp_config.json` in your workspace, or `~/.gemini/config/mcp_config.json` for all projects ([Antigravity MCP](https://antigravity.google/docs/mcp/)). Antigravity ignores a workspace `mcp_config.json` until you trust the workspace.
3. Ask the agent: *"Use the intehrgrator MCP server and tell me what is loaded."* It should answer from `get_snapshot`. Keep the desktop window open: that is the canvas the agent changes.

More detail, including tokens and headless mode: [Desktop and a local IDE](desktop-and-local-ai.md).

## 3. Ask for a first pass

Load your source and target in the desktop app, or practise on an Example Set such as *Medication order data from Cytodos and TC via Karda (JSON → openEHR FLAT) — unmapped*. Then give the agent something like:

```text
Map the loaded target from the loaded source with intEHRgrator.
Map one slot at a time with map_slot. Give a confidence and a note
whenever you are not sure. Ask me before guessing local codes, units,
defaults or what a source field means: one question at a time, with
your recommended answer. Run the tests when you are done.
```

Click **Open viewer window** to watch the agent's edits arrive, each with its name and colour.

## 4. Answer the agent's questions

Expect questions such as *which code system is `ordType`?*, *should a missing dose unit be mg?* or *who is the composer?*.

- Answer one at a time. "I don't know" is a fine answer: the agent then guesses, and marks the guess for review.
- Ask the agent to keep the questions and answers in `mapping/questions.md` in your repository, and general rules (for example "composer is always the signing clinician") in `mapping/BACKGROUND.md`. The skill tells the agent to read both first next time, so you are not asked again.

## 5. Inspect and refine

- Blocks the agent was unsure of have a dashed outline and an `NN%` badge, with its note as a comment. When you agree, right-click → **Mark as reviewed**. Editing the block also counts as reviewed.
- Large templates: in Treemap Overview, the **✦ AI Draft** filter lists the agent's drafts and **⚠ Mandatory Missing** what is still empty ([Treemap](treemap.md)).
- **History** shows who changed what, and lets you go back to before an agent edit. Or ask the agent to redo a part.
- Fix things yourself with click-to-map, [value-set hints](value-set-hints.md) and [Sheets and decision tables](sheets-and-decision-tables.md), or tell the agent what is wrong.

## 6. Validate and keep the result

1. Read the Conversion Test Run for **every** Example Instance, not only the active one ([Tests and export](tests-and-export.md)). Add examples for edge cases you know of, and ask the agent to fix what fails.
2. **Export to file (.intehrgrator)…** saves an `.intehrgrator` file you can commit. To keep the mapping as a VS Code file project instead (diffable files, `project:run --check` in CI), run **intEHRgrator: Create File Project** with the same target, Source Schema and examples. There is no automatic import of an exported project into a file project yet.
3. Commit `mapping/questions.md` and `mapping/BACKGROUND.md` with the mapping, so a reviewer can see why it looks the way it does.
