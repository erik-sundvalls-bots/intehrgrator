/**
 * Scaffolded get-defaults lookups start collapsed, and Blockly's block
 * context-menu shortcuts work against the currently selected block while
 * respecting preconditions and editable-input focus.
 */
import { assert, assertEquals, assertFalse } from "@std/assert";
import { join } from "@std/path";
import { Blockly } from "@intehrgrator/blockly/blockly_core.ts";
import { createMapsGetBlock, registerMapBlocks } from "@intehrgrator/blockly/blocks/map_blocks.ts";
import { registerRmBlocks } from "@intehrgrator/blockly/blocks/rm_blocks.ts";
import {
  BLOCK_MENU_SHORTCUTS,
  formatMenuWithShortcut,
  isEditableEventTarget,
  matchBlockMenuShortcut,
  menuOptionLabelText,
} from "@intehrgrator/blockly/block_menu_shortcuts.ts";
import { loadSkeletonIntoWorkspace } from "@intehrgrator/blockly/skeleton_loader.ts";
import { generateSkeleton } from "@intehrgrator/core/skeleton/generate_skeleton.ts";
import { createEmptyModel } from "@intehrgrator/core/mapping_model/mod.ts";

const opt = await Deno.readTextFile(
  join(import.meta.dirname!, "fixtures", "blood_pressure.opt"),
);

function keyText(block: Blockly.Block): string {
  return String(block.getInputTargetBlock("KEY")?.getFieldValue("TEXT") ?? "");
}

Deno.test("every scaffolded get-defaults lookup starts collapsed and toggles without losing its key", () => {
  registerRmBlocks();
  registerMapBlocks();
  const workspace = new Blockly.Workspace();
  const { skeleton } = generateSkeleton(opt);
  loadSkeletonIntoWorkspace(workspace, skeleton, createEmptyModel("t"), null, "en");
  const lookups = workspace.getAllBlocks(false).filter((block) =>
    block.type === "maps_get" && block.getFieldValue("NAME") === "defaults"
  );
  assert(lookups.length > 1, "blood pressure scaffold should place several defaults lookups");
  for (const lookup of lookups) assert(lookup.isCollapsed(), keyText(lookup) || lookup.id);

  const lookup = lookups.find((block) => keyText(block) === "composer") ?? lookups[0];
  const parentId = lookup.getParent()?.id ?? "";
  const key = keyText(lookup);
  assert(parentId, "defaults lookup should stay connected to its slot");
  lookup.setCollapsed(false);
  assertFalse(lookup.isCollapsed());
  assertEquals(lookup.getParent()?.id, parentId);
  assertEquals(keyText(lookup), key);
  assertEquals(lookup.getFieldValue("NAME"), "defaults");
  lookup.setCollapsed(true);
  assert(lookup.isCollapsed());
  assertEquals(lookup.getParent()?.id, parentId);
  assertEquals(keyText(lookup), key);

  const saved = Blockly.serialization.blocks.save(lookup) as { collapsed?: boolean };
  assertEquals(saved?.collapsed, true);
  lookup.setCollapsed(false);
  const expanded = Blockly.serialization.blocks.save(lookup) as { collapsed?: boolean };
  assertEquals(expanded?.collapsed, undefined);
  assertEquals(lookup.getParent()?.id, parentId);
  assertEquals(keyText(lookup), key);
  workspace.dispose();
});

Deno.test("a get lookup for another map is not forced collapsed", () => {
  registerMapBlocks();
  const workspace = new Blockly.Workspace();
  const other = createMapsGetBlock(workspace, "units", "kg");
  assertFalse(other.isCollapsed());
  const defaults = createMapsGetBlock(workspace, "defaults", "language");
  assert(defaults.isCollapsed());
  workspace.dispose();
});

Deno.test("block_menu_shortcuts: matches expected keys, ignores modifiers, and skips Delete/editable targets", () => {
  const keyEvent = (key: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean; alt?: boolean } = {}) => ({
    key,
    shiftKey: Boolean(mods.shift),
    ctrlKey: Boolean(mods.ctrl),
    metaKey: Boolean(mods.meta),
    altKey: Boolean(mods.alt),
  });

  assertEquals(matchBlockMenuShortcut(keyEvent("c"))?.menuId, "blockCollapseExpand");
  assertEquals(matchBlockMenuShortcut(keyEvent("C", { shift: true }))?.menuId, "intehrgrator_collapse_children");
  assertEquals(matchBlockMenuShortcut(keyEvent("E", { shift: true }))?.menuId, "intehrgrator_expand_children");
  assertEquals(matchBlockMenuShortcut(keyEvent("d"))?.menuId, "blockDuplicate");
  assertEquals(matchBlockMenuShortcut(keyEvent("D", { shift: true }))?.menuId, "blockDisable");
  assertEquals(matchBlockMenuShortcut(keyEvent("i"))?.menuId, "blockInline");
  assertEquals(matchBlockMenuShortcut(keyEvent("m"))?.menuId, "blockComment");
  assertEquals(matchBlockMenuShortcut(keyEvent("a"))?.menuId, "intehrgrator_add_to_ai_chat");
  assertEquals(matchBlockMenuShortcut(keyEvent("r"))?.menuId, "intehrgrator_mark_ai_reviewed");
  assertEquals(matchBlockMenuShortcut(keyEvent("f"))?.menuId, "intehrgrator_extract_to_function");

  // Browser / OS shortcuts with Ctrl / Meta / Alt are never hijacked.
  assertEquals(matchBlockMenuShortcut(keyEvent("c", { ctrl: true })), null);
  assertEquals(matchBlockMenuShortcut(keyEvent("d", { meta: true })), null);
  assertEquals(matchBlockMenuShortcut(keyEvent("a", { alt: true })), null);

  // Blockly handles Delete natively; only display hint is registered for it.
  assert(BLOCK_MENU_SHORTCUTS.some((s) => s.menuId === "blockDelete" && s.hint === "Del" && s.handledByBlockly));

  // Headless formatting & label extraction round-trip cleanly.
  const formatted = formatMenuWithShortcut("Collapse Block", "C");
  assertEquals(formatted, "Collapse Block (C)");
  assertEquals(menuOptionLabelText("Collapse Block"), "Collapse Block");
  assertEquals(
    menuOptionLabelText({
      querySelector: (sel: string) => sel === ".blockly-menu-label" ? { textContent: "Collapse children" } : null,
      textContent: "Collapse childrenShift+C",
    }),
    "Collapse children",
  );

  // Editable target detection guards inputs, Shoelace controls, and CodeMirror editors.
  assertEquals(isEditableEventTarget({ composedPath: () => [{ tagName: "INPUT" }] } as unknown as Event), true);
  assertEquals(isEditableEventTarget({ composedPath: () => [{ tagName: "SL-INPUT" }] } as unknown as Event), true);
  assertEquals(
    isEditableEventTarget({
      composedPath: () => [{ tagName: "DIV", classList: { contains: (c: string) => c === "cm-editor" } }],
    } as unknown as Event),
    true,
  );
  assertEquals(isEditableEventTarget({ composedPath: () => [{ tagName: "svg" }] } as unknown as Event), false);
});
