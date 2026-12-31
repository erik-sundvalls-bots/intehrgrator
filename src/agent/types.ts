import type { AiGuessworkLevel, ImportSuggestionsReport, ProjectBundle, TestResult } from "../types/mod.ts";
import type { AiReviewSummary } from "../core/ai/review_summary.ts";
import type { SlotLease } from "./leases.ts";
import type { ProductStackRow } from "./inspect.ts";

export interface AgentSnapshot {
  revision: string;
  templateId: string;
  projectId: string;
  /** Slots with an expression (source, constant or Default point). */
  appliedSlots: number;
  /** appliedSlots minus defaultedSlots: mapped from the source or a constant. */
  mappedSlots: number;
  /** Scaffolded Default points and term_picks (`maps_get("defaults", …)`, a literal term_pick). Not a person or agent mapping. */
  defaultedSlots: number;
  /** Unmapped slots that still show a value-set hint. Not included in mappedSlots or defaultedSlots. */
  hintSlots: number;
  loops: number;
  unmappedMandatory: number;
  statusMessage: string;
  testOk: boolean | null;
  activeAgents?: number;
  unmappedMandatorySlotIds?: string[];
  sheetNames?: string[];
  productStack?: ProductStackRow[];
  leases?: SlotLease[];
  /** Agent writes refused because the person edited those slots during the agent's lease (newest last). */
  humanWins?: HumanWinsNotice[];
  exampleCount?: number;
  activeExample?: string | null;
  constraintWarningCount?: number;
  /** End-user policy controlling how aggressively AI maps before asking questions (default `autonomous`). */
  aiGuessworkLevel?: AiGuessworkLevel;
  /** Number of open AI->Human questions in the project questions log. */
  openQuestions?: number;
  /** Human-only AI review summary counts. */
  reviewSummary?: AiReviewSummary;
}

export interface HumanWinsNotice {
  seq: number;
  agentId: string;
  agent: string;
  slotIds: string[];
  at: number;
}

export interface AgentMutationResult {
  revision: string;
  report?: ImportSuggestionsReport;
  testResult?: TestResult | null;
  error?: string;
}

export interface MapSlotRequest {
  slotId: string;
  path: string;
  format?: string;
}

export interface LoadBundleRequest {
  bundle: ProjectBundle;
  revision?: string;
}

export interface BlocklyReplaceRequest {
  blocklyState: unknown;
  revision?: string;
}
