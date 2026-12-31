import type { SchemaTreeNode, SourceFormatId } from "../types/mod.ts";
import { DEPRECATED_ATTR_CLASS, deprecatedRmField } from "../core/rm_deprecation.ts";
import { baseRmTypeName, hasRmType } from "../core/rm_meta.ts";
import { canonicalSyncPath, isSourceFormatId } from "../core/source/mod.ts";
import { optionalSourceRmGaps } from "../core/source/rm_tree_disclosure.ts";

/** Custom MIME for Source Pane to value-slot drag-and-drop mapping. */
export const SOURCE_DRAG_MIME = "application/x-intehrgrator-source";

export interface SourceDragPayload {
  path: string;
  format: SourceFormatId;
  origin: "schema" | "instance";
  /** JSON Schema / instance type name (`string`, `integer`, `boolean`, â€¦). */
  schemaType?: string;
}

export function parseSourceDragPayload(dt: DataTransfer | null): SourceDragPayload | null {
  const fromTransfer = parseSourceDragPayloadFromTransfer(dt);
  if (fromTransfer) return fromTransfer;
  return activeSourceDrag;
}

let activeSourceDrag: SourceDragPayload | null = null;

export function getActiveSourceDrag(): SourceDragPayload | null {
  return activeSourceDrag;
}

function parseSourceDragPayloadFromTransfer(dt: DataTransfer | null): SourceDragPayload | null {
  if (!dt) return null;
  const raw = dt.getData(SOURCE_DRAG_MIME) || dt.getData("text/plain");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SourceDragPayload>;
    if (parsed.path && typeof parsed.format === "string" && isSourceFormatId(parsed.format)) {
      return {
        path: parsed.path,
        format: parsed.format,
        origin: parsed.origin === "schema" || parsed.origin === "instance"
          ? parsed.origin
          : "instance",
        schemaType: typeof parsed.schemaType === "string" ? parsed.schemaType : undefined,
      };
    }
  } catch {
    // plain path fallback (Playwright text-only drops)
  }
  if (raw.startsWith("$") || raw.startsWith("/")) {
    return { path: raw, format: "json", origin: "instance" };
  }
  return null;
}

export interface TreeHighlightState {
  /** Canonical sync path shared across schema and instance trees. */
  syncPath: string | null;
  /** Which tree initiated the highlight (`schema` | `instance`). */
  origin: "schema" | "instance" | null;
}

export interface SchemaTreeRenderOptions {
  onHighlight?: (syncPath: string | null, origin: "schema" | "instance") => void;
  /** Instance-tree path -> validation message, for JSON Schema / structural mismatches. */
  invalidByPath?: Record<string, string>;
  /** Canonical syncPaths referenced by the current mapping (coverage marks, #412). */
  usedPaths?: ReadonlySet<string>;
  /** Hide source leaves already referenced by the mapping (#412). */
  unusedOnly?: boolean;
  /** Collapse repeating array item siblings after the first element (Wave 8). */
  firstArrayItemOnly?: boolean;
  /** Localized label for the expand-more array siblings button. */
  arrayMoreLabel?: (hiddenCount: number) => string;
  /**
   * Accessible name for the optional-RM plus on an openEHR source row (#86).
   * The button itself shows only an encircled plus or minus.
   */
  rmOptionalToggleLabel?: (action: "show" | "hide", nodeName: string) => string;
}

/** Update highlight + coverage badges in place without rebuilding tree DOM. */
export function applyTreeHighlights(
  schemaPane: HTMLElement,
  instancePane: HTMLElement,
  state: TreeHighlightState,
  usedPaths?: ReadonlySet<string>,
): void {
  for (const [pane, paneOrigin] of [
    [schemaPane, "schema"],
    [instancePane, "instance"],
  ] as const) {
    for (const row of pane.querySelectorAll<HTMLElement>(".tree-row")) {
      row.classList.remove("highlighted", "synced");
      const sp = row.dataset.syncPath ?? "";
      if (state.syncPath && sp === state.syncPath) {
        row.classList.add(state.origin === paneOrigin ? "highlighted" : "synced");
      }
      if (usedPaths) {
        const isUsed = usedPaths.has(sp);
        row.classList.toggle("tree-row--used", isUsed);
        let badge = row.querySelector<HTMLElement>(":scope > .tree-cov-used");
        if (isUsed && !badge) {
          badge = document.createElement("span");
          badge.className = "tree-cov-used";
          badge.textContent = "✓";
          badge.title = "Used in mapping";
          badge.setAttribute("aria-label", "Used in mapping");
          row.appendChild(badge);
        } else if (!isUsed && badge) {
          badge.remove();
        }
      }
    }
  }
}

export type SourceTreeSelectHandler = (path: string, event?: MouseEvent) => void;

const rmExpandedByContainer = new WeakMap<HTMLElement, { key: string; paths: Set<string> }>();

function filterUnusedSourceNode(
  node: SchemaTreeNode,
  usedPaths: ReadonlySet<string>,
): SchemaTreeNode | null {
  if (!node.children.length) {
    return usedPaths.has(canonicalSyncPath(node.path)) ? null : node;
  }
  const kept: SchemaTreeNode[] = [];
  for (const child of node.children) {
    const f = filterUnusedSourceNode(child, usedPaths);
    if (f) kept.push(f);
  }
  if (!kept.length && usedPaths.has(canonicalSyncPath(node.path))) return null;
  if (!kept.length) return null;
  return kept.length === node.children.length ? node : { ...node, children: kept };
}

export function renderSchemaTree(
  container: HTMLElement,
  node: SchemaTreeNode,
  onSelect: SourceTreeSelectHandler,
  options: SchemaTreeRenderOptions = {},
  format: SourceFormatId = "json",
): void {
  container.classList.add("schema-tree");
  container.classList.remove("instance-tree");
  const displayNode = options.unusedOnly && options.usedPaths?.size
    ? filterUnusedSourceNode(node, options.usedPaths)
    : node;
  const expanded = expandedPaths(container, `${format}\0${node.path}\0${node.name}\0${node.type}`);
  const rerender = () => renderSchemaTree(container, node, onSelect, options, format);
  container.innerHTML = "";
  if (!displayNode) {
    container.textContent = "All source fields are mapped.";
    return;
  }
  container.appendChild(
    buildSchemaNode(displayNode, onSelect, options, 0, format, expanded, rerender, "", []),
  );
}

/** Expansion set for one tree container. A different container does not share it. */
export function rmExpansionPaths(container: HTMLElement, key: string): Set<string> {
  return expandedPaths(container, key);
}

function expandedPaths(container: HTMLElement, key: string): Set<string> {
  const current = rmExpandedByContainer.get(container);
  if (current && current.key === key) return current.paths;
  const paths = new Set<string>();
  rmExpandedByContainer.set(container, { key, paths });
  return paths;
}

export function renderInstanceTree(
  container: HTMLElement,
  node: SchemaTreeNode,
  onSelect: SourceTreeSelectHandler,
  options: SchemaTreeRenderOptions = {},
  format: SourceFormatId = "json",
): void {
  container.classList.add("instance-tree");
  container.classList.remove("schema-tree");
  const displayNode = options.unusedOnly && options.usedPaths?.size
    ? filterUnusedSourceNode(node, options.usedPaths)
    : node;
  container.innerHTML = "";
  if (!displayNode) {
    container.textContent = "All source fields are mapped.";
    return;
  }
  const collapsedBranches = getSetForContainer(collapsedBranchesByContainer, container);
  const expandedArrays = getSetForContainer(expandedArraysByContainer, container);
  const rerender = () => renderInstanceTree(container, node, onSelect, options, format);
  container.appendChild(
    buildInstanceNode(
      displayNode,
      onSelect,
      options,
      0,
      format,
      collapsedBranches,
      expandedArrays,
      rerender,
    ),
  );
}

const OMITTED_TREE_BAG_ATTRS = new Set(["content", "items", "value"]);
const GENERIC_STRUCTURE_RM_TYPES = new Set([
  "ITEM_TREE",
  "ITEM_LIST",
  "ITEM_TABLE",
  "ITEM_SINGLE",
  "ITEM_STRUCTURE",
  "HISTORY",
  "EVENT_CONTEXT",
]);
const STRUCTURAL_CONTAINER_ATTRS = new Set([
  "data",
  "protocol",
  "state",
  "description",
  "other_context",
  "summary",
  "other_details",
]);
const ALWAYS_HELPFUL_CONTAINER_ATTRS = new Set([
  "protocol",
  "state",
  "other_context",
  "summary",
  "other_details",
]);

function normalizeTreeLabelText(raw: string): string {
  return raw.trim().replace(/^\|/, "").toLowerCase().replace(/[\s_-]+/g, " ");
}

/**
 * Return the openEHR RM attribute name to prefix a tree row when it disambiguates
 * generic structure names (e.g. `data: Tree` vs `protocol: Tree`) or flattened
 * Web Template source subtrees, without repeating self-describing names.
 */
export function helpfulRmAttributeLabel(
  node: Pick<SchemaTreeNode, "name" | "type" | "rmAttribute" | "rmOrigin">,
  parentRmType: string,
  siblings: ReadonlyArray<Pick<SchemaTreeNode, "name" | "rmAttribute">> = [],
): string | undefined {
  const attr = node.rmAttribute?.trim();
  if (!attr) return undefined;
  const parentBase = baseRmTypeName(parentRmType);
  if (!parentBase || !hasRmType(parentBase)) return undefined;
  if (node.rmOrigin === "rm-mandatory" || node.rmOrigin === "rm-optional") return undefined;
  if (node.name.startsWith("|")) return undefined;
  if (OMITTED_TREE_BAG_ATTRS.has(attr)) return undefined;
  const normName = normalizeTreeLabelText(node.name);
  if (normName === normalizeTreeLabelText(attr)) return undefined;

  if (GENERIC_STRUCTURE_RM_TYPES.has(baseRmTypeName(node.type))) {
    return attr;
  }
  if (ALWAYS_HELPFUL_CONTAINER_ATTRS.has(attr)) {
    return attr;
  }
  if (
    siblings.some((sibling) =>
      sibling !== node &&
      sibling.rmAttribute &&
      sibling.rmAttribute !== attr &&
      normalizeTreeLabelText(sibling.name) === normName
    )
  ) {
    return attr;
  }
  if (STRUCTURAL_CONTAINER_ATTRS.has(attr)) {
    const distinct = new Set<string>();
    for (const sibling of siblings) {
      if (sibling.rmAttribute && STRUCTURAL_CONTAINER_ATTRS.has(sibling.rmAttribute)) {
        distinct.add(sibling.rmAttribute);
        if (distinct.size >= 2) return attr;
      }
    }
  }
  return undefined;
}

/** Populate a `.tree-label` span consistently for both Source and Target openEHR trees. */
export function appendSchemaLabelContent(
  label: HTMLElement,
  node: SchemaTreeNode,
  parentRmType: string,
  siblings: readonly SchemaTreeNode[] = [],
): string | undefined {
  const attrLabel = helpfulRmAttributeLabel(node, parentRmType, siblings);
  if (attrLabel) {
    const attrEl = document.createElement("span");
    attrEl.className = "tree-attr";
    attrEl.textContent = `${attrLabel}: `;
    label.append(attrEl);
  }
  const nameEl = document.createElement("span");
  nameEl.className = "tree-name";
  nameEl.textContent = node.name;
  markDeprecatedTreeName(nameEl, parentRmType, node.rmAttribute);
  const meta = document.createElement("span");
  meta.className = "tree-meta";
  meta.textContent = formatSchemaMeta(node);
  label.append(nameEl, meta);
  return attrLabel;
}

function buildSchemaNode(
  node: SchemaTreeNode,
  onSelect: SourceTreeSelectHandler,
  options: SchemaTreeRenderOptions,
  depth: number,
  format: SourceFormatId,
  expanded: Set<string>,
  rerender: () => void,
  parentRmType: string,
  siblings: readonly SchemaTreeNode[],
): HTMLElement {
  const syncPath = canonicalSyncPath(node.path);
  const row = createTreeRow(node.path, syncPath, depth);
  if (node.rmOrigin === "rm-mandatory") row.classList.add("tree-row-rm-mandatory");
  if (node.rmOrigin === "rm-optional") row.classList.add("tree-row-rm-optional");

  const label = document.createElement("span");
  label.className = "tree-label tree-label-schema";
  appendSchemaLabelContent(label, node, parentRmType, siblings);
  attachTreeInteractions(label, node, syncPath, "schema", format, onSelect, options);
  row.appendChild(label);

  const optionalGaps = optionalSourceRmGaps(node);
  if (optionalGaps.length > 0) {
    row.appendChild(optionalRmToggle(node, expanded, options, rerender));
  }

  const childRm = rmClassOf(node.type);
  const wrap = document.createElement("div");
  wrap.appendChild(row);
  for (const child of node.children) {
    wrap.appendChild(
      buildSchemaNode(child, onSelect, options, depth + 1, format, expanded, rerender, childRm, node.children),
    );
  }
  if (expanded.has(node.path)) {
    for (const child of optionalGaps) {
      wrap.appendChild(
        buildSchemaNode(child, onSelect, options, depth + 1, format, expanded, rerender, childRm, optionalGaps),
      );
    }
  }
  return wrap;
}

function rmClassOf(type: string): string {
  const base = baseRmTypeName(type);
  return hasRmType(base) ? base : "";
}

/** Strike a tree name when this RM attribute's own spec marks it deprecated. */
export function markDeprecatedTreeName(
  nameEl: HTMLElement,
  parentRmType: string,
  attribute: string | undefined,
): void {
  if (!attribute || !parentRmType) return;
  if (!deprecatedRmField(parentRmType, attribute)) return;
  nameEl.classList.add(DEPRECATED_ATTR_CLASS);
  nameEl.title = "Deprecated";
  nameEl.setAttribute("aria-label", `${nameEl.textContent ?? attribute}, deprecated`);
}

/** Encircled plus/minus used by the source tree and the openEHR target tree. */
export function createOptionalRmToggle(
  node: SchemaTreeNode,
  expanded: Set<string>,
  options: SchemaTreeRenderOptions,
  rerender: () => void,
): HTMLButtonElement {
  return optionalRmToggle(node, expanded, options, rerender);
}

function optionalRmToggle(
  node: SchemaTreeNode,
  expanded: Set<string>,
  options: SchemaTreeRenderOptions,
  rerender: () => void,
): HTMLButtonElement {
  const open = expanded.has(node.path);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tree-rm-toggle";
  button.setAttribute("aria-expanded", open ? "true" : "false");
  const label = rmToggleLabel(options, open ? "hide" : "show", node.name);
  button.setAttribute("aria-label", label);
  button.title = label;
  const glyph = document.createElement("span");
  glyph.setAttribute("aria-hidden", "true");
  glyph.textContent = open ? "\u2212" : "+";
  button.appendChild(glyph);
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (expanded.has(node.path)) expanded.delete(node.path);
    else expanded.add(node.path);
    rerender();
  });
  return button;
}

function rmToggleLabel(
  options: SchemaTreeRenderOptions,
  action: "show" | "hide",
  nodeName: string,
): string {
  if (options.rmOptionalToggleLabel) return options.rmOptionalToggleLabel(action, nodeName);
  return action === "show"
    ? `Show optional reference-model attributes for ${nodeName}`
    : `Hide optional reference-model attributes for ${nodeName}`;
}

const collapsedBranchesByContainer = new WeakMap<HTMLElement, Set<string>>();
const expandedArraysByContainer = new WeakMap<HTMLElement, Set<string>>();

function getSetForContainer(map: WeakMap<HTMLElement, Set<string>>, el: HTMLElement): Set<string> {
  let set = map.get(el);
  if (!set) {
    set = new Set<string>();
    map.set(el, set);
  }
  return set;
}

const ARRAY_ITEM_NAME_RE = /^\[\d+\]$/;
const ARRAY_ITEM_PATH_RE = /\[\d+\]$/;

/** Split children into visible items and hidden trailing repeating array items when enabled. */
export function partitionArrayItemChildren(
  children: readonly SchemaTreeNode[],
  firstItemOnly: boolean,
  isExpanded: boolean,
): { visible: readonly SchemaTreeNode[]; hiddenCount: number } {
  if (!firstItemOnly || isExpanded || children.length <= 1) {
    return { visible: children, hiddenCount: 0 };
  }
  const allArrayItems = children.every((c) =>
    ARRAY_ITEM_NAME_RE.test(c.name.trim()) || ARRAY_ITEM_PATH_RE.test(c.path.trim())
  );
  if (!allArrayItems) return { visible: children, hiddenCount: 0 };
  return { visible: children.slice(0, 1), hiddenCount: children.length - 1 };
}

function makeDisclosureBtn(
  isCollapsed: boolean,
  onToggle: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tree-disclosure";
  btn.setAttribute("aria-expanded", String(!isCollapsed));
  btn.textContent = isCollapsed ? "▸" : "▾";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onToggle();
  });
  return btn;
}

function makeArrayMoreBtn(
  hiddenCount: number,
  depth: number,
  options: SchemaTreeRenderOptions,
  onExpand: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tree-array-more";
  btn.style.marginLeft = `${depth * 12}px`;
  btn.textContent = options.arrayMoreLabel
    ? options.arrayMoreLabel(hiddenCount)
    : `… +${hiddenCount} more items`;
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onExpand();
  });
  return btn;
}

function buildInstanceNode(
  node: SchemaTreeNode,
  onSelect: SourceTreeSelectHandler,
  options: SchemaTreeRenderOptions,
  depth: number,
  format: SourceFormatId,
  collapsedBranches: Set<string>,
  expandedArrays: Set<string>,
  rerender: () => void,
): HTMLElement {
  const syncPath = canonicalSyncPath(node.path);
  const row = createTreeRow(node.path, syncPath, depth);
  const invalidMessage = options.invalidByPath?.[node.path];
  if (invalidMessage) {
    row.classList.add("tree-row--invalid");
    row.title = invalidMessage;
  }

  const hasChildren = node.children.length > 0;
  const isCollapsed = hasChildren && collapsedBranches.has(node.path);
  if (hasChildren) {
    row.appendChild(
      makeDisclosureBtn(isCollapsed, () => {
        if (collapsedBranches.has(node.path)) collapsedBranches.delete(node.path);
        else collapsedBranches.add(node.path);
        rerender();
      }),
    );
  }

  const label = document.createElement("span");
  label.className = "tree-label tree-label-instance";
  label.textContent = node.value !== undefined
    ? `${node.name}  ${formatValue(node.value)}`
    : node.name;
  attachTreeInteractions(label, node, syncPath, "instance", format, onSelect, options);
  row.appendChild(label);

  const wrap = document.createElement("div");
  wrap.appendChild(row);
  if (hasChildren && !isCollapsed) {
    const { visible, hiddenCount } = partitionArrayItemChildren(
      node.children,
      Boolean(options.firstArrayItemOnly),
      expandedArrays.has(node.path),
    );
    for (const child of visible) {
      wrap.appendChild(
        buildInstanceNode(
          child,
          onSelect,
          options,
          depth + 1,
          format,
          collapsedBranches,
          expandedArrays,
          rerender,
        ),
      );
    }
    if (hiddenCount > 0) {
      wrap.appendChild(
        makeArrayMoreBtn(hiddenCount, depth + 1, options, () => {
          expandedArrays.add(node.path);
          rerender();
        }),
      );
    }
  }
  return wrap;
}

function createTreeRow(path: string, syncPath: string, depth: number): HTMLElement {
  const row = document.createElement("div");
  row.className = "tree-row";
  row.style.paddingLeft = `${depth * 12}px`;
  row.dataset.path = path;
  row.dataset.syncPath = syncPath;
  return row;
}

function attachTreeInteractions(
  label: HTMLSpanElement,
  node: SchemaTreeNode,
  syncPath: string,
  origin: "schema" | "instance",
  format: SourceFormatId,
  onSelect: SourceTreeSelectHandler,
  options: SchemaTreeRenderOptions,
): void {
  label.draggable = true;
  label.addEventListener("click", (event) => {
    options.onHighlight?.(syncPath, origin);
    onSelect(node.path, event);
  });
  label.addEventListener("mouseenter", () => options.onHighlight?.(syncPath, origin));
  label.addEventListener("mouseleave", () => options.onHighlight?.(null, origin));
  label.addEventListener("dragstart", (e) => {
    const payload: SourceDragPayload = {
      path: node.path,
      format,
      origin,
      schemaType: node.type,
    };
    activeSourceDrag = payload;
    const json = JSON.stringify(payload);
    e.dataTransfer?.setData(SOURCE_DRAG_MIME, json);
    e.dataTransfer?.setData("text/plain", json);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
  });
  label.addEventListener("dragend", () => {
    queueMicrotask(() => {
      activeSourceDrag = null;
    });
  });
}

function formatSchemaMeta(node: SchemaTreeNode): string {
  const parts = [node.type];
  if (node.multiplicity) parts.push(`[${node.multiplicity}]`);
  return `  ${parts.join(" ")}`;
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

const treeKeyboardBound = new WeakSet<HTMLElement>();

/**
 * Bind roving keyboard navigation (`ArrowDown` / `ArrowUp` / `Home` / `End` / `Enter`)
 * across visible `.tree-label` elements inside a schema, instance, or target tree.
 * Safe to call repeatedly — attaches once per container.
 */
export function bindTreeKeyboardNavigation(container: HTMLElement): void {
  if (treeKeyboardBound.has(container)) return;
  treeKeyboardBound.add(container);
  container.addEventListener("keydown", (ev) => {
    const key = ev.key;
    if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End" && key !== "Enter") {
      return;
    }
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "BUTTON")) {
      return;
    }
    const labels = Array.from(container.querySelectorAll<HTMLElement>(".tree-label")).filter(
      (el) => el.offsetParent !== null,
    );
    if (!labels.length) return;
    const active = document.activeElement as HTMLElement | null;
    const idx = active ? labels.indexOf(active) : -1;
    if (key === "Enter") {
      if (idx >= 0) {
        ev.preventDefault();
        labels[idx]!.click();
      }
      return;
    }
    ev.preventDefault();
    let nextIdx = 0;
    if (key === "ArrowDown") nextIdx = idx < 0 ? 0 : Math.min(labels.length - 1, idx + 1);
    else if (key === "ArrowUp") nextIdx = idx < 0 ? labels.length - 1 : Math.max(0, idx - 1);
    else if (key === "Home") nextIdx = 0;
    else if (key === "End") nextIdx = labels.length - 1;
    labels.forEach((el, i) => {
      el.tabIndex = i === nextIdx ? 0 : -1;
    });
    labels[nextIdx]!.focus();
  });
}
