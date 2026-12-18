/**
 * Client-side vector index, Matryoshka L2 normalization, cosine similarity,
 * and hybrid lexical + semantic candidate ranking (#399).
 */
import type { CandidateSuggestion } from "../../treemap/lexical_match.ts";
import {
  type CachedEmbeddingCorpus,
  type EmbeddingCacheStore,
  MemoryEmbeddingCache,
} from "./idb_cache.ts";
import {
  formatHierarchicalMappingQueries,
  formatQueryForEmbedding,
  generalizeArrayPath,
  hashSemanticCorpus,
  type SemanticNodeInput,
  serializeNodeForEmbedding,
} from "./node_text.ts";

export type SemanticSearchMode = "lexical" | "semantic" | "hybrid";
export type LocalModelStatus = "unloaded" | "loading" | "loaded";

export interface EmbeddingProgress {
  phase: "loading-runtime" | "downloading-model" | "embedding" | "ready" | "error";
  message: string;
  progressPct?: number;
  device?: "webgpu" | "wasm";
  cached?: boolean;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dims: number;
  embed(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]>;
  /** Warm runtime & load weights into memory without running a search query. */
  preload?(onProgress?: (p: EmbeddingProgress) => void): Promise<void>;
  /** Whether model weights or worker runtime are currently resident in RAM/VRAM. */
  isLoaded?(): boolean;
  /** Unload in-memory model/worker runtime without wiping persistent caches. */
  unload?(): Promise<void> | void;
  /** Subscribe to model loaded state transitions. */
  onStateChange?(listener: (loaded: boolean) => void): () => void;
}

export interface SemanticSearchHit {
  id: string;
  path: string;
  label: string;
  rmType?: string;
  /** Raw cosine similarity in [-1, 1]. */
  score: number;
  /** Mapped 0–99 likelihood percentage for UI display and hybrid blending. */
  likelihoodPct: number;
}

interface IndexedScope {
  hash: string;
  dims: number;
  nodes: readonly SemanticNodeInput[];
  /** Packed L2-normalized Float32Array of length `nodes.length * dims`. */
  vectors: Float32Array;
}

/**
 * Optionally MRL-truncate to `truncateDims` and L2-normalize a vector.
 * EmbeddingGemma supports Matryoshka truncation to 512, 256, or 128 dims.
 */
export function l2Normalize(vec: Float32Array, truncateDims?: number): Float32Array {
  const len = truncateDims && truncateDims > 0 && truncateDims < vec.length
    ? truncateDims
    : vec.length;
  const out = new Float32Array(len);
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = vec[i]!;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    const inv = 1 / norm;
    for (let i = 0; i < len; i++) out[i] = vec[i]! * inv;
  }
  return out;
}

/** Dot product of two L2-normalized vectors (or full cosine if not pre-normalized). */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA * normB);
  return denom > 0 ? dot / denom : 0;
}

/** Dot product against row `rowIndex` of a packed L2-normalized matrix. */
function dotPackedRow(
  query: Float32Array,
  matrix: Float32Array,
  rowIndex: number,
  dims: number,
): number {
  const offset = rowIndex * dims;
  let sum = 0;
  for (let i = 0; i < dims; i++) {
    sum += query[i]! * matrix[offset + i]!;
  }
  return sum;
}

/**
 * Map cosine similarity onto an intuitive 0–99% confidence scale.
 * EmbeddingGemma retrieval cosine scores typically fall in ~[0.15, 0.85].
 */
export function similarityToLikelihoodPct(score: number): number {
  if (!Number.isFinite(score) || score <= 0.1) return 0;
  const scaled = (score - 0.15) / 0.7;
  return Math.max(1, Math.min(99, Math.round(scaled * 99)));
}

/**
 * Blend semantic hits and lexical candidates into a single deduplicated,
 * confidence-ranked `CandidateSuggestion[]` list.
 */
export function blendHybridCandidates(
  semanticHits: readonly SemanticSearchHit[],
  lexicalCandidates: readonly CandidateSuggestion[],
  limit = 20,
): CandidateSuggestion[] {
  const byPath = new Map<
    string,
    {
      sem?: SemanticSearchHit;
      lex?: CandidateSuggestion;
    }
  >();

  for (const hit of semanticHits) {
    if (!hit.path.trim()) continue;
    const prev = byPath.get(hit.path);
    if (!prev || !prev.sem || hit.score > prev.sem.score) {
      byPath.set(hit.path, { ...prev, sem: hit });
    }
  }
  for (const cand of lexicalCandidates) {
    if (!cand.sourcePath.trim()) continue;
    const prev = byPath.get(cand.sourcePath);
    if (!prev || !prev.lex || cand.likelihoodPct > prev.lex.likelihoodPct) {
      byPath.set(cand.sourcePath, { ...prev, lex: cand });
    }
  }

  const out: CandidateSuggestion[] = [];
  for (const [path, { sem, lex }] of byPath.entries()) {
    if (sem && lex) {
      // Weighted hybrid blend with a small agreement bonus when both signals agree.
      const blended = Math.min(
        99,
        Math.round(sem.likelihoodPct * 0.62 + lex.likelihoodPct * 0.38 + 4),
      );
      out.push({
        sourcePath: path,
        label: lex.label || sem.label,
        likelihoodPct: blended,
        origin: "hybrid",
        reason: `semantic ${sem.likelihoodPct}% + lexical ${lex.likelihoodPct}%`,
        type: lex.type || sem.rmType,
      });
    } else if (sem) {
      out.push({
        sourcePath: path,
        label: sem.label,
        likelihoodPct: sem.likelihoodPct,
        origin: "semantic",
        reason: `semantic similarity ${sem.likelihoodPct}%`,
        type: sem.rmType,
      });
    } else if (lex) {
      out.push(lex);
    }
  }

  out.sort((a, b) =>
    b.likelihoodPct - a.likelihoodPct || a.sourcePath.localeCompare(b.sourcePath)
  );

  const byCanonical = new Map<string, CandidateSuggestion>();
  for (const c of out) {
    const { canonicalPath, isIndexedInstance } = generalizeArrayPath(c.sourcePath);
    if (!isIndexedInstance && !byCanonical.has(canonicalPath)) {
      byCanonical.set(canonicalPath, c);
    }
  }
  if (byCanonical.size === 0) return out.slice(0, limit);

  const kept: CandidateSuggestion[] = [];
  for (const c of out) {
    const { canonicalPath, isIndexedInstance } = generalizeArrayPath(c.sourcePath);
    if (!isIndexedInstance) {
      kept.push(c);
    } else {
      const schemaCand = byCanonical.get(canonicalPath);
      if (schemaCand) {
        if (c.likelihoodPct > schemaCand.likelihoodPct) {
          schemaCand.likelihoodPct = c.likelihoodPct;
        }
      } else {
        kept.push(c);
      }
    }
  }
  kept.sort((a, b) =>
    b.likelihoodPct - a.likelihoodPct || a.sourcePath.localeCompare(b.sourcePath)
  );
  return kept.slice(0, limit);
}

const DEFAULT_EMBED_BATCH_SIZE = 16;

export class SemanticVectorIndex {
  private readonly scopes = new Map<string, IndexedScope>();
  private readonly queryCache = new Map<string, Float32Array>();
  private readonly pendingIndex = new Map<string, Promise<{ cached: boolean; count: number }>>();
  private readonly stateListeners = new Set<(loaded: boolean) => void>();
  private readonly statusListeners = new Set<(status: LocalModelStatus) => void>();
  private readonly preloadProgressListeners = new Set<(p: EmbeddingProgress) => void>();
  private loadedFallback = false;
  private lastNotifiedLoaded = false;
  private lastNotifiedStatus: LocalModelStatus = "unloaded";
  private activeLoadOps = 0;
  private loadGeneration = 0;
  private pendingPreload: Promise<void> | null = null;
  private providerUnsub: (() => void) | null = null;

  constructor(
    private provider: EmbeddingProvider,
    private readonly cache: EmbeddingCacheStore = new MemoryEmbeddingCache(),
    private readonly batchSize = DEFAULT_EMBED_BATCH_SIZE,
  ) {
    this.lastNotifiedLoaded = this.isModelLoaded();
    this.lastNotifiedStatus = this.getModelStatus();
    this.bindProviderListener();
  }

  private bindProviderListener(): void {
    this.providerUnsub?.();
    this.providerUnsub = this.provider.onStateChange?.((loaded) => {
      this.notifyStateChange(loaded);
    }) ?? null;
  }

  private emitStatusChange(): void {
    const status = this.getModelStatus();
    if (this.lastNotifiedStatus === status) return;
    this.lastNotifiedStatus = status;
    for (const listener of [...this.statusListeners]) listener(status);
  }

  private notifyStateChange(loaded: boolean): void {
    if (this.lastNotifiedLoaded !== loaded) {
      this.lastNotifiedLoaded = loaded;
      for (const listener of [...this.stateListeners]) listener(loaded);
    }
    this.emitStatusChange();
  }

  isModelLoaded(): boolean {
    return this.provider.isLoaded ? this.provider.isLoaded() : this.loadedFallback;
  }

  isModelLoading(): boolean {
    return this.activeLoadOps > 0 && !this.isModelLoaded();
  }

  getModelStatus(): LocalModelStatus {
    if (this.isModelLoaded()) return "loaded";
    if (this.activeLoadOps > 0) return "loading";
    return "unloaded";
  }

  onModelStateChange(listener: (loaded: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onModelStatusChange(listener: (status: LocalModelStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  setProvider(next: EmbeddingProvider): void {
    this.providerUnsub?.();
    this.providerUnsub = null;
    this.provider = next;
    this.loadGeneration++;
    this.loadedFallback = false;
    this.activeLoadOps = 0;
    this.pendingPreload = null;
    this.preloadProgressListeners.clear();
    this.scopes.clear();
    this.queryCache.clear();
    this.pendingIndex.clear();
    this.bindProviderListener();
    this.notifyStateChange(this.isModelLoaded());
  }

  /**
   * Warm the embedding runtime & load weights into memory ahead of search.
   * Deduplicates concurrent preloads and reports progress to all waiters.
   */
  async preloadModel(onProgress?: (p: EmbeddingProgress) => void): Promise<void> {
    if (this.isModelLoaded()) {
      onProgress?.({
        phase: "ready",
        message: "EmbeddingGemma ready",
        progressPct: 100,
        cached: true,
      });
      return;
    }
    if (onProgress) this.preloadProgressListeners.add(onProgress);
    try {
      if (!this.pendingPreload) {
        const gen = this.loadGeneration;
        const fanout = (p: EmbeddingProgress) => {
          for (const listener of [...this.preloadProgressListeners]) listener(p);
        };
        const job = (async () => {
          this.activeLoadOps++;
          this.emitStatusChange();
          try {
            if (this.provider.preload) {
              await this.provider.preload(fanout);
              if (
                gen === this.loadGeneration &&
                !this.provider.isLoaded &&
                !this.loadedFallback
              ) {
                this.loadedFallback = true;
                this.notifyStateChange(true);
              }
            } else {
              await this.embedWithProvider(["task: search result | query: warmup"], fanout);
            }
          } finally {
            if (gen === this.loadGeneration) {
              this.activeLoadOps = Math.max(0, this.activeLoadOps - 1);
              this.pendingPreload = null;
              this.emitStatusChange();
            }
          }
        })();
        this.pendingPreload = job;
      }
      await this.pendingPreload;
    } finally {
      if (onProgress) this.preloadProgressListeners.delete(onProgress);
    }
  }

  /**
   * Unload the in-memory embedding runtime/model to free RAM/VRAM.
   * Preserves persistent IndexedDB / Cache API storage for quick reload later.
   */
  async unloadModel(): Promise<void> {
    this.loadGeneration++;
    this.activeLoadOps = 0;
    this.pendingPreload = null;
    this.preloadProgressListeners.clear();
    this.scopes.clear();
    this.queryCache.clear();
    this.pendingIndex.clear();
    this.loadedFallback = false;
    try {
      await this.provider.unload?.();
    } finally {
      this.notifyStateChange(this.isModelLoaded());
    }
  }

  get modelId(): string {
    return this.provider.modelId;
  }

  get dims(): number {
    return this.provider.dims;
  }

  /**
   * Ensure all `nodes` under `scopeKey` (e.g. `"target"` or `"source"`) are
   * embedded and cached. Hits IndexedDB / memory cache when unchanged.
   */
  async ensureIndexed(
    scopeKey: string,
    nodes: readonly SemanticNodeInput[],
    languagePriority?: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<{ cached: boolean; count: number }> {
    if (nodes.length === 0) {
      this.scopes.delete(scopeKey);
      return { cached: true, count: 0 };
    }

    const serialized = nodes.map((n) => ({
      id: n.id,
      documentPrompt: serializeNodeForEmbedding(n, languagePriority).documentPrompt,
    }));
    const hash = hashSemanticCorpus(this.provider.modelId, this.provider.dims, serialized);

    const existing = this.scopes.get(scopeKey);
    if (existing && existing.hash === hash) {
      onProgress?.({
        phase: "ready",
        message: `Indexed ${nodes.length} nodes (cached)`,
        progressPct: 100,
        cached: true,
      });
      return { cached: true, count: nodes.length };
    }

    const inflightKey = `${scopeKey}:${hash}`;
    const inflight = this.pendingIndex.get(inflightKey);
    if (inflight) return inflight;

    const job = (async (): Promise<{ cached: boolean; count: number }> => {
      try {
        const stored = await this.cache.get(hash);
        if (stored && stored.ids.length === nodes.length && stored.dims === this.provider.dims) {
          this.scopes.set(scopeKey, {
            hash,
            dims: stored.dims,
            nodes: [...nodes],
            vectors: stored.vectors,
          });
          onProgress?.({
            phase: "ready",
            message: `Loaded ${nodes.length} cached embeddings`,
            progressPct: 100,
            cached: true,
          });
          return { cached: true, count: nodes.length };
        }

        const dims = this.provider.dims;
        const packed = new Float32Array(nodes.length * dims);
        const total = serialized.length;

        for (let start = 0; start < total; start += this.batchSize) {
          const end = Math.min(total, start + this.batchSize);
          const batchTexts = serialized.slice(start, end).map((s) => s.documentPrompt);
          onProgress?.({
            phase: "embedding",
            message: `Embedding ${start}/${total} nodes…`,
            progressPct: Math.round((start / total) * 100),
          });
          const vecs = await this.embedWithProvider(batchTexts, onProgress);
          for (let i = 0; i < vecs.length; i++) {
            const normalized = l2Normalize(vecs[i]!, dims);
            packed.set(normalized, (start + i) * dims);
          }
        }

        const entry: CachedEmbeddingCorpus = {
          hash,
          modelId: this.provider.modelId,
          dims,
          ids: nodes.map((n) => n.id),
          vectors: packed,
          updatedAt: Date.now(),
        };
        await this.cache.put(entry);
        this.scopes.set(scopeKey, {
          hash,
          dims,
          nodes: [...nodes],
          vectors: packed,
        });
        onProgress?.({
          phase: "ready",
          message: `Indexed ${nodes.length} nodes`,
          progressPct: 100,
          cached: false,
        });
        return { cached: false, count: nodes.length };
      } finally {
        this.pendingIndex.delete(inflightKey);
      }
    })();

    this.pendingIndex.set(inflightKey, job);
    return await job;
  }

  private async embedWithProvider(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]> {
    const gen = this.loadGeneration;
    const trackLoad = !this.isModelLoaded();
    if (trackLoad) {
      this.activeLoadOps++;
      this.emitStatusChange();
    }
    try {
      const vectors = await this.provider.embed(texts, onProgress);
      if (gen === this.loadGeneration && !this.provider.isLoaded && !this.loadedFallback) {
        this.loadedFallback = true;
        this.notifyStateChange(true);
      }
      return vectors;
    } finally {
      if (trackLoad && gen === this.loadGeneration) {
        this.activeLoadOps = Math.max(0, this.activeLoadOps - 1);
        this.emitStatusChange();
      }
    }
  }

  private async embedQueries(
    formattedQueries: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]> {
    const missing: string[] = [];
    for (const q of formattedQueries) {
      if (!this.queryCache.has(q) && !missing.includes(q)) missing.push(q);
    }
    if (missing.length > 0) {
      const raws = await this.embedWithProvider(missing, onProgress);
      for (let i = 0; i < missing.length; i++) {
        const key = missing[i]!;
        const normalized = l2Normalize(raws[i]!, this.provider.dims);
        if (this.queryCache.size > 128) {
          const firstKey = this.queryCache.keys().next().value;
          if (firstKey !== undefined) this.queryCache.delete(firstKey);
        }
        this.queryCache.set(key, normalized);
      }
    }
    return formattedQueries.map((q) => this.queryCache.get(q)!);
  }

  /**
   * Rank indexed nodes under `scopeKey` by cosine similarity to `query`.
   * If `query` already starts with `"task:"` it is used verbatim; otherwise the
   * official EmbeddingGemma retrieval query prefix is prepended.
   */
  async search(
    scopeKey: string,
    query: string,
    options?: {
      limit?: number;
      minScore?: number;
      onProgress?: (p: EmbeddingProgress) => void;
    },
  ): Promise<SemanticSearchHit[]> {
    const scope = this.scopes.get(scopeKey);
    const trimmed = query.trim();
    if (!scope || !trimmed) return [];
    const formatted = trimmed.startsWith("task:")
      ? trimmed
      : formatQueryForEmbedding(trimmed);
    const [qVec] = await this.embedQueries([formatted], options?.onProgress);

    const limit = options?.limit ?? 25;
    const minScore = options?.minScore ?? 0.22;
    const hits: SemanticSearchHit[] = [];

    for (let i = 0; i < scope.nodes.length; i++) {
      const score = dotPackedRow(qVec!, scope.vectors, i, scope.dims);
      if (score < minScore) continue;
      const node = scope.nodes[i]!;
      hits.push({
        id: node.id,
        path: node.path,
        label: node.label,
        rmType: node.rmType,
        score,
        likelihoodPct: similarityToLikelihoodPct(score),
      });
    }

    hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return hits.slice(0, limit);
  }

  /**
   * Hierarchical mapping candidate search for a nested target leaf against
   * indexed source fields (handles nested openEHR `Pulse/Heart beat → Rate`
   * matching flat legacy keys like `$.pulse`, while keeping datatype safety so
   * text/coded siblings like `Body site` don't falsely match numeric fields).
   */
  async searchHierarchical(
    scopeKey: string,
    target: SemanticNodeInput,
    options?: {
      languagePriority?: readonly string[];
      limit?: number;
      minScore?: number;
      onProgress?: (p: EmbeddingProgress) => void;
    },
  ): Promise<SemanticSearchHit[]> {
    const scope = this.scopes.get(scopeKey);
    if (!scope) return [];

    const hq = formatHierarchicalMappingQueries(target, options?.languagePriority);
    const queryBatch = hq.parentConceptQuery
      ? [hq.qualifiedQuery, hq.parentConceptQuery]
      : [hq.qualifiedQuery];
    const [leafVec, parentVec] = await this.embedQueries(queryBatch, options?.onProgress);

    const limit = options?.limit ?? 16;
    const minScore = options?.minScore ?? 0.14;
    const hits: SemanticSearchHit[] = [];

    for (let i = 0; i < scope.nodes.length; i++) {
      const node = scope.nodes[i]!;
      const simLeaf = dotPackedRow(leafVec!, scope.vectors, i, scope.dims);
      const simParent = parentVec ? dotPackedRow(parentVec, scope.vectors, i, scope.dims) : -1;
      const compat = datatypeCompatibility(target.rmType, node.rmType);

      let score = simLeaf;
      if (parentVec) {
        if (hq.isGenericLeaf && compat !== "mismatch") {
          // Generic measurement/value leaves (`Rate`, `Value`, `Result`) often map
          // to a flat source key named after the clinical parent (`$.pulse`).
          score = Math.max(simLeaf, simParent * 0.96, simLeaf * 0.55 + simParent * 0.45);
        } else if (compat !== "mismatch") {
          // Specific leaves (`Systolic`, `Body site`) keep their own meaning
          // primary while using the parent concept as a soft disambiguator.
          score = Math.max(simLeaf, simLeaf * 0.78 + simParent * 0.22);
        }
      }

      if (compat === "match") {
        score = Math.min(0.99, score + 0.05);
      } else if (compat === "mismatch") {
        score -= 0.06;
      }

      if (score < minScore) continue;
      hits.push({
        id: node.id,
        path: node.path,
        label: node.label,
        rmType: node.rmType,
        score,
        likelihoodPct: similarityToLikelihoodPct(score),
      });
    }

    hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));

    // Instance-to-schema subsumption: if both a schema wildcard (`[*]`) and
    // concrete array instances (`[0]`, `[1]`, …) exist in the indexed corpus,
    // propagate the best evidence score onto the schema path and collapse
    // redundant concrete instances so repeating fields don't crowd the list.
    const canonicalInCorpus = new Set<string>();
    for (const node of scope.nodes) {
      const { canonicalPath, isIndexedInstance } = generalizeArrayPath(node.path);
      if (!isIndexedInstance) canonicalInCorpus.add(canonicalPath);
    }
    const mergedByCanonical = new Map<string, SemanticSearchHit>();
    const collapsed: SemanticSearchHit[] = [];
    for (const h of hits) {
      const { canonicalPath, isIndexedInstance } = generalizeArrayPath(h.path);
      if (!isIndexedInstance) {
        const prev = mergedByCanonical.get(canonicalPath);
        if (prev) {
          if (h.score > prev.score) {
            prev.score = h.score;
            prev.likelihoodPct = h.likelihoodPct;
          }
        } else {
          mergedByCanonical.set(canonicalPath, h);
          collapsed.push(h);
        }
      } else if (canonicalInCorpus.has(canonicalPath)) {
        const prev = mergedByCanonical.get(canonicalPath);
        if (prev) {
          if (h.score > prev.score) {
            prev.score = h.score;
            prev.likelihoodPct = h.likelihoodPct;
          }
        } else {
          const schemaNode = scope.nodes.find((n) => n.path.trim() === canonicalPath);
          const promoted: SemanticSearchHit = schemaNode
            ? {
              id: schemaNode.id,
              path: schemaNode.path,
              label: schemaNode.label,
              rmType: schemaNode.rmType ?? h.rmType,
              score: h.score,
              likelihoodPct: h.likelihoodPct,
            }
            : { ...h, id: canonicalPath, path: canonicalPath };
          mergedByCanonical.set(canonicalPath, promoted);
          collapsed.push(promoted);
        }
      } else {
        collapsed.push(h);
      }
    }
    collapsed.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return collapsed.slice(0, limit);
  }
}

type CoarseDatatype = "numeric" | "temporal" | "boolean" | "text" | "unknown";

function coarseDatatypeOf(raw?: string): CoarseDatatype {
  if (!raw) return "unknown";
  const u = raw.trim().toUpperCase();
  if (
    u === "DV_QUANTITY" || u === "DV_COUNT" || u === "DV_PROPORTION" ||
    u === "DV_ORDINAL" || u === "DV_SCALE" ||
    u.includes("INT") || u.includes("NUM") || u.includes("DEC") || u.includes("FLOAT") || u.includes("DOUBLE")
  ) {
    return "numeric";
  }
  if (u === "DV_DATE" || u === "DV_DATE_TIME" || u === "DV_TIME" || u.includes("DATE") || u.includes("TIME")) {
    return "temporal";
  }
  if (u === "DV_BOOLEAN" || u.includes("BOOL")) {
    return "boolean";
  }
  if (
    u === "DV_TEXT" || u === "DV_CODED_TEXT" || u === "CODE_PHRASE" || u === "DV_IDENTIFIER" ||
    u.includes("STRING") || u.includes("TEXT") || u.includes("CODE")
  ) {
    return "text";
  }
  return "unknown";
}

/**
 * Coarse compatibility between a target RM type and a source schema type.
 * JSON timestamps often arrive as `string`, so `temporal ↔ text` is neutral
 * rather than a mismatch; `numeric ↔ text` and `numeric ↔ boolean` are mismatches.
 */
export function datatypeCompatibility(
  targetRmType?: string,
  sourceType?: string,
): "match" | "mismatch" | "neutral" {
  const t = coarseDatatypeOf(targetRmType);
  const s = coarseDatatypeOf(sourceType);
  if (t === "unknown" || s === "unknown") return "neutral";
  if (t === s) return "match";
  if ((t === "temporal" && s === "text") || (t === "text" && s === "temporal")) {
    return "neutral";
  }
  return "mismatch";
}
