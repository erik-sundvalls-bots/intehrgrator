/**
 * Structured AI -> Human questions log (§4.8.6) and AI guesswork policy (Q5).
 * Pure TypeScript with zero DOM dependencies so browser, desktop, MCP, and CLI
 * share one contract.
 */
import type { AiGuessworkLevel, ProjectQuestion } from "../../types/mod.ts";

export const DEFAULT_AI_GUESSWORK_LEVEL: AiGuessworkLevel = "autonomous";

export const AI_GUESSWORK_LEVELS: readonly AiGuessworkLevel[] = [
  "autonomous",
  "balanced",
  "cautious",
] as const;

export function normalizeAiGuessworkLevel(value: unknown): AiGuessworkLevel {
  if (value === "balanced" || value === "cautious" || value === "autonomous") {
    return value;
  }
  return DEFAULT_AI_GUESSWORK_LEVEL;
}

export function aiGuessworkGuidance(level: AiGuessworkLevel | undefined): string {
  const resolved = normalizeAiGuessworkLevel(level);
  switch (resolved) {
    case "autonomous":
      return (
        `AI guesswork level: autonomous (default). Maximize automation: map every plausible target slot ` +
        `using your best inference with explicit confidence (0-100) and risk-focused notes. Do NOT pause ` +
        `to ask upfront questions for resolvable ambiguity — log non-blocking questions via ask_question ` +
        `with your proposedDefault so the human can review everything in one pass afterwards.`
      );
    case "balanced":
      return (
        `AI guesswork level: balanced. Auto-map clear and moderate matches with confidence (0-100). ` +
        `Ask via ask_question only for genuine clinical or structural ambiguity (e.g. conflicting source ` +
        `fields, unclear unit semantics, or missing terminology tables) while continuing independent slots.`
      );
    case "cautious":
      return (
        `AI guesswork level: cautious. Only auto-map high-confidence exact or near-exact matches. ` +
        `For uncertain, indirect, or ambiguous slots, log a question via ask_question with options and ` +
        `proposedDefault instead of committing a speculative mapping.`
      );
  }
}

export interface CreateQuestionInput {
  id?: string;
  slotId?: string;
  question: string;
  options?: string[];
  context?: string;
  proposedDefault?: string;
  confidence?: number;
  askedBy?: string;
  askedAt?: string;
}

export function createProjectQuestion(input: CreateQuestionInput): ProjectQuestion {
  const text = input.question.trim();
  if (!text) throw new Error("question text must not be empty");
  const id = input.id?.trim() || `q_${crypto.randomUUID().slice(0, 8)}`;
  return {
    id,
    ...(input.slotId?.trim() ? { slotId: input.slotId.trim() } : {}),
    question: text,
    ...(input.options?.length ? { options: input.options.map((o) => o.trim()).filter(Boolean) } : {}),
    ...(input.context?.trim() ? { context: input.context.trim() } : {}),
    ...(input.proposedDefault?.trim() ? { proposedDefault: input.proposedDefault.trim() } : {}),
    ...(typeof input.confidence === "number" && Number.isFinite(input.confidence)
      ? { confidence: Math.max(0, Math.min(100, Math.round(input.confidence))) }
      : {}),
    ...(input.askedBy?.trim() ? { askedBy: input.askedBy.trim() } : {}),
    askedAt: input.askedAt ?? new Date().toISOString(),
    status: "open",
  };
}

export function answerProjectQuestion(
  questions: readonly ProjectQuestion[],
  id: string,
  answer: string,
  options?: { persistAsConvention?: boolean; status?: "answered" | "dismissed"; answeredAt?: string },
): { questions: ProjectQuestion[]; updated: ProjectQuestion } {
  const idx = questions.findIndex((q) => q.id === id);
  if (idx === -1) throw new Error(`Question not found: ${id}`);
  const status = options?.status ?? "answered";
  const updated: ProjectQuestion = {
    ...questions[idx]!,
    status,
    answer: answer.trim(),
    answeredAt: options?.answeredAt ?? new Date().toISOString(),
    ...(options?.persistAsConvention ? { persistAsConvention: true } : {}),
  };
  const next = [...questions];
  next[idx] = updated;
  return { questions: next, updated };
}

export function formatConventionLine(q: ProjectQuestion): string {
  const date = (q.answeredAt ?? new Date().toISOString()).slice(0, 10);
  const slotPart = q.slotId ? ` (\`${q.slotId}\`)` : "";
  return `- **${date}**${slotPart}: ${q.question} → **${q.answer ?? ""}**`;
}

export function countOpenQuestions(questions: readonly ProjectQuestion[] | undefined): number {
  if (!questions?.length) return 0;
  return questions.filter((q) => q.status === "open").length;
}
