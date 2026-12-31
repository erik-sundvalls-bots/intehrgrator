/**
 * Human-only AI review tracking and status summaries (§4.8.4–§4.8.5, #411).
 * Pure TypeScript shared by Agent API/MCP, file-project status.json, and UI.
 */
import type { MappingSlot, MappingSlotReview } from "../../types/mod.ts";

export interface AiReviewSummary {
  totalAiMapped: number;
  humanReviewed: number;
  unreviewed: number;
  lowConfidenceUnreviewed: number;
}

/**
 * Mark a slot written by an AI agent. Always opens/re-opens the slot as
 * unreviewed — agents are never permitted to set `outcome: "reviewed"` or
 * `reviewedBy: "human"`.
 */
export function buildAgentSlotReview(options: {
  byAgent: string;
  confidence?: number;
  note?: string;
}): MappingSlotReview {
  const review: MappingSlotReview = {
    byAgent: options.byAgent.trim() || "ai",
  };
  if (typeof options.confidence === "number" && Number.isFinite(options.confidence)) {
    review.confidence = Math.max(0, Math.min(100, Math.round(options.confidence)));
  }
  if (options.note && options.note.trim()) {
    review.note = options.note.trim();
  }
  return review;
}

/** Mark an AI-touched slot as reviewed by a human UI action. */
export function markReviewHumanAccepted(
  existing: MappingSlotReview | undefined,
  at = new Date().toISOString(),
): MappingSlotReview {
  return {
    ...(existing ?? {}),
    outcome: "reviewed",
    reviewedBy: "human",
    outcomeAt: at,
  };
}

/** True when a slot carries an unreviewed AI mark (including high-confidence un-noted writes). */
export function isAiUnreviewedReview(review: MappingSlotReview | undefined): boolean {
  if (!review) return false;
  if (review.outcome === "reviewed" || review.outcome === "edited") return false;
  return Boolean(
    review.byAgent ||
      review.note ||
      review.confidence !== undefined,
  );
}

/** True when a review marker should render with the prominent dashed + % style. */
export function isProminentAiReview(
  review: MappingSlotReview | undefined,
  threshold = 80,
): boolean {
  if (!isAiUnreviewedReview(review)) return false;
  if (review?.note && review.note.trim().length > 0) return true;
  if (typeof review?.confidence === "number" && review.confidence < threshold) return true;
  return false;
}

export function computeAiReviewSummary(
  slots: readonly MappingSlot[],
  lowConfidenceThreshold = 80,
): AiReviewSummary {
  let totalAiMapped = 0;
  let humanReviewed = 0;
  let unreviewed = 0;
  let lowConfidenceUnreviewed = 0;
  for (const slot of slots) {
    const r = slot.review;
    if (!r) continue;
    const isAi = Boolean(r.byAgent || r.note || r.confidence !== undefined || r.reviewedBy === "human");
    if (!isAi) continue;
    totalAiMapped += 1;
    if (r.outcome === "reviewed" && r.reviewedBy === "human") {
      humanReviewed += 1;
    } else if (r.outcome === "edited") {
      humanReviewed += 1;
    } else {
      unreviewed += 1;
      if (typeof r.confidence === "number" && r.confidence < lowConfidenceThreshold) {
        lowConfidenceUnreviewed += 1;
      }
    }
  }
  return {
    totalAiMapped,
    humanReviewed,
    unreviewed,
    lowConfidenceUnreviewed,
  };
}

/**
 * True when an AI-written slot was written after the last review checkpoint
 * (or has not yet been reviewed and no checkpoint exists yet).
 */
export function isSlotChangedSinceCheckpoint(
  slot: MappingSlot,
  checkpointAt: string | undefined,
): boolean {
  const r = slot.review;
  if (!r?.writtenAt) return false;
  if (r.outcome === "reviewed") return false;
  if (!checkpointAt) return true;
  return r.writtenAt > checkpointAt;
}

/** Count slots changed by an agent since `checkpointAt`. */
export function countChangedSinceCheckpoint(
  slots: readonly MappingSlot[],
  checkpointAt: string | undefined,
): number {
  let count = 0;
  for (const slot of slots) {
    if (isSlotChangedSinceCheckpoint(slot, checkpointAt)) count += 1;
  }
  return count;
}
