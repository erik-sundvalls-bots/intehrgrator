import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  blendHybridCandidates,
  cosineSimilarity,
  type EmbeddingProvider,
  formatMappingQueryForEmbedding,
  formatQueryForEmbedding,
  hashSemanticCorpus,
  l2Normalize,
  MemoryEmbeddingCache,
  type SemanticNodeInput,
  SemanticVectorIndex,
  serializeNodeForEmbedding,
} from "../src/core/semantic/mod.ts";
import { filterTreemapTree, type TreemapDatum } from "../src/treemap/hierarchy.ts";
import type { CandidateSuggestion } from "../src/treemap/lexical_match.ts";

/**
 * Deterministic multilingual mock EmbeddingProvider for unit tests.
 * Maps clinical concept keywords in Swedish & English onto orthogonal axes in a
 * compact 8-dim vector space so cosine similarity mirrors cross-language
 * EmbeddingGemma behavior without downloading 200 MB ONNX weights.
 */
class ClinicalMockEmbeddingProvider implements EmbeddingProvider {
  readonly modelId = "mock/embeddinggemma-clinical";
  readonly dims = 8;
  embedCalls = 0;
  embeddedTexts = 0;

  private readonly axes: Array<RegExp> = [
    /\b(weight|vikt|kroppsvikt|kg|mass)\b/i, // 0: weight
    /\b(height|längd|kroppslängd|cm|stature)\b/i, // 1: height
    /\b(blood\s*pressure|blodtryck|systolic|systoliskt|diastolic|diastoliskt|mmhg)\b/i, // 2: BP
    /\b(smok|rök|tobacco|tobak|snus|nicotine|nikotin)\b/i, // 3: tobacco
    /\b(alcohol|alkohol|audit|drink)\b/i, // 4: alcohol
    /\b(gestation|graviditet|edd|beräknad\s*förlossning|due\s*date|pregnancy)\b/i, // 5: pregnancy/EDD
    /\b(allerg|överkänslighet|intoleran)\b/i, // 6: allergy
    /\b(note|anteckning|comment|kommentar|free\s*text)\b/i, // 7: clinical note
  ];

  embed(texts: readonly string[]): Promise<Float32Array[]> {
    this.embedCalls++;
    this.embeddedTexts += texts.length;
    const out = texts.map((text) => {
      const vec = new Float32Array(this.dims);
      for (let i = 0; i < this.axes.length; i++) {
        if (this.axes[i]!.test(text)) vec[i] = 1;
      }
      // Small deterministic fallback so unrelated texts still have unit length.
      let sumSq = 0;
      for (let i = 0; i < vec.length; i++) sumSq += vec[i]! * vec[i]!;
      if (sumSq === 0) vec[this.dims - 1] = 0.05;
      return l2Normalize(vec, this.dims);
    });
    return Promise.resolve(out);
  }
}

Deno.test("serializeNodeForEmbedding follows EmbeddingGemma prompt format and workspace language priority", () => {
  const node: SemanticNodeInput = {
    id: "n1",
    path: "prenatal/body_weight/weight",
    label: "Body weight",
    localizedLabels: {
      en: "Body weight",
      sv: "Kroppsvikt",
      de: "Körpergewicht",
    },
    parentLabels: ["Measurements", "Vital signs"],
    rmType: "DV_QUANTITY",
    description: "Measured body mass in kilograms",
    sampleValues: ["68.5", "72.0"],
  };

  const svFirst = serializeNodeForEmbedding(node, ["sv", "en"]);
  assertEquals(svFirst.title, "Kroppsvikt");
  assert(svFirst.documentPrompt.startsWith("title: Kroppsvikt | text: "));
  assert(svFirst.text.includes("Kroppsvikt / Body weight / Körpergewicht"));
  assert(svFirst.text.includes("context: Measurements > Vital signs"));
  assert(svFirst.text.includes("type: DV_QUANTITY"));
  assert(svFirst.text.includes("Measured body mass in kilograms"));
  assert(svFirst.text.includes("examples: 68.5, 72.0"));

  const enFirst = serializeNodeForEmbedding(node, ["en", "sv"]);
  assertEquals(enFirst.title, "Body weight");
  assert(enFirst.documentPrompt.startsWith("title: Body weight | text: "));

  const query = formatQueryForEmbedding("kroppsvikt");
  assertEquals(query, "task: search result | query: kroppsvikt");

  const mappingQuery = formatMappingQueryForEmbedding(node, ["sv", "en"]);
  assert(mappingQuery.startsWith("task: search result | query: "));
  assert(mappingQuery.includes("Kroppsvikt"));
  assert(mappingQuery.includes("DV_QUANTITY"));
});

Deno.test("l2Normalize truncates to MRL target dims and normalizes unit length", () => {
  const raw = new Float32Array(768);
  raw[0] = 3;
  raw[1] = 4;
  raw[500] = 99; // beyond 256 MRL cutoff
  const truncated = l2Normalize(raw, 256);
  assertEquals(truncated.length, 256);
  assertAlmostEquals(truncated[0]!, 0.6, 1e-5);
  assertAlmostEquals(truncated[1]!, 0.8, 1e-5);
  assertAlmostEquals(cosineSimilarity(truncated, truncated), 1.0, 1e-5);
});

Deno.test("SemanticVectorIndex ranks cross-language Swedish/English clinical nodes and caches embeddings", async () => {
  const provider = new ClinicalMockEmbeddingProvider();
  const cache = new MemoryEmbeddingCache();
  const index = new SemanticVectorIndex(provider, cache, 2);

  const targetNodes: SemanticNodeInput[] = [
    {
      id: "node_weight",
      path: "/content[at0001]/weight",
      label: "Body weight during registration",
      parentLabels: ["Measurements"],
      rmType: "DV_QUANTITY",
    },
    {
      id: "node_bp",
      path: "/content[at0002]/systolic",
      label: "Systolic blood pressure",
      parentLabels: ["Vital signs"],
      rmType: "DV_QUANTITY",
    },
    {
      id: "node_smoking",
      path: "/content[at0003]/tobacco",
      label: "Tobacco smoking summary",
      parentLabels: ["Lifestyle risk factors"],
      rmType: "DV_CODED_TEXT",
    },
    {
      id: "node_edd",
      path: "/content[at0004]/edd",
      label: "Estimated date of delivery (EDD)",
      parentLabels: ["Pregnancy"],
      rmType: "DV_DATE",
    },
  ];

  // First index: embeds 4 nodes in batches of 2 (2 provider calls).
  const first = await index.ensureIndexed("target", targetNodes, ["en"]);
  assertEquals(first.cached, false);
  assertEquals(first.count, 4);
  assertEquals(provider.embedCalls, 2);
  assertEquals(provider.embeddedTexts, 4);

  // Swedish queries find English clinical nodes with high similarity.
  const weightHits = await index.search("target", "kroppsvikt", { minScore: 0.3 });
  assertEquals(weightHits[0]?.id, "node_weight");
  assert(weightHits[0]!.likelihoodPct >= 85);

  const smokingHits = await index.search("target", "rökvanor tobak", { minScore: 0.3 });
  assertEquals(smokingHits[0]?.id, "node_smoking");

  const bpHits = await index.search("target", "blodtryck", { minScore: 0.3 });
  assertEquals(bpHits[0]?.id, "node_bp");

  // Re-indexing the same corpus hits in-memory scope cache (0 new embed calls).
  const callsBeforeSecond = provider.embedCalls;
  const second = await index.ensureIndexed("target", targetNodes, ["en"]);
  assertEquals(second.cached, true);
  assertEquals(provider.embedCalls, callsBeforeSecond);

  // A brand-new SemanticVectorIndex sharing the persistent cache also skips embedding!
  const freshIndex = new SemanticVectorIndex(provider, cache, 2);
  const fromPersistentCache = await freshIndex.ensureIndexed("target", targetNodes, ["en"]);
  assertEquals(fromPersistentCache.cached, true);
  assertEquals(provider.embedCalls, callsBeforeSecond);

  // Changing a node changes the corpus hash and triggers re-embedding.
  const mutated = [...targetNodes];
  mutated[0] = { ...mutated[0]!, label: "Patient body mass (kg)" };
  const h1 = hashSemanticCorpus(
    provider.modelId,
    provider.dims,
    targetNodes.map((n) => ({
      id: n.id,
      documentPrompt: serializeNodeForEmbedding(n, ["en"]).documentPrompt,
    })),
  );
  const h2 = hashSemanticCorpus(
    provider.modelId,
    provider.dims,
    mutated.map((n) => ({
      id: n.id,
      documentPrompt: serializeNodeForEmbedding(n, ["en"]).documentPrompt,
    })),
  );
  assert(h1 !== h2, "corpus hash must change when node label changes");
  const third = await freshIndex.ensureIndexed("target", mutated, ["en"]);
  assertEquals(third.cached, false);
  assert(provider.embedCalls > callsBeforeSecond);
});

Deno.test("blendHybridCandidates merges semantic + lexical hits and surfaces cross-language matches", () => {
  const lexical: CandidateSuggestion[] = [
    {
      sourcePath: "$.systolic_bp",
      label: "systolic_bp",
      likelihoodPct: 72,
      origin: "lexical",
      reason: "token overlap",
    },
    {
      sourcePath: "$.patient_id",
      label: "patient_id",
      likelihoodPct: 35,
      origin: "lexical",
      reason: "partial match",
    },
  ];
  const semantic = [
    {
      id: "$.blodtryck_systoliskt",
      path: "$.blodtryck_systoliskt",
      label: "Blodtryck systoliskt",
      score: 0.88,
      likelihoodPct: 90,
    },
    {
      id: "$.systolic_bp",
      path: "$.systolic_bp",
      label: "systolic_bp",
      score: 0.85,
      likelihoodPct: 88,
    },
  ];

  const blended = blendHybridCandidates(semantic, lexical, 10);
  const byPath = new Map(blended.map((c) => [c.sourcePath, c]));
  // Agreed lexical + semantic candidate gets hybrid origin and boost over lexical-only score.
  assertEquals(byPath.get("$.systolic_bp")?.origin, "hybrid");
  assert(byPath.get("$.systolic_bp")!.likelihoodPct > 72);

  // Cross-language Swedish field with zero lexical overlap is surfaced as semantic.
  assertEquals(byPath.get("$.blodtryck_systoliskt")?.origin, "semantic");
  assertEquals(byPath.get("$.blodtryck_systoliskt")?.likelihoodPct, 90);
});

Deno.test("filterTreemapTree supports semantic and hybrid search modes with semanticScorePct", () => {
  const leaf = (id: string, label: string): TreemapDatum => ({
    id,
    label,
    rmType: "ELEMENT",
    valueRmType: "DV_QUANTITY",
    isContainer: false,
    status: "unmapped",
    counts: { total: 1, mapped: 0, aiDraft: 0, mandatoryMissing: 0, unmapped: 1, validationError: 0, logic: 0 },
    areaWeight: 1,
    children: [],
  });
  const root: TreemapDatum = {
    id: "root",
    label: "Prenatal visit",
    rmType: "COMPOSITION",
    isContainer: true,
    status: "unmapped",
    counts: { total: 2, mapped: 0, aiDraft: 0, mandatoryMissing: 0, unmapped: 2, validationError: 0, logic: 0 },
    areaWeight: 2,
    children: [
      leaf("w1", "Body weight during registration"),
      leaf("s1", "Tobacco smoking summary"),
    ],
  };

  // Lexical search for Swedish "kroppsvikt" misses English "Body weight".
  const lexOnly = filterTreemapTree(root, { query: "kroppsvikt", searchMode: "lexical" });
  assertEquals(lexOnly.children.length, 0);

  // Semantic search matches "w1" via semanticScores and attaches semanticScorePct.
  const scores = new Map<string, number>([["w1", 92]]);
  const semOnly = filterTreemapTree(root, {
    query: "kroppsvikt",
    searchMode: "semantic",
    semanticScores: scores,
  });
  assert(semOnly !== null);
  assertEquals(semOnly.children?.length, 1);
  assertEquals(semOnly.children?.[0]?.id, "w1");
  assertEquals(semOnly.children?.[0]?.semanticScorePct, 92);

  // Hybrid search matches both a lexical match ("tobacco") and a semantic match ("w1").
  const hybrid = filterTreemapTree(root, {
    query: "tobacco",
    searchMode: "hybrid",
    semanticScores: scores,
  });
  assert(hybrid !== null);
  assertEquals(hybrid.children?.length, 2);
  const byId = new Map(hybrid.children!.map((c) => [c.id, c]));
  assertEquals(byId.get("w1")?.semanticScorePct, 92);
  assertEquals(byId.get("s1")?.semanticScorePct, undefined);
});
