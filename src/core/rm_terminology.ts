/**
 * RM-fixed terminology identifiers for CODE_PHRASE / DV_CODED_TEXT attributes.
 *
 * Source: openEHR RM invariants (Language_valid, Territory_valid, Encoding_valid,
 * Category_validity) and ehrtslib `RMInstanceGenerator.generateDefaultValue`.
 *
 * @see openehr://guides/specs/rm-ehr
 * @see https://specifications.openehr.org/releases/RM/development/ehr.html
 */
import { rmRequiredTerminology } from "ehrtslib/validation/rm_specification_validator.ts";
import { isSubtypeOf } from "./rm_meta.ts";

/**
 * Supplemental RM-fixed terminology_ids not yet covered by ehrtslib's
 * `rmRequiredTerminology` (v0.22 covers COMPOSITION.{language,territory,category},
 * ENTRY.language, EVENT_CONTEXT.setting, INTERVAL_EVENT.math_function,
 * ISM_TRANSITION.current_state, DV_ORDERED.normal_status, ATTESTATION.reason,
 * and AUDIT_DETAILS.change_type).
 */
const SUPPLEMENTAL_TERMINOLOGY_BY_ATTRIBUTE: Record<string, Record<string, string>> = {
  ENTRY: {
    encoding: "IANA_character-sets",
  },
  ISM_TRANSITION: {
    transition: "openehr",
  },
  PARTY_RELATED: {
    relationship: "openehr",
  },
  PARTICIPATION: {
    function: "openehr",
    mode: "openehr",
  },
};

/**
 * Terminology_id the RM already constrains for `parentRmType.attributeName`.
 * Delegates to ehrtslib `rmRequiredTerminology` first, falling back to
 * supplemental RM attributes.
 */
export function rmConstrainedTerminologyId(
  parentRmType: string,
  attributeName: string,
): string | undefined {
  const fromLib = rmRequiredTerminology(parentRmType, attributeName);
  if (fromLib) return fromLib;
  const own = SUPPLEMENTAL_TERMINOLOGY_BY_ATTRIBUTE[parentRmType]?.[attributeName];
  if (own) return own;
  if (parentRmType === "ENTRY" || isSubtypeOf(parentRmType, "ENTRY")) {
    return SUPPLEMENTAL_TERMINOLOGY_BY_ATTRIBUTE.ENTRY?.[attributeName];
  }
  return undefined;
}

/** Merge RM terminology_id into skeleton `fixedFields` when the parent attribute is RM-bound. */
export function withRmConstrainedFields(
  fields: Record<string, string> | undefined,
  parentRmType: string,
  attributeName: string,
): Record<string, string> | undefined {
  const terminologyId = rmConstrainedTerminologyId(parentRmType, attributeName);
  if (!terminologyId) return fields;
  if (fields?.terminology_id) return fields;
  return { ...fields, terminology_id: terminologyId };
}
