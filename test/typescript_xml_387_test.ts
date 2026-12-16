import { assertEquals, assertStringIncludes } from "@std/assert";
import { toXml } from "@intehrgrator/core/codegen/helpers/typescript.ts";
import { createEmptyModel } from "@intehrgrator/core/mapping_model/mod.ts";
import { getTargetFormatHandler } from "@intehrgrator/core/target/mod.ts";
import { runTest } from "@intehrgrator/core/test_runner/mod.ts";
import { initBlocklyGenerators } from "@intehrgrator/blockly/mod.ts";
import { generateTypeScriptFromBlocklyState } from "@intehrgrator/blockly/typescript_codegen.ts";
import { XML_DOCUMENT_TYPE, XML_ELEMENT_TYPE } from "@intehrgrator/core/xml_shape.ts";

Deno.test("toXml serializes attributes, nested elements, lists, text, CDATA, numbers, and declaration (#387)", () => {
  const xml = toXml(
    {
      ProfdocHISMessage: {
        "@MsgType": "Reply",
        "@Count": 2,
        "@Escaped": 'a & "b" <c>',
        Patient: {
          Note: "AT&T <tag>",
          Weight: 72.5,
          Empty: {},
        },
        Items: {
          Item: [
            { "@id": "1", "#text": "first" },
            null,
            undefined,
            { "@id": "2", "#cdata": "raw ]]> & text" },
          ],
          "#children": [
            { Extra: "child-1" },
            [{ "#text": "plain" }],
          ],
        },
      },
    },
    { declaration: '<?xml version="1.0" encoding="UTF-8"?>' },
  );

  assertStringIncludes(xml, '<?xml version="1.0" encoding="UTF-8"?>');
  assertStringIncludes(xml, '<ProfdocHISMessage MsgType="Reply" Count="2" Escaped="a &amp; &quot;b&quot; &lt;c&gt;">');
  assertStringIncludes(xml, "<Note>AT&amp;T &lt;tag&gt;</Note>");
  assertStringIncludes(xml, "<Weight>72.5</Weight>");
  assertStringIncludes(xml, "<Empty></Empty>");
  assertStringIncludes(xml, '<Item id="1">first</Item>');
  assertStringIncludes(xml, '<Item id="2"><![CDATA[raw ]]]]><![CDATA[> & text]]></Item>');
  assertStringIncludes(xml, "<Extra>child-1</Extra>");
});

Deno.test("TypeScript codegen emits toXml(document) and executable XML output for xml-schema and xml_document (#387)", () => {
  initBlocklyGenerators();
  const model = createEmptyModel("report");
  model.targetFormat = "xml-schema";
  const target = getTargetFormatHandler("xml-schema").load(
    "report.xsd",
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="Report">
        <xs:complexType>
          <xs:attribute name="version" type="xs:string"/>
          <xs:sequence>
            <xs:element name="Title" type="xs:string"/>
            <xs:element name="Item" maxOccurs="unbounded">
              <xs:complexType>
                <xs:sequence>
                  <xs:element name="Label" type="xs:string"/>
                </xs:sequence>
              </xs:complexType>
            </xs:element>
          </xs:sequence>
        </xs:complexType>
      </xs:element>
    </xs:schema>`,
  );

  const state = {
    blocks: {
      blocks: [
        {
          type: XML_DOCUMENT_TYPE,
          fields: { VERSION: "1.0", ENCODING: "UTF-8", STANDALONE: "yes" },
          extraState: {
            declaration: true,
            version: "1.0",
            encoding: "UTF-8",
            standalone: "yes",
            namespaces: [{ prefix: "ex", uri: "https://example.org/ns" }],
            extras: ["declaration", "standalone", "ns0"],
          },
          inputs: {
            TARGET_root: {
              block: {
                type: XML_ELEMENT_TYPE,
                fields: { NAME: "Report" },
                inputs: {
                  TARGET_attributes: {
                    block: {
                      type: "xml_attribute",
                      fields: { NAME: "id" },
                      inputs: {
                        VALUE: { block: { type: "text", fields: { TEXT: "r-1" } } },
                      },
                    },
                  },
                  TARGET_children: {
                    block: {
                      type: XML_ELEMENT_TYPE,
                      fields: { NAME: "Title" },
                      inputs: {
                        VALUE: { block: { type: "text", fields: { TEXT: "A & B" } } },
                      },
                      next: {
                        block: {
                          type: XML_ELEMENT_TYPE,
                          fields: { NAME: "Raw" },
                          inputs: {
                            VALUE: {
                              block: {
                                type: "xml_cdata",
                                inputs: {
                                  VALUE: { block: { type: "text", fields: { TEXT: "<unsafe>" } } },
                                },
                              },
                            },
                          },
                          next: {
                            block: {
                              type: "for_each_list",
                              fields: { VAR: "row" },
                              inputs: {
                                LIST: {
                                  block: {
                                    type: "source_query_node",
                                    fields: { EXPRESSION: "$.items[*]" },
                                  },
                                },
                                DO: {
                                  block: {
                                    type: XML_ELEMENT_TYPE,
                                    fields: { NAME: "Entry" },
                                    inputs: {
                                      VALUE: {
                                        block: {
                                          type: "source_query",
                                          fields: { EXPRESSION: "label" },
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

  const ts = generateTypeScriptFromBlocklyState(state, model, target.skeleton);
  assertEquals(typeof ts, "string");
  assertStringIncludes(ts!, "toXml");
  assertStringIncludes(ts!, "const document =");
  assertStringIncludes(ts!, "return toXml(document");

  const result = runTest(
    model,
    JSON.stringify({ items: [{ label: "one" }, { label: "two" }] }),
    "json",
    {
      target,
      outputMode: "typescript",
      blocklyState: state,
    },
  );
  assertEquals(result.error, undefined);
  const out = String(result.output);
  assertStringIncludes(out, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  assertStringIncludes(out, '<Report xmlns:ex="https://example.org/ns" id="r-1">');
  assertStringIncludes(out, "<Title>A &amp; B</Title>");
  assertStringIncludes(out, "<Raw><![CDATA[<unsafe>]]></Raw>");
  assertStringIncludes(out, "<Entry>one</Entry>");
  assertStringIncludes(out, "<Entry>two</Entry>");
});

Deno.test("TypeScript codegen keeps plain object return for json-schema targets (#387 regression)", () => {
  initBlocklyGenerators();
  const model = createEmptyModel("patient");
  model.targetFormat = "json-schema";
  const target = getTargetFormatHandler("json-schema").load(
    "patient.schema.json",
    JSON.stringify({
      type: "object",
      properties: { name: { type: "string" } },
    }),
  );
  const state = {
    blocks: {
      blocks: [{
        type: target.skeleton[0]!.blockType,
        fields: { SLOT_ID: target.skeleton[0]!.slotId },
        inputs: {
          TARGET_name: { block: { type: "text", fields: { TEXT: "Ada" } } },
        },
      }],
    },
  };

  const ts = generateTypeScriptFromBlocklyState(state, model, target.skeleton);
  assertEquals(typeof ts, "string");
  assertEquals(ts!.includes("toXml"), false);

  const result = runTest(model, "{}", "json", {
    target,
    outputMode: "typescript",
    blocklyState: state,
  });
  assertEquals(result.error, undefined);
  assertEquals(result.output, { name: "Ada" });
});
