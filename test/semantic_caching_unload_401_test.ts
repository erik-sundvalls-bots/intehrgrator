import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { join } from "@std/path";
import {
  HostEmbeddingGemmaProvider,
  MemoryEmbeddingCache,
  SemanticVectorIndex,
  type EmbeddingProgress,
  type EmbeddingProvider,
  type SemanticNodeInput,
} from "@intehrgrator/core/semantic/mod.ts";
import {
  ensureNodeRuntimeFiles,
  FsModelCache,
} from "../extension/semantic_fs_cache.ts";

Deno.test("SemanticVectorIndex tracks loaded state and unloadModel frees memory while keeping persistent cache (#401)", async () => {
  let embedCalls = 0;
  let unloadCalls = 0;
  let loaded = false;
  const listeners = new Set<(v: boolean) => void>();
  const setLoaded = (next: boolean) => {
    loaded = next;
    for (const fn of listeners) fn(next);
  };

  const provider: EmbeddingProvider = {
    modelId: "test/unload-model",
    dims: 4,
    isLoaded: () => loaded,
    onStateChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    embed(texts) {
      embedCalls += texts.length;
      setLoaded(true);
      return Promise.resolve(
        texts.map(() => Float32Array.from([1, 0, 0, 0])),
      );
    },
    unload() {
      unloadCalls++;
      setLoaded(false);
    },
  };

  const persistentStore = new MemoryEmbeddingCache();
  const index = new SemanticVectorIndex(provider, persistentStore, 8);
  const events: boolean[] = [];
  index.onModelStateChange((v) => events.push(v));

  assertEquals(index.isModelLoaded(), false);

  const nodes: SemanticNodeInput[] = [
    { id: "s1", path: "$.bp.systolic", label: "Systolic" },
    { id: "s2", path: "$.bp.diastolic", label: "Diastolic" },
  ];
  const first = await index.ensureIndexed("target", nodes);
  assertEquals(first.cached, false);
  assertEquals(embedCalls, 2);
  assertEquals(index.isModelLoaded(), true);

  await index.unloadModel();
  assertEquals(unloadCalls, 1);
  assertEquals(index.isModelLoaded(), false);
  assertEquals(events, [true, false]);

  // Re-indexing after unloading RAM/VRAM must still hit the persistent store
  // with zero new provider.embed() calls!
  const second = await index.ensureIndexed("target", nodes);
  assertEquals(second.cached, true);
  assertEquals(embedCalls, 2);
  assertEquals(index.isModelLoaded(), false);

  // Searching a new query lazily reloads only the query vector.
  const hits = await index.search("target", "Systolic", { minScore: 0.1 });
  assert(hits.length >= 1);
  assertEquals(index.isModelLoaded(), true);
});

Deno.test("HostEmbeddingGemmaProvider delegates embedTexts, preload, progress, loaded state, and unload (#401)", async () => {
  const calls: string[] = [];
  let hostPreloaded = 0;
  let hostUnloaded = false;
  const provider = new HostEmbeddingGemmaProvider({
    embedTexts(texts, onProgress) {
      calls.push(...texts);
      onProgress?.({
        phase: "ready",
        message: "EmbeddingGemma ready (Host WASM, q4)",
        progressPct: 100,
        device: "wasm",
      });
      return Promise.resolve(texts.map(() => Float32Array.from([0.5, 0.5])));
    },
    preloadLocalSearchModel(onProgress) {
      hostPreloaded++;
      onProgress?.({
        phase: "ready",
        message: "EmbeddingGemma ready (Host WASM, q4)",
        progressPct: 100,
        device: "wasm",
      });
      return Promise.resolve();
    },
    unloadLocalSearchModel() {
      hostUnloaded = true;
      return Promise.resolve();
    },
  });

  const states: boolean[] = [];
  provider.onStateChange((s) => states.push(s));
  const progressSeen: EmbeddingProgress[] = [];

  assertEquals(provider.isLoaded(), false);
  await provider.preload((p) => progressSeen.push(p));
  assertEquals(hostPreloaded, 1);
  assertEquals(provider.isLoaded(), true);
  assertEquals(progressSeen[0]?.device, "wasm");

  // Repeated preload when already loaded should not hit host again.
  await provider.preload((p) => progressSeen.push(p));
  assertEquals(hostPreloaded, 1);
  assertEquals(progressSeen[1]?.cached, true);

  const out = await provider.embed(["blood pressure"], (p) => progressSeen.push(p));
  assertEquals(out.length, 1);
  assertEquals(calls, ["blood pressure"]);

  await provider.unload();
  assertEquals(hostUnloaded, true);
  assertEquals(provider.isLoaded(), false);
  assertEquals(states, [true, false]);
});

Deno.test("SemanticVectorIndex.preloadModel tracks unloaded -> loading -> loaded -> unloaded and deduplicates concurrent calls", async () => {
  let loaded = false;
  let preloadCalls = 0;
  let resolvePreload: (() => void) | null = null;
  const stateListeners = new Set<(v: boolean) => void>();

  const provider: EmbeddingProvider = {
    modelId: "test/preload-model",
    dims: 4,
    isLoaded: () => loaded,
    onStateChange: (fn) => {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    embed(texts) {
      loaded = true;
      for (const fn of stateListeners) fn(true);
      return Promise.resolve(texts.map(() => Float32Array.from([1, 0, 0, 0])));
    },
    preload(onProgress) {
      preloadCalls++;
      onProgress?.({
        phase: "downloading-model",
        message: "Downloading EmbeddingGemma… 50%",
        progressPct: 50,
      });
      return new Promise<void>((resolve) => {
        resolvePreload = () => {
          loaded = true;
          for (const fn of stateListeners) fn(true);
          onProgress?.({
            phase: "ready",
            message: "EmbeddingGemma ready (WASM, q4)",
            progressPct: 100,
          });
          resolve();
        };
      });
    },
    unload() {
      loaded = false;
      for (const fn of stateListeners) fn(false);
    },
  };

  const index = new SemanticVectorIndex(provider, new MemoryEmbeddingCache(), 8);
  const statuses: string[] = [];
  index.onModelStatusChange((s) => statuses.push(s));

  assertEquals(index.getModelStatus(), "unloaded");
  assertEquals(index.isModelLoading(), false);

  const p1Progress: EmbeddingProgress[] = [];
  const p2Progress: EmbeddingProgress[] = [];
  const first = index.preloadModel((p) => p1Progress.push(p));
  const second = index.preloadModel((p) => p2Progress.push(p));

  assertEquals(preloadCalls, 1, "concurrent preloads must deduplicate");
  assertEquals(index.getModelStatus(), "loading");
  assertEquals(index.isModelLoading(), true);
  assertEquals(index.isModelLoaded(), false);

  resolvePreload!();
  await Promise.all([first, second]);

  assertEquals(index.getModelStatus(), "loaded");
  assertEquals(index.isModelLoading(), false);
  assertEquals(index.isModelLoaded(), true);
  assert(p1Progress.some((p) => p.progressPct === 100));
  assert(p2Progress.some((p) => p.progressPct === 100));

  // Calling preloadModel while loaded is an immediate ready no-op.
  const cachedProgress: EmbeddingProgress[] = [];
  await index.preloadModel((p) => cachedProgress.push(p));
  assertEquals(preloadCalls, 1);
  assertEquals(cachedProgress[0]?.cached, true);

  await index.unloadModel();
  assertEquals(index.getModelStatus(), "unloaded");
  assertEquals(statuses, ["loading", "loaded", "unloaded"]);

  // Providers without preload() fall back to warmup embed().
  let warmupCalls = 0;
  index.setProvider({
    modelId: "test/fallback-preload",
    dims: 4,
    embed(texts) {
      warmupCalls++;
      return Promise.resolve(texts.map(() => Float32Array.from([1, 0, 0, 0])));
    },
  });
  await index.preloadModel();
  assertEquals(warmupCalls, 1);
  assertEquals(index.getModelStatus(), "loaded");
});

Deno.test("FsModelCache persists model Responses atomically and ensureNodeRuntimeFiles avoids repeat fetches (#401)", async () => {
  const tempRoot = await Deno.makeTempDir();
  try {
    const cacheDir = join(tempRoot, "models");
    const runtimeDir = join(tempRoot, "runtime");

    const modelCache = new FsModelCache(cacheDir);
    const modelUrl = "https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX/resolve/main/config.json";
    assertEquals(await modelCache.match(modelUrl), undefined);

    const payload = JSON.stringify({ hidden_size: 768 });
    await modelCache.put(
      modelUrl,
      new Response(payload, {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Test": "ok" },
      }),
    );

    const hit = await modelCache.match(modelUrl);
    assert(hit, "expected FsModelCache hit");
    assertEquals(hit.headers.get("Content-Type"), "application/json");
    assertEquals(hit.headers.get("X-Test"), "ok");
    assertEquals(await hit.text(), payload);

    assertEquals(await modelCache.hasMarker("gemma:q4"), false);
    await modelCache.writeMarker("gemma:q4", { ok: true });
    assertEquals(await modelCache.hasMarker("gemma:q4"), true);

    let fetchCount = 0;
    const mockFetch: typeof fetch = (input) => {
      fetchCount++;
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return Promise.resolve(new Response(`/* ${url} */`, { status: 200 }));
    };

    const firstRun = await ensureNodeRuntimeFiles(runtimeDir, { fetchImpl: mockFetch });
    assertEquals(firstRun.downloaded, true);
    assertEquals(fetchCount, 3);
    assertStringIncludes(await Deno.readTextFile(firstRun.transformersPath), "transformers.min.js");

    const secondRun = await ensureNodeRuntimeFiles(runtimeDir, { fetchImpl: mockFetch });
    assertEquals(secondRun.downloaded, false);
    assertEquals(fetchCount, 3, "second run must use cached files without network fetches");
  } finally {
    await Deno.remove(tempRoot, { recursive: true });
  }
});

Deno.test("PWA service worker precaches semantic_worker.js and exempts SEMANTIC_RUNTIME_CACHE across deploys (#401)", async () => {
  const sw = await Deno.readTextFile(new URL("../web/sw.js", import.meta.url));
  assertStringIncludes(sw, 'const SEMANTIC_RUNTIME_CACHE = "intehrgrator-semantic-runtime-v1"');
  assertStringIncludes(sw, '"./semantic_worker.js"');
  assertStringIncludes(sw, "key !== SEMANTIC_RUNTIME_CACHE");
  assertStringIncludes(sw, "https://cdn.jsdelivr.net/npm/@huggingface/transformers@");
});

Deno.test("EmbeddingGemma worker configures blob wasmPaths without wasmBinary suppression and forwards unhandled rejections", async () => {
  const workerSrc = await Deno.readTextFile(
    new URL("../src/core/semantic/embeddinggemma_worker.ts", import.meta.url),
  );
  const codeLines = workerSrc
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"));
  assertEquals(
    codeLines.some((line) => /\.wasmBinary\s*=/.test(line)),
    false,
    "must not set wasm.wasmBinary alongside wasmPaths (causes Transformers.js to skip locateFile on blob: module URLs)",
  );
  assertStringIncludes(workerSrc, "wasm.wasmPaths =");
  assertStringIncludes(workerSrc, "wasm.initTimeout =");
  assertStringIncludes(workerSrc, "progressPct: 45");
  assertStringIncludes(workerSrc, "progressPct: 65");
  assertStringIncludes(workerSrc, '"unhandledrejection"');
  assertStringIncludes(workerSrc, "failAllInflight");
});

Deno.test("SemanticVectorIndex.preloadModel resets loading state on failure and succeeds on retry", async () => {
  let loaded = false;
  let shouldFail = true;
  const listeners = new Set<(loaded: boolean) => void>();
  const setLoaded = (next: boolean) => {
    loaded = next;
    for (const fn of listeners) fn(next);
  };

  const provider: EmbeddingProvider = {
    modelId: "test/preload-error-retry",
    dims: 4,
    isLoaded: () => loaded,
    onStateChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async preload(onProgress) {
      onProgress?.({
        phase: "loading_model",
        progressPct: 20,
        message: "Loading cached weights…",
      });
      await Promise.resolve();
      if (shouldFail) {
        throw new Error("Simulated worker WASM init failure");
      }
      setLoaded(true);
      onProgress?.({
        phase: "done",
        progressPct: 100,
        message: "Model ready",
      });
    },
    embed(texts) {
      return Promise.resolve(texts.map(() => Float32Array.from([1, 0, 0, 0])));
    },
    unload() {
      setLoaded(false);
    },
  };

  const index = new SemanticVectorIndex(provider, new MemoryEmbeddingCache(), 8);
  const events: EmbeddingProgress[] = [];

  await assertRejects(
    () => index.preloadModel((p) => events.push(p)),
    Error,
    "Simulated worker WASM init failure",
  );
  assertEquals(index.getModelStatus(), "unloaded");
  assertEquals(index.isModelLoading(), false);
  assertEquals(index.isModelLoaded(), false);

  shouldFail = false;
  await index.preloadModel((p) => events.push(p));
  assertEquals(index.getModelStatus(), "loaded");
  assertEquals(index.isModelLoading(), false);
  assertEquals(index.isModelLoaded(), true);
  assert(events.some((e) => e.phase === "done" && e.progressPct === 100));
});
