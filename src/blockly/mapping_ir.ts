import { loopIsInsideProcedure } from "./loop_block.ts";
import { functionStatements } from "./function_statements.ts";
/**
 * Blockly workspace → Mapping Model extract (#37).
 * Public seam: `workspaceToModelJson` in `mod.ts`.
 */

import type { Workspace } from "blockly/core";
import type { Block } from "blockly/core";
import type {
  MappingFunction,
  MappingInclude,
  MappingLoop,
  MappingSlotHatch,
  MappingUnsupportedBlock,
  OptionalRmInsertion,
  RmShellFragment,
  TargetSignatureNode,
} from "../types/mod.ts";
import { procedureParamNames } from "../core/function_library/blockly_json.ts";
import {
  dvFieldInputName,
  expressionBlockFromDataValueShell,
  isDataValueBlock,
  optionalRmExtrasOf,
  optionalRmInputName,
  OPTIONAL_INPUT_PREFIX,
  rmAttributeInputName,
} from "./blocks/rm_blocks.ts";
import { isGenericValueBlockType, isSchemaStructureBlock } from "./blocks/target_blocks.ts";
import { schemaSlotIdForInput } from "./schema_blocks.ts";
import { isSchemaOptionalInput, schemaOptionalExtrasOf, schemaOptionalInputName } from "./blocks/schema_mutator.ts";
import { blockToExpression as serializeBlockExpression } from "./expression_serialize.ts";
import { GO_TEMPLATE_CODE_TEXT_UNSUPPORTED } from "../core/output/code_text.ts";
import { isTermPickBlock } from "./blocks/term_pick.ts";
import { SHEET_ACCESSOR_TYPES } from "./blocks/sheet_blocks.ts";
import { DECISION_TABLE_BLOCK } from "./blocks/decision_table_blocks.ts";
import { MAPS_GET } from "../core/defaults/extract.ts";
import { isVmsEscapeBlockType, isVmsRemovedBlockType } from "./vms.ts";
import { isTemplateEscapeHatch } from "./vms_linter.ts";
import { walkProductStack } from "./instance_root.ts";
import { INSTANCE_ENCODING_FIELD, parseInstanceEncoding } from "../core/output/instance_encoding.ts";
import type { InstanceEncoding } from "../types/mod.ts";
import { isLoopBlockType, sourcePathFromLoopList } from "./loop_block.ts";
import { INCLUDE_WHEN_BLOCK } from "./blocks/include_when.ts";
import { readAiReview } from "./ai_review.ts";
import type { MappingSlotReview } from "../types/mod.ts";
import { shellFragmentsFromValueBlock } from "./shell_fragment.ts";

export interface MappingModelExtract {
  slots: Array<{
    slotId: string;
    rmType: string;
    expression: string;
    hatch?: MappingSlotHatch;
    unitsExpression?: string;
    fieldExpressions?: Record<string, string>;
    shellFragments?: Record<string, RmShellFragment>;
    review?: MappingSlotReview;
  }>;
  loops: MappingLoop[];
  includes: MappingInclude[];
  optionalRm: OptionalRmInsertion[];
  targetSignature: TargetSignatureNode[];
  unsupported: MappingUnsupportedBlock[];
  sheetNames: string[];
  instanceEncodings: InstanceEncoding[];
  functions: MappingFunction[];
}

const LOOP_TYPES = new Set(["for_each_list", "for_each_source"]); // legacy type still appears mid-migration

/** Name-only parties stay a string. Identifiers become map("name", …, "id", …, "type", …). */
function partyIdentityExpression(block: Block): string | null {
  const nameBlock = block.getInputTargetBlock(rmAttributeInputName("name"));
  const nameExpr = nameBlock && !nameBlock.isShadow() ? blockToExpression(nameBlock) : null;
  const rows = dvIdentifierRows(block.getInputTargetBlock(rmAttributeInputName("identifiers")));
  if (!rows.length) return nameExpr;
  const parts: string[] = [];
  if (nameExpr) parts.push(`${JSON.stringify("name")}, ${nameExpr}`);
  if (rows.length === 1) {
    const row = rows[0]!;
    if (row.id) parts.push(`${JSON.stringify("id")}, ${row.id}`);
    if (row.type) parts.push(`${JSON.stringify("type")}, ${row.type}`);
  } else {
    const maps = rows.map((row) => {
      const inner: string[] = [];
      if (row.id) inner.push(`${JSON.stringify("id")}, ${row.id}`);
      if (row.type) inner.push(`${JSON.stringify("type")}, ${row.type}`);
      return inner.length ? `map(${inner.join(", ")})` : "";
    }).filter(Boolean);
    if (maps.length) parts.push(`${JSON.stringify("identifiers")}, list(${maps.join(", ")})`);
  }
  return parts.length ? `map(${parts.join(", ")})` : nameExpr;
}

function dvIdentifierRows(block: Block | null): Array<{ id: string | null; type: string | null }> {
  if (!block) return [];
  const items = block.type === "lists_create_with" ? listCreateItems(block) : [block];
  const rows: Array<{ id: string | null; type: string | null }> = [];
  for (const item of items) {
    if (item.type !== "dv_identifier") continue;
    const id = firstInputExpression(item, ["FLD_id", "OPTFLD_id"]);
    const type = firstInputExpression(item, ["OPTFLD_type", "FLD_type"]);
    if (id || type) rows.push({ id, type });
  }
  return rows;
}

function listCreateItems(block: Block): Block[] {
  const count = Number((block as Block & { itemCount_?: number }).itemCount_ ?? 0);
  const items: Block[] = [];
  for (let i = 0; i < count; i++) {
    const child = block.getInputTargetBlock(`ADD${i}`);
    if (child && !child.isShadow()) items.push(child);
  }
  return items;
}

function firstInputExpression(block: Block, names: string[]): string | null {
  for (const name of names) {
    const child = block.getInputTargetBlock(name);
    if (!child || child.isShadow()) continue;
    const expr = blockToExpression(child);
    if (expr) return expr;
  }
  return null;
}

export function extractMappingIr(workspace: Workspace): MappingModelExtract {
  const slots = slotsFromWorkspace(workspace);
  return {
    slots,
    loops: loopsFromWorkspace(workspace),
    includes: includesFromWorkspace(workspace),
    optionalRm: optionalRmFromWorkspace(workspace),
    targetSignature: targetSignatureFromWorkspace(workspace),
    unsupported: unsupportedFromWorkspace(workspace, slots),
    sheetNames: sheetNamesFromWorkspace(workspace),
    instanceEncodings: instanceEncodingsFromWorkspace(workspace),
    functions: functionsFromWorkspace(workspace),
  };
}

function slotsFromWorkspace(workspace: Workspace): MappingModelExtract["slots"] {
  return collectSlots(workspace).slots;
}

/** The value (expression root) block that fills each mapped slot on the canvas. */
export function slotExpressionBlocks(workspace: Workspace): Map<string, Block> {
  return collectSlots(workspace).blocks;
}

function collectSlots(workspace: Workspace): {
  slots: MappingModelExtract["slots"];
  blocks: Map<string, Block>;
} {
  const slots: MappingModelExtract["slots"] = [];
  const blocks = new Map<string, Block>();
  const seen = new Set<string>();
  const record = (
    slot: MappingModelExtract["slots"][number],
    exprBlock: Block | null | undefined,
    shell?: Block | null,
  ) => {
    let review = exprBlock ? readAiReview(exprBlock) : undefined;
    if (!review && shell) {
      review = readAiReview(shell);
      if (!review) {
        for (const inp of shell.inputList) {
          const target = inp.connection?.targetBlock();
          if (target) {
            review = readAiReview(target);
            if (review) break;
          }
        }
      }
    }
    if (exprBlock) blocks.set(slot.slotId, exprBlock);
    else if (shell) blocks.set(slot.slotId, shell);
    if (review) slot.review = review;
    slots.push(slot);
  };
  for (const block of workspace.getAllBlocks(false)) {
    if (isTermPickBlock(block) || block.type === "procedures_callreturn") {
      const slotId = block.getFieldValue("SLOT_ID");
      const expression = blockToExpression(block);
      const rmType = block.getFieldValue("RM_TYPE") || "DV_CODED_TEXT";
      if (slotId && expression && !seen.has(slotId)) {
        seen.add(slotId);
        record({ slotId, rmType, expression }, block);
      }
      continue;
    }
    if (block.type === MAPS_GET) {
      const slotId = block.getFieldValue("SLOT_ID");
      const expression = blockToExpression(block);
      const rmType = block.getFieldValue("RM_TYPE") || "CODE_PHRASE";
      if (slotId && expression && !seen.has(slotId)) {
        seen.add(slotId);
        record({ slotId, rmType, expression }, block);
      }
      continue;
    }
    if (block.type === "party_identified" || block.type === "party_related") {
      const slotId = block.getFieldValue("SLOT_ID");
      const nameBlock = block.getInputTargetBlock(rmAttributeInputName("name"));
      const expression = partyIdentityExpression(block);
      const rmType = block.type === "party_related" ? "PARTY_RELATED" : "PARTY_IDENTIFIED";
      if (slotId && expression && !seen.has(slotId)) {
        seen.add(slotId);
        const hatch = hatchFromExprTree(nameBlock);
        record(hatch ? { slotId, rmType, expression, hatch } : { slotId, rmType, expression }, nameBlock);
      }
      continue;
    }
    if (
      block.type !== "element" && !isGenericValueBlockType(block.type) && !isDataValueBlock(block) &&
      !isSchemaStructureBlock(block)
    ) {
      continue;
    }
    if (isSchemaStructureBlock(block)) {
      for (const input of block.inputList) {
        if (!input.name.startsWith("TARGET_") && !input.name.startsWith("SCHEMA_OPT_")) continue;
        if (input.type === 3) continue;
        const fieldSlot = schemaSlotIdForInput(block, input.name);
        const exprBlock = block.getInputTargetBlock(input.name);
        const expression = blockToExpression(exprBlock);
        if (fieldSlot && expression && !seen.has(fieldSlot)) {
          seen.add(fieldSlot);
          const attr = input.name.replace(/^TARGET_|^SCHEMA_OPT_/, "");
          const hatch = hatchFromExprTree(exprBlock);
          record(
            hatch ? { slotId: fieldSlot, rmType: attr, expression, hatch } : {
              slotId: fieldSlot,
              rmType: attr,
              expression,
            },
            exprBlock,
          );
        }
      }
      continue;
    }
    const slotId = block.getFieldValue("SLOT_ID");
    let rmType = block.getFieldValue("RM_TYPE") || block.getFieldValue("TARGET_TYPE");
    const valueBlock = block.getInputTargetBlock("VALUE");
    const exprBlock = valueBlock && isTermPickBlock(valueBlock)
      ? valueBlock
      : valueBlock && isDataValueBlock(valueBlock)
      ? expressionBlockFromDataValueShell(valueBlock)
      : isDataValueBlock(block)
      ? expressionBlockFromDataValueShell(block)
      : valueBlock;
    const shell = valueBlock && isDataValueBlock(valueBlock) ? valueBlock : isDataValueBlock(block) ? block : null;
    const shellRm = shell?.getFieldValue("RM_TYPE");
    // The element's RM_TYPE is the template's DV_TEXT; its shell may be DV_CODED_TEXT (#274).
    if (shellRm === "DV_TEXT" || shellRm === "DV_CODED_TEXT") rmType = shellRm;
    const coded = shellRm === "DV_CODED_TEXT" ? codedTextExpression(shell!) : null;
    const expression = coded ?? blockToExpression(exprBlock);
    if (slotId && expression && !seen.has(slotId)) {
      seen.add(slotId);
      const hatch = hatchFromExprTree(exprBlock);
      const unitsExpression = shellRm === "DV_QUANTITY" ? quantityUnitsExpression(shell!) : "";
      const fieldExpressions = shellRm === "DV_IDENTIFIER" ? identifierFieldExpressions(shell!) : undefined;
      const shellFragments = shell ? shellFragmentsFromValueBlock(shell) : undefined;
      record({
        slotId,
        rmType,
        expression,
        ...(hatch ? { hatch } : {}),
        ...(unitsExpression ? { unitsExpression } : {}),
        ...(fieldExpressions ? { fieldExpressions } : {}),
        ...(shellFragments ? { shellFragments } : {}),
      }, exprBlock, shell);
    }
  }
  return { slots, blocks };
}

/**
 * Units of a DV_QUANTITY shell, as TypeScript output writes them: a mapped
 * `units` input, else the unit dropdown as a string literal. Scaffolded unit
 * pickers (list blocks) are not mappings.
 */
function quantityUnitsExpression(shell: Block): string {
  const target = shell.getInputTargetBlock(dvFieldInputName("units")) ?? shell.getInputTargetBlock("OPTFLD_units");
  if (target && !target.isShadow() && target.type !== "lists_getIndex" && target.type !== "lists_create_with") {
    const expression = blockToExpression(target);
    if (expression) return expression;
  }
  const field = shell.getField("UNITS") ? String(shell.getFieldValue("UNITS") ?? "").trim() : "";
  return field ? JSON.stringify(field) : "";
}

/** DV_IDENTIFIER type / issuer / assigner mapped on the shell (F-M12 note). */
function identifierFieldExpressions(shell: Block): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const attr of ["type", "issuer", "assigner"]) {
    const target = shell.getInputTargetBlock(dvFieldInputName(attr)) ?? shell.getInputTargetBlock(`OPTFLD_${attr}`);
    if (!target || target.isShadow()) continue;
    const expression = blockToExpression(target);
    if (expression) out[attr] = expression;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * A DV_CODED_TEXT shell whose code or terminology comes from a mapping (not a
 * fixed field) reads back as `map("value", …, "code_string", …,
 * "terminology_id", …)`, so the model keeps the code (#274). Else null.
 */
function codedTextExpression(shell: Block): string | null {
  const phrase = shell.getInputTargetBlock(dvFieldInputName("defining_code"));
  const part = (owner: Block | null, attr: string) => {
    const target = owner?.getInputTargetBlock(dvFieldInputName(attr));
    return target && !target.isShadow() ? blockToExpression(target) : "";
  };
  const code = part(phrase, "code_string") || part(shell, "code_string");
  const term = part(phrase, "terminology_id") || part(shell, "terminology_id");
  if (!code && !term) return null;
  const pairs: string[] = [];
  const value = part(shell, "value");
  if (value) pairs.push(`"value", ${value}`);
  if (code) pairs.push(`"code_string", ${code}`);
  if (term) pairs.push(`"terminology_id", ${term}`);
  return `map(${pairs.join(", ")})`;
}

function optionalRmFromWorkspace(workspace: Workspace): OptionalRmInsertion[] {
  const out: OptionalRmInsertion[] = [];
  for (const block of workspace.getAllBlocks(false)) {
    const slotId = block.getFieldValue("SLOT_ID");
    if (!slotId) continue;
    const extras = isSchemaStructureBlock(block)
      ? schemaOptionalExtrasOf(block)
      : optionalRmExtrasOf(block);
    if (!extras.length) continue;
    for (const name of extras) {
      const input = isSchemaStructureBlock(block)
        ? block.getInput(schemaOptionalInputName(name))
        : block.getInput(optionalRmInputName(name)) ??
          block.getInput(rmAttributeInputName(name));
      const child = input?.connection?.targetBlock();
      const rmType = child?.getFieldValue("RM_TYPE") ||
        child?.getFieldValue("TARGET_TYPE") ||
        (child ? String(child.type).toUpperCase() : name);
      out.push({ attachmentSlotId: slotId, rmType, attributeName: name });
    }
  }
  return out;
}

function loopsFromWorkspace(workspace: Workspace): MappingLoop[] {
  const loops: MappingLoop[] = [];
  for (const block of workspace.getAllBlocks(false)) {
    if (!isLoopBlockType(block.type)) continue;
    const inner = block.getInputTargetBlock("DO");
    const attachSlotId = firstSlotIdInStack(inner);
    const varName = String(block.getFieldValue("VAR") || "");
    if (!attachSlotId || !varName) continue;
    const sourcePath = sourcePathFromLoopList(block) ??
      (block.type === "for_each_source" ? String(block.getFieldValue("PATH") || "") : "");
    if (sourcePath) {
      loops.push({ attachSlotId, varName, path: sourcePath, kind: "source" });
      continue;
    }
    const listBlock = block.getInputTargetBlock("LIST");
    const collection = blockToExpression(listBlock) ?? undefined;
    loops.push({
      attachSlotId,
      varName,
      path: "",
      kind: "list",
      ...(collection ? { collection } : {}),
    });
  }
  return loops;
}

function firstSlotIdInStack(block: Block | null): string | null {
  let current = block;
  while (current) {
    if (current.type === INCLUDE_WHEN_BLOCK) {
      const nested = firstSlotIdInStack(current.getInputTargetBlock("DO"));
      if (nested) return nested;
    } else if (!LOOP_TYPES.has(current.type)) {
      const slotId = current.getFieldValue("SLOT_ID");
      if (slotId) return slotId;
    }
    const nested = isLoopBlockType(current.type)
      ? firstSlotIdInStack(current.getInputTargetBlock("DO"))
      : null;
    if (nested) return nested;
    current = current.getNextBlock();
  }
  return null;
}

function stackSlotIds(block: Block | null, into: string[] = []): string[] {
  let current = block;
  while (current) {
    const slotId = current.getFieldValue("SLOT_ID");
    if (slotId) into.push(String(slotId));
    if (current.type === INCLUDE_WHEN_BLOCK || isLoopBlockType(current.type)) {
      stackSlotIds(current.getInputTargetBlock("DO"), into);
    }
    for (const input of current.inputList) {
      if (input.name === "DO" || input.name === "ELSE" || input.name === "LIST" || input.name === "WHEN") {
        continue;
      }
      const child = current.getInputTargetBlock(input.name);
      if (child && (isLoopBlockType(child.type) || child.type === INCLUDE_WHEN_BLOCK)) {
        stackSlotIds(child, into);
      }
    }
    current = current.getNextBlock();
  }
  return into;
}

function includesFromWorkspace(workspace: Workspace): MappingInclude[] {
  const includes: MappingInclude[] = [];
  for (const block of workspace.getAllBlocks(false)) {
    if (block.type !== INCLUDE_WHEN_BLOCK) continue;
    const slotId = firstSlotIdInStack(block.getInputTargetBlock("DO"));
    if (!slotId) continue;
    const whenBlock = block.getInputTargetBlock("WHEN");
    const when = whenBlock ? blockToExpression(whenBlock) ?? "" : "";
    const elseIds = stackSlotIds(block.getInputTargetBlock("ELSE"));
    includes.push({
      slotId,
      when,
      ...(elseIds.includes(slotId) ? { elseEmits: true } : {}),
    });
  }
  return includes;
}

function targetSignatureFromWorkspace(workspace: Workspace): TargetSignatureNode[] {
  const nodes = new Map<string, TargetSignatureNode>();
  const parentOf = new Map<string, string>();
  const optionalIds = new Set<string>();

  for (const block of workspace.getAllBlocks(false)) {
    if (LOOP_TYPES.has(block.type)) continue;
    const slotId = block.getFieldValue("SLOT_ID");
    if (!slotId || nodes.has(slotId)) continue;
    const rmType = String(
      block.getFieldValue("RM_TYPE") || block.getFieldValue("TARGET_TYPE") || block.type,
    );
    const label = String(block.getFieldValue("LABEL") || block.getFieldValue("NAME") || "");
    nodes.set(slotId, {
      slotId,
      rmType,
      ...(label ? { label } : {}),
      children: [],
    });
    const parent = nearestSlotParent(block);
    if (parent) {
      parentOf.set(slotId, parent.slotId);
      if (parent.optional) optionalIds.add(slotId);
    }
  }

  for (const [id, node] of nodes) {
    if (optionalIds.has(id)) node.optional = true;
    const parentId = parentOf.get(id);
    if (parentId) {
      const parent = nodes.get(parentId);
      if (parent) parent.children.push(node);
    }
  }

  const roots: TargetSignatureNode[] = [];
  for (const [id, node] of nodes) {
    if (!parentOf.has(id)) roots.push(node);
  }
  return roots;
}

function nearestSlotParent(block: Block): { slotId: string; optional: boolean } | null {
  let current: Block | null = block.getParent();
  let child: Block = block;
  while (current) {
    if (!LOOP_TYPES.has(current.type)) {
      const slotId = current.getFieldValue("SLOT_ID");
      if (slotId) {
        return { slotId, optional: isOptionalAttachment(current, child) };
      }
    }
    child = current;
    current = current.getParent();
  }
  return null;
}

function isOptionalAttachment(parent: Block, child: Block): boolean {
  for (const input of parent.inputList) {
    if (!input.name) continue;
    let connected: Block | null = parent.getInputTargetBlock(input.name);
    while (connected) {
      if (connected === child || descendantOf(connected, child)) {
        return input.name.startsWith(OPTIONAL_INPUT_PREFIX) || isSchemaOptionalInput(input.name);
      }
      connected = connected.getNextBlock();
    }
  }
  return false;
}

function descendantOf(root: Block, target: Block): boolean {
  let current: Block | null = target;
  while (current) {
    if (current === root) return true;
    current = current.getParent();
  }
  return false;
}

function unsupportedFromWorkspace(
  workspace: Workspace,
  slots: MappingModelExtract["slots"],
): MappingUnsupportedBlock[] {
  const out: MappingUnsupportedBlock[] = [];
  const seen = new Set<string>();

  const record = (
    block: Block,
    reason: MappingUnsupportedBlock["reason"],
  ): void => {
    if (seen.has(block.id)) return;
    seen.add(block.id);
    const slotId = enclosingSlotId(block);
    const lang = block.type === "text_code" ? String(block.getFieldValue("LANG") || "") : "";
    out.push({
      blockType: block.type,
      reason,
      ...(slotId ? { slotId } : {}),
      ...(lang ? { lang } : {}),
    });
  };

  for (const block of workspace.getAllBlocks(false)) {
    if (block.isShadow?.()) continue;
    // Function statements are validated by functionStatements, not the RM-product VMS.
    if (loopIsInsideProcedure(block) && ["controls_forEach", "controls_if", "lists_setIndex"].includes(block.type)) continue;
    if (isVmsRemovedBlockType(block.type)) {
      record(block, "removed");
      continue;
    }
    if (block.type === "text_code") {
      const lang = String(block.getFieldValue("LANG") || "");
      const text = String(block.getFieldValue("TEXT") || "");
      if (isTemplateEscapeHatch("text_code", lang, text)) record(block, "escape");
      continue;
    }
    if (block.type === "text_handlebars") {
      const script = block.getInputTargetBlock("SCRIPT");
      const text = script
        ? String(script.getFieldValue("TEXT") || "")
        : "";
      if (isTemplateEscapeHatch("text_handlebars", undefined, text)) {
        record(block, "escape");
      }
      continue;
    }
    if (isVmsEscapeBlockType(block.type)) record(block, "escape");
  }

  const mapped = new Set(slots.map((s) => s.slotId));
  for (const block of workspace.getAllBlocks(false)) {
    if (block.isShadow?.()) continue;
    if (isVmsRemovedBlockType(block.type) || isVmsEscapeBlockType(block.type)) continue;
    if (LOOP_TYPES.has(block.type)) continue;
    const slotId = block.getFieldValue("SLOT_ID");
    if (!slotId || mapped.has(slotId)) continue;
    const valueBlock = block.getInputTargetBlock("VALUE");
    if (!valueBlock) continue;
    const exprBlock = isDataValueBlock(valueBlock)
      ? expressionBlockFromDataValueShell(valueBlock)
      : valueBlock;
    if (exprBlock && !blockToExpression(exprBlock)) {
      record(exprBlock, isVmsEscapeBlockType(exprBlock.type) ? "escape" : "unsupported");
    }
  }

  return out;
}

/**
 * Block → Mapping Expression for the IR. Legacy Go template Code text (#386) is
 * kept as its literal text so an old project still loads; the slot is recorded
 * as an escape hatch and the generators refuse to run it.
 */
function blockToExpression(block: Parameters<typeof serializeBlockExpression>[0]): string | null {
  try {
    return serializeBlockExpression(block);
  } catch (err) {
    if (block?.type === "text_code" && err instanceof Error && err.message === GO_TEMPLATE_CODE_TEXT_UNSUPPORTED) {
      return JSON.stringify(String(block.getFieldValue("TEXT") ?? ""));
    }
    throw err;
  }
}

export function functionsFromWorkspace(workspace: Workspace): MappingFunction[] {
  const out: MappingFunction[] = [];
  for (const block of workspace.getTopBlocks(false)) {
    if (block.type !== "procedures_defreturn" && block.type !== "procedures_defnoreturn") {
      continue;
    }
    const name = String(block.getFieldValue("NAME") || "").trim();
    if (!name) continue;
    const params = liveProcedureParams(block);
    const stack = functionStatements(block.getInputTargetBlock("STACK"));
    const statements = stack.length ? { stack } : {};
    if (block.type === "procedures_defnoreturn") {
      out.push({ name, kind: "statement", params, ...statements });
      continue;
    }
    const bodyBlock = block.getInputTargetBlock("RETURN") ??
      block.getInputTargetBlock("VALUE");
    const expression = blockToExpression(bodyBlock);
    if (bodyBlock && expression === null) throw new Error(`Unsupported Function return expression: ${bodyBlock.type}`);
    const body = expression ?? (stack.length ? "null" : undefined);
    out.push({ name, kind: "return", params, ...statements, ...(body ? { body } : {}) });
  }
  return out;
}

function liveProcedureParams(block: Block): string[] {
  const save = (block as { saveExtraState?: () => unknown }).saveExtraState?.();
  if (save && typeof save === "object") {
    return procedureParamNames({
      type: block.type,
      extraState: save as Record<string, unknown>,
    });
  }
  const vars = (block as { getVars?: () => string[] }).getVars?.();
  if (Array.isArray(vars)) {
    return vars.filter((item) => typeof item === "string" && item.trim());
  }
  return [];
}

function enclosingSlotId(block: Block): string | undefined {
  let current: Block | null = block;
  while (current) {
    if (!LOOP_TYPES.has(current.type)) {
      const slotId = current.getFieldValue("SLOT_ID");
      if (slotId) return slotId;
    }
    current = current.getParent();
  }
  return undefined;
}

function hatchFromExprTree(block: Block | null): MappingSlotHatch | undefined {
  if (!block) return undefined;
  if (block.type === "text_code") {
    const lang = String(block.getFieldValue("LANG") || "") || undefined;
    const text = String(block.getFieldValue("TEXT") || "");
    if (!isTemplateEscapeHatch("text_code", lang, text)) return undefined;
    return { kind: "text_code", lang };
  }
  if (block.type === "text_handlebars") {
    const script = block.getInputTargetBlock("SCRIPT");
    const text = script ? String(script.getFieldValue("TEXT") || "") : "";
    if (!isTemplateEscapeHatch("text_handlebars", undefined, text)) return undefined;
    return { kind: "text_handlebars" };
  }
  for (const input of block.inputList) {
    const child = block.getInputTargetBlock(input.name);
    const found = hatchFromExprTree(child);
    if (found) return found;
  }
  return undefined;
}

function sheetNamesFromWorkspace(workspace: Workspace): string[] {
  const names = new Set<string>();
  const accessors = new Set<string>([...SHEET_ACCESSOR_TYPES, DECISION_TABLE_BLOCK]);
  for (const block of workspace.getAllBlocks(false)) {
    if (!accessors.has(block.type)) continue;
    const name = String(block.getFieldValue("NAME") || "").trim();
    if (name) names.add(name);
  }
  return [...names];
}

function instanceEncodingsFromWorkspace(workspace: Workspace): InstanceEncoding[] {
  const encodings: InstanceEncoding[] = [];
  walkProductStack(workspace, (block) => {
    if (block.type !== "composition") return;
    encodings.push(parseInstanceEncoding(block.getFieldValue(INSTANCE_ENCODING_FIELD)));
  });
  if (encodings.length) return encodings;
  for (const block of workspace.getAllBlocks(false)) {
    if (block.type !== "composition") continue;
    encodings.push(parseInstanceEncoding(block.getFieldValue(INSTANCE_ENCODING_FIELD)));
  }
  return encodings;
}
