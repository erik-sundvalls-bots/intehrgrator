/**
 * Contextual right-click / touch long-press menu for Treemap tiles.
 *
 * Mirrors sensible Blockly block context-menu actions directly in Treemap view:
 * Edit mapping, Open in Scoped Blockly, Zoom / Collapse-Expand, → AI chat,
 * Switch DV_TEXT ↔ DV_CODED_TEXT, Accept/Reject AI draft, Clear mapping,
 * Duplicate block, and Delete block.
 */
import type { TreemapDatum } from "./hierarchy.ts";
import { treemapTileDisplayLabel } from "./hierarchy.ts";

export interface TreemapContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  action: () => void;
}

export interface TreemapContextMenuController {
  open(
    datum: TreemapDatum,
    coords: { x: number; y: number },
    items: readonly TreemapContextMenuItem[],
  ): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createTreemapContextMenu(): TreemapContextMenuController {
  const menu = document.createElement("div");
  menu.className = "tm-context-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);

  let openedAt = 0;

  const close = () => {
    menu.hidden = true;
    menu.replaceChildren();
  };

  const onDocPointerDown = (e: PointerEvent) => {
    if (menu.hidden) return;
    if (!menu.contains(e.target as Node | null)) close();
  };
  const onDocKeyDown = (e: KeyboardEvent) => {
    if (menu.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  const onWindowResize = () => {
    if (!menu.hidden) close();
  };
  const onScroll = (e: Event) => {
    if (menu.hidden) return;
    // Ignore asynchronous scroll-into-view events fired immediately as right-click opens the menu.
    if (performance.now() - openedAt < 120) return;
    const target = e.target as Element | null;
    if (target && target !== document && target !== document.documentElement && !target.classList?.contains("treemap-canvas")) {
      return;
    }
    close();
  };

  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown);
  globalThis.addEventListener("resize", onWindowResize);
  globalThis.addEventListener("scroll", onScroll, true);

  return {
    open(datum, coords, items) {
      if (items.length === 0) {
        close();
        return;
      }
      openedAt = performance.now();
      menu.replaceChildren();
      menu.setAttribute("aria-label", `Actions for ${treemapTileDisplayLabel(datum)}`);

      const hdr = document.createElement("div");
      hdr.className = "tm-ctx-header";
      hdr.textContent = treemapTileDisplayLabel(datum);
      const badge = document.createElement("span");
      badge.className = "tm-ctx-rm";
      badge.textContent = datum.valueRmType || datum.rmType;
      hdr.append(badge);
      menu.append(hdr);

      let hadItems = false;
      for (const item of items) {
        if (item.separatorBefore && hadItems) {
          const sep = document.createElement("div");
          sep.className = "tm-ctx-sep";
          sep.setAttribute("role", "separator");
          menu.append(sep);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-ctx-item${item.danger ? " tm-ctx-item--danger" : ""}`;
        btn.setAttribute("role", "menuitem");
        btn.dataset.tmCtxAction = item.id;

        const labelSpan = document.createElement("span");
        labelSpan.className = "tm-ctx-label";
        labelSpan.textContent = item.label;
        btn.append(labelSpan);

        if (item.shortcut) {
          const kbd = document.createElement("kbd");
          kbd.className = "tm-ctx-kbd";
          kbd.textContent = item.shortcut;
          btn.append(kbd);
        }

        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          close();
          item.action();
        });
        menu.append(btn);
        hadItems = true;
      }

      menu.hidden = false;
      const vw = globalThis.innerWidth || 1200;
      const vh = globalThis.innerHeight || 800;
      const rect = menu.getBoundingClientRect();
      const left = Math.max(8, Math.min(vw - rect.width - 8, coords.x));
      const top = Math.max(8, Math.min(vh - rect.height - 8, coords.y));
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
    },
    close,
    isOpen: () => !menu.hidden,
    destroy() {
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onDocKeyDown);
      globalThis.removeEventListener("resize", onWindowResize);
      globalThis.removeEventListener("scroll", onScroll, true);
      menu.remove();
    },
  };
}
