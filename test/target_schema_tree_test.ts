/**
 * Target schema tree (from Template Skeleton) and pull-to-canvas Blockly.
 * UI chrome (tabs, drag) lives in test/ui/target_schema_tabs_test.ts.
 */

import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { Blockly } from "@intehrgrator/blockly/blockly_core.ts";
import { registerExpressionBlocks } from "@intehrgrator/blockly/blocks/expression_blocks.ts";
import { registerMapBlocks } from "@intehrgrator/blockly/blocks/map_blocks.ts";
import { registerRmBlocks } from "@intehrgrator/blockly/blocks/rm_blocks.ts";
import { registerTargetBlocks } from "@intehrgrator/blockly/blocks/target_blocks.ts";
import {
  loadSkeletonIntoWorkspace,
  placeSkeletonSubtreeOnWorkspace,
} from "@intehrgrator/blockly/skeleton_loader.ts";
import { MAPS_GET } from "@intehrgrator/core/defaults/mod.ts";
import { createEmptyModel } from "@intehrgrator/core/mapping_model/mod.ts";
import { getTargetFormatHandler } from "@intehrgrator/core/target/mod.ts";
import type { SkeletonNode } from "@intehrgrator/types/mod.ts";
import {
  findSkeletonNodeIn,
  parseTargetDragPayload,
  renderTargetSchemaTree,
  TARGET_DRAG_MIME,
  targetSchemaTreeFromSkeleton,
} from "@intehrgrator/workbench/target_schema_tree.ts";
import { renderSchemaTree } from "@intehrgrator/workbench/tree_views.ts";
import "blockly/blocks";

const opt = await Deno.readTextFile(
  join(import.meta.dirname!, "fixtures", "blood_pressure.opt"),
);
const jsonSchema = await Deno.readTextFile(
  join(import.meta.dirname!, "fixtures", "dummy-json-vitals", "target.schema.json"),
);

function walkRm(nodes: SkeletonNode[], rmType: string): SkeletonNode | undefined {
  return findBy(nodes, (node) => node.rmType === rmType || node.blockType === rmType.toLowerCase());
}

function findBy(
  nodes: SkeletonNode[],
  pred: (node: SkeletonNode) => boolean,
): SkeletonNode | undefined {
  for (const node of nodes) {
    if (pred(node)) return node;
    const nested = findBy(node.children, pred);
    if (nested) return nested;
  }
  return undefined;
}

function loadBpSkeleton(): SkeletonNode[] {
  return getTargetFormatHandler("openehr-template").load("blood_pressure.opt", opt).skeleton;
}

let blocksReady = false;
function ensureBlocks(): void {
  if (blocksReady) return;
  registerRmBlocks();
  registerExpressionBlocks();
  registerMapBlocks();
  registerTargetBlocks();
  blocksReady = true;
}

Deno.test("Target schema tree includes COMPOSITION and systolic ELEMENT from the OPT", () => {
  const skeleton = loadBpSkeleton();
  const tree = targetSchemaTreeFromSkeleton(skeleton);
  assert(tree.length >= 1, "expected a target root");
  assertEquals(tree[0]?.type, "COMPOSITION");
  const systolic = findSkeletonNodeIn(
    skeleton,
    findBy(skeleton, (n) => (n.slotId ?? "").includes("at0004"))?.slotId ?? "",
  );
  assert(systolic, "blood pressure OPT must expose systolic at0004");
  const paths: string[] = [];
  const collect = (nodes: typeof tree) => {
    for (const node of nodes) {
      paths.push(node.path);
      collect(node.children);
    }
  };
  collect(tree);
  assert(
    paths.some((path) => path.includes("at0004")),
    `expected systolic at0004 in Target schema tree, got ${paths.slice(0, 12).join(", ")}…`,
  );
});

Deno.test("parseTargetDragPayload reads slotId from MIME JSON and text/plain", () => {
  const dt = {
    getData: (type: string) =>
      type === TARGET_DRAG_MIME || type === "text/plain"
        ? JSON.stringify({ slotId: "bp/content[at0000]" })
        : "",
  } as DataTransfer;
  assertEquals(parseTargetDragPayload(dt)?.slotId, "bp/content[at0000]");

  const plain = {
    getData: (type: string) => type === "text/plain" ? "template/items/at0004" : "",
  } as DataTransfer;
  assertEquals(parseTargetDragPayload(plain)?.slotId, "template/items/at0004");
});

Deno.test("pulling an OBSERVATION subtree onto the canvas adds RM blocks without clearing COMPOSITION", () => {
  ensureBlocks();
  const skeleton = loadBpSkeleton();
  const observation = walkRm(skeleton, "OBSERVATION");
  assert(observation, "expected an OBSERVATION in the blood pressure skeleton");

  const workspace = new Blockly.Workspace();
  try {
    loadSkeletonIntoWorkspace(workspace, skeleton, createEmptyModel("t"), null, "en");
    const compositionId = workspace.getAllBlocks(false).find((b) => b.type === "composition")?.id;
    assert(compositionId, "full scaffold must include COMPOSITION");
    const beforeObs = workspace.getAllBlocks(false).filter((b) => b.type === "observation").length;

    const placed = placeSkeletonSubtreeOnWorkspace(workspace, observation, {
      x: 420,
      y: 40,
      skeleton,
      targetFormat: "openehr-template",
    });
    assert(placed, "expected Blockly for the pulled OBSERVATION");
    assertEquals(placed.type, "observation");

    const still = workspace.getAllBlocks(false).find((b) => b.id === compositionId);
    assert(still, "existing COMPOSITION must survive a subtree pull");
    const afterObs = workspace.getAllBlocks(false).filter((b) => b.type === "observation");
    assert(
      afterObs.length === beforeObs + 1,
      `expected one extra observation, before=${beforeObs} after=${afterObs.length}`,
    );
    assert(
      workspace.getTopBlocks(false).some((b) => b.id === placed.id),
      "pulled subtree must be a detached top stack",
    );
  } finally {
    workspace.dispose();
  }
});

Deno.test("pulling a COMPOSITION root joins Default points from the canvas Defaults Map", () => {
  ensureBlocks();
  const skeleton = loadBpSkeleton();
  const root = skeleton[0];
  assert(root, "expected COMPOSITION skeleton root");

  const workspace = new Blockly.Workspace();
  try {
    loadSkeletonIntoWorkspace(workspace, skeleton, createEmptyModel("t"), null, "sv");
    const originalIds = new Set(workspace.getAllBlocks(false).map((b) => b.id));
    const placed = placeSkeletonSubtreeOnWorkspace(workspace, root, {
      x: 480,
      y: 20,
      skeleton,
      targetFormat: "openehr-template",
    });
    assert(placed, "expected pulled COMPOSITION");
    assertEquals(placed.type, "composition");
    const newLookups = workspace.getAllBlocks(false).filter((b) =>
      !originalIds.has(b.id) && b.type === MAPS_GET
    );
    assert(
      newLookups.length > 0,
      "pulled COMPOSITION must scaffold Default points from the current Defaults Map",
    );
  } finally {
    workspace.dispose();
  }
});

Deno.test("pulling a JSON Schema leaf yields a schema/target Blockly block", () => {
  ensureBlocks();
  const target = getTargetFormatHandler("json-schema").load(
    "target.schema.json",
    jsonSchema,
  );
  const systolic = findBy(
    target.skeleton,
    (n) => n.label.toLowerCase() === "systolic" || n.slotId.toLowerCase().includes("systolic"),
  );
  assert(systolic, "JSON Schema target must expose systolic");

  const workspace = new Blockly.Workspace();
  try {
    loadSkeletonIntoWorkspace(
      workspace,
      target.skeleton,
      createEmptyModel(target.targetId),
      null,
      "en",
      "json-schema",
    );
    const placed = placeSkeletonSubtreeOnWorkspace(workspace, systolic, {
      x: 200,
      y: 80,
      skeleton: target.skeleton,
      targetFormat: "json-schema",
    });
    assert(placed, "expected Blockly for the pulled systolic leaf");
    assert(
      placed.type === "target_value" ||
        placed.type.startsWith("schema_") ||
        Boolean(placed.getFieldValue("SLOT_ID")),
      `unexpected block type ${placed.type}`,
    );
    assert(
      String(placed.getFieldValue("SLOT_ID") || placed.getFieldValue("TARGET_TYPE") || "")
        .toLowerCase()
        .includes("systolic") ||
        systolic.slotId === placed.getFieldValue("SLOT_ID"),
      `pulled leaf should keep the systolic slot, slotId=${placed.getFieldValue("SLOT_ID")}`,
    );
  } finally {
    workspace.dispose();
  }
});

Deno.test("openEHR target tree discloses optional RM independently of the source tree", async () => {
  const { JSDOM } = await import("npm:jsdom@25");
  const dom = new JSDOM("<!doctype html><body></body>");
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const skeleton = loadBpSkeleton();
    const tree = targetSchemaTreeFromSkeleton(skeleton);
    const target = document.createElement("div");
    const source = document.createElement("div");
    renderTargetSchemaTree(target, tree, () => {}, "empty", { discloseOptionalRm: true });
    renderSchemaTree(source, {
      path: "$",
      name: "text",
      type: "DV_TEXT",
      children: [],
    }, () => {});
    const targetPlus = target.querySelector<HTMLButtonElement>(".tree-rm-toggle");
    const sourcePlus = source.querySelector<HTMLButtonElement>(".tree-rm-toggle");
    assert(targetPlus, "openEHR target root should offer optional RM");
    assert(sourcePlus, "source DV_TEXT should offer optional RM");
    assertEquals(targetPlus.textContent, "+");
    assert(targetPlus.getAttribute("aria-label")?.includes(tree[0]?.name ?? ""));
    assertEquals(targetPlus.querySelector("span")?.getAttribute("aria-hidden"), "true");
    targetPlus.click();
    assert(target.querySelector(".tree-row-rm-optional"), "opening the plus reveals optional attributes");
    assertEquals(target.querySelector(".tree-rm-toggle")?.textContent, "\u2212");
    assertEquals(source.querySelectorAll(".tree-row-rm-optional").length, 0);
    const optional = target.querySelector<HTMLElement>(".tree-row-rm-optional");
    assert(optional && !optional.dataset.slotId, "optional RM rows are not canvas slots");
    assert(target.querySelector<HTMLElement>(".tree-row")?.dataset.slotId, "template rows stay draggable slots");
    target.querySelector<HTMLButtonElement>(".tree-rm-toggle")?.click();
    assertEquals(target.querySelectorAll(".tree-row-rm-optional").length, 0);

    const plain = document.createElement("div");
    renderTargetSchemaTree(plain, tree);
    assertEquals(plain.querySelectorAll(".tree-rm-toggle").length, 0);
    const json = document.createElement("div");
    renderTargetSchemaTree(json, [{
      path: "#/systolic",
      name: "systolic",
      type: "number",
      children: [],
    }], () => {}, "empty", { discloseOptionalRm: true });
    assertEquals(json.querySelectorAll(".tree-rm-toggle").length, 0);
  } finally {
    if (previous) globalThis.document = previous;
    else delete (globalThis as { document?: Document }).document;
  }
});

Deno.test("#405 pulling Tobacco smoking summary ITEM_TREE data and protocol subtrees creates full Blockly subtrees", async () => {
  const { initBlocklyGenerators } = await import("@intehrgrator/blockly/mod.ts");
  initBlocklyGenerators();
  const obxOpt = await Deno.readTextFile(
    join(import.meta.dirname!, "fixtures", "Obstetrix-MHV1", "target", "mhv1-prenatal-visit.encounter.v1.opt"),
  );
  const { skeleton } = getTargetFormatHandler("openehr-template").load(
    "mhv1-prenatal-visit.encounter.v1.opt",
    obxOpt,
  );
  const tobacco = findBy(
    skeleton,
    (n) => n.rmType === "EVALUATION" && n.archetypeNodeId === "at0005.1",
  );
  assert(tobacco, "expected Tobacco smoking summary EVALUATION");
  const dataTreeNode = tobacco.children.find((c) => c.rmAttribute === "data" && c.rmType === "ITEM_TREE");
  const protocolTreeNode = tobacco.children.find((c) => c.rmAttribute === "protocol" && c.rmType === "ITEM_TREE");
  assert(dataTreeNode && protocolTreeNode, "expected data and protocol ITEM_TREE nodes");

  const workspace = new Blockly.Workspace();
  try {
    const placedData = placeSkeletonSubtreeOnWorkspace(workspace, dataTreeNode, {
      x: 120,
      y: 40,
      skeleton,
      targetFormat: "openehr-template",
    });
    assert(placedData, "expected placed data ITEM_TREE block");
    assertEquals(placedData.type, "item_tree");
    const dataDesc = placedData.getDescendants(false);
    const dataClusterIds = new Set(
      dataDesc.filter((b) => b.type === "cluster").map((b) => String(b.getFieldValue("ARCHETYPE_NODE_ID") || "")),
    );
    for (const code of ["at0029", "at0064", "at0064.1", "at0064.2"]) {
      assert(dataClusterIds.has(code), `pulled data ITEM_TREE must include CLUSTER ${code}`);
    }
    const dataElIds = new Set(
      dataDesc.filter((b) => b.type === "element").map((b) => String(b.getFieldValue("ARCHETYPE_NODE_ID") || "")),
    );
    for (const code of ["at0095", "at0081", "at0081.1", "at0096.1"]) {
      assert(dataElIds.has(code), `pulled data ITEM_TREE must include ELEMENT ${code}`);
    }

    const placedProtocol = placeSkeletonSubtreeOnWorkspace(workspace, protocolTreeNode, {
      x: 420,
      y: 40,
      skeleton,
      targetFormat: "openehr-template",
    });
    assert(placedProtocol, "expected placed protocol ITEM_TREE block");
    assertEquals(placedProtocol.type, "item_tree");
    const protocolElIds = new Set(
      placedProtocol.getDescendants(false)
        .filter((b) => b.type === "element")
        .map((b) => String(b.getFieldValue("ARCHETYPE_NODE_ID") || "")),
    );
    for (const code of ["at0071", "at0075", "at0076", "at0079", "at0072"]) {
      assert(protocolElIds.has(code), `pulled protocol ITEM_TREE must include ELEMENT ${code}`);
    }
  } finally {
    workspace.dispose();
  }
});

Deno.test("#405 pulling an optional nested JSON Schema subtree expands optional fields and nested child blocks", () => {
  ensureBlocks();
  const nestedSchema = JSON.stringify({
    $id: "patient-nested",
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string" },
      address: {
        type: "object",
        properties: {
          street: { type: "string" },
          city: { type: "string" },
          geo: {
            type: "object",
            properties: {
              lat: { type: "number" },
            },
          },
        },
      },
    },
  });
  const target = getTargetFormatHandler("json-schema").load("nested.schema.json", nestedSchema);
  const addressNode = findBy(target.skeleton, (n) => n.rmAttribute === "address");
  assert(addressNode, "expected optional address node in JSON Schema skeleton");

  const workspace = new Blockly.Workspace();
  try {
    loadSkeletonIntoWorkspace(
      workspace,
      target.skeleton,
      createEmptyModel(target.targetId),
      null,
      "en",
      "json-schema",
    );
    const rootBlock = workspace.getAllBlocks(false).find((b) => b.getInput("TARGET_id"));
    assert(rootBlock, "expected mandatory root block");
    assertEquals(rootBlock.getInput("TARGET_address"), null, "initial load must keep optional address off canvas");

    const placed = placeSkeletonSubtreeOnWorkspace(workspace, addressNode, {
      x: 240,
      y: 80,
      skeleton: target.skeleton,
      targetFormat: "json-schema",
    });
    assert(placed, "expected pulled address block");
    assert(placed.getInput("SCHEMA_OPT_street"), "pulled address must expose optional street");
    assert(placed.getInput("SCHEMA_OPT_city"), "pulled address must expose optional city");
    const geoBlock = placed.getInput("SCHEMA_OPT_geo")?.connection?.targetBlock();
    assert(geoBlock, "pulled address must attach nested optional geo child block");
    assert(geoBlock.getInput("SCHEMA_OPT_lat"), "nested geo child must expose optional lat");
  } finally {
    workspace.dispose();
  }
});

Deno.test("#406 openEHR target and source trees show helpful RM attribute prefixes without mutating .tree-name", async () => {
  const { JSDOM } = await import("npm:jsdom@25");
  const { getSourceFormatHandler } = await import("@intehrgrator/core/source/mod.ts");
  const dom = new JSDOM("<!doctype html><body></body>");
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    // 1. Target schema tree: MHV1 Tobacco smoking summary (two generic "Tree" ITEM_TREEs)
    const obxOpt = await Deno.readTextFile(
      join(import.meta.dirname!, "fixtures", "Obstetrix-MHV1", "target", "mhv1-prenatal-visit.encounter.v1.opt"),
    );
    const obxSkel = getTargetFormatHandler("openehr-template").load("mhv1.opt", obxOpt).skeleton;
    const tobaccoNode = findBy(
      obxSkel,
      (n) => n.rmType === "EVALUATION" && n.archetypeNodeId === "at0005.1",
    );
    assert(tobaccoNode, "expected Tobacco smoking summary in MHV1 OPT");
    const tobaccoTargetHost = document.createElement("div");
    renderTargetSchemaTree(
      tobaccoTargetHost,
      targetSchemaTreeFromSkeleton([tobaccoNode]),
      () => {},
      "empty",
      { discloseOptionalRm: true },
    );
    const rowInfo = (host: Element, selectorPathSubstr: string) => {
      const row = host.querySelector<HTMLElement>(`.tree-row[data-path*="${selectorPathSubstr}"]`);
      assert(row, `expected target tree row matching ${selectorPathSubstr}`);
      return {
        row,
        attr: row.querySelector(".tree-attr")?.textContent ?? null,
        name: row.querySelector(".tree-name")?.textContent ?? null,
      };
    };
    const dataTreeRow = rowInfo(tobaccoTargetHost, "/data/at0001");
    assertEquals(dataTreeRow.attr, "data: ");
    assertEquals(dataTreeRow.name, "Tree");
    const protoTreeRow = rowInfo(tobaccoTargetHost, "/protocol/at0021");
    assertEquals(protoTreeRow.attr, "protocol: ");
    assertEquals(protoTreeRow.name, "Tree");
    assertEquals(rowInfo(tobaccoTargetHost, "/language/").attr, null);
    assertEquals(rowInfo(tobaccoTargetHost, "/encoding/").attr, null);
    assertEquals(rowInfo(tobaccoTargetHost, "items/at0029").attr, null);

    // 2. Target schema tree: blood_pressure.opt (HISTORY, EVENT.data/state, protocol, other_context)
    const bpHost = document.createElement("div");
    renderTargetSchemaTree(bpHost, targetSchemaTreeFromSkeleton(loadBpSkeleton()));
    assertEquals(rowInfo(bpHost, "other_context").attr, "other_context: ");
    assertEquals(rowInfo(bpHost, "/data/at0001").attr, "data: ");
    assertEquals(rowInfo(bpHost, "/events/at0002/data/").attr, "data: ");
    assertEquals(rowInfo(bpHost, "/events/at0002/state/").attr, "state: ");
    assertEquals(rowInfo(bpHost, "/protocol/at0011").attr, "protocol: ");
    assertEquals(rowInfo(bpHost, "at0004").attr, null);

    // 3. Target schema tree: JSON Schema rows get no .tree-attr
    const jsonTargetHost = document.createElement("div");
    const jsonTarget = getTargetFormatHandler("json-schema").load("target.schema.json", jsonSchema);
    renderTargetSchemaTree(jsonTargetHost, targetSchemaTreeFromSkeleton(jsonTarget.skeleton));
    assertEquals(jsonTargetHost.querySelectorAll(".tree-attr").length, 0);

    // 4. Source schema tree: flattened openEHR Web Template shows helpful structural attrs
    const wtSourceHost = document.createElement("div");
    const wtHandler = getSourceFormatHandler("openehr-web-template");
    const wtSchema = JSON.stringify({
      templateId: "demo-wt",
      tree: {
        id: "encounter",
        name: "Encounter",
        rmType: "COMPOSITION",
        aqlPath: "",
        min: 1,
        max: 1,
        children: [
          {
            id: "context",
            name: "Context",
            rmType: "EVENT_CONTEXT",
            aqlPath: "/context",
            min: 1,
            max: 1,
            children: [
              {
                id: "vårdenhet",
                name: "Vårdenhet",
                rmType: "CLUSTER",
                aqlPath: "/context/other_context[at0001]/items[openEHR-EHR-CLUSTER.care_unit.v1]",
                min: 0,
                max: 1,
              },
            ],
          },
          {
            id: "tobacco",
            name: "Tobacco",
            rmType: "EVALUATION",
            aqlPath: "/content[openEHR-EHR-EVALUATION.tobacco.v1]",
            min: 0,
            max: 1,
            children: [
              {
                id: "per_type",
                name: "Per type",
                rmType: "CLUSTER",
                aqlPath: "/content[openEHR-EHR-EVALUATION.tobacco.v1]/data[at0001]/items[at0029]",
                min: 0,
                max: 1,
              },
              {
                id: "extension",
                name: "Extension",
                rmType: "CLUSTER",
                aqlPath: "/content[openEHR-EHR-EVALUATION.tobacco.v1]/protocol[at0021]/items[at0073]",
                min: 0,
                max: 1,
              },
            ],
          },
          {
            id: "bp",
            name: "Blood pressure",
            rmType: "OBSERVATION",
            aqlPath: "/content[openEHR-EHR-OBSERVATION.bp.v1]",
            min: 0,
            max: 1,
            children: [
              {
                id: "any_event",
                name: "Any event",
                rmType: "EVENT",
                aqlPath: "/content[openEHR-EHR-OBSERVATION.bp.v1]/data[at0001]/events[at0006]",
                min: 0,
                max: -1,
                children: [
                  {
                    id: "systolic",
                    name: "Systolic",
                    rmType: "DV_QUANTITY",
                    aqlPath: "/content[openEHR-EHR-OBSERVATION.bp.v1]/data[at0001]/events[at0006]/data[at0003]/items[at0004]/value",
                    min: 0,
                    max: 1,
                    inputs: [{ suffix: "magnitude", type: "DECIMAL" }],
                  },
                  {
                    id: "position",
                    name: "Position",
                    rmType: "DV_CODED_TEXT",
                    aqlPath: "/content[openEHR-EHR-OBSERVATION.bp.v1]/data[at0001]/events[at0006]/state[at0007]/items[at0008]/value",
                    min: 0,
                    max: 1,
                    inputs: [{ suffix: "code", type: "CODED_TEXT" }],
                  },
                ],
              },
              {
                id: "cuff_size",
                name: "Cuff size",
                rmType: "DV_CODED_TEXT",
                aqlPath: "/content[openEHR-EHR-OBSERVATION.bp.v1]/protocol[at0011]/items[at0013]/value",
                min: 0,
                max: 1,
              },
            ],
          },
        ],
      },
    });
    renderSchemaTree(wtSourceHost, wtHandler.loadSchema(wtSchema, "encounter"), () => {}, {}, "openehr-web-template");
    const wtRow = (name: string) => {
      const el = [...wtSourceHost.querySelectorAll<HTMLElement>(".tree-row")].find((r) =>
        r.querySelector(".tree-name")?.textContent === name
      );
      assert(el, `expected source tree row named ${name}`);
      return {
        attr: el.querySelector(".tree-attr")?.textContent ?? null,
        name: el.querySelector(".tree-name")?.textContent ?? null,
      };
    };
    assertEquals(wtRow("vårdenhet"), { attr: "other_context: ", name: "vårdenhet" });
    assertEquals(wtRow("per_type"), { attr: "data: ", name: "per_type" });
    assertEquals(wtRow("extension"), { attr: "protocol: ", name: "extension" });
    assertEquals(wtRow("any_event"), { attr: "data: ", name: "any_event" });
    assertEquals(wtRow("cuff_size"), { attr: "protocol: ", name: "cuff_size" });
    assertEquals(wtRow("systolic"), { attr: "data: ", name: "systolic" });
    assertEquals(wtRow("position"), { attr: "state: ", name: "position" });
    assertEquals(wtRow("context").attr, null);
    assertEquals(wtRow("tobacco").attr, null);
    assertEquals(wtRow("|code").attr, null);

    // 5. Homogeneous GENERIC_ENTRY source template must NOT spam `data: ` across fields
    const genericWt = await Deno.readTextFile(
      join(
        import.meta.dirname!,
        "fixtures",
        "Obstetric-legacy-via-generic-entry",
        "MHV1",
        "source-schema",
        "generic_obstetrix_mhv1_v1_TEMPLATE.wt.json",
      ),
    );
    const genericHost = document.createElement("div");
    renderSchemaTree(
      genericHost,
      wtHandler.loadSchema(genericWt, "mhv1"),
      () => {},
      {},
      "openehr-web-template",
    );
    const attrsInGeneric = [...genericHost.querySelectorAll(".tree-attr")].map((el) => el.textContent);
    assertEquals(
      attrsInGeneric.filter((t) => t === "data: ").length,
      0,
      "homogeneous GENERIC_ENTRY fields must not show redundant data: prefix",
    );
    assert(
      attrsInGeneric.includes("other_context: "),
      "EVENT_CONTEXT.other_context still shows other_context: in source WT tree",
    );
  } finally {
    if (previous) globalThis.document = previous;
    else delete (globalThis as { document?: Document }).document;
  }
});

