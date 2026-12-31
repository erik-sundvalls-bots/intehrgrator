/**
 * Slot Inspector panel (§4.5): follows the selected or armed slot in every editor
 * mode (Total Blockly, Scoped Blockly, Mapping Spec, Treemap) and exposes live
 * active-example values, ranked source candidates (#409), value-set hints,
 * validation messages, and Copy / Paste / Map siblings reuse actions.
 */
import type { CandidateSuggestion } from "../treemap/lexical_match.ts";

export interface SlotInspectorData {
  slotId: string;
  label: string;
  breadcrumb: string;
  rmType: string;
  mandatory: boolean;
  expression: string;
  liveValue?: string;
  candidates: Array<CandidateSuggestion & { sampleValue?: string }>;
  recentSources: Array<{ path: string; sampleValue?: string }>;
  hintSummary?: string;
  validationMessages: string[];
  hasCopiedMapping: boolean;
  canMapSiblings: boolean;
  aiReview?: {
    confidence?: number;
    note?: string;
    outcome?: string;
    reviewedBy?: string;
  };
}

export interface SlotInspectorCallbacks {
  getData: () => SlotInspectorData | null;
  onBindSource: (slotId: string, sourcePath: string) => void;
  onArmSlot: (slotId: string) => void;
  onOpenHints: (slotId: string) => void;
  onCopyMapping: (slotId: string) => void;
  onPasteMapping: (slotId: string) => void;
  onMapSiblings: (slotId: string) => void;
  onAcceptAi?: (slotId: string) => void;
  onRejectAi?: (slotId: string) => void;
  onAskAi?: (slotId: string) => void;
}

export interface SlotInspectorController {
  refresh(): void;
}

export function mountSlotInspector(
  container: HTMLElement,
  callbacks: SlotInspectorCallbacks,
): SlotInspectorController {
  function refresh(): void {
    const data = callbacks.getData();
    container.replaceChildren();
    if (!data) {
      const empty = document.createElement("div");
      empty.className = "slot-inspector-empty";
      empty.textContent = "Select or arm any target slot to inspect candidates, live example values, and reuse actions.";
      container.append(empty);
      return;
    }

    const head = document.createElement("div");
    head.className = "slot-inspector-head";
    const titleBox = document.createElement("div");
    titleBox.className = "slot-inspector-title-box";
    const title = document.createElement("strong");
    title.className = "slot-inspector-title";
    title.textContent = data.label;
    const crumb = document.createElement("span");
    crumb.className = "slot-inspector-crumb";
    crumb.textContent = `${data.breadcrumb} · ${data.rmType} · ${data.mandatory ? "Mandatory" : "Optional"}`;
    crumb.title = data.slotId;
    titleBox.append(title, crumb);

    const actions = document.createElement("div");
    actions.className = "slot-inspector-actions";
    const mkBtn = (label: string, onClick: () => void, opts?: { disabled?: boolean; title?: string; cls?: string }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pane-btn${opts?.cls ? ` ${opts.cls}` : ""}`;
      btn.textContent = label;
      if (opts?.disabled) btn.disabled = true;
      if (opts?.title) btn.title = opts.title;
      btn.addEventListener("click", onClick);
      return btn;
    };
    actions.append(
      mkBtn("Arm", () => callbacks.onArmSlot(data.slotId), { title: "Arm this slot for Click-to-Map" }),
      mkBtn("Copy", () => callbacks.onCopyMapping(data.slotId), {
        disabled: !data.expression,
        title: "Copy mapping expression",
      }),
      mkBtn("Paste", () => callbacks.onPasteMapping(data.slotId), {
        disabled: !data.hasCopiedMapping,
        title: "Paste copied mapping into this slot",
      }),
      mkBtn("Map siblings like this…", () => callbacks.onMapSiblings(data.slotId), {
        disabled: !data.canMapSiblings,
        title: "Pair unmapped sibling slots with matching sibling source fields",
      }),
    );
    if (callbacks.onAskAi) {
      actions.append(
        mkBtn("→ AI chat", () => callbacks.onAskAi?.(data.slotId), { title: "Ask AI about this slot" }),
      );
    }
    head.append(titleBox, actions);
    container.append(head);

    const binding = document.createElement("div");
    binding.className = "slot-inspector-binding";
    const exprLabel = document.createElement("span");
    exprLabel.className = "slot-inspector-label";
    exprLabel.textContent = "Binding: ";
    const exprCode = document.createElement("code");
    exprCode.className = "slot-inspector-code";
    exprCode.textContent = data.expression || "(unmapped)";
    binding.append(exprLabel, exprCode);
    if (data.liveValue !== undefined) {
      const live = document.createElement("span");
      live.className = "slot-inspector-live";
      live.textContent = `= ${data.liveValue}`;
      binding.append(live);
    }
    container.append(binding);

    if (data.aiReview && !data.aiReview.outcome) {
      const aiRow = document.createElement("div");
      aiRow.className = "slot-inspector-ai";
      const pct = data.aiReview.confidence !== undefined ? `${data.aiReview.confidence}% ` : "";
      const txt = document.createElement("span");
      txt.textContent = `✦ AI unreviewed ${pct}${data.aiReview.note ? `— ${data.aiReview.note}` : ""}`;
      aiRow.append(txt);
      if (callbacks.onAcceptAi) {
        aiRow.append(
          mkBtn("✓ Accept & Next", () => callbacks.onAcceptAi!(data.slotId), {
            cls: "slot-inspector-btn--accept",
          }),
        );
      }
      if (callbacks.onRejectAi) {
        aiRow.append(
          mkBtn("✕ Reject & Next", () => callbacks.onRejectAi!(data.slotId), {
            cls: "slot-inspector-btn--reject",
          }),
        );
      }
      container.append(aiRow);
    }

    if (data.validationMessages.length) {
      const valBox = document.createElement("div");
      valBox.className = "slot-inspector-validation";
      for (const msg of data.validationMessages) {
        const line = document.createElement("div");
        line.textContent = `⚠ ${msg}`;
        valBox.append(line);
      }
      container.append(valBox);
    }

    if (data.hintSummary) {
      const hintRow = document.createElement("div");
      hintRow.className = "slot-inspector-hint";
      hintRow.textContent = `💡 ${data.hintSummary} `;
      hintRow.append(mkBtn("Open Hints", () => callbacks.onOpenHints(data.slotId)));
      container.append(hintRow);
    }

    const cols = document.createElement("div");
    cols.className = "slot-inspector-cols";

    const candCol = document.createElement("div");
    candCol.className = "slot-inspector-col";
    const candHead = document.createElement("div");
    candHead.className = "slot-inspector-subhead";
    candHead.textContent = `Source candidates (${data.candidates.length})`;
    candCol.append(candHead);
    if (!data.candidates.length) {
      const none = document.createElement("div");
      none.className = "slot-inspector-muted";
      none.textContent = "Load a source schema or example instance to see ranked matches.";
      candCol.append(none);
    } else {
      for (const cand of data.candidates.slice(0, 8)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "slot-inspector-cand";
        const pct = document.createElement("span");
        pct.className = "slot-inspector-cand-pct";
        pct.textContent = `${cand.likelihoodPct}%`;
        const pathEl = document.createElement("span");
        pathEl.className = "slot-inspector-cand-path";
        pathEl.textContent = cand.sourcePath;
        pathEl.title = cand.sourcePath;
        btn.append(pct, pathEl);
        if (cand.sampleValue !== undefined) {
          const valEl = document.createElement("span");
          valEl.className = "slot-inspector-cand-sample";
          valEl.textContent = `= ${cand.sampleValue}`;
          btn.append(valEl);
        }
        btn.addEventListener("click", () => callbacks.onBindSource(data.slotId, cand.sourcePath));
        candCol.append(btn);
      }
    }
    cols.append(candCol);

    if (data.recentSources.length) {
      const recCol = document.createElement("div");
      recCol.className = "slot-inspector-col slot-inspector-col--recent";
      const recHead = document.createElement("div");
      recHead.className = "slot-inspector-subhead";
      recHead.textContent = "Recent sources";
      recCol.append(recHead);
      for (const rec of data.recentSources.slice(0, 6)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "slot-inspector-cand";
        const p = document.createElement("span");
        p.className = "slot-inspector-cand-path";
        p.textContent = rec.path;
        p.title = rec.path;
        btn.append(p);
        if (rec.sampleValue !== undefined) {
          const valEl = document.createElement("span");
          valEl.className = "slot-inspector-cand-sample";
          valEl.textContent = `= ${rec.sampleValue}`;
          btn.append(valEl);
        }
        btn.addEventListener("click", () => callbacks.onBindSource(data.slotId, rec.path));
        recCol.append(btn);
      }
      cols.append(recCol);
    }

    container.append(cols);
  }

  return { refresh };
}
