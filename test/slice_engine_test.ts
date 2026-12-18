import { assert, assertEquals } from "@std/assert";
import {
  type BlocklyWorkspaceJson,
  computeAdaptiveSliceTarget,
  countSubtreeBlocks,
  extractSlice,
  graftSlice,
  indexDocument,
  SLICE_NODE_THRESHOLD,
} from "@intehrgrator/core/slice_engine.ts";
import {
  extractModelFromBlocklyJson,
  scaffoldBlocklyFromSkeleton,
} from "@intehrgrator/workbench/blockly_sync.ts";
import { generateTypeScript } from "@intehrgrator/core/codegen/mod.ts";
import {
  filterSkeletonMandatoryOnly,
  generateSkeletonFromWebTemplate,
} from "@intehrgrator/core/skeleton/generate_skeleton.ts";
import { createEmptyModel } from "@intehrgrator/core/mapping_model/mod.ts";
import { Blockly } from "@intehrgrator/blockly/blockly_core.ts";
import { initBlocklyGenerators } from "@intehrgrator/blockly/mod.ts";
import { WorkbenchController } from "@intehrgrator/workbench/controller.ts";

const MHV1_MAPPING_URL = new URL(
  "./fixtures/Obstetric-legacy-via-generic-entry/MHV1/mapping/mapping.blockly.json",
  import.meta.url,
);
const MHV1_WT_URL = new URL(
  "./fixtures/Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.wt.json",
  import.meta.url,
);

async function loadMhv1MappingJson(): Promise<BlocklyWorkspaceJson> {
  return JSON.parse(await Deno.readTextFile(MHV1_MAPPING_URL)) as BlocklyWorkspaceJson;
}

Deno.test("indexDocument indexes real MHV1 mapping fast and accurately", async () => {
  const doc = await loadMhv1MappingJson();
  const t0 = performance.now();
  const idx = indexDocument(doc);
  const elapsedMs = performance.now() - t0;

  assertEquals(idx.totalBlocks, 1801);
  assert(idx.compositionId !== null, "expected COMPOSITION root");
  assert(idx.nodes.size > 300, `expected >300 structural nodes, got ${idx.nodes.size}`);
  assert(elapsedMs < 150, `indexDocument took ${elapsedMs.toFixed(1)}ms (expected <150ms)`);

  const comp = idx.nodes.get(idx.compositionId!)!;
  assertEquals(comp.rmType, "COMPOSITION");
  assertEquals(comp.counts.totalLeaves, 549);
  assertEquals(comp.counts.aiDraftLeaves, 13, "MHV1 fixture has 13 AI-draft leaves (6 elements + 7 RM attributes)");
});

Deno.test("extractSlice and graftSlice round-trip losslessly on real MHV1 (including .next siblings)", async () => {
  const doc = await loadMhv1MappingJson();
  const idx = indexDocument(doc);

  // Pick a middle SECTION and a middle ENTRY that both have `.next` siblings.
  const sections = [...idx.nodes.values()].filter((n) => n.rmType === "SECTION");
  assert(sections.length >= 3, "expected multiple sections in MHV1");
  const midSection = sections[1];

  const entries = [...idx.nodes.values()].filter((n) =>
    n.rmType === "OBSERVATION" || n.rmType === "EVALUATION"
  );
  assert(entries.length >= 3, "expected multiple entries in MHV1");
  const midEntry = entries[1];

  for (const target of [midSection, midEntry]) {
    const { sliceJson, handle } = extractSlice(doc, target.id);
    // Outer .next must be severed from the slice root so siblings are not mounted.
    assertEquals(sliceJson.blocks?.blocks?.length, 1);
    assertEquals(sliceJson.blocks?.blocks?.[0]?.next, undefined);
    assertEquals(
      countSubtreeBlocks(sliceJson.blocks?.blocks?.[0]),
      target.subtreeBlockCount,
    );

    const grafted = graftSlice(doc, handle, sliceJson);
    assertEquals(grafted, doc);
  }
});

Deno.test("graftSlice preserves cross-slice variables and merges new/renamed variables", () => {
  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp_1",
          x: 10,
          y: 20,
          inputs: {
            ATTR_content: {
              block: {
                type: "observation",
                id: "obs_1",
                fields: { NAME: "Obs 1" },
                next: {
                  block: {
                    type: "observation",
                    id: "obs_2",
                    fields: { NAME: "Obs 2" },
                  },
                },
              },
            },
          },
        },
      ],
    },
    variables: [
      { id: "v_other", name: "usedInObs2" },
      { id: "v_shared", name: "oldName" },
    ],
  };

  const { sliceJson, handle } = extractSlice(doc, "obs_1");
  // Simulate Blockly dropping unused v_other, renaming v_shared, and adding v_new.
  sliceJson.variables = [
    { id: "v_shared", name: "renamedVar" },
    { id: "v_new", name: "addedInObs1" },
  ];
  sliceJson.blocks!.blocks![0].fields = { NAME: "Obs 1 Edited" };

  const grafted = graftSlice(doc, handle, sliceJson);
  const varMap = new Map((grafted.variables ?? []).map((v) => [v.id, v.name]));
  assertEquals(varMap.get("v_other"), "usedInObs2", "must never delete variables from other slices");
  assertEquals(varMap.get("v_shared"), "renamedVar", "must apply explicit variable renames");
  assertEquals(varMap.get("v_new"), "addedInObs1", "must append new variables");

  // Sibling obs_2 must still be attached via .next.
  const obs1 = grafted.blocks!.blocks![0].inputs!.ATTR_content.block!;
  assertEquals(obs1.fields?.NAME, "Obs 1 Edited");
  assertEquals(obs1.next?.block?.id, "obs_2");
});

Deno.test("extractSlice collapseUnmappedOptionalClusters collapses only unmapped optional clusters (4B)", () => {
  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "observation",
          id: "obs_1",
          inputs: {
            ATTR_data: {
              block: {
                type: "cluster",
                id: "cl_opt_unmapped",
                fields: { NAME: "Optional Unmapped", MANDATORY: "" },
                inputs: {
                  ATTR_items: {
                    block: {
                      type: "element",
                      id: "el_1",
                      fields: { NAME: "E1", MANDATORY: "" },
                    },
                  },
                },
                next: {
                  block: {
                    type: "cluster",
                    id: "cl_opt_mapped",
                    fields: { NAME: "Optional Mapped", MANDATORY: "" },
                    inputs: {
                      ATTR_items: {
                        block: {
                          type: "element",
                          id: "el_2",
                          fields: { NAME: "E2", MANDATORY: "" },
                          inputs: {
                            VALUE: {
                              block: {
                                type: "source_query",
                                id: "sq_1",
                                fields: { EXPRESSION: "$.x" },
                              },
                            },
                          },
                        },
                      },
                    },
                    next: {
                      block: {
                        type: "cluster",
                        id: "cl_mand",
                        fields: { NAME: "Mandatory Unmapped", MANDATORY: "1" },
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

  const { sliceJson, handle } = extractSlice(doc, "obs_1", {
    collapseUnmappedOptionalClusters: true,
  });
  assertEquals(handle.autoCollapsedIds, ["cl_opt_unmapped"]);
  const cl1 = sliceJson.blocks!.blocks![0].inputs!.ATTR_data.block!;
  const cl2 = cl1.next!.block!;
  const cl3 = cl2.next!.block!;
  assertEquals(cl1.collapsed, true);
  assertEquals(cl2.collapsed, undefined);
  assertEquals(cl3.collapsed, undefined);
});

Deno.test("computeAdaptiveSliceTarget picks ENTRY below threshold and falls back to CLUSTER above threshold (3B)", () => {
  // Build a synthetic ENTRY with 80 blocks containing a 20-block CLUSTER.
  const makeElements = (prefix: string, count: number) => {
    let head: Record<string, unknown> | undefined;
    let tail: Record<string, unknown> | undefined;
    for (let i = 0; i < count; i++) {
      const el: Record<string, unknown> = {
        type: "element",
        id: `${prefix}_el_${i}`,
        fields: { NAME: `El ${i}` },
      };
      if (!head) head = el;
      if (tail) tail.next = { block: el };
      tail = el;
    }
    return head;
  };

  const doc: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp",
          inputs: {
            ATTR_content: {
              block: {
                type: "observation",
                id: "small_obs",
                fields: { NAME: "Small Obs" },
                inputs: {
                  ATTR_data: {
                    block: {
                      type: "cluster",
                      id: "small_cl",
                      fields: { NAME: "Small Cl" },
                      inputs: {
                        ATTR_items: { block: makeElements("s", 5) as never },
                      },
                    },
                  },
                },
                next: {
                  block: {
                    type: "observation",
                    id: "big_obs",
                    fields: { NAME: "Big Obs" },
                    inputs: {
                      ATTR_data: {
                        block: {
                          type: "cluster",
                          id: "big_cl_a",
                          fields: { NAME: "Cluster A" },
                          inputs: {
                            ATTR_items: { block: makeElements("a", 40) as never },
                          },
                          next: {
                            block: {
                              type: "cluster",
                              id: "big_cl_b",
                              fields: { NAME: "Cluster B" },
                              inputs: {
                                ATTR_items: { block: makeElements("b", 40) as never },
                              },
                            },
                          },
                        },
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

  const idx = indexDocument(doc);
  assertEquals(computeAdaptiveSliceTarget(idx, "s_el_0", SLICE_NODE_THRESHOLD), "small_obs");
  assertEquals(computeAdaptiveSliceTarget(idx, "a_el_0", SLICE_NODE_THRESHOLD), "big_cl_a");
  assertEquals(computeAdaptiveSliceTarget(idx, "b_el_0", SLICE_NODE_THRESHOLD), "big_cl_b");
});

Deno.test("Invariant B: headless codegen from canonical MHV1 JSON matches direct workspace extraction byte-for-byte", async () => {
  const doc = await loadMhv1MappingJson();
  const wt = await Deno.readTextFile(MHV1_WT_URL);
  const { skeleton, templateId } = generateSkeletonFromWebTemplate(wt);

  const headlessExtract = extractModelFromBlocklyJson(doc, skeleton);
  const model = {
    ...createEmptyModel(templateId),
    slots: headlessExtract.slots,
    loops: headlessExtract.loops,
    optionalRm: headlessExtract.optionalRm,
    instanceEncodings: headlessExtract.instanceEncodings,
    functions: headlessExtract.functions,
    includes: headlessExtract.includes,
  };
  const ts1 = generateTypeScript(model, skeleton);
  assert(ts1.length > 500, "expected substantial generated TypeScript for MHV1");

  // Round-trip a slice and verify byte-identical TypeScript output.
  const idx = indexDocument(doc);
  const obs = [...idx.nodes.values()].find((n) => n.rmType === "OBSERVATION")!;
  const { sliceJson, handle } = extractSlice(doc, obs.id);
  const grafted = graftSlice(doc, handle, sliceJson);
  const headlessExtract2 = extractModelFromBlocklyJson(grafted, skeleton);
  const model2 = {
    ...createEmptyModel(templateId),
    slots: headlessExtract2.slots,
    loops: headlessExtract2.loops,
    optionalRm: headlessExtract2.optionalRm,
    instanceEncodings: headlessExtract2.instanceEncodings,
    functions: headlessExtract2.functions,
    includes: headlessExtract2.includes,
  };
  const ts2 = generateTypeScript(model2, skeleton);
  assertEquals(ts2, ts1);

  // Benchmark headless slice load (< 150ms for <=80-block slice).
  initBlocklyGenerators();
  const t0 = performance.now();
  const ws = new Blockly.Workspace();
  Blockly.Events.disable();
  try {
    Blockly.serialization.workspaces.load(sliceJson as Record<string, unknown>, ws);
    assert(ws.getAllBlocks(false).length <= 80);
  } finally {
    ws.dispose();
    Blockly.Events.enable();
  }
  const mountMs = performance.now() - t0;
  assert(mountMs < 150, `scoped slice headless load took ${mountMs.toFixed(1)}ms (expected <150ms)`);
});

Deno.test("Pre-scaffolding Full vs Sparse (mandatory only) produces expected node counts while preserving full Target schema", async () => {
  const wt = await Deno.readTextFile(MHV1_WT_URL);
  const { skeleton, templateId } = generateSkeletonFromWebTemplate(wt);

  const sparse = filterSkeletonMandatoryOnly(skeleton);
  const countNodes = (list: typeof skeleton): number =>
    list.reduce((sum, n) => sum + 1 + countNodes(n.children), 0);

  const fullCount = countNodes(skeleton);
  const sparseCount = countNodes(sparse);
  assert(fullCount > 1000, `expected >1000 full skeleton nodes on MHV1, got ${fullCount}`);
  assert(sparseCount < 30, `expected <30 mandatory-only nodes on MHV1, got ${sparseCount}`);
  assert(sparseCount >= 5, `expected root + mandatory RM attrs, got ${sparseCount}`);

  const sparseScaffold = scaffoldBlocklyFromSkeleton(skeleton, createEmptyModel(templateId), {
    scaffoldMode: "sparse",
  });
  const sparseIdx = indexDocument(sparseScaffold.blocklyState as BlocklyWorkspaceJson);
  assert(sparseIdx.compositionId !== null, "sparse scaffold must contain COMPOSITION");
  assert(sparseIdx.totalBlocks < 50, `expected compact sparse canvas, got ${sparseIdx.totalBlocks} blocks`);

  // WorkbenchController keeps full Target schema even when scaffoldMode === "sparse".
  const controller = new WorkbenchController();
  controller.loadTargetContent("mhv1-prenatal-visit.encounter.v1.wt.json", wt, undefined, "replace", "sparse");
  const state = controller.getState();
  assertEquals(state.scaffoldMode, "sparse");
  assertEquals(countNodes(state.skeleton), fullCount, "Target schema tab must retain full template");
});

Deno.test("indexDocument honest mandatory rollup: unmapped optional branches stay unmapped while active branches flag missing mandatory fields", async () => {
  const synthetic: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp_1",
          fields: { NAME: "Visit" },
          inputs: {
            ATTR_content: {
              block: {
                // Unmapped optional section containing a locally mandatory element -> stays unmapped.
                type: "section",
                id: "sec_opt_empty",
                fields: { NAME: "Optional Empty", MANDATORY: "" },
                inputs: {
                  ATTR_items: {
                    block: {
                      type: "element",
                      id: "el_local_mand",
                      fields: { NAME: "Local Mand", MANDATORY: "1" },
                    },
                  },
                },
                next: {
                  block: {
                    // Partially mapped optional section -> active, so missing mandatory child flags mandatory-missing.
                    type: "section",
                    id: "sec_opt_active",
                    fields: { NAME: "Optional Active", MANDATORY: "" },
                    inputs: {
                      ATTR_items: {
                        block: {
                          type: "element",
                          id: "el_mapped",
                          fields: { NAME: "Mapped", MANDATORY: "" },
                          inputs: {
                            VALUE: {
                              block: {
                                type: "source_query",
                                id: "sq_1",
                                fields: { EXPRESSION: "$.a" },
                              },
                            },
                          },
                          next: {
                            block: {
                              type: "element",
                              id: "el_active_mand",
                              fields: { NAME: "Missing Mand", MANDATORY: "1" },
                            },
                          },
                        },
                      },
                    },
                    next: {
                      block: {
                        // Unconditionally mandatory section -> active even when empty.
                        type: "section",
                        id: "sec_mand",
                        fields: { NAME: "Required Section", MANDATORY: "1" },
                        inputs: {
                          ATTR_items: {
                            block: {
                              type: "element",
                              id: "el_req_mand",
                              fields: { NAME: "Required Leaf", MANDATORY: "1" },
                            },
                          },
                        },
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

  const sIdx = indexDocument(synthetic);
  assertEquals(sIdx.nodes.get("sec_opt_empty")?.status, "unmapped");
  assertEquals(sIdx.nodes.get("sec_opt_empty")?.counts.mandatoryMissingLeaves, 0);
  assertEquals(sIdx.nodes.get("el_local_mand")?.status, "unmapped");

  assertEquals(sIdx.nodes.get("sec_opt_active")?.status, "mandatory-missing");
  assertEquals(sIdx.nodes.get("sec_opt_active")?.counts.mandatoryMissingLeaves, 1);
  assertEquals(sIdx.nodes.get("el_active_mand")?.status, "mandatory-missing");

  assertEquals(sIdx.nodes.get("sec_mand")?.status, "mandatory-missing");
  assertEquals(sIdx.nodes.get("sec_mand")?.counts.mandatoryMissingLeaves, 1);
  assertEquals(sIdx.nodes.get("el_req_mand")?.status, "mandatory-missing");
  assertEquals(sIdx.nodes.get("comp_1")?.counts.mandatoryMissingLeaves, 2);

  // Verify on real MHV1: unmapped optional "Previous pregnancies and child birth details" stays calm unmapped, not mandatory-missing.
  const mhv1 = await loadMhv1MappingJson();
  const idx = indexDocument(mhv1);
  const prevPreg = [...idx.nodes.values()].find(
    (n) => n.rmType === "SECTION" && n.label === "Previous pregnancies and child birth details",
  );
  assert(prevPreg !== undefined, "expected Previous pregnancies and child birth details section in MHV1");
  assertEquals(prevPreg.status, "unmapped");
  assertEquals(prevPreg.counts.mandatoryMissingLeaves, 0);

  const comp = idx.nodes.get(idx.compositionId!)!;
  assert(
    comp.counts.mandatoryMissingLeaves > 0 && comp.counts.mandatoryMissingLeaves < comp.counts.totalLeaves,
    `expected genuine MHV1 mandatory-missing count between 1 and ${comp.counts.totalLeaves - 1}, got ${comp.counts.mandatoryMissingLeaves}`,
  );
});

Deno.test("Phase B (#36): indexDocument surfaces RM-attribute AI reviews, aiAuthor markers, and normalized validation errors", async () => {
  const mhv1 = await loadMhv1MappingJson();
  const idx = indexDocument(mhv1);
  const rmAttrDrafts = [...idx.nodes.values()].filter(
    (n) => n.type === "rm_attribute" && n.hasAiDraft,
  );
  assertEquals(rmAttrDrafts.length, 7, "MHV1 has 7 non-ELEMENT AI-draft RM attributes");
  const labels = new Set(rmAttrDrafts.map((n) => n.label));
  for (
    const expected of [
      "Category",
      "Composer",
      "Setting",
      "Start time",
      "Health care facility",
      "Event time",
      "History origin",
    ]
  ) {
    assert(labels.has(expected), `expected RM-attribute AI draft "${expected}" in ${[...labels]}`);
  }

  // Verify aiAuthor extraction + normalized openEHR validation error path matching.
  const synthetic: BlocklyWorkspaceJson = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "composition",
          id: "comp_v",
          fields: { NAME: "Encounter" },
          inputs: {
            ATTR_content: {
              block: {
                type: "observation",
                id: "obs_v",
                fields: { NAME: "Weight", SLOT_ID: "/content[openEHR-EHR-OBSERVATION.body_weight.v2]" },
                inputs: {
                  ATTR_data: {
                    block: {
                      type: "element",
                      id: "el_v",
                      fields: {
                        NAME: "Weight",
                        VALUE_RM_TYPE: "DV_QUANTITY",
                        SLOT_ID: "/content[openEHR-EHR-OBSERVATION.body_weight.v2]/data[at0002]/events[at0003]/data[at0001]/items[at0004]",
                      },
                      inputs: {
                        VALUE: {
                          block: {
                            type: "dv_quantity",
                            id: "dvq_v",
                            inputs: {
                              FLD_magnitude: {
                                block: {
                                  type: "source_query_number",
                                  id: "sq_v",
                                  fields: { EXPRESSION: "$.weight" },
                                  data: JSON.stringify({
                                    aiAuthor: { by: "Claude", origin: "chat", at: "2026-01-01T00:00:00Z" },
                                  }),
                                },
                              },
                            },
                          },
                        },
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

  const errPath =
    "/content[openEHR-EHR-OBSERVATION.body_weight.v2]/data[at0002]/events[at0003]/data[at0001]/items[at0004]/value/magnitude";
  const vIdx = indexDocument(synthetic, new Set([errPath]));
  const elNode = vIdx.nodes.get("el_v")!;
  assertEquals(elNode.aiAuthor, "Claude", "expected aiAuthor read from expression block.data");
  assertEquals(elNode.status, "validation-error", "expected /value/magnitude error path to highlight owning ELEMENT");
  assertEquals(vIdx.nodes.get("obs_v")?.status, "validation-error");
  assertEquals(vIdx.nodes.get("comp_v")?.counts.validationErrorLeaves, 1);
});

Deno.test("Issue #42: readable formulas, logicKind, control-flow headers, helpers, and wrapper slicing", () => {
  const doc: BlocklyWorkspaceJson = {
    variables: [{ id: "var_total", name: "total" }],
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "default_context_map",
          id: "defaults_1",
          extraState: { itemCount: 0, targets: [] },
          fields: {},
        },
        {
          type: "procedures_defreturn",
          id: "fn_clean",
          fields: { NAME: "clean_text" },
          extraState: { params: [{ name: "raw", id: "p1" }] },
          inputs: {
            STACK: {
              block: {
                type: "for_each_list",
                id: "fn_internal_loop",
                fields: { VAR: "x" },
              },
            },
          },
        },
        {
          type: "composition",
          id: "comp_42",
          fields: { NAME: "Clinical Visit" },
          inputs: {
            ATTR_content: {
              block: {
                type: "section",
                id: "sec_42",
                fields: { NAME: "General" },
                inputs: {
                  ATTR_items: {
                    block: {
                      type: "for_each_list",
                      id: "loop_42",
                      fields: { VAR: "med" },
                      inputs: {
                        LIST: {
                          block: {
                            type: "source_query_node",
                            id: "sq_meds",
                            fields: { EXPRESSION: "$.medications" },
                          },
                        },
                        DO: {
                          block: {
                            type: "observation",
                            id: "obs_42",
                            fields: { NAME: "Medication" },
                            inputs: {
                              ATTR_data: {
                                block: {
                                  type: "include_when",
                                  id: "cond_42",
                                  inputs: {
                                    WHEN: {
                                      block: {
                                        type: "logic_compare",
                                        id: "cmp_42",
                                        fields: { OP: "NEQ" },
                                        inputs: {
                                          A: { block: { type: "source_query", fields: { EXPRESSION: "$.smoking" } } },
                                          B: { block: { type: "text", fields: { TEXT: "never" } } },
                                        },
                                      },
                                    },
                                    DO: {
                                      block: {
                                        type: "element",
                                        id: "el_formula",
                                        fields: { NAME: "Body weight", VALUE_RM_TYPE: "DV_QUANTITY" },
                                        inputs: {
                                          VALUE: {
                                            block: {
                                              type: "dv_quantity",
                                              id: "dvq_42",
                                              inputs: {
                                                FLD_magnitude: {
                                                  block: {
                                                    type: "math_arithmetic",
                                                    id: "math_42",
                                                    fields: { OP: "MULTIPLY" },
                                                    inputs: {
                                                      A: { block: { type: "source_query_number", fields: { EXPRESSION: "$.weight_g" } } },
                                                      B: { block: { type: "math_number", fields: { NUM: 0.001 } } },
                                                    },
                                                  },
                                                },
                                              },
                                            },
                                          },
                                        },
                                        next: {
                                          block: {
                                            type: "element",
                                            id: "el_table",
                                            fields: { NAME: "Risk score", VALUE_RM_TYPE: "DV_TEXT" },
                                            inputs: {
                                              VALUE: {
                                                block: {
                                                  type: "decision_table",
                                                  id: "dt_42",
                                                  fields: { NAME: "ObstetricRisk", OUTPUT: "level" },
                                                },
                                              },
                                            },
                                            next: {
                                              block: {
                                                type: "element",
                                                id: "el_fn",
                                                fields: { NAME: "Care note", VALUE_RM_TYPE: "DV_TEXT" },
                                                inputs: {
                                                  VALUE: {
                                                    block: {
                                                      type: "procedures_callreturn",
                                                      id: "call_42",
                                                      extraState: { name: "clean_text" },
                                                      inputs: {
                                                        ARG0: { block: { type: "source_query", fields: { EXPRESSION: "$.note" } } },
                                                      },
                                                    },
                                                  },
                                                },
                                                next: {
                                                  block: {
                                                    type: "element",
                                                    id: "el_var",
                                                    fields: { NAME: "Total", VALUE_RM_TYPE: "DV_COUNT" },
                                                    inputs: {
                                                      VALUE: {
                                                        block: {
                                                          type: "variables_get",
                                                          id: "vg_42",
                                                          fields: { VAR: { id: "var_total" } },
                                                        },
                                                      },
                                                    },
                                                  },
                                                },
                                              },
                                            },
                                          },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            },
                          },
                        },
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

  const idx = indexDocument(doc);
  assertEquals(idx.roots, ["comp_42"], "function-internal loops must not leak into DocumentIndex.roots");
  assertEquals(idx.helpers.length, 2, "expected default_context_map and clean_text in helpers");
  assertEquals(idx.helpers[0].kind, "defaults");
  assertEquals(idx.helpers[0].id, "defaults_1");
  assertEquals(idx.helpers[1].kind, "function");
  assertEquals(idx.helpers[1].name, "clean_text");
  assertEquals(idx.helpers[1].params, ["raw"]);

  // Control-flow labels + wrapper-preserving adaptive slicing.
  assertEquals(idx.nodes.get("loop_42")?.label, "for each med in $.medications");
  assertEquals(idx.nodes.get("cond_42")?.label, 'when $.smoking != "never"');
  assertEquals(computeAdaptiveSliceTarget(idx, "loop_42"), "loop_42");
  assertEquals(computeAdaptiveSliceTarget(idx, "cond_42"), "cond_42");

  // Readable leaf summaries + logicKind classification.
  const formulaNode = idx.nodes.get("el_formula")!;
  assertEquals(formulaNode.logicKind, "formula");
  assertEquals(formulaNode.mappingSummary, "magnitude=$.weight_g * 0.001");

  const tableNode = idx.nodes.get("el_table")!;
  assertEquals(tableNode.logicKind, "table");
  assertEquals(tableNode.mappingSummary, "ObstetricRisk.level");

  const fnNode = idx.nodes.get("el_fn")!;
  assertEquals(fnNode.logicKind, "function");
  assertEquals(fnNode.mappingSummary, "clean_text($.note)");

  const varNode = idx.nodes.get("el_var")!;
  assertEquals(varNode.logicKind, "var");
  assertEquals(varNode.mappingSummary, "$total");

  // Real clinical oncology fixture with for_each_list + procedures_defreturn.
  const oncoPath = new URL(
    "./fixtures/ordinerad-medicinsk-onkologisk-behandling/mapping/mapping.blockly.json",
    import.meta.url,
  );
  const oncoDoc = JSON.parse(Deno.readTextFileSync(oncoPath)) as BlocklyWorkspaceJson;
  const oncoIdx = indexDocument(oncoDoc);
  assert(
    oncoIdx.helpers.some((h) => h.kind === "function" && h.name === "coded_text_from_sheet"),
    "expected coded_text_from_sheet Function indexed in helpers",
  );
  const loopNodes = [...oncoIdx.nodes.values()].filter((n) => n.rmType === "FOR_EACH_LIST");
  assert(loopNodes.length >= 1, "expected for_each_list nodes in oncology fixture");
  assert(
    loopNodes.some((n) => n.label.includes("for each dag in $.KurDagar")),
    `expected readable loop label, got: ${loopNodes.map((n) => n.label).join(", ")}`,
  );
});



