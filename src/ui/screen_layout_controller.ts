/**
 * Screen-class layout controller (wide >= 1800 must-have, Karolinska laptop
 * 1101–1799, stacked <= 1100), UI size density, Spec-beside-canvas, laptop
 * Fold/Pin, and stacked armed-slot Source quick-picker sheet.
 */
import type { SchemaTreeNode, SourceFormatId } from "../types/mod.ts";
import {
  classifyScreenWidth,
  normalizeUiSize,
  shouldAutoFoldLowerPane,
  type ScreenClass,
} from "./screen_class.ts";

const UI_SIZE_KEY = "intehrgrator.uiSize";
const SPEC_BESIDE_KEY = "intehrgrator.specBesideCanvas";

export interface SourceLeafItem {
  label: string;
  path: string;
}

export function collectSourceLeafItems(
  nodes: ReadonlyArray<{
    name?: string;
    label?: string;
    path: string;
    children?: ReadonlyArray<unknown>;
  }>,
  out: SourceLeafItem[] = [],
): SourceLeafItem[] {
  for (const n of nodes) {
    if (!n.children?.length && n.path) {
      out.push({ label: n.name || n.label || n.path, path: n.path });
    } else if (n.children?.length) {
      collectSourceLeafItems(
        n.children as ReadonlyArray<{
          name?: string;
          label?: string;
          path: string;
          children?: ReadonlyArray<unknown>;
        }>,
        out,
      );
    }
  }
  return out;
}

export interface ScreenLayoutControllerDeps {
  getState: () => {
    schemaTree: SchemaTreeNode | null;
    schemaFormat: SourceFormatId | null;
    listeningSlotId: string | null;
  };
  mapNodeToSlot: (slotId: string, path: string, format: SourceFormatId) => void;
  subscribe: (fn: () => void) => void;
  resizeWorkspace: () => void;
  isTestModeUrl: boolean;
  stackedSheetUrl: boolean;
}

export function initScreenLayoutController(deps: ScreenLayoutControllerDeps): void {
  const outputTabs = document.getElementById("output-tabs") as
    | (HTMLElement & { show?: (name: string) => void; activeTab?: string })
    | null;
  const testPanel = outputTabs?.querySelector('sl-tab-panel[name="test"]') as HTMLElement | null;
  const mappingBottom = document.querySelector(".mapping-bottom") as HTMLElement | null;
  const sectionsContainer = document.querySelector(
    '.mapping-pane [data-split-storage="layout-mapping-sections-v2"]',
  ) as HTMLElement | null;
  const foldBtn = document.getElementById("btn-fold-bottom-pane") as HTMLButtonElement | null;
  const pinBtn = document.getElementById("btn-pin-bottom-pane") as HTMLButtonElement | null;
  const uiSizeSelect = document.getElementById("select-ui-size") as HTMLSelectElement | null;
  const specBesideCb = document.getElementById("chk-settings-spec-beside") as HTMLInputElement | null;
  const sheetEl = document.getElementById("stacked-source-sheet") as HTMLElement | null;
  const sheetFilter = document.getElementById("stacked-source-filter") as HTMLInputElement | null;
  const sheetList = document.getElementById("stacked-source-sheet-list") as HTMLElement | null;

  let lastWideTopTab: "target-schema" | "script" = "target-schema";
  let bottomPinned = false;
  let bottomFolded = shouldAutoFoldLowerPane(
    globalThis.innerWidth ?? 1280,
    globalThis.innerHeight ?? 800,
    deps.isTestModeUrl,
  );
  let lastArmedForSheet: string | null = null;

  const applyBottomFold = (folded: boolean) => {
    bottomFolded = folded;
    mappingBottom?.classList.toggle("mapping-bottom--folded", folded);
    sectionsContainer?.classList.toggle("mapping-pane-sections--bottom-folded", folded);
    if (foldBtn) {
      foldBtn.setAttribute("aria-expanded", String(!folded));
      foldBtn.textContent = folded ? "▴" : "▾";
    }
    requestAnimationFrame(() => deps.resizeWorkspace());
  };
  applyBottomFold(bottomFolded);

  foldBtn?.addEventListener("click", () => applyBottomFold(!bottomFolded));
  pinBtn?.addEventListener("click", () => {
    bottomPinned = !bottomPinned;
    pinBtn.setAttribute("aria-pressed", String(bottomPinned));
    if (bottomPinned && bottomFolded) applyBottomFold(false);
  });

  for (
    const tabId of [
      "tab-mapping-json",
      "tab-sheets",
      "tab-hints",
      "tab-slot-inspector",
      "tab-questions",
    ]
  ) {
    document.getElementById(tabId)?.addEventListener("click", () => {
      if (bottomFolded) applyBottomFold(false);
    });
  }

  const applyUiSize = (raw: string) => {
    const size = normalizeUiSize(raw);
    document.documentElement.dataset.uiSize = size;
    if (uiSizeSelect && uiSizeSelect.value !== size) uiSizeSelect.value = size;
    try {
      globalThis.localStorage?.setItem(UI_SIZE_KEY, size);
    } catch {
      // ignore storage errors
    }
  };
  try {
    applyUiSize(globalThis.localStorage?.getItem(UI_SIZE_KEY) ?? "normal");
  } catch {
    applyUiSize("normal");
  }
  uiSizeSelect?.addEventListener("change", () => applyUiSize(uiSizeSelect.value));

  const applySpecBeside = (enabled: boolean) => {
    if (enabled) document.body.dataset.specBesideCanvas = "1";
    else delete document.body.dataset.specBesideCanvas;
    if (specBesideCb) specBesideCb.checked = enabled;
    try {
      globalThis.localStorage?.setItem(SPEC_BESIDE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    globalThis.dispatchEvent(new Event("resize"));
    requestAnimationFrame(() => deps.resizeWorkspace());
  };
  try {
    applySpecBeside(globalThis.localStorage?.getItem(SPEC_BESIDE_KEY) === "1");
  } catch {
    applySpecBeside(false);
  }
  specBesideCb?.addEventListener("change", () => applySpecBeside(specBesideCb.checked));

  const syncScreenClassLayout = () => {
    const sc: ScreenClass = classifyScreenWidth(globalThis.innerWidth ?? 1280);
    document.body.dataset.screenClass = sc;
    if (testPanel) {
      if (sc === "wide") {
        testPanel.setAttribute("aria-hidden", "false");
        const activePanel = outputTabs?.querySelector("sl-tab-panel[active]")?.getAttribute("name");
        if (activePanel === "test") outputTabs?.show?.(lastWideTopTab);
      } else {
        testPanel.setAttribute("aria-hidden", testPanel.hasAttribute("active") ? "false" : "true");
      }
    }
  };

  outputTabs?.addEventListener("sl-tab-show", (ev) => {
    const name = (ev as CustomEvent<{ name?: string }>).detail?.name;
    if (name === "target-schema" || name === "script") {
      lastWideTopTab = name;
    } else if (name === "test" && document.body.dataset.screenClass === "wide") {
      outputTabs.show?.(lastWideTopTab);
    }
  });

  syncScreenClassLayout();
  globalThis.addEventListener("resize", syncScreenClassLayout);

  const renderSheetItems = () => {
    if (!sheetList) return;
    const s = deps.getState();
    const q = (sheetFilter?.value ?? "").trim().toLowerCase();
    const rootNodes = s.schemaTree ? [s.schemaTree] : [];
    const leaves = collectSourceLeafItems(rootNodes).filter((item) =>
      !q || item.label.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
    );
    sheetList.replaceChildren();
    for (const item of leaves.slice(0, 100)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "stacked-source-sheet-item";
      btn.dataset.sourcePath = item.path;
      btn.textContent = `${item.label} — ${item.path}`;
      btn.addEventListener("click", () => {
        const cur = deps.getState();
        const slotId = cur.listeningSlotId;
        if (slotId && cur.schemaFormat) {
          deps.mapNodeToSlot(slotId, item.path, cur.schemaFormat);
        }
        if (sheetEl) sheetEl.hidden = true;
      });
      sheetList.append(btn);
    }
  };

  const openStackedSheet = () => {
    if (!sheetEl) return;
    renderSheetItems();
    sheetEl.hidden = false;
    sheetFilter?.focus();
  };

  document.getElementById("btn-stacked-pick-source")?.addEventListener("click", openStackedSheet);
  document.getElementById("btn-stacked-sheet-close")?.addEventListener("click", () => {
    if (sheetEl) sheetEl.hidden = true;
  });
  sheetFilter?.addEventListener("input", renderSheetItems);

  deps.subscribe(() => {
    const armed = deps.getState().listeningSlotId ?? null;
    if (armed !== lastArmedForSheet) {
      lastArmedForSheet = armed;
      const sc = classifyScreenWidth(globalThis.innerWidth ?? 1280);
      if (armed && sc === "stacked" && (!deps.isTestModeUrl || deps.stackedSheetUrl)) {
        openStackedSheet();
      } else if (!armed && sheetEl) {
        sheetEl.hidden = true;
      }
    }
  });
}
