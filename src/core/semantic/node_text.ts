/**
 * Node metadata serialization and EmbeddingGemma prompt formatting (#399).
 *
 * Pure TypeScript (zero DOM/network deps) so serialization, language priority,
 * and schema corpus hashing are unit-tested directly in Deno.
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
  /** Optional openEHR RM type or schema datatype (e.g. `DV_QUANTITY`, `string`). */
  rmType?: string;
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
}

const MAX_DESCRIPTION_CHARS = 240;
const MAX_SAMPLE_VALUES = 4;
const MAX_SAMPLE_VALUE_CHARS = 48;

function cleanFragment(raw: string | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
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
 * Turn a Source or Target schema node into a concise metadata string and
 * EmbeddingGemma document prompt (`title: <title> | text: <body>`).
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
  const title = labels[0] || cleanFragment(node.path) || "none";
  const parts: string[] = [];

  if (labels.length > 0) {
    parts.push(labels.join(" / "));
  }
  const parents = (node.parentLabels ?? [])
    .map(cleanFragment)
    .filter(Boolean);
  if (parents.length > 0) {
    parts.push(`context: ${parents.join(" > ")}`);
  }
  const rmType = cleanFragment(node.rmType);
  if (rmType) {
    parts.push(`type: ${rmType}`);
  }
  const path = cleanFragment(node.path);
  if (path && path.toLowerCase() !== title.toLowerCase()) {
    parts.push(`path: ${path}`);
  }
  const desc = cleanFragment(node.description);
  if (desc) {
    const clipped = desc.length > MAX_DESCRIPTION_CHARS
      ? `${desc.slice(0, MAX_DESCRIPTION_CHARS - 1)}…`
      : desc;
    parts.push(clipped);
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
  return { title, text, documentPrompt };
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
 * Deterministic 64-bit FNV-1a hex fingerprint for a corpus of serialized node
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
