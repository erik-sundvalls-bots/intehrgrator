/**
 * Load a GitHub clinical-model file (.t.json / .adl / .adls / .opt / .oet) and
 * resolve dependent archetypes from the same repo branch — same path as the
 * ehrtslib demo-app AD@git loader.
 */

import {
  ClinicalModelWorkspace,
  isOptXml,
  parseGitHubClinicalModelFileUrl,
  type GitHubTemplateLoadProgress,
} from "ehrtslib/parser/mod.ts";
import { OptXmlSerializer } from "ehrtslib/generation/opt_xml_serializer.ts";
import type { OperationalTemplateWithTermScopes } from "ehrtslib/generation/term_scope.ts";
import { collectTemplateJsonExternalRefsFromText } from "ehrtslib/parser/template_json_dependencies.ts";
import { buildWebTemplate } from "ehrtslib/serialization/simplified/web_template_builder.ts";
import type { WebTemplate } from "ehrtslib/serialization/simplified/types.ts";
import * as openehr_am from "ehrtslib/am/openehr_am.ts";
import { generateSkeletonFromOperational } from "../skeleton/generate_skeleton.ts";
import {
  DEFAULT_OPENEHR_FLAT_DIALECT,
  webTemplateOptionsForFlatDialect,
} from "../output/flat_dialect.ts";
import {
  availableOptLanguages,
  availableWebTemplateLanguages,
  orderLanguages,
  resolveOptLanguage,
} from "../skeleton/template_terms.ts";
import type { ClinicalModelFileset, OpenEhrFlatDialect, SkeletonNode } from "../../types/mod.ts";

const CLINICAL_MODEL_URL_SUFFIX = /\.(t\.json|adl|adls|opt|oet)$/i;

export const DEFAULT_GITHUB_TEMPLATE_URL =
  "https://github.com/Ehrlibs/openEHR-model-examples/blob/main/local/theme-packs/sport-event-details/templates/Accident%20report%20including%20vital%20signs.t.json";

export interface GitHubClinicalModelLoadOptions {
  fetch?: typeof fetch;
  githubToken?: string;
  maxFiles?: number;
  onProgress?: (event: GitHubTemplateLoadProgress) => void;
  /** Simplified FLAT dialect for the built Web Template (default Better). */
  flatDialect?: OpenEhrFlatDialect;
}

export interface GitHubClinicalModelLoadResult {
  sourceUrl: string;
  rootPath: string;
  filename: string;
  templateId: string;
  /** Self-contained OPT XML for project persistence (no GitHub needed on restore). */
  optXml: string;
  /** Web Template JSON for Source Schema trees. */
  webTemplateJson: string;
  skeleton: SkeletonNode[];
  language: string;
  languages: string[];
  warnings: string[];
  fetched: number;
  /** Full fetched file-set (`.t.json` + ADL/OPT) for Project Bundle round-trip. */
  fileset: ClinicalModelFileset;
}

export function isGitHubClinicalModelUrl(input: string): boolean {
  try {
    const ref = parseGitHubClinicalModelFileUrl(input);
    return CLINICAL_MODEL_URL_SUFFIX.test(ref.path);
  } catch {
    return false;
  }
}

/**
 * Work around two valid ADL 1.4 idioms rejected by `ehrtslib` v0.22's cADL parser:
 * 1. Bare `DV_ORDINAL` shorthand (`value matches { 0|[local::at0005], ... }`).
 * 2. `use_node RM_TYPE /path[atXXXX]` omitting the `[node_id]` separator after `RM_TYPE`.
 */
export function normalizeAdl14ForEhrtslib(content: string): string {
  if (!/^\s*archetype\s*\([^)]*adl_version\s*=\s*1\.4/m.test(content)) return content;

  let out = content.replace(
    /(\bvalue\s+matches\s*\{)\s*\r?\n((?:\s*-?\d+\|\[[^\]]+\](?:,|\s*;\s*-?\d+)?\s*(?:--[^\r\n]*)?\r?\n)+)(\s*\})/g,
    (_m, open: string, body: string, close: string) => {
      const codes: string[] = [];
      let termId = "local";
      for (const hit of body.matchAll(/\[(?:([^:\]]+)::)?([a-zA-Z0-9._-]+)\]/g)) {
        if (hit[1]) termId = hit[1];
        codes.push(hit[2]);
      }
      const codeList = codes.length ? `[${termId}::${codes.join(", ")}]` : "*";
      return `${open}\n\tDV_ORDINAL matches {\n\t\tsymbol matches {\n\t\t\tDV_CODED_TEXT matches {\n\t\t\t\tdefining_code matches {${codeList}}\n\t\t\t}\n\t\t}\n\t}\n${close}`;
    },
  );

  out = out.replace(
    /(\buse_node\s+[A-Z][A-Z0-9_]*)([ \t]+)(\/[^\r\n]+)/g,
    (_m, head: string, ws: string, path: string) => {
      const tailMatch = /\[((?:at|id)\d+(?:\.\d+)*)\]\s*(?:--.*)?$/.exec(path.trim());
      const nodeId = tailMatch ? tailMatch[1] : "at0000";
      return `${head}[${nodeId}]${ws}${path}`;
    },
  );

  return out;
}

function normalizeWorkspaceFiles(
  files: ReadonlyArray<{ path: string; content: string }>,
): Array<{ path: string; content: string }> {
  return files.map((file) => ({
    path: file.path,
    content: /\.adl$/i.test(file.path) ? normalizeAdl14ForEhrtslib(file.content) : file.content,
  }));
}

export async function loadGitHubClinicalModel(
  sourceUrl: string,
  options?: GitHubClinicalModelLoadOptions & { language?: string },
): Promise<GitHubClinicalModelLoadResult> {
  const workspace = new ClinicalModelWorkspace();
  const closure = await workspace.loadFromGitHubClinicalModelUrl(sourceUrl, {
    fetch: options?.fetch,
    githubToken: options?.githubToken,
    maxFiles: options?.maxFiles,
    onProgress: options?.onProgress,
  });
  const files = workspace.listFiles().map((file) => ({
    path: file.path,
    content: file.content,
  }));
  const normalized = normalizeWorkspaceFiles(files);
  const changedPaths = new Set(
    files.filter((file, i) => normalized[i]?.content !== file.content).map((file) => file.path),
  );
  let targetWorkspace = workspace;
  let extraWarnings: string[] = [];
  if (changedPaths.size > 0) {
    targetWorkspace = new ClinicalModelWorkspace();
    targetWorkspace.addFiles(normalized);
    if (closure.rootPath) {
      targetWorkspace.setGenerationRootPath(closure.rootPath);
      targetWorkspace.setActivePath(closure.rootPath);
    }
    extraWarnings = targetWorkspace.getWarnings();
  }
  const scaffolded = scaffoldWorkspace(
    targetWorkspace,
    closure.rootPath,
    options?.language,
    options?.flatDialect,
  );
  const closureWarnings = changedPaths.size > 0
    ? closure.warnings.filter((w) => {
      const failed = /^Failed\s+(.+?):/.exec(w);
      return !(failed && changedPaths.has(failed[1]!));
    })
    : closure.warnings;
  const storedName = (closure.rootPath.split("/").pop() ?? closure.rootPath);
  return {
    sourceUrl,
    rootPath: closure.rootPath,
    filename: storedName,
    fetched: closure.fetched,
    fileset: {
      sourceUrl,
      rootPath: closure.rootPath,
      files,
    },
    ...scaffolded,
    warnings: [...new Set([...closureWarnings, ...extraWarnings, ...scaffolded.warnings])],
  };
}

/** Re-scaffold a stored clinical-model closure (language switch, project restore). */
export function scaffoldClinicalModelFileset(
  fileset: ClinicalModelFileset,
  language?: string,
  flatDialect: OpenEhrFlatDialect = DEFAULT_OPENEHR_FLAT_DIALECT,
): Pick<
  GitHubClinicalModelLoadResult,
  "templateId" | "optXml" | "webTemplateJson" | "skeleton" | "language" | "languages" | "warnings"
> {
  const workspace = new ClinicalModelWorkspace();
  workspace.addFiles(normalizeWorkspaceFiles(fileset.files));
  if (fileset.rootPath) {
    workspace.setGenerationRootPath(fileset.rootPath);
    workspace.setActivePath(fileset.rootPath);
  }
  const scaffolded = scaffoldWorkspace(workspace, fileset.rootPath, language, flatDialect);
  const missing: string[] = [];
  for (const file of workspace.listFiles()) {
    const archetype = file.loadResult?.archetypeId
      ? workspace.repository.resolve(file.loadResult.archetypeId)
      : undefined;
    const parent = archetype?.parent_archetype_id?.value;
    const refs = /\.t\.json$/i.test(file.path)
      ? collectTemplateJsonExternalRefsFromText(file.content)
      : parent ? [parent] : [];
    for (const ref of refs) {
      if (!workspace.repository.resolve(ref) && !workspace.repository.getOperationalTemplate(ref)) {
        missing.push(`Missing target dependency ${ref} (referenced by ${file.path})`);
      }
    }
  }
  return { ...scaffolded, warnings: [...new Set([...scaffolded.warnings, ...workspace.getWarnings(), ...missing])] };
}

/** The OPERATIONAL_TEMPLATE of a stored closure (#289: Web Template ids in another language). */
export function operationalFromFileset(fileset: ClinicalModelFileset): unknown {
  const workspace = new ClinicalModelWorkspace();
  workspace.addFiles(normalizeWorkspaceFiles(fileset.files));
  if (fileset.rootPath) {
    workspace.setGenerationRootPath(fileset.rootPath);
    workspace.setActivePath(fileset.rootPath);
  }
  return workspace.resolveOperational().operationalTemplate;
}

export function serializeOperationalTemplateToOptXml(
  opt: openehr_am.OPERATIONAL_TEMPLATE,
  webTemplate?: WebTemplate,
  options?: { languages?: string[] },
): string {
  let optForXml = opt;
  let rootArchId = opt.definition instanceof openehr_am.C_ARCHETYPE_ROOT
    ? (opt.definition.archetype_ref || opt.archetype_id?.value || undefined)
    : (opt.archetype_id?.value || undefined);

  if (opt.definition && !(opt.definition instanceof openehr_am.C_ARCHETYPE_ROOT)) {
    const root = new openehr_am.C_ARCHETYPE_ROOT();
    Object.assign(root, opt.definition);
    if (rootArchId) root.archetype_ref = rootArchId;
    const clone = Object.create(
      Object.getPrototypeOf(opt),
      Object.getOwnPropertyDescriptors(opt),
    ) as openehr_am.OPERATIONAL_TEMPLATE;
    clone.definition = root;
    optForXml = clone;
    rootArchId = root.archetype_ref || rootArchId;
  }

  const xml = new OptXmlSerializer(
    webTemplate ? { l10nFromWebTemplate: webTemplate } : undefined,
  ).serialize(optForXml);

  const archMap = (opt as OperationalTemplateWithTermScopes).archetype_term_definitions ?? {};
  const escapeXml = (s: string): string =>
    s.replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  let ontXml = "";
  const emitOntologyBlock = (
    tag: "ontology" | "component_ontologies",
    archId: string,
    langTable: Record<string, Record<string, { text?: string; description?: string }> | undefined> | undefined,
  ): void => {
    if (!langTable) return;
    const langs = options?.languages ?? Object.keys(langTable);
    const tds: string[] = [];
    for (const lang of langs) {
      const bag = langTable[lang];
      if (!bag) continue;
      const items: string[] = [];
      for (const [code, def] of Object.entries(bag)) {
        if (!def || (!def.text && !def.description)) continue;
        items.push(`      <items code="${escapeXml(code)}">`);
        if (def.text) items.push(`        <items id="text">${escapeXml(def.text)}</items>`);
        if (def.description) {
          items.push(`        <items id="description">${escapeXml(def.description)}</items>`);
        }
        items.push("      </items>");
      }
      if (items.length) {
        tds.push(
          `    <term_definitions language="${escapeXml(lang)}">\n${items.join("\n")}\n    </term_definitions>`,
        );
      }
    }
    if (tds.length) {
      ontXml += `  <${tag} archetype_id="${escapeXml(archId)}">\n${tds.join("\n")}\n  </${tag}>\n`;
    }
  };

  if (rootArchId && archMap[rootArchId]) {
    emitOntologyBlock("ontology", rootArchId, archMap[rootArchId]);
  }
  for (const [archId, langTable] of Object.entries(archMap)) {
    if (archId === rootArchId) continue;
    emitOntologyBlock("component_ontologies", archId, langTable);
  }

  if (!ontXml) return xml;
  const annIdx = xml.indexOf("  <annotations ");
  if (annIdx >= 0) return `${xml.slice(0, annIdx)}${ontXml}${xml.slice(annIdx)}`;
  const closeIdx = xml.lastIndexOf("</template>");
  return closeIdx >= 0
    ? `${xml.slice(0, closeIdx)}${ontXml}${xml.slice(closeIdx)}`
    : `${xml}${ontXml}`;
}

function scaffoldWorkspace(
  workspace: ClinicalModelWorkspace,
  rootPath: string,
  preferredLanguage?: string,
  flatDialect: OpenEhrFlatDialect = DEFAULT_OPENEHR_FLAT_DIALECT,
): Pick<
  GitHubClinicalModelLoadResult,
  "templateId" | "optXml" | "webTemplateJson" | "skeleton" | "language" | "languages" | "warnings"
> {
  const resolved = workspace.resolveOperational();
  const opt = resolved.operationalTemplate;
  const ontologyLanguage = resolveOptLanguage(opt, preferredLanguage);
  const webTemplate = buildWebTemplate(
    opt,
    webTemplateOptionsForFlatDialect(flatDialect, {
      languages: [ontologyLanguage, ...availableOptLanguages(opt).filter((l) => l !== ontologyLanguage)],
      // Ids (Simplified FLAT paths) from the primary language (ehrtslib: `original_language`),
      // whatever 💬 shows; #289's Ids dropdown re-ids them (core/target/id_language.ts).
      idLanguage: "original",
    }),
  );
  const rootFile = rootPath ? workspace.getFile(rootPath) : undefined;
  const optXml = rootFile && isOptXml(rootFile.content)
    ? rootFile.content
    : serializeOperationalTemplateToOptXml(opt, webTemplate);
  const generated = generateSkeletonFromOperational(opt, undefined, { language: ontologyLanguage });
  const templateId = generated.templateId !== "unknown"
    ? generated.templateId
    : webTemplate.templateId || basename(rootPath);
  const wtLanguages = availableWebTemplateLanguages(webTemplate);
  const languages = orderLanguages(
    preferredLanguage ?? generated.language,
    [...generated.languages, ...wtLanguages],
  );
  const language = preferredLanguage && languages.includes(preferredLanguage)
    ? preferredLanguage
    : (generated.language || languages[0] || "en");
  return {
    templateId,
    optXml,
    webTemplateJson: JSON.stringify(webTemplate),
    skeleton: generated.skeleton,
    language,
    languages,
    warnings: [...resolved.warnings, ...generated.warnings],
  };
}

function basename(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.[^.]+$/, "");
}
