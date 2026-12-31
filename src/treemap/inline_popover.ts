/**
 * Anchored Lean Inline Mapping Card for Treemap Overview (Decision 2C, Phase A + B).
 *
 * Focuses on the 90% fast-path directly inside Treemap Overview:
 * - 2 modes: `Source` (with 2-click Click-to-Map from Source Pane, drag/drop,
 *   pre-filled existing binding, and inline `DV_QUANTITY` units) and
 *   `Constant` (datatype-aware: terminology inputs for `DV_CODED_TEXT`,
 *   boolean select for `DV_BOOLEAN`, number + units for `DV_QUANTITY`, text).
 * - Shows any already AI-suggested mapping (path/summary, confidence, rationale,
 *   `✓ Accept` / `✕ Reject`) and a unified scrollable **Candidate suggestions**
 *   list with likelihood percentages (fed by AI suggestions, on-demand lexical
 *   search over loaded source fields, or future candidate providers).
 * - `🔍 Lexical search` button and `✦ Ask AI` button (opens AI chat pane with a
 *   Context Chip + starter mapping-help prompt for this leaf).
 * - 1-click template Value-set hint chips (allowed codes, ordinals, strings, units).
 * - Complex-logic overwrite guardrails & one-click escalation to Scoped Blockly.
 */
import type { BlocklyWorkspaceJson } from "../core/slice_engine.ts";
import type { ValueSetHint } from "../core/hints/value_set_hint.ts";
import {
  acceptAiSuggestion,
  canHaveNullFlavour,
  canHaveNullReason,
  clearMapping,
  isComplexMapping,
  readLeafMappingFromJson,
  rejectAiSuggestion,
  setCodedTextSourceBinding,
  setLiteralValue,
  setNullFlavour,
  setQuantityUnits,
  setSourceBinding,
  setTerminologyBinding,
  switchTextSlotRmTypeInJson,
} from "../core/json_patch_helpers.ts";
import { termSetById } from "../core/openehr_term_catalog.ts";
import type { TreemapDatum } from "./hierarchy.ts";
import { type CandidateSuggestion, scoreLexicalCandidates } from "./lexical_match.ts";
import { blendHybridCandidates, type EmbeddingProgress, type SemanticSearchHit } from "../core/semantic/vector_index.ts";

export interface SourceFieldOption {
  path: string;
  label: string;
  type?: string;
  description?: string;
  parentLabels?: string[];
  sampleValues?: string[];
}

export interface InlinePopoverLabels {
  accept: string;
  reject: string;
  lexicalSearch: string;
  semanticSearch: string;
  askAi: string;
  candidatesHeading: (n: number) => string;
  tabSource: string;
  tabConstant: string;
  tabConstantCode: string;
  tabNullFlavour: string;
  applySource: string;
  applyConstant: string;
  applyTerminology: string;
  applyNullFlavour: string;
  clear: string;
  editScoped: string;
  applyAndNext: string;
  acceptAndNext: string;
  recentSourcesHeading: string;
}

const DEFAULT_POPOVER_LABELS: InlinePopoverLabels = {
  accept: "✓ Accept",
  reject: "✕ Reject",
  lexicalSearch: "🔍 Lexical search",
  semanticSearch: "🧠 Semantic",
  askAi: "→ AI chat",
  candidatesHeading: (n) => `Candidate suggestions (${n})`,
  tabSource: "Source",
  tabConstant: "Constant",
  tabConstantCode: "Constant / Code",
  tabNullFlavour: "Null flavour",
  applySource: "Apply Source Binding",
  applyConstant: "Apply Constant",
  applyTerminology: "Apply Terminology Binding",
  applyNullFlavour: "Apply Null Flavour",
  clear: "Clear",
  editScoped: "Edit in Scoped Blockly →",
  applyAndNext: "Apply & Next ▸",
  acceptAndNext: "✓ Accept & Next",
  recentSourcesHeading: "Recent sources",
};

export interface InlinePopoverCallbacks {
  getCanonicalState: () => BlocklyWorkspaceJson;
  getSourceFields: () => SourceFieldOption[];
  getRecentSourcePaths?: () => string[];
  getValueSetHint?: (slotId: string) => ValueSetHint | undefined;
  /** Optional parent clinical labels for better lexical/semantic matching & AI help prompts. */
  getParentLabels?: (datum: TreemapDatum) => string[];
  /** Optional already-known AI/candidate mapping suggestions for this slot. */
  getAiSuggestions?: (datum: TreemapDatum) => CandidateSuggestion[];
  /** Optional local in-browser EmbeddingGemma semantic search over source fields (#399). */
  onSemanticSearch?: (
    datum: TreemapDatum,
    fields: readonly SourceFieldOption[],
    onProgress: (p: EmbeddingProgress) => void,
  ) => Promise<SemanticSearchHit[]>;
  /** Optional localized UI labels. */
  getLabels?: () => Partial<InlinePopoverLabels>;
  /** Send a mapping-help starter prompt + target Context Chip to the AI chat pane. */
  onAskAiChat?: (
    datum: TreemapDatum,
    context: { existingPath?: string; candidates: CandidateSuggestion[] },
  ) => void;
  /** Optional callback to advance to the next slot after Apply & Next / Accept & Next (#411). */
  onAdvanceNext?: (fromDatum: TreemapDatum) => void;
  onApplyPatch: (nextDoc: BlocklyWorkspaceJson, summary: string) => void;
  onEscalateToBlockly: (nodeId: string) => void;
}

export interface InlinePopoverController {
  open(datum: TreemapDatum, anchorEl: HTMLElement): void;
  /** Bind a clicked Source Pane XPath directly into the currently open leaf card. */
  applySourceFromClick(xpath: string): boolean;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

type PopoverTab = "source" | "constant" | "null_flavour";

function confidenceBandClass(pct: number): string {
  if (pct >= 75) return "tm-pop-cand-pct--high";
  if (pct >= 45) return "tm-pop-cand-pct--mid";
  return "tm-pop-cand-pct--low";
}

export function createTreemapInlinePopover(
  _host: HTMLElement,
  callbacks: InlinePopoverCallbacks,
): InlinePopoverController {
  const el = document.createElement("div");
  el.className = "tm-inline-popover";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Inline mapping editor");
  el.hidden = true;
  (document.body ?? _host).append(el);

  let activeDatum: TreemapDatum | null = null;
  let activeAnchor: HTMLElement | null = null;
  let activeTab: PopoverTab = "source";
  let selectedNullFlavourCode = "271";
  let confirmOverwrite = false;
  let currentUnitsInput: HTMLInputElement | null = null;
  let focusedCodedInput: HTMLInputElement | null = null;
  let activeAssistMode: "none" | "lexical" | "semantic" = "none";
  let lexicalResults: CandidateSuggestion[] | null = null;
  let lexicalRan = false;
  let semanticHits: SemanticSearchHit[] | null = null;
  let semanticRan = false;
  let semanticBusy = false;
  let semanticStatusText: string | null = null;
  let semanticErrorText: string | null = null;
  let semanticReqToken = 0;
  let userDragged = false;
  let dragState: { startX: number; startY: number; origLeft: number; origTop: number } | null = null;

  const syncResizedClass = () => {
    if (el.hidden) return;
    // CSS `resize: both` sets inline `style.height` when the user drags the resize grip.
    el.classList.toggle("tm-inline-popover--resized", Boolean(el.style.height));
  };
  const resizeObserver = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => syncResizedClass())
    : null;
  resizeObserver?.observe(el);

  const onDocKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !el.hidden) {
      close();
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragState || el.hidden) return;
    const vw = globalThis.innerWidth || 1200;
    const vh = globalThis.innerHeight || 800;
    const popW = el.offsetWidth || 440;
    const popH = el.offsetHeight || 320;
    const nextLeft = Math.max(
      12,
      Math.min(vw - Math.min(popW, vw - 24) - 12, dragState.origLeft + (e.clientX - dragState.startX)),
    );
    const minTop = topToolbarBoundary();
    const nextTop = Math.max(
      minTop,
      Math.min(vh - Math.min(popH, vh - minTop - 12) - 12, dragState.origTop + (e.clientY - dragState.startY)),
    );
    el.style.left = `${Math.round(nextLeft)}px`;
    el.style.top = `${Math.round(nextTop)}px`;
    userDragged = true;
  };
  const onPointerUp = () => {
    dragState = null;
  };
  const onWindowResize = () => {
    if (!el.hidden) clampPosition();
  };
  document.addEventListener("keydown", onDocKeyDown);
  globalThis.addEventListener("pointermove", onPointerMove);
  globalThis.addEventListener("pointerup", onPointerUp);
  globalThis.addEventListener("resize", onWindowResize);

  function close(): void {
    el.hidden = true;
    activeDatum = null;
    activeAnchor = null;
    confirmOverwrite = false;
    currentUnitsInput = null;
    focusedCodedInput = null;
    activeAssistMode = "none";
    lexicalResults = null;
    lexicalRan = false;
    semanticHits = null;
    semanticRan = false;
    semanticBusy = false;
    semanticStatusText = null;
    semanticErrorText = null;
    semanticReqToken++;
    userDragged = false;
    dragState = null;
  }

  function topToolbarBoundary(): number {
    const margin = 12;
    const tb = document.querySelector(".toolbar.menubar");
    const bottom = tb ? tb.getBoundingClientRect().bottom : 0;
    return Math.max(margin, Math.ceil(bottom + 6));
  }

  function clampPosition(): void {
    if (el.hidden) return;
    const vw = globalThis.innerWidth || 1200;
    const vh = globalThis.innerHeight || 800;
    const margin = 12;
    const minTop = topToolbarBoundary();
    const popW = Math.min(el.offsetWidth || 440, vw - margin * 2);
    const popH = Math.min(el.offsetHeight || 340, vh - minTop - margin);

    if (userDragged) {
      const curLeft = parseFloat(el.style.left) || margin;
      const curTop = parseFloat(el.style.top) || minTop;
      el.style.left = `${Math.round(Math.max(margin, Math.min(vw - popW - margin, curLeft)))}px`;
      el.style.top = `${Math.round(Math.max(minTop, Math.min(vh - popH - margin, curTop)))}px`;
      return;
    }

    if (!activeAnchor) return;
    const anchorRect = activeAnchor.getBoundingClientRect();
    const hostRect = _host.getBoundingClientRect();
    let left = anchorRect.left + 8;
    // Prefer staying horizontally inside the treemap column on initial open so
    // the adjacent Source Schema tree remains unobstructed for 2-click Click-to-Map
    // (the user can still drag or resize the popover freely across the full viewport).
    const minLeft = hostRect.width >= popW + 16 ? Math.max(margin, hostRect.left + 8) : margin;
    const maxLeft = hostRect.width >= popW + 16
      ? Math.min(vw - popW - margin, hostRect.right - popW - 8)
      : vw - popW - margin;
    left = Math.max(minLeft, Math.min(maxLeft, left));

    // Vertically use the viewport below the menubar (never overlapping the top toolbar).
    let top = anchorRect.bottom + 6;
    if (top + popH > vh - margin && anchorRect.top - popH - 6 >= minTop) {
      top = anchorRect.top - popH - 6;
    }
    top = Math.max(minTop, Math.min(vh - popH - margin, top));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function applyWithGuard(
    mutate: (doc: BlocklyWorkspaceJson) => BlocklyWorkspaceJson,
    summary: string,
    keepOpen = false,
  ): boolean {
    if (!activeDatum) return false;
    const doc = callbacks.getCanonicalState();
    const guard = isComplexMapping(doc, activeDatum.id);
    if (guard.complex && !confirmOverwrite) return false;
    const next = mutate(doc);
    callbacks.onApplyPatch(next, summary);
    if (!keepOpen) close();
    return true;
  }

  function collectCandidates(
    datum: TreemapDatum,
    existingSourcePath: string | undefined,
  ): CandidateSuggestion[] {
    const merged: CandidateSuggestion[] = [];
    const seen = new Set<string>();

    const push = (cand: CandidateSuggestion) => {
      const key = `${cand.origin}:${cand.sourcePath}`;
      if (!cand.sourcePath.trim() || seen.has(key)) return;
      seen.add(key);
      merged.push(cand);
    };

    // 1. Any already AI-suggested mapping directly on this datum (if not already provided externally).
    const externalAi = callbacks.getAiSuggestions?.(datum) ?? [];
    for (const c of externalAi) push(c);
    if (datum.hasAiDraft) {
      const aiPath = existingSourcePath || datum.mappingSummary;
      if (aiPath && !externalAi.some((c) => c.sourcePath === aiPath)) {
        push({
          sourcePath: aiPath,
          likelihoodPct: typeof datum.aiConfidence === "number" ? datum.aiConfidence : 75,
          origin: "ai",
          reason: datum.aiNote || "AI draft on this slot",
        });
      }
    }

    // 2. Active assist search mode: pure lexical when Lexical is selected,
    //    or hybrid semantic+lexical when Semantic is selected.
    if (activeAssistMode === "semantic" && semanticHits && semanticHits.length > 0) {
      const combined = blendHybridCandidates(semanticHits, lexicalResults ?? [], 20);
      for (const c of combined) {
        if (merged.some((m) => m.sourcePath === c.sourcePath)) continue;
        push(c);
      }
    } else if (activeAssistMode === "lexical" && lexicalResults) {
      for (const c of lexicalResults) {
        if (merged.some((m) => m.sourcePath === c.sourcePath)) continue;
        push(c);
      }
    }

    return merged;
  }

  function renderContent(): void {
    if (!activeDatum) return;
    const datum = activeDatum;
    const doc = callbacks.getCanonicalState();
    const guard = isComplexMapping(doc, datum.id);
    const existing = readLeafMappingFromJson(doc, datum.id);
    const sourceFields = callbacks.getSourceFields();
    const hint = datum.slotId ? callbacks.getValueSetHint?.(datum.slotId) : undefined;
    const rmType = datum.valueRmType || "DV_TEXT";
    const upper = rmType.toUpperCase();
    const templateUpper = (datum.templateValueRmType || "").toUpperCase();
    const canSwitchTextType = !datum.id.includes("::") &&
      (templateUpper === "DV_TEXT" || upper === "DV_TEXT");
    const blocked = guard.complex && !confirmOverwrite;
    const candidates = collectCandidates(datum, existing.sourcePath);
    currentUnitsInput = null;
    focusedCodedInput = null;

    el.replaceChildren();

    // Header (draggable across the viewport; bottom-right corner is resizable)
    const header = document.createElement("div");
    header.className = "tm-pop-header";
    header.title = "Drag to move · drag bottom-right corner to resize";
    header.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest("button, select")) return;
      const rect = el.getBoundingClientRect();
      dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
      };
      e.preventDefault();
    });
    const titleWrap = document.createElement("div");
    titleWrap.className = "tm-pop-title-wrap";
    const h3 = document.createElement("h4");
    h3.className = "tm-pop-title";
    h3.textContent = datum.label;
    const meta = document.createElement("div");
    meta.className = "tm-pop-meta";
    if (canSwitchTextType) {
      const rmSelect = document.createElement("select");
      rmSelect.className = "tm-pop-rm-select";
      rmSelect.dataset.tmPopRmSwitch = "1";
      rmSelect.setAttribute("aria-label", "Switch between DV_TEXT and DV_CODED_TEXT");
      rmSelect.title = "openEHR DV_TEXT slots also accept DV_CODED_TEXT — switch datatype";
      rmSelect.disabled = blocked;
      for (const optVal of ["DV_TEXT", "DV_CODED_TEXT"] as const) {
        const opt = document.createElement("option");
        opt.value = optVal;
        opt.textContent = optVal;
        if (upper === optVal) opt.selected = true;
        rmSelect.append(opt);
      }
      rmSelect.addEventListener("change", () => {
        const nextRm = rmSelect.value === "DV_CODED_TEXT" ? "DV_CODED_TEXT" : "DV_TEXT";
        if (nextRm === upper) return;
        const ok = applyWithGuard(
          (d) => switchTextSlotRmTypeInJson(d, datum.id, nextRm),
          `Switch ${datum.label} to ${nextRm}`,
          true,
        );
        if (ok && activeDatum) {
          activeDatum = {
            ...activeDatum,
            valueRmType: nextRm,
            templateValueRmType: activeDatum.templateValueRmType || "DV_TEXT",
          };
          renderContent();
          clampPosition();
        }
      });
      meta.append(
        rmSelect,
        document.createTextNode(
          ` · ${datum.mandatory ? "Mandatory (1..*)" : "Optional (0..*)"} · ${datum.status}`,
        ),
      );
    } else {
      meta.textContent = `${rmType} · ${datum.mandatory ? "Mandatory (1..*)" : "Optional (0..*)"} · ${datum.status}`;
    }
    titleWrap.append(h3, meta);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tm-pop-close";
    closeBtn.setAttribute("aria-label", "Close inline editor");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", close);
    header.append(titleWrap, closeBtn);
    el.append(header);

    if (datum.slotId) {
      const pathEl = document.createElement("div");
      pathEl.className = "tm-pop-path";
      pathEl.textContent = datum.slotId;
      el.append(pathEl);
    }

    const labels: InlinePopoverLabels = {
      ...DEFAULT_POPOVER_LABELS,
      ...(callbacks.getLabels?.() ?? {}),
    };

    // AI draft triage bar (shows suggested expression/path + confidence + note + Accept/Reject)
    if (datum.hasAiDraft) {
      const aiBar = document.createElement("div");
      aiBar.className = "tm-pop-ai-bar";
      const infoWrap = document.createElement("div");
      infoWrap.className = "tm-pop-ai-info";
      const headline = document.createElement("div");
      const pct = datum.aiConfidence !== undefined ? `${datum.aiConfidence}% ` : "";
      headline.textContent = `✦ AI draft ${pct}${datum.aiNote ? `— ${datum.aiNote}` : ""}`;
      infoWrap.append(headline);
      const proposed = existing.sourcePath || datum.mappingSummary;
      if (proposed) {
        const exprLine = document.createElement("div");
        exprLine.className = "tm-pop-ai-expr";
        exprLine.textContent = `Suggested: ${proposed}${existing.units ? ` (${existing.units})` : ""}`;
        infoWrap.append(exprLine);
      }

      const btns = document.createElement("span");
      btns.className = "tm-pop-ai-btns";

      const acceptBtn = document.createElement("button");
      acceptBtn.type = "button";
      acceptBtn.className = "tm-pop-btn tm-pop-btn--accept";
      acceptBtn.dataset.tmPopAction = "accept-ai";
      acceptBtn.textContent = labels.accept;
      acceptBtn.addEventListener("click", () => {
        const next = acceptAiSuggestion(callbacks.getCanonicalState(), datum.id);
        callbacks.onApplyPatch(next, `Accept AI suggestion on ${datum.label}`);
        close();
      });

      btns.append(acceptBtn);

      if (callbacks.onAdvanceNext) {
        const acceptNextBtn = document.createElement("button");
        acceptNextBtn.type = "button";
        acceptNextBtn.className = "tm-pop-btn tm-pop-btn--accept tm-pop-btn--next";
        acceptNextBtn.dataset.tmPopAction = "accept-ai-next";
        acceptNextBtn.textContent = labels.acceptAndNext;
        acceptNextBtn.addEventListener("click", () => {
          const cur = datum;
          const next = acceptAiSuggestion(callbacks.getCanonicalState(), cur.id);
          callbacks.onApplyPatch(next, `Accept AI suggestion on ${cur.label}`);
          close();
          callbacks.onAdvanceNext?.(cur);
        });
        btns.append(acceptNextBtn);
      }

      const rejectBtn = document.createElement("button");
      rejectBtn.type = "button";
      rejectBtn.className = "tm-pop-btn tm-pop-btn--reject";
      rejectBtn.dataset.tmPopAction = "reject-ai";
      rejectBtn.textContent = labels.reject;
      rejectBtn.addEventListener("click", () => {
        const next = rejectAiSuggestion(callbacks.getCanonicalState(), datum.id);
        callbacks.onApplyPatch(next, `Reject AI suggestion on ${datum.label}`);
        close();
      });

      btns.append(rejectBtn);
      aiBar.append(infoWrap, btns);
      el.append(aiBar);
    }

    // Complex-logic guardrail banner
    if (guard.complex) {
      const banner = document.createElement("div");
      banner.className = "tm-pop-guard";
      banner.dataset.tmComplexGuard = "1";
      const msg = document.createElement("div");
      msg.textContent = `⚠ Complex Blockly logic (${guard.reason}). Edit in Scoped Blockly to preserve it.`;
      const checkLabel = document.createElement("label");
      checkLabel.className = "tm-pop-guard-check";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = confirmOverwrite;
      cb.addEventListener("change", () => {
        confirmOverwrite = cb.checked;
        renderContent();
      });
      checkLabel.append(cb, document.createTextNode(" Allow replacing complex logic from inline editor"));
      banner.append(msg, checkLabel);
      el.append(banner);
    }

    // Assist actions row: Lexical search + Semantic search (EmbeddingGemma) + → AI chat
    const assistBar = document.createElement("div");
    assistBar.className = "tm-pop-assist-bar";

    const lexBtn = document.createElement("button");
    lexBtn.type = "button";
    lexBtn.className = `tm-pop-btn tm-pop-assist-btn${activeAssistMode === "lexical" ? " active" : ""}`;
    lexBtn.dataset.tmPopAction = "lexical-search";
    lexBtn.setAttribute("aria-pressed", String(activeAssistMode === "lexical"));
    lexBtn.title = "Search loaded Source Schema / Example fields lexically for candidate matches";
    lexBtn.textContent = labels.lexicalSearch;
    lexBtn.addEventListener("click", () => {
      // Cancel any in-flight semantic search and switch cleanly to pure lexical hits.
      semanticReqToken++;
      semanticBusy = false;
      semanticStatusText = null;
      semanticErrorText = null;
      activeAssistMode = "lexical";
      const fields = callbacks.getSourceFields();
      const contextLabels = callbacks.getParentLabels?.(datum) ?? [];
      lexicalResults = scoreLexicalCandidates(
        { label: datum.label, contextLabels, rmType, slotId: datum.slotId },
        fields,
        20,
      );
      lexicalRan = true;
      renderContent();
      clampPosition();
    });
    assistBar.append(lexBtn);

    if (callbacks.onSemanticSearch) {
      const semBtn = document.createElement("button");
      semBtn.type = "button";
      semBtn.className = `tm-pop-btn tm-pop-assist-btn tm-pop-assist-btn--semantic${activeAssistMode === "semantic" ? " active" : ""}`;
      semBtn.dataset.tmPopAction = "semantic-search";
      semBtn.setAttribute("aria-pressed", String(activeAssistMode === "semantic"));
      semBtn.disabled = semanticBusy;
      semBtn.title = "Local in-browser multilingual semantic search using EmbeddingGemma (no data leaves browser)";
      semBtn.textContent = semanticBusy ? "⏳…" : labels.semanticSearch;
      semBtn.addEventListener("click", () => {
        activeAssistMode = "semantic";
        // Reuse cached semantic hits for this open leaf if already computed cleanly.
        if (semanticRan && semanticHits !== null && !semanticErrorText) {
          renderContent();
          clampPosition();
          return;
        }
        const fields = callbacks.getSourceFields();
        const myToken = ++semanticReqToken;
        semanticBusy = true;
        semanticErrorText = null;
        semanticStatusText = fields.length === 0
          ? "No source fields loaded."
          : "Loading EmbeddingGemma…";
        renderContent();
        clampPosition();
        if (fields.length === 0) {
          semanticBusy = false;
          semanticRan = true;
          semanticHits = [];
          renderContent();
          clampPosition();
          return;
        }
        // Also run lexical in parallel so hybrid blending works seamlessly when both match.
        if (!lexicalRan) {
          const contextLabels = callbacks.getParentLabels?.(datum) ?? [];
          lexicalResults = scoreLexicalCandidates(
            { label: datum.label, contextLabels, rmType, slotId: datum.slotId },
            fields,
            20,
          );
        }
        void callbacks.onSemanticSearch!(datum, fields, (p) => {
          if (myToken !== semanticReqToken || !activeDatum) return;
          semanticStatusText = p.message;
          const statusEl = el.querySelector<HTMLElement>("[data-tm-semantic-status]");
          if (statusEl) statusEl.textContent = p.message;
        }).then((hits) => {
          if (myToken !== semanticReqToken || !activeDatum) return;
          semanticHits = hits;
          semanticRan = true;
          semanticBusy = false;
          semanticStatusText = null;
          renderContent();
          clampPosition();
        }).catch((err) => {
          if (myToken !== semanticReqToken || !activeDatum) return;
          semanticBusy = false;
          semanticRan = true;
          semanticStatusText = null;
          semanticErrorText = err instanceof Error ? err.message : String(err);
          renderContent();
          clampPosition();
        });
      });
      assistBar.append(semBtn);
    }

    if (callbacks.onAskAiChat) {
      const askAiBtn = document.createElement("button");
      askAiBtn.type = "button";
      askAiBtn.className = "tm-pop-btn tm-pop-assist-btn tm-pop-assist-btn--ai";
      askAiBtn.dataset.tmPopAction = "ask-ai";
      askAiBtn.title = "Send a mapping help request starter prompt for this slot to the AI chat pane";
      askAiBtn.textContent = labels.askAi;
      askAiBtn.addEventListener("click", () => {
        const cands = collectCandidates(datum, existing.sourcePath);
        callbacks.onAskAiChat?.(datum, { existingPath: existing.sourcePath, candidates: cands });
        close();
      });
      assistBar.append(askAiBtn);
    }
    el.append(assistBar);

    // Unified scrollable Candidate Suggestions list (AI + Semantic/Hybrid + Lexical)
    const showCandidatesBox = candidates.length > 0 ||
      (activeAssistMode === "lexical" && lexicalRan) ||
      (activeAssistMode === "semantic" && (semanticRan || semanticBusy || Boolean(semanticErrorText)));
    if (showCandidatesBox) {
      const candWrap = document.createElement("div");
      candWrap.className = "tm-pop-candidates";
      candWrap.dataset.tmCandidates = "1";

      const candHdr = document.createElement("div");
      candHdr.className = "tm-pop-candidates-hdr";
      if (semanticBusy && semanticStatusText) {
        candHdr.dataset.tmSemanticStatus = "1";
        candHdr.textContent = semanticStatusText;
      } else if (semanticErrorText) {
        candHdr.classList.add("tm-pop-candidates-hdr--err");
        candHdr.textContent = `Semantic search failed: ${semanticErrorText}`;
      } else {
        candHdr.textContent = candidates.length > 0
          ? labels.candidatesHeading(candidates.length)
          : sourceFields.length === 0
          ? "No source fields loaded — load a Source Schema or Example first."
          : `No matches found for "${datum.label}".`;
      }
      candWrap.append(candHdr);

      if (candidates.length > 0) {
        const list = document.createElement("div");
        list.className = "tm-pop-candidates-list";
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", "Candidate mapping suggestions");

        for (const cand of candidates) {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "tm-pop-cand-row";
          row.dataset.tmCandPath = cand.sourcePath;
          row.dataset.tmCandOrigin = cand.origin;
          row.dataset.tmCandPct = String(cand.likelihoodPct);
          row.disabled = blocked;
          row.title = cand.reason
            ? `${cand.sourcePath} — ${cand.reason} (${cand.likelihoodPct}%)`
            : `${cand.sourcePath} (${cand.likelihoodPct}%)`;

          const badgeStack = document.createElement("span");
          badgeStack.className = "tm-pop-cand-badges";

          const pctBadge = document.createElement("span");
          pctBadge.className = `tm-pop-cand-pct ${confidenceBandClass(cand.likelihoodPct)}`;
          pctBadge.textContent = `${cand.likelihoodPct}%`;

          const originTag = document.createElement("span");
          originTag.className = `tm-pop-cand-origin tm-pop-cand-origin--${cand.origin}`;
          originTag.textContent = cand.origin === "ai"
            ? "✦ AI"
            : cand.origin === "semantic"
            ? "🧠 Sem"
            : cand.origin === "hybrid"
            ? "🧠 Hyb"
            : cand.origin === "hint"
            ? "Hint"
            : "Lex";

          badgeStack.append(pctBadge, originTag);

          const main = document.createElement("span");
          main.className = "tm-pop-cand-main";
          const pathSpan = document.createElement("span");
          pathSpan.className = "tm-pop-cand-path";
          pathSpan.textContent = cand.sourcePath;
          main.append(pathSpan);
          const leafSeg = cand.sourcePath.replace(/^\$\.?/, "").replace(/\[[^\]]*\]/g, "").split(/[/.]+/).at(-1);
          const showLabel = Boolean(
            cand.label &&
              cand.label.trim().toLowerCase() !== (leafSeg ?? "").trim().toLowerCase(),
          );
          const subText = [showLabel ? cand.label : undefined, cand.reason].filter(Boolean).join(" · ");
          if (subText) {
            const sub = document.createElement("span");
            sub.className = "tm-pop-cand-sub";
            sub.textContent = subText;
            main.append(sub);
          }
          const matchedField = sourceFields.find((sf) => sf.path === cand.sourcePath);
          if (matchedField?.sampleValues && matchedField.sampleValues.length > 0) {
            const sample = document.createElement("span");
            sample.className = "tm-pop-cand-sample";
            sample.textContent = `e.g. ${matchedField.sampleValues.slice(0, 2).join(", ")}`;
            main.append(sample);
          }

          row.append(badgeStack, main);
          row.addEventListener("click", () => {
            const unitsVal = upper === "DV_QUANTITY"
              ? (currentUnitsInput?.value ?? existing.units)
              : undefined;
            applyWithGuard(
              (d) => setSourceBinding(d, datum.id, cand.sourcePath, rmType, unitsVal),
              `Bind ${datum.label} to ${cand.sourcePath}`,
            );
          });
          list.append(row);
        }
        candWrap.append(list);
      }
      el.append(candWrap);
    }

    // Template Value-set hint chips (1-click allowed codes, ordinals, strings, or units)
    if (hint && hint.codes.length > 0) {
      const hintsWrap = document.createElement("div");
      hintsWrap.className = "tm-pop-hints";
      hintsWrap.dataset.tmHintKind = hint.kind;

      const hintsLabel = document.createElement("div");
      hintsLabel.className = "tm-pop-hints-label";
      hintsLabel.textContent = hint.kind === "units"
        ? `Allowed units (${hint.codes.length})`
        : `Allowed values (${hint.codes.length})`;
      hintsWrap.append(hintsLabel);

      const chipRow = document.createElement("div");
      chipRow.className = "tm-pop-hints-row";
      const maxChips = 16;
      for (const c of hint.codes.slice(0, maxChips)) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = `tm-pop-hint-chip${c.assumed ? " tm-pop-hint-chip--assumed" : ""}`;
        chip.dataset.tmHintCode = c.code;
        chip.disabled = blocked;
        const prefix = c.assumed ? "★ " : "";
        chip.textContent = hint.kind === "units" || c.text === c.code
          ? `${prefix}${c.code}`
          : `${prefix}${c.text} (${c.code})`;
        chip.title = c.terminologyId ? `${c.terminologyId}:${c.code}` : c.code;
        chip.addEventListener("click", () => {
          if (hint.kind === "units") {
            applyWithGuard(
              (d) => setQuantityUnits(d, datum.id, c.code),
              `Set units ${c.code} on ${datum.label}`,
            );
          } else if (hint.kind === "coded" || hint.kind === "ordinal") {
            const sys = c.terminologyId || "local";
            const disp = c.text || c.code;
            applyWithGuard(
              (d) => setTerminologyBinding(d, datum.id, sys, c.code, disp),
              `Bind ${sys}:${c.code} on ${datum.label}`,
            );
          } else {
            applyWithGuard(
              (d) => setLiteralValue(d, datum.id, rmType, c.code),
              `Set constant "${c.code}" on ${datum.label}`,
            );
          }
        });
        chipRow.append(chip);
      }
      if (hint.codes.length > maxChips) {
        const more = document.createElement("span");
        more.className = "tm-pop-hints-more";
        more.textContent = `+${hint.codes.length - maxChips} more`;
        chipRow.append(more);
      }
      hintsWrap.append(chipRow);
      el.append(hintsWrap);
    }

    // Segmented tabs: Source | Constant [| Null flavour when ELEMENT allows null_flavour]
    const allowNullFlavour = canHaveNullFlavour(doc, datum.id);
    if (activeTab === "null_flavour" && !allowNullFlavour) {
      activeTab = "source";
    }
    const tabBar = document.createElement("div");
    tabBar.className = "tm-pop-tabs";
    tabBar.setAttribute("role", "tablist");
    const tabs: Array<{ id: PopoverTab; label: string }> = [
      { id: "source", label: labels.tabSource },
      { id: "constant", label: upper === "DV_CODED_TEXT" ? labels.tabConstantCode : labels.tabConstant },
      ...(allowNullFlavour ? [{ id: "null_flavour" as const, label: labels.tabNullFlavour }] : []),
    ];
    for (const t of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tm-pop-tab${activeTab === t.id ? " active" : ""}`;
      btn.dataset.tmPopTab = t.id;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(activeTab === t.id));
      btn.textContent = t.label;
      btn.addEventListener("click", () => {
        activeTab = t.id;
        renderContent();
        clampPosition();
      });
      tabBar.append(btn);
    }
    el.append(tabBar);

    const body = document.createElement("div");
    body.className = "tm-pop-body";

    if (activeTab === "source") {
      const form = document.createElement("form");
      form.className = "tm-pop-form";

      const cue = document.createElement("div");
      if (!blocked) {
        cue.className = "tm-pop-listening";
        cue.textContent = "Click a field in Source, drag & drop, or type below";
        form.append(cue);
      }

      const recentPaths = callbacks.getRecentSourcePaths?.() ?? [];
      if (!blocked && recentPaths.length > 0) {
        const recentWrap = document.createElement("div");
        recentWrap.className = "tm-pop-recent";
        recentWrap.dataset.tmRecentSources = "1";
        const rLabel = document.createElement("span");
        rLabel.className = "tm-pop-recent-label";
        rLabel.textContent = labels.recentSourcesHeading;
        recentWrap.append(rLabel);
        for (const rp of recentPaths.slice(0, 6)) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tm-pop-recent-chip";
          chip.title = rp;
          chip.textContent = rp.split(/[/.]/).filter(Boolean).pop() ?? rp;
          chip.addEventListener("click", () => {
            if (focusedCodedInput && form.contains(focusedCodedInput)) {
              focusedCodedInput.value = rp;
              focusedCodedInput.focus();
            } else {
              input.value = rp;
              input.focus();
            }
          });
          recentWrap.append(chip);
        }
        form.append(recentWrap);
      }

      const bindDropTarget = (inp: HTMLInputElement) => {
        inp.addEventListener("dragover", (e) => e.preventDefault());
        inp.addEventListener("drop", (e) => {
          e.preventDefault();
          const dropped = e.dataTransfer?.getData("text/plain") ||
            e.dataTransfer?.getData("application/x-intehrgrator-source") ||
            "";
          if (dropped.trim()) inp.value = dropped.trim();
        });
      };

      const input = document.createElement("input");
      input.type = "text";
      input.className = "tm-pop-input";
      input.name = "sourcePath";
      input.placeholder = upper === "DV_CODED_TEXT"
        ? "Display text source path (e.g. $.diagnosis.display)"
        : "$.patient.weight or /path/to/field";
      input.value = existing.sourcePath ?? (upper === "DV_CODED_TEXT" ? (existing.display ?? "") : "");
      input.setAttribute("list", "tm-source-fields-datalist");
      input.setAttribute("aria-label", upper === "DV_CODED_TEXT" ? "Display text source path" : "Source XPath or field");
      bindDropTarget(input);

      const datalist = document.createElement("datalist");
      datalist.id = "tm-source-fields-datalist";
      for (const sf of sourceFields.slice(0, 250)) {
        const opt = document.createElement("option");
        opt.value = sf.path;
        opt.label = sf.type ? `${sf.label} (${sf.type})` : sf.label;
        datalist.append(opt);
      }

      let codeInput: HTMLInputElement | null = null;
      let sysInput: HTMLInputElement | null = null;
      if (upper === "DV_CODED_TEXT") {
        const vLabel = document.createElement("label");
        vLabel.className = "tm-pop-field-label";
        vLabel.textContent = "Display text (value)";
        input.addEventListener("focus", () => { focusedCodedInput = input; });
        form.append(vLabel, input, datalist);

        const cLabel = document.createElement("label");
        cLabel.className = "tm-pop-field-label";
        cLabel.textContent = "Code (code_string)";
        codeInput = document.createElement("input");
        codeInput.type = "text";
        codeInput.className = "tm-pop-input";
        codeInput.name = "codeSourcePath";
        codeInput.placeholder = "Source path (e.g. $.diagnosis.code) or constant code";
        codeInput.value = existing.codeSourcePath ?? existing.code ?? "";
        codeInput.setAttribute("list", "tm-source-fields-datalist");
        codeInput.setAttribute("aria-label", "Code source path or value");
        bindDropTarget(codeInput);
        codeInput.addEventListener("focus", () => { focusedCodedInput = codeInput; });
        form.append(cLabel, codeInput);

        const sLabel = document.createElement("label");
        sLabel.className = "tm-pop-field-label";
        sLabel.textContent = "Terminology (terminology_id)";
        sysInput = document.createElement("input");
        sysInput.type = "text";
        sysInput.className = "tm-pop-input";
        sysInput.name = "terminologySourcePath";
        sysInput.placeholder = "Source path ($.diagnosis.system) or constant (ICD-10, SNOMED-CT)";
        sysInput.value = existing.terminologySourcePath ?? existing.codeSystem ?? "";
        sysInput.setAttribute("list", "tm-source-fields-datalist");
        sysInput.setAttribute("aria-label", "Terminology source path or constant");
        bindDropTarget(sysInput);
        sysInput.addEventListener("focus", () => { focusedCodedInput = sysInput; });
        form.append(sLabel, sysInput);
      } else {
        form.append(input, datalist);
      }

      let unitsInput: HTMLInputElement | null = null;
      if (upper === "DV_QUANTITY") {
        const unitsRow = document.createElement("div");
        unitsRow.className = "tm-pop-units-row";
        const uLabel = document.createElement("label");
        uLabel.textContent = "Units";
        unitsInput = document.createElement("input");
        unitsInput.type = "text";
        unitsInput.className = "tm-pop-input";
        unitsInput.name = "units";
        unitsInput.placeholder = "e.g. kg, mm[Hg]";
        unitsInput.value = existing.units ?? "";
        currentUnitsInput = unitsInput;
        unitsRow.append(uLabel, unitsInput);
        form.append(unitsRow);
      }

      const submitSource = (advanceNext: boolean): void => {
        const cur = datum;
        if (upper === "DV_CODED_TEXT" && codeInput && sysInput) {
          const valExpr = input.value.trim();
          const codeExpr = codeInput.value.trim();
          const sysExpr = sysInput.value.trim();
          if (!valExpr && !codeExpr && !sysExpr) return;
          const ok = applyWithGuard(
            (d) => setCodedTextSourceBinding(d, cur.id, {
              valueExpr: valExpr,
              codeExpr,
              terminologyExpr: sysExpr,
            }),
            `Bind coded text on ${cur.label}`,
          );
          if (ok && advanceNext) callbacks.onAdvanceNext?.(cur);
          return;
        }
        const path = input.value.trim();
        if (!path) return;
        const unitsVal = unitsInput ? unitsInput.value : undefined;
        const ok = applyWithGuard(
          (d) => setSourceBinding(d, cur.id, path, rmType, unitsVal),
          `Bind ${cur.label} to ${path}`,
        );
        if (ok && advanceNext) callbacks.onAdvanceNext?.(cur);
      };

      const submitRow = document.createElement("div");
      submitRow.className = "tm-pop-submit-row";
      const submitBtn = document.createElement("button");
      submitBtn.type = "submit";
      submitBtn.className = "tm-pop-btn tm-pop-btn--primary";
      submitBtn.textContent = labels.applySource;
      submitBtn.disabled = blocked;
      submitRow.append(submitBtn);

      if (callbacks.onAdvanceNext) {
        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.className = "tm-pop-btn tm-pop-btn--next";
        nextBtn.dataset.tmPopAction = "apply-source-next";
        nextBtn.textContent = labels.applyAndNext;
        nextBtn.disabled = blocked;
        nextBtn.addEventListener("click", () => submitSource(true));
        submitRow.append(nextBtn);
      }

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submitSource(false);
      });
      form.append(submitRow);
      body.append(form);
    } else if (activeTab === "constant") {
      // Constant mode — datatype-aware (terminology for DV_CODED_TEXT, literal otherwise)
      const form = document.createElement("form");
      form.className = "tm-pop-form";

      if (upper === "DV_CODED_TEXT") {
        const sysInput = document.createElement("input");
        sysInput.className = "tm-pop-input";
        sysInput.name = "codeSystem";
        sysInput.placeholder = "Code system (e.g. local, SNOMED-CT, LOINC)";
        sysInput.value = existing.codeSystem || "local";

        const codeInput = document.createElement("input");
        codeInput.className = "tm-pop-input";
        codeInput.name = "code";
        codeInput.placeholder = "Code (e.g. at0010, 271649006)";
        codeInput.value = existing.code || "";

        const dispInput = document.createElement("input");
        dispInput.className = "tm-pop-input";
        dispInput.name = "display";
        dispInput.placeholder = "Display term";
        dispInput.value = existing.display || "";

        const submitBtn = document.createElement("button");
        submitBtn.type = "submit";
        submitBtn.className = "tm-pop-btn tm-pop-btn--primary";
        submitBtn.textContent = labels.applyTerminology;
        submitBtn.disabled = blocked;

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const sys = sysInput.value.trim();
          const code = codeInput.value.trim();
          const disp = dispInput.value.trim() || code;
          if (!sys || !code) return;
          applyWithGuard(
            (d) => setTerminologyBinding(d, datum.id, sys, code, disp),
            `Bind terminology ${sys}:${code} on ${datum.label}`,
          );
        });

        form.append(sysInput, codeInput, dispInput, submitBtn);
      } else {
        const label = document.createElement("label");
        label.textContent = `Constant value (${rmType})`;
        let getValue: () => string | number | boolean;
        let unitsInput: HTMLInputElement | null = null;

        if (upper === "DV_BOOLEAN") {
          const select = document.createElement("select");
          select.className = "tm-pop-input";
          select.name = "literalValue";
          select.innerHTML = `<option value="true">true</option><option value="false">false</option>`;
          if (existing.literalValue === "false") select.value = "false";
          getValue = () => select.value === "true";
          form.append(label, select);
        } else {
          const input = document.createElement("input");
          input.className = "tm-pop-input";
          input.name = "literalValue";
          input.type = (upper === "DV_QUANTITY" || upper === "DV_COUNT" || upper === "DV_PROPORTION")
            ? "number"
            : "text";
          if (input.type === "number") input.step = "any";
          input.placeholder = input.type === "number" ? "0" : "Constant text…";
          input.value = existing.literalValue ?? "";
          getValue = () => (input.type === "number" ? Number(input.value) : input.value);
          form.append(label, input);

          if (upper === "DV_QUANTITY") {
            const unitsRow = document.createElement("div");
            unitsRow.className = "tm-pop-units-row";
            const uLabel = document.createElement("label");
            uLabel.textContent = "Units";
            unitsInput = document.createElement("input");
            unitsInput.type = "text";
            unitsInput.className = "tm-pop-input";
            unitsInput.name = "units";
            unitsInput.placeholder = "e.g. kg, mm[Hg]";
            unitsInput.value = existing.units ?? "";
            currentUnitsInput = unitsInput;
            unitsRow.append(uLabel, unitsInput);
            form.append(unitsRow);
          }
        }

        const submitBtn = document.createElement("button");
        submitBtn.type = "submit";
        submitBtn.className = "tm-pop-btn tm-pop-btn--primary";
        submitBtn.textContent = labels.applyConstant;
        submitBtn.disabled = blocked;

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const val = getValue();
          const unitsVal = unitsInput ? unitsInput.value : undefined;
          applyWithGuard(
            (d) => setLiteralValue(d, datum.id, rmType, val, unitsVal),
            `Set constant on ${datum.label}`,
          );
        });
        form.append(submitBtn);
      }

      body.append(form);
    } else if (activeTab === "null_flavour" && allowNullFlavour) {
      const form = document.createElement("form");
      form.className = "tm-pop-form";

      const note = document.createElement("div");
      note.className = "tm-pop-nf-note";
      note.textContent = "Sets ELEMENT.null_flavour (clears any mapped value per openEHR RM).";
      form.append(note);

      const flavours = termSetById("openehr:null_flavours")?.codes ?? [
        { code: "271", rubric: "no information" },
        { code: "253", rubric: "unknown" },
        { code: "272", rubric: "masked" },
        { code: "273", rubric: "not applicable" },
      ];
      if (!flavours.some((f) => f.code === selectedNullFlavourCode)) {
        selectedNullFlavourCode = flavours[0]?.code ?? "271";
      }

      const grid = document.createElement("div");
      grid.className = "tm-pop-nf-grid";
      grid.setAttribute("role", "radiogroup");
      grid.setAttribute("aria-label", "openEHR null flavour");

      let reasonInput: HTMLInputElement | null = null;
      const submitNullFlavour = (code: string) => {
        const picked = flavours.find((f) => f.code === code);
        const label = picked ? `${picked.rubric} (${picked.code})` : code;
        const reasonVal = reasonInput ? reasonInput.value : undefined;
        applyWithGuard(
          (d) => setNullFlavour(d, datum.id, code, reasonVal),
          `Set null flavour ${label} on ${datum.label}`,
        );
      };

      const pills: HTMLButtonElement[] = [];
      for (const f of flavours) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = `tm-pop-nf-pill${selectedNullFlavourCode === f.code ? " active" : ""}`;
        pill.dataset.tmNfCode = f.code;
        pill.setAttribute("role", "radio");
        pill.setAttribute("aria-checked", String(selectedNullFlavourCode === f.code));
        pill.disabled = blocked;
        pill.title = `openehr:${f.code} — ${f.rubric} (double-click to apply immediately)`;
        const labelSpan = document.createElement("span");
        labelSpan.textContent = f.rubric;
        const codeSpan = document.createElement("span");
        codeSpan.className = "tm-pop-nf-code";
        codeSpan.textContent = f.code;
        pill.append(labelSpan, codeSpan);
        pill.addEventListener("click", () => {
          selectedNullFlavourCode = f.code;
          for (const p of pills) {
            const isSel = p.dataset.tmNfCode === f.code;
            p.classList.toggle("active", isSel);
            p.setAttribute("aria-checked", String(isSel));
          }
        });
        pill.addEventListener("dblclick", () => {
          selectedNullFlavourCode = f.code;
          submitNullFlavour(f.code);
        });
        pills.push(pill);
        grid.append(pill);
      }
      form.append(grid);

      if (canHaveNullReason(doc, datum.id)) {
        const rLabel = document.createElement("label");
        rLabel.textContent = "Null reason (optional)";
        reasonInput = document.createElement("input");
        reasonInput.type = "text";
        reasonInput.className = "tm-pop-input";
        reasonInput.name = "nullReason";
        reasonInput.placeholder = "Optional reason (DV_TEXT)…";
        reasonInput.value = existing.nullReason ?? "";
        reasonInput.disabled = blocked;
        form.append(rLabel, reasonInput);
      }

      const submitBtn = document.createElement("button");
      submitBtn.type = "submit";
      submitBtn.className = "tm-pop-btn tm-pop-btn--primary";
      submitBtn.textContent = labels.applyNullFlavour;
      submitBtn.disabled = blocked;

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submitNullFlavour(selectedNullFlavourCode);
      });
      form.append(submitBtn);
      body.append(form);
    }

    el.append(body);

    // Footer
    const footer = document.createElement("div");
    footer.className = "tm-pop-footer";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "tm-pop-btn";
    clearBtn.textContent = labels.clear;
    clearBtn.disabled = blocked;
    clearBtn.addEventListener("click", () => {
      applyWithGuard(
        (d) => clearMapping(d, datum.id),
        `Clear mapping on ${datum.label}`,
      );
    });

    const escalateBtn = document.createElement("button");
    escalateBtn.type = "button";
    escalateBtn.className = "tm-pop-btn tm-pop-btn--escalate";
    escalateBtn.dataset.tmPopAction = "escalate-blockly";
    escalateBtn.title = "Complex expression, lookup, or conditional? Edit in Scoped Blockly.";
    escalateBtn.textContent = labels.editScoped;
    escalateBtn.addEventListener("click", () => {
      const id = datum.id;
      close();
      callbacks.onEscalateToBlockly(id);
    });

    footer.append(clearBtn, escalateBtn);
    el.append(footer);
  }

  return {
    open(datum: TreemapDatum, anchorEl: HTMLElement) {
      activeDatum = datum;
      activeAnchor = anchorEl;
      confirmOverwrite = false;
      focusedCodedInput = null;
      activeAssistMode = "none";
      lexicalResults = null;
      lexicalRan = false;
      const openFields = callbacks.getSourceFields();
      if (openFields.length > 0) {
        const contextLabels = callbacks.getParentLabels?.(datum) ?? [];
        lexicalResults = scoreLexicalCandidates(
          { label: datum.label, contextLabels, rmType: datum.valueRmType || "DV_TEXT", slotId: datum.slotId },
          openFields,
          20,
        );
        lexicalRan = true;
        activeAssistMode = "lexical";
      }
      semanticHits = null;
      semanticRan = false;
      semanticBusy = false;
      semanticStatusText = null;
      semanticErrorText = null;
      semanticReqToken++;
      userDragged = false;
      dragState = null;
      const doc = callbacks.getCanonicalState();
      const existing = readLeafMappingFromJson(doc, datum.id);
      const hint = datum.slotId ? callbacks.getValueSetHint?.(datum.slotId) : undefined;
      selectedNullFlavourCode = existing.nullFlavourCode || "271";
      if (existing.kind === "null_flavour" && canHaveNullFlavour(doc, datum.id)) {
        activeTab = "null_flavour";
      } else if (existing.kind === "literal" || existing.kind === "terminology") {
        activeTab = "constant";
      } else if (
        existing.kind === "empty" &&
        datum.valueRmType.toUpperCase() === "DV_CODED_TEXT" &&
        Boolean(hint && hint.codes.length > 0)
      ) {
        activeTab = "constant";
      } else {
        activeTab = "source";
      }
      renderContent();
      el.hidden = false;
      syncResizedClass();
      clampPosition();
    },
    applySourceFromClick(xpath: string): boolean {
      if (el.hidden || !activeDatum) return false;
      const trimmed = xpath.trim();
      if (!trimmed) return false;
      if (focusedCodedInput && el.contains(focusedCodedInput)) {
        focusedCodedInput.value = trimmed;
        focusedCodedInput.focus();
        return true;
      }
      const datum = activeDatum;
      const rmType = datum.valueRmType || "DV_TEXT";
      const unitsVal = rmType.toUpperCase() === "DV_QUANTITY"
        ? (currentUnitsInput?.value ?? readLeafMappingFromJson(callbacks.getCanonicalState(), datum.id).units)
        : undefined;
      return applyWithGuard(
        (d) => setSourceBinding(d, datum.id, trimmed, rmType, unitsVal),
        `Bind ${datum.label} to ${trimmed}`,
      );
    },
    close,
    isOpen: () => !el.hidden,
    destroy() {
      document.removeEventListener("keydown", onDocKeyDown);
      globalThis.removeEventListener("pointermove", onPointerMove);
      globalThis.removeEventListener("pointerup", onPointerUp);
      globalThis.removeEventListener("resize", onWindowResize);
      resizeObserver?.disconnect();
      el.remove();
    },
  };
}
