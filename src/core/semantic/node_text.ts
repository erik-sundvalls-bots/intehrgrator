/**
 * Node metadata serialization and EmbeddingGemma prompt formatting (#399).
 *
 * Pure TypeScript (zero DOM/network deps) so hierarchical parent qualification,
 * openEHR boilerplate stripping, narrative description distillation, language
 * priority, and corpus hashing are unit-tested directly in Deno.
 */

export interface SemanticNodeInput {
  /** Stable node identifier (e.g. Blockly node id, slotId, or tree path). */
  id: string;
  /** Source expression / XPath / JSONPath or target slot/archetype path. */
  path: string;
  /** Primary display label in the active UI/model language. */
  label: string;
  /** Optional localized labels keyed by ISO language code (e.g. `{ sv, en }`). */
  localizedLabels?: Readonly<Record<string, string>>;
  /** Optional clinical parent labels from root toward this node. */
  parentLabels?: readonly string[];
  /** Optional owning attribute name (e.g. `protocol`, `state`, `other_context`, `effectiveDateTime`). */
  containingAttribute?: string;
  /** Optional openEHR RM type or schema datatype (e.g. `DV_QUANTITY`, `integer`). */
  rmType?: string;
  /** Optional constrained units (e.g. `["/min"]`, `["mm[Hg]"]`, `["kg"]`). */
  units?: readonly string[];
  /** Optional archetype description / schema documentation / annotations. */
  description?: string;
  /** Optional sample values from loaded Example Instance(s). */
  sampleValues?: readonly string[];
}

export interface SerializedSemanticNode {
  title: string;
  text: string;
  /** Official EmbeddingGemma document prompt: `title: <title> | text: <text>`. */
  documentPrompt: string;
  /** Nearest non-boilerplate clinical parent label, if any. */
  nearestParent?: string;
  /** Outer clinical ancestors above `nearestParent`. */
  clinicalParents: string[];
}

export interface HierarchicalMappingQueries {
  /** Primary parent-qualified leaf retrieval query. */
  qualifiedQuery: string;
  /** Secondary clinical-parent concept query for nested-target ↔ flat-source matching. */
  parentConceptQuery?: string;
  /** True when the leaf label itself is generic (e.g. `Rate`, `Value`, `Result`). */
  isGenericLeaf: boolean;
  /** Nearest non-boilerplate clinical parent label, if any. */
  nearestParent?: string;
}

const MAX_DESCRIPTION_CHARS = 150;
const MAX_SAMPLE_VALUES = 4;
const MAX_SAMPLE_VALUE_CHARS = 48;

/**
 * openEHR / schema structural wrapper labels that carry no clinical semantics
 * and otherwise separate a leaf (e.g. `Rate`) from its true clinical parent
 * (`Pulse/Heart beat`).
 */
const STRUCTURAL_WRAPPER_LABELS = new Set([
  "history",
  "event series",
  "any event",
  "any point in time event",
  "any interval event",
  "point event",
  "interval event",
  "structure",
  "tree",
  "item tree",
  "item list",
  "item single",
  "item table",
  "list",
  "data",
  "state",
  "protocol",
  "items",
  "content",
  "context",
  "other context",
  "ad hoc heading",
  "rubrik",
  "element",
  "cluster",
  "section",
  "observation",
  "evaluation",
  "instruction",
  "action",
  "admin entry",
  "composition",
  "properties",
  "root",
]);

/**
 * Generic measurement/attribute leaf labels whose clinical meaning depends
 * primarily on their owning archetype/parent container (e.g. `Pulse → Rate`,
 * `Respiration → Rate`, `Body weight → Weight/Value`).
 */
const GENERIC_CLINICAL_LEAVES = new Set([
  "rate",
  "value",
  "magnitude",
  "result",
  "measurement",
  "measure",
  "level",
  "score",
  "count",
  "amount",
  "quantity",
  "number",
  "reading",
  "text",
  "name",
  "label",
  "code",
  "status",
  "state",
  "comment",
  "description",
  "note",
  "notes",
  "date",
  "time",
  "timestamp",
  "date time",
  "datetime",
  "presence",
  "present",
  "finding",
  "summary",
  "unit",
  "units",
  // Swedish / Nordic equivalents
  "varde",
  "värde",
  "frekvens",
  "resultat",
  "niva",
  "nivå",
  "antal",
  "mangd",
  "mängd",
  "kommentar",
  "beskrivning",
  "anteckning",
  "datum",
  "tid",
  "tidpunkt",
  "enhet",
]);

function cleanFragment(raw: string | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

function normalizeWordKey(raw: string): string {
  return cleanFragment(raw)
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

/** Strip structural RM wrapper labels (`History`, `Any event`, `Structure`, …) and bare array indices from ancestors. */
export function filterClinicalParents(parentLabels?: readonly string[]): string[] {
  if (!parentLabels?.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of parentLabels) {
    const cleaned = cleanFragment(raw).replace(/\[(?:\*|\d*)\]$/g, "").trim();
    if (!cleaned) continue;
    const key = normalizeWordKey(cleaned);
    if (!key) continue;
    if (STRUCTURAL_WRAPPER_LABELS.has(key)) continue;
    if (/^at\d+(?:\.\d+)*$/i.test(key)) continue;
    if (/^\d+$/.test(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

/** True when `label` is a generic measurement/attribute leaf name (`Rate`, `Value`, …). */
export function isGenericClinicalLeaf(label: string): boolean {
  const key = normalizeWordKey(label);
  if (!key) return false;
  return GENERIC_CLINICAL_LEAVES.has(key);
}

/**
 * Distill an openEHR archetype or schema narrative description into a crisp,
 * high-signal single-sentence clue while discarding `@ internal @` boilerplate
 * and secondary caveat/example paragraphs that add semantic noise.
 */
export function distillClinicalDescription(
  raw: string | undefined,
  label?: string,
): string | undefined {
  let cleaned = cleanFragment(raw);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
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
  if (label && lower === cleanFragment(label).toLowerCase()) {
    return undefined;
  }

  // Drop trailing boilerplate/example clauses that often mention unrelated concepts.
  const caveatCut = cleaned.search(
    /\s+(?:for\s+example\b|e\.g\.\b|comment\s*:|note\s*:|not\s+to\s+be\s+used\b|this\s+data\s+element\s+is\b|use\s+to\s+record\s+additional\b)/i,
  );
  if (caveatCut > 24) {
    cleaned = cleaned.slice(0, caveatCut).trim();
  }

  // Keep only the first definitional sentence so multi-paragraph archetype prose doesn't dilute the vector.
  const firstSentence = /^(.+?[.!?])(?:\s+|$)/.exec(cleaned);
  if (firstSentence && firstSentence[1]!.length >= 16) {
    cleaned = firstSentence[1]!.trim();
  }

  if (cleaned.length > MAX_DESCRIPTION_CHARS) {
    cleaned = `${cleaned.slice(0, MAX_DESCRIPTION_CHARS - 1).trimEnd()}…`;
  }
  return cleaned || undefined;
}

/** Translate openEHR RM / JSON Schema datatype names into natural language hints. */
export function humanizeDatatype(rmType?: string): string | undefined {
  const raw = cleanFragment(rmType);
  if (!raw) return undefined;
  const upper = raw.toUpperCase();
  if (upper === "DV_QUANTITY") return "numeric quantity";
  if (upper === "DV_COUNT") return "integer count";
  if (upper === "DV_PROPORTION") return "numeric proportion";
  if (upper === "DV_ORDINAL" || upper === "DV_SCALE") return "ordinal score";
  if (upper === "DV_DATE_TIME") return "date time";
  if (upper === "DV_DATE") return "date";
  if (upper === "DV_TIME") return "time";
  if (upper === "DV_DURATION") return "duration";
  if (upper === "DV_BOOLEAN") return "boolean";
  if (upper === "DV_CODED_TEXT" || upper === "CODE_PHRASE") return "coded text";
  if (upper === "DV_TEXT") return "text";
  if (upper === "DV_IDENTIFIER") return "identifier";
  if (upper === "INTEGER" || upper === "NUMBER" || upper === "FLOAT" || upper === "DOUBLE" || upper === "DECIMAL") {
    return "numeric";
  }
  if (upper === "BOOLEAN") return "boolean";
  if (upper === "STRING") return "text";
  if (upper === "ELEMENT" || upper === "OBJECT" || upper === "ARRAY") return undefined;
  return raw;
}

const PLUMBING_ATTRIBUTES = new Set([
  "items",
  "data",
  "value",
  "content",
  "events",
  "children",
  "properties",
  "activities",
  "entries",
]);

function humanizeIdentifier(raw: string): string {
  return raw
    .replace(/^ATTR_/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Return a humanized containing attribute when it adds clinical/structural meaning (e.g. `protocol`, `state`, `other context`, `effective date time`). */
function meaningfulContainingAttribute(raw?: string): string | undefined {
  const cleaned = cleanFragment(raw);
  if (!cleaned) return undefined;
  const stripped = cleaned.replace(/^ATTR_/i, "");
  if (!stripped || PLUMBING_ATTRIBUTES.has(stripped.toLowerCase())) return undefined;
  const human = humanizeIdentifier(stripped);
  return human || undefined;
}

/** Extract clean, human-readable segments from legacy JSON/XML/FHIR paths (omitting noisy openEHR at-code slot paths). */
function readablePathSegments(rawPath: string): string[] {
  const path = cleanFragment(rawPath);
  if (!path) return [];
  // Raw openEHR slot paths (`template//content[openEHR-EHR-...]/data/at0002/...`) are pure noise for embeddings.
  if (/openEHR-EHR-|\/\/content|\/at\d{3,}/i.test(path)) return [];
  return path
    .replace(/^\$\.?/, "")
    .replace(/\[[^\]]*\]/g, "")
    .split(/[/.]+/)
    .map((seg) => humanizeIdentifier(seg))
    .filter((seg) => seg.length > 0 && !STRUCTURAL_WRAPPER_LABELS.has(seg.toLowerCase()));
}

/** Format human-readable source path segments while omitting noisy openEHR slot/at-code paths. */
function cleanReadablePath(rawPath: string, title: string): string | undefined {
  const segs = readablePathSegments(rawPath);
  if (segs.length === 0) return undefined;
  const human = segs.join(" > ");
  if (!human || human.toLowerCase() === title.toLowerCase()) return undefined;
  return human;
}

/** True when `label` already contains the significant clinical words of `parent`. */
function labelMentionsParent(label: string, parent: string): boolean {
  const normLabel = normalizeWordKey(label);
  const parentWords = normalizeWordKey(parent)
    .split(/[^a-z0-9åäöüñç]+/i)
    .filter((w) => w.length >= 3);
  if (parentWords.length === 0) return true;
  return parentWords.some((w) => normLabel.includes(w));
}

/** Order localized labels according to workspace language priority, deduplicated. */
function orderedLocalizedLabels(
  primary: string,
  localized: Readonly<Record<string, string>> | undefined,
  languagePriority?: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (val: string | undefined) => {
    const cleaned = cleanFragment(val);
    if (!cleaned) return;
    const norm = cleaned.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    out.push(cleaned);
  };

  if (localized && languagePriority && languagePriority.length > 0) {
    const priority = languagePriority.map((l) => l.toLowerCase());
    for (const lang of priority) {
      for (const [k, v] of Object.entries(localized)) {
        if (k.toLowerCase() === lang) push(v);
      }
    }
  }
  push(primary);
  if (localized) {
    for (const v of Object.values(localized)) push(v);
  }
  return out;
}

/**
 * Turn a Source or Target schema node into a concise, hierarchically qualified
 * metadata string and EmbeddingGemma document prompt (`title: <title> | text: <body>`).
 *
 * Works across openEHR (clinical archetype/template labels + containing attribute),
 * FHIR (profile labels + resource attributes), and legacy JSON/XML (nested object
 * & attribute path segments).
 */
export function serializeNodeForEmbedding(
  node: SemanticNodeInput,
  languagePriority?: readonly string[],
): SerializedSemanticNode {
  const labels = orderedLocalizedLabels(
    node.label,
    node.localizedLabels,
    languagePriority,
  );
  const rawBaseLabel = labels[0] || cleanFragment(node.path) || "none";
  const attrHint = meaningfulContainingAttribute(node.containingAttribute);

  // If the label itself is bare structural boilerplate (e.g. `List`, `Tree`, `items`)
  // and we have a meaningful containing attribute (`protocol`, `state`, `other context`),
  // elevate the containing attribute as the effective node concept.
  const baseLabel =
    STRUCTURAL_WRAPPER_LABELS.has(normalizeWordKey(rawBaseLabel)) && attrHint
      ? attrHint
      : rawBaseLabel;

  // Combine explicit parentLabels with multi-level segments from legacy JSON/XML/FHIR paths.
  const explicitParents = filterClinicalParents(node.parentLabels);
  const pathAncestors = readablePathSegments(node.path).slice(0, -1);
  const mergedParents = explicitParents.length >= pathAncestors.length
    ? explicitParents
    : filterClinicalParents([...pathAncestors, ...explicitParents]);
  // Keep up to 6 meaningful clinical levels so deep paths retain full context.
  const clinicalParents = mergedParents.slice(-6);
  const nearestParent = clinicalParents.length > 0
    ? clinicalParents[clinicalParents.length - 1]
    : undefined;
  const outerParents = clinicalParents.slice(0, -1);

  // Qualify the lead concept with its nearest clinical parent when the leaf
  // doesn't already mention it (e.g. `Pulse/Heart beat — Rate`, `vitals — pulse`).
  const title = nearestParent && !labelMentionsParent(baseLabel, nearestParent)
    ? `${nearestParent} — ${baseLabel}`
    : baseLabel;

  const parts: string[] = [];
  if (labels.length > 1) {
    parts.push(
      nearestParent && !labelMentionsParent(baseLabel, nearestParent)
        ? `${nearestParent} — ${labels.join(" / ")}`
        : labels.join(" / "),
    );
  } else {
    parts.push(title);
  }

  if (outerParents.length > 0) {
    parts.push(`context: ${outerParents.join(" > ")}`);
  }

  if (attrHint && !labelMentionsParent(title, attrHint)) {
    parts.push(`attribute: ${attrHint}`);
  }

  const units = (node.units ?? []).map(cleanFragment).filter(Boolean).slice(0, 4);
  if (units.length > 0) {
    parts.push(`units: ${units.join(", ")}`);
  }

  const desc = distillClinicalDescription(node.description, baseLabel);
  if (desc) {
    parts.push(desc);
  }

  const dtype = humanizeDatatype(node.rmType);
  if (dtype) {
    parts.push(`type: ${dtype}`);
  }

  const readablePath = cleanReadablePath(node.path, baseLabel);
  if (readablePath && readablePath.toLowerCase() !== title.toLowerCase()) {
    parts.push(`path: ${readablePath}`);
  }

  const samples = (node.sampleValues ?? [])
    .map(cleanFragment)
    .filter(Boolean)
    .slice(0, MAX_SAMPLE_VALUES)
    .map((v) =>
      v.length > MAX_SAMPLE_VALUE_CHARS
        ? `${v.slice(0, MAX_SAMPLE_VALUE_CHARS - 1)}…`
        : v
    );
  if (samples.length > 0) {
    parts.push(`examples: ${samples.join(", ")}`);
  }

  const text = parts.join(" | ");
  const documentPrompt = `title: ${title || "none"} | text: ${text || title}`;
  return { title, text, documentPrompt, nearestParent, clinicalParents };
}

/** Official EmbeddingGemma retrieval query prompt prefix. */
export function formatQueryForEmbedding(query: string): string {
  return `task: search result | query: ${cleanFragment(query)}`;
}

/**
 * Format a target slot as an EmbeddingGemma retrieval query for matching
 * against indexed source fields (including cross-language Swedish ↔ English).
 */
export function formatMappingQueryForEmbedding(
  target: SemanticNodeInput,
  languagePriority?: readonly string[],
): string {
  const serialized = serializeNodeForEmbedding(target, languagePriority);
  return formatQueryForEmbedding(serialized.text || serialized.title);
}

/**
 * Build dual hierarchical EmbeddingGemma queries for a target slot:
 * 1. `qualifiedQuery`: multi-level parent-qualified leaf + attribute + units + distilled description.
 * 2. `parentConceptQuery`: up to the last 3 clinical ancestors + units + datatype, enabling
 *    deeply nested openEHR/FHIR/XML leaves (`Vital signs > Pulse/Heart beat → Rate`,
 *    `Obstetric history > Past pregnancy > Delivery → Weight`) to match flat or shallower
 *    source keys when datatypes agree.
 */
export function formatHierarchicalMappingQueries(
  target: SemanticNodeInput,
  languagePriority?: readonly string[],
): HierarchicalMappingQueries {
  const serialized = serializeNodeForEmbedding(target, languagePriority);
  const qualifiedQuery = formatQueryForEmbedding(serialized.text || serialized.title);
  const isGenericLeaf = isGenericClinicalLeaf(target.label);
  const nearestParent = serialized.nearestParent;

  if (!nearestParent) {
    return { qualifiedQuery, isGenericLeaf };
  }

  const parentChain = serialized.clinicalParents.slice(-3).join(" > ");
  const parentParts: string[] = [parentChain || nearestParent];
  const attrHint = meaningfulContainingAttribute(target.containingAttribute);
  if (attrHint && !labelMentionsParent(parentChain, attrHint)) {
    parentParts.push(`attribute: ${attrHint}`);
  }
  const units = (target.units ?? []).map(cleanFragment).filter(Boolean).slice(0, 4);
  if (units.length > 0) parentParts.push(`units: ${units.join(", ")}`);
  const desc = distillClinicalDescription(target.description, target.label);
  if (desc) parentParts.push(desc);
  const dtype = humanizeDatatype(target.rmType);
  if (dtype) parentParts.push(`type: ${dtype}`);

  return {
    qualifiedQuery,
    parentConceptQuery: formatQueryForEmbedding(parentParts.join(" | ")),
    isGenericLeaf,
    nearestParent,
  };
}

/**
 * Deterministic 128-bit FNV-1a hex fingerprint for a corpus of serialized node
 * prompts + model id + truncation dimensions, used as the IndexedDB cache key.
 */
export function hashSemanticCorpus(
  modelId: string,
  dims: number,
  items: readonly { id: string; documentPrompt: string }[],
): string {
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x100000001b3n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  const feed = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const code = BigInt(str.charCodeAt(i));
      h1 = ((h1 ^ code) * prime) & mask;
      h2 = ((h2 ^ (code + 31n)) * prime) & mask;
    }
    h1 = ((h1 ^ 0xffn) * prime) & mask;
  };

  feed(modelId);
  feed(String(dims));
  feed(String(items.length));
  for (const item of items) {
    feed(item.id);
    feed(item.documentPrompt);
  }
  return `${h1.toString(16).padStart(16, "0")}${h2.toString(16).padStart(16, "0")}`;
}

/**
 * Generalize concrete positional array indices in a source path to its
 * schema-level repeating pattern:
 * - JSONPath: `$.measurements[1].pulse` → `$.measurements[*].pulse`
 * - XPath:    `/record/measurement[2]/pulse` → `/record/measurement/pulse`
 */
export function generalizeArrayPath(
  path: string,
): { canonicalPath: string; isIndexedInstance: boolean } {
  const trimmed = path.trim();
  if (!trimmed) return { canonicalPath: trimmed, isIndexedInstance: false };
  const isXPath = trimmed.startsWith("/") && !trimmed.startsWith("$");
  const canonicalPath = isXPath
    ? trimmed.replace(/\[\s*\d+\s*\]/g, "")
    : trimmed.replace(/\[\s*\d+\s*\]/g, "[*]");
  return {
    canonicalPath,
    isIndexedInstance: canonicalPath !== trimmed,
  };
}

export interface CanonicalizableSourceField {
  path: string;
  label: string;
  type?: string;
  description?: string;
  parentLabels?: string[];
  sampleValues?: string[];
}

/**
 * Normalize a combined Schema + Example Instance source field list via
 * instance-to-schema generalization:
 * - Propagates concrete instance evidence (`sampleValues`, fallback `type` and
 *   `description`) from indexed paths (`$.measurements[1].pulse`, `[2]`, …) up
 *   onto their canonical repeating schema path (`$.measurements[*].pulse` or
 *   unindexed XPath), eliminating the asymmetry where concrete instances had
 *   example values while schema `[*]` nodes did not.
 * - Subsumes redundant concrete `[k]` occurrences under their canonical schema
 *   path when the schema path exists (or when 2+ concrete indices share the
 *   same repeating pattern in an example-only source).
 */
export function canonicalizeSourceFields<T extends CanonicalizableSourceField>(
  fields: readonly T[],
): T[] {
  interface Group {
    canonicalPath: string;
    canonical?: T;
    instances: T[];
    firstOrder: number;
  }

  const groups = new Map<string, Group>();
  let order = 0;

  for (const f of fields) {
    const trimmed = f.path.trim();
    if (!trimmed) continue;
    const { canonicalPath, isIndexedInstance } = generalizeArrayPath(trimmed);
    let grp = groups.get(canonicalPath);
    if (!grp) {
      grp = { canonicalPath, instances: [], firstOrder: order++ };
      groups.set(canonicalPath, grp);
    }
    if (isIndexedInstance) {
      grp.instances.push(f);
    } else if (!grp.canonical) {
      grp.canonical = { ...f, path: canonicalPath };
    } else {
      // Merge duplicate canonical definitions (prefer schema metadata + collect samples).
      const mergedSamples = mergeUniqueSamples(grp.canonical.sampleValues, f.sampleValues);
      grp.canonical = {
        ...grp.canonical,
        type: grp.canonical.type || f.type,
        description: grp.canonical.description || f.description,
        parentLabels: grp.canonical.parentLabels?.length
          ? grp.canonical.parentLabels
          : f.parentLabels,
        ...(mergedSamples.length > 0 ? { sampleValues: mergedSamples } : {}),
      };
    }
  }

  const out: T[] = [];
  for (const grp of groups.values()) {
    if (grp.canonical) {
      // Propagate observed sample values & fallback metadata from concrete instances onto the schema path.
      let samples = grp.canonical.sampleValues ? [...grp.canonical.sampleValues] : [];
      let type = grp.canonical.type;
      let description = grp.canonical.description;
      let parentLabels = grp.canonical.parentLabels;
      for (const inst of grp.instances) {
        samples = mergeUniqueSamples(samples, inst.sampleValues);
        if (!type && inst.type) type = inst.type;
        if (!description && inst.description) description = inst.description;
        if (!parentLabels?.length && inst.parentLabels?.length) {
          parentLabels = inst.parentLabels;
        }
      }
      out.push({
        ...grp.canonical,
        ...(type ? { type } : {}),
        ...(description ? { description } : {}),
        ...(parentLabels?.length ? { parentLabels } : {}),
        ...(samples.length > 0 ? { sampleValues: samples } : {}),
      });
    } else if (grp.instances.length >= 2) {
      // Multiple concrete indices of the same repeating field in an example-only
      // document (no schema loaded): synthesize the generalized `[*]` / unindexed path.
      const first = grp.instances[0]!;
      let samples: string[] = [];
      let type = first.type;
      let description = first.description;
      for (const inst of grp.instances) {
        samples = mergeUniqueSamples(samples, inst.sampleValues);
        if (!type && inst.type) type = inst.type;
        if (!description && inst.description) description = inst.description;
      }
      const cleanParents = first.parentLabels
        ?.map((p) => p.replace(/\[(?:\*|\d+)\]$/g, "").trim())
        .filter((p) => p.length > 0 && !/^\d+$/.test(p));
      out.push({
        ...first,
        path: grp.canonicalPath,
        ...(type ? { type } : {}),
        ...(description ? { description } : {}),
        ...(cleanParents?.length ? { parentLabels: cleanParents } : {}),
        ...(samples.length > 0 ? { sampleValues: samples } : {}),
      });
    } else if (grp.instances.length === 1) {
      out.push(grp.instances[0]!);
    }
  }

  return out;
}

function mergeUniqueSamples(
  a?: readonly string[],
  b?: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of [a, b]) {
    if (!list) continue;
    for (const raw of list) {
      const s = raw.trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
      if (out.length >= MAX_SAMPLE_VALUES) return out;
    }
  }
  return out;
}
