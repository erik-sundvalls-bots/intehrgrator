/**
 * Dedicated ES-module Web Worker running Google EmbeddingGemma-300M ONNX
 * 100% locally in the browser via Transformers.js (WebGPU with WASM fallback).
 *
 * Built as a standalone `dist/semantic_worker.js` bundle by `scripts/build.ts`
 * and loaded lazily ONLY when the user activates Semantic or Hybrid search.
 *
 * Persistent offline caching (#401):
 * - Caches the pinned Transformers.js ESM bundle + ORT WASM binary (~21 MB) in
 *   Cache API (`SEMANTIC_RUNTIME_CACHE`) and loads them from Blob URLs / bytes.
 * - Stores model weights (~197 MB q4) via `env.useCustomCache` backed by
 *   `"transformers-cache"` (never wiped across PWA deploys), and passes
 *   `progress_callback: undefined` once cached so Transformers.js takes its
 *   fast `response.arrayBuffer()` path instead of chunk-by-chunk copying.
 * - Handles `{ id, type: "dispose" }` to unload ONNX sessions/model/tokenizer
 *   and revoke Blob URLs on demand without deleting cached disk files.
 */

const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
const MODEL_DTYPE = "q4"; // ~197 MB quantized; EmbeddingGemma does not support fp16
const MRL_DIMS = 256; // Matryoshka Representation Learning truncation (3x smaller, ~same rank quality)
const TRANSFORMERS_DIST_BASE = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/";
const TRANSFORMERS_CDN_URL = `${TRANSFORMERS_DIST_BASE}transformers.min.js`;
const WASM_MJS_URL = `${TRANSFORMERS_DIST_BASE}ort-wasm-simd-threaded.jsep.mjs`;
const WASM_BIN_URL = `${TRANSFORMERS_DIST_BASE}ort-wasm-simd-threaded.jsep.wasm`;
const SEMANTIC_RUNTIME_CACHE = "intehrgrator-semantic-runtime-v1";
const TRANSFORMERS_MODEL_CACHE = "transformers-cache";
const MODEL_READY_MARKER_URL =
  `https://intehrgrator.local/semantic-model-ready/${MODEL_ID}/${MODEL_DTYPE}`;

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

interface ProgressMessage {
  id: number;
  type: "progress";
  phase: "loading-runtime" | "downloading-model" | "embedding" | "ready";
  message: string;
  progressPct?: number;
  device?: "webgpu" | "wasm";
  cached?: boolean;
}

interface ResultMessage {
  id: number;
  type: "result";
  dims: number;
  vectors: Float32Array[];
  device: "webgpu" | "wasm";
}

interface PreloadedMessage {
  id: number;
  type: "preloaded";
  device: "webgpu" | "wasm";
}

interface DisposedMessage {
  id: number;
  type: "disposed";
}

interface ErrorMessage {
  id: number;
  type: "error";
  error: string;
}

type OutgoingMessage =
  | ProgressMessage
  | ResultMessage
  | PreloadedMessage
  | DisposedMessage
  | ErrorMessage;

// deno-lint-ignore no-explicit-any
type TransformersModule = any;

interface LoadedRuntime {
  // deno-lint-ignore no-explicit-any
  tokenizer: any;
  // deno-lint-ignore no-explicit-any
  model: any;
  device: "webgpu" | "wasm";
}

let runtimePromise: Promise<LoadedRuntime> | null = null;
const activeBlobUrls: string[] = [];
const activeRequestIds = new Set<number>();

function formatWorkerError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function failAllInflight(err: unknown): void {
  runtimePromise = null;
  revokeAllBlobUrls();
  const message = formatWorkerError(err) || "EmbeddingGemma worker failed";
  for (const id of [...activeRequestIds]) {
    activeRequestIds.delete(id);
    post({ id, type: "error", error: message });
  }
}

self.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
  event.preventDefault();
  failAllInflight(event.reason);
});

self.addEventListener("error", (event: ErrorEvent) => {
  event.preventDefault();
  failAllInflight(event.error ?? event.message);
});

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

async function openCacheSafe(name: string): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    return await caches.open(name);
  } catch {
    return null;
  }
}

async function cachedFetchResponse(
  cache: Cache | null,
  url: string,
  contentType: string,
  offlineError: string,
): Promise<Response> {
  if (cache) {
    const cached = await cache.match(url);
    if (cached) return cached;
  }
  const nav = self.navigator as { onLine?: boolean } | undefined;
  if (nav?.onLine === false) {
    throw new Error(offlineError);
  }
  const fresh = await fetch(url);
  if (!fresh.ok) {
    throw new Error(`Failed to fetch ${url} (${fresh.status} ${fresh.statusText})`);
  }
  if (cache) {
    try {
      const headers = new Headers(fresh.headers);
      if (!headers.has("Content-Type")) headers.set("Content-Type", contentType);
      const clone = new Response(fresh.clone().body, {
        status: fresh.status,
        statusText: fresh.statusText,
        headers,
      });
      await cache.put(url, clone);
    } catch {
      // Cache storage may be unavailable or full; proceed with live response.
    }
  }
  return fresh;
}

function registerBlobUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  activeBlobUrls.push(url);
  return url;
}

function revokeAllBlobUrls(): void {
  while (activeBlobUrls.length > 0) {
    const url = activeBlobUrls.pop();
    if (url) URL.revokeObjectURL(url);
  }
}

async function hasCachedModelWeights(modelCache: Cache | null): Promise<boolean> {
  if (!modelCache) return false;
  try {
    if (await modelCache.match(MODEL_READY_MARKER_URL)) return true;
    const keys = await modelCache.keys();
    return keys.some((req) =>
      req.url.includes("embeddinggemma-300m-ONNX") &&
      req.url.endsWith(`onnx/model_${MODEL_DTYPE}.onnx_data`)
    );
  } catch {
    return false;
  }
}

function l2NormalizeTruncated(
  raw: ArrayLike<number>,
  offset: number,
  width: number,
  dims: number,
): Float32Array {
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

async function loadRuntime(reqId: number): Promise<LoadedRuntime> {
  if (runtimePromise) return runtimePromise;
  runtimePromise = (async () => {
    try {
      // Request durable cache storage best-effort so Safari/Chrome keep weights.
      (self.navigator as { storage?: { persist?: () => Promise<boolean> } } | undefined)
        ?.storage?.persist?.().catch(() => {});
    } catch {
      // Ignore storage persistence errors.
    }

    const runtimeCache = await openCacheSafe(SEMANTIC_RUNTIME_CACHE);
    const modelCache = await openCacheSafe(TRANSFORMERS_MODEL_CACHE);
    const modelCached = await hasCachedModelWeights(modelCache);

    post({
      id: reqId,
      type: "progress",
      phase: "loading-runtime",
      message: modelCached
        ? "Loading cached EmbeddingGemma runtime…"
        : "Loading Transformers.js runtime…",
      progressPct: modelCached ? 20 : 5,
      cached: modelCached,
    });

    const [jsRes, mjsRes, wasmRes] = await Promise.all([
      cachedFetchResponse(
        runtimeCache,
        TRANSFORMERS_CDN_URL,
        "text/javascript",
        "Offline and semantic search runtime is not cached yet. Connect once to download.",
      ),
      cachedFetchResponse(
        runtimeCache,
        WASM_MJS_URL,
        "text/javascript",
        "Offline and ONNX WASM helper is not cached yet. Connect once to download.",
      ),
      cachedFetchResponse(
        runtimeCache,
        WASM_BIN_URL,
        "application/wasm",
        "Offline and ONNX WASM binary are not cached yet. Connect once to download.",
      ),
    ]);

    const [jsCode, mjsCode, wasmBuf] = await Promise.all([
      jsRes.text(),
      mjsRes.text(),
      wasmRes.arrayBuffer(),
    ]);

    const tfBlobUrl = registerBlobUrl(new Blob([jsCode], { type: "text/javascript" }));
    const mjsBlobUrl = registerBlobUrl(new Blob([mjsCode], { type: "text/javascript" }));
    const wasmBlobUrl = registerBlobUrl(new Blob([wasmBuf], { type: "application/wasm" }));

    const tf = await dynamicImportExternal(tfBlobUrl);
    if (tf.env) {
      // Note: setting allowLocalModels=false + local_files_only=true throws in Transformers.js v3.7.2.
      // Leaving allowRemoteModels=true with useCustomCache/useBrowserCache hits cache first with zero network.
      tf.env.allowLocalModels = false;
      tf.env.allowRemoteModels = true;
      if (modelCache) {
        tf.env.useBrowserCache = false;
        tf.env.useCustomCache = true;
        tf.env.customCache = {
          match: (request: RequestInfo | URL) => modelCache.match(request),
          put: (request: RequestInfo | URL, response: Response) => modelCache.put(request, response),
        };
      } else {
        tf.env.useBrowserCache = true;
      }
      if (tf.env.backends?.onnx?.wasm) {
        // Do NOT set wasmBinary alongside blob: wasmPaths: Transformers.js v3.7.2
        // skips setting locateFile when wasmBinary is truthy, causing ort-wasm's
        // unguarded `new URL("ort-wasm-...wasm", import.meta.url)` to throw
        // Invalid URL on blob: URLs and hang initialization forever.
        tf.env.backends.onnx.wasm.wasmPaths = {
          mjs: mjsBlobUrl,
          wasm: wasmBlobUrl,
        };
        tf.env.backends.onnx.wasm.initTimeout = 60_000;
      }
    }

    const preferredDevice = await detectDevice();
    if (!modelCached && (self.navigator as { onLine?: boolean } | undefined)?.onLine === false) {
      throw new Error(
        "Offline and EmbeddingGemma model is not cached yet. Connect once to download (~197 MB).",
      );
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
      post({
        id: reqId,
        type: "progress",
        phase: "downloading-model",
        message: label,
        progressPct: pct,
        device: preferredDevice,
        cached: false,
      });
    };

    // Omitting progress_callback when already cached lets Transformers.js take
    // its faster response.arrayBuffer() path rather than manual chunk copying.
    const progressCb = modelCached ? undefined : onModelProgress;

    if (modelCached) {
      post({
        id: reqId,
        type: "progress",
        phase: "loading-runtime",
        message: "Loading cached EmbeddingGemma tokenizer…",
        progressPct: 45,
        device: preferredDevice,
        cached: true,
      });
    }

    const tokenizer = await tf.AutoTokenizer.from_pretrained(MODEL_ID, {
      progress_callback: progressCb,
    });

    if (modelCached) {
      post({
        id: reqId,
        type: "progress",
        phase: "loading-runtime",
        message: `Initializing EmbeddingGemma (${preferredDevice.toUpperCase()})…`,
        progressPct: 65,
        device: preferredDevice,
        cached: true,
      });
    }

    let device: "webgpu" | "wasm" = preferredDevice;
    // deno-lint-ignore no-explicit-any
    let model: any;
    try {
      model = await tf.AutoModel.from_pretrained(MODEL_ID, {
        dtype: MODEL_DTYPE,
        device,
        progress_callback: progressCb,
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
          cached: modelCached,
        });
        model = await tf.AutoModel.from_pretrained(MODEL_ID, {
          dtype: MODEL_DTYPE,
          device,
          progress_callback: progressCb,
        });
      } else {
        throw err;
      }
    }

    if (modelCache) {
      try {
        await modelCache.put(
          MODEL_READY_MARKER_URL,
          new Response(JSON.stringify({ modelId: MODEL_ID, dtype: MODEL_DTYPE, device, cachedAt: Date.now() }), {
            headers: { "Content-Type": "application/json" },
          }),
        );
      } catch {
        // Marker write is best-effort.
      }
    }

    post({
      id: reqId,
      type: "progress",
      phase: "ready",
      message: `EmbeddingGemma ready (${device.toUpperCase()}, ${MODEL_DTYPE})`,
      progressPct: 100,
      device,
      cached: modelCached,
    });
    return { tokenizer, model, device };
  })();

  try {
    return await runtimePromise;
  } catch (err) {
    runtimePromise = null;
    revokeAllBlobUrls();
    throw err;
  }
}

async function disposeRuntime(): Promise<void> {
  const pending = runtimePromise;
  runtimePromise = null;
  if (pending) {
    try {
      const rt = await pending;
      await rt.model?.dispose?.();
      await rt.tokenizer?.dispose?.();
    } catch {
      // Ignore errors from in-flight/failed initialization during unload.
    }
  }
  revokeAllBlobUrls();
}

self.addEventListener("message", async (event: MessageEvent<IncomingMessage>) => {
  const data = event.data;
  if (!data) return;
  if (data.type === "dispose") {
    await disposeRuntime();
    post({ id: data.id, type: "disposed" });
    return;
  }
  if (data.type === "preload") {
    activeRequestIds.add(data.id);
    try {
      const { device } = await loadRuntime(data.id);
      if (activeRequestIds.delete(data.id)) {
        post({ id: data.id, type: "preloaded", device });
      }
    } catch (err) {
      if (activeRequestIds.delete(data.id)) {
        post({
          id: data.id,
          type: "error",
          error: formatWorkerError(err),
        });
      }
    }
    return;
  }
  if (data.type !== "embed") return;
  activeRequestIds.add(data.id);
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
    if (activeRequestIds.delete(data.id)) {
      post({ id: data.id, type: "result", dims: MRL_DIMS, vectors, device }, transfers);
    }
  } catch (err) {
    if (activeRequestIds.delete(data.id)) {
      post({
        id: data.id,
        type: "error",
        error: formatWorkerError(err),
      });
    }
  }
});
