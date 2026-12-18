import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { parseTemplateInput } from "ehrtslib/parser/mod.ts";
import { registerOpenEhrModelTypes } from "ehrtslib/serialization/common/openehr_model_registry.ts";
import {
  CANONICAL_JSON_DESERIALIZE_CONFIG,
  JsonCanonicalSerializer,
  JsonConfigurableDeserializer,
} from "ehrtslib/serialization/json/mod.ts";
import { XmlSerializer } from "ehrtslib/serialization/xml/mod.ts";
import {
  buildWebTemplate,
  serializeToFlatJson,
  serializeToStructuredJson,
} from "ehrtslib/serialization/simplified/mod.ts";
import { ZIP_QUIET_PREVIEW_SCRIPT } from "ehrtslib/serialization/zipehr/mod.ts";
import { getTargetFormatHandler } from "@intehrgrator/core/target/mod.ts";
import {
  flatSerializeOptionsForFlatDialect,
  webTemplateOptionsForFlatDialect,
} from "@intehrgrator/core/output/flat_dialect.ts";
import {
  renderTestOutputAsZipehr,
  resolveComposedZipehrCss,
  ZIP_CSS_DEFAULT,
  ZIP_CSS_NONE,
  ZIP_DEFAULT_VARIANT,
  ZIP_QUIET_CSS,
  ZIP_VARIANT_OPTIONS,
  type ZipehrTestRunRender,
} from "@intehrgrator/core/output/zipehr_test_run.ts";

registerOpenEhrModelTypes();

const bpOptPath = join(import.meta.dirname!, "fixtures", "blood_pressure.opt");
const bpOpt = await Deno.readTextFile(bpOptPath);

function assertAvailable(
  rendered: ZipehrTestRunRender,
  label: string,
): Extract<ZipehrTestRunRender, { applicable: true; available: true }> {
  if (!rendered.applicable) {
    throw new Error(`${label}: expected applicable: true`);
  }
  if (!rendered.available) {
    throw new Error(`${label}: expected available: true (${rendered.reason})`);
  }
  return rendered;
}

function minimalBloodPressureComposition(
  name: string,
  archetypeNodeId: string,
): Record<string, unknown> {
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

function buildBpFixtures() {
  const target = getTargetFormatHandler("openehr-template").load("blood_pressure.opt", bpOpt);
  const opt = parseTemplateInput(bpOpt).operationalTemplate!;
  const wt = buildWebTemplate(opt, webTemplateOptionsForFlatDialect("better"));
  const deser = new JsonConfigurableDeserializer({ ...CANONICAL_JSON_DESERIALIZE_CONFIG });
  const rm = deser.deserialize(
    JSON.stringify(
      minimalBloodPressureComposition(
        wt.tree?.name ?? "Encounter",
        wt.tree?.nodeId ?? "openEHR-EHR-COMPOSITION.sample_encounter.v1",
      ),
    ),
  );
  const canonicalJsonText = new JsonCanonicalSerializer().serialize(rm);
  const canonicalJson = JSON.parse(canonicalJsonText) as Record<string, unknown>;
  const canonicalXml = new XmlSerializer({ prettyPrint: true }).serialize(rm);
  const flatJson = JSON.parse(
    serializeToFlatJson(rm, wt, flatSerializeOptionsForFlatDialect("better")),
  ) as Record<string, unknown>;
  const structuredJson = JSON.parse(
    serializeToStructuredJson(rm, wt, { prettyPrint: true }),
  ) as Record<string, unknown>;
  return { target, canonicalJson, canonicalXml, flatJson, structuredJson };
}

Deno.test("resolveComposedZipehrCss handles quiet, default, and none stylesheets", () => {
  const sampleCssFiles: Record<string, string> = {
    "zipehr-html5-short.css": "o-co { display: block; }",
    "zipehr-html5-quiet-structure.css": ".quiet { opacity: 0.6; }",
    "zipehr-xhtml.css": ".xhtml { color: black; }",
  };

  const quiet = resolveComposedZipehrCss(ZIP_DEFAULT_VARIANT, ZIP_QUIET_CSS, sampleCssFiles);
  assertEquals(quiet.usesQuietScript, true);
  assertStringIncludes(quiet.css, "o-co { display: block; }");
  assertStringIncludes(quiet.css, ".quiet { opacity: 0.6; }");

  const def = resolveComposedZipehrCss(ZIP_DEFAULT_VARIANT, ZIP_CSS_DEFAULT, sampleCssFiles);
  assertEquals(def.usesQuietScript, false);
  assertEquals(def.css, "o-co { display: block; }");

  const none = resolveComposedZipehrCss(ZIP_DEFAULT_VARIANT, ZIP_CSS_NONE, sampleCssFiles);
  assertEquals(none.usesQuietScript, false);
  assertEquals(none.css, "");

  const nonHtml = resolveComposedZipehrCss("zipehr.json", ZIP_QUIET_CSS, sampleCssFiles);
  assertEquals(nonHtml.usesQuietScript, false);
  assertEquals(nonHtml.css, "");
});

Deno.test("renderTestOutputAsZipehr converts canonical JSON, canonical XML, FLAT JSON, and STRUCTURED JSON", async () => {
  const { target, canonicalJson, canonicalXml, flatJson, structuredJson } = buildBpFixtures();

  const inputs: Array<[string, unknown]> = [
    ["canonical JSON", canonicalJson],
    ["canonical XML", canonicalXml],
    ["FLAT JSON", flatJson],
    ["STRUCTURED JSON", structuredJson],
  ];

  for (const [label, output] of inputs) {
    const rendered = assertAvailable(await renderTestOutputAsZipehr(output, target), label);
    assertEquals(rendered.variant, ZIP_DEFAULT_VARIANT, `${label}: default variant`);
    assertEquals(rendered.isMarkup, true, `${label}: isMarkup`);
    assertEquals(rendered.extension, "html", `${label}: extension`);
    assertEquals(rendered.mime, "text/html", `${label}: mime`);
    assertEquals(rendered.usesQuietScript, true, `${label}: quiet script enabled`);
    assertStringIncludes(rendered.code, "<o-co", `${label}: expected <o-co in code`);
    assert(rendered.previewHtml, `${label}: expected previewHtml`);
    assertStringIncludes(rendered.previewHtml, "<o-co", `${label}: expected <o-co in previewHtml`);
    assertStringIncludes(
      rendered.previewHtml,
      ZIP_QUIET_PREVIEW_SCRIPT,
      `${label}: expected quiet preview script in previewHtml`,
    );
  }
});

Deno.test("renderTestOutputAsZipehr supports all 6 ZipEHR variants and stylesheet choices", async () => {
  const { target, canonicalJson } = buildBpFixtures();

  const variants = ZIP_VARIANT_OPTIONS.map((o) => o.id);
  assertEquals(variants, [
    "zipehr.html5.short",
    "zipehr.html5.full",
    "zipehr.html5.emoji",
    "zipehr.xhtml",
    "zipehr.json",
    "zipehr.yaml",
  ]);

  for (const variant of variants) {
    const rendered = assertAvailable(
      await renderTestOutputAsZipehr(canonicalJson, target, { variant }),
      variant,
    );
    assertEquals(rendered.variant, variant);
    assert(rendered.code.trim().length > 0, `${variant}: non-empty code`);

    if (variant === "zipehr.html5.short") {
      assertStringIncludes(rendered.code, "<o-co");
      assertEquals(rendered.usesQuietScript, true);
      assert(rendered.previewHtml);
    } else if (variant === "zipehr.json") {
      const parsed = JSON.parse(rendered.code) as Record<string, unknown>;
      assert(parsed && typeof parsed === "object", "zipehr.json should parse as JSON");
      assertEquals(rendered.usesQuietScript, false);
    } else if (variant === "zipehr.yaml") {
      assertStringIncludes(rendered.code, ":");
      assertEquals(rendered.usesQuietScript, false);
    } else {
      assertStringIncludes(rendered.code, "<", `${variant}: expected markup`);
      assert(rendered.previewHtml, `${variant}: expected previewHtml`);
    }
  }

  const defaultStyled = assertAvailable(
    await renderTestOutputAsZipehr(canonicalJson, target, {
      variant: ZIP_DEFAULT_VARIANT,
      stylesheet: ZIP_CSS_DEFAULT,
    }),
    "default stylesheet",
  );
  assertEquals(defaultStyled.usesQuietScript, false);
  assert(defaultStyled.previewHtml);
  assertEquals(defaultStyled.previewHtml.includes(ZIP_QUIET_PREVIEW_SCRIPT), false);

  const unstyled = assertAvailable(
    await renderTestOutputAsZipehr(canonicalJson, target, {
      variant: ZIP_DEFAULT_VARIANT,
      stylesheet: ZIP_CSS_NONE,
    }),
    "none stylesheet",
  );
  assertEquals(unstyled.usesQuietScript, false);
  assert(unstyled.previewHtml);
  assertEquals(unstyled.previewHtml.includes(ZIP_QUIET_PREVIEW_SCRIPT), false);
});

Deno.test("renderTestOutputAsZipehr returns applicable: false for non-openEHR targets", async () => {
  const jsonTarget = getTargetFormatHandler("json-schema").load(
    "patient.schema.json",
    JSON.stringify({
      type: "object",
      properties: { systolic: { type: "number" } },
    }),
  );

  const renderedJsonTarget = await renderTestOutputAsZipehr({ systolic: 120 }, jsonTarget);
  assertEquals(renderedJsonTarget.applicable, false);

  const renderedNullTarget = await renderTestOutputAsZipehr({ systolic: 120 }, null);
  assertEquals(renderedNullTarget.applicable, false);
});
