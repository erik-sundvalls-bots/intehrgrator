/**
 * Main-thread client for the EmbeddingGemma Web Worker (`semantic_worker.js`)
 * plus a host-delegating provider (`HostEmbeddingGemmaProvider`) for VS Code's
 * persistent Node extension host worker (#399, #401).
 */
import { IndexedDbEmbeddingCache } from "./idb_cache.ts";
import {
  type EmbeddingProgress,
  type EmbeddingProvider,
  SemanticVectorIndex,
} from "./vector_index.ts";

export const EMBEDDINGGEMMA_MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
export const EMBEDDINGGEMMA_MRL_DIMS = 256;
const SEMANTIC_META_STORAGE_KEY = "intehrgrator.semanticModelMeta";

interface PendingRequest {
  resolve: (vectors: Float32Array[]) => void;
  reject: (err: Error) => void;
  onProgress?: (p: EmbeddingProgress) => void;
}

export interface SemanticEmbedHost {
  embedTexts?(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]>;
  preloadLocalSearchModel?(onProgress?: (p: EmbeddingProgress) => void): Promise<void>;
  unloadLocalSearchModel?(): Promise<void>;
}

/**
 * Lazy Web Worker provider for EmbeddingGemma-300M ONNX (q4, WebGPU/WASM).
 * Spawns `semantic_worker.js` only on the first `embed()` call and can be
 * cleanly unloaded via `unload()` to reclaim RAM/VRAM while keeping cached files.
 */
export class WorkerEmbeddingGemmaProvider implements EmbeddingProvider {
  readonly modelId = EMBEDDINGGEMMA_MODEL_ID;
  readonly dims = EMBEDDINGGEMMA_MRL_DIMS;

  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private lastDevice: "webgpu" | "wasm" | undefined;
  private loaded = false;
  private persistRequested = false;
  private readonly stateListeners = new Set<(loaded: boolean) => void>();
  private pendingDispose: { resolve: () => void } | null = null;

  constructor(private readonly workerUrl: string = "./semantic_worker.js") {}

  get device(): "webgpu" | "wasm" | undefined {
    return this.lastDevice;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  onStateChange(listener: (loaded: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private setLoaded(next: boolean): void {
    if (this.loaded === next) return;
    this.loaded = next;
    for (const listener of [...this.stateListeners]) listener(next);
  }

  private requestDurableStorageOnce(): void {
    if (this.persistRequested) return;
    this.persistRequested = true;
    try {
      const storage = (globalThis.navigator as {
        storage?: { persist?: () => Promise<boolean> };
      } | undefined)?.storage;
      void storage?.persist?.()?.catch(() => {});
    } catch {
      // Ignore storage persistence errors.
    }
  }

  private recordCacheMeta(device: "webgpu" | "wasm"): void {
    try {
      globalThis.localStorage?.setItem(
        SEMANTIC_META_STORAGE_KEY,
        JSON.stringify({ modelId: this.modelId, device, cachedAt: Date.now() }),
      );
    } catch {
      // Ignore storage errors (e.g. private browsing).
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === "undefined") {
      throw new Error("Web Workers are not available in this environment");
    }
    const url = typeof location !== "undefined"
      ? new URL(this.workerUrl, location.href)
      : this.workerUrl;
    const worker = new Worker(url, { type: "module" });
    worker.addEventListener("message", (event: MessageEvent) => {
      const msg = event.data as
        | {
          id: number;
          type: "progress";
          phase: EmbeddingProgress["phase"];
          message: string;
          progressPct?: number;
          device?: "webgpu" | "wasm";
          cached?: boolean;
        }
        | { id: number; type: "result"; vectors: Float32Array[]; device?: "webgpu" | "wasm" }
        | { id: number; type: "preloaded"; device?: "webgpu" | "wasm" }
        | { id: number; type: "disposed" }
        | { id: number; type: "error"; error: string };
      if (!msg || typeof msg.id !== "number") return;
      if (msg.type === "disposed") {
        this.pendingDispose?.resolve();
        this.pendingDispose = null;
        return;
      }
      const req = this.pending.get(msg.id);
      if (!req) return;
      if (msg.type === "progress") {
        if (msg.device) this.lastDevice = msg.device;
        if (msg.phase === "ready") {
          this.setLoaded(true);
          this.recordCacheMeta(msg.device ?? this.lastDevice ?? "wasm");
        }
        req.onProgress?.({
          phase: msg.phase,
          message: msg.message,
          progressPct: msg.progressPct,
          device: msg.device,
          cached: msg.cached,
        });
      } else if (msg.type === "result") {
        if (msg.device) this.lastDevice = msg.device;
        this.setLoaded(true);
        this.pending.delete(msg.id);
        req.resolve(msg.vectors);
      } else if (msg.type === "preloaded") {
        if (msg.device) this.lastDevice = msg.device;
        this.setLoaded(true);
        this.recordCacheMeta(msg.device ?? this.lastDevice ?? "wasm");
        this.pending.delete(msg.id);
        req.resolve([]);
      } else if (msg.type === "error") {
        this.pending.delete(msg.id);
        req.reject(new Error(msg.error || "EmbeddingGemma worker error"));
      }
    });
    worker.addEventListener("error", (err) => {
      const failure = new Error(err.message || "EmbeddingGemma worker failed to load");
      for (const req of this.pending.values()) req.reject(failure);
      this.pending.clear();
      this.worker = null;
      this.pendingDispose?.resolve();
      this.pendingDispose = null;
      this.setLoaded(false);
    });
    this.worker = worker;
    return worker;
  }

  async preload(onProgress?: (p: EmbeddingProgress) => void): Promise<void> {
    if (this.loaded) {
      onProgress?.({
        phase: "ready",
        message: `EmbeddingGemma ready (${(this.lastDevice ?? "wasm").toUpperCase()}, q4)`,
        progressPct: 100,
        device: this.lastDevice,
        cached: true,
      });
      return;
    }
    this.requestDurableStorageOnce();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    await new Promise<Float32Array[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: "preload" });
    });
  }

  embed(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]> {
    if (texts.length === 0) return Promise.resolve([]);
    this.requestDurableStorageOnce();
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<Float32Array[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: "embed", texts: [...texts] });
    });
  }

  async unload(): Promise<void> {
    const activeWorker = this.worker;
    this.worker = null;
    for (const req of this.pending.values()) {
      req.reject(new Error("EmbeddingGemma worker unloaded"));
    }
    this.pending.clear();
    if (activeWorker) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (this.pendingDispose === handle) this.pendingDispose = null;
          resolve();
        };
        const handle = { resolve: done };
        const timer = setTimeout(done, 1500);
        this.pendingDispose = handle;
        try {
          activeWorker.postMessage({ id: this.nextId++, type: "dispose" });
        } catch {
          done();
        }
      });
      activeWorker.terminate();
    }
    this.lastDevice = undefined;
    this.setLoaded(false);
  }

  dispose(): void {
    void this.unload();
  }
}

/**
 * Delegating EmbeddingProvider backed by a host extension (e.g. VS Code
 * Node worker thread with persistent `globalStorageUri` disk cache).
 */
export class HostEmbeddingGemmaProvider implements EmbeddingProvider {
  readonly modelId = EMBEDDINGGEMMA_MODEL_ID;
  readonly dims = EMBEDDINGGEMMA_MRL_DIMS;

  private loaded = false;
  private readonly stateListeners = new Set<(loaded: boolean) => void>();

  constructor(private readonly host: SemanticEmbedHost) {}

  isLoaded(): boolean {
    return this.loaded;
  }

  onStateChange(listener: (loaded: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private setLoaded(next: boolean): void {
    if (this.loaded === next) return;
    this.loaded = next;
    for (const listener of [...this.stateListeners]) listener(next);
  }

  async preload(onProgress?: (p: EmbeddingProgress) => void): Promise<void> {
    if (this.loaded) {
      onProgress?.({
        phase: "ready",
        message: "EmbeddingGemma ready (Host WASM, q4)",
        progressPct: 100,
        device: "wasm",
        cached: true,
      });
      return;
    }
    if (this.host.preloadLocalSearchModel) {
      await this.host.preloadLocalSearchModel((p) => {
        if (p.phase === "ready") this.setLoaded(true);
        onProgress?.(p);
      });
      this.setLoaded(true);
      return;
    }
    await this.embed(["task: search result | query: warmup"], onProgress);
  }

  async embed(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    if (!this.host.embedTexts) {
      throw new Error("Host does not support semantic embeddings");
    }
    const vectors = await this.host.embedTexts(texts, (p) => {
      if (p.phase === "ready") this.setLoaded(true);
      onProgress?.(p);
    });
    this.setLoaded(true);
    return vectors;
  }

  async unload(): Promise<void> {
    try {
      await this.host.unloadLocalSearchModel?.();
    } finally {
      this.setLoaded(false);
    }
  }
}

let sharedIndex: SemanticVectorIndex | null = null;

/** Shared browser-wide EmbeddingGemma semantic index (lazy — zero work until queried). */
export function getSharedSemanticIndex(): SemanticVectorIndex {
  if (!sharedIndex) {
    sharedIndex = new SemanticVectorIndex(
      new WorkerEmbeddingGemmaProvider(),
      new IndexedDbEmbeddingCache(),
    );
  }
  return sharedIndex;
}

/** Swap the underlying EmbeddingProvider (for unit/UI tests or host providers). */
export function setSharedSemanticProvider(provider: EmbeddingProvider): void {
  getSharedSemanticIndex().setProvider(provider);
}
