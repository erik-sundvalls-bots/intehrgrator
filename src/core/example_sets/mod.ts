/**
 * Example-set catalog: complete bundles of source schema + instances, target,
 * and optional Blockly mapping, loaded by URI.
 *
 * Bundled catalog lives at {@link BUNDLED_EXAMPLE_SETS_PATH}. In-repo assets live
 * under `test/fixtures/` (copied into `dist/` at build) and are referenced by
 * relative URIs resolved against the catalog URL. External targets may still use
 * absolute GitHub blob URLs.
 */

import { assertHttpUrl, toFetchableUrl } from "../../host/fetch_url.ts";

/** Bundled catalog shipped with the web app (fallback / first instance). */
export const BUNDLED_EXAMPLE_SETS_PATH = "examples/example-sets.json";

/**
 * Optional ehrtslib catalog URL once published there.
 * Until that file exists, the web app falls back to {@link BUNDLED_EXAMPLE_SETS_PATH}.
 */
export const EHRTSLIB_EXAMPLE_SETS_CATALOG_URL =
  "https://raw.githubusercontent.com/ErikSundvall/ehrtslib/main/examples/intehrgrator-example-sets.json";

export interface ExampleSetSource {
  schema?: string;
  instances: string[];
}

export interface ExampleSet {
  id: string;
  title: string;
  description?: string;
  source: ExampleSetSource;
  target?: string;
  /** Optional Blockly workspace JSON URI. */
  mapping?: string;
  /**
   * Optional Sheet / Decision table document URI. The file is a JSON
   * `SheetDocument` or an array of them (same shape as Project Bundle
   * `mapping.sheets`). Loaded after Blockly so Decision tables used by the
   * mapping are present at convert time.
   */
  sheets?: string;
  /** Optional Defaults Map (`maps_create_with` Blockly JSON) URI. */
  defaults?: string;
  /** Optional graded Learning Path level (1–7). */
  level?: number;
  /** Optional Learning Path track ("A" | "B" | "C" | "D"). */
  track?: "A" | "B" | "C" | "D";
  /** Optional short lesson summary for the Learning Path menu. */
  lesson?: string;
  /** Optional problem-family label grouping unmapped/mapped variants. */
  family?: string;
  /** Optional id of the mapped reference ExampleSet for Compare with answer. */
  answerSetId?: string;
}

export interface ExampleSetCatalog {
  version: 1;
  catalogUrl: string;
  sets: ExampleSet[];
}

export function parseExampleSetCatalog(text: string, catalogUrl: string): ExampleSetCatalog {
  const base = toFetchableUrl(catalogUrl);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Example-set catalog is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Example-set catalog must be a JSON object");
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.version !== 1) {
    throw new Error(`Unsupported example-set catalog version: ${String(raw.version)}`);
  }
  if (!Array.isArray(raw.sets)) {
    throw new Error("Example-set catalog is missing a sets array");
  }

  const seen = new Set<string>();
  const sets: ExampleSet[] = [];
  for (const [index, item] of raw.sets.entries()) {
    const set = parseSet(item, base, index);
    if (seen.has(set.id)) {
      throw new Error(`Duplicate example-set id: ${set.id}`);
    }
    seen.add(set.id);
    sets.push(set);
  }

  return { version: 1, catalogUrl: base, sets };
}

function parseSet(item: unknown, catalogUrl: string, index: number): ExampleSet {
  const prefix = `sets[${index}]`;
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error(`${prefix} must be an object`);
  }
  const raw = item as Record<string, unknown>;
  const id = requiredString(raw.id, `${prefix}.id`);
  const title = requiredString(raw.title, `${prefix}.title`);
  const description = optionalString(raw.description, `${prefix}.description`);
  if (!raw.source || typeof raw.source !== "object" || Array.isArray(raw.source)) {
    throw new Error(`${prefix}.source must be an object`);
  }
  const sourceRaw = raw.source as Record<string, unknown>;
  const schema = sourceRaw.schema
    ? resolveCatalogUri(
      requiredString(sourceRaw.schema, `${prefix}.source.schema`),
      catalogUrl,
    )
    : undefined;
  if (!Array.isArray(sourceRaw.instances)) {
    throw new Error(`${prefix}.source.instances must be an array of URIs`);
  }
  const instances = sourceRaw.instances.map((entry, i) =>
    resolveCatalogUri(
      requiredString(entry, `${prefix}.source.instances[${i}]`),
      catalogUrl,
    )
  );
  const target = raw.target
    ? resolveCatalogUri(requiredString(raw.target, `${prefix}.target`), catalogUrl)
    : undefined;
  const mapping = raw.mapping === undefined
    ? undefined
    : resolveCatalogUri(requiredString(raw.mapping, `${prefix}.mapping`), catalogUrl);
  const sheets = raw.sheets === undefined
    ? undefined
    : resolveCatalogUri(requiredString(raw.sheets, `${prefix}.sheets`), catalogUrl);
  const defaults = raw.defaults === undefined
    ? undefined
    : resolveCatalogUri(requiredString(raw.defaults, `${prefix}.defaults`), catalogUrl);
  const level = typeof raw.level === "number" && Number.isInteger(raw.level) && raw.level >= 1 && raw.level <= 7
    ? raw.level
    : undefined;
  const track = raw.track === "A" || raw.track === "B" || raw.track === "C" || raw.track === "D"
    ? raw.track
    : undefined;
  const lesson = optionalString(raw.lesson, `${prefix}.lesson`);
  const family = optionalString(raw.family, `${prefix}.family`);
  const answerSetId = optionalString(raw.answerSetId, `${prefix}.answerSetId`);

  return {
    id,
    title,
    ...(description ? { description } : {}),
    source: { schema, instances },
    target,
    ...(mapping ? { mapping } : {}),
    ...(sheets ? { sheets } : {}),
    ...(defaults ? { defaults } : {}),
    ...(level !== undefined ? { level } : {}),
    ...(track ? { track } : {}),
    ...(lesson ? { lesson } : {}),
    ...(family ? { family } : {}),
    ...(answerSetId ? { answerSetId } : {}),
  };
}

export function resolveCatalogUri(ref: string, catalogUrl: string): string {
  const href = toFetchableUrl(ref, catalogUrl);
  const parsed = new URL(href);
  if (parsed.protocol === "file:") return href;
  assertHttpUrl(href);
  return href;
}

function requiredString(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${path} must be a non-empty string`);
  }
  return value.trim();
}

function optionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new Error(`${path} must be a string`);
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}
