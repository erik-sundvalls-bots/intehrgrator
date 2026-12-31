# intEHRgrator Mapping Rules

- Call `get_snapshot` first to read `revision`, `aiGuessworkLevel` (default: `autonomous`), `openQuestions`, and `reviewSummary`.
- Read `mapping/BACKGROUND.md` and call `list_questions` before asking new questions; do not re-ask answered conventions.
- Under `autonomous`, map every plausible target slot with explicit `confidence` (0–100) and risk-focused `note`s, logging non-blocking ambiguities via `ask_question` with a `proposedDefault`.
- Under `balanced`, auto-map clear and moderate matches while logging genuine clinical or structural ambiguities.
- Under `cautious`, map only high-confidence exact or near-exact matches and defer uncertain slots via `ask_question`.
- Run `run_test` and check `outputValidation` and `list_constraint_warnings` after mapping.
- Never mark your own work reviewed (`outcome: "reviewed"` / `reviewedBy: "human"` are strictly reserved for human UI actions).
