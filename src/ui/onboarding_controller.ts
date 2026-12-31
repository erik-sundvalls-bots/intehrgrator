/**
 * Onboarding welcome card and Compare-with-answer dialog controller (Wave 4).
 */
import type { MappingSlot } from "../types/mod.ts";
import { diffSlotsAgainstReference, installDialogLightDismissFallback } from "./answer_compare.ts";

const ONBOARDING_DISMISSED_KEY = "intehrgrator.onboardingDismissed.v1";

export interface OnboardingControllerDeps {
  isTestModeUrl: boolean;
  showOnboardingUrl: boolean;
  hasWorkspaceContent: () => boolean;
  getAnswerSetMappingUrl: () => string | null;
  fetchText: (url: string) => Promise<string>;
  getCurrentSlots: () => readonly MappingSlot[];
  extractReferenceSlots: (refDocJson: unknown) => readonly MappingSlot[];
  formatSummary: (counts: { matched: number; diff: number; missing: number }) => string;
  navigateToSlot: (slotId: string) => void;
  setStatusMessage: (msg: string) => void;
  subscribe: (fn: () => void) => void;
}

export interface OnboardingControllerHandle {
  updateOnboardingCardVisibility: () => void;
  updateCompareAnswerButton: () => void;
}

function isOnboardingDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(ONBOARDING_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function initOnboardingController(
  deps: OnboardingControllerDeps,
): OnboardingControllerHandle {
  const updateOnboardingCardVisibility = (): void => {
    const card = document.getElementById("onboarding-welcome-card");
    if (!card) return;
    const suppressedByTest = deps.isTestModeUrl && !deps.showOnboardingUrl;
    card.hidden = suppressedByTest || isOnboardingDismissed() || deps.hasWorkspaceContent();
  };

  const updateCompareAnswerButton = (): void => {
    const btn = document.getElementById("btn-compare-answer");
    if (!btn) return;
    btn.hidden = !deps.getAnswerSetMappingUrl();
  };

  const openAnswerCompareDialog = async (): Promise<void> => {
    const mappingUrl = deps.getAnswerSetMappingUrl();
    const dialog = document.getElementById("dialog-answer-compare") as HTMLDialogElement | null;
    const summaryEl = document.getElementById("answer-compare-summary");
    const listEl = document.getElementById("answer-compare-list");
    if (!mappingUrl || !dialog || !summaryEl || !listEl) return;
    try {
      const text = await deps.fetchText(mappingUrl);
      const refDoc = JSON.parse(text) as unknown;
      const refSlots = deps.extractReferenceSlots(refDoc);
      const diff = diffSlotsAgainstReference(deps.getCurrentSlots(), refSlots);
      summaryEl.textContent = deps.formatSummary({
        matched: diff.matched,
        diff: diff.different,
        missing: diff.missing,
      });
      listEl.replaceChildren();
      for (const row of diff.rows) {
        const el = document.createElement("div");
        el.className = "answer-compare-row";
        const badge = document.createElement("span");
        badge.className = `answer-compare-badge answer-compare-badge--${row.kind}`;
        badge.textContent = row.kind === "matched" ? "✓" : row.kind === "different" ? "≠" : "○";
        const body = document.createElement("div");
        const label = document.createElement("div");
        label.textContent = row.slotId.split("/").slice(-2).join(" / ");
        label.title = row.slotId;
        body.append(label);
        const expr = document.createElement("div");
        expr.className = "answer-compare-expr";
        expr.textContent = row.kind === "matched"
          ? row.yours
          : row.kind === "different"
          ? `yours: ${row.yours} | ref: ${row.reference}`
          : `ref: ${row.reference}`;
        body.append(expr);
        const goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "example-validation-action-btn";
        goBtn.textContent = "→";
        goBtn.title = row.slotId;
        goBtn.addEventListener("click", () => {
          dialog.close();
          deps.navigateToSlot(row.slotId);
        });
        el.append(badge, body, goBtn);
        listEl.append(el);
      }
      dialog.showModal();
    } catch (err) {
      deps.setStatusMessage(
        `Compare with answer failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  document.getElementById("btn-onboarding-example")?.addEventListener("click", () => {
    (document.getElementById("btn-example-sets") as HTMLButtonElement | null)?.click();
  });
  document.getElementById("btn-onboarding-load-own")?.addEventListener("click", () => {
    (document.getElementById("btn-load-schema") as HTMLButtonElement | null)?.click();
  });
  document.getElementById("btn-onboarding-dismiss")?.addEventListener("click", () => {
    try {
      globalThis.localStorage?.setItem(ONBOARDING_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage access errors.
    }
    updateOnboardingCardVisibility();
  });
  const compareDialog = document.getElementById("dialog-answer-compare") as HTMLDialogElement | null;
  if (compareDialog) installDialogLightDismissFallback(compareDialog);
  document.getElementById("btn-compare-answer")?.addEventListener("click", () => {
    void openAnswerCompareDialog();
  });
  deps.subscribe(() => {
    updateOnboardingCardVisibility();
    updateCompareAnswerButton();
  });
  updateOnboardingCardVisibility();
  updateCompareAnswerButton();

  return { updateOnboardingCardVisibility, updateCompareAnswerButton };
}
