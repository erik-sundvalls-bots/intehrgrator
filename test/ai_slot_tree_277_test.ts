/**
 * #277 §1–3: compact slot tree (one id per slot, grouped rows), resolution
 * of every id form back to skeleton ids, `list_slots` tree view, and
 * `get_slot` for OPT, XSD and JSON Schema targets.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { WorkbenchService } from "@intehrgrator/workbench/service.ts";
import { callAgentTool } from "@intehrgrator/agent/tools.ts";
import { listSlotsInspect } from "@intehrgrator/agent/inspect.ts";
import {
  buildSlotTree,
  compactSlotId,
  formatSlotTree,
  resolveSlotPrefix,
  resolveSlotRef,
  type SlotTreeGroup,
} from "@intehrgrator/core/ai/slot_tree.ts";
import { compactJsonRows } from "@intehrgrator/core/ai/mod.ts";

const FIX = join(import.meta.dirname!, "fixtures");
const SDV = join(FIX, "simple-diagnose-and-vitals.opt");
const TAKECARE = join(FIX, "TakeCare", "TakeCare-CasenoteWrite-edit01.xsd");
const VITALS = join(FIX, "dummy-json-vitals");

async function serviceWith(target: string): Promise<WorkbenchService> {
  const service = new WorkbenchService();
  await callAgentTool(service, "load_target", { filename: target.split("/").pop(), content: await Deno.readTextFile(target) });
  return service;
}

async function vitalsService(): Promise<WorkbenchService> {
  const service = await serviceWith(join(VITALS, "target.schema.json"));
  await callAgentTool(service, "load_source_schema", {
    filename: "source.schema.json",
    content: await Deno.readTextFile(join(VITALS, "source.schema.json")),
  });
  await callAgentTool(service, "add_example", {
    filename: "instance-1.json",
    content: await Deno.readTextFile(join(VITALS, "instance-1.json")),
  });
  return service;
}

const rowsOf = (groups: SlotTreeGroup[]) => groups.flatMap((g) => g.slots.map((r) => ({ ...r, full: `${g.group}${r.id}`, g })));

Deno.test("compactSlotId drops the target prefix of openEHR, JSON Schema and XSD ids (#277)", () => {
  assertEquals(compactSlotId("tpl//content[openEHR-EHR-OBSERVATION.bp.v2]/data/at0001/value"), "/content[openEHR-EHR-OBSERVATION.bp.v2]/data/at0001/value");
  assertEquals(compactSlotId("tpl/language/value"), "/language/value");
  assertEquals(compactSlotId("tpl"), "/");
  assertEquals(compactSlotId("https://example.invalid/t.schema.json:$.systolic"), "$.systolic");
  assertEquals(compactSlotId("/A/@Type:/A/@Type"), "/A/@Type");
  assertEquals(compactSlotId("A:/A"), "/A");
});

Deno.test("resolveSlotRef accepts full, // variant, compact and unique tail ids (#277)", () => {
  const known = new Set([
    "tpl//content[x]/events/at0006/data/at0004/value",
    "tpl//content[x]/events/at0006/time/value",
    "tpl//content[y]/events/at0003/time/value",
    "https://t:$.systolic",
  ]);
  assertEquals(resolveSlotRef("tpl//content[x]/events/at0006/time/value", known), "tpl//content[x]/events/at0006/time/value");
  assertEquals(resolveSlotRef("tpl/content[x]/events/at0006/time/value", known), "tpl//content[x]/events/at0006/time/value");
  assertEquals(resolveSlotRef("/content[x]/events/at0006/time/value", known), "tpl//content[x]/events/at0006/time/value");
  assertEquals(resolveSlotRef("/data/at0004/value", known), "tpl//content[x]/events/at0006/data/at0004/value");
  assertEquals(resolveSlotRef("$.systolic", known), "https://t:$.systolic");
  assertEquals(resolveSlotRef(".systolic", known), "https://t:$.systolic");
  // Ambiguous tail and unknown ids stay unresolved.
  assertEquals(resolveSlotRef("/time/value", known), null);
  assertEquals(resolveSlotRef("/nope", known), null);
  assertEquals(resolveSlotPrefix("/content[x]/events/at0006", known), "tpl//content[x]/events/at0006");
});

Deno.test("SDV slot tree groups loop slots once, with units, codes and short ids (#277)", async () => {
  const service = await serviceWith(SDV);
  const groups = (await callAgentTool(service, "list_slots", {}) as { groups: SlotTreeGroup[] }).groups;
  const bp = groups.find((g) => g.loop && g.group.includes("blood_pressure") && g.group.endsWith("/events/at0006"));
  assert(bp, "blood pressure event group");
  assertEquals(bp.label, "Vital signs › Blood pressure › History › Any event");
  assertEquals(bp.type, "POINT_EVENT");
  const systolic = bp.slots.find((r) => r.label === "Systolic")!;
  assertEquals(systolic.id, "/data/at0003/items/at0004/value/value/value");
  assertEquals(systolic.type, "DV_QUANTITY");
  assertEquals(systolic.fixed, { units: "mm[Hg]" });
  const position = bp.slots.find((r) => r.label === "Position")!;
  assertEquals(position.fixed?.terminology ?? position.terminology, "local");
  // The OPT's Web Template carries every language, so value descriptions too (ehrtslib #160).
  assertEquals(position.values?.[0], {
    code: "at1000",
    text: "Standing",
    description: "Standing at the time of blood pressure measurement.",
  });
  // No pathLabel / attachSlotId / repeated targetId in rows.
  const text = formatSlotTree(groups);
  assertEquals(text.includes("pathLabel"), false);
  assertEquals(text.includes("simple-diagnose-and-vitals//"), false);
  // Every row resolves back to its skeleton id.
  const ids = new Set(listSlotsInspect(service["controller"].getState().skeleton, service["controller"].getState().model).map((r) => r.slotId));
  for (const row of rowsOf(groups)) assert(resolveSlotRef(row.full, ids), row.full);
});

Deno.test("compact rows are smaller than today's manifest rows; TakeCare tree is smaller than its XSD (#277)", async () => {
  for (const target of [SDV, TAKECARE, join(VITALS, "target.schema.json"), join(FIX, "Obstetrix-MHV1", "target", "mhv1-prenatal-visit.encounter.v1.opt")]) {
    const service = await serviceWith(target);
    const s = service["controller"].getState();
    const legacy = compactJsonRows(listSlotsInspect(s.skeleton, s.model).map(({ mapped: _m, ...row }) => row));
    const tree = formatSlotTree(buildSlotTree(s.skeleton));
    assert(tree.length < legacy.length, `${target}: tree ${tree.length} ≥ rows ${legacy.length}`);
    if (target === TAKECARE) {
      const xsd = await Deno.readTextFile(TAKECARE);
      assert(tree.length < xsd.length, `TakeCare tree ${tree.length} ≥ XSD ${xsd.length}`);
    }
  }
});

Deno.test("map_slot, import_suggestions and lease_slot accept compact slot-tree ids (#277)", async () => {
  const service = await vitalsService();
  const groups = (await callAgentTool(service, "list_slots", {}) as { groups: SlotTreeGroup[] }).groups;
  const rows = rowsOf(groups);
  const systolic = rows.find((r) => r.full === "$.systolic")!;
  assertEquals(systolic.full, "$.systolic");
  const mapped = await callAgentTool(service, "map_slot", { slotId: systolic.full, path: "$.systolic" }) as { slotId: string };
  assertEquals(mapped.slotId, "https://example.invalid/dummy-json-vitals/target.schema.json:$.systolic");
  const report = (await callAgentTool(service, "import_suggestions", {
    text: JSON.stringify({
      format: "intehrgrator-suggestions",
      version: "2",
      suggestions: [{ slotId: "$.diastolic", block: { type: "source_query_number", fields: { EXPRESSION: "$.diastolic" } } }],
    }),
  }) as { report: { applied: number } }).report;
  assertEquals(report.applied, 1);
  const after = (await callAgentTool(service, "list_slots", {}) as { groups: SlotTreeGroup[] }).groups;
  const exprs = rowsOf(after).filter((r) => r.expr).map((r) => r.full).sort();
  assertEquals(exprs, ["$.diastolic", "$.systolic"]);
  const lease = await callAgentTool(service, "lease_slot", { slotId: "$.unit" }) as { lease: { slotId: string } };
  assertEquals(lease.lease.slotId, "https://example.invalid/dummy-json-vitals/target.schema.json:$.unit");
  // The older flat view is still there.
  const legacy = await callAgentTool(service, "list_slots", { view: "rows" }) as { slots: Array<{ slotId: string }> };
  assert(legacy.slots.some((r) => r.slotId.endsWith(":$.systolic")));
});

Deno.test("get_slot returns the target's constraint for JSON Schema, XSD and OPT slots (#277)", async () => {
  const vitals = await vitalsService();
  await callAgentTool(vitals, "map_slot", { slotId: "$.systolic", path: "$.systolic", note: "check units" });
  const js = (await callAgentTool(vitals, "get_slot", { id: "$.systolic" }) as { slot: Record<string, unknown> }).slot;
  assertEquals(js.id, "$.systolic");
  assertEquals((js.constraint as { kind: string }).kind, "json-schema");
  assertEquals(((js.constraint as { value: { type?: string } }).value).type, "number");
  assertEquals((js.mapping as { expression: string; note?: string }).note, "check units");

  const takecare = await serviceWith(TAKECARE);
  const tc = (await callAgentTool(takecare, "get_slot", { id: "/ProfdocHISMessage/@MsgType" }) as { slot: Record<string, unknown> }).slot;
  assertEquals(tc.id, "/ProfdocHISMessage/@MsgType");
  const xsd = tc.constraint as { kind: string; value: { name: string; xmlKind: string } };
  assertEquals(xsd.kind, "xsd");
  assertEquals(xsd.value.name, "MsgType");
  assertEquals(xsd.value.xmlKind, "attribute");

  const sdv = await serviceWith(SDV);
  const groups = (await callAgentTool(sdv, "list_slots", {}) as { groups: SlotTreeGroup[] }).groups;
  const position = rowsOf(groups).find((r) => r.label === "Position")!;
  const pos = (await callAgentTool(sdv, "get_slot", { id: position.full }) as { slot: Record<string, unknown> }).slot;
  assertEquals((pos.constraint as { kind: string }).kind, "openehr");
  assertEquals((pos.values as unknown[]).length, 5);
  assertStringIncludes(String(pos.attachSlotId), "/events/at0006");
  assertStringIncludes(String(pos.archetypeId), "blood_pressure");
});

Deno.test("the copy & paste prompt carries the slot tree instead of the manifest (#277)", async () => {
  const service = await serviceWith(SDV);
  const prompt = service["controller"].buildAiPromptText("attach");
  assertStringIncludes(prompt, "## Slot tree");
  assertEquals(prompt.includes("## Slot manifest"), false);
  assertEquals(prompt.includes("## Repeatable containers"), false);
  assertStringIncludes(prompt, '"loop":true');
});

Deno.test("HTTP Agent API: GET /slots is the tree, GET /slot?id= one slot (#277)", async () => {
  const { createAgentApiHandler } = await import("@intehrgrator/agent/http.ts");
  const service = await vitalsService();
  const handler = createAgentApiHandler(service);
  const tree = await (await handler(new Request("http://local/api/v1/slots"))).json() as { groups: SlotTreeGroup[] };
  assertEquals(tree.groups[0]!.slots.some((r) => r.id === ".systolic" || `${tree.groups[0]!.group}${r.id}` === "$.systolic"), true);
  const res = await handler(new Request(`http://local/api/v1/slot?id=${encodeURIComponent("$.systolic")}`));
  assertEquals(res.status, 200);
  const body = await res.json() as { slot: { slotId: string } };
  assertEquals(body.slot.slotId, "https://example.invalid/dummy-json-vitals/target.schema.json:$.systolic");
});

Deno.test("prompt slot tree and list_slots({ unmappedOnly: true }) include scaffold-defaulted time/context slots (#407)", async () => {
  const service = await serviceWith(SDV);
  const prompt = service["controller"].buildAiPromptText("inline");
  const fence = prompt.match(/\n## Slot tree\n```json\s*([\s\S]*?)```/);
  assert(fence, "prompt must include ## Slot tree JSON");
  const promptGroups = JSON.parse(fence[1]!) as SlotTreeGroup[];

  const root = promptGroups.find((g) => g.group === "/");
  assert(root, "expected root group '/'");
  const startTimeRow = root.slots.find((r) => r.id === "context/EVENT_CONTEXT/start_time/value");
  assert(startTimeRow, "root group must include context/EVENT_CONTEXT/start_time/value");
  assertEquals(startTimeRow.expr, 'maps_get("defaults", "start_time")');
  const settingRow = root.slots.find((r) => r.id === "context/EVENT_CONTEXT/setting/value");
  assert(settingRow && !settingRow.expr, "setting must remain unmapped without expr");
  assert(root.slots.some((r) => r.id === "composer"), "root group must include composer");
  assert(root.slots.some((r) => r.id === "context/EVENT_CONTEXT/health_care_facility"), "root group must include facility");
  assertEquals(
    root.slots.some((r) => r.id === "category/DV_CODED_TEXT/value"),
    false,
    "template-fixed category term_pick must stay excluded from prompt slot tree",
  );

  const eventGroups = promptGroups.filter((g) => g.type === "POINT_EVENT");
  assertEquals(eventGroups.length, 5, "expected all 5 POINT_EVENT groups on SDV");
  for (const eg of eventGroups) {
    const timeRow = eg.slots.find((r) => r.id === "/time/value");
    assert(timeRow, `expected /time/value in POINT_EVENT group ${eg.group}`);
    assertEquals(timeRow.type, "DV_DATE_TIME");
    assertEquals(timeRow.expr, 'maps_get("defaults", "time")');
  }

  const obsGroups = promptGroups.filter((g) => g.type === "OBSERVATION");
  assertEquals(obsGroups.length, 5, "expected all 5 OBSERVATION groups on SDV");
  for (const og of obsGroups) {
    const originRow = og.slots.find((r) => r.id.endsWith("/origin/value"));
    assert(originRow, `expected */origin/value in OBSERVATION group ${og.group}`);
    assertEquals(originRow.expr, 'maps_get("defaults", "origin")');
  }

  const unmapped = (await callAgentTool(service, "list_slots", { unmappedOnly: true }) as { groups: SlotTreeGroup[] }).groups;
  const unmappedIds = rowsOf(unmapped).map((r) => r.full);
  assert(unmappedIds.includes("/context/EVENT_CONTEXT/start_time/value"));
  assert(
    unmappedIds.includes(
      "/content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.blood_pressure.v2]/data/at0001/events/at0006/time/value",
    ),
  );

  // Mapping start_time from source removes it from both subsequent prompts and unmappedOnly.
  await callAgentTool(service, "map_slot", {
    slotId: "/context/EVENT_CONTEXT/start_time/value",
    path: "$.measuredAt",
  });
  const promptAfter = service["controller"].buildAiPromptText("inline");
  const fenceAfter = promptAfter.match(/\n## Slot tree\n```json\s*([\s\S]*?)```/);
  const groupsAfter = JSON.parse(fenceAfter![1]!) as SlotTreeGroup[];
  const rootAfter = groupsAfter.find((g) => g.group === "/")!;
  assertEquals(rootAfter.slots.some((r) => r.id === "context/EVENT_CONTEXT/start_time/value"), false);

  const unmappedAfter = (await callAgentTool(service, "list_slots", { unmappedOnly: true }) as { groups: SlotTreeGroup[] }).groups;
  assertEquals(rowsOf(unmappedAfter).some((r) => r.full === "/context/EVENT_CONTEXT/start_time/value"), false);
});

Deno.test("resolveSlotRef and resolveSlotPrefix resolve /context/… and /context/EVENT_CONTEXT/… aliases (#407)", () => {
  const known = new Set([
    "tpl//context/EVENT_CONTEXT/start_time/value",
    "tpl//context/EVENT_CONTEXT/setting/value",
    "tpl//context/EVENT_CONTEXT/health_care_facility",
    "tpl//content[x]/events/at0006/time/value",
  ]);
  const expectedStart = "tpl//context/EVENT_CONTEXT/start_time/value";
  assertEquals(resolveSlotRef("/context/start_time/value", known), expectedStart);
  assertEquals(resolveSlotRef("context/start_time/value", known), expectedStart);
  assertEquals(resolveSlotRef("tpl//context/start_time/value", known), expectedStart);
  assertEquals(resolveSlotRef("tpl/context/start_time/value", known), expectedStart);
  assertEquals(resolveSlotRef("/context/setting/value", known), "tpl//context/EVENT_CONTEXT/setting/value");
  assertEquals(resolveSlotRef("/context/health_care_facility", known), "tpl//context/EVENT_CONTEXT/health_care_facility");
  assertEquals(resolveSlotRef("/context/unknown", known), null);
  assertEquals(resolveSlotPrefix("/context/start_time", known), "tpl//context/EVENT_CONTEXT/start_time");

  const aqlKnown = new Set(["tpl/context/start_time/value"]);
  assertEquals(resolveSlotRef("/context/EVENT_CONTEXT/start_time/value", aqlKnown), "tpl/context/start_time/value");
});

Deno.test("end-to-end #407: source time maps context/start_time, BP event time, and BP origin in preview & typescript", async () => {
  const service = await serviceWith(SDV);
  await callAgentTool(service, "add_example", {
    filename: "measured.json",
    content: JSON.stringify({ measuredAt: "2026-11-03T08:30:00+01:00", systolic_mmHg: 122, diastolic_mmHg: 78 }),
  });

  const envelope = {
    format: "intehrgrator-suggestions",
    version: "2",
    suggestions: [
      {
        slotId: "/context/start_time/value",
        block: { type: "source_query", fields: { EXPRESSION: "$.measuredAt" } },
      },
      {
        slotId:
          "/content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.blood_pressure.v2]/data/at0001/events/at0006/time/value",
        block: { type: "source_query", fields: { EXPRESSION: "$.measuredAt" } },
      },
      {
        slotId:
          "/content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.blood_pressure.v2]/data/at0001/origin/value",
        block: { type: "source_query", fields: { EXPRESSION: "$.measuredAt" } },
      },
      {
        slotId:
          "/content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.blood_pressure.v2]/data/at0001/events/at0006/data/at0003/items/at0004/value/value/value",
        block: { type: "source_query_number", fields: { EXPRESSION: "$.systolic_mmHg" } },
      },
      {
        slotId:
          "/content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.blood_pressure.v2]/data/at0001/events/at0006/data/at0003/items/at0005/value/value/value",
        block: { type: "source_query_number", fields: { EXPRESSION: "$.diastolic_mmHg" } },
      },
    ],
  };

  const imported = await callAgentTool(service, "import_suggestions", { text: JSON.stringify(envelope) }) as {
    report: { applied: number; skipped: number; errors: string[] };
  };
  assertEquals(imported.report.applied, 5);
  assertEquals(imported.report.skipped, 0);
  assertEquals(imported.report.errors, []);

  for (const outputMode of ["preview", "typescript"] as const) {
    const res = await callAgentTool(service, "run_test", { outputMode }) as {
      testResult: { ok: boolean; output: Record<string, unknown> };
    };
    assertEquals(res.testResult.ok, true, outputMode);
    const out = res.testResult.output as {
      context?: { start_time?: { value?: string } };
      content?: Array<{
        items?: Array<{
          data?: {
            origin?: { value?: string };
            events?: Array<{
              time?: { value?: string };
              data?: { items?: Array<{ value?: { magnitude?: number } }> };
            }>;
          };
        }>;
      }>;
    };
    assertEquals(out.context?.start_time?.value, "2026-11-03T08:30:00+01:00", outputMode);
    const bp = out.content?.[0]?.items?.[0];
    assertEquals(bp?.data?.origin?.value, "2026-11-03T08:30:00+01:00", outputMode);
    assertEquals(bp?.data?.events?.[0]?.time?.value, "2026-11-03T08:30:00+01:00", outputMode);
    assertEquals(bp?.data?.events?.[0]?.data?.items?.[0]?.value?.magnitude, 122, outputMode);
    assertEquals(bp?.data?.events?.[0]?.data?.items?.[1]?.value?.magnitude, 78, outputMode);
  }
});
