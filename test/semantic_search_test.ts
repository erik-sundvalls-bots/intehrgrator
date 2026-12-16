import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  blendHybridCandidates,
  canonicalizeSourceFields,
  cosineSimilarity,
  distillClinicalDescription,
  type EmbeddingProvider,
  filterClinicalParents,
  formatHierarchicalMappingQueries,
  formatMappingQueryForEmbedding,
  formatQueryForEmbedding,
  generalizeArrayPath,
  hashSemanticCorpus,
  l2Normalize,
  MemoryEmbeddingCache,
  type SemanticNodeInput,
  SemanticVectorIndex,
  serializeNodeForEmbedding,
} from "../src/core/semantic/mod.ts";
import { generateSkeleton } from "../src/core/skeleton/generate_skeleton.ts";
import {
  collectTreemapSearchHits,
  computeCascadedTreemapLayout,
  filterTreemapTree,
  type TreemapDatum,
  treemapTileDisplayLabel,
} from "../src/treemap/hierarchy.ts";
import {
  type CandidateSuggestion,
  scoreLexicalCandidates,
} from "../src/treemap/lexical_match.ts";

/**
 * Deterministic multilingual mock EmbeddingProvider for unit tests.
 * Maps clinical concept keywords in Swedish & English onto orthogonal axes in a
 * compact 12-dim vector space so cosine similarity mirrors cross-language
 * EmbeddingGemma behavior without downloading 200 MB ONNX weights.
 */
class ClinicalMockEmbeddingProvider implements EmbeddingProvider {
  readonly modelId = "mock/embeddinggemma-clinical";
  readonly dims = 11;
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
    /\b(pulse|puls|heart\s*beat|heart\s*rate|hjärtfrekvens|beats\s*per\s*minute)\b/i, // 8: pulse/heart beat
    /\b(respiration|breathing|andning|andningsfrekvens|respiratory)\b/i, // 9: respiration
    /\b(position|body\s*site|sitting|lying|standing|läge|kroppsläge|anatomical)\b/i, // 10: position/site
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

Deno.test("serializeNodeForEmbedding follows EmbeddingGemma prompt format, strips RM wrappers, and respects language priority", () => {
  const node: SemanticNodeInput = {
    id: "n1",
    path: "prenatal/body_weight/weight",
    label: "Body weight",
    localizedLabels: {
      en: "Body weight",
      sv: "Kroppsvikt",
      de: "Körpergewicht",
    },
    parentLabels: ["Measurements", "Vital signs", "History", "Any event", "Structure"],
    rmType: "DV_QUANTITY",
    units: ["kg"],
    description: "Measured body mass in kilograms. For example, exclude heavy winter clothing.",
    sampleValues: ["68.5", "72.0"],
  };

  const svFirst = serializeNodeForEmbedding(node, ["sv", "en"]);
  assertEquals(svFirst.nearestParent, "Vital signs");
  assertEquals(svFirst.title, "Vital signs — Kroppsvikt");
  assert(svFirst.documentPrompt.startsWith("title: Vital signs — Kroppsvikt | text: "));
  assert(svFirst.text.includes("Vital signs — Kroppsvikt / Body weight / Körpergewicht"));
  assert(svFirst.text.includes("context: Measurements"));
  assert(!svFirst.text.includes("History"), "openEHR RM wrapper 'History' must be stripped");
  assert(!svFirst.text.includes("Any event"), "openEHR RM wrapper 'Any event' must be stripped");
  assert(svFirst.text.includes("units: kg"));
  assert(svFirst.text.includes("type: numeric quantity"));
  assert(svFirst.text.includes("Measured body mass in kilograms."));
  assert(!svFirst.text.includes("winter clothing"), "secondary 'For example' caveat noise must be trimmed");
  assert(svFirst.text.includes("examples: 68.5, 72.0"));

  const enFirst = serializeNodeForEmbedding(node, ["en", "sv"]);
  assertEquals(enFirst.title, "Vital signs — Body weight");
  assert(enFirst.documentPrompt.startsWith("title: Vital signs — Body weight | text: "));

  const query = formatQueryForEmbedding("kroppsvikt");
  assertEquals(query, "task: search result | query: kroppsvikt");

  const mappingQuery = formatMappingQueryForEmbedding(node, ["sv", "en"]);
  assert(mappingQuery.startsWith("task: search result | query: "));
  assert(mappingQuery.includes("Kroppsvikt"));
  assert(mappingQuery.includes("numeric quantity"));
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

  // Cross-language Swedish field with zero lexical overlap is surfaced as semantic with percentage wording.
  assertEquals(byPath.get("$.blodtryck_systoliskt")?.origin, "semantic");
  assertEquals(byPath.get("$.blodtryck_systoliskt")?.likelihoodPct, 90);
  assert(
    byPath.get("$.blodtryck_systoliskt")?.reason?.includes("90%") &&
      !byPath.get("$.blodtryck_systoliskt")?.reason?.includes("cos "),
    `expected percentage semantic reason without raw cos, got "${byPath.get("$.blodtryck_systoliskt")?.reason}"`,
  );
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

Deno.test("distillClinicalDescription & filterClinicalParents keep clinical clues while discarding openEHR boilerplate", () => {
  assertEquals(
    filterClinicalParents([
      "Vital signs",
      "Pulse/Heart beat",
      "History",
      "Any event",
      "Structure",
      "at0001",
    ]),
    ["Vital signs", "Pulse/Heart beat"],
  );

  assertEquals(distillClinicalDescription("@ internal @", "History"), undefined);
  assertEquals(distillClinicalDescription("*", "Rate"), undefined);
  assertEquals(distillClinicalDescription("Rate", "Rate"), undefined);
  assertEquals(
    distillClinicalDescription(
      "The rate of the pulse or heart beat, measured in beats per minute. Comment: Record irregularity separately.",
      "Rate",
    ),
    "The rate of the pulse or heart beat, measured in beats per minute.",
  );

  const hq = formatHierarchicalMappingQueries({
    id: "rate1",
    path: "simple-diagnose-and-vitals//content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.pulse.v2]/data/at0002/events/at0003/data/at0001/items/at0004/value/value/value",
    label: "Rate",
    parentLabels: ["Vital signs", "Pulse/Heart beat", "History", "Any event", "Structure"],
    rmType: "DV_QUANTITY",
    units: ["/min"],
    description: "The rate of the pulse or heart beat, measured in beats per minute.",
  });
  assertEquals(hq.isGenericLeaf, true);
  assertEquals(hq.nearestParent, "Pulse/Heart beat");
  assert(hq.qualifiedQuery.includes("Pulse/Heart beat — Rate"));
  assert(hq.qualifiedQuery.includes("units: /min"));
  assert(!hq.qualifiedQuery.includes("openEHR-EHR-OBSERVATION"), "raw openEHR slot path noise must be omitted");
  assert(hq.parentConceptQuery?.includes("Pulse/Heart beat"));
});

Deno.test("Hierarchical semantic + lexical search ranks $.pulse #1 for Pulse/Heart beat -> Rate while protecting Body site and Respiration -> Rate", async () => {
  const provider = new ClinicalMockEmbeddingProvider();
  const index = new SemanticVectorIndex(provider, new MemoryEmbeddingCache());

  const dummyBpSource: SemanticNodeInput[] = [
    { id: "$.patientId", path: "$.patientId", label: "patientId", rmType: "string", description: "Unique identifier for the patient." },
    { id: "$.timestamp", path: "$.timestamp", label: "timestamp", rmType: "string", description: "The date and time when the measurement was taken." },
    { id: "$.systolic", path: "$.systolic", label: "systolic", rmType: "integer", description: "Systolic blood pressure in mmHg." },
    { id: "$.diastolic", path: "$.diastolic", label: "diastolic", rmType: "integer", description: "Diastolic blood pressure in mmHg." },
    { id: "$.pulse", path: "$.pulse", label: "pulse", rmType: "integer", sampleValues: ["72"] },
    { id: "$.bodyPosition", path: "$.bodyPosition", label: "bodyPosition", rmType: "string", description: "The position of the patient during measurement." },
    { id: "$.respiratoryRate", path: "$.respiratoryRate", label: "respiratoryRate", rmType: "integer", description: "Breathing rate per minute." },
  ];
  await index.ensureIndexed("dummy-bp", dummyBpSource, ["en"]);

  // 1. Nested openEHR `Pulse/Heart beat → Rate` (DV_QUANTITY) matches flat `$.pulse` #1
  //    even when `$.pulse` has NO description at all!
  const pulseRateTarget: SemanticNodeInput = {
    id: "pulse_rate",
    path: "simple-diagnose-and-vitals//content[openEHR-EHR-SECTION.adhoc.v1]/items[openEHR-EHR-OBSERVATION.pulse.v2]/data/at0002/events/at0003/data/at0001/items/at0004/value/value/value",
    label: "Rate",
    parentLabels: ["Vital signs", "Pulse/Heart beat", "History", "Any event", "Structure"],
    rmType: "DV_QUANTITY",
    units: ["/min"],
    description: "The rate of the pulse or heart beat, measured in beats per minute.",
  };
  const pulseHits = await index.searchHierarchical("dummy-bp", pulseRateTarget, { languagePriority: ["en"] });
  assertEquals(pulseHits[0]?.path, "$.pulse", "Semantic searchHierarchical must rank $.pulse #1 for Pulse/Heart beat -> Rate");

  // 2. Lexical matcher ALSO finds `$.pulse` via parent-concept matching (so Hybrid agrees as 🧠 Hyb).
  const lexicalHits = scoreLexicalCandidates(
    {
      label: "Rate",
      contextLabels: ["Vital signs", "Pulse/Heart beat", "History", "Any event", "Structure"],
      rmType: "DV_QUANTITY",
    },
    dummyBpSource.map((n) => ({ path: n.path, label: n.label, type: n.rmType, description: n.description })),
  );
  assertEquals(lexicalHits[0]?.sourcePath, "$.pulse", "Lexical parent-concept match must rank $.pulse #1 for Pulse/Heart beat -> Rate");
  assert(lexicalHits[0]!.reason?.includes("Pulse/Heart beat"));

  // 3. Sibling `Pulse/Heart beat → Body site` (DV_CODED_TEXT) must prefer `$.bodyPosition` over numeric `$.pulse`.
  const bodySiteTarget: SemanticNodeInput = {
    id: "pulse_body_site",
    path: "simple-diagnose-and-vitals//items[openEHR-EHR-OBSERVATION.pulse.v2]/protocol/items/at1037",
    label: "Body site",
    parentLabels: ["Vital signs", "Pulse/Heart beat", "Protocol"],
    rmType: "DV_CODED_TEXT",
    description: "Body site where the pulse or heart beat were observed.",
  };
  const siteHits = await index.searchHierarchical("dummy-bp", bodySiteTarget, { languagePriority: ["en"] });
  assertEquals(siteHits[0]?.path, "$.bodyPosition", "Body site (DV_CODED_TEXT) should rank $.bodyPosition ahead of numeric $.pulse");

  // 4. Sibling `Respiration → Rate` must rank `$.respiratoryRate` #1 (not `$.pulse`).
  const respRateTarget: SemanticNodeInput = {
    id: "resp_rate",
    path: "simple-diagnose-and-vitals//items[openEHR-EHR-OBSERVATION.respiration.v2]/data/at0002/events/at0003/data/at0001/items/at0004",
    label: "Rate",
    parentLabels: ["Vital signs", "Respiration", "History", "Any event", "Structure"],
    rmType: "DV_QUANTITY",
    units: ["/min"],
    description: "The frequency of spontaneous breathing.",
  };
  const respHits = await index.searchHierarchical("dummy-bp", respRateTarget, { languagePriority: ["en"] });
  assertEquals(respHits[0]?.path, "$.respiratoryRate", "Respiration -> Rate must rank $.respiratoryRate #1");
});

Deno.test("generateSkeleton extracts openEHR archetypeDescription while stripping @ internal @ boilerplate", async () => {
  const optXml = await Deno.readTextFile("test/fixtures/simple-diagnose-and-vitals.opt");
  const { skeleton } = generateSkeleton(optXml);

  const flat: Array<{ slotId: string; label: string; desc?: string }> = [];
  const walk = (nodes: typeof skeleton) => {
    for (const n of nodes) {
      flat.push({ slotId: n.slotId, label: n.label, desc: n.archetypeDescription });
      if (n.children?.length) walk(n.children);
    }
  };
  walk(skeleton);

  const pulseRate = flat.find((n) => n.slotId.includes("OBSERVATION.pulse") && n.label === "Rate");
  assert(
    pulseRate?.desc?.toLowerCase().includes("beats per minute"),
    `expected Pulse Rate archetypeDescription with beats per minute, got: ${pulseRate?.desc}`,
  );

  const respRate = flat.find((n) => n.slotId.includes("OBSERVATION.respiration") && n.label === "Rate");
  assert(
    respRate?.desc?.toLowerCase().includes("breathing"),
    `expected Respiration Rate archetypeDescription with breathing, got: ${respRate?.desc}`,
  );

  const hasInternalBoilerplate = flat.some((n) => n.desc?.includes("@ internal @"));
  assertEquals(hasInternalBoilerplate, false, "@ internal @ boilerplate must never appear in archetypeDescription");
});

Deno.test("serializeNodeForEmbedding preserves multi-level legacy JSON/openEHR paths and containingAttribute", () => {
  // Deep legacy JSON path (no explicit parentLabels): preserves all clinical segments!
  const legacyJson = serializeNodeForEmbedding({
    id: "$.patient.admission.vitals.bloodPressure.systolic",
    path: "$.patient.admission.vitals.bloodPressure.systolic",
    label: "systolic",
    rmType: "integer",
  });
  assertEquals(legacyJson.nearestParent, "blood Pressure");
  assert(legacyJson.text.includes("context: patient > admission > vitals"));
  assert(legacyJson.text.includes("path: patient > admission > vitals > blood Pressure > systolic"));

  // Deep openEHR hierarchy (4 clinical levels): parentConceptQuery keeps last 3 ancestors!
  const deepOpenEhr = formatHierarchicalMappingQueries({
    id: "bw1",
    path: "obstetric//content/at0001/items/at0002/items/at0003",
    label: "Weight",
    parentLabels: ["Obstetric history", "Past pregnancy", "Delivery", "Newborn", "History", "Structure"],
    rmType: "DV_QUANTITY",
    units: ["g"],
  });
  assert(deepOpenEhr.parentConceptQuery?.includes("Past pregnancy > Delivery > Newborn"));

  // Generic empty openEHR structural container (`List` under `ATTR_protocol`) framed via containingAttribute.
  const protoList = serializeNodeForEmbedding({
    id: "proto1",
    path: "vitals//items[openEHR-EHR-OBSERVATION.pulse.v2]/protocol/at0010",
    label: "List",
    parentLabels: ["Vital signs", "Pulse/Heart beat"],
    containingAttribute: "ATTR_protocol",
    rmType: "ITEM_LIST",
  });
  assertEquals(protoList.title, "Pulse/Heart beat — protocol");
});

Deno.test("treemapTileDisplayLabel frames empty generic containers and collectTreemapSearchHits supports Relevance vs Document order", () => {
  assertEquals(
    treemapTileDisplayLabel({ label: "List", containingAttribute: "state", isEmptyContainer: true }),
    "state",
  );
  assertEquals(
    treemapTileDisplayLabel({ label: "List", containingAttribute: "protocol", isEmptyContainer: true }),
    "protocol",
  );
  assertEquals(
    treemapTileDisplayLabel({ label: "Tree", containingAttribute: "other_context", isEmptyContainer: true }),
    "other_context",
  );
  assertEquals(
    treemapTileDisplayLabel({ label: "Rate", containingAttribute: "items", isEmptyContainer: false }),
    "Rate",
  );

  const mkLeaf = (id: string, label: string, score?: number): TreemapDatum => ({
    id,
    label,
    rmType: "ELEMENT",
    valueRmType: "DV_QUANTITY",
    slotId: id,
    archetypeNodeId: id,
    mandatory: false,
    status: "unmapped",
    counts: {
      totalLeaves: 1,
      mappedLeaves: 0,
      mandatoryMissingLeaves: 0,
      aiDraftLeaves: 0,
      unmappedLeaves: 1,
      validationErrorLeaves: 0,
    },
    mappingSummary: "",
    hasAiDraft: false,
    semanticScorePct: score,
    subtreeBlockCount: 1,
    isLeaf: true,
    isGhost: false,
    children: [],
  });
  const tree: TreemapDatum = {
    ...mkLeaf("root", "Vitals"),
    rmType: "COMPOSITION",
    isLeaf: false,
    children: [
      mkLeaf("a", "Problem/Diagnosis", 38),
      mkLeaf("b", "Pulse Rate", 49),
      mkLeaf("c", "Diastolic", 75),
    ],
  };

  const byRel = collectTreemapSearchHits(tree, {
    query: "di",
    searchMode: "hybrid",
    sort: "relevance",
  });
  assertEquals(byRel.map((h) => h.id), ["c", "a", "b"], "Relevance sort should put Diastolic (prefix + 75%) first");

  const byDoc = collectTreemapSearchHits(tree, {
    query: "di",
    searchMode: "hybrid",
    sort: "document",
  });
  assertEquals(byDoc.map((h) => h.id), ["a", "b", "c"], "Document sort should preserve template top-to-bottom order");
});

Deno.test("generalizeArrayPath and canonicalizeSourceFields propagate instance samples to schema [*] paths and subsume concrete indices", async () => {
  assertEquals(generalizeArrayPath("$.measurements[1].pulse"), {
    canonicalPath: "$.measurements[*].pulse",
    isIndexedInstance: true,
  });
  assertEquals(generalizeArrayPath("$.measurements[*].pulse"), {
    canonicalPath: "$.measurements[*].pulse",
    isIndexedInstance: false,
  });
  assertEquals(generalizeArrayPath("/record/measurement[2]/pulse"), {
    canonicalPath: "/record/measurement/pulse",
    isIndexedInstance: true,
  });

  // Schema wildcard has type/description but no samples; concrete instances carry samples.
  const combined = canonicalizeSourceFields([
    { path: "$.measurements[*].pulse", label: "pulse", type: "number", parentLabels: ["measurements[*]"] },
    { path: "$.measurements[1].pulse", label: "pulse", sampleValues: ["72"], parentLabels: ["measurements", "[1]"] },
    { path: "$.measurements[2].pulse", label: "pulse", sampleValues: ["76"], parentLabels: ["measurements", "[2]"] },
    { path: "$.diagnosis.display", label: "display", type: "string", sampleValues: ["Concussion"] },
  ]);
  assertEquals(
    combined.map((f) => f.path),
    ["$.measurements[*].pulse", "$.diagnosis.display"],
    "concrete [1]/[2] duplicates must be subsumed under schema [*]",
  );
  assertEquals(combined[0]!.sampleValues, ["72", "76"]);
  assertEquals(combined[0]!.type, "number");

  // Example-only source (no schema loaded) with 2+ indexed instances synthesizes [*].
  const exampleOnly = canonicalizeSourceFields([
    { path: "$.vitals[0].systolic", label: "systolic", sampleValues: ["120"], parentLabels: ["vitals", "[0]"] },
    { path: "$.vitals[1].systolic", label: "systolic", sampleValues: ["126"], parentLabels: ["vitals", "[1]"] },
  ]);
  assertEquals(exampleOnly.map((f) => f.path), ["$.vitals[*].systolic"]);
  assertEquals(exampleOnly[0]!.sampleValues, ["120", "126"]);

  // Semantic + hybrid + lexical ranking all return $.measurements[*].pulse once without [1]/[2] clutter.
  const provider = new ClinicalMockEmbeddingProvider();
  const index = new SemanticVectorIndex(provider);
  const rawNodes: SemanticNodeInput[] = [
    { id: "$.measurements[*].pulse", path: "$.measurements[*].pulse", label: "pulse", rmType: "number" },
    { id: "$.measurements[1].pulse", path: "$.measurements[1].pulse", label: "pulse", rmType: "number", sampleValues: ["72"] },
    { id: "$.measurements[2].pulse", path: "$.measurements[2].pulse", label: "pulse", rmType: "number", sampleValues: ["76"] },
  ];
  await index.ensureIndexed("raw-src", rawNodes, ["en"]);
  const semHits = await index.searchHierarchical("raw-src", {
    id: "rate",
    path: "vitals//pulse/rate",
    label: "Rate",
    parentLabels: ["Vital signs", "Pulse/Heart beat"],
    rmType: "DV_QUANTITY",
  });
  assertEquals(semHits.map((h) => h.path), ["$.measurements[*].pulse"]);

  const blended = blendHybridCandidates(
    [
      { id: "i1", path: "$.measurements[1].pulse", label: "pulse", score: 0.72, likelihoodPct: 78 },
      { id: "w", path: "$.measurements[*].pulse", label: "pulse", score: 0.65, likelihoodPct: 68 },
    ],
    [
      { sourcePath: "$.measurements[*].pulse", label: "pulse", likelihoodPct: 79, origin: "lexical" },
      { sourcePath: "$.measurements[1].pulse", label: "pulse", likelihoodPct: 76, origin: "lexical" },
    ],
  );
  assertEquals(blended.map((c) => c.sourcePath), ["$.measurements[*].pulse"]);
  assert(blended[0]!.likelihoodPct >= 78, "wildcard must inherit best instance evidence");

  const lex = scoreLexicalCandidates(
    { label: "Rate", contextLabels: ["Pulse/Heart beat"], rmType: "DV_QUANTITY" },
    [
      { path: "$.measurements[*].pulse", label: "pulse", type: "number" },
      { path: "$.measurements[1].pulse", label: "pulse", sampleValues: ["72"] },
      { path: "$.measurements[2].pulse", label: "pulse", sampleValues: ["76"] },
    ],
  );
  assertEquals(lex.map((c) => c.sourcePath), ["$.measurements[*].pulse"]);
});

Deno.test("computeCascadedTreemapLayout sizes empty generic containers by display label plus ZipEHR emoji so protocol/state are not clipped", () => {
  const emptyCounts = {
    totalLeaves: 0,
    mappedLeaves: 0,
    mandatoryMissingLeaves: 0,
    aiDraftLeaves: 0,
    unmappedLeaves: 0,
    validationErrorLeaves: 0,
  };
  const root: TreemapDatum = {
    id: "comp",
    label: "Vitals",
    rmType: "COMPOSITION",
    valueRmType: "",
    slotId: "comp",
    archetypeNodeId: "at0000",
    mandatory: true,
    status: "unmapped",
    counts: emptyCounts,
    mappingSummary: "",
    hasAiDraft: false,
    subtreeBlockCount: 3,
    isLeaf: false,
    isGhost: false,
    children: [
      {
        id: "obs",
        label: "Respiration",
        rmType: "OBSERVATION",
        valueRmType: "",
        slotId: "obs",
        archetypeNodeId: "at0001",
        mandatory: false,
        status: "unmapped",
        counts: emptyCounts,
        mappingSummary: "",
        hasAiDraft: false,
        subtreeBlockCount: 2,
        isLeaf: false,
        isGhost: false,
        children: [
          {
            id: "proto",
            label: "Tree",
            containingAttribute: "protocol",
            isEmptyContainer: true,
            rmType: "ITEM_TREE",
            valueRmType: "",
            slotId: "obs/protocol",
            archetypeNodeId: "at0007",
            mandatory: false,
            status: "unmapped",
            counts: emptyCounts,
            mappingSummary: "",
            hasAiDraft: false,
            subtreeBlockCount: 1,
            isLeaf: true,
            isGhost: false,
            children: [],
          },
        ],
      },
    ],
  };

  const layout = computeCascadedTreemapLayout(root, 800, 500);
  const protoTile = layout.tiles.find((t) => t.datum.id === "proto");
  assert(protoTile, "protocol empty container tile must be laid out");
  assert(
    protoTile.cardW >= 92,
    `expected empty container "protocol" tile width >= 92px (glyph + tree emoji + "protocol"), got ${protoTile.cardW}px`,
  );
});



