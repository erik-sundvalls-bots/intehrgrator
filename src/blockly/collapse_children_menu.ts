/**
 * Block context menu: expand / collapse children (#194).
 * Touch: a long-press on a block opens the same Blockly context menu.
 */
import type { Block, BlockSvg, WorkspaceSvg } from "blockly/core";
import { Blockly } from "./blockly_core.ts";
import { setChildBlocksCollapsed } from "./skeleton_loader.ts";
import { formatMenuWithShortcut, menuOptionLabelText } from "./block_menu_shortcuts.ts";

export const EXPAND_CHILDREN_MENU_ID = "intehrgrator_expand_children";
export const COLLAPSE_CHILDREN_MENU_ID = "intehrgrator_collapse_children";

const MENU_PATCHED = "__intehrCollapseChildrenMenu";
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 12;

type ContextMenuOption = {
  text?: string | HTMLElement;
  enabled?: boolean;
  callback?: () => void;
  weight?: number;
};

type GenerateContextMenuFn = (this: Block) => ContextMenuOption[] | null;

export interface CollapseChildrenLabels {
  expandChildren: () => string;
  collapseChildren: () => string;
}

function hasChildren(block: Block | null | undefined): boolean {
  if (!block) return false;
  return block.getChildren(false).some((child) =>
    !(typeof child.isShadow === "function" && child.isShadow())
  );
}

function contextMenuRegistry(): {
  registry: { getItem: (id: string) => unknown; register: (item: Record<string, unknown>) => void };
  ScopeType: { BLOCK: string };
} | null {
  const candidates = [
    Blockly.ContextMenuRegistry,
    (Blockly as unknown as { default?: { ContextMenuRegistry?: typeof Blockly.ContextMenuRegistry } })
      .default?.ContextMenuRegistry,
  ];
  for (const candidate of candidates) {
    if (candidate?.registry) {
      return candidate as unknown as {
        registry: { getItem: (id: string) => unknown; register: (item: Record<string, unknown>) => void };
        ScopeType: { BLOCK: string };
      };
    }
  }
  return null;
}

export function registerCollapseChildrenMenus(labels: CollapseChildrenLabels): void {
  const ctx = contextMenuRegistry();
  if (!ctx) return;
  if (!ctx.registry.getItem(EXPAND_CHILDREN_MENU_ID)) {
    ctx.registry.register({
      id: EXPAND_CHILDREN_MENU_ID,
      scopeType: ctx.ScopeType?.BLOCK ?? "block",
      weight: 5,
      displayText: () => labels.expandChildren(),
      preconditionFn: (scope: { block?: Block }) =>
        hasChildren(scope.block) ? "enabled" : "hidden",
      callback: (scope: { block?: Block }) => {
        if (scope.block) setChildBlocksCollapsed(scope.block, false);
      },
    });
  }
  if (!ctx.registry.getItem(COLLAPSE_CHILDREN_MENU_ID)) {
    ctx.registry.register({
      id: COLLAPSE_CHILDREN_MENU_ID,
      scopeType: ctx.ScopeType?.BLOCK ?? "block",
      weight: 6,
      displayText: () => labels.collapseChildren(),
      preconditionFn: (scope: { block?: Block }) =>
        hasChildren(scope.block) ? "enabled" : "hidden",
      callback: (scope: { block?: Block }) => {
        if (scope.block) setChildBlocksCollapsed(scope.block, true);
      },
    });
  }
}

export function installCollapseChildrenMenu(
  workspace: WorkspaceSvg,
  labels: CollapseChildrenLabels,
): void {
  registerCollapseChildrenMenus(labels);
  // The probe is created only to reach BlockSvg.prototype. Its create/delete
  // would otherwise sit in Blockly's event queue and later be mirrored onto
  // the minimap, which never received the create ("Can't delete non-existent block").
  const disabled = typeof Blockly.Events.disable === "function";
  if (disabled) Blockly.Events.disable();
  try {
    const probe = workspace.newBlock("text");
    const proto = Object.getPrototypeOf(probe) as
      | (object & { generateContextMenu?: GenerateContextMenuFn; [MENU_PATCHED]?: boolean })
      | null;
    if (proto && typeof proto.generateContextMenu === "function" && !proto[MENU_PATCHED]) {
      const original = proto.generateContextMenu;
      proto.generateContextMenu = function (this: Block) {
        const menu = original.call(this) ?? [];
        if (!hasChildren(this)) return menu;
        const expand = labels.expandChildren();
        const collapse = labels.collapseChildren();
        if (!menu.some((item) => menuOptionLabelText(item.text) === expand)) {
          menu.push({
            text: formatMenuWithShortcut(expand, "Shift+E"),
            enabled: true,
            callback: () => setChildBlocksCollapsed(this, false),
            weight: 5,
          });
        }
        if (!menu.some((item) => menuOptionLabelText(item.text) === collapse)) {
          menu.push({
            text: formatMenuWithShortcut(collapse, "Shift+C"),
            enabled: true,
            callback: () => setChildBlocksCollapsed(this, true),
            weight: 6,
          });
        }
        return menu;
      };
      proto[MENU_PATCHED] = true;
    }
    probe.dispose(false);
  } finally {
    if (disabled) Blockly.Events.enable();
  }
  installLongPressContextMenu(workspace);
}

function findBlockForElement(workspace: WorkspaceSvg, target: Element): { block: BlockSvg; el: Element } | null {
  let cursor: Element | null = target.closest(".blocklyDraggable");
  while (cursor) {
    const id = cursor.getAttribute("data-id");
    if (id) {
      const block = workspace.getBlockById?.(id) as BlockSvg | null | undefined;
      if (block && !block.isInFlyout) return { block, el: cursor };
    }
    cursor = cursor.parentElement?.closest(".blocklyDraggable") ?? null;
  }
  return null;
}

/**
 * Long-press (touch / pen) opens the Blockly block context menu cleanly on
 * iPadOS Safari, Android Chrome, and touch laptops.
 *
 * Uses capture-phase listeners on the workspace SVG so Blockly's own gesture
 * listeners cannot swallow pointerdown, cancels the active Blockly gesture
 * before calling `block.showContextMenu()`, and suppresses the immediate
 * finger-lift click/pointerup so the popup stays open.
 */
export function installLongPressContextMenu(workspace: WorkspaceSvg): void {
  const host = (workspace.getParentSvg?.() ?? workspace.getCanvas?.()) as
    | (Element & { _longPressMenu?: boolean })
    | null;
  if (!host || host._longPressMenu) return;
  host._longPressMenu = true;

  let timer = 0;
  let activePointerId: number | null = null;
  const activeTouchPointers = new Set<number>();
  let startX = 0;
  let startY = 0;
  let suppressReleaseUntil = 0;

  const clear = () => {
    if (timer) {
      globalThis.clearTimeout(timer);
      timer = 0;
    }
    activePointerId = null;
  };

  const openMenuAt = (hit: { block: BlockSvg; el: Element }, clientX: number, clientY: number) => {
    suppressReleaseUntil = Date.now() + 450;
    try {
      (workspace as WorkspaceSvg & { cancelCurrentGesture?: () => void }).cancelCurrentGesture?.();
    } catch {
      // ignore if no gesture is active
    }
    try {
      hit.block.select?.();
    } catch {
      // ignore
    }
    const synthetic = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 2,
    });
    const show = (hit.block as BlockSvg & { showContextMenu?: (e: Event) => void }).showContextMenu;
    if (typeof show === "function") {
      show.call(hit.block, synthetic);
    } else {
      hit.el.dispatchEvent(synthetic);
    }
  };

  host.addEventListener("pointerdown", (raw: Event) => {
    const event = raw as PointerEvent;
    if (event.pointerType === "mouse") return;
    activeTouchPointers.add(event.pointerId);
    // Multi-touch (pinch-zoom) cancels long-press immediately.
    if (activeTouchPointers.size > 1) {
      clear();
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".blocklyFlyout, .blocklyToolboxDiv, .blocklyZoom")) return;
    const hit = findBlockForElement(workspace, target);
    if (!hit) return;

    clear();
    activePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    timer = globalThis.setTimeout(() => {
      timer = 0;
      activePointerId = null;
      openMenuAt(hit, startX, startY);
    }, LONG_PRESS_MS);
  }, { capture: true });

  host.addEventListener("pointermove", (raw: Event) => {
    const event = raw as PointerEvent;
    if (activePointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - startX, event.clientY - startY) > LONG_PRESS_MOVE_PX) {
      clear();
    }
  }, { capture: true });

  const onPointerEnd = (raw: Event) => {
    const event = raw as PointerEvent;
    activeTouchPointers.delete(event.pointerId);
    if (activePointerId === event.pointerId) clear();
    if (Date.now() < suppressReleaseUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  host.addEventListener("pointerup", onPointerEnd, { capture: true });
  host.addEventListener("pointercancel", onPointerEnd, { capture: true });
  host.addEventListener("click", (raw: Event) => {
    if (Date.now() < suppressReleaseUntil) {
      raw.preventDefault();
      raw.stopPropagation();
    }
  }, { capture: true });
}
