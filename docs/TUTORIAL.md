# intEHRgrator — Tutorials

Short lectures for medical informaticians mapping source data to openEHR (or other targets). Terminology lives in [CONTEXT.md](../CONTEXT.md).

> [!TIP]
> Working in VS Code or Antigravity with an AI agent? Start with *Track D* below: install, connect your agent, choose the AI guesswork level, answer logged questions, then review and validate in intEHRgrator.

## Track D · AI-first (VS Code & Antigravity)

| Lecture | What you learn |
|---------|----------------|
| [AI-first: VS Code and Antigravity](tutorial/ai-first-in-vscode-and-antigravity.md) | Set up a file project with `--setup-ai`, pick the AI guesswork level, answer **Questions**, and run a human-only review pass |
| [Desktop and a local IDE](tutorial/desktop-and-local-ai.md) | Downloaded app, start/stop the local MCP server, and connect Cursor or another IDE |
| [Parallel IDE agents](tutorial/parallel-agents.md) | Two or three agents on one canvas, leases on slots and subtrees, and who leases what |

## Track A · First mapping

| Lecture | What you learn |
|---------|----------------|
| [Basic mapping](tutorial/basic-mapping.md) | Open the workbench, load source and target, click-to-map a field that does not repeat, try an Example Set, save, get help |
| [Value-set hints](tutorial/value-set-hints.md) | Turn allowed codes, ordinals, text choices, or units into connected constants or grid lookups |
| [Tests and export](tutorial/tests-and-export.md) | Conversion Test Run, download a conversion script, and keep a mapping in a repository (VS Code file projects) |

## Track B · Real templates

| Lecture | What you learn |
|---------|----------------|
| [Default context](tutorial/default-context.md) | Factory defaults, scaffold targets, and values that come from the runtime rather than the source |
| [Optional RM fields](tutorial/optional-rm.md) | Add Reference Model structure the template does not mention (feeder audit and similar), optional and deprecated RM attributes |
| [Loops](tutorial/loops.md) | Repeated source rows: `for each`, loop index, and loop length |
| [Large templates: Treemap Overview](tutorial/treemap.md) | See a big template as tiles, filter what is missing, map leaves in place, and open one section in Scoped Blockly |
| [Sheets and decision tables](tutorial/sheets-and-decision-tables.md) | Grids pasted from a spreadsheet, and decision tables for combinational rules |
| [Functions](tutorial/functions.md) | Save, load, and share a Blockly Function |

## Track C · Expert and automation

| Lecture | What you learn |
|---------|----------------|
| [Expert workflows and shortcuts](tutorial/expert-workflows.md) | Command Palette (`Ctrl+K`), Mapping Run, `N`/`E`/`H`/`?`, Slot Inspector bulk copy, and Review run (`A`/`R`) |
| [AI in the web app](tutorial/ai-in-the-web-app.md) | Copy a prompt and import the reply, or call an AI with your own credentials |

The toolbar **Help** menu (**User tutorial**) opens this guide offline and matched to the running version. **Settings** has the workbench preferences, such as Animations and **Advance to next slot after mapping**. **ⓘ** next to a pane header links straight to the matching lecture.
