import { dirname, fromFileUrl, join, resolve } from "@std/path";
import { walk } from "@std/fs";
import {
  generateProjectArtifacts,
  loadFileProject,
  updateFileProject,
} from "../src/workbench/file_project.ts";
import { assertInsideProject } from "../src/workbench/file_project_paths.ts";
import { importBundle } from "../src/core/persistence/mod.ts";

const repoRoot = resolve(dirname(fromFileUrl(import.meta.url)), "..");
const denoConfigPath = join(repoRoot, "deno.json");
const mcpEntryPath = join(repoRoot, "src", "agent", "mcp_stdio.ts");

const rawArgs = [...Deno.args];
const hasFlag = (f: string) => rawArgs.includes(f);

function flagValue(flag: string): string | undefined {
  const idx = rawArgs.indexOf(flag);
  if (idx === -1) return undefined;
  return rawArgs[idx + 1];
}

function mcpStdioArgs(projectDir: string): string[] {
  return ["run", "-A", "--config", denoConfigPath, mcpEntryPath, "--project", projectDir];
}

function buildVscodeMcpJson(projectDir: string): string {
  return JSON.stringify({
    servers: {
      intehrgrator: {
        type: "stdio",
        command: "deno",
        args: mcpStdioArgs(projectDir),
      },
    },
  }, null, 2) + "\n";
}

function buildAntigravityMcpJson(projectDir: string): string {
  return JSON.stringify({
    mcpServers: {
      intehrgrator: {
        command: "deno",
        args: mcpStdioArgs(projectDir),
      },
    },
  }, null, 2) + "\n";
}

async function setupAiWorkspace(projectRoot: string): Promise<void> {
  await Deno.mkdir(join(projectRoot, ".vscode"), { recursive: true });
  await Deno.mkdir(join(projectRoot, ".agents", "skills", "intehrgrator-mapping"), { recursive: true });
  await Deno.mkdir(join(projectRoot, "mapping"), { recursive: true });

  await Deno.writeTextFile(join(projectRoot, ".vscode", "mcp.json"), buildVscodeMcpJson(projectRoot));
  await Deno.writeTextFile(join(projectRoot, ".agents", "mcp_config.json"), buildAntigravityMcpJson(projectRoot));

  const bgPath = join(projectRoot, "mapping", "BACKGROUND.md");
  try {
    await Deno.stat(bgPath);
  } catch {
    await Deno.writeTextFile(
      bgPath,
      "# Project Mapping Background & Conventions\n\nRecord clinical assumptions, terminology conventions, and answered AI questions below.\n\n## Conventions\n\n",
    );
  }

  const skillDest = join(projectRoot, ".agents", "skills", "intehrgrator-mapping", "SKILL.md");
  try {
    await Deno.stat(skillDest);
  } catch {
    await Deno.writeTextFile(
      skillDest,
      `---\nname: intehrgrator-mapping\ndescription: Map source schemas to openEHR/target templates via intEHRgrator Agent API / MCP\n---\n\n# intEHRgrator Mapping\n\n- Check \`get_snapshot\` first for \`aiGuessworkLevel\` (default: \`autonomous\`), \`openQuestions\`, and \`reviewSummary\`.\n- Under \`autonomous\`, map every plausible target slot with confidence (0–100) and risk-focused notes; log non-blocking ambiguities via \`ask_question\` with \`proposedDefault\`.\n- Never mark your own work reviewed — only a human signs off in the UI.\n`,
    );
  }
  console.log(`Configured AI workspace files in ${projectRoot}`);
}

const fromBundlePath = flagValue("--from-bundle");
if (fromBundlePath) {
  const targetDir = resolve(rawArgs[rawArgs.indexOf("--from-bundle") + 2] ?? ".");
  const bytes = await Deno.readFile(resolve(fromBundlePath));
  const bundle = importBundle(bytes);
  await Deno.mkdir(join(targetDir, "target"), { recursive: true });
  await Deno.mkdir(join(targetDir, "source"), { recursive: true });
  await Deno.mkdir(join(targetDir, "examples"), { recursive: true });
  await Deno.mkdir(join(targetDir, "mapping"), { recursive: true });
  await Deno.mkdir(join(targetDir, "output"), { recursive: true });

  const targetFile = bundle.target ? `target/${bundle.target.filename}` : "target/target.opt";
  if (bundle.target) await Deno.writeTextFile(join(targetDir, targetFile), bundle.target.content);
  let schemaFile: string | undefined;
  if (bundle.sourceSchema) {
    schemaFile = `source/${bundle.sourceSchema.filename}`;
    await Deno.writeTextFile(join(targetDir, schemaFile), bundle.sourceSchema.content);
  }
  for (const ex of bundle.examples) {
    await Deno.writeTextFile(join(targetDir, "examples", ex.filename), ex.content);
  }
  await Deno.writeTextFile(
    join(targetDir, "mapping", "mapping.blockly.json"),
    JSON.stringify({ version: 1, blocklyState: bundle.mapping.blocklyState, sheets: bundle.mapping.sheets ?? [] }, null, 2) + "\n",
  );
  if (bundle.questions?.length) {
    await Deno.writeTextFile(
      join(targetDir, "mapping", "questions.json"),
      JSON.stringify(bundle.questions, null, 2) + "\n",
    );
  }
  const manifestObj = {
    version: 1,
    target: targetFile,
    source: {
      ...(schemaFile ? { schema: schemaFile } : {}),
      examples: "examples",
    },
    mapping: "mapping/mapping.blockly.json",
    output: {
      directory: "output",
      script: { language: "typescript", path: "output/convert.ts" },
    },
  };
  await Deno.writeTextFile(join(targetDir, "intehrgrator.json"), JSON.stringify(manifestObj, null, 2) + "\n");
  if (hasFlag("--setup-ai")) await setupAiWorkspace(targetDir);
  console.log(`Unpacked bundle into file project at ${targetDir}`);
  Deno.exit(0);
}

const args = rawArgs.filter((arg) => arg !== "--check" && arg !== "--setup-ai");
if (args.length !== 1) {
  console.error(
    "Usage: deno task project:run <path/to/intehrgrator.json> [--check] [--setup-ai]\n" +
      "   or: deno run -A scripts/file-project.ts --from-bundle <file.intehrgrator> <target-dir> [--setup-ai]",
  );
  Deno.exit(2);
}
const manifestPath = resolve(args[0]);
const root = dirname(manifestPath);
if (hasFlag("--setup-ai")) {
  await setupAiWorkspace(root);
  if (!hasFlag("--check")) {
    // Continue and also update artifacts unless caller only wanted AI setup.
  }
}
const realPathFs = {
  join,
  realPath: async (path: string) => {
    try {
      return await Deno.realPath(path);
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) return null;
      throw error;
    }
  },
  isSymlink: async (path: string) => {
    try {
      return (await Deno.lstat(path)).isSymlink;
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) return false;
      throw error;
    }
  },
};
const files = {
  readText: (path: string) => Deno.readTextFile(join(root, path)),
  listExamples: async (directory: string) => {
    const paths: string[] = [];
    const base = join(root, directory);
    for await (
      const entry of walk(base, { includeDirs: false, followSymlinks: false })
    ) {
      if (/\.(json|xml)$/i.test(entry.name)) {
        paths.push(entry.path.slice(base.length + 1).replaceAll("\\", "/"));
      }
    }
    return paths.sort();
  },
  writeText: async (path: string, text: string) => {
    await assertInsideProject(root, path, realPathFs);
    const file = join(root, path);
    await Deno.mkdir(dirname(file), { recursive: true });
    let current: string | undefined;
    try {
      current = await Deno.readTextFile(file);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    if (current !== text) await Deno.writeTextFile(file, text);
  },
  remove: async (path: string) => {
    await assertInsideProject(root, path, realPathFs);
    try {
      await Deno.remove(join(root, path));
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
  },
};
const manifest = await Deno.readTextFile(manifestPath);
if (hasFlag("--check")) {
  const project = await loadFileProject(manifest, files);
  const changed: string[] = [];
  for (const artifact of generateProjectArtifacts(project)) {
    let current: string | undefined;
    try {
      current = await files.readText(artifact.path);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    if (current?.replace(/\r\n/g, "\n") !== artifact.content) {
      changed.push(artifact.path);
    }
  }
  if (changed.length) {
    console.error(`Generated output is out of date:\n${changed.join("\n")}`);
    Deno.exit(1);
  }
  console.log("Generated code and example results match the saved mapping.");
} else {
  const artifacts = await updateFileProject(manifest, files);
  console.log(`Updated ${artifacts.length} code, result and status files.`);
}
