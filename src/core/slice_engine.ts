/**
 * Canonical Blockly JSON indexing, adaptive slicing (3B), and lossless
 * extract/graft (Invariant A) for large openEHR templates.
 *
 * Pure TypeScript with zero DOM dependencies: operates directly on Blockly
 * serialization JSON (`ProjectBundle.mapping.blocklyState`).
 */

import { termSetById } from "./openehr_term_catalog.ts";

export const SLICE_NODE_THRESHOLD = 70;
export const TREEMAP_AUTO_THRESHOLD = 400;

export type TileStatus =
  | "unmapped"
  | "mandatory-missing"
  | "ai-draft"
  | "mapped"
  | "validation-error"
  | "unscaffolded-optional";

export interface BlocklyBlockJson {
  type: string;
  id?: string;
  x?: number;
  y?: number;
  collapsed?: boolean;
  inline?: boolean;
  data?: string;
  extraState?: Record<string, unknown>;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlocklyBlockJson; shadow?: BlocklyBlockJson }>;
  next?: { block?: BlocklyBlockJson; shadow?: BlocklyBlockJson };
  [key: string]: unknown;
}

export interface BlocklyVariableJson {
  name: string;
  id: string;
  type?: string;
}

export interface BlocklyWorkspaceJson {
  blocks?: {
    languageVersion?: number;
    blocks?: BlocklyBlockJson[];
  };
  variables?: BlocklyVariableJson[];
  [key: string]: unknown;
}

export type JsonBlockPathStep =
  | { kind: "top"; index: number }
  | { kind: "input"; inputName: string; slot: "block" | "shadow" }
  | { kind: "next"; slot: "block" | "shadow" };

export interface StatusCounts {
  totalLeaves: number;
  mappedLeaves: number;
  mandatoryMissingLeaves: number;
  aiDraftLeaves: number;
  unmappedLeaves: number;
  validationErrorLeaves: number;
}

export type LogicKind = "formula" | "table" | "function" | "var";

export type HelperKind = "function" | "defaults";

export interface IndexedHelperNode {
  id: string;
  kind: HelperKind;
  name: string;
  blockType: string;
  params?: string[];
  hasReturn?: boolean;
  subtreeBlockCount: number;
}

export interface IndexedBlockNode {
  id: string;
  type: string;
  rmType: string;
  label: string;
  slotId: string;
  archetypeNodeId: string;
  mandatory: boolean;
  valueRmType: string;
  /** Original template datatype on ELEMENT (`VALUE_RM_TYPE`), e.g. `DV_TEXT` even when specialized to `DV_CODED_TEXT`. */
  templateValueRmType?: string;
  parentId: string | null;
  parentInput: string | null;
  children: string[];
  /** Total Blockly blocks inside this node's subtree (excluding its outer `.next` siblings). */
  subtreeBlockCount: number;
  status: TileStatus;
  counts: StatusCounts;
  mappingSummary: string;
  logicKind?: LogicKind;
  hasAiDraft: boolean;
  aiConfidence?: number;
  aiNote?: string;
  aiAuthor?: string;
  collapsed: boolean;
  path: JsonBlockPathStep[];
}

export interface DocumentIndex {
  nodes: Map<string, IndexedBlockNode>;
  roots: string[];
  /** Top-level reusable Functions and Default Context Map blocks outside the primary target tree. */
  helpers: IndexedHelperNode[];
  totalBlocks: number;
  compositionId: string | null;
  /** Primary root for Treemap / Scoped Blockly (COMPOSITION, schema instanceRoot, or first root). */
  primaryRootId: string | null;
}

export const SYNTHETIC_FIELD_SEP = "::";

/**
 * Parse a synthetic inlined schema-field id (`${parentBlockId}::${inputName}`).
 *
 * Blockly's random block ids may themselves contain `::` (its id alphabet
 * includes `:`), so a bare `::` test misclassifies real blocks as synthetic.
 * Input names never contain `:`, so split on the *last* separator, and when the
 * workspace JSON is available, treat any id that names a real block as non-synthetic.
 */
export function parseSyntheticFieldId(
  id: string,
  docJson?: BlocklyWorkspaceJson | null,
): { parentId: string; inputName: string } | null {
  const sep = id.lastIndexOf(SYNTHETIC_FIELD_SEP);
  if (sep <= 0 || sep + SYNTHETIC_FIELD_SEP.length >= id.length) return null;
  if (docJson && findBlockPathById(docJson, id)) return null;
  return {
    parentId: id.slice(0, sep),
    inputName: id.slice(sep + SYNTHETIC_FIELD_SEP.length),
  };
}

export const LEAF_NODE_TYPES = new Set([
  "element",
  "rm_attribute",
  "schema_field",
  "target_value",
  "json_value",
  "json_boolean",
  "json_null",
  "xml_attribute",
  "xml_text",
]);

export function isLeafNodeType(type: string): boolean {
  return LEAF_NODE_TYPES.has(type);
}

export interface SliceHandle {
  targetBlockId: string;
  path: JsonBlockPathStep[];
  severedNext?: { block?: BlocklyBlockJson; shadow?: BlocklyBlockJson };
  originalCoords: { x?: number; y?: number };
  autoCollapsedIds: string[];
}

export interface ExtractSliceOptions {
  /** Auto-collapse unmapped optional CLUSTER blocks inside the slice (4B). */
  collapseUnmappedOptionalClusters?: boolean;
}

export interface ExtractedSlice {
  sliceJson: BlocklyWorkspaceJson;
  handle: SliceHandle;
}

const ENTRY_RM_TYPES = new Set([
  "OBSERVATION",
  "EVALUATION",
  "INSTRUCTION",
  "ACTION",
  "ADMIN_ENTRY",
  "ENTRY",
  "EVENT_CONTEXT",
]);

const STRUCTURAL_CONTAINER_TYPES = new Set([
  "composition",
  "section",
  "observation",
  "evaluation",
  "instruction",
  "action",
  "admin_entry",
  "entry",
  "event_context",
  "history",
  "point_event",
  "interval_event",
  "event",
  "item_tree",
  "item_list",
  "item_single",
  "item_table",
  "cluster",
  "activity",
  "ism_transition",
  "careflow_step",
  "include_when",
  "for_each_list",
]);

const GENERIC_VALUE_LEAF_TYPES = new Set([
  "target_value",
  "json_value",
  "json_boolean",
  "json_null",
  "xml_attribute",
]);

function isSchemaContainerBlock(block: BlocklyBlockJson): boolean {
  const t = block.type;
  return (
    t === "target_structure" ||
    t.startsWith("schema_") ||
    t === "json_object" ||
    t === "json_array" ||
    t === "xml_element" ||
    t === "xml_document"
  );
}

function isGenericValueLeafBlock(block: BlocklyBlockJson): boolean {
  return GENERIC_VALUE_LEAF_TYPES.has(block.type);
}

const SOURCE_QUERY_TYPES = new Set([
  "source_query",
  "source_query_number",
  "source_query_boolean",
  "source_query_node",
]);

const PLACEHOLDER_PATHS = new Set(["", "/path"]);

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

function addCounts(target: StatusCounts, source: StatusCounts): void {
  target.totalLeaves += source.totalLeaves;
  target.mappedLeaves += source.mappedLeaves;
  target.mandatoryMissingLeaves += source.mandatoryMissingLeaves;
  target.aiDraftLeaves += source.aiDraftLeaves;
  target.unmappedLeaves += source.unmappedLeaves;
  target.validationErrorLeaves += source.validationErrorLeaves;
}

function readAiReviewFromJson(
  block: BlocklyBlockJson,
): { active: boolean; confidence?: number; note?: string } {
  if (!block.data || typeof block.data !== "string") return { active: false };
  try {
    const parsed = JSON.parse(block.data);
    if (!parsed || typeof parsed !== "object") return { active: false };
    const review = (parsed as Record<string, unknown>).aiReview;
    if (!review || typeof review !== "object") return { active: false };
    const r = review as Record<string, unknown>;
    if (r.outcome === "reviewed" || r.outcome === "edited") {
      return { active: false };
    }
    const confidence = typeof r.confidence === "number" ? r.confidence : undefined;
    const note = typeof r.note === "string" && r.note.trim() ? r.note.trim() : undefined;
    if (confidence === undefined && !note) return { active: false };
    return { active: true, confidence, note };
  } catch {
    return { active: false };
  }
}

function readAiAuthorFromJson(block: BlocklyBlockJson): string | undefined {
  if (!block.data || typeof block.data !== "string") return undefined;
  try {
    const parsed = JSON.parse(block.data);
    if (!parsed || typeof parsed !== "object") return undefined;
    const author = (parsed as Record<string, unknown>).aiAuthor;
    if (!author || typeof author !== "object") return undefined;
    const by = (author as Record<string, unknown>).by;
    return typeof by === "string" && by.trim() ? by.trim() : undefined;
  } catch {
    return undefined;
  }
}

function hasAnyAiReviewMarker(block: BlocklyBlockJson | undefined): boolean {
  if (!block) return false;
  if (block.data && typeof block.data === "string" && block.data.includes("aiReview")) {
    try {
      const parsed = JSON.parse(block.data);
      if (parsed && typeof parsed === "object" && (parsed as Record<string, unknown>).aiReview) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  if (block.inputs) {
    for (const inp of Object.values(block.inputs)) {
      if (hasAnyAiReviewMarker(inp.block)) return true;
    }
  }
  return false;
}

/** Count all blocks in `block` including its inputs and `.next` chain. */
export function countBlocksWithNext(block: BlocklyBlockJson | undefined): number {
  if (!block) return 0;
  let count = 1;
  if (block.inputs) {
    for (const input of Object.values(block.inputs)) {
      if (input.block) count += countBlocksWithNext(input.block);
      if (input.shadow) count += countBlocksWithNext(input.shadow);
    }
  }
  if (block.next?.block) count += countBlocksWithNext(block.next.block);
  if (block.next?.shadow) count += countBlocksWithNext(block.next.shadow);
  return count;
}

/** Count all blocks inside `block` (its inputs, NOT its outer `.next` siblings). */
export function countSubtreeBlocks(block: BlocklyBlockJson | undefined): number {
  if (!block) return 0;
  let count = 1;
  if (block.inputs) {
    for (const input of Object.values(block.inputs)) {
      if (input.block) count += countBlocksWithNext(input.block);
      if (input.shadow) count += countBlocksWithNext(input.shadow);
    }
  }
  return count;
}

interface LeafAnalysis {
  mapped: boolean;
  summary: string;
  logicKind?: LogicKind;
  hasAiDraft: boolean;
  aiConfidence?: number;
  aiNote?: string;
  aiAuthor?: string;
}

const LOGIC_KIND_PRIORITY: Record<LogicKind, number> = {
  var: 1,
  formula: 2,
  function: 3,
  table: 4,
};

function mergeLogicKind(a?: LogicKind, b?: LogicKind): LogicKind | undefined {
  if (!a) return b;
  if (!b) return a;
  return LOGIC_KIND_PRIORITY[b] > LOGIC_KIND_PRIORITY[a] ? b : a;
}

function clipExpr(text: string, maxLen = 54): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
}

function resolveVarFieldName(
  raw: unknown,
  varNamesById?: ReadonlyMap<string, string>,
  fallback = "item",
): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    return varNamesById?.get(trimmed) ?? trimmed;
  }
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.name === "string" && rec.name.trim()) return rec.name.trim();
    if (typeof rec.id === "string" && rec.id.trim()) {
      return varNamesById?.get(rec.id.trim()) ?? fallback;
    }
  }
  return fallback;
}

const MATH_OP_SYMBOL: Record<string, string> = {
  ADD: "+",
  MINUS: "−",
  MULTIPLY: "*",
  DIVIDE: "/",
  POWER: "^",
};

const COMPARE_OP_SYMBOL: Record<string, string> = {
  EQ: "==",
  NEQ: "!=",
  LT: "<",
  LTE: "<=",
  GT: ">",
  GTE: ">=",
};

/**
 * Format a Blockly JSON expression subtree into a concise, human-readable
 * single-line preview for Treemap tiles and Control-Flow Ribbons.
 */
export function formatBlockExpr(
  block: BlocklyBlockJson | undefined,
  varNamesById?: ReadonlyMap<string, string>,
  depth = 0,
): string {
  if (!block) return "";
  if (depth > 4) return "…";

  const fields = block.fields ?? {};
  const inputs = block.inputs ?? {};
  const t = block.type;
  const sub = (name: string): string => {
    const child = inputs[name]?.block ?? inputs[name]?.shadow;
    return child ? formatBlockExpr(child, varNamesById, depth + 1) : "";
  };

  if (SOURCE_QUERY_TYPES.has(t)) {
    const expr = String(fields.EXPRESSION ?? "").trim();
    return PLACEHOLDER_PATHS.has(expr) ? "" : expr;
  }
  if (t === "text") {
    const text = String(fields.TEXT ?? "");
    const clipped = clipExpr(text, 28);
    return JSON.stringify(clipped);
  }
  if (t === "text_code") {
    return clipExpr(String(fields.TEXT ?? ""), 32);
  }
  if (t === "math_number") {
    const num = fields.NUM;
    return num !== undefined && num !== "" ? String(num) : "";
  }
  if (t === "logic_boolean") {
    return String(fields.BOOL ?? "TRUE").toUpperCase() === "TRUE" ? "true" : "false";
  }
  if (t === "logic_null") {
    return "null";
  }
  if (t === "term_pick") {
    const code = String(fields.CODE ?? fields.VALUE ?? "").trim();
    return code && code !== "__none__" ? code : "";
  }
  if (t === "variables_get") {
    return `$${resolveVarFieldName(fields.VAR, varNamesById, "var")}`;
  }
  if (t === "logic_current_item") {
    return resolveVarFieldName(fields.VAR, varNamesById, "item");
  }
  if (t === "logic_loop_index") {
    return `${resolveVarFieldName(fields.VAR, varNamesById, "item")}.index`;
  }
  if (t === "logic_loop_length") {
    return `${resolveVarFieldName(fields.VAR, varNamesById, "item")}.length`;
  }
  if (t === "maps_get") {
    const mapName = sub("MAP") || String(fields.NAME ?? "defaults").trim();
    const key = sub("KEY").replace(/^"|"$/g, "") || String(fields.KEY ?? "").trim();
    return key ? `${mapName}.${key}` : mapName;
  }
  if (t === "decision_table" || t === "decision_table_eval") {
    const dtName = String(fields.NAME ?? "").trim();
    const dtOut = String(fields.OUTPUT ?? "").trim();
    if (dtName && dtOut) return `${dtName}.${dtOut}`;
    return dtName || "decision_table";
  }
  if (t === "sheet_lookup") {
    const sheet = sub("SHEET").replace(/^"|"$/g, "") || String(fields.NAME ?? "Sheet").trim();
    const col = sub("MATCH_COL").replace(/^"|"$/g, "");
    const val = sub("MATCH_VAL");
    if (col && val) return `lookup(${sheet}, ${col}=${val})`;
    if (val) return `lookup(${sheet}, ${val})`;
    return `lookup(${sheet})`;
  }
  if (t.startsWith("sheet_get_")) {
    const sheet = sub("SHEET").replace(/^"|"$/g, "") || String(fields.NAME ?? "Sheet").trim();
    const arg = sub("A1") || sub("X") || sub("Y");
    return arg ? `${sheet}[${arg}]` : `${sheet}[]`;
  }
  if (t === "procedures_callreturn") {
    const fnName = String(block.extraState?.name ?? fields.NAME ?? "fn").trim() || "fn";
    const args: string[] = [];
    for (let i = 0; i < 4; i++) {
      const a = sub(`ARG${i}`);
      if (a) args.push(a);
      else if (!inputs[`ARG${i}`]) break;
    }
    const extraCount = Object.keys(inputs).filter((k) => /^ARG\d+$/.test(k)).length;
    const suffix = extraCount > args.length ? ", …" : "";
    return `${fnName}(${args.join(", ")}${suffix})`;
  }
  if (t === "math_arithmetic") {
    const sym = MATH_OP_SYMBOL[String(fields.OP ?? "ADD")] ?? "+";
    const a = sub("A") || "?";
    const b = sub("B") || "?";
    return depth > 0 ? `(${a} ${sym} ${b})` : `${a} ${sym} ${b}`;
  }
  if (t === "math_round") {
    const op = String(fields.OP ?? "ROUND").toLowerCase();
    const fn = op === "roundup" ? "ceil" : op === "rounddown" ? "floor" : "round";
    return `${fn}(${sub("NUM") || "?"})`;
  }
  if (t === "math_modulo") {
    return `${sub("DIVIDEND") || "?"} % ${sub("DIVISOR") || "?"}`;
  }
  if (t === "math_constrain") {
    return `clamp(${sub("VALUE") || "?"}, ${sub("LOW") || "?"}, ${sub("HIGH") || "?"})`;
  }
  if (t === "logic_compare") {
    const sym = COMPARE_OP_SYMBOL[String(fields.OP ?? "EQ")] ?? "==";
    return `${sub("A") || "?"} ${sym} ${sub("B") || "?"}`;
  }
  if (t === "logic_operation") {
    const sym = String(fields.OP ?? "AND").toUpperCase() === "OR" ? "||" : "&&";
    return `${sub("A") || "?"} ${sym} ${sub("B") || "?"}`;
  }
  if (t === "logic_negate") {
    return `!${sub("BOOL") || "?"}`;
  }
  if (t === "logic_ternary") {
    return `${sub("IF") || "?"} ? ${sub("THEN") || "?"} : ${sub("ELSE") || "?"}`;
  }
  if (t === "text_join") {
    const parts: string[] = [];
    const keys = Object.keys(inputs)
      .filter((k) => /^ADD\d+$/.test(k))
      .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
    for (const k of keys.slice(0, 3)) {
      const p = sub(k);
      if (p) parts.push(p);
    }
    const more = keys.length > 3 ? ", …" : "";
    return `join(${parts.join(", ")}${more})`;
  }
  if (t === "text_trim") {
    return `trim(${sub("TEXT") || "?"})`;
  }
  if (t === "text_changeCase") {
    const mode = String(fields.CASE ?? "LOWERCASE").toLowerCase();
    const fn = mode.startsWith("upper") ? "upper" : mode.startsWith("title") ? "title" : "lower";
    return `${fn}(${sub("TEXT") || "?"})`;
  }
  if (t === "text_regex_replace") {
    const pat = clipExpr(String(fields.PATTERN ?? ""), 16);
    return `replace(${sub("TEXT") || "?"}, /${pat}/)`;
  }
  if (t === "text_handlebars") {
    const script = sub("SCRIPT");
    return script ? `hbs(${clipExpr(script, 24)})` : "hbs(…)";
  }
  if (t === "lists_create_with") {
    const items: string[] = [];
    const keys = Object.keys(inputs)
      .filter((k) => /^ADD\d+$/.test(k))
      .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
    for (const k of keys.slice(0, 3)) {
      const it = sub(k);
      if (it) items.push(it);
    }
    const more = keys.length > 3 ? ", …" : "";
    return `[${items.join(", ")}${more}]`;
  }
  if (t === "lists_length") {
    return `len(${sub("VALUE") || "?"})`;
  }
  if (t === "lists_getIndex") {
    const list = sub("VALUE") || "?";
    const at = sub("AT") || "0";
    return `${list}[${at}]`;
  }
  if (t === "logic_list_restriction") {
    const op = String(fields.OP ?? "ALL").toLowerCase();
    const list = sub("LIST") || "?";
    return `${op}(${list})`;
  }
  if (t === "maps_entries") {
    return `entries(${sub("MAP") || "?"})`;
  }
  if (t === "maps_create_with") {
    const count = Object.keys(inputs).filter((k) => /^VAL\d+$/.test(k)).length;
    return count > 0 ? `{${count} entries}` : "{}";
  }
  return t;
}

function classifyLogicKind(type: string): LogicKind | undefined {
  if (
    type === "decision_table" ||
    type === "decision_table_eval" ||
    type === "sheet_lookup" ||
    type.startsWith("sheet_get_")
  ) {
    return "table";
  }
  if (type === "procedures_callreturn") {
    return "function";
  }
  if (
    type === "variables_get" ||
    type === "logic_current_item" ||
    type === "logic_loop_index" ||
    type === "logic_loop_length"
  ) {
    return "var";
  }
  if (
    type === "logic_ternary" ||
    type === "logic_compare" ||
    type === "logic_operation" ||
    type === "logic_negate" ||
    type === "logic_list_restriction" ||
    type === "math_arithmetic" ||
    type === "math_round" ||
    type === "math_modulo" ||
    type === "math_constrain" ||
    type === "text_join" ||
    type === "text_trim" ||
    type === "text_changeCase" ||
    type === "text_regex_replace" ||
    type === "text_handlebars" ||
    type === "lists_create_with" ||
    type === "lists_length" ||
    type === "lists_getIndex" ||
    type === "maps_entries"
  ) {
    return "formula";
  }
  return undefined;
}

function analyzeValueSubtree(
  block: BlocklyBlockJson | undefined,
  varNamesById?: ReadonlyMap<string, string>,
): LeafAnalysis {
  if (!block) return { mapped: false, summary: "", hasAiDraft: false };

  const review = readAiReviewFromJson(block);
  let hasAiDraft = review.active;
  let aiConfidence = review.confidence;
  let aiNote = review.note;
  let aiAuthor = readAiAuthorFromJson(block);

  const fields = block.fields ?? {};
  const t = block.type;

  if (SOURCE_QUERY_TYPES.has(t)) {
    const expr = String(fields.EXPRESSION ?? "").trim();
    const mapped = !PLACEHOLDER_PATHS.has(expr);
    return {
      mapped,
      summary: mapped ? expr : "",
      hasAiDraft,
      aiConfidence,
      aiNote,
      aiAuthor,
    };
  }

  if (t === "maps_get") {
    const mapName = String(fields.NAME ?? "defaults").trim();
    const keyBlock = block.inputs?.KEY?.block ?? block.inputs?.KEY?.shadow;
    const keyVal = keyBlock?.fields?.TEXT !== undefined
      ? String(keyBlock.fields.TEXT)
      : String(fields.KEY ?? "");
    const summary = keyVal ? `${mapName}.${keyVal}` : mapName;
    return { mapped: Boolean(keyVal), summary, hasAiDraft, aiConfidence, aiNote, aiAuthor };
  }

  if (t === "term_pick") {
    const code = String(fields.CODE ?? fields.VALUE ?? "").trim();
    const mapped = Boolean(code && code !== "__none__");
    return {
      mapped,
      summary: mapped ? code : "",
      hasAiDraft,
      aiConfidence,
      aiNote,
      aiAuthor,
    };
  }

  if (t === "text" || t === "text_code") {
    const text = String(fields.TEXT ?? "").trim();
    const compact = text.replace(/\s+/g, " ");
    const clipped = compact.length > 44 ? `${compact.slice(0, 41)}…` : compact;
    return {
      mapped: text.length > 0,
      summary: text.length > 0 ? (t === "text_code" ? clipped : JSON.stringify(clipped)) : "",
      hasAiDraft,
      aiConfidence,
      aiNote,
      aiAuthor,
    };
  }

  if (t === "math_number") {
    const num = fields.NUM;
    const mapped = num !== undefined && num !== "";
    return {
      mapped,
      summary: mapped ? String(num) : "",
      hasAiDraft,
      aiConfidence,
      aiNote,
      aiAuthor,
    };
  }

  if (t === "logic_boolean") {
    const boolVal = String(fields.BOOL ?? "TRUE").toLowerCase();
    return { mapped: true, summary: boolVal, hasAiDraft, aiConfidence, aiNote, aiAuthor };
  }

  const directLogicKind = classifyLogicKind(t);
  if (directLogicKind) {
    const summary = clipExpr(formatBlockExpr(block, varNamesById), 54);
    let logicKind: LogicKind | undefined = directLogicKind;
    // Still check descendants for AI review / author markers and stronger logic kinds.
    if (block.inputs) {
      for (const inp of Object.values(block.inputs)) {
        const sub = analyzeValueSubtree(inp.block, varNamesById);
        if (sub.hasAiDraft && !hasAiDraft) {
          hasAiDraft = true;
          aiConfidence = sub.aiConfidence;
          aiNote = sub.aiNote;
        }
        if (sub.aiAuthor && !aiAuthor) aiAuthor = sub.aiAuthor;
        logicKind = mergeLogicKind(logicKind, sub.logicKind);
      }
    }
    return { mapped: true, summary, logicKind, hasAiDraft, aiConfidence, aiNote, aiAuthor };
  }

  // DV_* shell or wrapper: inspect inputs for any mapped child.
  const summaries: string[] = [];
  let anyMapped = false;
  let logicKind: LogicKind | undefined;
  if (block.inputs) {
    for (const [inputName, inp] of Object.entries(block.inputs)) {
      if (!inp.block) continue;
      const sub = analyzeValueSubtree(inp.block, varNamesById);
      if (sub.hasAiDraft && !hasAiDraft) {
        hasAiDraft = true;
        aiConfidence = sub.aiConfidence;
        aiNote = sub.aiNote;
      }
      if (sub.aiAuthor && !aiAuthor) aiAuthor = sub.aiAuthor;
      // Fixed unit/terminology metadata alone does not make an empty DV_* slot mapped.
      if (inputName === "FLD_units" || inputName === "FLD_terminology_id") continue;
      if (sub.mapped) {
        anyMapped = true;
        logicKind = mergeLogicKind(logicKind, sub.logicKind);
        if (sub.summary) {
          summaries.push(
            inputName === "VALUE" || inputName === "ATTR_value" || inputName === "FLD_value"
              ? sub.summary
              : `${inputName.replace(/^(ATTR_|FLD_)/, "")}=${sub.summary}`,
          );
        }
      }
    }
  }
  return {
    mapped: anyMapped,
    summary: summaries.slice(0, 2).join(", "),
    logicKind,
    hasAiDraft,
    aiConfidence,
    aiNote,
    aiAuthor,
  };
}

interface SchemaFieldSpecJson {
  name?: string;
  kind?: string;
  check?: string | string[];
  card?: { min?: number; max?: number | null };
  slotId?: string;
  xmlKind?: string;
  childBlockType?: string;
}

function schemaHasXmlMetadata(block: BlocklyBlockJson): boolean {
  const extra = block.extraState;
  if (!extra || typeof extra !== "object") return false;
  if (Array.isArray(extra.xmlAttributes) && extra.xmlAttributes.length > 0) return true;
  const fields = Array.isArray(extra.fields) ? (extra.fields as SchemaFieldSpecJson[]) : [];
  return fields.some((f) => f?.xmlKind === "element" || f?.xmlKind === "attribute");
}

function deriveRmType(block: BlocklyBlockJson): string {
  const fields = block.fields ?? {};
  const fromField = typeof fields.RM_TYPE === "string" && fields.RM_TYPE.trim()
    ? fields.RM_TYPE.trim().toUpperCase()
    : "";
  if (block.type === "element") return "ELEMENT";
  if (fromField && !fromField.startsWith("DV_")) return fromField;
  if (typeof block.extraState?.rmType === "string" && block.extraState.rmType.trim()) {
    return block.extraState.rmType.trim().toUpperCase();
  }
  if (block.type === "xml_element" || block.type === "xml_document") return "XML_ELEMENT";
  if (block.type === "xml_attribute") return "XML_ATTRIBUTE";
  if (block.type === "json_object") return "JSON_OBJECT";
  if (block.type === "json_array") return "JSON_ARRAY";
  if (isGenericValueLeafBlock(block)) return "SCHEMA_FIELD";
  if (block.type === "target_structure" || block.type.startsWith("schema_")) {
    const targetType = String(fields.TARGET_TYPE ?? "").trim().toLowerCase();
    if (schemaHasXmlMetadata(block)) return "XML_ELEMENT";
    if (targetType === "array") return "JSON_ARRAY";
    if (targetType === "object") return "JSON_OBJECT";
    return "SCHEMA_OBJECT";
  }
  return block.type.toUpperCase();
}

const DISCRIMINATOR_INPUT_KEYS = [
  "TARGET_TermId",
  "TARGET_termId",
  "TARGET_Id",
  "TARGET_id",
  "TARGET_Key",
  "TARGET_key",
  "TARGET_Code",
  "TARGET_code",
];

function schemaDiscriminatorSuffix(block: BlocklyBlockJson): string {
  if (!block.type.startsWith("schema_") || !block.inputs) return "";
  for (const key of DISCRIMINATOR_INPUT_KEYS) {
    const inp = block.inputs[key]?.block;
    if (!inp) continue;
    const analysis = analyzeValueSubtree(inp);
    if (analysis.mapped && analysis.summary) {
      const cleaned = analysis.summary.replace(/^"|"$/g, "").trim();
      if (cleaned && cleaned.length <= 28) return cleaned;
    }
  }
  return "";
}

function deriveLabel(block: BlocklyBlockJson, rmType: string): string {
  const fields = block.fields ?? {};
  const name = typeof fields.NAME === "string" ? fields.NAME.trim() : "";
  if (name) {
    const disc = schemaDiscriminatorSuffix(block);
    if (disc && !name.includes(disc)) return `${name} · ${disc}`;
    return name;
  }
  const arch = typeof fields.ARCHETYPE_NODE_ID === "string" ? fields.ARCHETYPE_NODE_ID.trim() : "";
  if (arch) return arch;
  return rmType.replace(/_/g, " ");
}

function isStructuralNode(block: BlocklyBlockJson): boolean {
  if (block.type === "element") return true;
  if (STRUCTURAL_CONTAINER_TYPES.has(block.type)) return true;
  if (isSchemaContainerBlock(block) || isGenericValueLeafBlock(block)) return true;
  const rm = deriveRmType(block);
  return ENTRY_RM_TYPES.has(rm) || rm === "SECTION" || rm === "CLUSTER" || rm === "COMPOSITION";
}

function normalizeValidationPath(raw: string): string {
  const withoutTemplate = raw.includes("//") ? raw.slice(raw.indexOf("//") + 2) : raw;
  return withoutTemplate
    .replace(/\[([^\]=,\s]+)\]/g, "/$1")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/value(?:\/.*)?$/i, "")
    .toLowerCase();
}

function matchesValidationError(
  node: IndexedBlockNode,
  validationErrorIds?: ReadonlySet<string>,
): boolean {
  if (!validationErrorIds || validationErrorIds.size === 0) return false;
  if (validationErrorIds.has(node.id)) return true;
  if (node.slotId && validationErrorIds.has(node.slotId)) return true;
  const normSlot = node.slotId ? normalizeValidationPath(node.slotId) : "";
  if (!normSlot) return false;
  for (const err of validationErrorIds) {
    const normErr = normalizeValidationPath(err);
    if (!normErr) continue;
    if (normErr === normSlot || normErr.endsWith(`/${normSlot}`) || normSlot.endsWith(`/${normErr}`)) {
      return true;
    }
  }
  return false;
}

const RM_ATTRIBUTE_OWNER_TYPES = new Set([
  "composition",
  "event_context",
  "point_event",
  "interval_event",
  "event",
  "history",
]);

const RM_STRUCTURAL_INPUTS = new Set([
  "ATTR_content",
  "ATTR_context",
  "ATTR_other_context",
  "ATTR_data",
  "ATTR_state",
  "ATTR_events",
  "ATTR_summary",
  "ATTR_items",
  "ATTR_activities",
  "ATTR_description",
  "ATTR_protocol",
  "ATTR_ism_transition",
  "DO",
  "BODY",
]);

const RM_ATTR_LABELS: Record<string, string> = {
  ATTR_category: "Category",
  ATTR_composer: "Composer",
  ATTR_language: "Language",
  ATTR_territory: "Territory",
  ATTR_setting: "Setting",
  ATTR_start_time: "Start time",
  ATTR_end_time: "End time",
  ATTR_location: "Location",
  OPT_health_care_facility: "Health care facility",
  OPT_participations: "Participations",
  ATTR_time: "Event time",
  ATTR_origin: "History origin",
  ATTR_width: "Event width",
  ATTR_math_function: "Math function",
  ATTR_period: "Period",
  ATTR_duration: "Duration",
};

function labelForRmAttributeInput(inputName: string): string {
  if (RM_ATTR_LABELS[inputName]) return RM_ATTR_LABELS[inputName];
  const bare = inputName.replace(/^(?:ATTR_|OPT_|FLD_)/, "").replace(/_/g, " ").trim();
  return bare ? bare.charAt(0).toUpperCase() + bare.slice(1) : inputName;
}

function deriveRmAttrSlotId(parentSlotId: string, parentType: string, inputName: string): string {
  const attrName = inputName.replace(/^(?:ATTR_|OPT_|FLD_)/, "");
  if (parentSlotId) {
    const trimmed = parentSlotId.replace(/\/+$/, "");
    return `${trimmed}/${attrName}`;
  }
  if (parentType === "event_context") return `/context/${attrName}`;
  return `/${attrName}`;
}

function applyLeafAnalysisToNode(
  node: IndexedBlockNode,
  analysis: LeafAnalysis,
  ownerReview: { active: boolean; confidence?: number; note?: string },
  validationErrorIds?: ReadonlySet<string>,
  ownerAiAuthor?: string,
): void {
  const hasAiDraft = analysis.hasAiDraft || ownerReview.active;
  const hasError = matchesValidationError(node, validationErrorIds);

  node.mappingSummary = analysis.summary;
  node.logicKind = analysis.logicKind;
  node.hasAiDraft = hasAiDraft;
  node.aiConfidence = analysis.aiConfidence ?? ownerReview.confidence;
  node.aiNote = analysis.aiNote ?? ownerReview.note;
  node.aiAuthor = analysis.aiAuthor ?? ownerAiAuthor;

  if (hasError) {
    node.status = "validation-error";
    node.counts = {
      totalLeaves: 1,
      mappedLeaves: analysis.mapped ? 1 : 0,
      mandatoryMissingLeaves: !analysis.mapped && node.mandatory ? 1 : 0,
      aiDraftLeaves: hasAiDraft ? 1 : 0,
      unmappedLeaves: analysis.mapped ? 0 : 1,
      validationErrorLeaves: 1,
    };
  } else if (hasAiDraft) {
    node.status = "ai-draft";
    node.counts = {
      totalLeaves: 1,
      mappedLeaves: 0,
      mandatoryMissingLeaves: 0,
      aiDraftLeaves: 1,
      unmappedLeaves: 0,
      validationErrorLeaves: 0,
    };
  } else if (analysis.mapped) {
    node.status = "mapped";
    node.counts = {
      totalLeaves: 1,
      mappedLeaves: 1,
      mandatoryMissingLeaves: 0,
      aiDraftLeaves: 0,
      unmappedLeaves: 0,
      validationErrorLeaves: 0,
    };
  } else if (node.mandatory) {
    node.status = "mandatory-missing";
    node.counts = {
      totalLeaves: 1,
      mappedLeaves: 0,
      mandatoryMissingLeaves: 1,
      aiDraftLeaves: 0,
      unmappedLeaves: 1,
      validationErrorLeaves: 0,
    };
  } else {
    node.status = "unmapped";
    node.counts = {
      totalLeaves: 1,
      mappedLeaves: 0,
      mandatoryMissingLeaves: 0,
      aiDraftLeaves: 0,
      unmappedLeaves: 1,
      validationErrorLeaves: 0,
    };
  }
}

function collectSchemaFieldEntries(
  block: BlocklyBlockJson,
): Array<{
  inputName: string;
  name: string;
  mandatory: boolean;
  slotId: string;
  valueRmType: string;
  xmlKind?: string;
  isContainerSlot: boolean;
}> {
  const entries: Array<{
    inputName: string;
    name: string;
    mandatory: boolean;
    slotId: string;
    valueRmType: string;
    xmlKind?: string;
    isContainerSlot: boolean;
  }> = [];
  const seenInputs = new Set<string>();
  const extra = block.extraState ?? {};
  const inputs = block.inputs ?? {};

  const pushSpec = (spec: SchemaFieldSpecJson, isOptional: boolean) => {
    const fieldName = typeof spec?.name === "string" ? spec.name.trim() : "";
    if (!fieldName) return;
    const preferredInput = isOptional ? `SCHEMA_OPT_${fieldName}` : `TARGET_${fieldName}`;
    const altInput = isOptional ? `TARGET_${fieldName}` : `SCHEMA_OPT_${fieldName}`;
    const inputName = inputs[preferredInput]
      ? preferredInput
      : (inputs[altInput] ? altInput : preferredInput);
    if (seenInputs.has(inputName)) return;
    seenInputs.add(inputName);
    const connected = inputs[inputName]?.block;
    const isContainerSlot = Boolean(
      spec.childBlockType ||
        spec.kind === "statement" ||
        (connected && isStructuralNode(connected)),
    );
    const checkVal = Array.isArray(spec.check) ? spec.check[0] : spec.check;
    entries.push({
      inputName,
      name: fieldName,
      mandatory: !isOptional && Boolean(spec.card && (spec.card.min ?? 0) >= 1),
      slotId: typeof spec.slotId === "string" ? spec.slotId : "",
      valueRmType: typeof checkVal === "string" && checkVal ? checkVal : "String",
      xmlKind: spec.xmlKind,
      isContainerSlot,
    });
  };

  if (Array.isArray(extra.fields)) {
    for (const spec of extra.fields as SchemaFieldSpecJson[]) {
      pushSpec(spec, false);
    }
  }
  const activeExtras = new Set(
    Array.isArray(extra.extras) ? (extra.extras as unknown[]).map((v) => String(v)) : [],
  );
  if (Array.isArray(extra.optionalFields)) {
    for (const spec of extra.optionalFields as SchemaFieldSpecJson[]) {
      if (spec?.name && activeExtras.has(spec.name)) {
        pushSpec(spec, true);
      }
    }
  }

  // Defensive fallback for any TARGET_* / SCHEMA_OPT_* input not listed in extraState.
  for (const [inputName, inp] of Object.entries(inputs)) {
    if (seenInputs.has(inputName)) continue;
    if (!inputName.startsWith("TARGET_") && !inputName.startsWith("SCHEMA_OPT_")) continue;
    seenInputs.add(inputName);
    const connected = inp?.block;
    const isContainerSlot = Boolean(connected && isStructuralNode(connected));
    const name = inputName.replace(/^(?:TARGET_|SCHEMA_OPT_)/, "");
    entries.push({
      inputName,
      name,
      mandatory: false,
      slotId: "",
      valueRmType: "String",
      isContainerSlot,
    });
  }

  return entries;
}

/**
 * Build a fast structural index over canonical Blockly workspace JSON.
 *
 * Indexes openEHR structural nodes (`COMPOSITION`, `SECTION`, `ENTRY`
 * subclasses, `CLUSTER`, `ELEMENT`, `EVENT_CONTEXT`, `HISTORY`, `EVENT`,
 * `ITEM_TREE`, `include_when`, `for_each_list`) as well as JSON Schema and
 * XML Schema container/leaf blocks (`schema_*`, `target_structure`,
 * `json_*`, `xml_*`, `target_value`) with O(N) single-pass traversal.
 */
export function indexDocument(
  docJson: BlocklyWorkspaceJson | null | undefined,
  validationErrorIds?: ReadonlySet<string>,
): DocumentIndex {
  const nodes = new Map<string, IndexedBlockNode>();
  const roots: string[] = [];
  const helpers: IndexedHelperNode[] = [];
  let compositionId: string | null = null;
  let instanceRootId: string | null = null;
  let totalBlocks = 0;
  let syntheticCounter = 0;

  const varNamesById = new Map<string, string>();
  for (const v of docJson?.variables ?? []) {
    if (v && typeof v.id === "string" && typeof v.name === "string" && v.name.trim()) {
      varNamesById.set(v.id, v.name.trim());
    }
  }

  const topBlocks = docJson?.blocks?.blocks ?? [];

  function walkBlock(
    block: BlocklyBlockJson,
    path: JsonBlockPathStep[],
    parentId: string | null,
    parentInput: string | null,
  ): void {
    const id = block.id || `__anon_${++syntheticCounter}`;
    const structural = isStructuralNode(block);

    let activeParentId = parentId;
    let handledPrimitiveInputs: Set<string> | null = null;
    let isLeafBlock = false;
    let deferredCompositionAttrs: IndexedBlockNode[] | null = null;

    if (structural) {
      const rmType = deriveRmType(block);
      const fields = block.fields ?? {};
      const slotId = String(fields.ELEMENT_SLOT_ID ?? fields.SLOT_ID ?? "");
      const archetypeNodeId = String(fields.ARCHETYPE_NODE_ID ?? "");
      const mandatory = String(fields.MANDATORY ?? "") === "1";
      const templateValueRmType = String(fields.VALUE_RM_TYPE ?? "");
      const connectedValueShell = block.type === "element" ? block.inputs?.VALUE?.block : undefined;
      const actualShellRmType = connectedValueShell?.type?.startsWith("dv_")
        ? String(
          connectedValueShell.fields?.RM_TYPE ??
            connectedValueShell.type.toUpperCase(),
        )
        : "";
      const valueRmType = actualShellRmType || templateValueRmType;
      let label = deriveLabel(block, rmType);
      let controlSummary = "";
      if (block.type === "for_each_list") {
        const itemVar = resolveVarFieldName(fields.VAR, varNamesById, "item");
        const listExpr = formatBlockExpr(
          block.inputs?.LIST?.block ?? block.inputs?.LIST?.shadow,
          varNamesById,
        );
        label = listExpr ? `for each ${itemVar} in ${clipExpr(listExpr, 44)}` : `for each ${itemVar}`;
        controlSummary = listExpr ? `for each ${itemVar} in ${listExpr}` : label;
        handledPrimitiveInputs = new Set(["LIST"]);
      } else if (block.type === "include_when") {
        const condExpr = formatBlockExpr(
          block.inputs?.WHEN?.block ?? block.inputs?.WHEN?.shadow,
          varNamesById,
        );
        label = condExpr ? `when ${clipExpr(condExpr, 48)}` : "when …";
        controlSummary = condExpr ? `when ${condExpr}` : label;
        handledPrimitiveInputs = new Set(["WHEN"]);
      }
      const subtreeBlockCount = countSubtreeBlocks(block);
      const ownerAiAuthor = readAiAuthorFromJson(block);

      const node: IndexedBlockNode = {
        id,
        type: block.type,
        rmType,
        label,
        slotId,
        archetypeNodeId,
        mandatory,
        valueRmType,
        ...(templateValueRmType ? { templateValueRmType } : {}),
        parentId,
        parentInput,
        children: [],
        subtreeBlockCount,
        status: "unmapped",
        counts: emptyCounts(),
        mappingSummary: controlSummary,
        hasAiDraft: false,
        aiAuthor: ownerAiAuthor,
        collapsed: Boolean(block.collapsed),
        path: [...path],
      };

      if (rmType === "COMPOSITION" && !compositionId) {
        compositionId = id;
      }
      if (
        !instanceRootId &&
        parentId === null &&
        (block.extraState?.instanceRoot === true || isSchemaContainerBlock(block))
      ) {
        instanceRootId = id;
      }

      if (block.type === "element") {
        isLeafBlock = true;
        let analysis = analyzeValueSubtree(block.inputs?.VALUE?.block, varNamesById);
        if (!analysis.mapped && block.inputs?.OPT_null_flavour?.block) {
          const nfSub = analyzeValueSubtree(block.inputs.OPT_null_flavour.block, varNamesById);
          if (nfSub.mapped) {
            const nfCode = nfSub.summary.trim();
            const rubric = termSetById("openehr:null_flavours")?.codes.find((c) => c.code === nfCode)?.rubric;
            const nfLabel = rubric ? `∅ ${rubric} (${nfCode})` : `∅ ${nfCode}`;
            const nrSub = block.inputs?.OPT_null_reason?.block
              ? analyzeValueSubtree(block.inputs.OPT_null_reason.block, varNamesById)
              : null;
            const reasonText = nrSub?.mapped && nrSub.summary
              ? nrSub.summary.replace(/^"|"$/g, "")
              : "";
            analysis = {
              ...nfSub,
              summary: reasonText ? `${nfLabel} — ${reasonText}` : nfLabel,
            };
          }
        }
        applyLeafAnalysisToNode(
          node,
          analysis,
          readAiReviewFromJson(block),
          validationErrorIds,
          ownerAiAuthor,
        );
      } else if (isGenericValueLeafBlock(block)) {
        isLeafBlock = true;
        const analysis: LeafAnalysis = block.type === "json_null"
          ? { mapped: true, summary: "null", hasAiDraft: false }
          : analyzeValueSubtree(block.inputs?.VALUE?.block, varNamesById);
        applyLeafAnalysisToNode(
          node,
          analysis,
          readAiReviewFromJson(block),
          validationErrorIds,
          ownerAiAuthor,
        );
      }

      nodes.set(id, node);
      if (parentId && nodes.has(parentId)) {
        nodes.get(parentId)!.children.push(id);
      } else {
        roots.push(id);
      }
      activeParentId = id;

      // Surface non-ELEMENT RM attributes (e.g. COMPOSITION.category/composer,
      // EVENT_CONTEXT.setting/start_time/health_care_facility, POINT_EVENT.time,
      // HISTORY.origin) whenever they carry an AI review (active or reviewed),
      // AI author mark, or live output validation error.
      if (RM_ATTRIBUTE_OWNER_TYPES.has(block.type) && block.inputs) {
        for (const [inputName, inp] of Object.entries(block.inputs)) {
          if (RM_STRUCTURAL_INPUTS.has(inputName)) continue;
          if (!inputName.startsWith("ATTR_") && !inputName.startsWith("OPT_")) continue;
          const connected = inp.block;
          if (!connected || isStructuralNode(connected)) continue;

          const analysis = analyzeValueSubtree(connected, varNamesById);
          const attrSlotId = deriveRmAttrSlotId(slotId, block.type, inputName);
          const attrId = `${id}${SYNTHETIC_FIELD_SEP}${inputName}`;
          const candidateNode: IndexedBlockNode = {
            id: attrId,
            type: "rm_attribute",
            rmType: "RM_ATTRIBUTE",
            label: labelForRmAttributeInput(inputName),
            slotId: attrSlotId,
            archetypeNodeId: "",
            mandatory: false,
            valueRmType: String(connected.fields?.RM_TYPE ?? deriveRmType(connected)),
            parentId: id,
            parentInput: inputName,
            children: [],
            subtreeBlockCount: countBlocksWithNext(connected),
            status: "unmapped",
            counts: emptyCounts(),
            mappingSummary: "",
            hasAiDraft: false,
            collapsed: false,
            path: [...path, { kind: "input", inputName, slot: "block" }],
          };
          const hasValidationErr = matchesValidationError(candidateNode, validationErrorIds);
          const shouldSurface = analysis.hasAiDraft ||
            hasAnyAiReviewMarker(connected) ||
            Boolean(analysis.aiAuthor) ||
            hasValidationErr;
          if (!shouldSurface) continue;

          handledPrimitiveInputs ??= new Set<string>();
          handledPrimitiveInputs.add(inputName);
          applyLeafAnalysisToNode(
            candidateNode,
            analysis,
            { active: false },
            validationErrorIds,
            analysis.aiAuthor,
          );
          nodes.set(attrId, candidateNode);
          if (block.type === "composition") {
            // Append COMPOSITION header attributes after ATTR_content so clinical
            // sections remain children[0].. in template order.
            deferredCompositionAttrs ??= [];
            deferredCompositionAttrs.push(candidateNode);
          } else {
            node.children.push(attrId);
          }
        }
      }

      // For schema_* / target_structure blocks, synthesize leaf nodes for
      // inlined primitive TARGET_* / SCHEMA_OPT_* inputs.
      if (block.type === "target_structure" || block.type.startsWith("schema_")) {
        handledPrimitiveInputs = new Set<string>();
        const ownerReview = readAiReviewFromJson(block);
        for (const entry of collectSchemaFieldEntries(block)) {
          if (entry.isContainerSlot) continue;
          handledPrimitiveInputs.add(entry.inputName);
          const connected = block.inputs?.[entry.inputName]?.block;
          const fieldId = `${id}${SYNTHETIC_FIELD_SEP}${entry.inputName}`;
          const fieldNode: IndexedBlockNode = {
            id: fieldId,
            type: "schema_field",
            rmType: entry.xmlKind === "attribute" ? "XML_ATTRIBUTE" : "SCHEMA_FIELD",
            label: entry.name,
            slotId: entry.slotId,
            archetypeNodeId: "",
            mandatory: entry.mandatory,
            valueRmType: entry.valueRmType,
            parentId: id,
            parentInput: entry.inputName,
            children: [],
            subtreeBlockCount: connected ? countBlocksWithNext(connected) : 0,
            status: "unmapped",
            counts: emptyCounts(),
            mappingSummary: "",
            hasAiDraft: false,
            collapsed: false,
            path: [...path, { kind: "input", inputName: entry.inputName, slot: "block" }],
          };
          const analysis = analyzeValueSubtree(connected, varNamesById);
          applyLeafAnalysisToNode(
            fieldNode,
            analysis,
            ownerReview,
            validationErrorIds,
            ownerAiAuthor,
          );
          nodes.set(fieldId, fieldNode);
          node.children.push(fieldId);
        }
      } else if (block.type === "xml_element" && block.inputs?.VALUE?.block) {
        const hasChildContainers = Boolean(
          block.inputs.TARGET_children?.block || block.inputs.TARGET_attributes?.block,
        );
        if (!hasChildContainers) {
          // Leaf xml_element with inline VALUE expression.
          isLeafBlock = true;
          const analysis = analyzeValueSubtree(block.inputs.VALUE.block, varNamesById);
          applyLeafAnalysisToNode(
            node,
            analysis,
            readAiReviewFromJson(block),
            validationErrorIds,
            ownerAiAuthor,
          );
        } else {
          handledPrimitiveInputs = new Set(["VALUE"]);
          const fieldId = `${id}${SYNTHETIC_FIELD_SEP}VALUE`;
          const fieldNode: IndexedBlockNode = {
            id: fieldId,
            type: "schema_field",
            rmType: "SCHEMA_FIELD",
            label: "#text",
            slotId: slotId ? `${slotId}/#text` : "",
            archetypeNodeId: "",
            mandatory: false,
            valueRmType: "String",
            parentId: id,
            parentInput: "VALUE",
            children: [],
            subtreeBlockCount: countBlocksWithNext(block.inputs.VALUE.block),
            status: "unmapped",
            counts: emptyCounts(),
            mappingSummary: "",
            hasAiDraft: false,
            collapsed: false,
            path: [...path, { kind: "input", inputName: "VALUE", slot: "block" }],
          };
          applyLeafAnalysisToNode(
            fieldNode,
            analyzeValueSubtree(block.inputs.VALUE.block, varNamesById),
            readAiReviewFromJson(block),
            validationErrorIds,
            ownerAiAuthor,
          );
          nodes.set(fieldId, fieldNode);
          node.children.push(fieldId);
        }
      }
    }

    // Recurse into inputs (skip leaf blocks and already-synthesized primitive schema inputs).
    if (block.inputs && !isLeafBlock) {
      for (const [inputName, inp] of Object.entries(block.inputs)) {
        if (handledPrimitiveInputs?.has(inputName)) continue;
        if (inp.block) {
          walkBlock(
            inp.block,
            [...path, { kind: "input", inputName, slot: "block" }],
            activeParentId,
            inputName,
          );
        }
      }
    }

    if (deferredCompositionAttrs && activeParentId && nodes.has(activeParentId)) {
      const parentNode = nodes.get(activeParentId)!;
      for (const attrNode of deferredCompositionAttrs) {
        parentNode.children.push(attrNode.id);
      }
    }

    // Recurse into `.next` sibling chain at the SAME parent level.
    if (block.next?.block) {
      walkBlock(
        block.next.block,
        [...path, { kind: "next", slot: "block" }],
        parentId,
        parentInput,
      );
    }
  }

  for (let i = 0; i < topBlocks.length; i++) {
    const top = topBlocks[i];
    totalBlocks += countBlocksWithNext(top);
    if (top.type === "procedures_defreturn" || top.type === "procedures_defnoreturn") {
      const fnId = top.id || `__helper_${++syntheticCounter}`;
      const fnName = String(top.fields?.NAME ?? "function").trim() || "function";
      const rawParams = Array.isArray(top.extraState?.params) ? top.extraState.params : [];
      const params = rawParams
        .map((p) =>
          typeof p === "string"
            ? p
            : p && typeof p === "object" && typeof (p as Record<string, unknown>).name === "string"
            ? String((p as Record<string, unknown>).name)
            : ""
        )
        .filter(Boolean);
      helpers.push({
        id: fnId,
        kind: "function",
        name: fnName,
        blockType: top.type,
        params,
        hasReturn: top.type === "procedures_defreturn",
        subtreeBlockCount: countSubtreeBlocks(top),
      });
      continue;
    }
    if (top.type === "default_context_map" || top.type === "defaults_map") {
      const defId = top.id || `__helper_${++syntheticCounter}`;
      helpers.push({
        id: defId,
        kind: "defaults",
        name: "Defaults",
        blockType: top.type,
        subtreeBlockCount: countSubtreeBlocks(top),
      });
      continue;
    }
    walkBlock(top, [{ kind: "top", index: i }], null, null);
  }

  const RM_PLUMBING_WRAPPERS = new Set([
    "history",
    "point_event",
    "interval_event",
    "event",
    "item_tree",
    "item_list",
    "item_single",
    "item_table",
    "activity",
  ]);

  function isIndexedLeaf(node: IndexedBlockNode): boolean {
    return isLeafNodeType(node.type) ||
      (node.type === "xml_element" && node.children.length === 0);
  }

  // Pass 1 (bottom-up): compute raw leaf/mapped/AI/error counts so we know which
  // optional containers actually have mapped or AI-draft descendants.
  function rollupRaw(nodeId: string): StatusCounts {
    const node = nodes.get(nodeId)!;
    if (isIndexedLeaf(node)) return node.counts;
    const agg = emptyCounts();
    for (const childId of node.children) {
      addCounts(agg, rollupRaw(childId));
    }
    node.counts = agg;
    return agg;
  }

  // Pass 2 (top-down): propagate whether each container is "active" — either on
  // an unbroken mandatory chain from the root or populated with at least one
  // mapped / AI-draft descendant. Locally-mandatory leaves inside completely
  // unmapped optional subtrees are conditionally mandatory and stay calm `unmapped`.
  function applyActiveBranch(nodeId: string, parentActive: boolean, isRoot: boolean): void {
    const node = nodes.get(nodeId)!;
    if (isIndexedLeaf(node)) {
      if (!parentActive && node.status === "mandatory-missing") {
        node.status = "unmapped";
        node.counts.mandatoryMissingLeaves = 0;
      } else if (!parentActive && node.status === "validation-error") {
        node.counts.mandatoryMissingLeaves = 0;
      }
      return;
    }
    const hasMappedContent = node.counts.mappedLeaves + node.counts.aiDraftLeaves > 0;
    const active = isRoot ||
      hasMappedContent ||
      (parentActive && (node.mandatory || RM_PLUMBING_WRAPPERS.has(node.type)));
    for (const childId of node.children) {
      applyActiveBranch(childId, active, false);
    }
  }

  // Pass 3 (bottom-up): aggregate actionable counts and assign final container status.
  function rollupFinal(nodeId: string): StatusCounts {
    const node = nodes.get(nodeId)!;
    if (isIndexedLeaf(node)) return node.counts;
    const agg = emptyCounts();
    for (const childId of node.children) {
      addCounts(agg, rollupFinal(childId));
    }
    node.counts = agg;
    const hasError = Boolean(
      matchesValidationError(node, validationErrorIds) ||
        agg.validationErrorLeaves > 0,
    );
    if (hasError) {
      node.status = "validation-error";
    } else if (agg.mandatoryMissingLeaves > 0) {
      node.status = "mandatory-missing";
    } else if (agg.aiDraftLeaves > 0) {
      node.status = "ai-draft";
    } else if (agg.mappedLeaves > 0) {
      node.status = "mapped";
    } else {
      node.status = "unmapped";
    }
    node.hasAiDraft = agg.aiDraftLeaves > 0;
    return agg;
  }

  for (const rootId of roots) {
    rollupRaw(rootId);
    applyActiveBranch(rootId, true, true);
    rollupFinal(rootId);
  }

  const primaryRootId = compositionId ?? instanceRootId ?? roots[0] ?? null;
  return { nodes, roots, helpers, totalBlocks, compositionId, primaryRootId };
}

/**
 * Adaptive Scoped Blockly slice selector (Decision 3B):
 *
 * - For openEHR: default to the owning `ENTRY` (`OBSERVATION`, `EVALUATION`,
 *   `INSTRUCTION`, `ACTION`, `ADMIN_ENTRY`, `ENTRY`) or `EVENT_CONTEXT`.
 *   If that `ENTRY` exceeds `threshold` blocks (default 70), scope down to the
 *   containing `CLUSTER` (or structural container) along the path to `nodeId`
 *   that fits within `threshold`.
 * - For control-flow wrappers (`for_each_list`, `include_when`): slice the
 *   wrapper itself so the loop/guard header and body stay editable together.
 * - For JSON/XML Schema: synthetic `schema_field` leaves resolve to their
 *   owning `schema_*` block; oversized containers adaptively descend to the
 *   first structural sub-container within `threshold`.
 */
export function computeAdaptiveSliceTarget(
  index: DocumentIndex,
  nodeId: string,
  threshold = SLICE_NODE_THRESHOLD,
): string {
  // Synthetic inlined schema fields (`parentId::inputName`) belong to their owning block.
  const direct = index.nodes.get(nodeId);
  const resolvedId = direct
    ? (direct.type === "rm_attribute" || direct.type === "schema_field") && direct.parentId
      ? direct.parentId
      : nodeId
    : parseSyntheticFieldId(nodeId)?.parentId ?? nodeId;
  const start = index.nodes.get(resolvedId);
  if (!start) return resolvedId;

  // Directly slice control-flow wrappers so loops/conditions are never cut off.
  if (start.type === "for_each_list" || start.type === "include_when") {
    return start.id;
  }

  // Build ancestor chain from root down to `start`.
  const chain: IndexedBlockNode[] = [];
  let cur: IndexedBlockNode | undefined = start;
  while (cur) {
    chain.unshift(cur);
    cur = cur.parentId ? index.nodes.get(cur.parentId) : undefined;
  }

  // Find owning ENTRY / EVENT_CONTEXT in the ancestor chain.
  const entryIdx = chain.findIndex((n) => ENTRY_RM_TYPES.has(n.rmType));

  if (entryIdx >= 0) {
    const entry = chain[entryIdx];
    if (entry.subtreeBlockCount <= threshold) {
      return entry.id;
    }
    // Entry exceeds threshold: look for a containing CLUSTER on the path from
    // entry down to `start` that fits within `threshold`.
    const clustersOnPath = chain
      .slice(entryIdx + 1)
      .filter((n) => n.rmType === "CLUSTER" || n.type === "cluster");
    const fittingCluster = clustersOnPath.find((c) => c.subtreeBlockCount <= threshold);
    if (fittingCluster) return fittingCluster.id;
    if (clustersOnPath.length > 0) {
      return clustersOnPath[clustersOnPath.length - 1].id;
    }
    // If no CLUSTER is on the path (e.g. user clicked the oversized ENTRY itself),
    // check if any structural sub-container on the path fits.
    const fittingContainer = chain
      .slice(entryIdx + 1)
      .find((n) => !isLeafNodeType(n.type) && n.subtreeBlockCount <= threshold);
    if (fittingContainer) return fittingContainer.id;
    return entry.id;
  }

  // Node is above ENTRY (e.g. SECTION, COMPOSITION) or in a non-openEHR schema tree.
  if (start.subtreeBlockCount <= threshold) {
    return start.id;
  }

  // First prefer a descendant openEHR ENTRY (BFS).
  const queue = [...start.children];
  let firstFittingSchemaContainer: string | null = null;
  while (queue.length > 0) {
    const cid = queue.shift()!;
    const child = index.nodes.get(cid);
    if (!child) continue;
    if (ENTRY_RM_TYPES.has(child.rmType)) {
      return computeAdaptiveSliceTarget(index, child.id, threshold);
    }
    if (
      !firstFittingSchemaContainer &&
      !isLeafNodeType(child.type) &&
      child.type !== "include_when" &&
      child.type !== "for_each_list" &&
      child.subtreeBlockCount <= threshold
    ) {
      firstFittingSchemaContainer = child.id;
    }
    queue.push(...child.children);
  }

  return firstFittingSchemaContainer ?? start.id;
}

/** Locate a block and its exact path inside `docJson` by `targetBlockId`. */
export function findBlockPathById(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): { block: BlocklyBlockJson; path: JsonBlockPathStep[] } | null {
  const topBlocks = docJson.blocks?.blocks ?? [];

  function search(
    block: BlocklyBlockJson | undefined,
    path: JsonBlockPathStep[],
  ): { block: BlocklyBlockJson; path: JsonBlockPathStep[] } | null {
    if (!block) return null;
    if (block.id === targetBlockId) return { block, path };
    if (block.inputs) {
      for (const [inputName, inp] of Object.entries(block.inputs)) {
        if (inp.block) {
          const hit = search(inp.block, [...path, { kind: "input", inputName, slot: "block" }]);
          if (hit) return hit;
        }
        if (inp.shadow) {
          const hit = search(inp.shadow, [...path, { kind: "input", inputName, slot: "shadow" }]);
          if (hit) return hit;
        }
      }
    }
    if (block.next?.block) {
      const hit = search(block.next.block, [...path, { kind: "next", slot: "block" }]);
      if (hit) return hit;
    }
    if (block.next?.shadow) {
      const hit = search(block.next.shadow, [...path, { kind: "next", slot: "shadow" }]);
      if (hit) return hit;
    }
    return null;
  }

  for (let i = 0; i < topBlocks.length; i++) {
    const hit = search(topBlocks[i], [{ kind: "top", index: i }]);
    if (hit) return hit;
  }
  return null;
}

function hasMappedDescendant(block: BlocklyBlockJson): boolean {
  if (block.type === "element") {
    return analyzeValueSubtree(block.inputs?.VALUE?.block).mapped;
  }
  if (block.inputs) {
    for (const inp of Object.values(block.inputs)) {
      let cur = inp.block;
      while (cur) {
        if (hasMappedDescendant(cur)) return true;
        cur = cur.next?.block;
      }
    }
  }
  return false;
}

function applyAutoCollapseUnmappedOptionalClusters(
  root: BlocklyBlockJson,
  autoCollapsedIds: string[],
): void {
  function walk(block: BlocklyBlockJson, isRoot: boolean): void {
    if (!isRoot && (block.type === "cluster" || deriveRmType(block) === "CLUSTER")) {
      const mandatory = String(block.fields?.MANDATORY ?? "") === "1";
      const explicitlyExpanded = block.collapsed === false;
      if (!mandatory && !explicitlyExpanded && !hasMappedDescendant(block)) {
        if (!block.collapsed && block.id) {
          block.collapsed = true;
          autoCollapsedIds.push(block.id);
        }
      }
    }
    if (block.inputs) {
      for (const inp of Object.values(block.inputs)) {
        let cur = inp.block;
        while (cur) {
          walk(cur, false);
          cur = cur.next?.block;
        }
      }
    }
  }
  walk(root, true);
}

/**
 * Invariant A — Extract a standalone slice workspace JSON rooted at `targetBlockId`.
 *
 * Severs the outer `.next` sibling chain (storing it on `SliceHandle`) and
 * copies top-level `variables` so variable references resolve identically.
 */
export function extractSlice(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  options?: ExtractSliceOptions,
): ExtractedSlice {
  const found = findBlockPathById(docJson, targetBlockId);
  if (!found) {
    throw new Error(`extractSlice: block "${targetBlockId}" not found in canonical Blockly JSON`);
  }

  const clone = structuredClone(found.block);
  const severedNext = clone.next ? structuredClone(clone.next) : undefined;
  delete clone.next;

  const originalCoords: { x?: number; y?: number } = {
    x: clone.x,
    y: clone.y,
  };

  const autoCollapsedIds: string[] = [];
  if (options?.collapseUnmappedOptionalClusters) {
    applyAutoCollapseUnmappedOptionalClusters(clone, autoCollapsedIds);
  }

  clone.x = 20;
  clone.y = 20;

  const sliceJson: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: docJson.blocks?.languageVersion ?? 0,
      blocks: [clone],
    },
    ...(docJson.variables ? { variables: structuredClone(docJson.variables) } : {}),
  };

  return {
    sliceJson,
    handle: {
      targetBlockId,
      path: found.path,
      ...(severedNext ? { severedNext } : {}),
      originalCoords,
      autoCollapsedIds,
    },
  };
}

function setBlockAtPath(
  docJson: BlocklyWorkspaceJson,
  path: JsonBlockPathStep[],
  replacement: BlocklyBlockJson,
): void {
  if (path.length === 0 || path[0].kind !== "top") {
    throw new Error("graftSlice: invalid block path (must start with top-level index)");
  }
  const topBlocks = docJson.blocks?.blocks;
  if (!topBlocks || path[0].index < 0 || path[0].index >= topBlocks.length) {
    throw new Error(`graftSlice: top-level block index ${path[0].index} out of bounds`);
  }
  if (path.length === 1) {
    topBlocks[path[0].index] = replacement;
    return;
  }

  let cur: BlocklyBlockJson = topBlocks[path[0].index];
  for (let i = 1; i < path.length - 1; i++) {
    const step = path[i];
    if (step.kind === "input") {
      const next = cur.inputs?.[step.inputName]?.[step.slot];
      if (!next) throw new Error(`graftSlice: broken input path at ${step.inputName}`);
      cur = next;
    } else if (step.kind === "next") {
      const next = cur.next?.[step.slot];
      if (!next) throw new Error("graftSlice: broken next path");
      cur = next;
    } else {
      throw new Error("graftSlice: unexpected top step inside path");
    }
  }

  const last = path[path.length - 1];
  if (last.kind === "input") {
    if (!cur.inputs) cur.inputs = {};
    if (!cur.inputs[last.inputName]) cur.inputs[last.inputName] = {};
    cur.inputs[last.inputName][last.slot] = replacement;
  } else if (last.kind === "next") {
    if (!cur.next) cur.next = {};
    cur.next[last.slot] = replacement;
  } else {
    throw new Error("graftSlice: unexpected top step at end of path");
  }
}

function mergeVariables(
  canonicalVars: BlocklyVariableJson[] | undefined,
  sliceVars: BlocklyVariableJson[] | undefined,
): BlocklyVariableJson[] | undefined {
  if (!canonicalVars && !sliceVars) return undefined;
  const byId = new Map<string, BlocklyVariableJson>();
  for (const v of canonicalVars ?? []) {
    byId.set(v.id, structuredClone(v));
  }
  for (const v of sliceVars ?? []) {
    const existing = byId.get(v.id);
    if (existing) {
      // Preserve ID, apply explicit renames/type updates.
      existing.name = v.name;
      if (v.type !== undefined) existing.type = v.type;
    } else {
      byId.set(v.id, structuredClone(v));
    }
  }
  return Array.from(byId.values());
}

/**
 * Invariant A — Losslessly graft an edited slice workspace JSON back into an
 * immutable copy of canonical `docJson`.
 *
 * - Re-attaches the preserved outer `.next` chain to the tail of the edited root.
 * - Restores original coordinate presence (no spurious `x`/`y` on nested blocks).
 * - Unions/reconciles top-level `variables` without deleting variables used by
 *   other slices.
 */
export function graftSlice(
  docJson: BlocklyWorkspaceJson,
  handle: SliceHandle,
  editedSliceJson: BlocklyWorkspaceJson,
): BlocklyWorkspaceJson {
  const nextDoc = structuredClone(docJson);
  const sliceTops = editedSliceJson.blocks?.blocks ?? [];
  const rawRoot =
    sliceTops.find((b) => b.id === handle.targetBlockId) ?? sliceTops[0];
  if (!rawRoot) {
    throw new Error("graftSlice: edited slice JSON contains no root block");
  }

  const editedRoot = structuredClone(rawRoot);

  // Restore original coordinate presence so nested blocks don't acquire stray x/y.
  if (handle.originalCoords.x === undefined) delete editedRoot.x;
  else editedRoot.x = handle.originalCoords.x;
  if (handle.originalCoords.y === undefined) delete editedRoot.y;
  else editedRoot.y = handle.originalCoords.y;

  // Re-attach severed outer `.next` chain onto the tail of the edited root chain.
  if (handle.severedNext) {
    let tail: BlocklyBlockJson = editedRoot;
    while (tail.next?.block) {
      tail = tail.next.block;
    }
    tail.next = structuredClone(handle.severedNext);
  }

  setBlockAtPath(nextDoc, handle.path, editedRoot);

  const mergedVars = mergeVariables(nextDoc.variables, editedSliceJson.variables);
  if (mergedVars !== undefined) {
    nextDoc.variables = mergedVars;
  }

  return nextDoc;
}
