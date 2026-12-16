/**
 * Dedicated ES-module Web Worker running Google EmbeddingGemma-300M ONNX
 * 100% locally in the browser via Transformers.js (WebGPU with WASM fallback).
 *
 * Built as a standalone `dist/semantic_worker.js` bundle by `scripts/build.ts`
 * and loaded lazily ONLY when the user activates Semantic or Hybrid search.
 */

const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
const MODEL_DTYPE = "q4"; // ~197 MB quantized; EmbeddingGemma does not support fp16
const MRL_DIMS = 256; // Matryoshka Representation Learning truncation (3x smaller, ~same rank quality)
const TRANSFORMERS_CDN_URL =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js";

interface EmbedRequest {
  id: number;
  type: "embed";
  texts: string[];
}

interface ProgressMessage {
  id: number;
  type: "progress";
  phase: "loading-runtime" | "downloading-model" | "embedding" | "ready";
  message: string;
  progressPct?: number;
  device?: "webgpu" | "wasm";
}

interface ResultMessage {
  id: number;
  type: "result";
  dims: number;
  vectors: Float32Array[];
  device: "webgpu" | "wasm";
}

interface ErrorMessage {
  id: number;
  type: "error";
  error: string;
}

type OutgoingMessage = ProgressMessage | ResultMessage | ErrorMessage;

// deno-lint-ignore no-explicit-any
type TransformersModule = any;

let runtimePromise:
  | Promise<{
    // deno-lint-ignore no-explicit-any
    tokenizer: any;
    // deno-lint-ignore no-explicit-any
    model: any;
    device: "webgpu" | "wasm";
  }>
  | null = null;

function post(msg: OutgoingMessage, transfer?: Transferable[]): void {
  // deno-lint-ignore no-explicit-any
  (self as any).postMessage(msg, transfer ?? []);
}

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    // deno-lint-ignore no-explicit-any
    const nav = self.navigator as any;
    if (nav?.gpu && typeof nav.gpu.requestAdapter === "function") {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
    // WebGPU unavailable or blocked; fall back to WASM
  }
  return "wasm";
}

function dynamicImportExternal(url: string): Promise<TransformersModule> {
  // Indirect import keeps esbuild from trying to statically bundle the CDN URL.
  return (new Function("u", "return import(u);"))(url) as Promise<TransformersModule>;
}

function l2NormalizeTruncated(raw: ArrayLike<number>, offset: number, width: number, dims: number): Float32Array {
  const n = Math.min(width, dims);
  const out = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = Number(raw[offset + i] ?? 0);
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    const inv = 1 / norm;
    for (let i = 0; i < n; i++) out[i] = Number(raw[offset + i] ?? 0) * inv;
  }
  return out;
}

async function loadRuntime(reqId: number) {
  if (runtimePromise) return runtimePromise;
  runtimePromise = (async () => {
    post({
      id: reqId,
      type: "progress",
      phase: "loading-runtime",
      message: "Loading Transformers.js runtime…",
      progressPct: 5,
    });
    const tf = await dynamicImportExternal(TRANSFORMERS_CDN_URL);
    if (tf.env) {
      tf.env.allowLocalModels = false;
      tf.env.useBrowserCache = true;
    }

    const preferredDevice = await detectDevice();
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
      post({
        id: reqId,
        type: "progress",
        phase: "downloading-model",
        message: label,
        progressPct: pct,
        device: preferredDevice,
      });
    };

    const tokenizer = await tf.AutoTokenizer.from_pretrained(MODEL_ID, {
      progress_callback: onModelProgress,
    });

    let device: "webgpu" | "wasm" = preferredDevice;
    // deno-lint-ignore no-explicit-any
    let model: any;
    try {
      model = await tf.AutoModel.from_pretrained(MODEL_ID, {
        dtype: MODEL_DTYPE,
        device,
        progress_callback: onModelProgress,
      });
    } catch (err) {
      if (device === "webgpu") {
        device = "wasm";
        post({
          id: reqId,
          type: "progress",
          phase: "downloading-model",
          message: "WebGPU unavailable — falling back to WASM…",
          device,
        });
        model = await tf.AutoModel.from_pretrained(MODEL_ID, {
          dtype: MODEL_DTYPE,
          device,
          progress_callback: onModelProgress,
        });
      } else {
        throw err;
      }
    }

    post({
      id: reqId,
      type: "progress",
      phase: "ready",
      message: `EmbeddingGemma ready (${device.toUpperCase()}, ${MODEL_DTYPE})`,
      progressPct: 100,
      device,
    });
    return { tokenizer, model, device };
  })();

  try {
    return await runtimePromise;
  } catch (err) {
    runtimePromise = null;
    throw err;
  }
}

self.addEventListener("message", async (event: MessageEvent<EmbedRequest>) => {
  const data = event.data;
  if (!data || data.type !== "embed") return;
  try {
    const { tokenizer, model, device } = await loadRuntime(data.id);
    const inputs = await tokenizer(data.texts, {
      padding: true,
      truncation: true,
      max_length: 512,
    });
    const outputs = await model(inputs);

    // EmbeddingGemma ONNX exports `sentence_embedding` [batch, 768].
    // Fall back to mean-pooling `last_hidden_state` [batch, seq, 768] if absent.
    const vectors: Float32Array[] = [];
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

    const transfers = vectors.map((v) => v.buffer);
    post({ id: data.id, type: "result", dims: MRL_DIMS, vectors, device }, transfers);
  } catch (err) {
    post({
      id: data.id,
      type: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
