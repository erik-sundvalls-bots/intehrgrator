/**
 * Node `worker_threads` worker running EmbeddingGemma-300M ONNX in VS Code's
 * Extension Host so weights (~197 MB) and ORT WASM runtime (~21 MB) cache
 * permanently under `globalStorageUri` and survive reloads & offline work (#401).
 *
 * Bundled to `dist/semantic_node_worker.mjs` by `scripts/build.ts`.
 */
import { parentPort, workerData } from "node:worker_threads";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ensureNodeRuntimeFiles, FsModelCache } from "./semantic_fs_cache.ts";

const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
const MODEL_DTYPE = "q4";
const MRL_DIMS = 256;
const MODEL_MARKER = `${MODEL_ID}:${MODEL_DTYPE}`;

interface WorkerInitData {
  runtimeDir: string;
  modelCacheDir: string;
}

interface EmbedRequest {
  id: number;
  type: "embed";
  texts: string[];
}

interface PreloadRequest {
  id: number;
  type: "preload";
}

interface DisposeRequest {
  id: number;
  type: "dispose";
}

type IncomingMessage = EmbedRequest | PreloadRequest | DisposeRequest;

interface LoadedRuntime {
  // deno-lint-ignore no-explicit-any
  tokenizer: any;
  // deno-lint-ignore no-explicit-any
  model: any;
}

const { runtimeDir, modelCacheDir } = workerData as WorkerInitData;
let runtimePromise: Promise<LoadedRuntime> | null = null;

// deno-lint-ignore no-explicit-any
function dynamicImportFile(url: string): Promise<any> {
  // Indirect import keeps esbuild from trying to bundle runtime-cached ESM.
  return (new Function("u", "return import(u);"))(url);
}

function l2NormalizeTruncated(
  raw: ArrayLike<number>,
  offset: number,
  width: number,
  dims: number,
): number[] {
  const n = Math.min(width, dims);
  const out = new Array<number>(n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = Number(raw[offset + i] ?? 0);
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    const inv = 1 / norm;
    for (let i = 0; i < n; i++) out[i] = Number(raw[offset + i] ?? 0) * inv;
  } else {
    out.fill(0);
  }
  return out;
}

function postProgress(
  reqId: number,
  progress: {
    phase: "loading-runtime" | "downloading-model" | "embedding" | "ready";
    message: string;
    progressPct?: number;
    device?: "wasm";
    cached?: boolean;
  },
): void {
  parentPort?.postMessage({ id: reqId, type: "progress", progress });
}

async function loadRuntime(reqId: number): Promise<LoadedRuntime> {
  if (runtimePromise) return runtimePromise;
  runtimePromise = (async () => {
    const fsCache = new FsModelCache(modelCacheDir);
    const modelCached = await fsCache.hasMarker(MODEL_MARKER);

    postProgress(reqId, {
      phase: "loading-runtime",
      message: modelCached
        ? "Loading cached EmbeddingGemma (VS Code host)…"
        : "Loading EmbeddingGemma runtime (VS Code host)…",
      progressPct: modelCached ? 20 : 5,
      cached: modelCached,
    });

    const { transformersPath, mjsPath, wasmPath } = await ensureNodeRuntimeFiles(runtimeDir);
    const wasmBytes = new Uint8Array(await readFile(wasmPath));
    const tf = await dynamicImportFile(pathToFileURL(transformersPath).href);

    if (tf.env) {
      tf.env.allowLocalModels = false;
      tf.env.allowRemoteModels = true;
      tf.env.useBrowserCache = false;
      tf.env.useCustomCache = true;
      tf.env.customCache = fsCache;
      if (tf.env.backends?.onnx?.wasm) {
        tf.env.backends.onnx.wasm.numThreads = 1;
        tf.env.backends.onnx.wasm.wasmBinary = wasmBytes;
        tf.env.backends.onnx.wasm.wasmPaths = {
          mjs: pathToFileURL(mjsPath).href,
        };
      }
    }

    // deno-lint-ignore no-explicit-any
    const onModelProgress = (ev: any) => {
      if (!ev || typeof ev !== "object") return;
      const pct = typeof ev.progress === "number" ? Math.round(ev.progress) : undefined;
      const file = typeof ev.file === "string" ? ev.file.split("/").pop() : "";
      const label = ev.status === "progress" && pct !== undefined
        ? `Downloading EmbeddingGemma (${file || MODEL_DTYPE})… ${pct}%`
        : ev.status === "initiate" || ev.status === "download"
        ? `Fetching EmbeddingGemma (${file || MODEL_DTYPE})…`
        : "Initializing EmbeddingGemma…";
      postProgress(reqId, {
        phase: "downloading-model",
        message: label,
        progressPct: pct,
        device: "wasm",
        cached: false,
      });
    };

    const progressCb = modelCached ? undefined : onModelProgress;
    const tokenizer = await tf.AutoTokenizer.from_pretrained(MODEL_ID, {
      progress_callback: progressCb,
    });
    const model = await tf.AutoModel.from_pretrained(MODEL_ID, {
      dtype: MODEL_DTYPE,
      device: "wasm",
      progress_callback: progressCb,
    });

    await fsCache.writeMarker(MODEL_MARKER, {
      modelId: MODEL_ID,
      dtype: MODEL_DTYPE,
      cachedAt: Date.now(),
    });

    postProgress(reqId, {
      phase: "ready",
      message: `EmbeddingGemma ready (Host WASM, ${MODEL_DTYPE})`,
      progressPct: 100,
      device: "wasm",
      cached: modelCached,
    });
    return { tokenizer, model };
  })();

  try {
    return await runtimePromise;
  } catch (err) {
    runtimePromise = null;
    throw err;
  }
}

async function disposeRuntime(): Promise<void> {
  const pending = runtimePromise;
  runtimePromise = null;
  if (!pending) return;
  try {
    const rt = await pending;
    await rt.model?.dispose?.();
    await rt.tokenizer?.dispose?.();
  } catch {
    // Ignore init/disposal errors during shutdown.
  }
}

parentPort?.on("message", async (data: IncomingMessage) => {
  if (!data) return;
  if (data.type === "dispose") {
    await disposeRuntime();
    parentPort?.postMessage({ id: data.id, type: "disposed" });
    return;
  }
  if (data.type === "preload") {
    try {
      await loadRuntime(data.id);
      parentPort?.postMessage({ id: data.id, type: "preloaded" });
    } catch (err) {
      parentPort?.postMessage({
        id: data.id,
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (data.type !== "embed") return;
  try {
    const { tokenizer, model } = await loadRuntime(data.id);
    const inputs = await tokenizer(data.texts, {
      padding: true,
      truncation: true,
      max_length: 512,
    });
    const outputs = await model(inputs);

    const vectors: number[][] = [];
    const sent = outputs.sentence_embedding;
    if (sent?.data && Array.isArray(sent.dims) && sent.dims.length >= 2) {
      const batch = Number(sent.dims[0]);
      const width = Number(sent.dims[sent.dims.length - 1]);
      for (let b = 0; b < batch; b++) {
        vectors.push(l2NormalizeTruncated(sent.data, b * width, width, MRL_DIMS));
      }
    } else if (outputs.last_hidden_state?.data) {
      const lhs = outputs.last_hidden_state;
      const batch = Number(lhs.dims[0]);
      const seq = Number(lhs.dims[1]);
      const width = Number(lhs.dims[2]);
      const mask = inputs.attention_mask?.data;
      for (let b = 0; b < batch; b++) {
        const pooled = new Float32Array(width);
        let tokens = 0;
        for (let t = 0; t < seq; t++) {
          const m = mask ? Number(mask[b * seq + t] ?? 0) : 1;
          if (m === 0) continue;
          tokens++;
          const base = (b * seq + t) * width;
          for (let d = 0; d < width; d++) pooled[d]! += Number(lhs.data[base + d] ?? 0);
        }
        if (tokens > 0) {
          for (let d = 0; d < width; d++) pooled[d]! /= tokens;
        }
        vectors.push(l2NormalizeTruncated(pooled, 0, width, MRL_DIMS));
      }
    } else {
      throw new Error("EmbeddingGemma output missing sentence_embedding tensor");
    }

    parentPort?.postMessage({ id: data.id, type: "result", vectors });
  } catch (err) {
    parentPort?.postMessage({
      id: data.id,
      type: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
