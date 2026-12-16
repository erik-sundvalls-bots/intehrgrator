/**
 * Main-thread client for the EmbeddingGemma Web Worker (`semantic_worker.js`)
 * plus a shared IndexedDB-cached `SemanticVectorIndex` singleton (#399).
 */
import { IndexedDbEmbeddingCache } from "./idb_cache.ts";
import {
  type EmbeddingProgress,
  type EmbeddingProvider,
  SemanticVectorIndex,
} from "./vector_index.ts";

export const EMBEDDINGGEMMA_MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
export const EMBEDDINGGEMMA_MRL_DIMS = 256;

interface PendingRequest {
  resolve: (vectors: Float32Array[]) => void;
  reject: (err: Error) => void;
  onProgress?: (p: EmbeddingProgress) => void;
}

/**
 * Lazy Web Worker provider for EmbeddingGemma-300M ONNX (q4, WebGPU/WASM).
 * Spawns `semantic_worker.js` only on the first `embed()` call.
 */
export class WorkerEmbeddingGemmaProvider implements EmbeddingProvider {
  readonly modelId = EMBEDDINGGEMMA_MODEL_ID;
  readonly dims = EMBEDDINGGEMMA_MRL_DIMS;

  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private lastDevice: "webgpu" | "wasm" | undefined;

  constructor(private readonly workerUrl: string = "./semantic_worker.js") {}

  get device(): "webgpu" | "wasm" | undefined {
    return this.lastDevice;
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
        | { id: number; type: "progress"; phase: EmbeddingProgress["phase"]; message: string; progressPct?: number; device?: "webgpu" | "wasm" }
        | { id: number; type: "result"; vectors: Float32Array[]; device?: "webgpu" | "wasm" }
        | { id: number; type: "error"; error: string };
      if (!msg || typeof msg.id !== "number") return;
      const req = this.pending.get(msg.id);
      if (!req) return;
      if (msg.type === "progress") {
        if (msg.device) this.lastDevice = msg.device;
        req.onProgress?.({
          phase: msg.phase,
          message: msg.message,
          progressPct: msg.progressPct,
          device: msg.device,
        });
      } else if (msg.type === "result") {
        if (msg.device) this.lastDevice = msg.device;
        this.pending.delete(msg.id);
        req.resolve(msg.vectors);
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
    });
    this.worker = worker;
    return worker;
  }

  embed(
    texts: readonly string[],
    onProgress?: (p: EmbeddingProgress) => void,
  ): Promise<Float32Array[]> {
    if (texts.length === 0) return Promise.resolve([]);
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<Float32Array[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: "embed", texts: [...texts] });
    });
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const req of this.pending.values()) {
      req.reject(new Error("EmbeddingGemma worker disposed"));
    }
    this.pending.clear();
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

/** Swap the underlying EmbeddingProvider (for unit/UI tests or custom local providers). */
export function setSharedSemanticProvider(provider: EmbeddingProvider): void {
  getSharedSemanticIndex().setProvider(provider);
}
