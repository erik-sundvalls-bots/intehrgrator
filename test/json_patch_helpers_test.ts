import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  acceptAiSuggestion,
  clearMapping,
  deleteBlockInJson,
  duplicateBlockInJson,
  isComplexMapping,
  readLeafMappingFromJson,
  rejectAiSuggestion,
  setCodedTextSourceBinding,
  setFieldInBlocklyJson,
  setLiteralValue,
  setSimpleExpression,
  setSourceBinding,
  setTerminologyBinding,
  switchTextSlotRmTypeInJson,
} from "@intehrgrator/core/json_patch_helpers.ts";
import {
  type BlocklyWorkspaceJson,
  extractSlice,
  indexDocument,
} from "@intehrgrator/core/slice_engine.ts";
import { extractModelFromBlocklyJson } from "@intehrgrator/workbench/blockly_sync.ts";
import { generateTypeScript } from "@intehrgrator/core/codegen/mod.ts";
import { generateSkeletonFromWebTemplate } from "@intehrgrator/core/skeleton/generate_skeleton.ts";
import { createEmptyModel } from "@intehrgrator/core/mapping_model/mod.ts";
import { Blockly } from "@intehrgrator/blockly/blockly_core.ts";
import { initBlocklyGenerators } from "@intehrgrator/blockly/mod.ts";

const MHV1_MAPPING_URL = new URL(
  "./fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
  import.meta.url,
);
const MHV1_WT_URL = new URL(
  "./fixtures/Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.wt.json",
  import.meta.url,
);

function assertLoadsInHeadlessBlockly(doc: BlocklyWorkspaceJson, targetId: string): string[] {
  initBlocklyGenerators();
  const { sliceJson } = extractSlice(doc, targetId);
  const ws = new Blockly.Workspace();
  Blockly.Events.disable();
  try {
    Blockly.serialization.workspaces.load(sliceJson as Record<string, unknown>, ws);
    const types = ws.getAllBlocks(false).map((b) => b.type);
    assert(types.length > 0, "expected loaded blocks in headless workspace");
    return types;
  } finally {
    ws.dispose();
    Blockly.Events.enable();
  }
}

Deno.test("json_patch_helpers: source binding, literal, terminology, and verifiable simple expressions load in Blockly and pass codegen on MHV1", async () => {
  const doc = JSON.parse(await Deno.readTextFile(MHV1_MAPPING_URL)) as BlocklyWorkspaceJson;
  const wt = await Deno.readTextFile(MHV1_WT_URL);
  const { skeleton, templateId } = generateSkeletonFromWebTemplate(wt);
  const idx = indexDocument(doc);

  const elements = [...idx.nodes.values()].filter((n) => n.type === "element" && n.status !== "ai-draft");
  assert(elements.length >= 6, "expected >=6 elements in MHV1");
  const [elSrc, elLit, elTerm, elScale, elTrim, elConcat, elFallback] = elements;

  // 1. Source binding
  let next = setSourceBinding(doc, elSrc.id, "$.patient.notes", "DV_TEXT");
  let types = assertLoadsInHeadlessBlockly(next, elSrc.id);
  assert(types.includes("source_query"), `expected source_query in ${types}`);
  assertEquals(indexDocument(next).nodes.get(elSrc.id)?.status, "mapped");

  // 2. Datatype-aware literal
  next = setLiteralValue(next, elLit.id, "DV_QUANTITY", 72.5);
  types = assertLoadsInHeadlessBlockly(next, elLit.id);
  assert(types.includes("dv_quantity") && types.includes("math_number"));
  assertEquals(indexDocument(next).nodes.get(elLit.id)?.status, "mapped");

  // 3. Terminology binding
  next = setTerminologyBinding(next, elTerm.id, "SNOMED-CT", "271649006", "Systolic blood pressure");
  types = assertLoadsInHeadlessBlockly(next, elTerm.id);
  assert(types.includes("dv_coded_text") && types.includes("code_phrase"));
  assertEquals(indexDocument(next).nodes.get(elTerm.id)?.status, "mapped");

  // 4. Simple expressions (verifiable Blockly primitives only)
  next = setSimpleExpression(
    next,
    elScale.id,
    { kind: "scale_offset", sourcePath: "$.weight_g", multiplier: 0.001, offset: 0 },
    "DV_QUANTITY",
  );
  types = assertLoadsInHeadlessBlockly(next, elScale.id);
  assert(types.includes("math_arithmetic") && types.includes("source_query_number"));

  next = setSimpleExpression(next, elTrim.id, { kind: "trim", sourcePath: "$.raw_note" }, "DV_TEXT");
  types = assertLoadsInHeadlessBlockly(next, elTrim.id);
  assert(types.includes("text_trim") && types.includes("source_query"));

  next = setSimpleExpression(
    next,
    elConcat.id,
    {
      kind: "concat",
      parts: [
        { kind: "source", path: "$.first" },
        { kind: "literal", text: " " },
        { kind: "source", path: "$.last" },
      ],
    },
    "DV_TEXT",
  );
  types = assertLoadsInHeadlessBlockly(next, elConcat.id);
  assert(types.includes("text_join"));

  next = setSimpleExpression(
    next,
    elFallback.id,
    { kind: "fallback", sourcePath: "$.opt_note", fallbackValue: "N/A", returnType: "string" },
    "DV_TEXT",
  );
  types = assertLoadsInHeadlessBlockly(next, elFallback.id);
  assert(types.includes("logic_ternary") && types.includes("logic_compare"));

  // 5. Shared field patch & clearMapping
  next = setFieldInBlocklyJson(next, elSrc.id, "NAME", "Patched Element Name");
  assertEquals(indexDocument(next).nodes.get(elSrc.id)?.label, "Patched Element Name");

  const cleared = clearMapping(next, elSrc.id);
  assert(indexDocument(cleared).nodes.get(elSrc.id)?.status !== "mapped");

  // 6. Headless model extraction & TypeScript codegen succeed on patched MHV1.
  const extract = extractModelFromBlocklyJson(next, skeleton);
  const ts = generateTypeScript(
    {
      ...createEmptyModel(templateId),
      slots: extract.slots,
      loops: extract.loops,
      optionalRm: extract.optionalRm,
      instanceEncodings: extract.instanceEncodings,
      functions: extract.functions,
      includes: extract.includes,
    },
    skeleton,
  );
  assert(ts.includes("$.patient.notes"), "generated TS must include patched source path");
  assert(ts.includes("271649006"), "generated TS must include patched terminology code");
});

Deno.test("json_patch_helpers: acceptAiSuggestion and rejectAiSuggestion work on single tiles and bulk subtrees", async () => {
  const doc = JSON.parse(await Deno.readTextFile(MHV1_MAPPING_URL)) as BlocklyWorkspaceJson;
  const idx = indexDocument(doc);
  const compId = idx.compositionId!;
  assertEquals(idx.nodes.get(compId)?.counts.aiDraftLeaves, 13);

  // Accept one AI-draft leaf.
  const aiLeaf = [...idx.nodes.values()].find((n) => n.type === "element" && n.hasAiDraft)!;
  const afterOneAccept = acceptAiSuggestion(doc, aiLeaf.id);
  const idxOne = indexDocument(afterOneAccept);
  assertEquals(idxOne.nodes.get(aiLeaf.id)?.status, "mapped");
  assertEquals(idxOne.nodes.get(compId)?.counts.aiDraftLeaves, 12);

  // Bulk accept all remaining AI drafts across the whole composition.
  const afterBulkAccept = acceptAiSuggestion(afterOneAccept, compId, { recursive: true });
  const idxBulk = indexDocument(afterBulkAccept);
  assertEquals(idxBulk.nodes.get(compId)?.counts.aiDraftLeaves, 0);
  assertEquals(idxBulk.nodes.get(compId)?.counts.mappedLeaves, 13);

  // Reject one AI-draft leaf from original doc.
  const afterReject = rejectAiSuggestion(doc, aiLeaf.id);
  const idxRej = indexDocument(afterReject);
  assertEquals(idxRej.nodes.get(aiLeaf.id)?.hasAiDraft, false);
  assert(idxRej.nodes.get(aiLeaf.id)?.status !== "mapped");
  assertEquals(idxRej.nodes.get(compId)?.counts.aiDraftLeaves, 12);
});

Deno.test("json_patch_helpers: isComplexMapping guardrail detects complex Blockly trees and allows simple ones", () => {
  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "element",
          id: "el_simple",
          fields: { NAME: "Simple", VALUE_RM_TYPE: "DV_TEXT" },
          inputs: {
            VALUE: {
              block: {
                type: "dv_text",
                id: "dv_1",
                inputs: {
                  FLD_value: {
                    block: { type: "source_query", id: "sq_1", fields: { EXPRESSION: "$.a" } },
                  },
                },
              },
            },
          },
        },
        {
          type: "element",
          id: "el_complex_dt",
          fields: { NAME: "Decision Table", VALUE_RM_TYPE: "DV_TEXT" },
          inputs: {
            VALUE: {
              block: {
                type: "dv_text",
                id: "dv_2",
                inputs: {
                  FLD_value: {
                    block: { type: "decision_table_eval", id: "dt_1" },
                  },
                },
              },
            },
          },
        },
        {
          type: "element",
          id: "el_complex_if",
          fields: { NAME: "Compound Logic", VALUE_RM_TYPE: "DV_TEXT" },
          inputs: {
            VALUE: {
              block: {
                type: "dv_text",
                id: "dv_3",
                inputs: {
                  FLD_value: {
                    block: {
                      type: "logic_ternary",
                      id: "tern_1",
                      inputs: {
                        IF: { block: { type: "logic_operation", id: "op_1", fields: { OP: "AND" } } },
                        THEN: { block: { type: "text", id: "t1", fields: { TEXT: "yes" } } },
                        ELSE: { block: { type: "text", id: "t2", fields: { TEXT: "no" } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    },
  };

  assertEquals(isComplexMapping(doc, "el_simple").complex, false);
  assertEquals(isComplexMapping(doc, "el_complex_dt").complex, true);
  assertEquals(isComplexMapping(doc, "el_complex_if").complex, true);
});

Deno.test("json_patch_helpers: readLeafMappingFromJson extracts real paths/units/literals/codes and setQuantityUnits preserves magnitude", async () => {
  const { readLeafMappingFromJson, setQuantityUnits } = await import(
    "@intehrgrator/core/json_patch_helpers.ts"
  );
  const doc = JSON.parse(await Deno.readTextFile(MHV1_MAPPING_URL)) as BlocklyWorkspaceJson;
  const idx = indexDocument(doc);

  // Real MHV1 AI-draft Weight (DV_QUANTITY) should read both source path and "kg" units.
  const weightEl = [...idx.nodes.values()].find(
    (n) => n.type === "element" && n.hasAiDraft && n.valueRmType === "DV_QUANTITY",
  );
  assert(weightEl !== undefined, "expected DV_QUANTITY AI draft (Weight) in MHV1");
  const weightState = readLeafMappingFromJson(doc, weightEl.id);
  assertEquals(weightState.kind, "source");
  assert(Boolean(weightState.sourcePath), `expected real sourcePath on Weight, got ${JSON.stringify(weightState)}`);
  assertEquals(weightState.units, "kg");

  // Pick a fresh element and verify round-trip for source + units, setQuantityUnits, literal + units, and terminology.
  const targetEl = [...idx.nodes.values()].find((n) => n.type === "element" && !n.hasAiDraft)!;

  const withSrc = setSourceBinding(doc, targetEl.id, "$.vitals.weight", "DV_QUANTITY", "kg");
  assertEquals(readLeafMappingFromJson(withSrc, targetEl.id), {
    kind: "source",
    sourcePath: "$.vitals.weight",
    units: "kg",
  });

  const withUpdatedUnits = setQuantityUnits(withSrc, targetEl.id, "lb");
  assertEquals(readLeafMappingFromJson(withUpdatedUnits, targetEl.id), {
    kind: "source",
    sourcePath: "$.vitals.weight",
    units: "lb",
  });

  const withLit = setLiteralValue(doc, targetEl.id, "DV_QUANTITY", 74.5, "kg");
  assertEquals(readLeafMappingFromJson(withLit, targetEl.id), {
    kind: "literal",
    literalValue: "74.5",
    units: "kg",
  });

  const withTerm = setTerminologyBinding(doc, targetEl.id, "local", "at0010", "Daily");
  assertEquals(readLeafMappingFromJson(withTerm, targetEl.id), {
    kind: "terminology",
    codeSystem: "local",
    code: "at0010",
    display: "Daily",
  });
});

Deno.test("Phase B (#36): RM-attribute synthetic leaves support readLeafMappingFromJson, acceptAiSuggestion, rejectAiSuggestion, and setSourceBinding", async () => {
  const { readLeafMappingFromJson } = await import("@intehrgrator/core/json_patch_helpers.ts");
  const doc = JSON.parse(await Deno.readTextFile(MHV1_MAPPING_URL)) as BlocklyWorkspaceJson;
  const idx = indexDocument(doc);
  const compId = idx.compositionId!;

  const composer = [...idx.nodes.values()].find((n) => n.type === "rm_attribute" && n.label === "Composer")!;
  assert(composer !== undefined, "expected Composer RM-attribute leaf in MHV1");
  assertEquals(composer.hasAiDraft, true);

  const readBefore = readLeafMappingFromJson(doc, composer.id);
  assertEquals(readBefore.kind, "source");
  assert(
    readBefore.sourcePath?.includes("composer|name"),
    `expected composer|name path, got ${readBefore.sourcePath}`,
  );

  // Accept AI draft on Composer -> mapped, aiDraftLeaves drops from 13 to 12.
  const accepted = acceptAiSuggestion(doc, composer.id);
  const idxAccepted = indexDocument(accepted);
  assertEquals(idxAccepted.nodes.get(composer.id)?.status, "mapped");
  assertEquals(idxAccepted.nodes.get(composer.id)?.hasAiDraft, false);
  assertEquals(idxAccepted.nodes.get(compId)?.counts.aiDraftLeaves, 12);

  // Reject AI draft on Composer -> cleared, aiDraftLeaves drops from 13 to 12.
  const rejected = rejectAiSuggestion(doc, composer.id);
  const idxRejected = indexDocument(rejected);
  assertEquals(idxRejected.nodes.get(compId)?.counts.aiDraftLeaves, 12);

  // Re-bind Event time RM attribute via setSourceBinding.
  const eventTime = [...idx.nodes.values()].find((n) => n.type === "rm_attribute" && n.label === "Event time")!;
  assert(eventTime !== undefined, "expected Event time RM-attribute leaf in MHV1");
  const rebound = setSourceBinding(doc, eventTime.id, "$.visit.timestamp", "DV_DATE_TIME");
  assertEquals(readLeafMappingFromJson(rebound, eventTime.id), {
    kind: "source",
    sourcePath: "$.visit.timestamp",
  });
});

Deno.test("json_patch_helpers: openEHR ELEMENT null_flavour supports capability check, set/read, mutual exclusivity, and slice_engine status", async () => {
  const {
    canHaveNullFlavour,
    canHaveNullReason,
    readLeafMappingFromJson,
    setNullFlavour,
  } = await import("@intehrgrator/core/json_patch_helpers.ts");

  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "element",
          id: "el_bp",
          fields: { NAME: "Systolic", SLOT_ID: "bp/systolic", VALUE_RM_TYPE: "DV_QUANTITY", MANDATORY: "1" },
          inputs: {
            VALUE: {
              block: {
                type: "dv_quantity",
                id: "dv_qty",
                fields: { NAME: "Quantity", RM_TYPE: "DV_QUANTITY" },
                inputs: {
                  FLD_magnitude: {
                    block: { type: "source_query_number", id: "sq_1", fields: { EXPRESSION: "$.sys" } },
                  },
                  FLD_units: {
                    block: { type: "text", id: "u_1", fields: { TEXT: "mm[Hg]" } },
                  },
                },
              },
            },
          },
        },
        {
          type: "element",
          id: "el_prohibited",
          extraState: {
            prohibited: [{ name: "null_flavour", rm: { min: 0, max: 1 }, effective: { min: 0, max: 0 } }],
          },
          fields: { NAME: "Locked", VALUE_RM_TYPE: "DV_TEXT" },
        },
        {
          type: "json_value",
          id: "jv_1",
          fields: { NAME: "legacyField" },
        },
      ],
    },
  };

  assertEquals(canHaveNullFlavour(doc, "el_bp"), true);
  assertEquals(canHaveNullReason(doc, "el_bp"), true);
  assertEquals(canHaveNullFlavour(doc, "el_prohibited"), false);
  assertEquals(canHaveNullReason(doc, "el_prohibited"), false);
  assertEquals(canHaveNullFlavour(doc, "jv_1"), false);

  // Set null flavour + optional null reason -> clears magnitude binding (keeps DV_QUANTITY units scaffold) and adds OPT_null_flavour/OPT_null_reason.
  const withNf = setNullFlavour(doc, "el_bp", "253", "Patient declined cuff");
  const readNf = readLeafMappingFromJson(withNf, "el_bp");
  assertEquals(readNf, {
    kind: "null_flavour",
    nullFlavourCode: "253",
    nullFlavourRubric: "unknown",
    nullReason: "Patient declined cuff",
    units: "mm[Hg]",
  });

  // slice_engine marks ELEMENT with null_flavour as mapped (not mandatory-missing) with a readable summary.
  const idxNf = indexDocument(withNf);
  const elNode = idxNf.nodes.get("el_bp")!;
  assertEquals(elNode.status, "mapped");
  assertEquals(elNode.mappingSummary, "∅ unknown (253) — Patient declined cuff");

  // Switching back to a source binding removes OPT_null_flavour and OPT_null_reason (openEHR Inv_null_flavour_indicated).
  const backToSource = setSourceBinding(withNf, "el_bp", "$.vitals.sys", "DV_QUANTITY");
  const readBack = readLeafMappingFromJson(backToSource, "el_bp");
  assertEquals(readBack, { kind: "source", sourcePath: "$.vitals.sys", units: "mm[Hg]" });
  const rawEl = backToSource.blocks.blocks[0]!;
  assertEquals(rawEl.inputs?.OPT_null_flavour, undefined);
  assertEquals(rawEl.inputs?.OPT_null_reason, undefined);
  assertEquals(rawEl.extraState?.extras, undefined);

  // clearMapping also clears OPT_null_flavour and OPT_null_reason.
  const cleared = clearMapping(withNf, "el_bp");
  assertEquals(readLeafMappingFromJson(cleared, "el_bp"), { kind: "empty", units: "mm[Hg]" });
  assertEquals(indexDocument(cleared).nodes.get("el_bp")?.status, "mandatory-missing");
});

Deno.test("switchTextSlotRmTypeInJson, setCodedTextSourceBinding, and indexDocument keep DV_CODED_TEXT visible on DV_TEXT slots", () => {
  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp_1",
          fields: { NAME: "Vitals", RM_TYPE: "COMPOSITION" },
          inputs: {
            ATTR_content: {
              block: {
                type: "element",
                id: "el_diag",
                fields: {
                  NAME: "Problem/Diagnosis name",
                  VALUE_RM_TYPE: "DV_TEXT",
                  SLOT_ID: "vitals//diag/value",
                  MANDATORY: "1",
                },
                inputs: {
                  VALUE: {
                    block: {
                      type: "dv_text",
                      id: "dv_1",
                      fields: { NAME: "Text", RM_TYPE: "DV_TEXT", SLOT_ID: "vitals//diag/value" },
                      inputs: {
                        FLD_value: {
                          block: { type: "source_query", id: "sq_1", fields: { EXPRESSION: "$.diagnosis.display" } },
                        },
                      },
                    },
                  },
                },
                next: {
                  block: {
                    type: "element",
                    id: "el_locked_coded",
                    fields: { NAME: "Position", VALUE_RM_TYPE: "DV_CODED_TEXT" },
                    inputs: {
                      VALUE: {
                        block: { type: "dv_coded_text", id: "dv_2", fields: { NAME: "Coded Text", RM_TYPE: "DV_CODED_TEXT" } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    },
  };

  // Switch template DV_TEXT slot to DV_CODED_TEXT -> preserves FLD_value, adds code_phrase, keeps templateValueRmType = DV_TEXT.
  const coded = switchTextSlotRmTypeInJson(doc, "el_diag", "DV_CODED_TEXT");
  const idxCoded = indexDocument(coded);
  assertEquals(idxCoded.nodes.get("el_diag")?.valueRmType, "DV_CODED_TEXT");
  assertEquals(idxCoded.nodes.get("el_diag")?.templateValueRmType, "DV_TEXT");

  // Bind dynamic code_string and constant terminology_id without losing display text.
  const bound = setCodedTextSourceBinding(coded, "el_diag", {
    valueExpr: "$.diagnosis.display",
    codeExpr: "$.diagnosis.code",
    terminologyExpr: "ICD-10",
  });
  assertEquals(readLeafMappingFromJson(bound, "el_diag"), {
    kind: "source",
    sourcePath: "$.diagnosis.display",
    codeSourcePath: "$.diagnosis.code",
    codeSystem: "ICD-10",
  });

  // Switch back to DV_TEXT -> preserves FLD_value and reports DV_TEXT again.
  const backPlain = switchTextSlotRmTypeInJson(bound, "el_diag", "DV_TEXT");
  assertEquals(indexDocument(backPlain).nodes.get("el_diag")?.valueRmType, "DV_TEXT");
  assertEquals(readLeafMappingFromJson(backPlain, "el_diag"), {
    kind: "source",
    sourcePath: "$.diagnosis.display",
  });

  // Template-mandated DV_CODED_TEXT slot cannot be downgraded to DV_TEXT.
  assertThrows(() => switchTextSlotRmTypeInJson(doc, "el_locked_coded", "DV_TEXT"));
});

Deno.test("deleteBlockInJson heals statement chains (refusing root) and duplicateBlockInJson clones with fresh IDs", () => {
  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp_root",
          fields: { NAME: "Vitals", RM_TYPE: "COMPOSITION" },
          inputs: {
            ATTR_content: {
              block: {
                type: "element",
                id: "el_1",
                fields: { NAME: "First", VALUE_RM_TYPE: "DV_TEXT" },
                next: {
                  block: {
                    type: "element",
                    id: "el_2",
                    fields: { NAME: "Second", VALUE_RM_TYPE: "DV_TEXT" },
                  },
                },
              },
            },
          },
        },
      ],
    },
  };

  assertThrows(() => deleteBlockInJson(doc, "comp_root"));

  const { doc: duped, duplicatedId } = duplicateBlockInJson(doc, "el_1");
  assert(duplicatedId !== "el_1");
  const idxDup = indexDocument(duped);
  assertEquals(idxDup.nodes.get("comp_root")?.children, ["el_1", duplicatedId, "el_2"]);

  const afterDel = deleteBlockInJson(duped, "el_1");
  const idxAfterDel = indexDocument(afterDel);
  assertEquals(idxAfterDel.nodes.get("comp_root")?.children, [duplicatedId, "el_2"]);
  assertEquals(idxAfterDel.nodes.has("el_1"), false);
});

