/**
 * Load a Project Bundle (`.intehrgrator` / JSON) OR a file project folder /
 * `intehrgrator.json` into a headless `WorkbenchService`, persisting every
 * mutation back to `mapping.blockly.json`, `mapping/questions.json`,
 * `mapping/BACKGROUND.md` (conventions), and `output/*` artifacts.
 */
import { dirname, join, resolve } from "@std/path";
import { walk } from "@std/fs";
import type { ProjectBundle } from "../types/mod.ts";
import {
  appendBackgroundConvention,
  backgroundPathForMapping,
  loadFileProject,
  projectJson,
  projectMapping,
  projectMetadata,
  projectQuestionsJson,
  questionsPathForMapping,
  updateProjectManifest,
  writeProjectArtifacts,
} from "../workbench/file_project.ts";
import { assertInsideProject } from "../workbench/file_project_paths.ts";
import type { WorkbenchService } from "../workbench/service.ts";

let pendingWrite: Promise<void> = Promise.resolve();

/** Wait for any queued file-project persistence writes to finish. */
export function flushFileProjectWrites(): Promise<void> {
  return pendingWrite;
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

function createProjectFiles(root: string) {
  return {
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
}

function looksLikeFileProjectManifest(text: string): boolean {
  try {
    const parsed = JSON.parse(text);
    return Boolean(
      parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        typeof parsed.mapping === "string" &&
        parsed.target !== undefined &&
        parsed.output !== undefined,
    );
  } catch {
    return false;
  }
}

async function resolveManifestPath(targetPath: string): Promise<string | null> {
  const full = resolve(targetPath);
  const stat = await Deno.stat(full);
  if (stat.isDirectory) {
    const candidate = join(full, "intehrgrator.json");
    try {
      await Deno.stat(candidate);
      return candidate;
    } catch {
      throw new Error(`No intehrgrator.json found in directory: ${full}`);
    }
  }
  if (full.endsWith("intehrgrator.json")) return full;
  if (full.toLowerCase().endsWith(".json")) {
    const text = await Deno.readTextFile(full);
    if (looksLikeFileProjectManifest(text)) return full;
  }
  return null;
}

export interface LoadPathResult {
  kind: "file-project" | "bundle";
  root?: string;
  manifestPath?: string;
}

export async function loadPathIntoService(
  service: WorkbenchService,
  targetPath: string,
): Promise<LoadPathResult> {
  const manifestPath = await resolveManifestPath(targetPath);
  if (!manifestPath) {
    const bytes = await Deno.readFile(resolve(targetPath));
    service.onMutation = undefined;
    service.onConventionSaved = undefined;
    service.loadBundleFile(bytes);
    return { kind: "bundle" };
  }

  const root = dirname(manifestPath);
  const files = createProjectFiles(root);
  const manifestText = await Deno.readTextFile(manifestPath);
  const project = await loadFileProject(manifestText, files);
  let lastMetadata = projectMetadata(project.bundle);
  const questionsPath = questionsPathForMapping(project.manifest.mapping);
  const backgroundPath = backgroundPathForMapping(project.manifest.mapping);

  service.loadProjectBundle(project.bundle);

  const enqueue = (fn: () => Promise<void>) => {
    pendingWrite = pendingWrite.then(fn).catch((err) => {
      console.error(
        `intEHRgrator file-project persist error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  };

  service.onConventionSaved = (line: string) => {
    enqueue(async () => {
      let existing = "";
      try {
        existing = await files.readText(backgroundPath);
      } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) throw error;
      }
      const next = appendBackgroundConvention(existing, line);
      if (next !== existing) {
        await files.writeText(backgroundPath, next);
      }
    });
  };

  service.onMutation = (bundle: ProjectBundle) => {
    enqueue(async () => {
      const curManifestText = await Deno.readTextFile(manifestPath);
      const nextMetadata = projectMetadata(bundle);
      const nextManifestText = updateProjectManifest(
        curManifestText,
        nextMetadata,
        lastMetadata,
      );
      if (nextManifestText !== curManifestText) {
        await Deno.writeTextFile(manifestPath, nextManifestText);
      }
      lastMetadata = nextMetadata;

      await files.writeText(
        project.manifest.mapping,
        projectMapping(bundle),
      );

      let questionsExist = false;
      try {
        await Deno.stat(join(root, questionsPath));
        questionsExist = true;
      } catch {
        // Optional file.
      }
      if ((bundle.questions && bundle.questions.length > 0) || questionsExist) {
        await files.writeText(
          questionsPath,
          projectQuestionsJson(bundle.questions ?? []),
        );
      }

      const fresh = await loadFileProject(nextManifestText, files);
      const artifacts = await writeProjectArtifacts(fresh, files);
      const statusPath = `${fresh.manifest.output.directory}/status.json`;
      if (!artifacts.some((a) => a.path === statusPath)) {
        await files.writeText(
          statusPath,
          projectJson({ status: "ok", artifacts: artifacts.map((a) => a.path) }),
        );
      }
    });
  };

  return { kind: "file-project", root, manifestPath };
}
