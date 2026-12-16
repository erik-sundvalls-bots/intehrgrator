/**
 * Keyboard shortcuts for Blockly's block context-menu actions and shortcut hints
 * rendered right inside each block context-menu row.
 *
 * Actions run against the currently selected Blockly block via the registered
 * ContextMenuRegistry item's `preconditionFn` and `callback`, so shortcuts stay
 * in sync with menu availability (e.g., locked roots cannot collapse, child
 * expand/collapse only runs on blocks with children, AI review only runs on
 * AI-draft blocks).
 *
 * Intentionally avoids double-click so double-click stays free for future use.
 */
import type { Block, BlockSvg, WorkspaceSvg } from "blockly/core";
import { Blockly } from "./blockly_core.ts";

const SHORTCUT_DECORATED = "__intehrMenuShortcutDecorated";

export interface BlockMenuShortcutSpec {
  /** Blockly ContextMenuRegistry item ID. */
  menuId: string;
  /** Normalized lower-case `KeyboardEvent.key` (e.g. `"c"`, `"d"`), or `""` for display-only hints. */
  key: string;
  /** Whether Shift must be held (`false` means Shift must NOT be held). */
  shift?: boolean;
  /** Short badge displayed on the right side of the context-menu row (e.g. `"C"`, `"Shift+C"`, `"Del"`). */
  hint: string;
  /** True when Blockly already handles the key natively (we only display the hint in the menu). */
  handledByBlockly?: boolean;
}

export const ADD_TO_AI_CHAT_MENU_ID = "intehrgrator_add_to_ai_chat";

export const BLOCK_MENU_SHORTCUTS: readonly BlockMenuShortcutSpec[] = [
  { menuId: "blockDuplicate", key: "d", shift: false, hint: "D" },
  { menuId: "blockComment", key: "m", shift: false, hint: "M" },
  { menuId: "blockInline", key: "i", shift: false, hint: "I" },
  { menuId: "blockCollapseExpand", key: "c", shift: false, hint: "C" },
  { menuId: "intehrgrator_expand_children", key: "e", shift: true, hint: "Shift+E" },
  { menuId: "intehrgrator_collapse_children", key: "c", shift: true, hint: "Shift+C" },
  { menuId: "blockDisable", key: "d", shift: true, hint: "Shift+D" },
  { menuId: "blockDelete", key: "", hint: "Del", handledByBlockly: true },
  { menuId: "intehrgrator_extract_to_function", key: "f", shift: false, hint: "F" },
  { menuId: ADD_TO_AI_CHAT_MENU_ID, key: "a", shift: false, hint: "A" },
  { menuId: "intehrgrator_mark_ai_reviewed", key: "r", shift: false, hint: "R" },
];

type RegistryItemLike = {
  id?: string;
  displayText?: ((scope: { block?: Block }) => string | HTMLElement) | string | HTMLElement;
  preconditionFn?: (scope: { block?: Block }) => string;
  callback?: (scope: { block?: Block }) => void;
  [SHORTCUT_DECORATED]?: boolean;
};

function contextMenuRegistry(): {
  getItem: (id: string) => RegistryItemLike | null | undefined;
} | null {
  const candidates = [
    Blockly.ContextMenuRegistry,
    (Blockly as unknown as {
      default?: { ContextMenuRegistry?: typeof Blockly.ContextMenuRegistry };
    }).default?.ContextMenuRegistry,
  ];
  for (const candidate of candidates) {
    if (candidate?.registry && typeof candidate.registry.getItem === "function") {
      return candidate.registry as unknown as {
        getItem: (id: string) => RegistryItemLike | null | undefined;
      };
    }
  }
  return null;
}

/**
 * Extract the plain label from a Blockly context-menu option's `text`
 * (works for both plain strings and our shortcut-decorated HTMLElement rows).
 */
export function menuOptionLabelText(text: unknown): string {
  if (typeof text === "string") return text;
  if (text && typeof text === "object") {
    const el = text as {
      querySelector?: (sel: string) => { textContent?: string | null } | null;
      textContent?: string | null;
    };
    const labelEl = el.querySelector?.(".blockly-menu-label");
    if (labelEl?.textContent != null) return labelEl.textContent;
    if (el.textContent != null) return el.textContent;
  }
  return "";
}

/**
 * Render a Blockly context-menu row with its keyboard shortcut badge aligned
 * on the right (or `"Label (Hint)"` in non-DOM test environments).
 */
export function formatMenuWithShortcut(
  label: string | HTMLElement,
  hint: string,
): string | HTMLElement {
  if (typeof label !== "string") return label;
  const trimmed = label.trim();
  if (!hint) return trimmed;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    if (trimmed.endsWith(`(${hint})`)) return trimmed;
    return `${trimmed} (${hint})`;
  }
  const row = document.createElement("span");
  row.className = "blockly-menu-row";
  const labelSpan = document.createElement("span");
  labelSpan.className = "blockly-menu-label";
  labelSpan.textContent = trimmed;
  const kbd = document.createElement("kbd");
  kbd.className = "blockly-menu-kbd";
  kbd.textContent = hint;
  row.append(labelSpan, kbd);
  return row;
}

/**
 * Register a block-scoped ContextMenuRegistry item against the live Blockly
 * singleton (via `blockly_core.ts`, avoiding esbuild's CJS `import *` trap)
 * and decorate it with its shortcut hint if configured.
 */
export function registerBlockContextMenuItem(item: {
  id: string;
  weight?: number;
  displayText: ((scope: { block?: BlockSvg }) => string | HTMLElement) | string;
  preconditionFn: (scope: { block?: BlockSvg }) => string;
  callback: (scope: { block?: BlockSvg }) => void;
}): void {
  const candidates = [
    Blockly.ContextMenuRegistry,
    (Blockly as unknown as {
      default?: { ContextMenuRegistry?: typeof Blockly.ContextMenuRegistry };
    }).default?.ContextMenuRegistry,
  ];
  for (const candidate of candidates) {
    const reg = candidate?.registry as
      | { getItem?: (id: string) => unknown; register?: (entry: Record<string, unknown>) => void }
      | undefined;
    if (!reg || typeof reg.register !== "function") continue;
    if (reg.getItem?.(item.id)) {
      decorateBlockMenuShortcuts();
      return;
    }
    reg.register({
      ...item,
      scopeType: candidate?.ScopeType?.BLOCK ?? "block",
    });
    decorateBlockMenuShortcuts();
    return;
  }
}

/**
 * Idempotently decorate registered Blockly block context-menu items with their
 * keyboard shortcut hint. Safe to call again after late-registered custom items.
 */
export function decorateBlockMenuShortcuts(): void {
  const registry = contextMenuRegistry();
  if (!registry) return;
  for (const spec of BLOCK_MENU_SHORTCUTS) {
    const item = registry.getItem(spec.menuId);
    if (!item || item[SHORTCUT_DECORATED]) continue;
    const orig = item.displayText;
    if (typeof orig === "function") {
      item.displayText = (scope) => formatMenuWithShortcut(orig(scope), spec.hint);
    } else if (typeof orig === "string") {
      item.displayText = () => formatMenuWithShortcut(orig, spec.hint);
    } else {
      continue;
    }
    item[SHORTCUT_DECORATED] = true;
  }
}

/** Match a keydown event against our block shortcut table (pure, testable). */
export function matchBlockMenuShortcut(
  ev: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">,
): BlockMenuShortcutSpec | null {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return null;
  const key = (ev.key || "").toLowerCase();
  if (!key) return null;
  for (const spec of BLOCK_MENU_SHORTCUTS) {
    if (spec.handledByBlockly || !spec.key) continue;
    if (spec.key !== key) continue;
    const wantShift = Boolean(spec.shift);
    if (Boolean(ev.shiftKey) !== wantShift) continue;
    return spec;
  }
  return null;
}

/**
 * True when the keyboard event originates inside an editable input, CodeMirror,
 * Shoelace field, or JSpreadsheet cell where letter keys must type normally.
 */
export function isEditableEventTarget(ev: Event): boolean {
  const path = typeof ev.composedPath === "function" ? ev.composedPath() : [ev.target];
  for (const node of path) {
    if (!node || typeof node !== "object") continue;
    const el = node as {
      tagName?: string;
      isContentEditable?: boolean;
      classList?: { contains?: (cls: string) => boolean };
      closest?: (sel: string) => Element | null;
    };
    const tag = (el.tagName || "").toUpperCase();
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      tag === "SL-INPUT" ||
      tag === "SL-TEXTAREA" ||
      tag === "SL-SELECT" ||
      el.isContentEditable === true
    ) {
      return true;
    }
    if (
      el.classList?.contains?.("cm-editor") ||
      el.classList?.contains?.("jexcel") ||
      el.classList?.contains?.("jss_worksheet") ||
      el.classList?.contains?.("jss_editor") ||
      el.classList?.contains?.("blocklyHtmlInput")
    ) {
      return true;
    }
  }
  return false;
}

/** Return the currently selected BlockSvg on `workspace`, if any. */
export function selectedWorkspaceBlock(workspace: WorkspaceSvg): BlockSvg | null {
  const raw = (
    (Blockly.common as { getSelected?: () => unknown } | undefined)?.getSelected?.() ??
      (Blockly as unknown as { getSelected?: () => unknown }).getSelected?.()
  ) as (BlockSvg & { workspace?: WorkspaceSvg; isInFlyout?: boolean }) | null | undefined;
  if (!raw || typeof raw.getSvgRoot !== "function") return null;
  if (raw.isInFlyout) return null;
  if (raw.workspace && raw.workspace !== workspace) return null;
  return raw;
}

/**
 * Execute a shortcut against `block` via Blockly's ContextMenuRegistry so the
 * action obeys the exact same precondition and callback as the popup menu.
 */
export function runBlockMenuShortcut(
  block: Block,
  spec: BlockMenuShortcutSpec,
): boolean {
  const registry = contextMenuRegistry();
  const item = registry?.getItem(spec.menuId);
  if (!item || typeof item.callback !== "function") return false;
  const scope = { block };
  const state = typeof item.preconditionFn === "function"
    ? item.preconditionFn(scope)
    : "enabled";
  if (state !== "enabled") return false;
  item.callback(scope);
  return true;
}

/**
 * Decorate Blockly's block context menu with shortcut hints and attach the
 * keyboard listener for the currently selected block on `workspace`.
 */
export function installBlockMenuShortcuts(
  workspace: WorkspaceSvg,
  options?: { isActive?: () => boolean },
): () => void {
  decorateBlockMenuShortcuts();

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.defaultPrevented) return;
    if (options?.isActive && !options.isActive()) return;
    if (isEditableEventTarget(ev)) return;
    // Never steal keys when a Blockly inline field editor, dropdown, or context menu is open.
    if (Blockly.WidgetDiv?.isVisible?.()) return;
    if (Blockly.DropDownDiv?.isVisible?.()) return;
    if (typeof document !== "undefined" && document.querySelector(".blocklyWidgetDiv .blocklyMenu")) return;

    const spec = matchBlockMenuShortcut(ev);
    if (!spec) return;
    const block = selectedWorkspaceBlock(workspace);
    if (!block) return;

    if (runBlockMenuShortcut(block, spec)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("keydown", onKeyDown);
  }
  return () => {
    if (typeof document !== "undefined") {
      document.removeEventListener("keydown", onKeyDown);
    }
  };
}
