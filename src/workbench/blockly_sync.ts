/**
 * Headless Blockly JSON ↔ Mapping Model sync (no DOM).
 * Used by WorkbenchService and the Agent API so MCP callers mutate block model JSON.
 */

import { Blockly } from "../blockly/blockly_core.ts";
import {
  applyModelExpressions,
  hydrateDefaultsMapArgument,
  initBlocklyGenerators,
  loadSkeletonIntoWorkspace,
  migrateForEachSourceState,
  placeSkeletonSubtreeOnWorkspace,
  registerSchemaBlocksFromSkeleton,
  workspaceToModelJson,
} from "../blockly/mod.ts";
import type { MappingModelExtract } from "../blockly/mapping_ir.ts";
import type { MappingModel, SkeletonNode, TargetFormatId } from "../types/mod.ts";
import type { WorkspaceSvg } from "blockly/core";
import {
  ensureRmBlockType,
  rmAttributeInputName,
  syncRmAttributeInputs,
} from "../blockly/blocks/rm_blocks.ts";
import { filterSkeletonMandatoryOnly } from "../core/skeleton/generate_skeleton.ts";
let generatorsReady = false;

function ensureGenerators(): void {
  if (generatorsReady) return;
  initBlocklyGenerators();
  generatorsReady = true;
}

/** Register schema-generated block types (TakeCare XSD, JSON Schema, …) before load. */
export function ensureSchemaBlocksForSkeleton(skeleton: SkeletonNode[]): void {
  ensureGenerators();
  registerRmBlocksFromSkeleton(skeleton);
  if (skeleton.length) registerSchemaBlocksFromSkeleton(skeleton);
}

/**
 * A saved canvas names every RM block (`entry`, `cluster`, …). Those types are
 * defined while a skeleton is built, and a catalog load skips that build.
 */
function registerRmBlocksFromSkeleton(nodes: SkeletonNode[]): void {
  const walk = (node: SkeletonNode) => {
    if (node.rmType) {
      const natural = node.rmType.toLowerCase();
      const blockType = !node.blockType || node.blockType === "rm_structure"
        ? natural
        : node.blockType;
      if (blockType === natural || blockType === "element") {
        ensureRmBlockType(blockType, node.rmType);
      }
    }
    for (const child of node.children) walk(child);
  };
  for (const node of nodes) walk(node);
}

/** Apply Mapping Model expressions and loops onto a Blockly workspace snapshot. */
export function syncModelToBlocklyState(
  blocklyState: unknown,
  model: MappingModel,
  skeleton: SkeletonNode[] = [],
): unknown {
  if (!blocklyState || typeof blocklyState !== "object") return blocklyState;
  ensureSchemaBlocksForSkeleton(skeleton);
  const workspace = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(JSON.parse(JSON.stringify(blocklyState))) as Record<string, unknown>,
      workspace,
    );
    applyModelExpressions(workspace, model, { recordUndo: false });
    return Blockly.serialization.workspaces.save(workspace);
  } finally {
    workspace.dispose();
  }
}

/** Headless Template Skeleton: Conversion start, Defaults, default-point lookups. */
export function scaffoldBlocklyFromSkeleton(
  skeleton: SkeletonNode[],
  model: MappingModel,
  options?: {
    uiLanguage?: string;
    targetFormat?: TargetFormatId;
    defaultsMap?: unknown;
    scaffoldMode?: "full" | "sparse";
  },
): { blocklyState: unknown; extract: MappingModelExtract } {
  ensureGenerators();
  const effectiveSkeleton = options?.scaffoldMode === "sparse"
    ? filterSkeletonMandatoryOnly(skeleton)
    : skeleton;
  const workspace = new Blockly.Workspace();
  const uiLanguage = options?.uiLanguage ?? "en";
  try {
    // Hydrate the pending Defaults Map *before* scaffolding so Default points
    // (including optional RM such as EVENT_CONTEXT.health_care_facility) bind
    // to the map that will actually sit on the canvas.
    if (options?.defaultsMap) {
      hydrateDefaultsMapArgument(
        workspace,
        options.defaultsMap,
        uiLanguage,
        options.targetFormat,
      );
    }
    loadSkeletonIntoWorkspace(
      workspace as unknown as WorkspaceSvg,
      effectiveSkeleton,
      model,
      null,
      uiLanguage,
      options?.targetFormat,
      { factory: !options?.defaultsMap },
    );
    return {
      blocklyState: Blockly.serialization.workspaces.save(workspace),
      extract: workspaceToModelJson(workspace),
    };
  } finally {
    workspace.dispose();
  }
}

/**
 * Keep a catalog / imported Blockly mapping and extract the Mapping Model from
 * it. Do not apply an empty model back onto the canvas (that wipes mouths).
 */
export function adoptBlocklyState(
  blocklyState: unknown,
  skeleton: SkeletonNode[],
  options?: {
    defaultsMap?: unknown;
    uiLanguage?: string;
    targetFormat?: TargetFormatId;
  },
): { blocklyState: unknown; extract: MappingModelExtract } {
  if (!blocklyState || typeof blocklyState !== "object") {
    throw new Error("adoptBlocklyState requires Blockly workspace JSON");
  }
  ensureSchemaBlocksForSkeleton(skeleton);
  const workspace = new Blockly.Workspace();
  const uiLanguage = options?.uiLanguage ?? "en";
  try {
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(JSON.parse(JSON.stringify(blocklyState))) as Record<string, unknown>,
      workspace,
    );
    if (options?.defaultsMap) {
      hydrateDefaultsMapArgument(
        workspace,
        options.defaultsMap,
        uiLanguage,
        options.targetFormat,
      );
    }
    return {
      blocklyState: Blockly.serialization.workspaces.save(workspace),
      extract: workspaceToModelJson(workspace),
    };
  } finally {
    workspace.dispose();
  }
}

export function registerRmBlocksFromJson(blocklyState: unknown): void {
  if (!blocklyState || typeof blocklyState !== "object") return;
  const blocks = (blocklyState as { blocks?: { blocks?: unknown[] } }).blocks?.blocks;
  if (!Array.isArray(blocks)) return;
  const seen = new Set<string>();
  const walk = (b: unknown) => {
    if (!b || typeof b !== "object") return;
    const obj = b as Record<string, unknown>;
    const type = typeof obj.type === "string" ? obj.type : "";
    const fields = (obj.fields && typeof obj.fields === "object"
      ? obj.fields
      : {}) as Record<string, unknown>;
    const extra = (obj.extraState && typeof obj.extraState === "object"
      ? obj.extraState
      : {}) as Record<string, unknown>;
    const rmType = typeof fields.RM_TYPE === "string"
      ? fields.RM_TYPE
      : typeof extra.rmType === "string"
      ? extra.rmType
      : "";
    if (type && rmType && !seen.has(type)) {
      seen.add(type);
      ensureRmBlockType(type, rmType);
    }
    if (obj.inputs && typeof obj.inputs === "object") {
      for (const inp of Object.values(obj.inputs as Record<string, { block?: unknown; shadow?: unknown }>)) {
        if (inp?.block) walk(inp.block);
        if (inp?.shadow) walk(inp.shadow);
      }
    }
    const next = obj.next as { block?: unknown; shadow?: unknown } | undefined;
    if (next?.block) walk(next.block);
    if (next?.shadow) walk(next.shadow);
  };
  for (const top of blocks) walk(top);
}

/**
 * Invariant B — Extract MappingModelExtract from canonical Blockly JSON using a
 * headless `Blockly.Workspace` (no DOM / no `WorkspaceSvg` mount).
 */
export function extractModelFromBlocklyJson(
  blocklyState: unknown,
  skeleton: SkeletonNode[] = [],
): MappingModelExtract {
  if (!blocklyState || typeof blocklyState !== "object") {
    throw new Error("extractModelFromBlocklyJson requires Blockly workspace JSON");
  }
  ensureSchemaBlocksForSkeleton(skeleton);
  registerRmBlocksFromJson(blocklyState);
  const workspace = new Blockly.Workspace();
  const prevEvents = Blockly.Events.isEnabled();
  if (prevEvents) Blockly.Events.disable();
  try {
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(structuredClone(blocklyState)) as Record<string, unknown>,
      workspace,
    );
    return workspaceToModelJson(workspace);
  } finally {
    workspace.dispose();
    if (prevEvents) Blockly.Events.enable();
  }
}

function findSkeletonPath(
  nodes: SkeletonNode[],
  slotId: string,
  trail: SkeletonNode[] = [],
): SkeletonNode[] | null {
  for (const node of nodes) {
    const nextTrail = [...trail, node];
    if (node.slotId === slotId) return nextTrail;
    const nested = findSkeletonPath(node.children, slotId, nextTrail);
    if (nested) return nested;
  }
  return null;
}

/**
 * Sparse Mode 1-click ghost instantiation (Phase C, #37):
 * Inserts an unscaffolded optional skeleton branch into canonical Blockly JSON
 * in its exact template sibling order without leaving Treemap Mode.
 */
export function instantiateSparseSkeletonNodeInJson(
  blocklyState: unknown,
  skeleton: SkeletonNode[],
  slotId: string,
  options?: { targetFormat?: TargetFormatId },
): { blocklyState: unknown; added: boolean; addedLabel?: string } {
  if (!blocklyState || typeof blocklyState !== "object" || !skeleton.length || !slotId) {
    return { blocklyState, added: false };
  }
  const path = findSkeletonPath(skeleton, slotId);
  if (!path || path.length === 0) {
    return { blocklyState, added: false };
  }

  ensureSchemaBlocksForSkeleton(skeleton);
  registerRmBlocksFromJson(blocklyState);
  const workspace = new Blockly.Workspace();
  const prevEvents = Blockly.Events.isEnabled();
  if (prevEvents) Blockly.Events.disable();
  try {
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(structuredClone(blocklyState)) as Record<string, unknown>,
      workspace,
    );

    const bySlot = new Map<string, Blockly.Block>();
    let rootFallback: Blockly.Block | null = null;
    for (const b of workspace.getAllBlocks(false)) {
      const sid = String(b.getFieldValue?.("SLOT_ID") ?? b.getFieldValue?.("ELEMENT_SLOT_ID") ?? "");
      if (sid && !bySlot.has(sid)) bySlot.set(sid, b);
      if (!rootFallback && (b.type === "composition" || b.type === "json_object" || b.type === "xml_element")) {
        rootFallback = b;
      }
    }

    // Already scaffolded on the canvas.
    if (bySlot.has(slotId)) {
      return { blocklyState, added: false };
    }

    // Walk down from root to find the deepest existing ancestor and the first missing child.
    let parentBlock: Blockly.Block | null = null;
    let parentSkel: SkeletonNode | null = null;
    let insertNode: SkeletonNode | null = null;
    for (let i = 0; i < path.length; i++) {
      const candidate = bySlot.get(path[i].slotId) ?? (i === 0 ? rootFallback : null);
      if (candidate) {
        parentBlock = candidate;
        parentSkel = path[i];
      } else {
        insertNode = path[i];
        break;
      }
    }
    if (!parentBlock || !parentSkel || !insertNode) {
      return { blocklyState, added: false };
    }

    const newBlock = placeSkeletonSubtreeOnWorkspace(
      workspace as unknown as WorkspaceSvg,
      insertNode,
      { skeleton, targetFormat: options?.targetFormat },
    );
    if (!newBlock) {
      return { blocklyState, added: false };
    }

    // Ensure target parent statement/value input exists.
    const attrName = insertNode.rmAttribute ||
      (parentBlock.type === "composition" ? "content" : "items");
    let inputName = rmAttributeInputName(attrName);
    let input = parentBlock.getInput(inputName);
    if (!input && insertNode.rmAttribute) {
      const existingAttrs = parentBlock.inputList
        .map((inp) => inp.name)
        .filter((n) => n.startsWith("ATTR_"))
        .map((n) => n.slice("ATTR_".length));
      if (!existingAttrs.includes(insertNode.rmAttribute)) {
        existingAttrs.push(insertNode.rmAttribute);
        const rmType = String(parentBlock.getFieldValue?.("RM_TYPE") ?? parentSkel.rmType ?? "");
        if (rmType) {
          syncRmAttributeInputs(
            parentBlock as unknown as Parameters<typeof syncRmAttributeInputs>[0],
            rmType,
            existingAttrs,
          );
          input = parentBlock.getInput(inputName);
        }
      }
    }
    if (!input) {
      const fallbackStmt = parentBlock.inputList.find(
        (inp) => inp.type === Blockly.inputs.inputTypes.STATEMENT,
      );
      if (fallbackStmt) {
        inputName = fallbackStmt.name;
        input = fallbackStmt;
      }
    }

    if (input?.connection) {
      if (newBlock.outputConnection && input.type === Blockly.inputs.inputTypes.VALUE) {
        if (!input.connection.targetBlock()) {
          input.connection.connect(newBlock.outputConnection);
        }
      } else if (newBlock.previousConnection) {
        // Splice into exact template order among existing siblings in this statement input.
        const orderIndex = new Map<string, number>();
        parentSkel.children.forEach((child, idx) => orderIndex.set(child.slotId, idx));
        const targetOrder = orderIndex.get(insertNode.slotId) ?? Number.MAX_SAFE_INTEGER;

        let prevSibling: Blockly.Block | null = null;
        let cursor = input.connection.targetBlock();
        while (cursor) {
          const curSlot = String(
            cursor.getFieldValue?.("SLOT_ID") ?? cursor.getFieldValue?.("ELEMENT_SLOT_ID") ?? "",
          );
          const curOrder = orderIndex.get(curSlot) ?? Number.MAX_SAFE_INTEGER;
          if (curOrder < targetOrder) {
            prevSibling = cursor;
            cursor = cursor.getNextBlock();
          } else {
            break;
          }
        }

        if (prevSibling?.nextConnection) {
          const displaced = prevSibling.nextConnection.targetBlock();
          if (displaced) prevSibling.nextConnection.disconnect();
          prevSibling.nextConnection.connect(newBlock.previousConnection);
          if (displaced?.previousConnection && newBlock.nextConnection) {
            newBlock.nextConnection.connect(displaced.previousConnection);
          }
        } else {
          const displaced = input.connection.targetBlock();
          if (displaced) input.connection.disconnect();
          input.connection.connect(newBlock.previousConnection);
          if (displaced?.previousConnection && newBlock.nextConnection) {
            newBlock.nextConnection.connect(displaced.previousConnection);
          }
        }
      }
    }

    return {
      blocklyState: Blockly.serialization.workspaces.save(workspace),
      added: true,
      addedLabel: insertNode.label || insertNode.rmType,
    };
  } finally {
    workspace.dispose();
    if (prevEvents) Blockly.Events.enable();
  }
}

