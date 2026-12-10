/**
 * Pure lexical candidate matcher for Treemap inline mapping suggestions.
 *
 * Scores loaded Source Schema / Example Instance fields against a target slot's
 * clinical label, parent context, and datatype, returning a ranked list of
 * `CandidateSuggestion` items with 0–100 likelihood percentages.
 *
 * The `CandidateSuggestion` shape is shared with AI-suggested mappings and any
 * future semantic/terminology candidate providers.
 */
import type { SourceFieldOption } from "./inline_popover.ts";

export interface CandidateSuggestion {
  sourcePath: string;
  label?: string;
  /** 0–100 likelihood / confidence percentage. */
  likelihoodPct: number;
  origin: "ai" | "lexical" | "semantic" | "hybrid" | "hint";
  reason?: string;
  type?: string;
}

export interface LexicalMatchQuery {
  label: string;
  contextLabels?: readonly string[];
  rmType?: string;
  slotId?: string;
}

/** Normalize text for multilingual clinical matching (strips accents/diacritics, folds Swedish å/ä/ö). */
function normalizeClinicalText(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-./[\]:$@/]+/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "the",
  "of",
  "in",
  "at",
  "to",
  "for",
  "and",
  "or",
  "a",
  "an",
  "value",
  "data",
  "items",
  "item",
  "element",
  "text",
  "och",
  "av",
  "i",
  "pa",
  "for",
  "vid",
]);

function tokenize(raw: string): string[] {
  const norm = normalizeClinicalText(raw);
  if (!norm) return [];
  const rawTokens = norm.split(" ").filter((t) => t.length > 0);
  const filtered = rawTokens.filter((t) => !STOP_WORDS.has(t) && t.length > 1);
  return filtered.length > 0 ? filtered : rawTokens;
}

function charBigrams(s: string): Map<string, number> {
  const compact = s.replace(/\s+/g, "");
  const out = new Map<string, number>();
  if (compact.length < 2) {
    if (compact.length === 1) out.set(compact, 1);
    return out;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    out.set(bg, (out.get(bg) ?? 0) + 1);
  }
  return out;
}

/** Sørensen–Dice similarity over character bigrams (handles compound clinical words like Swedish nouns). */
function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const bgA = charBigrams(a);
  const bgB = charBigrams(b);
  let totalA = 0;
  let totalB = 0;
  let overlap = 0;
  for (const count of bgA.values()) totalA += count;
  for (const count of bgB.values()) totalB += count;
  for (const [k, ca] of bgA.entries()) {
    const cb = bgB.get(k);
    if (cb) overlap += Math.min(ca, cb);
  }
  if (totalA + totalB === 0) return 0;
  return (2 * overlap) / (totalA + totalB);
}

function tokenOverlapScore(targetTokens: readonly string[], sourceTokens: readonly string[]): number {
  if (!targetTokens.length || !sourceTokens.length) return 0;
  let matchedWeight = 0;
  for (const tt of targetTokens) {
    let best = 0;
    for (const st of sourceTokens) {
      if (tt === st) {
        best = 1;
        break;
      }
      if (st.startsWith(tt) || tt.startsWith(st)) {
        const minLen = Math.min(tt.length, st.length);
        const maxLen = Math.max(tt.length, st.length);
        if (minLen >= 3) best = Math.max(best, 0.72 + 0.2 * (minLen / maxLen));
      } else if (tt.length >= 4 && st.length >= 4) {
        if (st.includes(tt) || tt.includes(st)) {
          best = Math.max(best, 0.7);
        } else {
          const d = diceSimilarity(tt, st);
          if (d >= 0.55) best = Math.max(best, d * 0.85);
        }
      }
    }
    matchedWeight += best;
  }
  const recall = matchedWeight / targetTokens.length;
  const precision = matchedWeight / sourceTokens.length;
  if (recall + precision === 0) return 0;
  // Favor recall slightly so long source paths with an exact leaf token still rank high.
  return (1.35 * recall * precision) / (0.35 * recall + precision);
}

function datatypeBonus(rmType: string | undefined, sourceType: string | undefined): number {
  if (!rmType || !sourceType) return 0;
  const rm = rmType.toUpperCase();
  const st = sourceType.toLowerCase();
  if (
    (rm === "DV_QUANTITY" || rm === "DV_COUNT" || rm === "DV_PROPORTION") &&
    (st.includes("number") || st.includes("int") || st.includes("decimal") || st.includes("float") ||
      st.includes("double") || st.includes("quantity"))
  ) {
    return 0.07;
  }
  if (
    (rm === "DV_DATE_TIME" || rm === "DV_DATE" || rm === "DV_TIME" || rm === "DV_DURATION") &&
    (st.includes("date") || st.includes("time") || st.includes("duration"))
  ) {
    return 0.07;
  }
  if (rm === "DV_BOOLEAN" && st.includes("bool")) {
    return 0.08;
  }
  if (
    (rm === "DV_TEXT" || rm === "DV_CODED_TEXT") &&
    (st.includes("string") || st.includes("text") || st.includes("code"))
  ) {
    return 0.03;
  }
  return 0;
}

/**
 * Extract the leaf segment name from a source path (JSONPath, XPath, or FLAT key).
 */
function leafSegmentOf(path: string): string {
  const cleaned = path.replace(/^\$\.?/, "").replace(/\[[^\]]*\]/g, "");
  const parts = cleaned.split(/[/.]+/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/**
 * Rank loaded source fields by lexical similarity to a target Treemap slot.
 */
export function scoreLexicalCandidates(
  query: LexicalMatchQuery,
  sourceFields: readonly SourceFieldOption[],
  maxResults = 20,
): CandidateSuggestion[] {
  const targetNorm = normalizeClinicalText(query.label);
  const targetTokens = tokenize(query.label);
  const contextTokens = (query.contextLabels ?? []).flatMap((c) => tokenize(c));
  if (!targetNorm && targetTokens.length === 0) return [];

  const seenPaths = new Set<string>();
  const scored: CandidateSuggestion[] = [];

  for (const sf of sourceFields) {
    const path = sf.path.trim();
    if (!path || seenPaths.has(path)) continue;
    seenPaths.add(path);

    const leafName = sf.label && sf.label !== path ? sf.label : leafSegmentOf(path);
    const leafNorm = normalizeClinicalText(leafName);
    const pathNorm = normalizeClinicalText(path);
    const leafTokens = tokenize(leafName);
    const pathTokens = tokenize(path);

    let base = 0;
    let reason = "";

    if (leafNorm && leafNorm === targetNorm) {
      base = 0.96;
      reason = "Exact name match";
    } else {
      const leafTokenSim = tokenOverlapScore(targetTokens, leafTokens);
      const pathTokenSim = tokenOverlapScore(targetTokens, pathTokens);
      const leafDice = diceSimilarity(targetNorm, leafNorm);
      const compactTarget = targetNorm.replace(/\s+/g, "");
      const compactPath = pathNorm.replace(/\s+/g, "");
      const substringBoost = compactTarget.length >= 4 && compactPath.includes(compactTarget)
        ? 0.82
        : (leafNorm.length >= 4 && compactTarget.includes(leafNorm.replace(/\s+/g, "")) ? 0.72 : 0);

      base = Math.max(
        leafTokenSim * 0.92,
        pathTokenSim * 0.84,
        leafDice * 0.88,
        substringBoost,
      );

      if (substringBoost >= base && substringBoost > 0) {
        reason = "Substring match";
      } else if (leafTokenSim >= leafDice && leafTokenSim > 0) {
        reason = "Token match";
      } else if (leafDice > 0) {
        reason = "Lexical similarity";
      }
    }

    // Small boost if parent clinical context matches ancestor segments in the source path.
    let ctxBonus = 0;
    if (contextTokens.length > 0 && base > 0.12) {
      const ctxSim = tokenOverlapScore(contextTokens, pathTokens);
      ctxBonus = ctxSim * 0.1;
      if (ctxBonus >= 0.04) {
        reason = reason ? `${reason} + context` : "Context match";
      }
    }

    const typeBonus = base > 0.12 ? datatypeBonus(query.rmType, sf.type) : 0;
    const total = Math.min(0.99, base + ctxBonus + typeBonus);
    const pct = Math.round(total * 100);
    if (pct < 18) continue;

    scored.push({
      sourcePath: path,
      label: leafName !== path ? leafName : undefined,
      likelihoodPct: pct,
      origin: "lexical",
      reason: reason || undefined,
      type: sf.type,
    });
  }

  scored.sort((a, b) =>
    b.likelihoodPct - a.likelihoodPct || a.sourcePath.length - b.sourcePath.length
  );
  return scored.slice(0, maxResults);
}
