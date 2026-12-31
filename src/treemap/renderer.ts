/**
 * Self-contained TermViz V8-inspired Cascaded Treemap DOM renderer (Decision 6A).
 *
 * Uses Lü & Fogarty (2008) content-sized cascaded box layout:
 * - Expanded containers shift their card up-left by CASCADE_OFFSET (4px) so
 *   children overhang down-right with zero wasted right/bottom padding.
 * - Leaf ELEMENT tiles are text-measured and compact so every label stays legible.
 * - Containers can be collapsed in place to compact blobs (`−` / `+`), drilled
 *   into via header click, or opened in Scoped Blockly (`Blockly ↗` / dblclick).
 * - Combines TermViz V8 openEHR RM colors with accessible status heatmaps.
 */
import type { DocumentIndex, TileStatus } from "../core/slice_engine.ts";
import { zipehrEmojiForRmType } from "../core/rm_emoji.ts";
import type { SkeletonNode } from "../types/mod.ts";
import { leaseCovers, type SlotLease } from "../agent/leases.ts";
import { leaseColor } from "../blockly/lease_markers.ts";
import { parseSourceDragPayload, type SourceDragPayload } from "../workbench/tree_views.ts";
import {
  buildTreemapHierarchy,
  computeCascadedTreemapLayout,
  isOpenEhrRmType,
  treemapTileDisplayLabel,
  type ComputedTreemapTile,
  type TreemapDatum,
  type TreemapOuterLayout,
  type TreemapStatusFilter,
} from "./hierarchy.ts";

export interface AiBulkTriageMeta {
  label: string;
  count: number;
  minConfidence?: number;
}

export interface TreemapRendererCallbacks {
  /** Called when the user clicks a container header to zoom/drill in. */
  onZoomChange?: (zoomRootId: string | null, originRect?: DOMRect | null) => void;
  /** Called when the user clicks "Open in Blockly" or double-clicks a tile. */
  onOpenInBlockly: (nodeId: string) => void;
  /** Called when the user clicks a leaf ELEMENT tile (opens inline popover). */
  onLeafClick?: (datum: TreemapDatum, anchorEl: HTMLElement) => void;
  /** Called when the user drops a source tree node onto a leaf tile. */
  onLeafDrop?: (datum: TreemapDatum, payload: SourceDragPayload, tileEl: HTMLElement) => void;
  /** Called when the user clicks an unscaffolded-optional ghost tile in Sparse mode. */
  onGhostClick?: (datum: TreemapDatum, anchorEl: HTMLElement) => void;
  /** Called when the user clicks Accept/Reject AI triage on a tile or container. */
  onAiTriage?: (
    nodeId: string,
    action: "accept" | "reject",
    bulk: boolean,
    meta?: AiBulkTriageMeta,
  ) => void;
  /** Called with a concise single-line summary while hovering a tile, or `null` when leaving. */
  onHoverStatus?: (text: string | null) => void;
  /** Called on right-click or touch long-press on a non-ghost tile. */
  onTileContextMenu?: (
    datum: TreemapDatum,
    tileEl: HTMLElement,
    coords: { x: number; y: number },
    helpers: { isCollapsed: boolean; toggleCollapse: () => void },
  ) => void;
}

export interface TreemapRenderState {
  index: DocumentIndex;
  zoomRootId: string | null;
  query: string;
  statusFilter: TreemapStatusFilter;
  selectedBlockId: string | null;
  /** Currently focused search hit ID from the prev/next hit navigator (#399). */
  focusedSearchHitId?: string | null;
  sparseFullSkeleton?: SkeletonNode[] | null;
  showAiBulkActions?: boolean;
  outerLayout?: TreemapOuterLayout;
  /** Optional depth cap (defaults to `Infinity` so all levels expand). */
  maxDepth?: number;
  /** Optional slotId -> author displayName map for ADR 0014 AI-author badges. */
  aiAuthorBySlot?: ReadonlyMap<string, string>;
  /** Active MCP agent slot leases to highlight on Treemap tiles (S-15). */
  leases?: readonly SlotLease[];
  /** Search strategy when `query` is non-empty (default `"lexical"`, #399). */
  searchMode?: "lexical" | "semantic" | "hybrid";
  /** Map of node id / slotId → semantic similarity % from EmbeddingGemma (#399). */
  semanticScores?: ReadonlyMap<string, number>;
}

const STATUS_GLYPH: Record<TileStatus, string> = {
  "unmapped": "○",
  "mandatory-missing": "⚠",
  "ai-draft": "✦",
  "mapped": "✓",
  "validation-error": "✕",
  "unscaffolded-optional": "+",
};

const STATUS_LABEL: Record<TileStatus, string> = {
  "unmapped": "Unmapped",
  "mandatory-missing": "Mandatory missing",
  "ai-draft": "AI draft",
  "mapped": "Mapped",
  "validation-error": "Validation error",
  "unscaffolded-optional": "Optional (not scaffolded)",
};

/** TermViz V8 openEHR RM + XML/JSON Schema accent palette. */
const RM_COLOR: Record<string, string> = {
  OBSERVATION: "#2f6f9f",
  EVALUATION: "#7a4b8c",
  ACTION: "#c46b1a",
  INSTRUCTION: "#b0882a",
  CLUSTER: "#0f6e6b",
  COMPOSITION: "#1c2430",
  SECTION: "#5c675f",
  ADMIN_ENTRY: "#5c675f",
  ENTRY: "#2f6f9f",
  EVENT_CONTEXT: "#5c675f",
  XML_ELEMENT: "#0284c7",
  XML_ATTRIBUTE: "#0369a1",
  JSON_OBJECT: "#b45309",
  JSON_ARRAY: "#c46b1a",
  SCHEMA_OBJECT: "#475569",
  SCHEMA_FIELD: "#5c675f",
  FOR_EACH_LIST: "#0d9488",
  INCLUDE_WHEN: "#d97706",
};

const LOGIC_KIND_LABEL: Record<string, string> = {
  formula: "ƒx Formula",
  table: "⊞ Table / Sheet",
  function: "λ Function",
  var: "$ Variable",
};

export interface TreemapRenderer {
  render(state: TreemapRenderState): void;
  focusTile(nodeId: string | null): boolean;
  animateZoom(direction: "in" | "out"): void;
  destroy(): void;
}

/** Concise single-line node summary for the footer status bar (omits long slot paths). */
export function formatHoverStatus(tile: ComputedTreemapTile): string {
  const d = tile.datum;
  const isLoop = d.rmType === "FOR_EACH_LIST";
  const isCond = d.rmType === "INCLUDE_WHEN";
  if (isLoop || isCond) {
    const prefix = isLoop ? "↻" : "?";
    const full = d.mappingSummary || d.label;
    const mapped = d.counts.mappedLeaves + d.counts.aiDraftLeaves;
    const countStr = d.counts.totalLeaves > 0 ? ` · ${mapped}/${d.counts.totalLeaves} mapped` : "";
    return `${prefix} ${full} (${isLoop ? "Loop" : "Condition"})${countStr}`;
  }
  const typeTag = d.valueRmType || d.rmType;
  const disp = treemapTileDisplayLabel(d);
  const titlePart = disp !== d.label
    ? `${disp} · ${d.label} (${typeTag})`
    : `${d.label} (${typeTag})`;
  const parts: string[] = [titlePart];
  if (d.isEmptyContainer) {
    parts.push("Empty container — click to edit in Scoped Blockly");
    return parts.join(" · ");
  }
  if (!d.isGhost && tile.siblingCount > 1) {
    parts.push(`#${tile.siblingIndex}/${tile.siblingCount}`);
  }
  parts.push(`${STATUS_GLYPH[d.status]} ${STATUS_LABEL[d.status]}`);
  if (d.logicKind && LOGIC_KIND_LABEL[d.logicKind]) {
    parts.push(LOGIC_KIND_LABEL[d.logicKind]);
  }
  if (!d.isGhost) {
    parts.push(d.mandatory ? "Mandatory" : "Optional");
  }
  if (d.mappingSummary) {
    parts.push(d.mappingSummary);
  } else if (!d.isLeaf && d.counts.totalLeaves > 0) {
    const mapped = d.counts.mappedLeaves + d.counts.aiDraftLeaves;
    const extras: string[] = [];
    if (d.counts.aiDraftLeaves > 0) extras.push(`${d.counts.aiDraftLeaves} AI`);
    if (d.counts.mandatoryMissingLeaves > 0) {
      extras.push(`${d.counts.mandatoryMissingLeaves} mandatory missing`);
    }
    parts.push(
      extras.length
        ? `${mapped}/${d.counts.totalLeaves} mapped (${extras.join(", ")})`
        : `${mapped}/${d.counts.totalLeaves} mapped`,
    );
  }
  if (d.hasAiDraft && d.aiConfidence !== undefined) {
    parts.push(`AI ${d.aiConfidence}%`);
  }
  if (typeof d.semanticScorePct === "number") {
    parts.push(`Semantic ${d.semanticScorePct}%`);
  }
  return parts.join(" · ");
}

let cachedScrollbarSize: number | null = null;

/** Measure native classic scrollbar width once (0 on overlay-scrollbar platforms). */
function measureScrollbarSize(): number {
  if (cachedScrollbarSize !== null) return cachedScrollbarSize;
  if (typeof document === "undefined" || !document.body) return 0;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:-9999px;left:-9999px;width:100px;height:100px;overflow:scroll;visibility:hidden;pointer-events:none;";
  document.body.append(probe);
  const size = Math.max(0, probe.offsetWidth - probe.clientWidth);
  probe.remove();
  cachedScrollbarSize = size;
  return size;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function createTreemapRenderer(
  host: HTMLElement,
  callbacks: TreemapRendererCallbacks,
): TreemapRenderer {
  const canvas = document.createElement("div");
  canvas.className = "treemap-canvas";
  canvas.setAttribute("role", "region");
  canvas.setAttribute("aria-label", "Template treemap overview");

  const stage = document.createElement("div");
  stage.className = "treemap-stage";
  canvas.append(stage);

  host.replaceChildren(canvas);

  let lastState: TreemapRenderState | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let resizeRafId: number | null = null;
  let lastHostW = 0;
  let lastHostH = 0;
  const collapsedIds = new Set<string>();

  // Sibling order hover-trace state (rebuilt on each paint).
  let orderOverlay: SVGSVGElement | null = null;
  let siblingsByParent = new Map<string, ComputedTreemapTile[]>();
  let tileElementsById = new Map<string, HTMLElement>();
  let activeSeqParentId: string | null = null;

  canvas.addEventListener("keydown", (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tm-focusable="1"]');
    if (!target || !canvas.contains(target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft") {
      const items = [...stage.querySelectorAll<HTMLElement>('[data-tm-focusable="1"]')];
      if (!items.length) return;
      const idx = items.indexOf(target);
      const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
      const next = items[(idx + delta + items.length) % items.length];
      if (next) {
        e.preventDefault();
        for (const it of items) it.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      target.click();
    } else if (e.key === "b" || e.key === "B") {
      const nodeId = target.dataset.blockId;
      if (nodeId) {
        e.preventDefault();
        callbacks.onOpenInBlockly(nodeId);
      }
    }
  });

  // Observe `host` (overflow: hidden), NOT `canvas` (overflow: auto), so toggling
  // scrollbars inside `canvas` can never shrink the observed element and cause a
  // ResizeObserver feedback / flicker loop.
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      if (!lastState) return;
      const w = Math.floor(host.clientWidth);
      const h = Math.floor(host.clientHeight);
      if (w <= 0 || h <= 0) return;
      if (w === lastHostW && h === lastHostH) return;
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        if (!lastState) return;
        const cw = Math.floor(host.clientWidth);
        const ch = Math.floor(host.clientHeight);
        if (cw <= 0 || ch <= 0) return;
        if (cw === lastHostW && ch === lastHostH) return;
        paint(lastState);
      });
    });
    resizeObserver.observe(host);
  }

  function clearSiblingSequence(): void {
    if (activeSeqParentId !== null) {
      const prevSiblings = siblingsByParent.get(activeSeqParentId) ?? [];
      for (const s of prevSiblings) {
        const el = tileElementsById.get(s.datum.id);
        el?.classList.remove("tm-tile--sibling-seq", "tm-tile--sibling-active");
      }
      activeSeqParentId = null;
    }
    if (orderOverlay) {
      orderOverlay.replaceChildren();
    }
  }

  function showSiblingSequence(parentId: string | null, hoveredId: string): void {
    if (!parentId) {
      clearSiblingSequence();
      return;
    }
    const siblings = siblingsByParent.get(parentId);
    if (!siblings || siblings.length < 2) {
      clearSiblingSequence();
      return;
    }
    if (activeSeqParentId !== parentId) {
      clearSiblingSequence();
      activeSeqParentId = parentId;
      for (const s of siblings) {
        tileElementsById.get(s.datum.id)?.classList.add("tm-tile--sibling-seq");
      }
      if (orderOverlay) {
        const defs = document.createElementNS(SVG_NS, "defs");
        const marker = document.createElementNS(SVG_NS, "marker");
        marker.setAttribute("id", "tm-seq-arrow");
        marker.setAttribute("viewBox", "0 0 8 8");
        marker.setAttribute("refX", "6.5");
        marker.setAttribute("refY", "4");
        marker.setAttribute("markerWidth", "6");
        marker.setAttribute("markerHeight", "6");
        marker.setAttribute("orient", "auto-start-reverse");
        const arrowPath = document.createElementNS(SVG_NS, "path");
        arrowPath.setAttribute("d", "M 0 1 L 7 4 L 0 7 z");
        arrowPath.setAttribute("fill", "rgba(0, 92, 83, 0.75)");
        marker.append(arrowPath);
        defs.append(marker);
        orderOverlay.append(defs);

        for (let i = 0; i < siblings.length - 1; i++) {
          const a = siblings[i];
          const b = siblings[i + 1];
          const x1 = a.x0 + 10;
          const y1 = a.y0 + 10;
          const x2 = b.x0 + 10;
          const y2 = b.y0 + 10;
          const dx = x2 - x1;
          const dy = y2 - y1;
          const dist = Math.hypot(dx, dy);
          if (dist < 14) continue;
          const padStart = 8;
          const padEnd = 10;
          const ux = dx / dist;
          const uy = dy / dist;
          const sx = x1 + ux * padStart;
          const sy = y1 + uy * padStart;
          const ex = x2 - ux * padEnd;
          const ey = y2 - uy * padEnd;

          const line = document.createElementNS(SVG_NS, "line");
          line.setAttribute("x1", String(Math.round(sx)));
          line.setAttribute("y1", String(Math.round(sy)));
          line.setAttribute("x2", String(Math.round(ex)));
          line.setAttribute("y2", String(Math.round(ey)));
          line.setAttribute("class", "tm-seq-line");
          line.setAttribute("marker-end", "url(#tm-seq-arrow)");
          orderOverlay.append(line);
        }
      }
    }
    for (const s of siblings) {
      const el = tileElementsById.get(s.datum.id);
      if (el) el.classList.toggle("tm-tile--sibling-active", s.datum.id === hoveredId);
    }
  }

  stage.addEventListener("pointerleave", () => {
    clearSiblingSequence();
    callbacks.onHoverStatus?.(null);
  });

  function hasHiddenAiDrafts(
    datum: TreemapDatum,
    depth: number,
    maxDepth: number,
  ): boolean {
    for (const child of datum.children) {
      if (child.isLeaf || child.children.length === 0) continue;
      const childDepth = depth + 1;
      const childIsBlob = collapsedIds.has(child.id) || childDepth >= maxDepth;
      if (childIsBlob) {
        if (child.counts.aiDraftLeaves > 0) return true;
      } else if (hasHiddenAiDrafts(child, childDepth, maxDepth)) {
        return true;
      }
    }
    return false;
  }

  function lowestAiConfidence(datum: TreemapDatum): number | undefined {
    let min: number | undefined;
    function walk(node: TreemapDatum): void {
      if (node.hasAiDraft && typeof node.aiConfidence === "number") {
        min = min === undefined ? node.aiConfidence : Math.min(min, node.aiConfidence);
      }
      for (const child of node.children) walk(child);
    }
    walk(datum);
    return min;
  }

  function resolveAiAuthor(
    d: TreemapDatum,
    aiAuthorBySlot?: ReadonlyMap<string, string>,
  ): string | undefined {
    if (d.aiAuthor) return d.aiAuthor;
    if (!aiAuthorBySlot || !d.slotId) return undefined;
    const direct = aiAuthorBySlot.get(d.slotId);
    if (direct) return direct;
    const norm = d.slotId.replace(/\/{2,}/g, "/");
    for (const [k, v] of aiAuthorBySlot.entries()) {
      const nk = k.replace(/\/{2,}/g, "/");
      if (nk === norm || nk.startsWith(`${norm}/value`)) return v;
    }
    return undefined;
  }

  function resolveTileLease(
    d: TreemapDatum,
    leases?: readonly SlotLease[],
  ): SlotLease | undefined {
    if (!leases?.length || !d.slotId) return undefined;
    for (const lease of leases) {
      if (leaseCovers(lease, d.slotId)) return lease;
      const normSlot = d.slotId.replace(/\/{2,}/g, "/");
      const normLease = lease.slotId.replace(/\/{2,}/g, "/");
      if (normSlot === normLease || normLease.startsWith(`${normSlot}/value`)) return lease;
    }
    return undefined;
  }

  function renderTileElement(
    tile: ComputedTreemapTile,
    state: TreemapRenderState,
    openEhrTree: boolean,
    maxDepth: number,
  ): HTMLElement {
    const d = tile.datum;
    const isLoopRibbon = d.rmType === "FOR_EACH_LIST";
    const isCondRibbon = d.rmType === "INCLUDE_WHEN";
    const isRibbon = isLoopRibbon || isCondRibbon;
    const rmAccent = RM_COLOR[d.rmType] ?? "#5c675f";
    const showOrder = !d.isGhost && !isRibbon && tile.siblingCount > 1 &&
      (!openEhrTree || tile.depth === 1);
    const aiAuthor = !d.isGhost ? resolveAiAuthor(d, state.aiAuthorBySlot) : undefined;
    const activeLease = !d.isGhost ? resolveTileLease(d, state.leases) : undefined;

    const displayTitle = treemapTileDisplayLabel(d);
    const el = document.createElement("div");
    el.className = [
      "tm-tile",
      tile.isBlob
        ? "tm-tile--blob"
        : tile.isContainer
        ? "tm-tile--container"
        : "tm-tile--leaf",
      d.isEmptyContainer ? "tm-tile--empty-container" : "",
      isRibbon ? "tm-tile--ribbon" : "",
      isLoopRibbon ? "tm-tile--loop" : "",
      isCondRibbon ? "tm-tile--cond" : "",
      `tm-status--${d.status}`,
      `tm-depth--${Math.min(tile.depth, 4)}`,
      state.selectedBlockId === d.id ? "tm-tile--selected" : "",
      state.focusedSearchHitId === d.id ? "tm-tile--search-focus" : "",
      activeLease ? "tm-tile--leased" : "",
    ].filter(Boolean).join(" ");
    el.dataset.blockId = d.id;
    el.dataset.rmType = d.rmType;
    el.dataset.status = d.status;
    el.dataset.label = d.label;
    if (d.containingAttribute) el.dataset.containingAttribute = d.containingAttribute;
    if (d.isEmptyContainer) el.dataset.emptyContainer = "1";
    if (d.slotId) el.dataset.slotId = d.slotId;
    if (d.logicKind) el.dataset.logicKind = d.logicKind;
    if (aiAuthor) el.dataset.aiAuthor = aiAuthor;
    if (activeLease) el.dataset.leasedBy = activeLease.displayName;
    if (showOrder) {
      el.dataset.siblingIndex = String(tile.siblingIndex);
      el.dataset.siblingCount = String(tile.siblingCount);
    }
    if (tile.parentId) {
      el.dataset.parentId = tile.parentId;
    }
    el.style.left = `${tile.x0}px`;
    el.style.top = `${tile.y0}px`;
    el.style.width = `${tile.cardW}px`;
    el.style.height = `${tile.cardH}px`;
    el.style.zIndex = String(
      state.focusedSearchHitId === d.id ? 30 : Math.min(tile.depth, 18),
    );
    el.style.setProperty("--tm-rm-color", rmAccent);
    if (activeLease) {
      el.style.setProperty("--tm-lease-color", leaseColor(activeLease));
    }
    const orderAria = showOrder ? `, #${tile.siblingIndex} of ${tile.siblingCount}` : "";
    const ariaLabelPrefix = displayTitle !== d.label
      ? `${displayTitle} · ${d.label}`
      : d.label;
    el.setAttribute(
      "aria-label",
      `${ariaLabelPrefix} (${d.rmType}${orderAria}) — ${STATUS_LABEL[d.status]}`,
    );

    const isHeaderRow = tile.isContainer || tile.isBlob;
    const header = document.createElement("div");
    header.className = isHeaderRow ? "tm-header" : "tm-leaf-body";

    const orderBadge = showOrder ? document.createElement("span") : null;
    if (orderBadge) {
      orderBadge.className = "tm-order";
      orderBadge.setAttribute("aria-hidden", "true");
      orderBadge.textContent = String(tile.siblingIndex);
      orderBadge.addEventListener("pointerenter", () => {
        showSiblingSequence(tile.parentId, d.id);
      });
      orderBadge.addEventListener("pointerleave", (e) => {
        const next = e.relatedTarget as HTMLElement | null;
        if (!next || !next.closest(".tm-order")) {
          clearSiblingSequence();
        }
      });
    }

    const glyph = document.createElement("span");
    glyph.className = isRibbon ? "tm-ribbon-glyph" : "tm-status-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = isLoopRibbon ? "↻" : isCondRibbon ? "?" : STATUS_GLYPH[d.status];

    // Compact ZipEHR RM/datatype emoji: always shown on framed empty containers (hiding generic
    // `ITEM_TREE`/`ITEM_LIST` wire names behind `protocol 🌳`) and on zoomed/wide openEHR value leaves.
    const rmEmojiType = d.isEmptyContainer ? d.rmType : (d.valueRmType || d.rmType);
    const showRmEmoji = !isRibbon && openEhrTree && (
      d.isEmptyContainer ||
      (!isHeaderRow && Boolean(d.valueRmType) && (Boolean(state.zoomRootId) || tile.cardW >= 115))
    );
    const rmEmojiStr = showRmEmoji ? zipehrEmojiForRmType(rmEmojiType) : undefined;
    const rmEmojiEl = rmEmojiStr ? document.createElement("span") : null;
    if (rmEmojiEl && rmEmojiStr) {
      rmEmojiEl.className = "tm-rm-emoji";
      rmEmojiEl.textContent = rmEmojiStr;
      rmEmojiEl.title = d.isEmptyContainer
        ? `${displayTitle}: ${d.label} (${d.rmType}) — Empty container`
        : `${rmEmojiType}`;
      rmEmojiEl.setAttribute("aria-hidden", "true");
    }

    const title = document.createElement("span");
    title.className = "tm-title";
    title.textContent = displayTitle;
    if (isRibbon && d.mappingSummary) {
      title.title = d.mappingSummary;
    } else if (d.isEmptyContainer) {
      title.title = `${displayTitle} · ${d.label} (${d.rmType}) — Empty container; click to open in Scoped Blockly`;
    }

    const appendBadges = (target: HTMLElement) => {
      if (typeof d.semanticScorePct === "number") {
        const pct = Math.max(0, Math.min(100, Math.round(d.semanticScorePct)));
        const band = pct >= 70 ? "high" : pct >= 45 ? "mid" : "low";
        const pie = document.createElement("span");
        pie.className = `tm-semantic-pie tm-semantic-pie--${band}`;
        pie.dataset.tmSemanticScore = String(pct);
        pie.style.setProperty("--tm-pie-pct", String(pct));
        pie.setAttribute("role", "img");
        pie.setAttribute("aria-label", `Semantic similarity ${pct}%`);
        pie.title = `Semantic similarity ${pct}% (local EmbeddingGemma)`;
        target.append(pie);
      }
      if (!isRibbon && d.hasLoop) {
        const b = document.createElement("span");
        b.className = "tm-logic-badge tm-logic-badge--loop";
        b.textContent = "↻";
        b.title = "Wrapped in a For each list loop";
        target.append(b);
      }
      if (!isRibbon && d.hasCondition) {
        const b = document.createElement("span");
        b.className = "tm-logic-badge tm-logic-badge--cond";
        b.textContent = "?";
        b.title = "Guarded by an Include when condition";
        target.append(b);
      }
      if (!isRibbon && d.logicKind) {
        const badgeMeta: Record<string, { text: string; cls: string; label: string; clickable: boolean }> = {
          formula: { text: "ƒx", cls: "tm-logic-badge--fx", label: "Formula", clickable: true },
          table: { text: "⊞", cls: "tm-logic-badge--table", label: "Decision table / sheet", clickable: true },
          function: { text: "λ", cls: "tm-logic-badge--fn", label: "Function call", clickable: true },
          var: { text: "$", cls: "tm-logic-badge--var", label: "Variable / loop item", clickable: false },
        };
        const meta = badgeMeta[d.logicKind];
        if (meta) {
          const b = document.createElement(meta.clickable ? "button" : "span");
          if (b instanceof HTMLButtonElement) b.type = "button";
          b.className = `tm-logic-badge ${meta.cls}`;
          b.textContent = meta.text;
          const exprPart = d.mappingSummary ? `: ${d.mappingSummary}` : "";
          b.title = meta.clickable
            ? `${meta.label}${exprPart} — Click to edit in Scoped Blockly`
            : `${meta.label}${exprPart}`;
          if (meta.clickable) {
            b.addEventListener("click", (e) => {
              e.stopPropagation();
              callbacks.onOpenInBlockly(d.id);
            });
          }
          target.append(b);
        }
      }
      if (aiAuthor) {
        const b = document.createElement("span");
        b.className = "tm-ai-author-badge";
        b.textContent = "AI";
        b.title = `Written by ${aiAuthor}`;
        target.append(b);
      }
      if (activeLease) {
        const b = document.createElement("span");
        b.className = "tm-lease-badge";
        b.textContent = `🔒 ${activeLease.displayName}`;
        b.title = `Leased by ${activeLease.displayName}${activeLease.subtree ? " (subtree)" : ""}`;
        target.append(b);
      }
    };

    if (isHeaderRow) {
      if (orderBadge) header.append(orderBadge);
      header.append(glyph, title);
      appendBadges(header);
      if (!d.isGhost && d.counts.totalLeaves > 0) {
        const stat = document.createElement("span");
        stat.className = "tm-stat";
        const done = d.counts.mappedLeaves + d.counts.aiDraftLeaves;
        stat.textContent = `${done}/${d.counts.totalLeaves}`;
        header.append(stat);
      }

      if (!d.isGhost && !tile.isBlob) {
        const actions = document.createElement("span");
        actions.className = "tm-header-actions";

        const canBulkAccept = state.showAiBulkActions &&
          d.counts.aiDraftLeaves > 0 &&
          Boolean(callbacks.onAiTriage) &&
          !hasHiddenAiDrafts(d, tile.depth, maxDepth);
        if (canBulkAccept) {
          const minConfidence = lowestAiConfidence(d);
          const acceptBtn = document.createElement("button");
          acceptBtn.type = "button";
          acceptBtn.className = "tm-action-btn tm-action-btn--accept";
          acceptBtn.title = minConfidence !== undefined
            ? `Accept ${d.counts.aiDraftLeaves} visible AI draft(s) in ${d.label} (lowest ${minConfidence}%)`
            : `Accept ${d.counts.aiDraftLeaves} visible AI draft(s) in ${d.label}`;
          acceptBtn.textContent = "✓ AI";
          acceptBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            callbacks.onAiTriage?.(d.id, "accept", true, {
              label: d.label,
              count: d.counts.aiDraftLeaves,
              minConfidence,
            });
          });
          actions.append(acceptBtn);
        }

        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "tm-action-btn tm-open-blockly-btn";
        openBtn.title = `Open ${d.label} in Scoped Blockly`;
        openBtn.textContent = "Blockly ↗";
        openBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          callbacks.onOpenInBlockly(d.id);
        });
        actions.append(openBtn);

        if (d.children.length > 0) {
          const collapseBtn = document.createElement("button");
          collapseBtn.type = "button";
          collapseBtn.className = "tm-collapse-btn";
          collapseBtn.title = `Collapse ${d.label} to blob`;
          collapseBtn.setAttribute("aria-label", `Collapse ${d.label}`);
          collapseBtn.textContent = "−";
          collapseBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            collapsedIds.add(d.id);
            if (lastState) paint(lastState);
          });
          actions.append(collapseBtn);
        }

        header.append(actions);
      }
    } else {
      const topRow = document.createElement("div");
      topRow.className = "tm-leaf-row";
      if (orderBadge) topRow.append(orderBadge);
      topRow.append(glyph);
      if (rmEmojiEl) topRow.append(rmEmojiEl);
      topRow.append(title);
      appendBadges(topRow);
      header.append(topRow);
      if (d.mappingSummary) {
        const sub = document.createElement("div");
        sub.className = "tm-leaf-summary";
        sub.textContent = d.mappingSummary;
        header.append(sub);
      }
    }

    el.append(header);

    el.addEventListener("pointerenter", () => {
      callbacks.onHoverStatus?.(formatHoverStatus(tile));
    });
    el.addEventListener("pointerleave", (e) => {
      const next = e.relatedTarget as HTMLElement | null;
      if (!next || !next.closest(".tm-tile")) {
        callbacks.onHoverStatus?.(null);
      }
    });

    if (d.isGhost) {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onGhostClick?.(d, el);
      });
    } else if (tile.isBlob) {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (collapsedIds.has(d.id)) {
          collapsedIds.delete(d.id);
          if (lastState) paint(lastState);
        } else {
          callbacks.onZoomChange?.(d.id, el.getBoundingClientRect());
        }
      });
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        callbacks.onOpenInBlockly(d.id);
      });
    } else if (tile.isContainer) {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isRibbon && d.children.length === 0) {
          callbacks.onOpenInBlockly(d.id);
        } else {
          callbacks.onZoomChange?.(d.id, el.getBoundingClientRect());
        }
      });
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        callbacks.onOpenInBlockly(d.id);
      });
    } else if (d.isEmptyContainer) {
      // Non-leaf empty structural container (`ITEM_TREE`, `ITEM_LIST`, `CLUSTER`):
      // open in Scoped Blockly rather than the value-binding leaf editor.
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onOpenInBlockly(d.id);
      });
    } else {
      el.tabIndex = state.selectedBlockId === d.id ? 0 : -1;
      el.dataset.tmFocusable = "1";
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onLeafClick?.(d, el);
      });
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        callbacks.onOpenInBlockly(d.id);
      });
      if (!d.isGhost && callbacks.onLeafDrop) {
        el.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "link";
          el.classList.add("tm-leaf-drop-target");
        });
        el.addEventListener("dragleave", () => {
          el.classList.remove("tm-leaf-drop-target");
        });
        el.addEventListener("drop", (e) => {
          e.preventDefault();
          e.stopPropagation();
          el.classList.remove("tm-leaf-drop-target");
          const payload = parseSourceDragPayload(e.dataTransfer);
          if (payload) callbacks.onLeafDrop?.(d, payload, el);
        });
      }
    }

    if (!d.isGhost && callbacks.onTileContextMenu) {
      const openMenu = (x: number, y: number) => {
        callbacks.onTileContextMenu?.(d, el, { x, y }, {
          isCollapsed: collapsedIds.has(d.id),
          toggleCollapse: () => {
            if (collapsedIds.has(d.id)) collapsedIds.delete(d.id);
            else collapsedIds.add(d.id);
            if (lastState) paint(lastState);
          },
        });
      };
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openMenu(e.clientX, e.clientY);
      });
      // Touch/pen long-press (500ms, cancels on >10px movement) mirrors Blockly touch menu.
      let lpTimer: ReturnType<typeof setTimeout> | null = null;
      let lpStartX = 0;
      let lpStartY = 0;
      let lpTriggered = false;
      const clearLp = () => {
        if (lpTimer !== null) {
          clearTimeout(lpTimer);
          lpTimer = null;
        }
      };
      el.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
        if ((e.target as HTMLElement | null)?.closest("button")) return;
        lpStartX = e.clientX;
        lpStartY = e.clientY;
        lpTriggered = false;
        clearLp();
        lpTimer = setTimeout(() => {
          lpTimer = null;
          lpTriggered = true;
          openMenu(lpStartX, lpStartY);
        }, 500);
      });
      el.addEventListener("pointermove", (e) => {
        if (lpTimer === null) return;
        if (Math.hypot(e.clientX - lpStartX, e.clientY - lpStartY) > 10) {
          clearLp();
        }
      });
      el.addEventListener("pointerup", clearLp);
      el.addEventListener("pointercancel", clearLp);
      el.addEventListener("click", (e) => {
        if (lpTriggered) {
          lpTriggered = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    }

    return el;
  }

  function paint(state: TreemapRenderState): void {
    lastState = state;
    callbacks.onHoverStatus?.(null);
    clearSiblingSequence();

    // Measure the outer `host` (overflow: hidden) rather than `canvas` so
    // scrollbar appearance/disappearance cannot alter our input dimensions.
    const viewportW = Math.floor(host.clientWidth || canvas.clientWidth || 720);
    const viewportH = Math.floor(host.clientHeight || canvas.clientHeight || 420);
    lastHostW = viewportW;
    lastHostH = viewportH;

    const rootDatum = buildTreemapHierarchy(state.index, {
      zoomRootId: state.zoomRootId,
      sparseFullSkeleton: state.sparseFullSkeleton,
      filter: {
        query: state.query,
        statusFilter: state.statusFilter,
        searchMode: state.searchMode,
        semanticScores: state.semanticScores,
      },
    });

    if (!rootDatum || rootDatum.children.length === 0) {
      const empty = document.createElement("div");
      empty.className = "treemap-empty";
      empty.textContent = state.query || state.statusFilter !== "all"
        ? "No template nodes match the current search/filter."
        : "Load a target template to view its Treemap overview.";
      canvas.style.overflowX = "hidden";
      canvas.style.overflowY = "hidden";
      stage.style.width = "100%";
      stage.style.height = "100%";
      siblingsByParent = new Map();
      tileElementsById = new Map();
      orderOverlay = null;
      stage.replaceChildren(empty);
      return;
    }

    // Expand all nesting levels by default (Infinity) so every leaf is directly
    // clickable and zero matches are ever hidden; callers can still pass a finite
    // `state.maxDepth` (e.g. a future overview depth slider) when unfiltered.
    const isFiltered = Boolean(state.query.trim()) || state.statusFilter !== "all";
    const maxDepth = isFiltered ? Infinity : (state.maxDepth ?? Infinity);
    const outerLayout: TreemapOuterLayout = state.outerLayout ?? "columns";
    const openEhrTree = isOpenEhrRmType(rootDatum.rmType);
    const sb = measureScrollbarSize();

    // Deterministic scrollbar decision:
    // - In `columns` mode, columns grow horizontally; if a bottom horizontal scrollbar is
    //   needed on classic-scrollbar platforms, re-pack once for `viewportH - sb` so columns
    //   wrap cleanly above the horizontal scrollbar without triggering a vertical scrollbar.
    // - In `pack` mode, pack for full viewport first; if vertical scrolling is needed,
    //   re-pack once for `viewportW - sb` so horizontal content fits without an X scrollbar.
    let layout = computeCascadedTreemapLayout(
      rootDatum,
      Math.max(320, viewportW),
      Math.max(220, viewportH),
      { maxDepth, collapsedIds, outerLayout },
    );
    let needsH = false;
    let needsV = false;
    if (outerLayout === "columns") {
      needsH = layout.naturalWidth > viewportW;
      if (needsH && sb > 0 && viewportH - sb >= 180) {
        layout = computeCascadedTreemapLayout(
          rootDatum,
          Math.max(320, viewportW),
          viewportH - sb,
          { maxDepth, collapsedIds, outerLayout },
        );
        needsH = layout.naturalWidth > viewportW;
      }
      const innerH = needsH ? Math.max(180, viewportH - sb) : Math.max(180, viewportH);
      needsV = layout.naturalHeight > innerH;
    } else {
      needsV = layout.naturalHeight > viewportH;
      if (needsV && sb > 0 && viewportW - sb >= 320) {
        layout = computeCascadedTreemapLayout(
          rootDatum,
          viewportW - sb,
          Math.max(220, viewportH),
          { maxDepth, collapsedIds, outerLayout },
        );
        needsV = layout.naturalHeight > viewportH;
      }
      const innerW = needsV ? Math.max(320, viewportW - sb) : Math.max(320, viewportW);
      needsH = layout.naturalWidth > innerW;
      if (needsH && !needsV && sb > 0 && layout.naturalHeight > Math.max(220, viewportH - sb)) {
        needsV = true;
        if (viewportW - sb >= 320) {
          layout = computeCascadedTreemapLayout(
            rootDatum,
            viewportW - sb,
            Math.max(220, viewportH - sb),
            { maxDepth, collapsedIds, outerLayout },
          );
        }
      }
    }

    canvas.style.overflowX = needsH ? "auto" : "hidden";
    canvas.style.overflowY = needsV ? "auto" : "hidden";
    stage.style.width = needsH ? `${layout.naturalWidth}px` : "100%";
    stage.style.height = needsV ? `${layout.naturalHeight}px` : "100%";

    siblingsByParent = new Map();
    tileElementsById = new Map();

    const frag = document.createDocumentFragment();
    for (const tile of layout.tiles) {
      const showOrder = !tile.datum.isGhost &&
        tile.siblingCount > 1 &&
        (!openEhrTree || tile.depth === 1);
      if (showOrder && tile.parentId) {
        const list = siblingsByParent.get(tile.parentId);
        if (list) list.push(tile);
        else siblingsByParent.set(tile.parentId, [tile]);
      }
      const tileEl = renderTileElement(tile, state, openEhrTree, maxDepth);
      tileElementsById.set(tile.datum.id, tileEl);
      frag.append(tileEl);
    }

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "tm-order-overlay");
    svg.setAttribute("aria-hidden", "true");
    orderOverlay = svg;
    frag.append(svg);

    stage.replaceChildren(frag);
    const focusables = stage.querySelectorAll<HTMLElement>('[data-tm-focusable="1"]');
    if (focusables.length > 0 && ![...focusables].some((f) => f.tabIndex === 0)) {
      focusables[0]!.tabIndex = 0;
    }
  }

  function focusTile(nodeId: string | null): boolean {
    for (const tileEl of tileElementsById.values()) {
      tileEl.classList.remove("tm-tile--search-focus");
    }
    if (!nodeId) return false;
    const target = tileElementsById.get(nodeId);
    if (!target) return false;
    target.classList.add("tm-tile--search-focus");
    target.style.zIndex = "30";
    // Pan canvas smoothly if the tile lies outside the visible scroll viewport.
    const cRect = canvas.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const outside =
      tRect.left < cRect.left + 8 ||
      tRect.right > cRect.right - 8 ||
      tRect.top < cRect.top + 8 ||
      tRect.bottom > cRect.bottom - 8;
    if (outside) {
      target.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
    return true;
  }

  function animateZoom(direction: "in" | "out"): void {
    stage.classList.remove("treemap-stage--zoom-in", "treemap-stage--zoom-out");
    // Force reflow so rapid consecutive zooms re-trigger CSS keyframe animation.
    void stage.offsetWidth;
    stage.classList.add(
      direction === "in" ? "treemap-stage--zoom-in" : "treemap-stage--zoom-out",
    );
    canvas.scrollTop = 0;
    canvas.scrollLeft = 0;
  }

  return {
    render: paint,
    focusTile,
    animateZoom,
    destroy() {
      callbacks.onHoverStatus?.(null);
      if (resizeRafId !== null) {
        cancelAnimationFrame(resizeRafId);
        resizeRafId = null;
      }
      resizeObserver?.disconnect();
      host.replaceChildren();
    },
  };
}
