import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { copy } from "@std/fs";
import { join, resolve } from "@std/path";
import { WorkbenchService } from "../src/workbench/service.ts";
import { callAgentTool } from "../src/agent/tools.ts";
import { aiGuessworkGuidance } from "../src/core/ai/questions.ts";
import {
  buildAgentSlotReview,
  computeAiReviewSummary,
  isAiUnreviewedReview,
  isProminentAiReview,
} from "../src/core/ai/review_summary.ts";
import {
  flushFileProjectWrites,
  loadPathIntoService,
} from "../src/desktop/file_project_service.ts";

const ROOT = resolve(import.meta.dirname ?? ".", "..");
const EXAMPLE_PROJECT = join(ROOT, "examples", "file-project");

Deno.test("Wave 3: AiGuessworkLevel defaults to autonomous, updates via set_settings, and shapes prompt guidance", async () => {
  const service = new WorkbenchService();
  assertEquals(service.getSnapshot().aiGuessworkLevel, "autonomous");
  assertStringIncludes(aiGuessworkGuidance("autonomous"), "Maximize automation");
  assertStringIncludes(aiGuessworkGuidance("balanced"), "genuine clinical or structural ambiguity");
  assertStringIncludes(aiGuessworkGuidance("cautious"), "high-confidence exact or near-exact");

  const updated = await callAgentTool(service, "set_settings", { aiGuessworkLevel: "cautious" }) as {
    aiGuessworkLevel: string;
  };
  assertEquals(updated.aiGuessworkLevel, "cautious");
  assertEquals(service.getSnapshot().aiGuessworkLevel, "cautious");
});

Deno.test("Wave 3: human-only review tracking strips agent outcome/reviewedBy and distinguishes subtle vs prominent", () => {
  const subtle = buildAgentSlotReview({ byAgent: "codex", confidence: 95 });
  assertEquals(subtle.byAgent, "codex");
  assertEquals(subtle.outcome, undefined);
  assertEquals(subtle.reviewedBy, undefined);
  assertEquals(isAiUnreviewedReview(subtle), true);
  assertEquals(isProminentAiReview(subtle), false);

  const noted = buildAgentSlotReview({ byAgent: "codex", confidence: 92, note: "Assumed kg" });
  assertEquals(isProminentAiReview(noted), true);

  const low = buildAgentSlotReview({ byAgent: "codex", confidence: 65 });
  assertEquals(isProminentAiReview(low), true);

  const summary = computeAiReviewSummary([
    {
      slotId: "a",
      path: "a",
      rmType: "DV_TEXT",
      label: "A",
      mandatory: false,
      review: subtle,
    },
    {
      slotId: "b",
      path: "b",
      rmType: "DV_TEXT",
      label: "B",
      mandatory: false,
      review: low,
    },
    {
      slotId: "c",
      path: "c",
      rmType: "DV_TEXT",
      label: "C",
      mandatory: false,
      review: { byAgent: "codex", confidence: 90, outcome: "reviewed", reviewedBy: "human" },
    },
  ]);
  assertEquals(summary, {
    totalAiMapped: 3,
    humanReviewed: 1,
    unreviewed: 2,
    lowConfidenceUnreviewed: 1,
  });
});

Deno.test("Wave 3: agent map_slot strips outcome/reviewedBy, tracks questions log, and persists file-project outputs", async () => {
  const tempDir = await Deno.makeTempDir({ prefix: "intehrgrator-wave3-" });
  try {
    const projDir = join(tempDir, "proj");
    await copy(EXAMPLE_PROJECT, projDir, { overwrite: true });

    const service = new WorkbenchService();
    const loaded = await loadPathIntoService(service, projDir);
    assertEquals(loaded.kind, "file-project");

    const reg = await callAgentTool(service, "register_agent", { displayName: "TestBot" }) as {
      agentId: string;
    };
    const actor = {
      kind: "agent" as const,
      id: reg.agentId,
      displayName: "TestBot",
      color: "#005c53",
      origin: "mcp" as const,
    };

    const slots = await callAgentTool(service, "list_slots", { view: "rows" }) as {
      slots?: Array<{ slotId: string }>;
    };
    const firstSlotId = slots.slots?.[0]?.slotId;
    assert(firstSlotId, "expected at least one slot in examples/file-project");

    // Attempt to self-review via map_slot (must be stripped).
    await callAgentTool(service, "map_slot", {
      slotId: firstSlotId,
      value: "test-val",
      confidence: 95,
      outcome: "reviewed",
      reviewedBy: "human",
    }, { actor });

    const afterMap = service.exportBundle();
    const mappedSlot = afterMap.mapping.model.slots.find((s) => s.slotId === firstSlotId);
    assert(mappedSlot?.review?.byAgent, "expected byAgent stamp on agent write");
    assertEquals(mappedSlot?.review?.outcome, undefined);
    assertEquals(mappedSlot?.review?.reviewedBy, undefined);

    // Ask and answer a question persisted as a project convention.
    const asked = await callAgentTool(service, "ask_question", {
      slotId: firstSlotId,
      question: "Which unit applies to bare numbers?",
      options: ["kg", "g"],
      proposedDefault: "kg",
      confidence: 65,
    }, { actor }) as { question: { id: string; status: string } };
    assertEquals(asked.question.status, "open");
    assertEquals(service.getSnapshot().openQuestions, 1);

    const listed = await callAgentTool(service, "list_questions", { status: "open" }) as {
      questions: Array<{ id: string }>;
    };
    assertEquals(listed.questions.length, 1);

    const answered = await callAgentTool(service, "answer_question", {
      id: asked.question.id,
      answer: "kg",
      persistAsConvention: true,
    }) as { question: { status: string; answer: string } };
    assertEquals(answered.question.status, "answered");
    assertEquals(answered.question.answer, "kg");
    assertEquals(service.getSnapshot().openQuestions, 0);

    await flushFileProjectWrites();

    const questionsDisk = JSON.parse(
      await Deno.readTextFile(join(projDir, "mapping", "questions.json")),
    ) as Array<{ id: string; status: string; answer: string }>;
    assertEquals(questionsDisk.length, 1);
    assertEquals(questionsDisk[0]?.status, "answered");
    assertEquals(questionsDisk[0]?.answer, "kg");

    const background = await Deno.readTextFile(join(projDir, "mapping", "BACKGROUND.md"));
    assertStringIncludes(background, "Which unit applies to bare numbers?");
    assertStringIncludes(background, "kg");

    const status = JSON.parse(
      await Deno.readTextFile(join(projDir, "output", "status.json")),
    ) as { reviewSummary?: { totalAiMapped: number; unreviewed: number } };
    assert(status.reviewSummary && status.reviewSummary.totalAiMapped >= 1);
    assert(status.reviewSummary.unreviewed >= 1);
  } finally {
    await flushFileProjectWrites();
    await Deno.remove(tempDir, { recursive: true });
  }
});

Deno.test("Wave 3: --setup-ai emits portable VS Code servers and Antigravity mcpServers configs", async () => {
  const tempDir = await Deno.makeTempDir({ prefix: "intehrgrator-setup-ai-" });
  try {
    const projDir = join(tempDir, "proj");
    await copy(EXAMPLE_PROJECT, projDir, { overwrite: true });

    const out = await new Deno.Command("deno", {
      args: ["run", "-A", "--no-check", "scripts/file-project.ts", join(projDir, "intehrgrator.json"), "--setup-ai"],
      cwd: ROOT,
      stdout: "piped",
      stderr: "piped",
    }).output();
    assertEquals(out.success, true, new TextDecoder().decode(out.stderr));

    const vscodeMcp = JSON.parse(
      await Deno.readTextFile(join(projDir, ".vscode", "mcp.json")),
    ) as { servers?: { intehrgrator?: { args?: string[] } } };
    assertEquals(vscodeMcp.servers?.intehrgrator?.args?.slice(0, 3), ["run", "-A", "--config"]);
    assertStringIncludes(vscodeMcp.servers?.intehrgrator?.args?.[4] ?? "", "mcp_stdio.ts");
    assertEquals(vscodeMcp.servers?.intehrgrator?.args?.[5], "--project");

    const agyMcp = JSON.parse(
      await Deno.readTextFile(join(projDir, ".agents", "mcp_config.json")),
    ) as { mcpServers?: { intehrgrator?: { args?: string[] } } };
    assertEquals(agyMcp.mcpServers?.intehrgrator?.args?.slice(0, 3), ["run", "-A", "--config"]);
    assertStringIncludes(agyMcp.mcpServers?.intehrgrator?.args?.[4] ?? "", "mcp_stdio.ts");
    assertEquals(agyMcp.mcpServers?.intehrgrator?.args?.[5], "--project");

    const bg = await Deno.readTextFile(join(projDir, "mapping", "BACKGROUND.md"));
    assertStringIncludes(bg, "## Conventions");
    const skill = await Deno.readTextFile(
      join(projDir, ".agents", "skills", "intehrgrator-mapping", "SKILL.md"),
    );
    assertStringIncludes(skill, "aiGuessworkLevel");
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});
