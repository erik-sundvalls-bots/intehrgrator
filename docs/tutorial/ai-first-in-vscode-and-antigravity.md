# AI-first: VS Code and Antigravity

For people who work in VS Code or Antigravity and have an AI agent with plenty of credits. The agent makes the first mapping and asks you what it cannot know from the files. Your job is to answer, then inspect, refine and validate the mapping in intEHRgrator.

Back to the [tutorial index](../TUTORIAL.md). If you would rather map by hand, start with [Basic mapping](basic-mapping.md).

> [!NOTE]
> The agent can edit either an open **desktop app** canvas over MCP, a **VS Code file project** directly through the extension's local Agent API, or a repository folder headlessly via `deno task mcp --project <folder>` / `intEHRgrator --headless --load <folder>`.

## 1. Install

| You use | Install |
|---------|---------|
| Everyone | The desktop app from the [GitHub Releases](https://github.com/regionstockholm/intehrgrator/releases), or run from source with Deno (`deno task mcp --project <folder>`). |
| VS Code | `intEHRgrator.vsix` from the same release, installed with **Extensions: Install from VSIX…**. Full instructions: [VS Code file projects](../VS_CODE.md). You also need an agent that can use MCP tools, for example GitHub Copilot in agent mode or the [Antigravity extension for VS Code](https://antigravity.google/docs/ide/extensions/vscode/). |
| Antigravity IDE | Antigravity IDE is built on VS Code, so install the same VSIX the same way. If that fails, please report it as an issue. |
| Antigravity App or CLI | Connect to the desktop app or directly to your repository folder with `deno task mcp --project <folder>`. |

Then add the mapping skill, which tells the agent how to use intEHRgrator and how to handle the AI guesswork level and questions log:

```bash
npx skills@latest add regionstockholm/intehrgrator --skill intehrgrator-mapping
```

Or copy the folder [`.agents/skills/intehrgrator-mapping`](https://github.com/regionstockholm/intehrgrator/tree/main/.agents/skills/intehrgrator-mapping) into `.agents/skills/` in your workspace, which Antigravity reads ([Antigravity skills](https://antigravity.google/docs/skills/)).

## 2. Connect the agent

### File project (recommended for repositories)

Run the project setup flag once on your mapping folder (or unpack an `.intehrgrator` bundle straight into a file project with `--from-bundle`):

```bash
deno task project:run path/to/intehrgrator.json --setup-ai
# or convert a desktop bundle into a file project:
deno run -A scripts/file-project.ts --from-bundle my.intehrgrator ./my-project --setup-ai
```

This writes:

- `.vscode/mcp.json` (using the `servers` key for VS Code) pointing to `deno run -A --config <repo>/deno.json <repo>/src/agent/mcp_stdio.ts --project <dir>`;
- `.agents/mcp_config.json` (using the `mcpServers` key for Antigravity) pointing to the same portable stdio server (works from any folder, even outside this repository);
- `.agents/skills/intehrgrator-mapping/SKILL.md`;
- `mapping/BACKGROUND.md` for persistent project conventions.

> [!IMPORTANT]
> Antigravity ignores a workspace `.agents/mcp_config.json` until you *trust the workspace*.

You can also install the bundled Antigravity plugin from [`plugins/intehrgrator/`](https://github.com/regionstockholm/intehrgrator/tree/main/plugins/intehrgrator), which packages `plugin.json`, `mcp_config.json`, `rules/AGENTS.md`, and the `intehrgrator-mapping` skill together.

When a file project is open in VS Code, the extension automatically registers a Streamable HTTP MCP server at `http://127.0.0.1:<port>/mcp` (via `mcpServerDefinitionProviders`, authenticated with a per-session Bearer token). Run **intEHRgrator: Copy Agent API Connection** to copy `mcpUrl`, `headers`, `INTEHR_AGENT_URL`, and `INTEHR_AGENT_TOKEN` for external clients.

### Desktop app (watch the live canvas)

1. Start the desktop app and open **AI → Desktop → Local MCP server…**. Click **Copy configuration**.
2. Paste it into `.vscode/mcp.json` (rename `mcpServers` to `servers`) or `.agents/mcp_config.json` (or `~/.gemini/config/mcp_config.json` for all projects).
3. Ask the agent: *"Use the intehrgrator MCP server and tell me what is loaded."* It should answer from `get_snapshot`.

More detail, including tokens and headless mode: [Desktop and a local IDE](desktop-and-local-ai.md).

## 3. Choose the AI guesswork level and ask for a first pass

Open the **AI** menu and pick **AI guesswork level**:

- *Autonomous (default):* maximizes automation and minimizes upfront interruptions. The agent maps every plausible target slot with explicit `confidence` (0–100) and risk-focused notes, logging non-blocking ambiguities in the **Questions** tab with a proposed default.
- *Balanced:* maps clear and moderate matches while logging genuine clinical or structural ambiguity.
- *Cautious:* only maps high-confidence exact or near-exact matches, deferring uncertain slots to the **Questions** tab.

<img src="../assets/tutorial/ai-menu.png" alt="AI menu showing AI guesswork level selector" />

*The **AI** menu includes the **AI guesswork** level selector before you copy a prompt or connect an IDE agent.*

Then prompt the agent:

```text
Map the loaded target from the loaded source with intEHRgrator.
Check get_snapshot for aiGuessworkLevel, read mapping/BACKGROUND.md,
and map one slot at a time with map_slot. Include confidence (0-100)
and a risk-focused note whenever uncertain. Log ambiguities with
ask_question and proposedDefault. Run the tests when you are done.
```

Click **Open viewer window** to watch the agent's edits arrive, each with its name and colour.

## 4. Answer the agent's questions

Open the **Questions** tab (`? N`) in the lower Mapping Editors pane. Each logged question shows its linked slot, context, options, and proposed default:

- Click **Answer** to reply (or use the suggested option / dismiss). Answers are saved in `mapping/questions.json` alongside the mapping so the next agent session or colleague sees them immediately.
- Tick **Save as project convention** on general rules (for example *"composer is always the signing clinician"*). They are appended to `mapping/BACKGROUND.md` so future sessions read them first and stop asking again.

<img src="../assets/tutorial/ai-first-questions-and-review.png" alt="Questions tab and Treemap view in intEHRgrator" />

*The **Questions** tab sits right alongside **Mapping Spec**, **Tables & Sheets**, **Hints**, and **Inspector** so you can answer ambiguities and review AI-written slots without leaving the workbench.*

## 5. Review and sign off

Every slot written by an AI agent starts *unreviewed* — even high-confidence writes without a note show a subtle **`✦ AI`** pill, while noted or `< 80%` confidence writes show the dashed outline, comment, and `NN%` badge. Agents cannot mark their own work reviewed; only a human signs off.

- Click `✦ Review: done / total` in the progress strip to start a *Review run* (prioritizing failing examples, then mandatory slots, then lowest confidence).
- Click **Set checkpoint** after a review pass so future agent edits light up the `Δ Since review` chip.
- Use **`A`** to accept (marks reviewed by human) and advance, or **`R`** to reject/revert and advance. Any subsequent agent edit reopens the slot as unreviewed.
- Large templates: in Treemap Overview, the **✦ AI Draft** filter lists the agent's drafts and **⚠ Mandatory Missing** what is still empty ([Treemap](treemap.md)).
- **History** shows who changed what and lets you go back to before an agent edit.

## 6. Validate and commit

1. Read the Conversion Test Run for *every* Example Instance, not only the active one ([Tests and export](tests-and-export.md)).
2. Check `output/status.json`: its `reviewSummary` reports `totalAiMapped`, `humanReviewed`, `unreviewed`, and `lowConfidenceUnreviewed` for pull-request review and CI.
3. Run `deno task project:run path/to/intehrgrator.json --check` and commit `mapping/mapping.blockly.json`, `mapping/questions.json`, `mapping/BACKGROUND.md`, and `output/`.
