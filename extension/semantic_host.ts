/**
 * VS Code Extension Host controller for local EmbeddingGemma search (#401).
 * Spawns `dist/semantic_node_worker.mjs` lazily in a Node `worker_threads`
 * worker and persists model & WASM files under `context.globalStorageUri`.
 */
import * as path from "node:path";
import { Worker } from "node:worker_threads";
import type * as vscode from "vscode";
import type { EmbeddingProgress } from "../src/core/semantic/vector_index.ts";
import { TRANSFORMERS_VERSION } from "./semantic_fs_cache.ts";

interface PendingJob {
  resolve: (vectors: number[][]) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: EmbeddingProgress) => void;
}

export class ExtensionSemanticHost {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingJob>();
  private pendingDispose: { resolve: () => void } | null = null;

  constructor(private readonly context: vscode.ExtensionContext) {}

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const workerScriptPath = path.join(
      this.context.extensionUri.fsPath,
      "dist",
      "semantic_node_worker.mjs",
    );
    const storageRoot = this.context.globalStorageUri.fsPath;
    const runtimeDir = path.join(
      storageRoot,
      "semantic-runtime",
      `transformers-${TRANSFORMERS_VERSION}`,
    );
    const modelCacheDir = path.join(storageRoot, "semantic-models");

    const worker = new Worker(workerScriptPath, {
      workerData: { runtimeDir, modelCacheDir },
    });

    worker.on(
      "message",
      (msg: {
        id: number;
        type: "progress" | "result" | "preloaded" | "disposed" | "error";
        progress?: EmbeddingProgress;
        vectors?: number[][];
        error?: string;
      }) => {
        if (!msg || typeof msg.id !== "number") return;
        if (msg.type === "disposed") {
          this.pendingDispose?.resolve();
          this.pendingDispose = null;
          return;
        }
        const job = this.pending.get(msg.id);
        if (!job) return;
        if (msg.type === "progress" && msg.progress) {
          job.onProgress?.(msg.progress);
        } else if (msg.type === "result") {
          this.pending.delete(msg.id);
          job.resolve(msg.vectors ?? []);
        } else if (msg.type === "preloaded") {
          this.pending.delete(msg.id);
          job.resolve([]);
        } else if (msg.type === "error") {
          this.pending.delete(msg.id);
          job.reject(new Error(msg.error || "VS Code semantic worker error"));
        }
      },
    );

    worker.on("error", (err) => {
      const failure = err instanceof Error ? err : new Error(String(err));
      for (const job of this.pending.values()) job.reject(failure);
      this.pending.clear();
      this.pendingDispose?.resolve();
      this.pendingDispose = null;
      this.worker = null;
    });

    worker.on("exit", (code) => {
      if (this.pending.size > 0) {
        const failure = new Error(`Semantic worker exited unexpectedly (code ${code})`);
        for (const job of this.pending.values()) job.reject(failure);
        this.pending.clear();
      }
      this.pendingDispose?.resolve();
      this.pendingDispose = null;
      if (this.worker === worker) this.worker = null;
    });

    this.worker = worker;
    return worker;
  }

  async preload(onProgress?: (progress: EmbeddingProgress) => void): Promise<void> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    await new Promise<number[][]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: "preload" });
    });
  }

  embedTexts(
    texts: readonly string[],
    onProgress?: (progress: EmbeddingProgress) => void,
  ): Promise<number[][]> {
    if (texts.length === 0) return Promise.resolve([]);
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<number[][]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, type: "embed", texts: [...texts] });
    });
  }

  async unload(): Promise<void> {
    const activeWorker = this.worker;
    this.worker = null;
    for (const job of this.pending.values()) {
      job.reject(new Error("Semantic search model unloaded"));
    }
    this.pending.clear();
    if (!activeWorker) return;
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
    await activeWorker.terminate();
  }
}
