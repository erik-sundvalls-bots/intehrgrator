/**
 * Pins Simplified FLAT dialect defaults to Better (pre-ehrtslib-0.21) output:
 * template-id path roots and ITS/Better OUTPUT pipe suffixes — not EHRbase
 * composition-name roots and not ehrtslib cdrProfile "better" archetype roots.
 */
import { assert, assertEquals, assertFalse } from "@std/assert";
import { join } from "@std/path";
import { parseTemplateInput } from "ehrtslib/parser/mod.ts";
import {
  buildWebTemplate,
  serializeToFlat,
} from "ehrtslib/serialization/simplified/mod.ts";
import { registerOpenEhrModelTypes } from "ehrtslib/serialization/common/openehr_model_registry.ts";
import {
  JsonConfigurableDeserializer,
  CANONICAL_JSON_DESERIALIZE_CONFIG,
} from "ehrtslib/serialization/json/mod.ts";
import {
  DEFAULT_OPENEHR_FLAT_DIALECT,
  flatDeserializeOptionsForFlatDialect,
  flatSerializeOptionsForFlatDialect,
  webTemplateOptionsForFlatDialect,
} from "@intehrgrator/core/output/flat_dialect.ts";
import { generateSkeleton } from "@intehrgrator/core/skeleton/generate_skeleton.ts";
import { serializeInstance } from "@intehrgrator/core/output/instance_encoding.ts";
import { DEFAULT_SETTINGS } from "@intehrgrator/types/mod.ts";

registerOpenEhrModelTypes();

const bpOpt = await Deno.readTextFile(
  join(import.meta.dirname!, "fixtures", "blood_pressure.opt"),
);
const vitalsOpt = await Deno.readTextFile(
  join(import.meta.dirname!, "fixtures", "simple-diagnose-and-vitals.opt"),
);

function minimalComposition(name: string, archetypeNodeId: string): Record<string, unknown> {
  return {
    _type: "COMPOSITION",
    name: { _type: "DV_TEXT", value: name },
    archetype_node_id: archetypeNodeId,
    language: {
      _type: "CODE_PHRASE",
      terminology_id: { _type: "TERMINOLOGY_ID", value: "ISO_639-1" },
      code_string: "en",
    },
    territory: {
      _type: "CODE_PHRASE",
      terminology_id: { _type: "TERMINOLOGY_ID", value: "ISO_3166-1" },
      code_string: "SE",
    },
    category: {
      _type: "DV_CODED_TEXT",
      value: "event",
      defining_code: {
        _type: "CODE_PHRASE",
        terminology_id: { _type: "TERMINOLOGY_ID", value: "openehr" },
        code_string: "433",
      },
    },
    composer: { _type: "PARTY_SELF" },
    context: {
      _type: "EVENT_CONTEXT",
      start_time: { _type: "DV_DATE_TIME", value: "2024-01-15T10:00:00.000Z" },
      setting: {
        _type: "DV_CODED_TEXT",
        value: "other care",
        defining_code: {
          _type: "CODE_PHRASE",
          terminology_id: { _type: "TERMINOLOGY_ID", value: "openehr" },
          code_string: "238",
        },
      },
    },
    content: [],
  };
}

Deno.test("DEFAULT_SETTINGS and flat dialect helper default to Better", () => {
  assertEquals(DEFAULT_SETTINGS.openEhrFlatDialect, "better");
  assertEquals(DEFAULT_OPENEHR_FLAT_DIALECT, "better");
  const opts = webTemplateOptionsForFlatDialect();
  assertEquals(opts.dialect, "ehrtslib");
  assertEquals(opts.treeRootId, "template");
  assertEquals(flatDeserializeOptionsForFlatDialect().dialect, "ehrtslib");
  assertEquals(flatSerializeOptionsForFlatDialect().flavor, "output");
  assertEquals(flatSerializeOptionsForFlatDialect().locatableName, "path");
});

Deno.test("Better default FLAT roots blood_pressure at the template id (pre-bump)", () => {
  const opt = parseTemplateInput(bpOpt).operationalTemplate!;
  const wt = buildWebTemplate(opt, webTemplateOptionsForFlatDialect("better"));
  assertEquals(wt.tree?.id, "ehrbase_blood_pressure_simple.de.v0");

  const deser = new JsonConfigurableDeserializer({ ...CANONICAL_JSON_DESERIALIZE_CONFIG });
  const rm = deser.deserialize(JSON.stringify(
    minimalComposition(wt.tree?.name ?? "x", wt.tree?.nodeId ?? "openEHR-EHR-COMPOSITION.encounter.v1"),
  ));
  const flat = serializeToFlat(rm, wt, flatSerializeOptionsForFlatDialect("better"));
  const keys = Object.keys(flat).sort();
  assert(keys.every((k) => k.startsWith("ehrbase_blood_pressure_simple.de.v0/")));
  assert(keys.includes("ehrbase_blood_pressure_simple.de.v0/category|code"));
  assert(keys.includes("ehrbase_blood_pressure_simple.de.v0/category|value"));
  assert(keys.includes("ehrbase_blood_pressure_simple.de.v0/category|terminology"));
  assert(keys.includes("ehrbase_blood_pressure_simple.de.v0/composer|_type"));
  assertFalse(keys.some((k) => k.startsWith("ctx/")));
  assertFalse(keys.some((k) => k.startsWith("encounter_training_sample/")));
  assertFalse(keys.some((k) => k.startsWith("sample_encounter/")));
});

Deno.test("EHRbase dialect FLAT roots blood_pressure at the composition name", () => {
  const opt = parseTemplateInput(bpOpt).operationalTemplate!;
  const wt = buildWebTemplate(opt, webTemplateOptionsForFlatDialect("ehrbase"));
  assertEquals(wt.tree?.id, "encounter_training_sample");
  const deser = new JsonConfigurableDeserializer({ ...CANONICAL_JSON_DESERIALIZE_CONFIG });
  const rm = deser.deserialize(JSON.stringify(
    minimalComposition(wt.tree?.name ?? "x", wt.tree?.nodeId ?? "openEHR-EHR-COMPOSITION.encounter.v1"),
  ));
  const flat = serializeToFlat(rm, wt, flatSerializeOptionsForFlatDialect("ehrbase"));
  const keys = Object.keys(flat).sort();
  assert(keys.every((k) => k.startsWith("encounter_training_sample/")));
  assert(keys.includes("encounter_training_sample/category|code"));
});

Deno.test("generateSkeleton Better default webTemplateJson keeps template-id root", () => {
  const generated = generateSkeleton(bpOpt);
  assert(generated.webTemplateJson);
  const wt = JSON.parse(generated.webTemplateJson!);
  assertEquals(wt.tree?.id, "ehrbase_blood_pressure_simple.de.v0");

  const ehrbase = generateSkeleton(bpOpt, { flatDialect: "ehrbase" });
  assertEquals(JSON.parse(ehrbase.webTemplateJson!).tree?.id, "encounter_training_sample");
});

Deno.test("serializeInstance Better FLAT for simple-diagnose-and-vitals uses template-id paths", () => {
  const generated = generateSkeleton(vitalsOpt);
  assertEquals(JSON.parse(generated.webTemplateJson!).tree?.id, "simple-diagnose-and-vitals");
  const deser = new JsonConfigurableDeserializer({ ...CANONICAL_JSON_DESERIALIZE_CONFIG });
  const rm = deser.deserialize(JSON.stringify(
    minimalComposition("Simple diagnose and vitals", "openEHR-EHR-COMPOSITION.encounter.v1"),
  ));
  const flatJson = serializeInstance(rm, "flat-json", {
    webTemplateJson: generated.webTemplateJson,
    flatDialect: "better",
  });
  const flat = JSON.parse(flatJson) as Record<string, unknown>;
  const keys = Object.keys(flat);
  assert(keys.every((k) => k.startsWith("simple-diagnose-and-vitals/")));
  assert(keys.includes("simple-diagnose-and-vitals/category|code"));
  assertFalse(keys.some((k) => k.startsWith("encounter/")));
});
