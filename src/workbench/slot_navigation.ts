/**
 * Shared next-leaf iterator & validation-path resolver used by Mapping Run (§4.1),
 * N / E / H keyboard navigation (§4.2), Review Run (§4.8.5, #411), and
 * Error -> Slot jumping (§4.4, #410).
 *
 * Pure TypeScript with zero DOM dependencies.
 */
import type { MappingModel, MappingSlot, SkeletonNode } from "../types/mod.ts";
import { collectValueSlots } from "../core/skeleton/generate_skeleton.ts";
import type { DocumentIndex } from "../core/slice_engine.ts";

export type SlotNavigationFilter =
  | "all"
  | "unmapped-mandatory"
  | "unmapped-all"
  | "errors"
  | "ai-unreviewed"
  | "hints";

export type SlotNavigationOrder = "skeleton" | "confidence-asc";

export interface NavigableSlotItem {
  slotId: string;
  label: string;
  rmType: string;
  mandatory: boolean;
  mapped: boolean;
  expression: string;
  /** True when the slot carries an active unreviewed AI review entry. */
  aiUnreviewed: boolean;
  /** Raw integer confidence percent (0–100) if present. */
  confidence?: number;
  /** True when the slot matches an active validation error or model warning. */
  hasError: boolean;
  /** True when the slot has an active undismissed value-set hint. */
  hasHint: boolean;
  /** 1-based position within the full skeleton value-slot list. */
  skeletonOrder: number;
}

export interface CollectNavigableSlotsOptions {
  skeleton: SkeletonNode[];
  model: MappingModel;
  filter: SlotNavigationFilter;
  order?: SlotNavigationOrder;
  /** Optional restriction to a zoom root or Scoped Blockly slice. */
  scopeSlotIds?: ReadonlySet<string>;
  /** Slot IDs flagged by active output or model validation errors. */
  errorSlotIds?: ReadonlySet<string>;
  /** Slot IDs carrying active undismissed value-set hints. */
  hintSlotIds?: ReadonlySet<string>;
  /** Optional failing-example slot IDs prioritized ahead of other items in Review run. */
  failingSlotIds?: ReadonlySet<string>;
  /** Optional explicit AI-unreviewed slot IDs (e.g. from canonical Blockly JSON `aiReview`). */
  aiUnreviewedBySlot?: ReadonlyMap<string, { confidence?: number }>;
}

/** Normalize an openEHR / schema path so output validation paths match skeleton slotIds. */
export function normalizeValidationSlotPath(raw: string): string {
  return raw
    .trim()
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/value(?:\/.*)?$/i, "")
    .toLowerCase();
}

/**
 * Resolve a validation message path (`msg.path` or `msg.targetPath`) to the best
 * matching target `slotId` (or block node's `slotId`), reusing the same normalized
 * matching rules as Treemap error highlighting (`src/core/slice_engine.ts`).
 */
export function resolveValidationPathToSlotId(
  rawPath: string | undefined,
  skeleton: SkeletonNode[],
  docIndex?: DocumentIndex | null,
): string | null {
  if (!rawPath || !rawPath.trim() || rawPath.trim() === "/") return null;
  const trimmed = rawPath.trim();
  const valueSlots = collectValueSlots(skeleton);
  for (const s of valueSlots) {
    if (s.slotId === trimmed) return s.slotId;
  }
  const normErr = normalizeValidationSlotPath(trimmed);
  if (!normErr) return null;

  // Prefer exact normalized match on value slots, then suffix/ancestor match.
  let bestSlot: { slotId: string; score: number } | null = null;
  for (const s of valueSlots) {
    const normSlot = normalizeValidationSlotPath(s.slotId);
    if (!normSlot) continue;
    let score = 0;
    if (normSlot === normErr) score = 1000 + normSlot.length;
    else if (normErr.endsWith(`/${normSlot}`)) score = 500 + normSlot.length;
    else if (normSlot.endsWith(`/${normErr}`)) score = 400 + normErr.length;
    else {
      // Handle FLAT-style segments (e.g. `template/blood_pressure/diastolic|unit` -> `diastolic`).
      const flatBase = normErr.split("|")[0] ?? normErr;
      const tail = flatBase.split(/[/:]/).filter(Boolean).pop() ?? "";
      const slotTail = normSlot.split("/").filter(Boolean).pop() ?? "";
      if (tail && slotTail && tail === slotTail && tail.length >= 4) score = 100;
      else if (tail && s.label && s.label.toLowerCase().replace(/[^a-z0-9]+/g, "_") === tail) {
        score = 80;
      }
    }
    if (score > 0 && (!bestSlot || score > bestSlot.score)) {
      bestSlot = { slotId: s.slotId, score };
    }
  }
  if (bestSlot) return bestSlot.slotId;

  if (docIndex) {
    for (const node of docIndex.nodes.values()) {
      if (!node.slotId) continue;
      if (node.id === trimmed || node.slotId === trimmed) return node.slotId;
      const normSlot = normalizeValidationSlotPath(node.slotId);
      if (
        normSlot &&
        (normSlot === normErr || normErr.endsWith(`/${normSlot}`) || normSlot.endsWith(`/${normErr}`))
      ) {
        return node.slotId;
      }
    }
  }
  return null;
}

/** Collect navigable leaf slots matching `filter` in output (`→N`) or review order. */
export function collectNavigableSlots(
  options: CollectNavigableSlotsOptions,
): NavigableSlotItem[] {
  const {
    skeleton,
    model,
    filter,
    order = "skeleton",
    scopeSlotIds,
    errorSlotIds,
    hintSlotIds,
    failingSlotIds,
    aiUnreviewedBySlot,
  } = options;

  const modelBySlot = new Map<string, MappingSlot>();
  for (const s of model.slots) {
    modelBySlot.set(s.slotId, s);
  }

  const all = collectValueSlots(skeleton);
  const items: NavigableSlotItem[] = [];
  for (let i = 0; i < all.length; i++) {
    const slot = all[i]!;
    if (scopeSlotIds && scopeSlotIds.size > 0 && !scopeSlotIds.has(slot.slotId)) {
      continue;
    }
    const ms = modelBySlot.get(slot.slotId);
    const expression = ms?.expression?.trim() ?? "";
    const mapped = expression.length > 0;
    const review = ms?.review;
    const extraAi = aiUnreviewedBySlot?.get(slot.slotId);
    const aiUnreviewed = Boolean(
      extraAi || (review && !review.outcome),
    );
    const confidence = extraAi?.confidence ?? review?.confidence;
    const hasError = Boolean(errorSlotIds?.has(slot.slotId));
    const hasHint = Boolean(hintSlotIds?.has(slot.slotId));

    const item: NavigableSlotItem = {
      slotId: slot.slotId,
      label: slot.label || slot.rmType || slot.slotId,
      rmType: slot.rmType,
      mandatory: Boolean(slot.mandatory),
      mapped,
      expression,
      aiUnreviewed,
      ...(confidence !== undefined ? { confidence } : {}),
      hasError,
      hasHint,
      skeletonOrder: i + 1,
    };

    switch (filter) {
      case "all":
        items.push(item);
        break;
      case "unmapped-mandatory":
        if (item.mandatory && !item.mapped) items.push(item);
        break;
      case "unmapped-all":
        if (!item.mapped) items.push(item);
        break;
      case "errors":
        if (item.hasError) items.push(item);
        break;
      case "ai-unreviewed":
        if (item.aiUnreviewed) items.push(item);
        break;
      case "hints":
        if (item.hasHint) items.push(item);
        break;
    }
  }

  if (filter === "unmapped-all" && order === "skeleton") {
    // Mandatory unmapped first, then optional unmapped, keeping skeleton order within each group.
    items.sort((a, b) => {
      if (a.mandatory !== b.mandatory) return a.mandatory ? -1 : 1;
      return a.skeletonOrder - b.skeletonOrder;
    });
  } else if (order === "confidence-asc") {
    items.sort((a, b) => {
      const af = failingSlotIds?.has(a.slotId) ? 0 : 1;
      const bf = failingSlotIds?.has(b.slotId) ? 0 : 1;
      if (af !== bf) return af - bf;
      if (a.mandatory !== b.mandatory) return a.mandatory ? -1 : 1;
      const ac = a.confidence ?? 100;
      const bc = b.confidence ?? 100;
      if (ac !== bc) return ac - bc;
      return a.skeletonOrder - b.skeletonOrder;
    });
  }

  return items;
}

/** Step forward (`+1`) or backward (`-1`) through `items`, wrapping cleanly around ends. */
export function stepNavigableSlot(
  items: readonly NavigableSlotItem[],
  currentSlotId: string | null | undefined,
  delta: 1 | -1 = 1,
): NavigableSlotItem | null {
  if (!items.length) return null;
  if (!currentSlotId) {
    return delta === 1 ? items[0]! : items[items.length - 1]!;
  }
  const idx = items.findIndex((item) => item.slotId === currentSlotId);
  if (idx === -1) {
    return delta === 1 ? items[0]! : items[items.length - 1]!;
  }
  const nextIdx = (idx + delta + items.length) % items.length;
  return items[nextIdx]!;
}

/** Middle-ellipsis helper sized from the available display width (#416). */
export function formatMiddleEllipsis(text: string, maxChars: number): string {
  const clean = text.trim();
  if (maxChars <= 4 || clean.length <= maxChars) return clean;
  const keepStart = Math.ceil((maxChars - 1) * 0.42);
  const keepEnd = Math.max(1, maxChars - 1 - keepStart);
  return `${clean.slice(0, keepStart)}…${clean.slice(clean.length - keepEnd)}`;
}
