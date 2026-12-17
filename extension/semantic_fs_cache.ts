/**
 * Persistent disk cache for the Node semantic search worker in VS Code (#401).
 *
 * Uses `node:fs/promises`, `node:path`, and `node:crypto` so it works identically
 * under Node 18+ (`semantic_node_worker.mjs`) and Deno tests without extra packages.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const TRANSFORMERS_VERSION = "3.7.2";
export const TRANSFORMERS_CDN_BASE =
  `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${TRANSFORMERS_VERSION}/dist/`;

export const RUNTIME_FILENAMES = [
  "transformers.min.js",
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
] as const;

export interface CacheMeta {
  url: string;
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
}

function keyUrl(request: string | URL | { url: string }): string {
  if (typeof request === "string") return request;
  if (request instanceof URL) return request.href;
  return request.url;
}

function hashKey(url: string): string {
  return createHash("sha256").update(url).digest("hex");
}

async function writeFileAtomic(targetPath: string, data: Uint8Array | string): Promise<void> {
  const tmpPath = `${targetPath}.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmpPath, data);
    await rename(tmpPath, targetPath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function isNonEmptyFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

export class FsModelCache {
  private dirReady = false;

  constructor(readonly cacheDir: string) {}

  private async ensureDir(): Promise<void> {
    if (this.dirReady) return;
    await mkdir(this.cacheDir, { recursive: true });
    this.dirReady = true;
  }

  private entryPaths(url: string): { metaPath: string; bodyPath: string } {
    const hash = hashKey(url);
    return {
      metaPath: join(this.cacheDir, `${hash}.json`),
      bodyPath: join(this.cacheDir, `${hash}.bin`),
    };
  }

  async match(request: string | URL | { url: string }): Promise<Response | undefined> {
    const url = keyUrl(request);
    const { metaPath, bodyPath } = this.entryPaths(url);
    try {
      const [metaRaw, body] = await Promise.all([
        readFile(metaPath, "utf8"),
        readFile(bodyPath),
      ]);
      const meta = JSON.parse(metaRaw) as CacheMeta;
      const bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
      return new Response(bytes.slice(), {
        status: meta.status || 200,
        statusText: meta.statusText || "OK",
        headers: new Headers(meta.headers ?? []),
      });
    } catch {
      return undefined;
    }
  }

  async put(request: string | URL | { url: string }, response: Response): Promise<void> {
    await this.ensureDir();
    const url = keyUrl(request);
    const { metaPath, bodyPath } = this.entryPaths(url);
    const clone = response.bodyUsed ? response : response.clone();
    const buf = new Uint8Array(await clone.arrayBuffer());
    const headers: Array<[string, string]> = [];
    clone.headers.forEach((value, key) => {
      // Strip content-encoding / transfer-encoding since body is already decoded.
      const lower = key.toLowerCase();
      if (lower === "content-encoding" || lower === "transfer-encoding") return;
      headers.push([key, value]);
    });
    const meta: CacheMeta = {
      url,
      status: clone.status || 200,
      statusText: clone.statusText || "OK",
      headers,
    };
    await writeFileAtomic(bodyPath, buf);
    await writeFileAtomic(metaPath, JSON.stringify(meta));
  }

  async hasMarker(markerId: string): Promise<boolean> {
    return await isNonEmptyFile(join(this.cacheDir, `ready-${hashKey(markerId)}.json`));
  }

  async writeMarker(markerId: string, payload: unknown): Promise<void> {
    await this.ensureDir();
    await writeFileAtomic(
      join(this.cacheDir, `ready-${hashKey(markerId)}.json`),
      JSON.stringify(payload),
    );
  }
}

export interface NodeRuntimeFiles {
  transformersPath: string;
  mjsPath: string;
  wasmPath: string;
  downloaded: boolean;
}

export async function ensureNodeRuntimeFiles(
  runtimeDir: string,
  options: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<NodeRuntimeFiles> {
  await mkdir(runtimeDir, { recursive: true });
  const base = options.baseUrl ?? TRANSFORMERS_CDN_BASE;
  const fetchFn = options.fetchImpl ?? fetch;

  const transformersPath = join(runtimeDir, "transformers.min.js");
  const mjsPath = join(runtimeDir, "ort-wasm-simd-threaded.jsep.mjs");
  const wasmPath = join(runtimeDir, "ort-wasm-simd-threaded.jsep.wasm");

  let downloaded = false;
  for (const [filename, destPath] of [
    ["transformers.min.js", transformersPath],
    ["ort-wasm-simd-threaded.jsep.mjs", mjsPath],
    ["ort-wasm-simd-threaded.jsep.wasm", wasmPath],
  ] as const) {
    if (await isNonEmptyFile(destPath)) continue;
    const url = new URL(filename, base).href;
    const res = await fetchFn(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch semantic runtime file ${filename} (${res.status})`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    await writeFileAtomic(destPath, bytes);
    downloaded = true;
  }

  return { transformersPath, mjsPath, wasmPath, downloaded };
}
