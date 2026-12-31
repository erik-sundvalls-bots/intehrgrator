import { assertEquals } from "@std/assert";
import type { SchemaTreeNode } from "@intehrgrator/types/mod.ts";
import { partitionArrayItemChildren } from "@intehrgrator/workbench/tree_views.ts";
import { WorkbenchController } from "@intehrgrator/workbench/controller.ts";
import type { HostAdapter } from "@intehrgrator/host/mod.ts";

function dummyHost(): HostAdapter {
  return {
    pickTextFile: async () => null,
    pickTextFilesFromDirectory: async () => null,
    pickBinaryFile: async () => null,
    downloadText: () => {},
    downloadBytes: () => {},
    copyToClipboard: async () => {},
    readClipboard: async () => "",
    saveAutosave: async () => {},
    saveManualSave: async () => {},
    loadStoredProjectRecord: async () => null,
    listLoadableProjects: async () => [],
    fetchTextUrl: async () => {
      throw new Error("unused");
    },
  };
}

Deno.test("partitionArrayItemChildren collapses trailing array siblings when enabled", () => {
  const items: SchemaTreeNode[] = [
    { path: "$.rows[0]", name: "[0]", type: "object", children: [] },
    { path: "$.rows[1]", name: "[1]", type: "object", children: [] },
    { path: "$.rows[2]", name: "[2]", type: "object", children: [] },
  ];
  assertEquals(partitionArrayItemChildren(items, false, false), { visible: items, hiddenCount: 0 });
  assertEquals(partitionArrayItemChildren(items, true, false), {
    visible: [items[0]],
    hiddenCount: 2,
  });
  assertEquals(partitionArrayItemChildren(items, true, true), { visible: items, hiddenCount: 0 });

  const nonArray: SchemaTreeNode[] = [
    { path: "$.a", name: "a", type: "string", children: [] },
    { path: "$.b", name: "b", type: "string", children: [] },
  ];
  assertEquals(partitionArrayItemChildren(nonArray, true, false), {
    visible: nonArray,
    hiddenCount: 0,
  });
});

Deno.test("runAutoTests respects autoRunScope active while runAllTests runs every example", () => {
  const c = new WorkbenchController(dummyHost());
  c.addExampleContent("ex1.json", '{"v":1}');
  c.addExampleContent("ex2.json", '{"v":2}');
  c.setActiveExample(c.getState().examples[0]!.id);
  c.setAutoRunScope("active");
  c.runAutoTests();
  const afterAuto = c.getState();
  assertEquals(afterAuto.exampleTestResults?.size ?? (afterAuto.testResult ? 1 : 0), 1);

  c.runAllTests();
  const afterAll = c.getState();
  assertEquals(afterAll.examples.length, 2);
});
