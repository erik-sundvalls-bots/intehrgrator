/**
 * Pure subtree bulk-mapping proposal generator.
 *
 * Uses `scoreLexicalCandidates` to propose one-click source bindings for
 * unmapped leaf slots under a Treemap container/subtree. Avoids reusing the
 * same source path across multiple slots when a strong unique match exists.
 */
import type { SourceFieldOption } from "../treemap/inline_popover.ts";
import { scoreLexicalCandidates } from "../treemap/lexical_match.ts";

export interface BulkMapTargetSlot {
  slotId: string;
  blockId: string;
  label: string;
  contextLabels: string[];
  rmType?: string;
  mapped: boolean;
}

export interface BulkMapProposal {
  slotId: string;
  blockId: string;
  targetLabel: string;
  rmType: string;
  sourcePath: string;
  /** Match score normalized to 0..1. */
  score: number;
  reason: string;
}

export function proposeSubtreeBulkMappings(params: {
  slots: readonly BulkMapTargetSlot[];
  sourceFields: readonly SourceFieldOption[];
  minScore?: number;
}): BulkMapProposal[] {
  const minScore = params.minScore ?? 0.55;
  const minPct = Math.round(minScore * 100);
  const unmapped = params.slots.filter((s) => !s.mapped && s.label.trim().length > 0);
  if (unmapped.length === 0 || params.sourceFields.length === 0) return [];

  // Score every unmapped slot first so the strongest matches claim unique paths.
  const rankedBySlot = unmapped.map((slot) => ({
    slot,
    candidates: scoreLexicalCandidates(
      {
        label: slot.label,
        contextLabels: slot.contextLabels,
        rmType: slot.rmType,
        slotId: slot.slotId,
      },
      params.sourceFields,
      8,
    ).filter((c) => c.likelihoodPct >= minPct),
  })).filter((entry) => entry.candidates.length > 0);

  rankedBySlot.sort((a, b) =>
    (b.candidates[0]?.likelihoodPct ?? 0) - (a.candidates[0]?.likelihoodPct ?? 0) ||
    a.slot.label.localeCompare(b.slot.label)
  );

  const usedPaths = new Set<string>();
  const proposals: BulkMapProposal[] = [];

  for (const { slot, candidates } of rankedBySlot) {
    const unusedBest = candidates.find((c) => !usedPaths.has(c.sourcePath));
    const chosen = unusedBest ?? candidates[0];
    if (!chosen) continue;
    // Only fall back to an already-claimed source path on a near-exact match.
    if (usedPaths.has(chosen.sourcePath) && chosen.likelihoodPct < 92) continue;
    usedPaths.add(chosen.sourcePath);
    proposals.push({
      slotId: slot.slotId,
      blockId: slot.blockId,
      targetLabel: slot.label,
      rmType: slot.rmType || "DV_TEXT",
      sourcePath: chosen.sourcePath,
      score: chosen.likelihoodPct / 100,
      reason: chosen.reason || "Lexical match",
    });
  }

  return proposals;
}
