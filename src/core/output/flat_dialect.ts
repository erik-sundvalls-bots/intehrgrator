/**
 * openEHR Simplified FLAT dialect for intEHRgrator.
 *
 * ehrtslib v0.21 exposes:
 * - `dialect: "ehrtslib" | "ehrbase"` on Web Template build and FLAT read
 * - `cdrProfile: "ehrbase" | "better" | "ferroehr"` bundling WT root / FLAT options
 *
 * intEHRgrator's **Better** default is the pre-ehrtslib-0.21 output shape: ITS /
 * Better OUTPUT wire form (`|code` / `|value` / `|terminology`, no `ctx/`, …)
 * with FLAT keys rooted at the normalised **template id** (`treeRootId:
 * "template"`). That is `dialect: "ehrtslib"` plus an explicit template-id
 * root — not ehrtslib's `cdrProfile: "better"` (archetype-concept root) and
 * not the new `cdrProfile: "ehrbase"` default (composition-name root).
 */

import type {
  FlatDeserializeOptions,
  FlatSerializerOptions,
  WebTemplateBuilderOptions,
} from "ehrtslib/serialization/simplified/mod.ts";
import type { OpenEhrFlatDialect } from "../../types/mod.ts";

export type { OpenEhrFlatDialect };

export const DEFAULT_OPENEHR_FLAT_DIALECT: OpenEhrFlatDialect = "better";

export const OPENEHR_FLAT_DIALECT_OPTIONS: ReadonlyArray<{
  id: OpenEhrFlatDialect;
  label: string;
  title: string;
}> = [
  {
    id: "better",
    label: "Better (EhrScape)",
    title:
      "Better / ITS-REST OUTPUT FLAT with template-id path roots (pre-ehrtslib-0.21 intEHRgrator default)",
  },
  {
    id: "ehrbase",
    label: "EHRbase",
    title:
      "EHRbase SDK Web Template ids and FLAT reader (composition-name root, dialect: ehrbase)",
  },
];

export function isOpenEhrFlatDialect(value: string): value is OpenEhrFlatDialect {
  return value === "better" || value === "ehrbase";
}

export function parseOpenEhrFlatDialect(value: unknown): OpenEhrFlatDialect {
  return typeof value === "string" && isOpenEhrFlatDialect(value)
    ? value
    : DEFAULT_OPENEHR_FLAT_DIALECT;
}

/**
 * Options for `buildWebTemplate` that select the FLAT path-root and id rules.
 */
export function webTemplateOptionsForFlatDialect(
  dialect: OpenEhrFlatDialect = DEFAULT_OPENEHR_FLAT_DIALECT,
  extra?: Omit<WebTemplateBuilderOptions, "dialect" | "treeRootId" | "cdrProfile">,
): WebTemplateBuilderOptions {
  if (dialect === "ehrbase") {
    return {
      ...extra,
      dialect: "ehrbase",
      // dialect "ehrbase" already selects composition-name roots; keep explicit.
      treeRootId: "name",
    };
  }
  return {
    ...extra,
    dialect: "ehrtslib",
    // Preserve pre-0.21 template-id roots (ehrtslib 0.21's ehrbase profile
    // defaulted to composition-name / `treeRootId: "name"`).
    treeRootId: "template",
  };
}

/** Options for `serializeToFlat` / `serializeToFlatJson`. */
export function flatSerializeOptionsForFlatDialect(
  _dialect: OpenEhrFlatDialect = DEFAULT_OPENEHR_FLAT_DIALECT,
  extra?: FlatSerializerOptions,
): FlatSerializerOptions {
  // Both Better OUTPUT and EHRbase GET use output flavour + `/_name` paths.
  // FLAT key roots come from the Web Template `tree.id` built with
  // {@link webTemplateOptionsForFlatDialect}.
  return {
    flavor: "output",
    locatableName: "path",
    ...extra,
  };
}

/** Options for `deserializeFromFlat*` when reading FLAT back for validation. */
export function flatDeserializeOptionsForFlatDialect(
  dialect: OpenEhrFlatDialect = DEFAULT_OPENEHR_FLAT_DIALECT,
  extra?: FlatDeserializeOptions,
): FlatDeserializeOptions {
  if (dialect === "ehrbase") {
    return { dialect: "ehrbase", ...extra };
  }
  return { dialect: "ehrtslib", ...extra };
}
