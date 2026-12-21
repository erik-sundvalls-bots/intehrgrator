/**
 * Shared pure Blockly-JSON patch helpers (Invariant D).
 *
 * Single mutation path shared by D3 Treemap inline popovers (2C) and the
 * bottom Mapping Specification editor. Every function is immutable and emits
 * strictly valid Blockly serialization JSON matching registered block types.
 */
import {
  type BlocklyBlockJson,
  type BlocklyWorkspaceJson,
  findBlockPathById,
  parseSyntheticFieldId,
} from "./slice_engine.ts";
import { TERM_PICK_NONE, termSetById } from "./openehr_term_catalog.ts";

let patchIdSeq = 0;

function nextId(prefix = "p"): string {
  patchIdSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${patchIdSeq.toString(36)}`;
}

export type SimpleExpressionSpec =
  | {
    kind: "scale_offset";
    sourcePath: string;
    multiplier?: number;
    offset?: number;
  }
  | {
    kind: "trim";
    sourcePath: string;
  }
  | {
    kind: "concat";
    parts: Array<
      | { kind: "source"; path: string }
      | { kind: "literal"; text: string }
    >;
  }
  | {
    kind: "fallback";
    sourcePath: string;
    fallbackValue: string;
    returnType?: "string" | "number";
  };

const COMPLEX_BLOCK_TYPES = new Set([
  "procedures_callreturn",
  "procedures_callnoreturn",
  "decision_table",
  "decision_table_eval",
  "sheet_lookup",
  "sheet_get_cell",
  "sheet_get_row",
  "sheet_get_column",
  "logic_list_restriction",
  "lists_create_with",
  "lists_getIndex",
  "lists_set_operation",
  "maps_create_with",
  "text_handlebars",
  "for_each_list",
  "include_when",
]);

function primaryFieldInputForDv(rmDatatype: string): {
  shellType: string;
  inputName: string;
  returnType: "string" | "number" | "boolean";
} {
  const rm = (rmDatatype || "DV_TEXT").toUpperCase();
  if (rm === "DV_QUANTITY") {
    return { shellType: "dv_quantity", inputName: "FLD_magnitude", returnType: "number" };
  }
  if (rm === "DV_COUNT") {
    return { shellType: "dv_count", inputName: "FLD_magnitude", returnType: "number" };
  }
  if (rm === "DV_PROPORTION") {
    return { shellType: "dv_proportion", inputName: "FLD_numerator", returnType: "number" };
  }
  if (rm === "DV_BOOLEAN") {
    return { shellType: "dv_boolean", inputName: "FLD_value", returnType: "boolean" };
  }
  if (rm === "DV_DATE_TIME") {
    return { shellType: "dv_date_time", inputName: "FLD_value", returnType: "string" };
  }
  if (rm === "DV_DATE") {
    return { shellType: "dv_date", inputName: "FLD_value", returnType: "string" };
  }
  if (rm === "DV_TIME") {
    return { shellType: "dv_time", inputName: "FLD_value", returnType: "string" };
  }
  if (rm === "DV_DURATION") {
    return { shellType: "dv_duration", inputName: "FLD_value", returnType: "string" };
  }
  if (rm === "DV_URI" || rm === "DV_EHR_URI") {
    return { shellType: "dv_uri", inputName: "FLD_value", returnType: "string" };
  }
  if (rm === "DV_IDENTIFIER") {
    return { shellType: "dv_identifier", inputName: "FLD_id", returnType: "string" };
  }
  if (rm === "DV_CODED_TEXT") {
    return { shellType: "dv_coded_text", inputName: "FLD_value", returnType: "string" };
  }
  return { shellType: "dv_text", inputName: "FLD_value", returnType: "string" };
}

function sourceQueryBlockJson(
  sourcePath: string,
  returnType: "string" | "number" | "boolean",
): BlocklyBlockJson {
  const type = returnType === "number"
    ? "source_query_number"
    : returnType === "boolean"
    ? "source_query_boolean"
    : "source_query";
  return {
    type,
    id: nextId("sq"),
    fields: type === "source_query"
      ? { EXPRESSION: sourcePath, RETURN_TYPE: returnType }
      : { EXPRESSION: sourcePath },
  };
}

function ensureElementShell(
  element: BlocklyBlockJson,
  rmDatatypeOverride?: string,
): { shell: BlocklyBlockJson; inputName: string; returnType: "string" | "number" | "boolean" } {
  const rm = rmDatatypeOverride || String(element.fields?.VALUE_RM_TYPE ?? "DV_TEXT");
  const spec = primaryFieldInputForDv(rm);
  if (!element.inputs) element.inputs = {};

  const existing = element.inputs.VALUE?.block;
  if (existing && existing.type === spec.shellType) {
    if (!existing.inputs) existing.inputs = {};
    return { shell: existing, inputName: spec.inputName, returnType: spec.returnType };
  }

  // Create fresh valid DV_* shell matching registered RM block definitions.
  const shell: BlocklyBlockJson = {
    type: spec.shellType,
    id: nextId("dv"),
    extraState: { fields: [] },
    fields: {
      NAME: rm.replace(/^DV_/, "").replace(/_/g, " "),
      RM_TYPE: rm,
    },
    inputs: {},
  };
  element.inputs.VALUE = { block: shell };
  return { shell, inputName: spec.inputName, returnType: spec.returnType };
}

function cloneAndFind(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): { doc: BlocklyWorkspaceJson; block: BlocklyBlockJson } {
  const doc = structuredClone(docJson);
  const found = findBlockPathById(doc, targetBlockId);
  if (!found) {
    throw new Error(`json_patch_helpers: block "${targetBlockId}" not found`);
  }
  return { doc, block: found.block };
}

/**
 * Shared single-field update helper (used by both Mapping Spec editor and D3 popovers).
 */
export function setFieldInBlocklyJson(
  docJson: BlocklyWorkspaceJson,
  blockId: string,
  field: string,
  value: string,
): BlocklyWorkspaceJson {
  const { doc, block } = cloneAndFind(docJson, blockId);
  if (!block.fields) block.fields = {};
  block.fields[field] = value;
  return doc;
}

function inferSchemaReturnType(
  block: BlocklyBlockJson,
  inputName: string,
  rmDatatypeOverride?: string,
): "string" | "number" | "boolean" {
  const hint = (rmDatatypeOverride ?? "").trim().toLowerCase();
  if (hint === "number" || hint === "integer" || hint === "dv_quantity" || hint === "dv_count") {
    return "number";
  }
  if (hint === "boolean" || hint === "dv_boolean") return "boolean";
  const fieldName = inputName.replace(/^(?:TARGET_|SCHEMA_OPT_)/, "");
  const lists = [
    ...(Array.isArray(block.extraState?.fields) ? block.extraState!.fields as Array<{ name?: string; check?: string | string[] }> : []),
    ...(Array.isArray(block.extraState?.optionalFields) ? block.extraState!.optionalFields as Array<{ name?: string; check?: string | string[] }> : []),
  ];
  const spec = lists.find((s) => s?.name === fieldName);
  const check = (Array.isArray(spec?.check) ? spec?.check[0] : spec?.check ?? "").toLowerCase();
  if (check === "number") return "number";
  if (check === "boolean") return "boolean";
  return "string";
}

function resolveWritableSlot(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  rmDatatypeOverride?: string,
): {
  doc: BlocklyWorkspaceJson;
  ownerBlock: BlocklyBlockJson;
  shell: BlocklyBlockJson;
  inputName: string;
  returnType: "string" | "number" | "boolean";
} {
  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  if (synth) {
    const { doc, block } = cloneAndFind(docJson, synth.parentId);
    if (!block.inputs) block.inputs = {};
    const connected = block.inputs[synth.inputName]?.block;
    if (connected) {
      if (connected.type === "party_identified") {
        if (!connected.inputs) connected.inputs = {};
        return {
          doc,
          ownerBlock: block,
          shell: connected,
          inputName: connected.inputs.FLD_name ? "FLD_name" : "ATTR_name",
          returnType: "string",
        };
      }
      if (connected.type.startsWith("dv_")) {
        if (!connected.inputs) connected.inputs = {};
        const rm = rmDatatypeOverride || String(connected.fields?.RM_TYPE ?? connected.type.toUpperCase());
        const spec = primaryFieldInputForDv(rm);
        return {
          doc,
          ownerBlock: block,
          shell: connected,
          inputName: spec.inputName,
          returnType: spec.returnType,
        };
      }
    }
    return {
      doc,
      ownerBlock: block,
      shell: block,
      inputName: synth.inputName,
      returnType: inferSchemaReturnType(block, synth.inputName, rmDatatypeOverride),
    };
  }
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (
    block.type === "target_value" ||
    block.type === "json_value" ||
    block.type === "json_boolean" ||
    block.type === "xml_attribute"
  ) {
    if (!block.inputs) block.inputs = {};
    const returnType = block.type === "json_boolean"
      ? "boolean"
      : inferSchemaReturnType(block, "VALUE", rmDatatypeOverride);
    return { doc, ownerBlock: block, shell: block, inputName: "VALUE", returnType };
  }
  const { shell, inputName, returnType } = ensureElementShell(block, rmDatatypeOverride);
  return { doc, ownerBlock: block, shell, inputName, returnType };
}

/**
 * Guardrail detector: returns `{ complex: true, reason }` when a target element
 * contains complex Blockly logic (multi-branch conditionals, functions, decision
 * tables, loops, deeply nested logic) so D3 inline popovers never silently
 * clobber complex block trees.
 */
export function isComplexMapping(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): { complex: boolean; reason?: string } {
  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  const found = findBlockPathById(docJson, synth ? synth.parentId : targetBlockId);
  if (!found) return { complex: false };
  const root = found.block;
  const valueBlock = synth
    ? root.inputs?.[synth.inputName]?.block
    : (root.type === "element" || root.type === "target_value" || root.type === "json_value" || root.type === "xml_attribute"
      ? root.inputs?.VALUE?.block
      : root);

  function inspect(b: BlocklyBlockJson | undefined, depth: number): { complex: boolean; reason?: string } {
    if (!b) return { complex: false };
    if (COMPLEX_BLOCK_TYPES.has(b.type)) {
      return { complex: true, reason: `Contains complex block "${b.type}"` };
    }
    if (b.type === "logic_operation" || b.type === "controls_if") {
      return { complex: true, reason: `Contains branching logic "${b.type}"` };
    }
    if (b.type === "logic_ternary") {
      // Allow simple fallback-default pattern; flag nested or compound ternaries.
      const ifBlock = b.inputs?.IF?.block;
      const thenBlock = b.inputs?.THEN?.block;
      const elseBlock = b.inputs?.ELSE?.block;
      const isSimpleFallback =
        ifBlock?.type === "logic_compare" &&
        (thenBlock?.type === "source_query" || thenBlock?.type === "source_query_number") &&
        (elseBlock?.type === "text" || elseBlock?.type === "math_number");
      if (!isSimpleFallback) {
        return { complex: true, reason: "Contains custom conditional (if/else)" };
      }
    }
    if (depth > 5) {
      return { complex: true, reason: "Contains deeply nested expression tree" };
    }
    if (b.inputs) {
      for (const inp of Object.values(b.inputs)) {
        const res = inspect(inp.block, depth + 1);
        if (res.complex) return res;
      }
    }
    if (b.next?.block) {
      const res = inspect(b.next.block, depth + 1);
      if (res.complex) return res;
    }
    return { complex: false };
  }

  const primary = inspect(valueBlock, 0);
  if (primary.complex) return primary;
  if (!synth && root.type === "element") {
    const nf = inspect(root.inputs?.OPT_null_flavour?.block, 0);
    if (nf.complex) return nf;
    const nr = inspect(root.inputs?.OPT_null_reason?.block, 0);
    if (nr.complex) return nr;
  }
  return { complex: false };
}

function isOptionalRmAttrProhibited(block: BlocklyBlockJson, attrName: string): boolean {
  const raw = block.extraState?.prohibited;
  if (!Array.isArray(raw)) return false;
  return raw.some((row) =>
    Boolean(row && typeof row === "object" && (row as { name?: unknown }).name === attrName)
  );
}

/**
 * True when `targetBlockId` is an openEHR `ELEMENT` whose template does not
 * prohibit `null_flavour` (`max = 0`). Non-openEHR schema/JSON/XML leaves return false.
 */
export function canHaveNullFlavour(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): boolean {
  if (parseSyntheticFieldId(targetBlockId, docJson)) return false;
  const found = findBlockPathById(docJson, targetBlockId);
  if (!found || found.block.type !== "element") return false;
  return !isOptionalRmAttrProhibited(found.block, "null_flavour");
}

/**
 * True when `targetBlockId` is an openEHR `ELEMENT` that can carry `null_reason`
 * alongside `null_flavour`.
 */
export function canHaveNullReason(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): boolean {
  if (!canHaveNullFlavour(docJson, targetBlockId)) return false;
  const found = findBlockPathById(docJson, targetBlockId);
  if (!found) return false;
  return !isOptionalRmAttrProhibited(found.block, "null_reason");
}

export interface LeafMappingState {
  kind: "empty" | "source" | "literal" | "terminology" | "null_flavour" | "expression";
  sourcePath?: string;
  /** Source path bound to `DV_CODED_TEXT.defining_code.code_string`. */
  codeSourcePath?: string;
  /** Source path bound to `DV_CODED_TEXT.defining_code.terminology_id`. */
  terminologySourcePath?: string;
  literalValue?: string;
  units?: string;
  codeSystem?: string;
  code?: string;
  display?: string;
  nullFlavourCode?: string;
  nullFlavourRubric?: string;
  nullReason?: string;
}

const SOURCE_QUERY_BLOCK_TYPES = new Set([
  "source_query",
  "source_query_number",
  "source_query_boolean",
  "source_query_node",
]);

function readTextField(block: BlocklyBlockJson | undefined): string {
  if (!block) return "";
  if (block.type === "text" || block.type === "text_code") {
    return String(block.fields?.TEXT ?? "");
  }
  return "";
}

function readSourceExpr(block: BlocklyBlockJson | undefined): string {
  if (!block || !SOURCE_QUERY_BLOCK_TYPES.has(block.type)) return "";
  const expr = String(block.fields?.EXPRESSION ?? "").trim();
  return expr && expr !== "/path" ? expr : "";
}

function readElementNullFlavour(block: BlocklyBlockJson): {
  code?: string;
  rubric?: string;
  reason?: string;
} {
  const nfBlock = block.inputs?.OPT_null_flavour?.block;
  let code = "";
  let rubric = "";
  if (nfBlock?.type === "term_pick") {
    const raw = String(nfBlock.fields?.CODE ?? nfBlock.fields?.VALUE ?? "").trim();
    if (raw && raw !== TERM_PICK_NONE) {
      code = raw;
      rubric = termSetById("openehr:null_flavours")?.codes.find((c) => c.code === raw)?.rubric ?? "";
    }
  } else if (nfBlock?.type === "dv_coded_text") {
    const defCode = nfBlock.inputs?.FLD_defining_code?.block;
    if (defCode?.type === "code_phrase") {
      code = readTextField(defCode.inputs?.FLD_code_string?.block).trim();
    } else if (defCode?.type === "term_pick") {
      const raw = String(defCode.fields?.CODE ?? defCode.fields?.VALUE ?? "").trim();
      if (raw && raw !== TERM_PICK_NONE) code = raw;
    }
    rubric = readTextField(nfBlock.inputs?.FLD_value?.block).trim() ||
      (code ? termSetById("openehr:null_flavours")?.codes.find((c) => c.code === code)?.rubric ?? "" : "");
  }
  const nrBlock = block.inputs?.OPT_null_reason?.block;
  let reason = "";
  if (nrBlock?.type === "dv_text") {
    reason = readTextField(nrBlock.inputs?.FLD_value?.block).trim();
  } else {
    reason = readTextField(nrBlock).trim();
  }
  return {
    ...(code ? { code } : {}),
    ...(rubric ? { rubric } : {}),
    ...(reason ? { reason } : {}),
  };
}

/**
 * Inspect the current leaf mapping directly from canonical Blockly JSON so the
 * Treemap inline card always shows the real source path, literal, units, or
 * coded terminology instead of parsing truncated display summaries.
 */
export function readLeafMappingFromJson(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): LeafMappingState {
  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  const found = findBlockPathById(docJson, synth ? synth.parentId : targetBlockId);
  if (!found) return { kind: "empty" };
  const root = found.block;

  let valueBlock: BlocklyBlockJson | undefined;
  let units: string | undefined;

  if (synth) {
    const connected = root.inputs?.[synth.inputName]?.block;
    if (!connected) return { kind: "empty" };
    if (connected.type === "party_identified") {
      valueBlock = connected.inputs?.ATTR_name?.block ?? connected.inputs?.FLD_name?.block;
    } else if (connected.type === "dv_quantity") {
      const u = readTextField(connected.inputs?.FLD_units?.block).trim();
      if (u) units = u;
      valueBlock = connected.inputs?.FLD_magnitude?.block;
    } else if (connected.type === "dv_coded_text") {
      const valBlock = connected.inputs?.FLD_value?.block;
      const defCode = connected.inputs?.FLD_defining_code?.block;
      if (valBlock && SOURCE_QUERY_BLOCK_TYPES.has(valBlock.type)) {
        valueBlock = valBlock;
      } else if (defCode?.type === "code_phrase") {
        const codeSystem = readTextField(defCode.inputs?.FLD_terminology_id?.block).trim();
        const code = readTextField(defCode.inputs?.FLD_code_string?.block).trim();
        const display = readTextField(valBlock).trim();
        if (code || codeSystem || display) {
          return {
            kind: "terminology",
            ...(codeSystem ? { codeSystem } : {}),
            ...(code ? { code } : {}),
            ...(display ? { display } : {}),
          };
        }
        valueBlock = valBlock;
      } else if (defCode?.type === "term_pick") {
        const code = String(defCode.fields?.CODE ?? defCode.fields?.VALUE ?? "").trim();
        if (code && code !== "__none__") {
          return {
            kind: "terminology",
            codeSystem: String(defCode.fields?.SET ?? "openehr"),
            code,
            display: readTextField(valBlock).trim() || code,
          };
        }
        valueBlock = valBlock;
      } else {
        valueBlock = valBlock;
      }
    } else if (connected.type.startsWith("dv_")) {
      valueBlock = connected.inputs?.FLD_value?.block ?? connected.inputs?.FLD_id?.block;
    } else {
      valueBlock = connected;
    }
  } else if (root.type === "element") {
    const shell = root.inputs?.VALUE?.block;
    if (!shell) {
      const nf = readElementNullFlavour(root);
      if (nf.code) {
        return {
          kind: "null_flavour",
          nullFlavourCode: nf.code,
          ...(nf.rubric ? { nullFlavourRubric: nf.rubric } : {}),
          ...(nf.reason ? { nullReason: nf.reason } : {}),
        };
      }
      return { kind: "empty" };
    }

    if (shell.type === "dv_quantity") {
      const u = readTextField(shell.inputs?.FLD_units?.block).trim();
      if (u) units = u;
      valueBlock = shell.inputs?.FLD_magnitude?.block;
    } else if (shell.type === "dv_count") {
      valueBlock = shell.inputs?.FLD_magnitude?.block;
    } else if (shell.type === "dv_proportion") {
      valueBlock = shell.inputs?.FLD_numerator?.block;
    } else if (shell.type === "dv_identifier") {
      valueBlock = shell.inputs?.FLD_id?.block;
    } else if (shell.type === "dv_coded_text") {
      const defCode = shell.inputs?.FLD_defining_code?.block;
      const valBlock = shell.inputs?.FLD_value?.block;
      if (defCode?.type === "code_phrase") {
        const valSource = readSourceExpr(valBlock);
        const codeSource = readSourceExpr(defCode.inputs?.FLD_code_string?.block);
        const sysSource = readSourceExpr(defCode.inputs?.FLD_terminology_id?.block);
        const codeSystem = readTextField(defCode.inputs?.FLD_terminology_id?.block).trim();
        const code = readTextField(defCode.inputs?.FLD_code_string?.block).trim();
        const display = readTextField(valBlock).trim();
        if (valSource || codeSource || sysSource) {
          return {
            kind: "source",
            ...(valSource ? { sourcePath: valSource } : {}),
            ...(codeSource ? { codeSourcePath: codeSource } : {}),
            ...(sysSource ? { terminologySourcePath: sysSource } : {}),
            ...(codeSystem ? { codeSystem } : {}),
            ...(code ? { code } : {}),
            ...(display ? { display } : {}),
          };
        }
        if (code || codeSystem || display) {
          return {
            kind: "terminology",
            ...(codeSystem ? { codeSystem } : {}),
            ...(code ? { code } : {}),
            ...(display ? { display } : {}),
          };
        }
      }
      if (defCode?.type === "term_pick") {
        const code = String(defCode.fields?.CODE ?? defCode.fields?.VALUE ?? "").trim();
        if (code && code !== "__none__") {
          return {
            kind: "terminology",
            codeSystem: String(defCode.fields?.SET ?? "openehr"),
            code,
            display: readTextField(valBlock).trim() || code,
          };
        }
      }
      valueBlock = valBlock;
    } else if (shell.type.startsWith("dv_")) {
      valueBlock = shell.inputs?.FLD_value?.block;
    } else {
      valueBlock = shell;
    }
  } else if (
    root.type === "target_value" ||
    root.type === "json_value" ||
    root.type === "json_boolean" ||
    root.type === "xml_attribute" ||
    root.type === "xml_element"
  ) {
    valueBlock = root.inputs?.VALUE?.block;
  } else {
    valueBlock = root;
  }

  if (!valueBlock) {
    if (!synth && root.type === "element") {
      const nf = readElementNullFlavour(root);
      if (nf.code) {
        return {
          kind: "null_flavour",
          nullFlavourCode: nf.code,
          ...(nf.rubric ? { nullFlavourRubric: nf.rubric } : {}),
          ...(nf.reason ? { nullReason: nf.reason } : {}),
          ...(units ? { units } : {}),
        };
      }
    }
    return units ? { kind: "empty", units } : { kind: "empty" };
  }

  if (SOURCE_QUERY_BLOCK_TYPES.has(valueBlock.type)) {
    const expr = String(valueBlock.fields?.EXPRESSION ?? "").trim();
    if (!expr || expr === "/path") {
      return units ? { kind: "empty", units } : { kind: "empty" };
    }
    return { kind: "source", sourcePath: expr, ...(units ? { units } : {}) };
  }

  if (valueBlock.type === "text" || valueBlock.type === "text_code") {
    const text = String(valueBlock.fields?.TEXT ?? "");
    return { kind: "literal", literalValue: text, ...(units ? { units } : {}) };
  }

  if (valueBlock.type === "math_number") {
    const num = valueBlock.fields?.NUM;
    return {
      kind: "literal",
      literalValue: num !== undefined ? String(num) : "",
      ...(units ? { units } : {}),
    };
  }

  if (valueBlock.type === "logic_boolean") {
    const b = String(valueBlock.fields?.BOOL ?? "TRUE").toLowerCase();
    return { kind: "literal", literalValue: b, ...(units ? { units } : {}) };
  }

  if (valueBlock.type === "term_pick") {
    const code = String(valueBlock.fields?.CODE ?? valueBlock.fields?.VALUE ?? "").trim();
    if (code && code !== "__none__") {
      return {
        kind: "terminology",
        codeSystem: String(valueBlock.fields?.SET ?? "openehr"),
        code,
        display: code,
      };
    }
    return { kind: "empty" };
  }

  return { kind: "expression", ...(units ? { units } : {}) };
}

function applyUnitsToShell(shell: BlocklyBlockJson, units: string | undefined): void {
  if (units === undefined || shell.type !== "dv_quantity") return;
  if (!shell.inputs) shell.inputs = {};
  const trimmed = units.trim();
  if (trimmed) {
    shell.inputs.FLD_units = {
      block: {
        type: "text",
        id: nextId("u"),
        fields: { TEXT: trimmed },
      },
    };
  } else {
    delete shell.inputs.FLD_units;
  }
}

function clearElementValueInputs(block: BlocklyBlockJson): void {
  const shell = block.inputs?.VALUE?.block;
  if (!shell) return;
  if (shell.type.startsWith("dv_")) {
    if (shell.inputs) {
      for (const key of Object.keys(shell.inputs)) {
        if (
          key === "FLD_value" ||
          key === "FLD_magnitude" ||
          key === "FLD_numerator" ||
          key === "FLD_id" ||
          key === "FLD_defining_code"
        ) {
          delete shell.inputs[key];
        }
      }
    }
  } else if (block.inputs) {
    delete block.inputs.VALUE;
  }
}

function clearNullFlavourOnElement(block: BlocklyBlockJson): void {
  if (block.type !== "element") return;
  if (block.inputs) {
    delete block.inputs.OPT_null_flavour;
    delete block.inputs.OPT_null_reason;
  }
  if (block.extraState && Array.isArray(block.extraState.extras)) {
    const remaining = (block.extraState.extras as unknown[]).filter(
      (name) => name !== "null_flavour" && name !== "null_reason",
    );
    if (remaining.length > 0) {
      block.extraState.extras = remaining;
    } else {
      delete block.extraState.extras;
    }
  }
}

/**
 * Set an openEHR `ELEMENT.null_flavour` (`openehr:null_flavours` `term_pick`, e.g.
 * `271` no information, `253` unknown, `272` masked, `273` not applicable) and
 * optional `null_reason` (`DV_TEXT`). Clears any mapped value inputs so the
 * `ELEMENT` satisfies openEHR invariant `Inv_null_flavour_indicated` (`value xor null_flavour`).
 */
export function setNullFlavour(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  code: string,
  nullReason?: string,
): BlocklyWorkspaceJson {
  const trimmedCode = code.trim();
  if (!trimmedCode || trimmedCode === TERM_PICK_NONE) {
    return clearMapping(docJson, targetBlockId);
  }
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (block.type !== "element") {
    throw new Error(`json_patch_helpers: null_flavour is only valid on openEHR ELEMENT blocks (got "${block.type}")`);
  }
  if (isOptionalRmAttrProhibited(block, "null_flavour")) {
    throw new Error(`json_patch_helpers: null_flavour is prohibited by the template on "${targetBlockId}"`);
  }

  clearElementValueInputs(block);
  clearAiReviewData(block);

  if (!block.inputs) block.inputs = {};
  if (!block.extraState || typeof block.extraState !== "object") block.extraState = {};
  const extras = Array.isArray(block.extraState.extras)
    ? [...(block.extraState.extras as string[])]
    : [];
  if (!extras.includes("null_flavour")) extras.push("null_flavour");

  const trimmedReason = (nullReason ?? "").trim();
  const reasonAllowed = trimmedReason.length > 0 && !isOptionalRmAttrProhibited(block, "null_reason");
  if (reasonAllowed) {
    if (!extras.includes("null_reason")) extras.push("null_reason");
  } else {
    const idx = extras.indexOf("null_reason");
    if (idx >= 0) extras.splice(idx, 1);
  }
  block.extraState.extras = extras;
  if (!block.extraState.rmType) block.extraState.rmType = "ELEMENT";

  const slotId = typeof block.fields?.SLOT_ID === "string" ? block.fields.SLOT_ID : "";
  block.inputs.OPT_null_flavour = {
    block: {
      type: "term_pick",
      id: nextId("nf"),
      fields: {
        NAME: "built-in",
        SET: "openehr:null_flavours",
        CODE: trimmedCode,
        SLOT_ID: slotId ? `${slotId}/null_flavour` : "",
        RM_TYPE: "DV_CODED_TEXT",
        MANDATORY: "",
      },
    },
  };

  if (reasonAllowed) {
    block.inputs.OPT_null_reason = {
      block: {
        type: "dv_text",
        id: nextId("nr"),
        extraState: { fields: [] },
        fields: {
          NAME: "Null reason",
          RM_TYPE: "DV_TEXT",
        },
        inputs: {
          FLD_value: {
            block: {
              type: "text",
              id: nextId("txt"),
              fields: { TEXT: trimmedReason },
            },
          },
        },
      },
    };
  } else {
    delete block.inputs.OPT_null_reason;
  }

  return doc;
}

/**
 * Bind a 1:1 Source Path (`source_query*`) into `targetBlockId`.
 */
export function setSourceBinding(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  sourcePath: string,
  rmDatatypeOverride?: string,
  units?: string,
): BlocklyWorkspaceJson {
  const { doc, ownerBlock, shell, inputName, returnType } = resolveWritableSlot(
    docJson,
    targetBlockId,
    rmDatatypeOverride,
  );
  clearNullFlavourOnElement(ownerBlock);
  shell.inputs![inputName] = {
    block: sourceQueryBlockJson(sourcePath.trim(), returnType),
  };
  applyUnitsToShell(shell, units);
  return doc;
}

/**
 * Set a datatype-aware literal/constant value (`text`, `math_number`, `logic_boolean`)
 * inside `targetBlockId`.
 */
export function setLiteralValue(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  rmDatatype: string,
  value: string | number | boolean,
  units?: string,
): BlocklyWorkspaceJson {
  const { doc, ownerBlock, shell, inputName, returnType } = resolveWritableSlot(
    docJson,
    targetBlockId,
    rmDatatype,
  );
  clearNullFlavourOnElement(ownerBlock);

  let literalBlock: BlocklyBlockJson;
  if (returnType === "number") {
    const n = typeof value === "number" ? value : Number(value);
    literalBlock = {
      type: "math_number",
      id: nextId("num"),
      fields: { NUM: Number.isFinite(n) ? n : 0 },
    };
  } else if (returnType === "boolean") {
    const b = typeof value === "boolean"
      ? value
      : String(value).trim().toLowerCase() === "true";
    literalBlock = {
      type: "logic_boolean",
      id: nextId("bool"),
      fields: { BOOL: b ? "TRUE" : "FALSE" },
    };
  } else {
    literalBlock = {
      type: "text",
      id: nextId("txt"),
      fields: { TEXT: String(value) },
    };
  }

  shell.inputs![inputName] = { block: literalBlock };
  applyUnitsToShell(shell, units);
  return doc;
}

/**
 * Set `DV_QUANTITY.units` on `targetBlockId` while keeping any existing magnitude binding.
 */
export function setQuantityUnits(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  units: string,
): BlocklyWorkspaceJson {
  const { doc, shell } = resolveWritableSlot(docJson, targetBlockId, "DV_QUANTITY");
  applyUnitsToShell(shell, units);
  return doc;
}

/**
 * Set a `DV_CODED_TEXT` terminology binding (code system, code, display) on `targetBlockId`.
 */
export function setTerminologyBinding(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  codeSystem: string,
  code: string,
  display: string,
): BlocklyWorkspaceJson {
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  clearNullFlavourOnElement(block);
  if (!block.inputs) block.inputs = {};

  const codedShell: BlocklyBlockJson = {
    type: "dv_coded_text",
    id: nextId("dvct"),
    extraState: { fields: [] },
    fields: {
      NAME: "Coded text",
      RM_TYPE: "DV_CODED_TEXT",
    },
    inputs: {
      FLD_value: {
        block: {
          type: "text",
          id: nextId("txt"),
          fields: { TEXT: display },
        },
      },
      FLD_defining_code: {
        block: {
          type: "code_phrase",
          id: nextId("cp"),
          extraState: { fields: [] },
          fields: {
            NAME: "Code phrase",
            RM_TYPE: "CODE_PHRASE",
          },
          inputs: {
            FLD_terminology_id: {
              block: {
                type: "text",
                id: nextId("tid"),
                fields: { TEXT: codeSystem },
              },
            },
            FLD_code_string: {
              block: {
                type: "text",
                id: nextId("cs"),
                fields: { TEXT: code },
              },
            },
          },
        },
      },
    },
  };

  block.inputs.VALUE = { block: codedShell };
  return doc;
}

/**
 * Emit a constrained, strictly verifiable Blockly expression block tree
 * (scale/offset, trim, concat, or fallback default) — never raw unverified JS.
 */
export function setSimpleExpression(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  exprSpec: SimpleExpressionSpec,
  rmDatatypeOverride?: string,
): BlocklyWorkspaceJson {
  const { doc, ownerBlock, shell, inputName } = resolveWritableSlot(
    docJson,
    targetBlockId,
    rmDatatypeOverride,
  );
  clearNullFlavourOnElement(ownerBlock);

  let exprBlock: BlocklyBlockJson;

  if (exprSpec.kind === "scale_offset") {
    let inner: BlocklyBlockJson = sourceQueryBlockJson(exprSpec.sourcePath.trim(), "number");
    if (exprSpec.multiplier !== undefined && exprSpec.multiplier !== 1) {
      inner = {
        type: "math_arithmetic",
        id: nextId("mul"),
        fields: { OP: "MULTIPLY" },
        inputs: {
          A: { block: inner },
          B: {
            block: {
              type: "math_number",
              id: nextId("num"),
              fields: { NUM: exprSpec.multiplier },
            },
          },
        },
      };
    }
    if (exprSpec.offset !== undefined && exprSpec.offset !== 0) {
      inner = {
        type: "math_arithmetic",
        id: nextId("add"),
        fields: { OP: "ADD" },
        inputs: {
          A: { block: inner },
          B: {
            block: {
              type: "math_number",
              id: nextId("num"),
              fields: { NUM: exprSpec.offset },
            },
          },
        },
      };
    }
    exprBlock = inner;
  } else if (exprSpec.kind === "trim") {
    exprBlock = {
      type: "text_trim",
      id: nextId("trim"),
      fields: { MODE: "BOTH" },
      inputs: {
        TEXT: { block: sourceQueryBlockJson(exprSpec.sourcePath.trim(), "string") },
      },
    };
  } else if (exprSpec.kind === "concat") {
    const inputs: Record<string, { block: BlocklyBlockJson }> = {};
    exprSpec.parts.forEach((part, idx) => {
      inputs[`ADD${idx}`] = {
        block: part.kind === "source"
          ? sourceQueryBlockJson(part.path.trim(), "string")
          : { type: "text", id: nextId("txt"), fields: { TEXT: part.text } },
      };
    });
    exprBlock = {
      type: "text_join",
      id: nextId("join"),
      extraState: { itemCount: exprSpec.parts.length },
      inputs,
    };
  } else {
    // Fallback default: if (source != "") then source else fallback
    const ret = exprSpec.returnType ?? "string";
    const fallbackBlock: BlocklyBlockJson = ret === "number"
      ? { type: "math_number", id: nextId("num"), fields: { NUM: Number(exprSpec.fallbackValue) || 0 } }
      : { type: "text", id: nextId("txt"), fields: { TEXT: exprSpec.fallbackValue } };
    exprBlock = {
      type: "logic_ternary",
      id: nextId("fb"),
      inputs: {
        IF: {
          block: {
            type: "logic_compare",
            id: nextId("cmp"),
            fields: { OP: "NEQ" },
            inputs: {
              A: { block: sourceQueryBlockJson(exprSpec.sourcePath.trim(), "string") },
              B: { block: { type: "text", id: nextId("empty"), fields: { TEXT: "" } } },
            },
          },
        },
        THEN: { block: sourceQueryBlockJson(exprSpec.sourcePath.trim(), ret) },
        ELSE: { block: fallbackBlock },
      },
    };
  }

  shell.inputs![inputName] = { block: exprBlock };
  return doc;
}

/**
 * Clear the mapped expression on `targetBlockId` while preserving its structural shell.
 */
export function clearMapping(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): BlocklyWorkspaceJson {
  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  if (synth) {
    const { doc, block } = cloneAndFind(docJson, synth.parentId);
    if (block.inputs && synth.inputName in block.inputs) {
      delete block.inputs[synth.inputName];
    }
    return doc;
  }
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (block.type === "element") {
    clearElementValueInputs(block);
    clearNullFlavourOnElement(block);
    clearAiReviewData(block);
  } else if (
    block.type === "target_value" ||
    block.type === "json_value" ||
    block.type === "json_boolean" ||
    block.type === "xml_attribute"
  ) {
    if (block.inputs?.VALUE) delete block.inputs.VALUE;
    clearAiReviewData(block);
  }
  return doc;
}

function markAiReviewedOnBlock(block: BlocklyBlockJson, nowIso: string): boolean {
  if (!block.data || typeof block.data !== "string") return false;
  try {
    const parsed = JSON.parse(block.data);
    if (!parsed || typeof parsed !== "object" || !parsed.aiReview) return false;
    const review = parsed.aiReview as Record<string, unknown>;
    if (review.outcome) return false;
    review.outcome = "reviewed";
    review.outcomeAt = nowIso;
    block.data = JSON.stringify(parsed);
    return true;
  } catch {
    return false;
  }
}

function clearAiReviewData(block: BlocklyBlockJson): boolean {
  if (!block.data || typeof block.data !== "string") return false;
  try {
    const parsed = JSON.parse(block.data);
    if (!parsed || typeof parsed !== "object" || !parsed.aiReview) return false;
    delete parsed.aiReview;
    if (Object.keys(parsed).length === 0) delete block.data;
    else block.data = JSON.stringify(parsed);
    return true;
  } catch {
    return false;
  }
}

function blockHasActiveAiReview(block: BlocklyBlockJson | undefined): boolean {
  if (!block) return false;
  if (block.data && typeof block.data === "string") {
    try {
      const parsed = JSON.parse(block.data);
      if (parsed?.aiReview && !parsed.aiReview.outcome) return true;
    } catch {
      // ignore
    }
  }
  if (block.inputs) {
    for (const inp of Object.values(block.inputs)) {
      if (blockHasActiveAiReview(inp.block)) return true;
    }
  }
  return false;
}

/**
 * Accept AI suggestion(s) on `targetBlockId` (or recursively across a container subtree).
 * Marks `aiReview.outcome = "reviewed"` in `block.data` so it transitions from
 * `ai-draft` to `mapped` while retaining provenance.
 */
export function acceptAiSuggestion(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  options?: { recursive?: boolean },
): BlocklyWorkspaceJson {
  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  const nowIso = new Date().toISOString();

  function walk(b: BlocklyBlockJson | undefined, followNext: boolean, recursive: boolean): void {
    if (!b) return;
    markAiReviewedOnBlock(b, nowIso);
    if (b.inputs) {
      for (const inp of Object.values(b.inputs)) {
        if (
          recursive ||
          b.type === "element" ||
          b.type.startsWith("dv_") ||
          b.type === "party_identified" ||
          b.type === "code_phrase"
        ) {
          walk(inp.block, true, recursive);
        }
      }
    }
    if (followNext && b.next?.block) {
      walk(b.next.block, true, recursive);
    }
  }

  if (synth) {
    const { doc, block } = cloneAndFind(docJson, synth.parentId);
    const connected = block.inputs?.[synth.inputName]?.block;
    if (connected) walk(connected, false, true);
    return doc;
  }

  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  const recursive = options?.recursive ?? (block.type !== "element");
  walk(block, false, recursive);
  return doc;
}

/**
 * Reject AI suggestion(s) on `targetBlockId` (or recursively across a container subtree).
 * Clears the AI-suggested expression(s) and removes the `aiReview` marker.
 */
export function rejectAiSuggestion(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  options?: { recursive?: boolean },
): BlocklyWorkspaceJson {
  function clearAiInputsInsideShell(shell: BlocklyBlockJson | undefined): void {
    if (!shell) return;
    clearAiReviewData(shell);
    if (!shell.inputs) return;
    for (const [k, inp] of Object.entries(shell.inputs)) {
      if (blockHasActiveAiReview(inp.block)) {
        delete shell.inputs[k];
      }
    }
  }

  function clearElementIfAi(el: BlocklyBlockJson): void {
    if (!blockHasActiveAiReview(el)) return;
    clearAiReviewData(el);
    clearAiInputsInsideShell(el.inputs?.VALUE?.block);
  }

  const synth = parseSyntheticFieldId(targetBlockId, docJson);
  if (synth) {
    const { doc, block } = cloneAndFind(docJson, synth.parentId);
    const connected = block.inputs?.[synth.inputName]?.block;
    if (connected) {
      if (connected.type.startsWith("dv_") || connected.type === "party_identified") {
        clearAiInputsInsideShell(connected);
      } else if (blockHasActiveAiReview(connected) && block.inputs) {
        delete block.inputs[synth.inputName];
      }
    }
    return doc;
  }

  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  const recursive = options?.recursive ?? (block.type !== "element");

  function walk(b: BlocklyBlockJson | undefined, followNext: boolean): void {
    if (!b) return;
    if (b.type === "element") {
      clearElementIfAi(b);
    } else if (b.type.startsWith("dv_") || b.type === "party_identified") {
      clearAiInputsInsideShell(b);
    } else if (recursive && b.inputs) {
      for (const inp of Object.values(b.inputs)) {
        walk(inp.block, true);
      }
    }
    if (followNext && b.next?.block) {
      walk(b.next.block, true);
    }
  }

  walk(block, false);
  return doc;
}

function isLikelySourcePath(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  return s.startsWith("$") || s.startsWith("/") || s.startsWith("@") || s.startsWith(".") ||
    /^[a-zA-Z_][\w-]*\[/.test(s) || /^[a-zA-Z_][\w-]*\.[a-zA-Z_]/.test(s);
}

function valueOrSourceBlock(raw: string): BlocklyBlockJson {
  const trimmed = raw.trim();
  if (isLikelySourcePath(trimmed)) {
    return sourceQueryBlockJson(trimmed, "string");
  }
  return {
    type: "text",
    id: nextId("txt"),
    fields: { TEXT: trimmed },
  };
}

/**
 * Swap a template `DV_TEXT` ELEMENT's value shell between `dv_text` and
 * `dv_coded_text` (#274) in canonical Blockly JSON, preserving `SLOT_ID`,
 * `MANDATORY`, and any existing `FLD_value` binding while keeping
 * `ELEMENT.fields.VALUE_RM_TYPE = "DV_TEXT"` as the template constraint.
 */
export function switchTextSlotRmTypeInJson(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  nextRmType: "DV_TEXT" | "DV_CODED_TEXT",
): BlocklyWorkspaceJson {
  if (parseSyntheticFieldId(targetBlockId, docJson)) {
    throw new Error(`json_patch_helpers: cannot switch text type on synthetic node "${targetBlockId}"`);
  }
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (block.type !== "element") {
    throw new Error(`json_patch_helpers: text type switch requires an ELEMENT block (got "${block.type}")`);
  }
  const templateRm = String(block.fields?.VALUE_RM_TYPE ?? "").toUpperCase();
  const prevShell = block.inputs?.VALUE?.block;
  const currentRm = String(
    prevShell?.fields?.RM_TYPE ??
      (prevShell?.type === "dv_coded_text"
        ? "DV_CODED_TEXT"
        : prevShell?.type === "dv_text"
        ? "DV_TEXT"
        : templateRm),
  ).toUpperCase();
  if (templateRm && templateRm !== "DV_TEXT" && currentRm !== "DV_TEXT") {
    throw new Error(`json_patch_helpers: slot "${targetBlockId}" is constrained to ${templateRm} and cannot switch to ${nextRmType}`);
  }
  if (prevShell && currentRm === nextRmType) return doc;

  if (!block.inputs) block.inputs = {};
  const slotId = String(prevShell?.fields?.SLOT_ID ?? block.fields?.SLOT_ID ?? "");
  const mandatory = String(prevShell?.fields?.MANDATORY ?? block.fields?.MANDATORY ?? "");
  const preservedValue = prevShell?.inputs?.FLD_value;

  const nextShell: BlocklyBlockJson = {
    type: nextRmType === "DV_CODED_TEXT" ? "dv_coded_text" : "dv_text",
    id: nextId("dv"),
    extraState: { fields: [] },
    fields: {
      NAME: nextRmType === "DV_CODED_TEXT" ? "Coded Text" : "Text",
      RM_TYPE: nextRmType,
      ...(slotId ? { SLOT_ID: slotId } : {}),
      ...(mandatory ? { MANDATORY: mandatory } : {}),
    },
    inputs: {
      ...(preservedValue ? { FLD_value: preservedValue } : {}),
      ...(nextRmType === "DV_CODED_TEXT"
        ? {
          FLD_defining_code: {
            block: {
              type: "code_phrase",
              id: nextId("cp"),
              extraState: { fields: [] },
              fields: {
                NAME: "Code Phrase",
                RM_TYPE: "CODE_PHRASE",
              },
              inputs: {},
            },
          },
        }
        : {}),
    },
  };
  block.inputs.VALUE = { block: nextShell };
  return doc;
}

/**
 * Bind dynamic source paths (or constant strings like `"ICD-10"` for
 * terminology) onto a `DV_CODED_TEXT` ELEMENT's `value`, `code_string`, and
 * `terminology_id` sockets without discarding sibling fields.
 */
export function setCodedTextSourceBinding(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
  binding: {
    valueExpr?: string;
    codeExpr?: string;
    terminologyExpr?: string;
  },
): BlocklyWorkspaceJson {
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (block.type !== "element") {
    return setSourceBinding(docJson, targetBlockId, binding.valueExpr ?? "", "DV_CODED_TEXT");
  }
  clearNullFlavourOnElement(block);
  const { shell } = ensureElementShell(block, "DV_CODED_TEXT");
  if (!shell.inputs) shell.inputs = {};

  if (binding.valueExpr !== undefined) {
    const v = binding.valueExpr.trim();
    if (v) {
      shell.inputs.FLD_value = { block: valueOrSourceBlock(v) };
    } else {
      delete shell.inputs.FLD_value;
    }
  }

  const hasCodeUpdate = binding.codeExpr !== undefined || binding.terminologyExpr !== undefined;
  if (hasCodeUpdate) {
    let cp = shell.inputs.FLD_defining_code?.block;
    if (!cp || cp.type !== "code_phrase") {
      cp = {
        type: "code_phrase",
        id: nextId("cp"),
        extraState: { fields: [] },
        fields: { NAME: "Code Phrase", RM_TYPE: "CODE_PHRASE" },
        inputs: {},
      };
      shell.inputs.FLD_defining_code = { block: cp };
    }
    if (!cp.inputs) cp.inputs = {};
    if (binding.codeExpr !== undefined) {
      const c = binding.codeExpr.trim();
      if (c) cp.inputs.FLD_code_string = { block: valueOrSourceBlock(c) };
      else delete cp.inputs.FLD_code_string;
    }
    if (binding.terminologyExpr !== undefined) {
      const t = binding.terminologyExpr.trim();
      if (t) cp.inputs.FLD_terminology_id = { block: valueOrSourceBlock(t) };
      else delete cp.inputs.FLD_terminology_id;
    }
  }
  return doc;
}

/**
 * Delete a block from canonical Blockly JSON while healing its statement `.next`
 * chain (matching Blockly `block.dispose(true)`). Refuses to delete root
 * `composition` blocks or synthetic RM attribute nodes.
 */
export function deleteBlockInJson(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): BlocklyWorkspaceJson {
  if (parseSyntheticFieldId(targetBlockId, docJson)) {
    throw new Error(`json_patch_helpers: cannot delete synthetic RM attribute "${targetBlockId}"`);
  }
  const doc = structuredClone(docJson);
  const found = findBlockPathById(doc, targetBlockId);
  if (!found) {
    throw new Error(`json_patch_helpers: block "${targetBlockId}" not found`);
  }
  if (found.block.type === "composition" || found.path.length <= 1) {
    const isTop = found.path.length === 1 && found.path[0]?.kind === "top";
    if (found.block.type === "composition" || (isTop && found.block.extraState?.instanceRoot === true)) {
      throw new Error(`json_patch_helpers: cannot delete root block "${targetBlockId}"`);
    }
  }

  const nextSibling = found.block.next?.block;
  const lastStep = found.path[found.path.length - 1]!;
  if (lastStep.kind === "top") {
    const topBlocks = doc.blocks?.blocks;
    if (!topBlocks) return doc;
    if (nextSibling) {
      topBlocks[lastStep.index] = nextSibling;
    } else {
      topBlocks.splice(lastStep.index, 1);
    }
    return doc;
  }

  // Walk to parent block (path.slice(0, -1)).
  const topBlocks = doc.blocks?.blocks ?? [];
  const firstStep = found.path[0]!;
  if (firstStep.kind !== "top") return doc;
  let parent: BlocklyBlockJson | undefined = topBlocks[firstStep.index];
  for (let i = 1; i < found.path.length - 1 && parent; i++) {
    const step = found.path[i]!;
    if (step.kind === "input") {
      parent = parent.inputs?.[step.inputName]?.[step.slot];
    } else if (step.kind === "next") {
      parent = parent.next?.[step.slot];
    }
  }
  if (!parent) return doc;

  if (lastStep.kind === "input" && parent.inputs?.[lastStep.inputName]) {
    if (nextSibling) {
      parent.inputs[lastStep.inputName]![lastStep.slot] = nextSibling;
    } else {
      delete parent.inputs[lastStep.inputName]![lastStep.slot];
      if (!parent.inputs[lastStep.inputName]!.block && !parent.inputs[lastStep.inputName]!.shadow) {
        delete parent.inputs[lastStep.inputName];
      }
    }
  } else if (lastStep.kind === "next" && parent.next) {
    if (nextSibling) {
      parent.next[lastStep.slot] = nextSibling;
    } else {
      delete parent.next[lastStep.slot];
      if (!parent.next.block && !parent.next.shadow) {
        delete parent.next;
      }
    }
  }
  return doc;
}

function reassignBlockIds(block: BlocklyBlockJson): void {
  block.id = nextId("dup");
  if (block.inputs) {
    for (const inp of Object.values(block.inputs)) {
      if (inp.block) reassignBlockIds(inp.block);
      if (inp.shadow) reassignBlockIds(inp.shadow);
    }
  }
  if (block.next?.block) reassignBlockIds(block.next.block);
  if (block.next?.shadow) reassignBlockIds(block.next.shadow);
}

/**
 * Duplicate a statement block in canonical Blockly JSON with fresh unique IDs
 * and insert the clone immediately after the original in its `.next` chain.
 */
export function duplicateBlockInJson(
  docJson: BlocklyWorkspaceJson,
  targetBlockId: string,
): { doc: BlocklyWorkspaceJson; duplicatedId: string } {
  if (parseSyntheticFieldId(targetBlockId, docJson)) {
    throw new Error(`json_patch_helpers: cannot duplicate synthetic RM attribute "${targetBlockId}"`);
  }
  const { doc, block } = cloneAndFind(docJson, targetBlockId);
  if (block.type === "composition" || block.extraState?.instanceRoot === true) {
    throw new Error(`json_patch_helpers: cannot duplicate root block "${targetBlockId}"`);
  }
  const clone = structuredClone(block);
  delete clone.next;
  reassignBlockIds(clone);
  const existingNext = block.next;
  if (existingNext) clone.next = existingNext;
  block.next = { block: clone };
  return { doc, duplicatedId: clone.id! };
}
