import {
  availableTemplateLanguages,
  resolveTemplateLanguage,
} from "ehrtslib/generation/term_codes.ts";
import {
  archetypeTermBagsForLanguage,
  isGenericRmFallbackLabel,
  lookupTermInBag,
  overlayParentScopes,
  resolveLocatableLabel,
  selectTermBag,
  TERM_ARCHETYPE_SCOPE_KEY,
  TERM_NAME_FALLBACK_NODE_ID_KEY,
  termScopeOf as ehrtslibTermScopeOf,
  type OperationalTemplateWithTermScopes,
  type TermScopeMeta,
} from "ehrtslib/generation/term_scope.ts";
import type { WebTemplate, WebTemplateNode } from "ehrtslib/serialization/simplified/types.ts";

export type TermBag = Record<string, { text?: string; description?: string }>;

/** Human-readable archetype name segment for at-code disambiguation. */
export function archetypeShortName(archetypeRef: string): string {
  const match = /openEHR-EHR-[^.]+\.([^.]+)/.exec(archetypeRef);
  if (match) return match[1];
  const parts = archetypeRef.split(".");
  return parts.length >= 2 ? parts[parts.length - 2] : archetypeRef;
}

export function isOverlayArchetypeRef(scope?: string): boolean {
  return Boolean(scope && overlayParentScopes(scope).length > 0);
}

/** Parent archetype id an overlay specialises, when the id follows Better `ovl-*` shape. */
export function parentArchetypeRefFromOverlay(scope?: string): string | undefined {
  return scope ? overlayParentScopes(scope)[0] : undefined;
}

/** Term bag for the archetype an overlay specialises, matching exact id or base concept. */
export function parentArchetypeTermBag(
  scope: string | undefined,
  bags: Record<string, TermBag>,
): TermBag | undefined {
  if (!scope) return undefined;
  for (const candidate of overlayParentScopes(scope, Object.keys(bags))) {
    if (bags[candidate]) return bags[candidate];
  }
  return undefined;
}

/** Last-resort overlay title from `ovl-blood_pressure-001` → `Blood pressure`. */
export function overlayConceptFallback(scope?: string): string | undefined {
  if (!scope) return undefined;
  const match = /ovl-([A-Za-z0-9_]+)-\d+/i.exec(scope);
  if (!match) return undefined;
  return match[1]
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function resolveOptLanguage(
  opt: {
    original_language?: unknown;
    ontology?: { original_language?: { code_string?: string }; term_definitions?: Record<string, unknown> };
  },
  preferred?: string,
): string {
  return resolveTemplateLanguage(opt, preferred);
}

/** Language codes available for OPT ontology / description details. */
export function availableOptLanguages(
  opt: {
    original_language?: unknown;
    ontology?: {
      original_language?: { code_string?: string };
      term_definitions?: Record<string, unknown>;
    };
    description?: { details?: Record<string, unknown> };
  },
): string[] {
  return availableTemplateLanguages(opt);
}

/**
 * Language codes available on a Web Template (`languages`, `defaultLanguage`,
 * plus any `localizedNames` / coded `localizedLabels` found in the tree).
 */
export function availableWebTemplateLanguages(webTemplate: WebTemplate): string[] {
  const langs = new Set<string>();
  if (webTemplate.defaultLanguage) langs.add(webTemplate.defaultLanguage);
  for (const lang of webTemplate.languages ?? []) {
    if (lang) langs.add(lang);
  }
  walkWebTemplateLanguages(webTemplate.tree, langs);
  return orderLanguages(webTemplate.defaultLanguage || "en", [...langs]);
}

function walkWebTemplateLanguages(node: WebTemplateNode, langs: Set<string>): void {
  for (const lang of Object.keys(node.localizedNames ?? {})) langs.add(lang);
  for (const lang of Object.keys(node.localizedDescriptions ?? {})) langs.add(lang);
  for (const input of node.inputs ?? []) {
    for (const item of input.list ?? []) {
      for (const lang of Object.keys(item.localizedLabels ?? {})) langs.add(lang);
      for (const lang of Object.keys(item.localizedDescriptions ?? {})) langs.add(lang);
    }
  }
  for (const child of node.children ?? []) walkWebTemplateLanguages(child, langs);
}

/** Prefer default language first, then remaining codes sorted. */
export function orderLanguages(preferred: string | undefined, languages: string[]): string[] {
  const unique = [...new Set(languages.filter(Boolean))];
  if (!preferred) return unique.sort((a, b) => a.localeCompare(b));
  return [
    preferred,
    ...unique.filter((lang) => lang !== preferred).sort((a, b) => a.localeCompare(b)),
  ];
}

/** Extract term text from OPT/AOM term entry shapes. */
export function termTextFromEntry(val: unknown): string | undefined {
  if (typeof val === "string" && val && val !== "[object Object]") return val;
  if (val && typeof val === "object") {
    const o = val as Record<string, unknown>;
    return termTextFromEntry(o.value) ?? termTextFromEntry(o.text) ?? termTextFromEntry(o["#text"]);
  }
  return undefined;
}

export function lookupTermText(terms: TermBag, nodeId?: string): string | undefined {
  return lookupTermInBag(terms, nodeId);
}

const ARCHETYPE_ID_RE = /^openEHR-/i;
const TEMPLATE_SLOT_ID_RE = /^at0\.\d/i;
/** Synthetic bag for Web Template composition roots whose nodeId is not an archetype id. */
export const TEMPLATE_ROOT_TERM_SCOPE = "__template_root__";

export function isArchetypeId(value?: string): boolean {
  return !!value && ARCHETYPE_ID_RE.test(value);
}

export function mergeTermMaps(
  ...maps: Array<Map<string, TermBag> | undefined>
): Map<string, TermBag> {
  const out = new Map<string, TermBag>();
  for (const map of maps) {
    if (!map) continue;
    for (const [id, bag] of map) {
      out.set(id, { ...out.get(id), ...bag });
    }
  }
  return out;
}

export function termBagsRecord(map: Map<string, TermBag>): Record<string, TermBag> {
  return Object.fromEntries(map);
}

/** Per-archetype bags from ehrtslib (`flattenToOperationalTemplate` / OPT XML parse). */
export function liveArchetypeTermsIndex(
  opt: OperationalTemplateWithTermScopes,
  lang: string,
): Map<string, TermBag> {
  return new Map(Object.entries(archetypeTermBagsForLanguage(opt, lang)));
}

/** True when `label` is empty or a bare RM class placeholder (e.g. `"element"`, `"SECTION"`). */
export function isGenericRmTypeLabel(label: string | undefined, rmType?: string): boolean {
  const trimmed = (label ?? "").trim();
  if (!trimmed) return true;
  if (isGenericRmFallbackLabel(trimmed, rmType)) return true;
  if (rmType) {
    const normLabel = trimmed.toLowerCase().replace(/[\s_]+/g, "_");
    const normRm = rmType.trim().toLowerCase().replace(/[\s_]+/g, "_");
    if (normLabel === normRm) return true;
  }
  return false;
}

function cleanTermDescription(raw: string | undefined, label?: string): string | undefined {
  const trimmed = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (
    lower === "*" ||
    lower === "-" ||
    lower === "@ internal @" ||
    lower === "unknown" ||
    lower === "no description" ||
    lower === "none"
  ) {
    return undefined;
  }
  if (label && lower === label.replace(/\s+/g, " ").trim().toLowerCase()) {
    return undefined;
  }
  return trimmed;
}

/** Look up a non-boilerplate clinical description for `nodeId` from a resolved TermBag. */
export function lookupTermDescription(
  terms: TermBag,
  nodeId?: string,
  label?: string,
): string | undefined {
  if (!nodeId) return undefined;
  const direct = cleanTermDescription(terms[nodeId]?.description, label);
  if (direct) return direct;
  if (isArchetypeId(nodeId)) {
    return cleanTermDescription(terms["at0000"]?.description, label);
  }
  return undefined;
}

function webTemplateNodeName(node: WebTemplateNode, lang: string): string | undefined {
  return node.localizedNames?.[lang] ??
    node.localizedName ??
    node.name ??
    Object.values(node.localizedNames ?? {})[0];
}

function webTemplateNodeDescription(node: WebTemplateNode, lang: string): string | undefined {
  return node.localizedDescriptions?.[lang] ??
    Object.values(node.localizedDescriptions ?? {})[0];
}

function putTerm(
  index: Map<string, TermBag>,
  scope: string,
  code: string,
  text: string,
  overwrite = false,
  description?: string,
): void {
  const bag = index.get(scope) ?? {};
  const existing = bag[code]?.text;
  const cleanDesc = cleanTermDescription(description, text);
  if (existing && isGenericRmTypeLabel(text) && !isGenericRmTypeLabel(existing)) {
    if (cleanDesc && !bag[code]?.description) {
      bag[code] = { ...bag[code], description: cleanDesc };
    }
    index.set(scope, bag);
    return;
  }
  if (overwrite || !existing || (isGenericRmTypeLabel(existing) && !isGenericRmTypeLabel(text))) {
    const prevDesc = bag[code]?.description;
    bag[code] = cleanDesc || prevDesc
      ? { text, description: cleanDesc ?? prevDesc }
      : { text };
  } else if (cleanDesc && !bag[code]?.description) {
    bag[code] = { ...bag[code], description: cleanDesc };
  }
  index.set(scope, bag);
}

function occurrenceName(node: WebTemplateNode, defaultLang: string): string | undefined {
  return node.localizedNames?.[defaultLang] ?? node.name ?? node.localizedName;
}

function occurrenceScope(archetypeId: string, name?: string): string {
  return name ? `${archetypeId},'${name}'` : archetypeId;
}

/**
 * Display names from a Web Template tree, keyed by owning archetype id.
 * Repeated archetypes (two `SECTION.adhoc` headings) also get an occurrence
 * key `archetypeId,'Default-language name'` so OPT AQL name predicates resolve.
 */
export function buildWebTemplateTermsIndex(
  webTemplate: WebTemplate,
  preferredLang?: string,
): Map<string, TermBag> {
  const index = new Map<string, TermBag>();
  const available = availableWebTemplateLanguages(webTemplate);
  const defaultLang = webTemplate.defaultLanguage || available[0] || "en";
  const lang = preferredLang && available.includes(preferredLang)
    ? preferredLang
    : defaultLang;

  function record(node: WebTemplateNode, inherited: string | undefined): string | undefined {
    if (node.max === 0) return inherited;
    const name = webTemplateNodeName(node, lang);
    const desc = webTemplateNodeDescription(node, lang);
    if (isArchetypeId(node.nodeId)) {
      const qualified = occurrenceScope(node.nodeId!, occurrenceName(node, defaultLang));
      if (name) {
        putTerm(index, node.nodeId!, node.nodeId!, name, false, desc);
        putTerm(index, node.nodeId!, "at0000", name, false, desc);
        putTerm(index, qualified, node.nodeId!, name, true, desc);
        putTerm(index, qualified, "at0000", name, true, desc);
      }
      return qualified;
    }
    if (inherited && node.nodeId && name) {
      putTerm(index, inherited, node.nodeId, name, true, desc);
    }
    return inherited;
  }

  function walk(node: WebTemplateNode, inherited: string | undefined): void {
    if (node.max === 0) return;
    const scope = record(node, inherited);
    for (const child of node.children ?? []) walk(child, scope);
  }

  const root = webTemplate.tree;
  const rootName = webTemplateNodeName(root, lang);
  const rootDesc = webTemplateNodeDescription(root, lang);
  const rootScope = isArchetypeId(root.nodeId)
    ? occurrenceScope(root.nodeId!, occurrenceName(root, defaultLang))
    : TEMPLATE_ROOT_TERM_SCOPE;
  if (rootName) {
    if (root.nodeId) putTerm(index, rootScope, root.nodeId, rootName, true, rootDesc);
    putTerm(index, rootScope, "at0000", rootName, true, rootDesc);
    if (isArchetypeId(root.nodeId)) {
      putTerm(index, root.nodeId!, root.nodeId!, rootName, false, rootDesc);
      putTerm(index, root.nodeId!, "at0000", rootName, false, rootDesc);
    }
  }
  walk(root, rootScope);
  return index;
}

export function termScopeOf(
  node: TermScopeMeta & { archetype_ref?: string },
  inherited?: string,
): string | undefined {
  return ehrtslibTermScopeOf(node) ?? node.archetype_ref ?? inherited;
}

export function nameFallbackOf(
  node: TermScopeMeta & { node_id?: string; archetype_ref?: string },
): string | undefined {
  const tagged = node[TERM_NAME_FALLBACK_NODE_ID_KEY];
  if (tagged) return tagged;
  const nodeId = node.node_id;
  if (nodeId && TEMPLATE_SLOT_ID_RE.test(nodeId) && (node.archetype_ref || node[TERM_ARCHETYPE_SCOPE_KEY])) {
    return "at0000";
  }
  return undefined;
}

export function locatableNodeLabel(
  nodeId: string | undefined,
  rmType: string,
  scope: string | undefined,
  nameFallback: string | undefined,
  templateTerms: TermBag,
  archetypeTerms: Record<string, TermBag>,
): string {
  return resolveLocatableLabel(
    nodeId,
    nameFallback,
    templateTerms,
    archetypeTerms,
    scope,
  ) ?? nodeId ?? rmType;
}

export function publicArchetypeRef(scope?: string): string | undefined {
  if (!scope || scope.startsWith("__") || scope.startsWith("wt:")) return undefined;
  return scope.replace(/#.*$/, "");
}

export function mergedOntologyTerms(
  opt: {
    original_language?: unknown;
    ontology?: { original_language?: { code_string?: string }; term_definitions?: Record<string, TermBag> };
  },
  lang: string,
): TermBag {
  return selectTermBag(opt.ontology?.term_definitions, lang, resolveOptLanguage(opt));
}
