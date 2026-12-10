/**
 * Local persistent vector cache for semantic node embeddings (#399).
 *
 * Uses IndexedDB (`intehrgrator-semantic-v1`) in browsers so reopening a
 * template or source schema skips re-embedding completely, with an in-memory
 * fallback for Deno unit tests and restricted browser contexts.
 */

export interface CachedEmbeddingCorpus {
  hash: string;
  modelId: string;
  dims: number;
  ids: string[];
  /** Packed Float32Array of length `ids.length * dims` (L2-normalized vectors). */
  vectors: Float32Array;
  updatedAt: number;
}

export interface EmbeddingCacheStore {
  get(hash: string): Promise<CachedEmbeddingCorpus | null>;
  put(entry: CachedEmbeddingCorpus): Promise<void>;
  clear?(): Promise<void>;
}

const DB_NAME = "intehrgrator-semantic-v1";
const STORE_NAME = "corpora";
const MAX_CACHED_CORPORA = 24;

/** Simple in-memory store for tests and non-IDB environments. */
export class MemoryEmbeddingCache implements EmbeddingCacheStore {
  private readonly entries = new Map<string, CachedEmbeddingCorpus>();

  get(hash: string): Promise<CachedEmbeddingCorpus | null> {
    return Promise.resolve(this.entries.get(hash) ?? null);
  }

  put(entry: CachedEmbeddingCorpus): Promise<void> {
    this.entries.set(entry.hash, entry);
    if (this.entries.size > MAX_CACHED_CORPORA) {
      const oldest = [...this.entries.values()].sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (oldest) this.entries.delete(oldest.hash);
    }
    return Promise.resolve();
  }

  clear(): Promise<void> {
    this.entries.clear();
    return Promise.resolve();
  }
}

interface StoredIdbRecord {
  hash: string;
  modelId: string;
  dims: number;
  ids: string[];
  vectorsBuffer: ArrayBuffer;
  updatedAt: number;
}

function openSemanticDb(): Promise<IDBDatabase | null> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "hash" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** IndexedDB-backed embedding cache with transparent in-memory fallback. */
export class IndexedDbEmbeddingCache implements EmbeddingCacheStore {
  private readonly fallback = new MemoryEmbeddingCache();
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private db(): Promise<IDBDatabase | null> {
    if (!this.dbPromise) this.dbPromise = openSemanticDb();
    return this.dbPromise;
  }

  async get(hash: string): Promise<CachedEmbeddingCorpus | null> {
    const mem = await this.fallback.get(hash);
    if (mem) return mem;
    const db = await this.db();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(hash);
        req.onsuccess = () => {
          const rec = req.result as StoredIdbRecord | undefined;
          if (!rec || !rec.vectorsBuffer || !Array.isArray(rec.ids)) {
            resolve(null);
            return;
          }
          const vectors = new Float32Array(rec.vectorsBuffer);
          if (vectors.length !== rec.ids.length * rec.dims) {
            resolve(null);
            return;
          }
          const entry: CachedEmbeddingCorpus = {
            hash: rec.hash,
            modelId: rec.modelId,
            dims: rec.dims,
            ids: rec.ids,
            vectors,
            updatedAt: rec.updatedAt,
          };
          void this.fallback.put(entry);
          resolve(entry);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async put(entry: CachedEmbeddingCorpus): Promise<void> {
    await this.fallback.put(entry);
    const db = await this.db();
    if (!db) return;
    const copy = new Float32Array(entry.vectors.length);
    copy.set(entry.vectors);
    const record: StoredIdbRecord = {
      hash: entry.hash,
      modelId: entry.modelId,
      dims: entry.dims,
      ids: [...entry.ids],
      vectorsBuffer: copy.buffer,
      updatedAt: entry.updatedAt,
    };
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(record);
        // Trim oldest cached schemas beyond MAX_CACHED_CORPORA.
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const all = (getAllReq.result as StoredIdbRecord[] | undefined) ?? [];
          if (all.length > MAX_CACHED_CORPORA) {
            all.sort((a, b) => a.updatedAt - b.updatedAt);
            const drop = all.slice(0, all.length - MAX_CACHED_CORPORA);
            for (const old of drop) store.delete(old.hash);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clear(): Promise<void> {
    await this.fallback.clear();
    const db = await this.db();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
