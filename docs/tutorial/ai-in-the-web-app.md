# AI in the web app

The **AI** menu has two sections for the web app, and a third that appears only in the downloaded desktop app. This page is the first two. The desktop section is [Desktop and a local IDE](desktop-and-local-ai.md).

Back to the [tutorial index](../TUTORIAL.md).

<img src="../assets/tutorial/ai-menu.png" alt="AI menu open: the three copy choices, Attach original target format too, Languages…, Import AI suggestions, and under Your own AI, Configure AI credentials" />

*Copy-and-paste actions sit above **Configure AI credentials…**, **Preload EmbeddingGemma (local search)** and **Unload local search model (free memory)**. The chat itself is the **AI chat** panel under Target & Previews.*

**Languages…** in the same menu sets the source languages when they cannot be detected, and which target languages' labels go to the AI.

## Copy for an external chat

Use this when you paste a prompt into ChatGPT, Claude, Cursor, or another chat you already pay for.

Under **copy/paste for external AI chat**, pick how context is packed. Each choice copies a prompt and remembers that mode for next time:

- **Embed files in prompt** — schema, template, and examples are inside the markdown.
- **Attach files in chat** — the prompt tells you which files to attach yourself.
- **Browse URIs (when available)** — the prompt points at URLs instead of embedding bytes.

Every prompt describes the target as a compact **slot tree** (each value slot with its type, allowed values and fixed units) and names the template, archetypes or schemas once under **Models**. The raw target file (an OPT can be 100,000 tokens) is left out unless you tick **Attach original target format too**; the choice is saved with the project. The same checkbox is in the AI chat panel's copy menu.

<img src="../assets/tutorial/ai-menu-attach-target.png" alt="AI menu with the Attach original target format too checkbox ticked below the three copy choices" />

Without credentials the **AI chat** panel offers the same flow: type your request, **Copy prompt**, paste it into your chat, then **Import AI answer…**.

<img src="../assets/tutorial/ai-chat-copy-paste.png" alt="AI chat panel without credentials: notice with Configure AI credentials, message box, Copy prompt and Import AI answer buttons" />

**Import AI suggestions** (menu) and **Import AI answer…** (chat) open the same dialog. It accepts raw JSON or an `intehrgrator-suggestions` fence and shows what will be applied. Validation errors stay in the dialog so you can copy them back to the chat. The format is [AI_SUGGESTION_FORMAT.md](../AI_SUGGESTION_FORMAT.md). This dialog is only for pasted answers.

## Your own AI

Use this when intEHRgrator should call the model itself.

1. **Configure AI credentials…** — pick a provider, endpoint, API key, and model. Credentials stay in this browser. They are never stored in the Project Bundle. There is nothing else to choose: the chat always uses the mapping tools.

   <img src="../assets/tutorial/ai-credentials.png" alt="AI credentials dialog with the Ollama (local) preset: provider, endpoint, masked API key and model" />

2. Type in the **AI chat** panel and press **Send**. The answer streams in, with the model's reasoning when the provider sends it. The model maps with the same tools as MCP (`list_slots`, `map_slot`, `import_suggestions`, `get_example`, `run_test`, …) right on the canvas, and each applied mapping shows as a short **✓ Mapped …** line. While it runs, **Send** becomes **Stop** (or press Esc); what was mapped before Stop stays.

   <img src="../assets/tutorial/ai-chat-streaming.png" alt="AI chat while streaming: reasoning, a ✓ Mapped Systolic line, and the Stop button" />

3. When the turn ends, the whole turn is one **Undo** step (↶ or Ctrl+Z); the status line says it was a change by the AI chat. The **History** button (clock, next to Undo / Redo) lists every change with who made it; **Revert** on the AI turn takes back only that turn and keeps what you changed later. Blocks the AI wrote carry a small purple **AI** badge until you change them. You can keep chatting; later messages send only your new text.

   <img src="../assets/tutorial/ai-chat-done.png" alt="Finished AI chat turn with the ✓ line, one tool call and the answer" />

If a provider does not support function tools, the chat asks once for suggestions JSON and applies it directly, also as one Undo step.

### Fill a hint-created grid

After **Decision table: source → code** or **Sheet lookup** in the **Hints** tab, an optional dialog offers a prompt for the new grid. **Insert prompt** only puts that text in the AI chat input: review it, then send it yourself (or copy it to an external chat). Declining keeps the grid and its connected blocks.

The prompt asks the AI to fill only the blank **source** column using the loaded Source Schema and Active Example, preserving the allowed target codes, rubrics, ordinals, or units. Review those matches and wire the reader's source input before **Run Test**. The offer is interactive UI only: MCP/Agent `apply_hint` creates the mapping scaffold but neither offers nor runs an AI prompt. See [Value-set hints](value-set-hints.md).

### Token use, context window and budget

Next to **Stop** / **Send** a meter shows what this chat has used, updated after every step while the model works. It counts what the provider reports (input, cached input, output, and the cost when the provider gives one, such as OpenRouter) and shows **input vs output** side by side — tokens always, and USD when the model is priceable. A `~` means an estimate (no provider usage, or cost from rates × tokens). The ring shows how full the model's context window is: the last request's input plus output against the window. The window is known for common models (GPT-4o, GPT-4.1, GPT-5, o-series, Claude, Gemini, DeepSeek, …); for any other model set it in the meter's popover, otherwise the ring is hidden.

**Connect & fetch models** on OpenRouter stores each model's `pricing.prompt` / `pricing.completion` (USD per token) in this browser. Reported `usage.cost` wins when present; otherwise the meter estimates from those rates.

The chat API keeps no session on the provider's side: every step sends the whole chat again, so the input grows with each step and turn. Providers with prompt caching bill the repeated start of the chat cheaper ("cached" in the popover). When the history gets too long for the model's context window (half of it; 64k tokens for an unknown model), the oldest turns are dropped and the next message re-attaches the project context.

Click the meter to set an optional **budget per chat** until **Clear history**. When rates or a reported cost are known, the field is **USD** (for example `1.00`); otherwise it stays a **token** budget (input + output, for example `2M`) for local models with no price. At 80 % the chat warns; at 100 % it pauses after the step that reached it. **Raise budget … and continue** raises it and lets the model go on where it stopped. The budget is a spending warning, not a hard limit, and it is kept in this browser only. A model that keeps calling tools without finishing is stopped after 100 steps; send "continue" to let it go on.

<img src="../assets/tutorial/ai-chat-tokens.png" alt="Token meter popover: context 41k of 128k tokens, dual input/output tokens and cost of this chat, budget and context-window fields" />

<img src="../assets/tutorial/ai-chat-budget-paused.png" alt="AI chat paused at the budget, with a Raise budget … and continue button and the red meter" />

On GitHub Pages the browser often cannot reach a cloud API (CORS). The desktop app forwards AI chat requests through its own server, so Gemini, OpenAI, Anthropic, Hugging Face, and OpenCode Zen work there. Key pages: [AI chat credentials](../AI_CREDENTIALS.md).

| Provider | Create credentials |
|----------|-------------------|
| Google Gemini | [AI Studio API keys](https://aistudio.google.com/app/apikey) · [OpenAI-compat docs](https://ai.google.dev/gemini-api/docs/openai) |
| OpenAI | [API keys](https://platform.openai.com/api-keys) · [Chat completions](https://platform.openai.com/docs/api-reference/chat) |
| Anthropic Claude | [Console keys](https://console.anthropic.com/settings/keys) · [OpenAI SDK compat](https://platform.claude.com/docs/en/api/openai-sdk) |
| Ollama local | [OpenAI compatibility](https://docs.ollama.com/openai) (dummy key `ollama`) |
| Ollama Cloud | [API keys](https://ollama.com/settings/keys) · [Cloud](https://docs.ollama.com/cloud) |
| LM Studio local | [OpenAI compat](https://lmstudio.ai/docs/developer/openai-compat) · [Auth tokens](https://lmstudio.ai/docs/developer/core/authentication) |
| LM Studio cloud / remote | [LM Link](https://lmstudio.ai/docs/lmlink/basics) · [Bionic models](https://lmstudio.ai/docs/bionic/models) |
| Hugging Face | [Access tokens](https://huggingface.co/settings/tokens) · [Inference Providers](https://huggingface.co/docs/inference-providers/en/index) |
| OpenCode Zen | [Auth / API key](https://opencode.ai/auth) · [Zen](https://opencode.ai/docs/zen/) |

Refreshing a target or source opens a report with **Copy merge prompt** and **Open in AI chat**. Blocks you detached stay on the canvas.

**Run Test** after any AI pass. See [Tests and export](tests-and-export.md).
