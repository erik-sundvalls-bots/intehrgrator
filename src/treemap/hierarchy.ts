/**
 * TermViz V8-inspired content-sized Cascaded Treemap hierarchy builder and
 * Lü & Fogarty (2008) skyline layout engine for large openEHR templates (6A).
 *
 * Pure TypeScript (no DOM required) so layout, filtering, cascade overhang,
 * collapsible blobs, and Sparse-mode ghost overlays can be unit-tested in Deno.
 */
import {
  type DocumentIndex,
  type IndexedBlockNode,
  isLeafNodeType,
  type LogicKind,
  type StatusCounts,
  type TileStatus,
} from "../core/slice_engine.ts";
import type { SkeletonNode } from "../types/mod.ts";

export type TreemapStatusFilter =
  | "all"
  | "mandatory-missing"
  | "unmapped"
  | "ai-draft"
  | "mapped"
  | "validation-error"
  | "logic";

export interface TreemapDatum {
  id: string;
  label: string;
  rmType: string;
  valueRmType: string;
  /** Original template value RM type (e.g. `DV_TEXT` even when specialized to `DV_CODED_TEXT`). */
  templateValueRmType?: string;
  slotId: string;
  archetypeNodeId: string;
  mandatory: boolean;
  status: TileStatus;
  counts: StatusCounts;
  mappingSummary: string;
  logicKind?: LogicKind;
  isControlFlow?: boolean;
  hasAiDraft: boolean;
  aiConfidence?: number;
  aiNote?: string;
  aiAuthor?: string;
  hasLoop?: boolean;
  hasCondition?: boolean;
  /** Similarity percentage (0–99) when matched by in-browser Semantic/Hybrid search (#399). */
  semanticScorePct?: number;
  /** Owning attribute name on the parent block (e.g. `protocol`, `state`, `other_context`, `items`). */
  containingAttribute?: string;
  /** True when this is a non-leaf structural container (e.g. empty `ITEM_TREE` / `ITEM_LIST` / `CLUSTER`) with 0 children. */
  isEmptyContainer?: boolean;
  subtreeBlockCount: number;
  isLeaf: boolean;
  isGhost: boolean;
  children: TreemapDatum[];
}

export type TreemapSearchSort = "relevance" | "document";

export interface TreemapSearchHit {
  id: string;
  label: string;
  slotId: string;
  /** Unified 0–100 relevance score for sorting (exact lexical > substring > semantic %). */
  relevanceScore: number;
  semanticScorePct?: number;
  documentOrder: number;
}

export interface TreemapFilterOptions {
  query?: string;
  statusFilter?: TreemapStatusFilter;
  /** Search strategy when `query` is non-empty (default `"lexical"`). */
  searchMode?: "lexical" | "semantic" | "hybrid";
  /** Map of node id (or slotId) → similarity % from EmbeddingGemma semantic search (#399). */
  semanticScores?: ReadonlyMap<string, number>;
}

export interface BuildTreemapOptions {
  /** Root node ID to zoom/focus into (defaults to COMPOSITION or first root). */
  zoomRootId?: string | null;
  /** Full target skeleton for Sparse-mode ghost tiles (`unscaffolded-optional`). */
  sparseFullSkeleton?: SkeletonNode[] | null;
  /** Optional search + status filter. */
  filter?: TreemapFilterOptions;
}

/** Structural RM plumbing wrappers collapsed visually so SECTION -> ENTRY -> CLUSTER -> ELEMENT stays clean. */
const TRANSPARENT_WRAPPERS = new Set([
  "HISTORY",
  "POINT_EVENT",
  "INTERVAL_EVENT",
  "EVENT",
  "ITEM_TREE",
  "ITEM_LIST",
  "ITEM_SINGLE",
  "ITEM_TABLE",
  "ACTIVITY",
]);

/** Generic wire/RM labels that benefit from containing-attribute framing (`protocol`, `state`, `other_context`). */
const GENERIC_CONTAINER_LABELS = new Set([
  "tree",
  "list",
  "items",
  "item_tree",
  "item tree",
  "item_list",
  "item list",
  "item_single",
  "item single",
  "item_table",
  "item table",
  "structure",
  "state",
  "protocol",
  "data",
  "cluster",
  "event_context",
  "history",
]);

export function isGenericContainerLabel(label: string): boolean {
  return GENERIC_CONTAINER_LABELS.has(label.trim().toLowerCase());
}

/**
 * Format a Treemap tile's concise display title. For generic empty containers
 * (e.g. `List` under `ATTR_state`, `Tree` under `ATTR_other_context`), frame the
 * tile with its containing attribute so two sibling `List` slots (`state` vs
 * `protocol`) are immediately distinguishable.
 */
export function treemapTileDisplayLabel(datum: Pick<TreemapDatum, "label" | "containingAttribute" | "isEmptyContainer">): string {
  const attr = datum.containingAttribute?.trim();
  if (attr && (datum.isEmptyContainer || isGenericContainerLabel(datum.label))) {
    const normAttr = attr.toLowerCase().replace(/[_-]+/g, " ");
    const normLabel = datum.label.trim().toLowerCase().replace(/[_-]+/g, " ");
    if (normAttr && normAttr !== normLabel && isGenericContainerLabel(datum.label)) {
      return attr;
    }
  }
  return datum.label;
}

export function isControlFlowRmType(rmType: string): boolean {
  return rmType === "FOR_EACH_LIST" || rmType === "INCLUDE_WHEN";
}

function emptyCounts(): StatusCounts {
  return {
    totalLeaves: 0,
    mappedLeaves: 0,
    mandatoryMissingLeaves: 0,
    aiDraftLeaves: 0,
    unmappedLeaves: 0,
    validationErrorLeaves: 0,
  };
}

function nodeToDatum(
  index: DocumentIndex,
  nodeId: string,
): TreemapDatum[] {
  const node = index.nodes.get(nodeId);
  if (!node) return [];

  const childData: TreemapDatum[] = [];
  for (const cid of node.children) {
    childData.push(...nodeToDatum(index, cid));
  }

  // Flatten transparent openEHR RM plumbing wrappers (HISTORY, POINT_EVENT, ITEM_TREE, …)
  // so clinical hierarchy stays SECTION -> ENTRY -> CLUSTER -> ELEMENT.
  // Control-flow wrappers (FOR_EACH_LIST, INCLUDE_WHEN) stay visible as thin dashed ribbons.
  if (TRANSPARENT_WRAPPERS.has(node.rmType) && childData.length > 0) {
    return childData;
  }

  const isControlFlow = isControlFlowRmType(node.rmType);
  const isValueLeaf = isLeafNodeType(node.type);
  const isEmptyContainer = !isControlFlow && !isValueLeaf && childData.length === 0;
  const isLeaf = !isControlFlow && (isValueLeaf || childData.length === 0);
  const containingAttribute = node.parentInput
    ? node.parentInput.replace(/^ATTR_/i, "")
    : undefined;

  return [
    {
      id: node.id,
      label: node.label,
      rmType: node.rmType,
      valueRmType: node.valueRmType,
      ...(node.templateValueRmType ? { templateValueRmType: node.templateValueRmType } : {}),
      slotId: node.slotId,
      archetypeNodeId: node.archetypeNodeId,
      mandatory: node.mandatory,
      status: node.status,
      counts: { ...node.counts },
      mappingSummary: node.mappingSummary,
      logicKind: node.logicKind,
      ...(isControlFlow ? { isControlFlow: true } : {}),
      ...(node.rmType === "FOR_EACH_LIST" ? { hasLoop: true } : {}),
      ...(node.rmType === "INCLUDE_WHEN" ? { hasCondition: true } : {}),
      ...(containingAttribute ? { containingAttribute } : {}),
      ...(isEmptyContainer ? { isEmptyContainer: true } : {}),
      hasAiDraft: node.hasAiDraft,
      aiConfidence: node.aiConfidence,
      aiNote: node.aiNote,
      aiAuthor: node.aiAuthor,
      subtreeBlockCount: node.subtreeBlockCount,
      isLeaf,
      isGhost: false,
      children: isLeaf ? [] : childData,
    },
  ];
}

function collectPresentSlotIds(index: DocumentIndex): Set<string> {
  const present = new Set<string>();
  for (const node of index.nodes.values()) {
    if (node.slotId) present.add(node.slotId);
  }
  return present;
}

function buildGhostFromSkeleton(
  node: SkeletonNode,
  presentSlots: ReadonlySet<string>,
): TreemapDatum[] {
  // Skip already-scaffolded nodes and silent-mandatory RM plumbing.
  if (node.silentMandatory) return [];
  if (presentSlots.has(node.slotId)) {
    // Descend to check if optional children inside a scaffolded parent are missing.
    const nested: TreemapDatum[] = [];
    for (const child of node.children) {
      nested.push(...buildGhostFromSkeleton(child, presentSlots));
    }
    return nested;
  }

  const rm = (node.rmType || "").toUpperCase();
  const children: TreemapDatum[] = [];
  for (const child of node.children) {
    children.push(...buildGhostFromSkeleton(child, presentSlots));
  }

  if (TRANSPARENT_WRAPPERS.has(rm) && children.length > 0) {
    return children;
  }

  const isMeaningful = rm === "SECTION" ||
    rm === "OBSERVATION" ||
    rm === "EVALUATION" ||
    rm === "INSTRUCTION" ||
    rm === "ACTION" ||
    rm === "ADMIN_ENTRY" ||
    rm === "ENTRY" ||
    rm === "CLUSTER" ||
    rm === "ELEMENT" ||
    rm === "EVENT_CONTEXT" ||
    node.blockType.startsWith("schema_") ||
    node.blockType === "target_structure" ||
    node.blockType === "target_value";
  if (!isMeaningful) return children;

  const isLeaf = rm === "ELEMENT" || node.kind === "value" || children.length === 0;
  return [
    {
      id: `ghost:${node.slotId}`,
      label: node.label || rm,
      rmType: rm,
      valueRmType: node.kind === "value" ? rm : "",
      slotId: node.slotId,
      archetypeNodeId: node.archetypeNodeId ?? "",
      mandatory: Boolean(node.mandatory),
      status: "unscaffolded-optional",
      counts: emptyCounts(),
      mappingSummary: "",
      hasAiDraft: false,
      subtreeBlockCount: 0,
      isLeaf,
      isGhost: true,
      children: isLeaf ? [] : children,
    },
  ];
}

function matchesQuery(datum: TreemapDatum, q: string): boolean {
  if (!q) return true;
  const hay = `${datum.label} ${datum.containingAttribute ?? ""} ${datum.rmType} ${datum.archetypeNodeId} ${datum.slotId} ${datum.mappingSummary}`
    .toLowerCase();
  return hay.includes(q);
}

function lexicalRelevanceScore(datum: TreemapDatum, q: string): number {
  if (!q) return 0;
  const disp = treemapTileDisplayLabel(datum).toLowerCase();
  const lbl = datum.label.toLowerCase();
  const attr = (datum.containingAttribute ?? "").toLowerCase();
  if (lbl === q || disp === q || attr === q) return 100;
  if (lbl.startsWith(q) || disp.startsWith(q)) return 92;
  if (lbl.includes(q) || disp.includes(q) || attr.includes(q)) return 84;
  if (datum.mappingSummary.toLowerCase().includes(q)) return 76;
  if (matchesQuery(datum, q)) return 68;
  return 0;
}

function matchesStatus(datum: TreemapDatum, filter: TreemapStatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "logic") return Boolean(datum.isControlFlow || datum.logicKind);
  if (datum.isLeaf) return datum.status === filter;
  if (filter === "mandatory-missing") return datum.counts.mandatoryMissingLeaves > 0;
  if (filter === "unmapped") return datum.counts.unmappedLeaves > 0;
  if (filter === "ai-draft") return datum.counts.aiDraftLeaves > 0;
  if (filter === "mapped") return datum.counts.mappedLeaves > 0;
  if (filter === "validation-error") return datum.counts.validationErrorLeaves > 0;
  return true;
}

/**
 * Filter a `TreemapDatum` tree by search query and/or status chip, keeping
 * ancestors of matching nodes so clinical context stays intact.
 */
export function filterTreemapTree(
  root: TreemapDatum,
  options?: TreemapFilterOptions,
): TreemapDatum | null {
  const q = (options?.query ?? "").trim().toLowerCase();
  const statusFilter = options?.statusFilter ?? "all";
  const searchMode = options?.searchMode ?? "lexical";
  const semanticScores = options?.semanticScores;
  const hasSemanticMap = Boolean(semanticScores && semanticScores.size > 0);
  if (!q && statusFilter === "all") return root;

  const semanticScoreOf = (node: TreemapDatum): number | undefined => {
    if (!semanticScores) return undefined;
    return semanticScores.get(node.id) ?? (node.slotId ? semanticScores.get(node.slotId) : undefined);
  };

  function prune(node: TreemapDatum, isRoot: boolean): TreemapDatum | null {
    const semScore = q ? semanticScoreOf(node) : undefined;
    const lexMatch = matchesQuery(node, q);
    const semMatch = typeof semScore === "number";
    const selfMatchesQuery = !q
      ? true
      : searchMode === "semantic"
      ? (hasSemanticMap ? semMatch : lexMatch)
      : searchMode === "hybrid"
      ? (lexMatch || semMatch)
      : lexMatch;
    const selfMatchesStatus = matchesStatus(node, statusFilter);

    // When filtering by `ƒx Logic` with no text query, keep a matched loop/guard
    // ribbon together with its body so users see what the control-flow wraps.
    if (!isRoot && statusFilter === "logic" && !q && node.isControlFlow) {
      return node;
    }

    const filteredChildren: TreemapDatum[] = [];
    for (const child of node.children) {
      const kept = prune(child, false);
      if (kept) filteredChildren.push(kept);
    }

    const decorated = typeof semScore === "number"
      ? { ...node, semanticScorePct: semScore }
      : node;

    if (isRoot) {
      return { ...decorated, children: filteredChildren };
    }
    if (filteredChildren.length > 0) {
      return { ...decorated, children: filteredChildren };
    }
    if (selfMatchesQuery && selfMatchesStatus) {
      return { ...decorated, children: [] };
    }
    return null;
  }

  return prune(root, true);
}

/**
 * Collect ordered search hits from a (filtered) Treemap tree for prev/next
 * stepping in either Document order or Relevance order (best on top).
 */
export function collectTreemapSearchHits(
  root: TreemapDatum | null,
  options?: TreemapFilterOptions & { sort?: TreemapSearchSort },
): TreemapSearchHit[] {
  const q = (options?.query ?? "").trim().toLowerCase();
  if (!root || !q) return [];
  const searchMode = options?.searchMode ?? "lexical";
  const semanticScores = options?.semanticScores;
  const hasSemanticMap = Boolean(semanticScores && semanticScores.size > 0);
  const sort = options?.sort ?? "relevance";

  const hits: TreemapSearchHit[] = [];
  let order = 0;

  const visit = (node: TreemapDatum, isRoot: boolean) => {
    if (!isRoot) {
      const semScore = node.semanticScorePct ??
        semanticScores?.get(node.id) ??
        (node.slotId ? semanticScores?.get(node.slotId) : undefined);
      const lexScore = lexicalRelevanceScore(node, q);
      const semMatch = typeof semScore === "number";
      const lexMatch = lexScore > 0;
      const matched = searchMode === "semantic"
        ? (hasSemanticMap ? semMatch : lexMatch)
        : searchMode === "hybrid"
        ? (lexMatch || semMatch)
        : lexMatch;
      if (matched) {
        let relevanceScore = lexScore;
        if (searchMode === "semantic" && semMatch) {
          relevanceScore = semScore;
        } else if (semMatch && lexMatch) {
          relevanceScore = Math.min(100, Math.max(lexScore, semScore) + 6);
        } else if (semMatch) {
          relevanceScore = semScore;
        }
        hits.push({
          id: node.id,
          label: treemapTileDisplayLabel(node),
          slotId: node.slotId,
          relevanceScore,
          semanticScorePct: semScore,
          documentOrder: order++,
        });
      }
    }
    for (const child of node.children) visit(child, false);
  };

  visit(root, true);
  if (sort === "relevance") {
    hits.sort((a, b) =>
      b.relevanceScore - a.relevanceScore || a.documentOrder - b.documentOrder
    );
  }
  return hits;
}

/**
 * Build a `TreemapDatum` tree from a `DocumentIndex` (and optional Sparse-mode
 * full skeleton for `unscaffolded-optional` ghost tiles).
 */
export function buildTreemapHierarchy(
  index: DocumentIndex,
  options?: BuildTreemapOptions,
): TreemapDatum | null {
  const defaultRootId = index.primaryRootId ?? index.compositionId ?? index.roots[0] ?? null;
  const rootId = options?.zoomRootId && index.nodes.has(options.zoomRootId)
    ? options.zoomRootId
    : defaultRootId;
  if (!rootId) return null;

  const built = nodeToDatum(index, rootId);
  if (built.length === 0) return null;
  let root: TreemapDatum;
  if (built.length === 1) {
    root = built[0];
  } else {
    const rawRoot = index.nodes.get(rootId)!;
    root = {
      id: rawRoot.id,
      label: rawRoot.label,
      rmType: rawRoot.rmType,
      valueRmType: rawRoot.valueRmType,
      slotId: rawRoot.slotId,
      archetypeNodeId: rawRoot.archetypeNodeId,
      mandatory: rawRoot.mandatory,
      status: rawRoot.status,
      counts: { ...rawRoot.counts },
      mappingSummary: rawRoot.mappingSummary,
      hasAiDraft: rawRoot.hasAiDraft,
      subtreeBlockCount: rawRoot.subtreeBlockCount,
      isLeaf: false,
      isGhost: false,
      children: built,
    };
  }

  // Overlay unscaffolded optional nodes when viewing the template root in Sparse mode.
  if (
    options?.sparseFullSkeleton &&
    options.sparseFullSkeleton.length > 0 &&
    (!options.zoomRootId || options.zoomRootId === defaultRootId)
  ) {
    const presentSlots = collectPresentSlotIds(index);
    const ghosts: TreemapDatum[] = [];
    for (const skRoot of options.sparseFullSkeleton) {
      for (const child of skRoot.children) {
        ghosts.push(...buildGhostFromSkeleton(child, presentSlots));
      }
    }
    if (ghosts.length > 0) {
      root = {
        ...root,
        isLeaf: false,
        children: [...root.children, ...ghosts],
      };
    }
  }

  if (options?.filter) {
    return filterTreemapTree(root, options.filter);
  }
  return root;
}

/** Maximum nesting depth of a Treemap hierarchy (root = 0, direct children = 1, …). */
export function computeTreeDepth(root: TreemapDatum | null | undefined): number {
  if (!root || root.children.length === 0) return 0;
  let max = 0;
  for (const child of root.children) {
    const d = 1 + computeTreeDepth(child);
    if (d > max) max = d;
  }
  return max;
}

/** Build breadcrumb trail from COMPOSITION down to `nodeId`. */
export function buildBreadcrumbTrail(
  index: DocumentIndex,
  nodeId: string | null,
): Array<{ id: string; label: string; rmType: string }> {
  const trail: Array<{ id: string; label: string; rmType: string }> = [];
  let cur: IndexedBlockNode | undefined = nodeId ? index.nodes.get(nodeId) : undefined;
  while (cur) {
    if (!TRANSPARENT_WRAPPERS.has(cur.rmType)) {
      const label = cur.rmType === "FOR_EACH_LIST"
        ? `↻ ${cur.label}`
        : cur.rmType === "INCLUDE_WHEN"
        ? `? ${cur.label}`
        : cur.label;
      trail.unshift({ id: cur.id, label, rmType: cur.rmType });
    }
    cur = cur.parentId ? index.nodes.get(cur.parentId) : undefined;
  }
  const defaultRootId = index.primaryRootId ?? index.compositionId;
  if (trail.length === 0 && defaultRootId) {
    const comp = index.nodes.get(defaultRootId);
    if (comp) trail.push({ id: comp.id, label: comp.label, rmType: comp.rmType });
  }
  return trail;
}

export const CASCADE_OFFSET = 4;

export interface ComputedTreemapTile {
  datum: TreemapDatum;
  depth: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Visual card width (shifted up-left by CASCADE_OFFSET on expanded containers for Lü & Fogarty overhang). */
  cardW: number;
  /** Visual card height (shifted up-left by CASCADE_OFFSET on expanded containers for Lü & Fogarty overhang). */
  cardH: number;
  isContainer: boolean;
  /** True when rendered as a compact collapsed pill/blob. */
  isBlob: boolean;
  /** 1-based output order among non-ghost siblings in the parent (0 for ghost tiles). */
  siblingIndex: number;
  /** Total non-ghost siblings in the parent (0 for ghost tiles). */
  siblingCount: number;
  /** Parent datum ID for grouping/tracing sibling sequence. */
  parentId: string | null;
}

export type TreemapOuterLayout = "pack" | "columns";

export interface CascadedLayoutOptions {
  maxDepth?: number;
  cascadeOffset?: number;
  gap?: number;
  leafMaxWidth?: number;
  collapsedIds?: ReadonlySet<string>;
  /** Outermost tree-layer layout algorithm for the current (possibly zoomed) view. */
  outerLayout?: TreemapOuterLayout;
}

export interface CascadedLayoutResult {
  tiles: ComputedTreemapTile[];
  contentWidth: number;
  contentHeight: number;
  /** Exact un-clamped width needed by laid-out tiles (including outer padding). */
  naturalWidth: number;
  /** Exact un-clamped height needed by laid-out tiles (including outer padding). */
  naturalHeight: number;
}

const HDR_PX: Record<string, number> = {
  COMPOSITION: 12,
  SECTION: 11,
  OBSERVATION: 10.5,
  EVALUATION: 10.5,
  INSTRUCTION: 10.5,
  ACTION: 10.5,
  ADMIN_ENTRY: 10.5,
  ENTRY: 10.5,
  EVENT_CONTEXT: 10.5,
  CLUSTER: 10,
  ELEMENT: 10,
  FOR_EACH_LIST: 10,
  INCLUDE_WHEN: 10,
};

const OPENEHR_RM_TYPES = new Set([
  "COMPOSITION",
  "SECTION",
  "OBSERVATION",
  "EVALUATION",
  "INSTRUCTION",
  "ACTION",
  "ADMIN_ENTRY",
  "ENTRY",
  "EVENT_CONTEXT",
  "CLUSTER",
  "ELEMENT",
  "RM_ATTRIBUTE",
]);

/** True when `rmType` belongs to openEHR (where inner sibling order is secondary to clinical hierarchy). */
export function isOpenEhrRmType(rmType: string): boolean {
  return OPENEHR_RM_TYPES.has((rmType || "").toUpperCase());
}

/** Fast, DOM-free proportional text width estimate with safe sans-serif margin across platforms. */
function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 32 || ch === 105 || ch === 108 || ch === 73 || ch === 46 || ch === 44) {
      units += 0.36;
    } else if (ch === 109 || ch === 119 || ch === 77 || ch === 87) {
      units += 0.85;
    } else if (ch >= 65 && ch <= 90) {
      units += 0.69;
    } else {
      units += 0.59;
    }
  }
  return Math.ceil(units * fontSize * (bold ? 1.12 : 1.05));
}

interface BoxItem {
  datum: TreemapDatum;
  depth: number;
  w: number;
  h: number;
  rx: number;
  ry: number;
  x: number;
  y: number;
  isLeaf: boolean;
  isBlob: boolean;
  siblingIndex: number;
  siblingCount: number;
  parentId: string | null;
  kids: BoxItem[];
}

interface SkylineSegment {
  x: number;
  w: number;
  y: number;
}

/** Order-preserving skyline bin packer (adapted from TermViz V8). */
function skylinePack(
  items: ReadonlyArray<{ w: number; h: number }>,
  maxW: number,
  gap: number,
): { pos: Array<{ x: number; y: number }>; w: number; h: number } {
  let sk: SkylineSegment[] = [{ x: 0, w: maxW, y: 0 }];
  let maxX = 0;
  let maxY = 0;
  const pos: Array<{ x: number; y: number }> = [];

  for (const it of items) {
    let best: { x: number; y: number } | null = null;
    for (let i = 0; i < sk.length; i++) {
      const x = sk[i].x;
      if (x + it.w > maxW + 0.5) break;
      let y = 0;
      for (let j = i; j < sk.length && sk[j].x < x + it.w - 0.01; j++) {
        if (sk[j].y > y) y = sk[j].y;
      }
      if (!best || y < best.y - 0.01) best = { x, y };
    }
    if (!best) {
      let topY = 0;
      for (const s of sk) if (s.y > topY) topY = s.y;
      best = { x: 0, y: topY };
    }
    pos.push(best);
    const x0 = best.x;
    const x1 = best.x + it.w + gap;
    const ny = best.y + it.h + gap;
    if (x0 + it.w > maxX) maxX = x0 + it.w;
    if (best.y + it.h > maxY) maxY = best.y + it.h;

    const nsk: SkylineSegment[] = [];
    for (const s of sk) {
      const s1 = s.x + s.w;
      if (s1 <= x0 || s.x >= x1) {
        nsk.push(s);
      } else {
        if (s.x < x0) nsk.push({ x: s.x, w: x0 - s.x, y: s.y });
        if (s1 > x1) nsk.push({ x: x1, w: s1 - x1, y: s.y });
      }
    }
    nsk.push({ x: x0, w: Math.min(x1, maxW) - x0, y: ny });
    nsk.sort((a, b) => a.x - b.x);
    sk = [];
    for (const s of nsk) {
      if (s.w <= 0.01) continue;
      const last = sk[sk.length - 1];
      if (last && Math.abs(last.y - s.y) < 0.01) last.w += s.w;
      else sk.push({ ...s });
    }
  }

  return { pos, w: maxX, h: maxY };
}

/**
 * Pick the most space-efficient order-preserving width for `items` via skyline
 * packing (TermViz V8 `packBest`, strictly preserving clinical sequence).
 */
function packBestOrderPreserving(
  items: ReadonlyArray<{ w: number; h: number }>,
  minW: number,
  maxW: number,
  gap: number,
  aspect: number,
  penalty: number,
): { pos: Array<{ x: number; y: number }>; w: number; h: number } {
  if (items.length === 0) return { pos: [], w: minW, h: 0 };
  if (items.length === 1) return { pos: [{ x: 0, y: 0 }], w: items[0].w, h: items[0].h };

  const sumW = items.reduce((s, d) => s + d.w, 0) + gap * (items.length - 1);
  const hi = Math.max(minW, Math.min(maxW, sumW));
  let best: { pos: Array<{ x: number; y: number }>; w: number; h: number; score: number } | null =
    null;

  const steps = 16;
  for (let t = 0; t <= steps; t++) {
    const W = minW + (hi - minW) * Math.pow(t / steps, 1.4);
    const r = skylinePack(items, Math.max(W, minW), gap);
    const ratio = r.h > 0 ? r.w / r.h : aspect;
    const score = r.w * r.h * (1 + penalty * Math.abs(Math.log(Math.max(0.05, ratio) / aspect)));
    if (!best || score < best.score) {
      best = { pos: r.pos, w: r.w, h: r.h, score };
    }
  }
  return best!;
}

/**
 * Lay out items top-to-bottom in orderly left-aligned columns, wrapping into
 * a new column to the right whenever adding the next item would exceed `maxH`.
 * Strictly preserves item order (1 → 2 → 3 down column 1, then column 2, …).
 */
function packColumns(
  items: ReadonlyArray<{ w: number; h: number }>,
  maxH: number,
  rowGap: number,
  colGap: number,
): { pos: Array<{ x: number; y: number }>; w: number; h: number } {
  if (items.length === 0) return { pos: [], w: 0, h: 0 };
  const limitH = Math.max(80, maxH);
  const pos: Array<{ x: number; y: number }> = [];
  let colX = 0;
  let colY = 0;
  let colW = 0;
  let colCount = 0;
  let maxY = 0;

  for (const item of items) {
    if (colCount > 0 && colY + rowGap + item.h > limitH) {
      colX += colW + colGap;
      colY = 0;
      colW = 0;
      colCount = 0;
    }
    const y = colCount > 0 ? colY + rowGap : 0;
    pos.push({ x: colX, y });
    colY = y + item.h;
    colW = Math.max(colW, item.w);
    colCount++;
    if (colY > maxY) maxY = colY;
  }

  return { pos, w: colX + colW, h: maxY };
}

/**
 * Compute TermViz V8 content-sized cascaded treemap layout (Lü & Fogarty 2008).
 *
 * - Leaf ELEMENTs are sized to their text content (never squished into slivers).
 * - Internal containers pack children with an order-preserving skyline packer
 *   and shift their visual card up-left by `cascadeOffset` so children overhang
 *   down-right with zero wasted right/bottom padding.
 * - Collapsed containers (or depth-capped containers) render as compact blobs.
 * - The outermost tree layer (`depth === 0`) supports `"pack"` (skyline packing)
 *   or `"columns"` (top-to-bottom left-aligned columns growing to the right).
 */
export function computeCascadedTreemapLayout(
  rootDatum: TreemapDatum,
  width: number,
  height: number,
  options?: CascadedLayoutOptions,
): CascadedLayoutResult {
  if (width <= 0 || height <= 0) {
    return { tiles: [], contentWidth: 0, contentHeight: 0, naturalWidth: 0, naturalHeight: 0 };
  }

  const maxDepth = options?.maxDepth ?? Infinity;
  const P = options?.cascadeOffset ?? CASCADE_OFFSET;
  const g = options?.gap ?? 3;
  const leafMax = options?.leafMaxWidth ?? 260;
  const collapsedIds = options?.collapsedIds;
  const outerLayout: TreemapOuterLayout = options?.outerLayout ?? "columns";
  const openEhrTree = isOpenEhrRmType(rootDatum.rmType);
  const outerPad = 8;
  const usableW = Math.max(240, width - outerPad * 2);
  const usableH = Math.max(120, height - outerPad * 2);

  function layoutNode(
    datum: TreemapDatum,
    depth: number,
    maxAvailW: number,
    siblingIndex: number,
    siblingCount: number,
    parentId: string | null,
  ): BoxItem {
    const hpx = HDR_PX[datum.rmType] ?? 10.5;
    const hasKids = datum.children.length > 0;
    const isCollapsed = hasKids && (Boolean(collapsedIds?.has(datum.id)) || depth >= maxDepth);
    // On openEHR templates, reserve ordinal badge space only on depth-1 top sections;
    // on XML/JSON Schema targets, order matters at every level.
    const showOrder = !datum.isGhost && siblingCount > 1 && (!openEhrTree || depth === 1);
    const orderExtra = showOrder ? (siblingIndex >= 10 ? 18 : 14) : 0;
    const displayLabel = treemapTileDisplayLabel(datum);
    const pieExtra = typeof datum.semanticScorePct === "number" ? 16 : 0;

    if (isCollapsed) {
      const done = datum.counts.mappedLeaves + datum.counts.aiDraftLeaves;
      const badge = datum.counts.totalLeaves > 0 ? `${done}/${datum.counts.totalLeaves}` : "";
      const w = Math.min(
        maxAvailW,
        Math.max(
          64,
          estimateTextWidth(displayLabel, 10.5, true) + 34 + orderExtra + pieExtra +
            (badge ? estimateTextWidth(badge, 9.5, true) + 14 : 0),
        ),
      );
      return {
        datum,
        depth,
        w,
        h: 21,
        rx: 0,
        ry: 0,
        x: 0,
        y: 0,
        isLeaf: false,
        isBlob: true,
        siblingIndex,
        siblingCount,
        parentId,
        kids: [],
      };
    }

    if (!hasKids) {
      const sub = datum.mappingSummary;
      const logicExtra = datum.logicKind ? 18 : 0;
      const emojiExtra = openEhrTree && (datum.isEmptyContainer || Boolean(datum.valueRmType))
        ? 20
        : 0;
      const aiAuthorExtra = datum.aiAuthor ? 22 : 0;
      const labelW = estimateTextWidth(displayLabel, 10, true) + 32 + orderExtra + logicExtra +
        emojiExtra + pieExtra + aiAuthorExtra;
      const subW = sub ? estimateTextWidth(sub, 9.5, false) + 16 : 0;
      const w = Math.min(leafMax, Math.min(maxAvailW, Math.max(58, labelW, subW)));
      const h = sub ? 29 : 19;
      return {
        datum,
        depth,
        w,
        h,
        rx: 0,
        ry: 0,
        x: 0,
        y: 0,
        isLeaf: !datum.isControlFlow,
        isBlob: false,
        siblingIndex,
        siblingCount,
        parentId,
        kids: [],
      };
    }

    const childMaxW = depth === 0 && outerLayout === "columns" && datum.children.length > 1
      ? Math.max(260, Math.min(usableW - P, Math.max(360, Math.floor(usableW * 0.54))))
      : Math.max(140, Math.floor((depth === 0 ? maxAvailW : maxAvailW * 0.94) - P));
    const nonGhostTotal = datum.children.filter((c) => !c.isGhost).length;
    let nonGhostOrdinal = 0;
    const kids = datum.children.map((c) => {
      const idx = c.isGhost ? 0 : ++nonGhostOrdinal;
      const count = c.isGhost ? 0 : nonGhostTotal;
      return layoutNode(c, depth + 1, childMaxW, idx, count, datum.id);
    });

    if (depth === 0) {
      if (outerLayout === "columns") {
        // Orderly top-to-bottom left-aligned columns flowing to the right.
        const r = packColumns(kids, usableH, g + 3, g + 7);
        kids.forEach((k, i) => {
          k.rx = outerPad + r.pos[i].x;
          k.ry = outerPad + r.pos[i].y;
        });
        return {
          datum,
          depth: 0,
          w: r.w + outerPad * 2,
          h: r.h + outerPad * 2,
          rx: 0,
          ry: 0,
          x: 0,
          y: 0,
          isLeaf: false,
          isBlob: false,
          siblingIndex: 0,
          siblingCount: 0,
          parentId: null,
          kids,
        };
      }
      // Root packs its top-level children directly across the viewport width.
      const maxChildW = kids.reduce((m, k) => Math.max(m, k.w), 0);
      const packW = Math.max(maxChildW, usableW);
      const r = skylinePack(kids, packW, g + 3);
      kids.forEach((k, i) => {
        k.rx = outerPad + r.pos[i].x;
        k.ry = outerPad + r.pos[i].y;
      });
      return {
        datum,
        depth: 0,
        w: r.w + outerPad * 2,
        h: r.h + outerPad * 2,
        rx: 0,
        ry: 0,
        x: 0,
        y: 0,
        isLeaf: false,
        isBlob: false,
        siblingIndex: 0,
        siblingCount: 0,
        parentId: null,
        kids,
      };
    }

    const Lh = Math.round(hpx + 8); // 18–19px crisp cascaded header strip
    const statExtra = datum.counts.totalLeaves > 0 ? 38 : 0;
    // Header action buttons (Blockly ↗, −) reveal on hover, so they don't consume permanent title width.
    const actionExtra = datum.isGhost ? 0 : 12;
    const rawLabW = estimateTextWidth(datum.label, hpx, true) + 28 + orderExtra + statExtra + actionExtra;
    const labCap = datum.isControlFlow ? Math.min(maxAvailW, 260) : maxAvailW;
    const labW = Math.min(labCap, rawLabW);
    const maxChildW = kids.reduce((m, k) => Math.max(m, k.w), 0);
    const minW = Math.max(maxChildW, Math.max(0, labW - P));
    const targetAspect = depth === 1 ? 1.8 : 2.1;
    const r = packBestOrderPreserving(
      kids,
      minW,
      Math.max(minW, childMaxW),
      g,
      targetAspect,
      depth === 1 ? 0.55 : 0.35,
    );

    kids.forEach((k, i) => {
      k.rx = P + r.pos[i].x;
      k.ry = Lh + r.pos[i].y;
    });

    return {
      datum,
      depth,
      w: Math.max(r.w + P, labW),
      h: Lh + r.h,
      rx: 0,
      ry: 0,
      x: 0,
      y: 0,
      isLeaf: false,
      isBlob: false,
      siblingIndex,
      siblingCount,
      parentId,
      kids,
    };
  }

  const rootBox = layoutNode(rootDatum, 0, usableW, 0, 0, null);
  const tiles: ComputedTreemapTile[] = [];

  function place(box: BoxItem, x: number, y: number): void {
    box.x = x;
    box.y = y;
    if (box.depth > 0) {
      const isExpandedContainer = !box.isLeaf && !box.isBlob && box.kids.length > 0;
      const cardW = isExpandedContainer ? Math.max(24, box.w - P) : box.w;
      const cardH = isExpandedContainer ? Math.max(18, box.h - P) : box.h;
      tiles.push({
        datum: box.datum,
        depth: box.depth,
        x0: Math.round(x),
        y0: Math.round(y),
        x1: Math.round(x + box.w),
        y1: Math.round(y + box.h),
        cardW: Math.round(cardW),
        cardH: Math.round(cardH),
        isContainer: !box.isLeaf,
        isBlob: box.isBlob,
        siblingIndex: box.siblingIndex,
        siblingCount: box.siblingCount,
        parentId: box.parentId,
      });
    }
    for (const k of box.kids) {
      place(k, x + k.rx, y + k.ry);
    }
  }

  place(rootBox, 0, 0);

  const naturalWidth = Math.ceil(rootBox.w);
  const naturalHeight = Math.ceil(rootBox.h);

  return {
    tiles,
    contentWidth: Math.max(width, naturalWidth),
    contentHeight: Math.max(height, naturalHeight),
    naturalWidth,
    naturalHeight,
  };
}

/**
 * Convenience wrapper returning laid-out `ComputedTreemapTile[]` (backward-compatible).
 */
export function computeTreemapLayout(
  rootDatum: TreemapDatum,
  width: number,
  height: number,
  maxDepth = Infinity,
): ComputedTreemapTile[] {
  return computeCascadedTreemapLayout(rootDatum, width, height, { maxDepth }).tiles;
}

