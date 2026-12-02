/**
 * Anchored Lean Inline Mapping Card for Treemap Overview (Decision 2C, Phase A).
 *
 * Focuses on the 90% fast-path directly inside Treemap Overview:
 * - 2 modes: `Source` (with 2-click Click-to-Map from Source Pane, drag/drop,
 *   pre-filled existing binding, and inline `DV_QUANTITY` units) and
 *   `Constant` (datatype-aware: terminology inputs for `DV_CODED_TEXT`,
 *   boolean select for `DV_BOOLEAN`, number + units for `DV_QUANTITY`, text).
 * - 1-click template Value-set hint chips (allowed codes, ordinals, strings, units).
 * - AI draft Accept/Reject triage and complex-logic overwrite guardrails.
 * - One-click escalation to Scoped Blockly for expressions, lookups, or loops.
 */
import type { BlocklyWorkspaceJson } from "../core/slice_engine.ts";
import type { ValueSetHint } from "../core/hints/value_set_hint.ts";
import {
  acceptAiSuggestion,
  clearMapping,
  isComplexMapping,
  readLeafMappingFromJson,
  rejectAiSuggestion,
  setLiteralValue,
  setQuantityUnits,
  setSourceBinding,
  setTerminologyBinding,
} from "../core/json_patch_helpers.ts";
import type { TreemapDatum } from "./hierarchy.ts";

export interface SourceFieldOption {
  path: string;
  label: string;
  type?: string;
}

export interface InlinePopoverCallbacks {
  getCanonicalState: () => BlocklyWorkspaceJson;
  getSourceFields: () => SourceFieldOption[];
  getValueSetHint?: (slotId: string) => ValueSetHint | undefined;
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

type PopoverTab = "source" | "constant";

export function createTreemapInlinePopover(
  host: HTMLElement,
  callbacks: InlinePopoverCallbacks,
): InlinePopoverController {
  const el = document.createElement("div");
  el.className = "tm-inline-popover";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Inline mapping editor");
  el.hidden = true;
  host.append(el);

  let activeDatum: TreemapDatum | null = null;
  let activeTab: PopoverTab = "source";
  let confirmOverwrite = false;
  let currentUnitsInput: HTMLInputElement | null = null;

  const onDocKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !el.hidden) {
      close();
    }
  };
  document.addEventListener("keydown", onDocKeyDown);

  function close(): void {
    el.hidden = true;
    activeDatum = null;
    confirmOverwrite = false;
    currentUnitsInput = null;
  }

  function applyWithGuard(
    mutate: (doc: BlocklyWorkspaceJson) => BlocklyWorkspaceJson,
    summary: string,
  ): boolean {
    if (!activeDatum) return false;
    const doc = callbacks.getCanonicalState();
    const guard = isComplexMapping(doc, activeDatum.id);
    if (guard.complex && !confirmOverwrite) return false;
    const next = mutate(doc);
    callbacks.onApplyPatch(next, summary);
    close();
    return true;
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
    const blocked = guard.complex && !confirmOverwrite;
    currentUnitsInput = null;

    el.replaceChildren();

    // Header
    const header = document.createElement("div");
    header.className = "tm-pop-header";
    const titleWrap = document.createElement("div");
    titleWrap.className = "tm-pop-title-wrap";
    const h3 = document.createElement("h4");
    h3.className = "tm-pop-title";
    h3.textContent = datum.label;
    const meta = document.createElement("div");
    meta.className = "tm-pop-meta";
    meta.textContent = `${rmType} · ${datum.mandatory ? "Mandatory (1..*)" : "Optional (0..*)"} · ${datum.status}`;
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

    // AI draft triage bar
    if (datum.hasAiDraft) {
      const aiBar = document.createElement("div");
      aiBar.className = "tm-pop-ai-bar";
      const info = document.createElement("span");
      const pct = datum.aiConfidence !== undefined ? `${datum.aiConfidence}% ` : "";
      info.textContent = `✦ AI draft ${pct}${datum.aiNote ? `— ${datum.aiNote}` : ""}`;
      const btns = document.createElement("span");
      btns.className = "tm-pop-ai-btns";

      const acceptBtn = document.createElement("button");
      acceptBtn.type = "button";
      acceptBtn.className = "tm-pop-btn tm-pop-btn--accept";
      acceptBtn.dataset.tmPopAction = "accept-ai";
      acceptBtn.textContent = "✓ Accept";
      acceptBtn.addEventListener("click", () => {
        const next = acceptAiSuggestion(callbacks.getCanonicalState(), datum.id);
        callbacks.onApplyPatch(next, `Accept AI suggestion on ${datum.label}`);
        close();
      });

      const rejectBtn = document.createElement("button");
      rejectBtn.type = "button";
      rejectBtn.className = "tm-pop-btn tm-pop-btn--reject";
      rejectBtn.dataset.tmPopAction = "reject-ai";
      rejectBtn.textContent = "✕ Reject";
      rejectBtn.addEventListener("click", () => {
        const next = rejectAiSuggestion(callbacks.getCanonicalState(), datum.id);
        callbacks.onApplyPatch(next, `Reject AI suggestion on ${datum.label}`);
        close();
      });

      btns.append(acceptBtn, rejectBtn);
      aiBar.append(info, btns);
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

    // Two-mode segmented tabs: Source | Constant
    const tabBar = document.createElement("div");
    tabBar.className = "tm-pop-tabs";
    tabBar.setAttribute("role", "tablist");
    const tabs: Array<{ id: PopoverTab; label: string }> = [
      { id: "source", label: "Source" },
      { id: "constant", label: upper === "DV_CODED_TEXT" ? "Constant / Code" : "Constant" },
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
      });
      tabBar.append(btn);
    }
    el.append(tabBar);

    const body = document.createElement("div");
    body.className = "tm-pop-body";

    if (activeTab === "source") {
      const form = document.createElement("form");
      form.className = "tm-pop-form";

      if (!blocked) {
        const cue = document.createElement("div");
        cue.className = "tm-pop-listening";
        cue.textContent = "Click a field in Source, drag & drop, or type below";
        form.append(cue);
      }

      const input = document.createElement("input");
      input.type = "text";
      input.className = "tm-pop-input";
      input.name = "sourcePath";
      input.placeholder = "$.patient.weight or /path/to/field";
      input.value = existing.sourcePath ?? "";
      input.setAttribute("list", "tm-source-fields-datalist");
      input.setAttribute("aria-label", "Source XPath or field");

      // Support drag-and-drop from existing Source Pane tree.
      input.addEventListener("dragover", (e) => e.preventDefault());
      input.addEventListener("drop", (e) => {
        e.preventDefault();
        const dropped = e.dataTransfer?.getData("text/plain") ||
          e.dataTransfer?.getData("application/x-intehrgrator-source") ||
          "";
        if (dropped.trim()) input.value = dropped.trim();
      });

      const datalist = document.createElement("datalist");
      datalist.id = "tm-source-fields-datalist";
      for (const sf of sourceFields.slice(0, 250)) {
        const opt = document.createElement("option");
        opt.value = sf.path;
        opt.label = sf.type ? `${sf.label} (${sf.type})` : sf.label;
        datalist.append(opt);
      }
      form.append(input, datalist);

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

      const submitBtn = document.createElement("button");
      submitBtn.type = "submit";
      submitBtn.className = "tm-pop-btn tm-pop-btn--primary";
      submitBtn.textContent = "Apply Source Binding";
      submitBtn.disabled = blocked;

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const path = input.value.trim();
        if (!path) return;
        const unitsVal = unitsInput ? unitsInput.value : undefined;
        applyWithGuard(
          (d) => setSourceBinding(d, datum.id, path, rmType, unitsVal),
          `Bind ${datum.label} to ${path}`,
        );
      });
      form.append(submitBtn);
      body.append(form);
    } else {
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
        submitBtn.textContent = "Apply Terminology Binding";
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
        submitBtn.textContent = "Apply Constant";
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
    }

    el.append(body);

    // Footer
    const footer = document.createElement("div");
    footer.className = "tm-pop-footer";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "tm-pop-btn";
    clearBtn.textContent = "Clear";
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
    escalateBtn.textContent = "Edit in Scoped Blockly →";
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
      confirmOverwrite = false;
      const existing = readLeafMappingFromJson(callbacks.getCanonicalState(), datum.id);
      const hint = datum.slotId ? callbacks.getValueSetHint?.(datum.slotId) : undefined;
      if (existing.kind === "literal" || existing.kind === "terminology") {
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

      // Position anchored within host bounds using actual rendered dimensions.
      const hostRect = host.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      const popW = el.offsetWidth || 340;
      const popH = el.offsetHeight || 260;
      const left = Math.max(
        8,
        Math.min(hostRect.width - popW - 8, anchorRect.left - hostRect.left + 8),
      );
      const top = Math.max(
        8,
        Math.min(hostRect.height - popH - 8, anchorRect.bottom - hostRect.top + 6),
      );
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    },
    applySourceFromClick(xpath: string): boolean {
      if (el.hidden || !activeDatum) return false;
      const trimmed = xpath.trim();
      if (!trimmed) return false;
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
      el.remove();
    },
  };
}
