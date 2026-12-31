/**
 * Target schema tree: SkeletonNode → Source-pane-shaped rows, plus canvas drag MIME.
 *
 * Drag onto empty canvas is product recovery. Leaf → scaffold-target chip and
 * subtree → default-context-map value socket are handled by the web app drop path.
 */

import type { SchemaTreeNode, SkeletonNode } from "../types/mod.ts";
import { optionalSourceRmGaps } from "../core/source/rm_tree_disclosure.ts";
import {
  appendSchemaLabelContent,
  createOptionalRmToggle,
  helpfulRmAttributeLabel,
  rmExpansionPaths,
  type SchemaTreeRenderOptions,
} from "./tree_views.ts";

/** Custom MIME for Target schema → Blockly canvas drag. */
export const TARGET_DRAG_MIME = "application/x-intehrgrator-target";

export interface TargetDragPayload {
  slotId: string;
}

export function parseTargetDragPayload(dt: DataTransfer | null): TargetDragPayload | null {
  const fromTransfer = parseTargetDragPayloadFromTransfer(dt);
  if (fromTransfer) return fromTransfer;
  return activeTargetDrag;
}

let activeTargetDrag: TargetDragPayload | null = null;

export function getActiveTargetDrag(): TargetDragPayload | null {
  return activeTargetDrag;
}

function parseTargetDragPayloadFromTransfer(dt: DataTransfer | null): TargetDragPayload | null {
  if (!dt) return null;
  const raw = dt.getData(TARGET_DRAG_MIME) || dt.getData("text/plain");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TargetDragPayload>;
    if (parsed.slotId && typeof parsed.slotId === "string") {
      return { slotId: parsed.slotId };
    }
  } catch {
    // slotId as plain text (Playwright text-only drops)
  }
  if (raw.includes("/") || raw.includes("::") || raw.startsWith("#")) {
    return { slotId: raw };
  }
  return null;
}

export function findParentSkeletonNode(
  nodes: SkeletonNode[],
  slotId: string,
  parent: SkeletonNode | null = null,
): SkeletonNode | null {
  for (const node of nodes) {
    if (node.slotId === slotId) return parent;
    const inner = findParentSkeletonNode(node.children, slotId, node);
    if (inner || node.children.some((child) => child.slotId === slotId)) {
      return inner ?? node;
    }
  }
  return null;
}

export function findSkeletonNodeIn(
  nodes: SkeletonNode[],
  slotId: string,
): SkeletonNode | undefined {
  for (const node of nodes) {
    if (node.slotId === slotId) return node;
    const nested = findSkeletonNodeIn(node.children, slotId);
    if (nested) return nested;
  }
  return undefined;
}

/** A target tree row; `altLabels` = the label in the target's other languages (hover, #279). */
export interface TargetTreeNode extends SchemaTreeNode {
  altLabels?: string;
  children: TargetTreeNode[];
}

/** Full target (including optional template nodes) for the Target schema tab. */
export function targetSchemaTreeFromSkeleton(
  nodes: SkeletonNode[],
  altLabels?: (slotId: string) => string | undefined,
): TargetTreeNode[] {
  const toTree = (node: SkeletonNode): TargetTreeNode => {
    const alt = altLabels?.(node.slotId);
    return {
      path: node.slotId,
      name: node.label || node.rmType || node.blockType,
      type: node.rmType || node.blockType,
      multiplicity: node.multiplicity ?? node.effectiveCardinality,
      description: node.documentation,
      ...(node.rmAttribute ? { rmAttribute: node.rmAttribute } : {}),
      ...(alt ? { altLabels: alt } : {}),
      children: node.children.map(toTree),
    };
  };
  return nodes.map(toTree);
}

export type TargetTreeSelectHandler = (slotId: string, event?: MouseEvent) => void;

export type TargetSlotStatus = "mapped" | "ai-unreviewed" | "mandatory-missing" | "error";

export interface TargetSchemaTreeOptions {
  /** openEHR targets only. Other formats keep the tree they had before. */
  discloseOptionalRm?: boolean;
  rmOptionalToggleLabel?: SchemaTreeRenderOptions["rmOptionalToggleLabel"];
  /** Optional status badges per slotId (✓ mapped, ✦ AI-unreviewed, ⚠ mandatory missing, ✕ error). */
  statusBySlot?: ReadonlyMap<string, TargetSlotStatus>;
  /** When true, hide mapped leaves and containers with no unmapped descendants. */
  unmappedOnly?: boolean;
  /** Tooltip/aria text for status badges. */
  statusLabel?: (status: TargetSlotStatus) => string;
}

export function filterTargetUnmapped<T extends TargetTreeNode | SchemaTreeNode>(
  nodes: readonly T[],
  statusBySlot?: ReadonlyMap<string, TargetSlotStatus>,
): T[] {
  const out: T[] = [];
  for (const node of nodes) {
    const filteredChildren = filterTargetUnmapped(node.children as T[], statusBySlot);
    const status = statusBySlot?.get(node.path);
    const isUnmappedLeaf = node.children.length === 0 && status !== "mapped";
    if (isUnmappedLeaf || filteredChildren.length > 0) {
      out.push({ ...node, children: filteredChildren });
    }
  }
  return out;
}

const LARGE_TARGET_TREE_THRESHOLD = 400;
const targetTreeBranches = new WeakMap<
  HTMLElement,
  { key: string; expanded: Set<string> }
>();

function countTargetTreeNodes(nodes: readonly (TargetTreeNode | SchemaTreeNode)[]): number {
  let total = 0;
  for (const n of nodes) {
    total += 1 + countTargetTreeNodes(n.children);
  }
  return total;
}

function targetBranchExpansion(container: HTMLElement, key: string): Set<string> {
  const existing = targetTreeBranches.get(container);
  if (existing && existing.key === key) return existing.expanded;
  const expanded = new Set<string>();
  targetTreeBranches.set(container, { key, expanded });
  return expanded;
}

export function renderTargetSchemaTree(
  container: HTMLElement,
  nodes: TargetTreeNode[],
  onSelect: TargetTreeSelectHandler = () => {},
  emptyLabel = "Load a target schema or template.",
  options: TargetSchemaTreeOptions = {},
): void {
  container.classList.add("target-schema-tree");
  const visibleNodes = options.unmappedOnly
    ? filterTargetUnmapped(nodes, options.statusBySlot)
    : nodes;
  const disclose = options.discloseOptionalRm === true;
  const treeKey = `target\0${nodes[0]?.path ?? ""}\0${nodes.length}`;
  const expanded = disclose
    ? rmExpansionPaths(container, treeKey)
    : new Set<string>();
  const totalNodes = countTargetTreeNodes(visibleNodes);
  const lazyCollapse = totalNodes > LARGE_TARGET_TREE_THRESHOLD;
  const branchExpanded = lazyCollapse
    ? targetBranchExpansion(container, `${treeKey}\0${totalNodes}`)
    : null;
  const rerender = () => renderTargetSchemaTree(container, nodes, onSelect, emptyLabel, options);
  container.innerHTML = "";
  if (!visibleNodes.length) {
    container.textContent = emptyLabel;
    return;
  }
  for (const node of visibleNodes) {
    container.appendChild(
      buildTargetNode(
        node,
        onSelect,
        0,
        disclose,
        expanded,
        branchExpanded,
        options,
        rerender,
        "",
        visibleNodes,
      ),
    );
  }
}

function buildTargetNode(
  node: TargetTreeNode | SchemaTreeNode,
  onSelect: TargetTreeSelectHandler,
  depth: number,
  disclose: boolean,
  expanded: Set<string>,
  branchExpanded: Set<string> | null,
  options: TargetSchemaTreeOptions,
  rerender: () => void,
  parentRmType: string,
  siblings: readonly (TargetTreeNode | SchemaTreeNode)[],
): HTMLElement {
  const synthetic = node.rmOrigin === "rm-optional" || node.rmOrigin === "rm-mandatory";
  const row = document.createElement("div");
  row.className = "tree-row";
  if (node.rmOrigin === "rm-mandatory") row.classList.add("tree-row-rm-mandatory");
  if (node.rmOrigin === "rm-optional") row.classList.add("tree-row-rm-optional");
  row.style.paddingLeft = `${depth * 12}px`;
  row.dataset.path = node.path;
  if (!synthetic) row.dataset.slotId = node.path;

  const hasChildren = node.children.length > 0;
  const isCollapsible = Boolean(branchExpanded && hasChildren && depth >= 1);
  const isBranchOpen = !isCollapsible || Boolean(branchExpanded?.has(node.path));

  if (branchExpanded) {
    if (isCollapsible) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "target-tree-toggle";
      toggle.setAttribute("aria-expanded", String(isBranchOpen));
      const attrPrefix = helpfulRmAttributeLabel(node, parentRmType, siblings);
      const accessibleName = attrPrefix ? `${attrPrefix}: ${node.name}` : node.name;
      toggle.setAttribute("aria-label", isBranchOpen ? `Collapse ${accessibleName}` : `Expand ${accessibleName}`);
      toggle.textContent = isBranchOpen ? "▾" : "▸";
      toggle.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (branchExpanded.has(node.path)) branchExpanded.delete(node.path);
        else branchExpanded.add(node.path);
        rerender();
      });
      row.appendChild(toggle);
    } else if (depth >= 1) {
      const spacer = document.createElement("span");
      spacer.className = "target-tree-spacer";
      spacer.setAttribute("aria-hidden", "true");
      row.appendChild(spacer);
    }
  }

  const label = document.createElement("span");
  label.className = "tree-label tree-label-schema";
  appendSchemaLabelContent(label, node, parentRmType, siblings);
  const alt = "altLabels" in node ? node.altLabels : undefined;
  if (!synthetic) {
    label.draggable = true;
    label.title = [node.description ?? node.path, alt].filter(Boolean).join("\n");
    label.addEventListener("click", (event) => onSelect(node.path, event));
    label.addEventListener("dragstart", (e) => {
      const payload: TargetDragPayload = { slotId: node.path };
      activeTargetDrag = payload;
      const json = JSON.stringify(payload);
      e.dataTransfer?.setData(TARGET_DRAG_MIME, json);
      e.dataTransfer?.setData("text/plain", json);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
    });
    label.addEventListener("dragend", () => {
      queueMicrotask(() => {
        activeTargetDrag = null;
      });
    });
  }
  const status = !synthetic ? options.statusBySlot?.get(node.path) : undefined;
  if (status) {
    row.classList.add(`tree-row-target-${status}`);
    const badge = document.createElement("span");
    badge.className = `tree-target-badge tree-target-badge--${status}`;
    badge.textContent = status === "mapped"
      ? "✓"
      : status === "ai-unreviewed"
      ? "✦"
      : status === "mandatory-missing"
      ? "⚠"
      : "✕";
    const statusText = options.statusLabel?.(status) ?? status;
    badge.title = statusText;
    badge.setAttribute("aria-label", statusText);
    row.appendChild(badge);
  }
  row.appendChild(label);

  const gaps = disclose ? optionalSourceRmGaps(node) : [];
  if (gaps.length > 0) {
    row.appendChild(createOptionalRmToggle(node, expanded, options, rerender));
  }

  const childRm = node.type;
  const wrap = document.createElement("div");
  wrap.appendChild(row);
  if (isBranchOpen) {
    for (const child of node.children) {
      wrap.appendChild(
        buildTargetNode(
          child,
          onSelect,
          depth + 1,
          disclose,
          expanded,
          branchExpanded,
          options,
          rerender,
          childRm,
          node.children,
        ),
      );
    }
  }
  if (disclose && expanded.has(node.path)) {
    for (const child of gaps) {
      wrap.appendChild(
        buildTargetNode(
          child,
          onSelect,
          depth + 1,
          disclose,
          expanded,
          branchExpanded,
          options,
          rerender,
          childRm,
          gaps,
        ),
      );
    }
  }
  return wrap;
}
