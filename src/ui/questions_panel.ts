/**
 * Lower-pane Questions (? N) tab panel (§4.8.6) for reviewing and answering
 * structured AI -> Human questions, optionally persisting answers as project
 * conventions (appended to `mapping/BACKGROUND.md` in file projects).
 */
import type { ProjectQuestion } from "../types/mod.ts";

export interface QuestionsPanelCallbacks {
  getQuestions: () => ProjectQuestion[];
  onAnswer: (
    id: string,
    answer: string,
    options: { persistAsConvention: boolean; status: "answered" | "dismissed" },
  ) => void;
  onJumpToSlot?: (slotId: string) => void;
}

export interface QuestionsPanelController {
  refresh(): void;
}

export function mountQuestionsPanel(
  container: HTMLElement,
  callbacks: QuestionsPanelCallbacks,
): QuestionsPanelController {
  function refresh(): void {
    const questions = callbacks.getQuestions();
    container.replaceChildren();
    if (!questions.length) {
      const empty = document.createElement("div");
      empty.className = "questions-empty";
      empty.textContent = "No AI questions yet. Ambiguous decisions logged by AI agents appear here.";
      container.append(empty);
      return;
    }

    const sorted = [...questions].sort((a, b) => {
      if (a.status === "open" && b.status !== "open") return -1;
      if (a.status !== "open" && b.status === "open") return 1;
      return b.askedAt.localeCompare(a.askedAt);
    });

    for (const q of sorted) {
      const card = document.createElement("article");
      card.className = `question-card question-card--${q.status}`;
      card.dataset.questionId = q.id;

      const head = document.createElement("div");
      head.className = "question-card-head";
      const badge = document.createElement("span");
      badge.className = `question-status-badge question-status-badge--${q.status}`;
      badge.textContent = q.status === "open" ? "Open" : q.status === "answered" ? "Answered" : "Dismissed";
      head.append(badge);

      if (q.slotId && callbacks.onJumpToSlot) {
        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.className = "example-validation-action-btn";
        jumpBtn.textContent = "→ Go to slot";
        jumpBtn.title = q.slotId;
        jumpBtn.addEventListener("click", () => callbacks.onJumpToSlot?.(q.slotId!));
        head.append(jumpBtn);
      }

      if (q.confidence !== undefined) {
        const conf = document.createElement("span");
        conf.className = "question-meta";
        conf.textContent = `${q.confidence}% confidence`;
        head.append(conf);
      }
      if (q.askedBy) {
        const by = document.createElement("span");
        by.className = "question-meta";
        by.textContent = `by ${q.askedBy}`;
        head.append(by);
      }
      card.append(head);

      const text = document.createElement("div");
      text.className = "question-text";
      text.textContent = q.question;
      card.append(text);

      if (q.context) {
        const ctx = document.createElement("div");
        ctx.className = "question-context";
        ctx.textContent = q.context;
        card.append(ctx);
      }

      if (q.proposedDefault) {
        const def = document.createElement("div");
        def.className = "question-default";
        def.textContent = `Current default: ${q.proposedDefault}`;
        card.append(def);
      }

      if (q.status === "open") {
        const controls = document.createElement("div");
        controls.className = "question-controls";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "question-answer-input";
        input.placeholder = "Type answer…";
        input.value = q.proposedDefault ?? "";
        input.setAttribute("aria-label", `Answer for: ${q.question}`);

        if (q.options?.length) {
          const optRow = document.createElement("div");
          optRow.className = "question-options";
          for (const opt of q.options) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "tm-pop-recent-chip";
            chip.textContent = opt;
            chip.addEventListener("click", () => {
              input.value = opt;
              input.focus();
            });
            optRow.append(chip);
          }
          controls.append(optRow);
        }

        const actionRow = document.createElement("div");
        actionRow.className = "question-action-row";

        const convLabel = document.createElement("label");
        convLabel.className = "question-conv-check";
        const convCb = document.createElement("input");
        convCb.type = "checkbox";
        convCb.checked = true;
        convLabel.append(convCb, document.createTextNode(" Save as project convention"));

        const answerBtn = document.createElement("button");
        answerBtn.type = "button";
        answerBtn.className = "pane-btn pane-btn-primary";
        answerBtn.textContent = "Answer";
        answerBtn.addEventListener("click", () => {
          const ans = input.value.trim();
          if (!ans) return;
          callbacks.onAnswer(q.id, ans, {
            persistAsConvention: convCb.checked,
            status: "answered",
          });
          refresh();
        });

        const dismissBtn = document.createElement("button");
        dismissBtn.type = "button";
        dismissBtn.className = "pane-btn";
        dismissBtn.textContent = "Dismiss";
        dismissBtn.addEventListener("click", () => {
          callbacks.onAnswer(q.id, input.value.trim() || "Dismissed", {
            persistAsConvention: false,
            status: "dismissed",
          });
          refresh();
        });

        actionRow.append(input, convLabel, answerBtn, dismissBtn);
        controls.append(actionRow);
        card.append(controls);
      } else if (q.answer) {
        const ans = document.createElement("div");
        ans.className = "question-answered-text";
        ans.textContent = `Answer: ${q.answer}${q.persistAsConvention ? " (saved as convention)" : ""}`;
        card.append(ans);
      }

      container.append(card);
    }
  }

  return { refresh };
}
