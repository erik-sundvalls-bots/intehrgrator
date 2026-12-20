import { assertEquals } from "@std/assert";
import { type BlocklyWorkspaceJson, parseSyntheticFieldId } from "../src/core/slice_engine.ts";
import { canHaveNullFlavour, switchTextSlotRmTypeInJson } from "../src/core/json_patch_helpers.ts";

// Blockly's random block ids may contain "::" (its id alphabet includes ":"), so a real
// block must not be mistaken for a synthetic `parentId::inputName` field id.
const realId = "a1b::c2d";
const doc: BlocklyWorkspaceJson = {
  blocks: {
    languageVersion: 0,
    blocks: [{ type: "element", id: realId, fields: { RM_TYPE: "DV_TEXT" } }],
  },
} as unknown as BlocklyWorkspaceJson;

Deno.test("parseSyntheticFieldId: real Blockly block id containing '::' is not synthetic", () => {
  assertEquals(parseSyntheticFieldId(realId, doc), null);
  // Without the document it still parses (on the last separator) as before.
  assertEquals(parseSyntheticFieldId(realId), { parentId: "a1b", inputName: "c2d" });
});

Deno.test("parseSyntheticFieldId: synthetic id whose parent block id contains '::' splits on last separator", () => {
  assertEquals(parseSyntheticFieldId(realId + "::ATTR_name", doc), { parentId: realId, inputName: "ATTR_name" });
});

Deno.test("json patch helpers treat a '::' block id as the real element", () => {
  assertEquals(canHaveNullFlavour(doc, realId), true);
  // Previously threw "cannot switch text type on synthetic node".
  const next = switchTextSlotRmTypeInJson(doc, realId, "DV_CODED_TEXT");
  assertEquals(JSON.stringify(next).includes(realId), true);
});
