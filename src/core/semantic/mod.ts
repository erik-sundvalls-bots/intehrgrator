export {
  type CanonicalizableSourceField,
  canonicalizeSourceFields,
  distillClinicalDescription,
  filterClinicalParents,
  formatHierarchicalMappingQueries,
  formatMappingQueryForEmbedding,
  formatQueryForEmbedding,
  generalizeArrayPath,
  hashSemanticCorpus,
  type HierarchicalMappingQueries,
  humanizeDatatype,
  isGenericClinicalLeaf,
  serializeNodeForEmbedding,
  type SemanticNodeInput,
  type SerializedSemanticNode,
} from "./node_text.ts";
export {
  type CachedEmbeddingCorpus,
  type EmbeddingCacheStore,
  IndexedDbEmbeddingCache,
  MemoryEmbeddingCache,
} from "./idb_cache.ts";
export {
  blendHybridCandidates,
  cosineSimilarity,
  datatypeCompatibility,
  type EmbeddingProgress,
  type EmbeddingProvider,
  l2Normalize,
  type SemanticSearchHit,
  type SemanticSearchMode,
  SemanticVectorIndex,
  similarityToLikelihoodPct,
} from "./vector_index.ts";
export {
  EMBEDDINGGEMMA_MODEL_ID,
  EMBEDDINGGEMMA_MRL_DIMS,
  getSharedSemanticIndex,
  HostEmbeddingGemmaProvider,
  type SemanticEmbedHost,
  setSharedSemanticProvider,
  WorkerEmbeddingGemmaProvider,
} from "./embeddinggemma_client.ts";
