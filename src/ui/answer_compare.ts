/**
 * Headless diff helper for Compare with Answer (Wave 4, §7.5).
 * Compares the learner's current mapped slots against a reference mapped
 * ExampleSet without overwriting the canvas.
 */
import type { MappingSlot } from "../types/mod.ts";

export type AnswerDiffKind = "matched" | "different" | "missing";

export interface AnswerDiffRow {
  slotId: string;
  kind: AnswerDiffKind;
  yours: string;
  reference: string;
}

export interface AnswerDiffResult {
  rows: AnswerDiffRow[];
  matched: number;
  different: number;
  missing: number;
}

function normalizeExpr(expr: string | undefined): string {
  return (expr ?? "").trim().replace(/\s+/g, " ");
}

export function diffSlotsAgainstReference(
  yours: readonly MappingSlot[],
  reference: readonly MappingSlot[],
): AnswerDiffResult {
  const yourById = new Map<string, string>();
  for (const s of yours) {
    const e = normalizeExpr(s.expression);
    if (e) yourById.set(s.slotId, e);
  }
  const rows: AnswerDiffRow[] = [];
  let matched = 0;
  let different = 0;
  let missing = 0;
  for (const ref of reference) {
    const refExpr = normalizeExpr(ref.expression);
    if (!refExpr) continue;
    const yoursExpr = yourById.get(ref.slotId) ?? "";
    if (!yoursExpr) {
      missing++;
      rows.push({ slotId: ref.slotId, kind: "missing", yours: "", reference: refExpr });
    } else if (yoursExpr === refExpr) {
      matched++;
      rows.push({ slotId: ref.slotId, kind: "matched", yours: yoursExpr, reference: refExpr });
    } else {
      different++;
      rows.push({ slotId: ref.slotId, kind: "different", yours: yoursExpr, reference: refExpr });
    }
  }
  rows.sort((a, b) => {
    const order = { missing: 0, different: 1, matched: 2 };
    return order[a.kind] - order[b.kind] || a.slotId.localeCompare(b.slotId);
  });
  return { rows, matched, different, missing };
}

/**
 * Progressive-enhancement light-dismiss fallback for browsers lacking
 * `<dialog closedby="any">` (follows Modern Web Guidance).
 */
export function installDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener("pointerup", (e) => {
    if (pressedOutside && outside(e)) dialog.close();
  });
}
