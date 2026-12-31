import type {
  ClinicalModelFileset,
  ImportSuggestionsReport,
  MappingLoop,
  MappingModel,
  MappingFunction,
  MappingSlotHatch,
  MappingSlotReview,
  RmShellFragment,
  MappingUnsupportedBlock,
  TargetSignatureNode,
  OpenEhrInstanceShape,
  InstanceEncoding,
  OpenEhrFlatDialect,
  OpenEhrJsonDeserializeMode,
  OutputMode,
  OutputValidation,
  FileLanguageSettings,
  ProjectBundle,
  ProjectQuestion,
  ProjectSettings,
  ProjectViewState,
  AiGuessworkLevel,
  SchemaIssue,
  SchemaTreeNode,
  SkeletonNode,
  SourceFormatId,
  TargetFormatId,
  TestResult,
} from "../types/mod.ts";
import {
  answerProjectQuestion,
  createProjectQuestion,
  DEFAULT_AI_GUESSWORK_LEVEL,
  normalizeAiGuessworkLevel,
  type CreateQuestionInput,
} from "../core/ai/questions.ts";
import { markReviewHumanAccepted } from "../core/ai/review_summary.ts";
import { textSubtype } from "../core/openehr/coded_text.ts";
import { pruneHintSettings } from "../core/hints/value_set_hint.ts";
import {
  APP_VERSION,
  AUTOSAVE_STORAGE_KEY,
  BUNDLE_VERSION,
  bundleFilename,
  exportBundle,
  formatSaveTime,
  importBundle,
} from "../core/persistence/mod.ts";
import {
  DEFAULT_SETTINGS,
  isConversionScriptLanguage,
  MAPPING_PREVIEW_SCRIPT_PLACEHOLDER,
  unimplementedTestRunMessage,
} from "../types/mod.ts";
import {
  desktopPluginLanguage,
  isDesktopPluginLanguage,
} from "../core/codegen/language_plugin.ts";
import { collectValueSlots, collectAllSlotIds, findSkeletonTrail, nearestRepeatingContainer, applyOptionalRmToSkeleton } from "../core/skeleton/generate_skeleton.ts";
import {
  applyExpressionEdit,
  countUnmappedMandatory,
  createEmptyModel,
  promoteIndexedSourcePath,
  relativePathFromLoop,
  upsertLoop,
  validateModel,
} from "../core/mapping_model/mod.ts";
import { generate, getExportTargetAdapter } from "../core/codegen/mod.ts";
import { migrateForEachSourceState } from "../blockly/migrate_for_each_source.ts";
import {
  instanceShapeForEncoding,
  preferredInstanceEncoding,
} from "../core/output/instance_encoding.ts";
import { ensureXQueryRuntime } from "../core/codegen/run_xquery.ts";
import { runTest } from "../core/test_runner/mod.ts";
import {
  canonicalSyncPath,
  detectSourceFormat,
  ExampleInstanceManager,
  findNodeBySyncPath,
  getSourceFormatHandler,
  type InstanceValidationIssue,
  validateInstanceAgainstSchema,
} from "../core/source/mod.ts";
import { buildSourceQueryExpression } from "../core/expression/mod.ts";
import { returnTypeForDv } from "../core/rm_mandatory.ts";
import {
  type AiArtifactDelivery,
  type AiPromptDelivery,
  type AiPromptArtifact,
  buildPrompt,
  importSuggestions,
  parseSuggestionsPayload,
  extractSuggestionsJson,
  validateSuggestionEnvelope,
  withSlotReview,
} from "../core/ai/mod.ts";
import { stablePromptPrefix } from "../core/ai/mod.ts";
import { describeModels, type ModelDescription } from "../core/ai/models_block.ts";
import { pinnedDocUrl } from "../core/ai/pinned_links.ts";
import { type SlotInfoIndex, slotInfoForTarget } from "../core/ai/slot_info.ts";
import {
  aiContextLanguages,
  detectSourceLanguages,
  displayLanguage,
  normalizeLangCode,
  orderTargetLanguages,
  targetLanguagesOf,
  targetOriginalLanguage,
} from "../core/languages.ts";
import { localizeSourceTree } from "../core/source/schema_loader.ts";
import {
  idLanguageChoices,
  idLanguageFromBlocklyState,
  normalizeIdLanguage,
  PRIMARY_ID_LANGUAGE,
  webTemplateWithIdLanguage,
} from "../core/target/id_language.ts";
import type { HostAdapter, PickedTextFile } from "../host/mod.ts";
import { constraintWarningsInspect, productStackInspect, sourceTreeOutline } from "../agent/inspect.ts";
import { getValidAttachments } from "../core/rm_attachment_catalog.ts";
import {
  detectTargetFormat,
  getTargetFormatHandler,
  reloadTargetLanguage,
  stripBom,
  type TargetDefinition,
} from "../core/target/mod.ts";
import {
  isGitHubClinicalModelUrl,
  loadGitHubClinicalModel,
  scaffoldClinicalModelFileset,
  type GitHubClinicalModelLoadResult,
} from "../core/clinical_model/github_template.ts";
import { loadGitHubExampleDirectory } from "../core/source/github_examples.ts";
import {
  BUNDLED_EXAMPLE_SETS_PATH,
  parseExampleSetCatalog,
  type ExampleSet,
  type ExampleSetCatalog,
} from "../core/example_sets/mod.ts";
import {
  BUNDLED_FUNCTION_LIBRARY_PATH,
  functionBundleFilename,
  parseFunctionBundle,
  parseFunctionLibraryCatalog,
  serializeFunctionBundle,
  type FunctionBundle,
  type FunctionClashPolicy,
  type FunctionLibraryCatalog,
  type MergeFunctionResult,
} from "../core/function_library/mod.ts";
import {
  initBlocklyGenerators,
  mergeFunctionBundleIntoState,
} from "../blockly/mod.ts";
import { mapBlockFromDefaultsJson } from "../core/defaults/mod.ts";
import {
  buildRefreshMergePrompt,
  diffSourceRefresh,
  diffTargetRefresh,
  formatRefreshReport,
  mappedSourcePathsFromExpressions,
  type RefreshDiffReport,
} from "../core/target/refresh_diff.ts";
import {
  cloneSheets,
  normalizeSheets,
  sheetsFromCatalogJson,
  type SheetDocument,
} from "../core/sheets/mod.ts";
import { isTemplateJson } from "ehrtslib/parser/mod.ts";
import {
  snapshotUrlHistory,
  restoreUrlHistory,
  rememberUrl,
  type UrlHistoryKind,
} from "../host/url_history.ts";
import { seedHandlebarsProductOnCanvas } from "../core/output/canvas_handlebars_seed.ts";
import {
  schemalessExampleSpec,
  seedMinimalExample,
  type SchemalessExampleKind,
} from "../core/output/canvas_example_seed.ts";
import type { TaskProgress, TaskStepState } from "./task_progress.ts";

export type { TaskProgress, TaskProgressStep, TaskStepState } from "./task_progress.ts";

export type WorkbenchListener = () => void;

/** Example Instances of an example set still loading in the background. */
export interface ExampleSetExamplesLoading {
  setId: string;
  setTitle: string;
  total: number;
}

export const AUTOSAVE_DEBOUNCE_MS = 10_000;
export const POST_LOAD_OUTPUT_MS = 400;

export interface WorkbenchControllerOptions {
  urlStorage?: Storage;
  autosaveDebounceMs?: number;
  githubFetch?: typeof fetch;
}

export class WorkbenchController {
  private listeners = new Set<WorkbenchListener>();
  private readonly urlStorage: Storage | undefined;
  private readonly autosaveDebounceMs: number;
  private readonly githubFetch: typeof fetch | undefined;
  private projectId: string = crypto.randomUUID();
  private templateFilename = "";
  private templateContent = "";
  private templateId = "";
  private skeleton: SkeletonNode[] = [];
  private scaffoldMode: "full" | "sparse" = "full";
  private schemaTree: SchemaTreeNode | null = null;
  private schemaFilename = "";
  private schemaContent = "";
  private schemaFormat: SourceFormatId = "json";
  private schemaError: string | null = null;
  /** Origin URI when schema was loaded from URL (session). */
  private schemaOriginUrl: string | null = null;
  /** Origin URI when target was loaded from URL (session). */
  private targetOriginUrl: string | null = null;
  /** Example id → origin URI when loaded from URL (session). */
  private exampleOriginUrls = new Map<string, string>();
  private target: TargetDefinition | null = null;
  private slotInfoCache: { target: TargetDefinition | null; skeleton: SkeletonNode[]; lang?: string; index: SlotInfoIndex } | null = null;
  private sourceTreeCache: { tree: SchemaTreeNode; lang: string; localized: SchemaTreeNode } | null = null;
  /** UI language: breaks a `target.lang.1` tie only (#277 §4). */
  private uiLanguage = "en";
  /** Target re-read per language (labels for the AI, hover), per loaded target (#279). */
  private languageTargets: { target: TargetDefinition | null; byLang: Map<string, TargetDefinition | null> } = {
    target: null,
    byLang: new Map(),
  };
  private aiSkeletonCache: { target: TargetDefinition | null; skeleton: SkeletonNode[]; lang: string; ai: SkeletonNode[] } | null =
    null;
  private model: MappingModel = createEmptyModel("");
  private settings: ProjectSettings = { ...DEFAULT_SETTINGS };
  private examples = new ExampleInstanceManager();
  private specText = "";
  private handlebarsTemplate = "";
  private sheets: SheetDocument[] = [];
  private questions: ProjectQuestion[] = [];
  private viewState: ProjectViewState | null = null;
  private generatedCode = "";
  private testResult: TestResult | null = null;
  private exampleTestResults = new Map<string, TestResult>();
  private outputValidations = new Map<string, OutputValidation>();
  private listeningSlotId: string | null = null;
  private listeningSourceBlockId: string | null = null;
  private treeHighlight: { syncPath: string | null; origin: "schema" | "instance" | null } = {
    syncPath: null,
    origin: null,
  };
  private blocklyState: unknown = null;
  private blocklyReloadToken = 0;
  private pendingDefaultsMap: unknown | null = null;
  private lastRefreshReport: RefreshDiffReport | null = null;
  private getBlocklyState: (() => unknown) | null = null;
  private debounceTimer: number | null = null;
  private pluginGen = 0;
  private postLoadTimer: number | null = null;
  private autosaveTimer: number | null = null;
  /** Set by a host that owns saving (VS Code file project): no autosave, host dirty state. */
  private hostSaveState: { dirty: boolean } | null = null;
  private dirty = false;
  private lastAutosaveAt: string | null = null;
  private statusMessage = "Ready";
  private taskProgress: TaskProgress | null = null;
  private taskDepth = 0;
  /** Why the last conversion-script generation for the current Output mode failed (null when it worked). */
  private generationError: string | null = null;
  /** Suppresses debounced Conversion Test Run while `loadExampleSet` is in progress. */
  private exampleSetLoadDepth = 0;
  /**
   * Example-set Example Instances still loading after the rest of the set is
   * in place (the Mapping Editor is already usable). Null when nothing is pending.
   */
  private exampleSetExamplesLoading: ExampleSetExamplesLoading | null = null;
  /** Bumped by every workspace replacement so a superseded example-set load drops its examples. */
  private workspaceGeneration = 0;
  /** Cache for Example Instance schema validation (pure; keyed by schema tree identity). */
  private exampleValidationCache = new WeakMap<object, Map<string, InstanceValidationIssue[]>>();
  private exampleTreeCache: { content: string; format: string; filename: string; tree: SchemaTreeNode | null } | null =
    null;
  private batchDepth = 0;
  private pendingBatchNotify = false;
  private modelValidationCache: {
    model: MappingModel;
    skeleton: SkeletonNode[];
    validationIssues: ReturnType<typeof validateModel>;
    unmappedMandatory: number;
  } | null = null;
  private specTextCache: { blocklyState: unknown; specText: string } | null = null;
  private sheetsCloneCache: { sheets: SheetDocument[]; cloned: SheetDocument[] } | null = null;

  constructor(
    private host: HostAdapter,
    options: WorkbenchControllerOptions = {},
  ) {
    this.urlStorage = options.urlStorage;
    this.autosaveDebounceMs = options.autosaveDebounceMs ?? AUTOSAVE_DEBOUNCE_MS;
    this.githubFetch = options.githubFetch;
  }

  setBlocklyStateGetter(fn: () => unknown): void {
    this.getBlocklyState = fn;
  }

  /**
   * Store a Blockly workspace snapshot and regenerate export previews.
   * Does not notify listeners — the web app calls this while already
   * rendering (after applying Mapping Model expressions onto the canvas).
   */
  syncCanvasSnapshot(blocklyState: unknown): void {
    this.blocklyState = blocklyState;
    this.refreshDerived();
  }

  /** Take a queued default context map (unique block JSON) for the canvas to hydrate. */
  consumePendingDefaultsMap(): unknown | null {
    const value = this.pendingDefaultsMap;
    this.pendingDefaultsMap = null;
    return value;
  }

  /** Queue a default context map to hydrate before the next Template Skeleton. */
  queuePendingDefaultsMap(mapBlock: unknown | null): void {
    this.pendingDefaultsMap = mapBlock;
  }

  getSheets(): SheetDocument[] {
    return cloneSheets(this.sheets);
  }

  /** Replace project Sheets. Caller records Blockly undo when the change is user-authored. */
  /** Replace project settings after a value-set hint edit. Session output choices stay. */
  replaceSettings(settings: ProjectSettings): void {
    this.settings = {
      ...settings,
      autoplay: this.settings.autoplay,
      exportTarget: this.settings.exportTarget,
      openEhrInstanceShape: this.settings.openEhrInstanceShape,
      openEhrJsonDeserializeMode: this.settings.openEhrJsonDeserializeMode,
    };
    this.markDirty();
  }

  replaceSheets(sheets: SheetDocument[], options: { silent?: boolean } = {}): void {
    this.sheets = normalizeSheets(sheets);
    if (options.silent) {
      this.notifyChange();
      return;
    }
    this.refreshDerived();
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  markDirty(): void {
    this.dirty = true;
    this.scheduleAutosave();
    this.notifyChange();
  }

  subscribe(fn: WorkbenchListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Run multiple mutations while coalescing listener notifications into a single notifyChange(). */
  batch<T>(fn: () => T): T {
    this.batchDepth += 1;
    try {
      return fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.pendingBatchNotify) {
        this.pendingBatchNotify = false;
        this.notifyChange();
      }
    }
  }

  notifyChange(): void {
    if (this.batchDepth > 0) {
      this.pendingBatchNotify = true;
      return;
    }
    for (const fn of this.listeners) fn();
  }

  private getModelValidationCached() {
    const cached = this.modelValidationCache;
    if (cached && cached.model === this.model && cached.skeleton === this.skeleton) {
      return cached;
    }
    const next = {
      model: this.model,
      skeleton: this.skeleton,
      validationIssues: validateModel(this.model, this.skeleton),
      unmappedMandatory: countUnmappedMandatory(this.model, this.skeleton),
    };
    this.modelValidationCache = next;
    return next;
  }

  private getSheetsClonedCached(): SheetDocument[] {
    const cached = this.sheetsCloneCache;
    if (cached && cached.sheets === this.sheets) {
      return cached.cloned;
    }
    const cloned = cloneSheets(this.sheets);
    this.sheetsCloneCache = { sheets: this.sheets, cloned };
    return cloned;
  }

  private computeSpecTextLazy(): string {
    if (!this.getBlocklyState) {
      const cached = this.specTextCache;
      if (cached && cached.blocklyState === this.blocklyState) {
        return cached.specText;
      }
      const text = formatBlocklyState(this.blocklyState);
      this.specTextCache = { blocklyState: this.blocklyState, specText: text };
      return text;
    }
    return formatBlocklyState(this.getBlocklyState() ?? this.blocklyState);
  }

  getState() {
    const modelVal = this.getModelValidationCached();
    let lazySpecText: string | undefined;
    const computeSpecText = () => this.computeSpecTextLazy();
    return {
      projectId: this.projectId,
      templateFilename: this.templateFilename,
      templateId: this.templateId,
      skeleton: this.skeleton,
      scaffoldMode: this.scaffoldMode,
      target: this.target,
      schemaTree: this.schemaTree,
      schemaFilename: this.schemaFilename,
      schemaFormat: this.schemaFormat,
      schemaError: this.schemaError,
      exampleTree: this.buildExampleTree(),
      model: this.model,
      settings: this.settings,
      examples: this.examples.list(),
      activeExample: this.examples.getActive(),
      exampleValidations: this.buildExampleValidations(),
      activeExampleValidation: this.buildActiveExampleValidation(),
      get specText(): string {
        if (lazySpecText === undefined) {
          lazySpecText = computeSpecText();
        }
        return lazySpecText;
      },
      blocklyState: this.blocklyState,
      blocklyReloadToken: this.blocklyReloadToken,
      handlebarsTemplate: this.handlebarsTemplate,
      sheets: this.getSheetsClonedCached(),
      questions: this.questions,
      viewState: this.viewState,
      aiGuessworkLevel: normalizeAiGuessworkLevel(this.settings.aiGuessworkLevel),
      generatedCode: this.generatedCode,
      testResult: this.testResult,
      outputValidations: Object.fromEntries(this.outputValidations),
      /** Conversion Test Run errors per example id (marks every test-file tab). */
      exampleTestErrors: Object.fromEntries(
        [...this.exampleTestResults]
          .filter(([, result]) => Boolean(result.error))
          .map(([id, result]) => [id, result.error as string]),
      ),
      listeningSlotId: this.listeningSlotId,
      listeningSourceBlockId: this.listeningSourceBlockId,
      treeHighlight: this.treeHighlight,
      statusMessage: this.statusMessage,
      taskProgress: this.taskProgress,
      exampleSetExamplesLoading: this.exampleSetExamplesLoading,
      saveStatus: this.getSaveStatus(),
      validationIssues: modelVal.validationIssues,
      unmappedMandatory: modelVal.unmappedMandatory,
      urlHistory: this.captureUrlHistory(),
      modelLanguage: this.target?.language ?? this.settings.modelLanguage ?? null,
      modelLanguages: this.target?.languages ?? [],
      /** `target.lang.N` order (#279). */
      targetLanguages: this.getTargetLanguages(),
      /** Target labels follow `target.lang.1` unless the user picked a language. */
      targetDisplayChosen: Boolean(this.settings.display?.targetLabelLang),
      /** Id-language dropdown on the COMPOSITION root (#289): lang.1 (primary) first. */
      targetIdLanguages: idLanguageChoices(this.target),
      targetIdLanguage: this.target?.idLanguage ?? PRIMARY_ID_LANGUAGE,
      sourceSchemaLanguages: this.getSourceSchemaLanguages(),
      sourceDisplayLanguage: this.getSourceDisplayLanguage() ?? null,
      lastRefreshReport: this.lastRefreshReport,
    };
  }

  async openTemplate(): Promise<void> {
    const file = await this.host.pickTextFile(
      ".opt,.opt2,.json,.xsd,.xml,.adl,.adls,.hbs,.handlebars,.txt,.md,.html,.csv",
      "target",
    );
    if (!file) return;
    try {
      this.loadTargetContent(file.name, file.text);
    } catch (err) {
      this.statusMessage = `Target load failed: ${err instanceof Error ? err.message : String(err)}`;
      this.notifyChange();
    }
  }

  async openTemplateFromUrl(url: string): Promise<void> {
    const github = isGitHubClinicalModelUrl(url);
    const title = github ? "Load GitHub clinical model" : "Load target";
    const steps = github
      ? [
        { id: "parse-url", label: "Parse GitHub URL" },
        { id: "index-tree", label: "List repository files" },
        { id: "fetch", label: "Fetch clinical model files" },
        { id: "parse", label: "Parse templates and archetypes" },
        { id: "resolve", label: "Resolve operational template" },
        { id: "scaffold", label: "Scaffold Template Skeleton" },
        { id: "generate", label: "Generate conversion script" },
      ]
      : [{ id: "load", label: "Load and scaffold target" }];
    try {
      await this.withTask(title, steps, async () => {
        if (github) {
          const loaded = await this.loadGitHubModel(url);
          await this.runTaskStep("scaffold", () => {
            this.applyGitHubTarget(loaded);
          });
          this.setTaskStep("generate", "finished");
        } else {
          await this.runTaskStep("load", async () => {
            const file = await this.host.fetchTextUrl(url);
            this.setRunningTaskDetail("Reading the template");
            this.notifyChange();
            await this.yieldUi();
            const painted = this.beginCanvasSettle();
            try {
              this.loadTargetContent(file.name, file.text);
            } catch (err) {
              this.settleCanvas();
              throw err;
            }
            await painted;
          });
        }
        this.targetOriginUrl = url;
        this.rememberLoadUrl("target", url);
      });
    } catch (err) {
      this.statusMessage = `Target load failed: ${err instanceof Error ? err.message : String(err)}`;
      this.notifyChange();
      throw err;
    }
  }

  /** Load a target file (OPT, schema, or free-form). Used by the Workbench Test API. */
  loadTemplateContent(filename: string, content: string): void {
    this.loadTargetContent(filename, content);
  }

  /** Load an existing clinical-model closure from local project files. */
  loadTargetFileset(fileset: ClinicalModelFileset): string[] {
    const loaded = scaffoldClinicalModelFileset(
      fileset,
      this.settings.display?.targetLabelLang,
      this.settings.openEhrFlatDialect,
    );
    this.applyLoadedTarget(this.inDisplayLanguage({
      format: "openehr-template",
      filename: fileset.rootPath,
      targetId: loaded.templateId,
      content: loaded.optXml,
      skeleton: loaded.skeleton,
      webTemplateJson: loaded.webTemplateJson,
      language: loaded.language,
      languages: loaded.languages,
      fileset,
    }), "replace");
    return loaded.warnings;
  }

  /** Load an openEHR Template, JSON Schema, XML Schema, or free-form target. */
  loadTargetContent(
    filename: string,
    content: string,
    format: TargetFormatId = detectTargetFormat(filename, stripBom(content)),
    mode: "replace" | "browse" | "refresh" = "replace",
    scaffoldMode: "full" | "sparse" = "full",
  ): RefreshDiffReport | null {
    content = stripBom(content);
    if (isTemplateJson(content)) {
      throw new Error(
        "Better .t.json templates need a GitHub blob/raw URL so dependent archetypes can be fetched. Use ▾ → From GitHub template…",
      );
    }
    if (mode === "replace") {
      this.scaffoldMode = scaffoldMode;
    }
    const preferredLanguage = this.settings.display?.targetLabelLang;
    const target = getTargetFormatHandler(format).load(filename, content, {
      language: preferredLanguage,
      flatDialect: this.settings.openEhrFlatDialect,
    });
    return this.applyLoadedTarget(this.inDisplayLanguage(target), mode);
  }

  refreshTargetContent(filename: string, content: string): RefreshDiffReport {
    const report = this.loadTargetContent(
      filename,
      content,
      detectTargetFormat(filename, stripBom(content)),
      "refresh",
    );
    return report ?? {
      kind: "target",
      previousFilename: filename,
      nextFilename: filename,
      warnings: [],
    };
  }

  loadTargetForBrowse(filename: string, content: string): void {
    this.loadTargetContent(
      filename,
      content,
      detectTargetFormat(filename, stripBom(content)),
      "browse",
    );
  }

  /**
   * Start from a minimal JSON, XML, or text document (#198).
   * Leaves a queued default context map in place for the canvas to hydrate.
   */
  startSchemalessTarget(kind: SchemalessExampleKind): void {
    const spec = schemalessExampleSpec(kind);
    this.target = {
      format: spec.format,
      filename: spec.filename,
      targetId: spec.targetId,
      content: spec.content,
      skeleton: [],
    };
    this.templateContent = spec.content;
    this.templateFilename = spec.filename;
    this.templateId = spec.targetId;
    this.targetOriginUrl = null;
    this.skeleton = [];
    this.model = createEmptyModel(spec.targetId);
    this.model.targetFormat = spec.format;
    this.handlebarsTemplate = "";
    this.blocklyState = seedMinimalExample(kind);
    this.blocklyReloadToken += 1;
    this.refreshDerived();
    this.statusMessage = `Loaded ${spec.format} target ${spec.targetId}`;
    this.markDirty();
  }

  /**
   * Switch ontology / documentation language on a multilingual target.
   * Regenerates skeleton labels without clearing Blockly mappings.
   */
  setModelLanguage(language: string): void {
    if (!this.target) return;
    const available = this.target.languages ?? [];
    if (available.length && !available.includes(language)) return;
    // An explicit choice (💬): kept until the user picks again (#279).
    this.settings = { ...this.settings, display: { ...this.settings.display, targetLabelLang: language } };
    if (this.target.language === language) {
      this.markDirty();
      this.notifyChange();
      return;
    }
    this.switchTargetLanguage(language);
    this.statusMessage = `Model language: ${language}`;
    this.markDirty();
  }

  /** Back to "follow `target.lang.1`" for the target labels (#279). */
  clearTargetDisplayLanguage(): void {
    const { targetLabelLang: _t, ...rest } = this.settings.display ?? {};
    this.settings = { ...this.settings, display: rest };
    if (!this.followTargetLang1()) this.notifyChange();
    this.markDirty();
  }

  private switchTargetLanguage(language: string): void {
    if (!this.target || this.target.language === language) return;
    const previous = this.getBlocklyState?.() ?? this.blocklyState;
    const reloaded = reloadTargetLanguage(this.target, language);
    this.target = reloaded;
    this.skeleton = applyOptionalRmToSkeleton(reloaded.skeleton, this.model.optionalRm);
    this.settings = { ...this.settings, modelLanguage: language };
    this.syncSlotLabelsFromSkeleton();
    if (previous) this.blocklyState = previous;
    this.refreshDerived();
  }

  /** Re-show the target in `target.lang.1` unless the user chose a language; true when it switched. */
  private followTargetLang1(): boolean {
    if (!this.target) return false;
    const want = this.wantedTargetLanguage(this.target);
    if (!want || want === this.target.language) return false;
    try {
      this.switchTargetLanguage(want);
      this.markDirty();
      return true;
    } catch {
      return false;
    }
  }

  /** The language a (multilingual) target should be shown in: the 💬 choice, else `target.lang.1`. */
  private wantedTargetLanguage(target: TargetDefinition): string | undefined {
    if (target.format === "free-form" || !target.content) return undefined;
    const langs = target.languages ?? [];
    if (langs.length < 2) return undefined;
    return displayLanguage(this.settings.display?.targetLabelLang, this.orderedTargetLanguages(target));
  }

  /** A freshly read target, re-read in its display language when that differs. */
  private inDisplayLanguage(target: TargetDefinition): TargetDefinition {
    const want = this.wantedTargetLanguage(target);
    if (!want || want === target.language) return target;
    try {
      return reloadTargetLanguage(target, want);
    } catch {
      return target;
    }
  }

  private orderedTargetLanguages(target: TargetDefinition | null): string[] {
    return orderTargetLanguages(
      targetLanguagesOf(target),
      targetOriginalLanguage(target),
      this.getSourceLanguages(),
      this.uiLanguage,
    );
  }

  /** The UI (chrome) language: only breaks a `target.lang.1` tie (#277 §4). */
  setUiLanguage(code: string): void {
    const next = normalizeLangCode(code) || "en";
    if (next === this.uiLanguage) return;
    this.uiLanguage = next;
    if (!this.followTargetLang1()) this.notifyChange();
  }

  /** `source.lang.N`: the user's list, else detected from the source schema and examples. */
  getSourceLanguages(): string[] {
    const set = this.settings.sourceLanguages;
    if (set?.length) return [...set];
    return this.detectedSourceLanguages();
  }

  detectedSourceLanguages(): string[] {
    const contents: Array<{ format: string; content: string }> = [];
    if (this.schemaContent) contents.push({ format: this.schemaFormat, content: this.schemaContent });
    for (const ex of this.examples.list()) contents.push({ format: ex.format, content: ex.content });
    return detectSourceLanguages(contents);
  }

  /** `target.lang.N` (#277 §4). */
  getTargetLanguages(): string[] {
    return this.orderedTargetLanguages(this.target);
  }

  /** Target languages whose labels go to the AI, `target.lang.1` first (#279). */
  getAiLanguages(): string[] {
    return aiContextLanguages(this.settings.aiContextLanguages, this.getTargetLanguages(), this.getSourceLanguages());
  }

  getLanguageSettings(): {
    sourceLanguages: string[] | null;
    detectedSourceLanguages: string[];
    aiContextLanguages: "matched" | "lang1" | "all";
  } {
    return {
      sourceLanguages: this.settings.sourceLanguages?.length ? [...this.settings.sourceLanguages] : null,
      detectedSourceLanguages: this.detectedSourceLanguages(),
      aiContextLanguages: this.settings.aiContextLanguages ?? "matched",
    };
  }

  /** Source languages (empty = detect) and which target labels go to the AI (#279). */
  setLanguageSettings(next: { sourceLanguages?: string[] | null; aiContextLanguages?: "matched" | "lang1" | "all" }): void {
    const settings = { ...this.settings };
    if (next.sourceLanguages !== undefined) {
      const list = (next.sourceLanguages ?? []).map(normalizeLangCode).filter(Boolean);
      if (list.length) settings.sourceLanguages = list;
      else delete settings.sourceLanguages;
    }
    if (next.aiContextLanguages !== undefined) {
      if (next.aiContextLanguages === "matched") delete settings.aiContextLanguages;
      else settings.aiContextLanguages = next.aiContextLanguages;
    }
    this.settings = settings;
    this.relocalizeSource();
    if (!this.followTargetLang1()) this.notifyChange();
    this.markDirty();
  }

  /** What the Languages dialog would give, before it is saved. */
  previewLanguages(
    source: string[] | null,
    mode: "matched" | "lang1" | "all",
  ): { target: string[]; ai: string[] } {
    const src = source?.length ? source : this.detectedSourceLanguages();
    const order = orderTargetLanguages(targetLanguagesOf(this.target), targetOriginalLanguage(this.target), src, this.uiLanguage);
    return { target: order, ai: aiContextLanguages(mode, order, src) };
  }

  /**
   * The source tree the AI sees: descriptions in `source.lang.1` (when the
   * schema has it), whatever language the source pane shows (#279).
   */
  getAiSourceTree(): SchemaTreeNode | null {
    return this.getSourceTreeIn(this.getAiSourceDescriptionLanguage());
  }

  /**
   * Language of the source descriptions the AI gets: the first source
   * language the schema has texts in, else the schema's own (#277 §5).
   */
  getAiSourceDescriptionLanguage(): string | undefined {
    return this.getSourceSchemaLanguages()[0];
  }

  /** The source tree with descriptions in `lang` (each node marked with its text's language), cached. */
  getSourceTreeIn(lang: string | undefined): SchemaTreeNode | null {
    const tree = this.schemaTree;
    if (!tree || !this.schemaContent || !lang) return tree;
    const c = this.sourceTreeCache;
    if (c && c.tree === tree && c.lang === lang) return c.localized;
    let localized: SchemaTreeNode = tree;
    try {
      localized = localizeSourceTree(tree, this.schemaContent, this.schemaFormat, lang);
    } catch {
      localized = tree;
    }
    this.sourceTreeCache = { tree, lang, localized };
    return localized;
  }

  /** Languages the source schema's own texts come in (the 💬 source widget offers these). */
  getSourceSchemaLanguages(): string[] {
    if (!this.schemaContent) return [];
    const found = detectSourceLanguages([{ format: this.schemaFormat, content: this.schemaContent }]);
    const prio = this.getSourceLanguages();
    return [...prio.filter((l) => found.includes(l)), ...found.filter((l) => !prio.includes(l))];
  }

  getSourceDisplayLanguage(): string | undefined {
    const langs = this.getSourceSchemaLanguages();
    return langs.length > 1 ? displayLanguage(this.settings.display?.sourceLabelLang, langs) : langs[0];
  }

  /** 💬 on the source pane: show descriptions in `language` (#279). */
  setSourceDisplayLanguage(language: string | null): void {
    const display = { ...this.settings.display };
    if (language) display.sourceLabelLang = language;
    else delete display.sourceLabelLang;
    this.settings = { ...this.settings, display };
    this.relocalizeSource();
    this.markDirty();
    this.notifyChange();
  }

  private relocalizeSource(): void {
    if (!this.schemaTree || !this.schemaContent) return;
    if (this.getSourceSchemaLanguages().length < 2) return;
    try {
      this.schemaTree = localizeSourceTree(this.schemaTree, this.schemaContent, this.schemaFormat, this.getSourceDisplayLanguage());
    } catch {
      // Keep the tree as loaded.
    }
  }

  /** The loaded target re-read in `lang` (cached per target), or null when that fails. */
  private targetInLanguage(lang: string): TargetDefinition | null {
    const target = this.target;
    if (!target) return null;
    if (this.languageTargets.target !== target) this.languageTargets = { target, byLang: new Map() };
    if (target.language === lang) return target;
    const cached = this.languageTargets.byLang.get(lang);
    if (cached !== undefined) return cached;
    let loaded: TargetDefinition | null = null;
    try {
      loaded = reloadTargetLanguage(target, lang);
    } catch {
      loaded = null;
    }
    this.languageTargets.byLang.set(lang, loaded);
    return loaded;
  }

  /** Slot id → label in `lang`, for hover texts and AI `labels`. */
  getTargetLabels(lang: string): Map<string, string> {
    const out = new Map<string, string>();
    const t = this.targetInLanguage(lang);
    if (!t) return out;
    const walk = (nodes: SkeletonNode[]) => {
      for (const n of nodes) {
        if (n.label) out.set(n.slotId, n.label);
        walk(n.children);
      }
    };
    walk(t === this.target ? this.skeleton : t.skeleton);
    return out;
  }

  /**
   * The skeleton the AI sees: labels and value texts in `target.lang.1`,
   * whatever language the panes show (#279). Same slot ids as the shown one.
   */
  getAiSkeleton(): SkeletonNode[] {
    const lang = this.getAiLanguages()[0];
    if (!this.target || !lang || lang === this.target.language) return this.skeleton;
    const c = this.aiSkeletonCache;
    if (c && c.target === this.target && c.skeleton === this.skeleton && c.lang === lang) return c.ai;
    const t = this.targetInLanguage(lang);
    const ai = t ? applyOptionalRmToSkeleton(t.skeleton, this.model.optionalRm) : this.skeleton;
    this.aiSkeletonCache = { target: this.target, skeleton: this.skeleton, lang, ai };
    return ai;
  }

  /** Labels in the AI languages after `target.lang.1` (#279). */
  getAiExtraLabels(): Array<[string, Map<string, string>]> {
    return this.getAiLanguages().slice(1).map((lang) => [lang, this.getTargetLabels(lang)]);
  }

  private applyLoadedTarget(
    target: TargetDefinition,
    mode: "replace" | "browse" | "refresh" = "replace",
  ): RefreshDiffReport | null {
    const previousSkeleton = this.skeleton;
    const previousFilename = this.templateFilename;
    const previousContent = this.templateContent;
    this.target = target;
    this.templateContent = target.content;
    this.templateFilename = target.filename;
    this.templateId = target.targetId;
    this.targetOriginUrl = null;
    if (target.language) {
      this.settings = { ...this.settings, modelLanguage: target.language };
    }
    if (mode === "refresh") {
      this.skeleton = applyOptionalRmToSkeleton(target.skeleton, this.model.optionalRm);
      this.model = { ...this.model, templateId: this.templateId, targetFormat: target.format };
      this.syncSlotLabelsFromSkeleton();
      this.blocklyState = this.getBlocklyState?.() ?? this.blocklyState;
      this.blocklyReloadToken += 1;
      const mappedSlotIds = this.model.slots
        .filter((slot) => slot.expression?.trim())
        .map((slot) => slot.slotId);
      const report = diffTargetRefresh({
        previousSkeleton,
        nextSkeleton: this.skeleton,
        mappedSlotIds,
        previousFilename,
        nextFilename: target.filename,
        previousContent,
        nextContent: target.content,
      });
      this.lastRefreshReport = report;
      this.refreshDerived();
      this.statusMessage = formatRefreshReport(report);
      this.markDirty();
      return report;
    }
    if (mode === "browse") {
      this.skeleton = target.skeleton;
      if (!this.model.templateId) this.model = createEmptyModel(this.templateId);
      this.model.targetFormat = target.format;
      this.blocklyState = this.getBlocklyState?.() ?? this.blocklyState;
      this.blocklyReloadToken += 1;
      this.refreshDerived();
      this.statusMessage = `Loaded ${target.format} target ${this.templateId} into Target schema (no product scaffold yet)`;
      this.markDirty();
      return null;
    }
    this.skeleton = target.skeleton;
    this.model = createEmptyModel(this.templateId);
    this.model.targetFormat = target.format;
    if (target.format === "free-form" && target.content.trim()) {
      this.blocklyState = seedHandlebarsProductOnCanvas(null, target.content);
    } else {
      this.blocklyState = null;
    }
    this.handlebarsTemplate = "";
    this.blocklyReloadToken += 1;
    this.refreshDerived();
    this.statusMessage = `Loaded ${target.format} target ${this.templateId}`;
    this.markDirty();
    return null;
  }

  private syncSlotLabelsFromSkeleton(): void {
    const byId = new Map(
      collectValueSlots(this.skeleton).map((slot) => [slot.slotId, slot]),
    );
    this.model = {
      ...this.model,
      slots: this.model.slots.map((slot) => {
        const next = byId.get(slot.slotId);
        return next?.label ? { ...slot, label: next.label } : slot;
      }),
    };
  }

  async loadSchema(): Promise<void> {
    try {
      const file = await this.host.pickTextFile(
        ".json,.xml,.xsd,application/json,application/xml",
        "schema",
      );
      if (!file) return;
      this.loadSchemaContent(file.name, file.text);
    } catch (err) {
      this.setSchemaError(
        `Schema load failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async loadSchemaFromUrl(url: string): Promise<void> {
    try {
      if (isGitHubClinicalModelUrl(url)) {
        const loaded = await this.loadGitHubModel(url);
        this.applyGitHubSchema(loaded);
        this.schemaOriginUrl = url;
        this.rememberLoadUrl("schema", url);
        if (this.schemaError) throw new Error(this.schemaError);
        return;
      }
      const file = await this.host.fetchTextUrl(url);
      this.loadSchemaContent(file.name, file.text);
      this.schemaOriginUrl = url;
      this.rememberLoadUrl("schema", url);
    } catch (err) {
      this.setSchemaError(
        `Schema load failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
    if (this.schemaError) throw new Error(this.schemaError);
  }

  /** Load Source Schema from in-memory content — used by Workbench Test API and hosts. */
  loadSchemaContent(filename: string, content: string, refresh = false): RefreshDiffReport | null {
    return this.tryApplySchemaFile(filename, content, refresh);
  }

  refreshSchemaContent(filename: string, content: string): RefreshDiffReport {
    return this.tryApplySchemaFile(filename, content, true) ?? {
      kind: "source",
      previousFilename: filename,
      nextFilename: filename,
      warnings: [],
    };
  }

  async loadSchemaFromDrop(file: PickedTextFile): Promise<void> {
    if (!/\.(json|xml|xsd)$/i.test(file.name)) {
      this.setSchemaError("Schema drop: JSON, XML, or XSD files only");
      return;
    }
    this.tryApplySchemaFile(file.name, file.text);
  }

  /** Visible schema-pane error when a drop had no usable File (or the wrong type). */
  reportSchemaDropRejected(message: string): void {
    this.setSchemaError(message);
  }

  async addExample(): Promise<void> {
    const file = await this.host.pickTextFile(".json,.xml", "example");
    if (!file) return;
    this.addExampleContent(file.name, file.text);
  }

  async addExampleFromUrl(url: string): Promise<void> {
    try {
      const file = await this.host.fetchTextUrl(url);
      const id = this.applyExampleFile(file.name, file.text);
      this.exampleOriginUrls.set(id, url);
      this.rememberLoadUrl("example", url);
      this.statusMessage = this.exampleLoadStatus(file.name);
      this.markDirty();
      if (this.settings.autoplay && this.exampleSetLoadDepth === 0) this.scheduleTestRun();
    } catch (err) {
      this.statusMessage = `Example load failed: ${err instanceof Error ? err.message : String(err)}`;
      this.notifyChange();
      throw err;
    }
  }

  /** Fetch and parse a Function library catalog. Relative URIs resolve against the catalog URL. */
  async loadFunctionLibraryCatalog(url?: string): Promise<FunctionLibraryCatalog> {
    const catalogUrl = url?.trim() || this.host.resolveAppUrl(BUNDLED_FUNCTION_LIBRARY_PATH);
    try {
      const file = await this.host.fetchTextUrl(catalogUrl);
      const catalog = parseFunctionLibraryCatalog(file.text, catalogUrl);
      this.statusMessage = `Loaded Function library (${catalog.functions.length})`;
      this.notifyChange();
      return catalog;
    } catch (err) {
      this.statusMessage = `Function library catalog failed: ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.notifyChange();
      throw err;
    }
  }

  async loadFunctionLibraryEntry(
    catalog: FunctionLibraryCatalog,
    id: string,
  ): Promise<FunctionBundle> {
    const entry = catalog.functions.find((row) => row.id === id);
    if (!entry) {
      throw new Error(
        `Unknown Function library id "${id}". Known: ${catalog.functions.map((row) => row.id).join(", ")}`,
      );
    }
    const file = await this.host.fetchTextUrl(entry.file);
    return parseFunctionBundle(file.text);
  }

  /**
   * Merge a Function bundle onto the canvas Blockly JSON without replacing unrelated blocks.
   * Increments the reload token so the web app reloads the workspace snapshot.
   */
  applyFunctionBundle(
    bundle: FunctionBundle,
    clash: FunctionClashPolicy = "rename",
  ): MergeFunctionResult {
    initBlocklyGenerators();
    const current = this.getBlocklyState?.() ?? this.blocklyState;
    const merged = mergeFunctionBundleIntoState(current, this.sheets, bundle, clash);
    this.sheets = normalizeSheets(merged.sheets);
    this.blocklyState = merged.blocklyState;
    this.blocklyReloadToken += 1;
    const renamed = merged.renamedFrom ? ` (renamed from ${merged.renamedFrom})` : "";
    this.statusMessage = `Loaded Function ${merged.name}${renamed}`;
    this.markDirty();
    this.notifyChange();
    return merged;
  }

  downloadFunctionBundle(bundle: FunctionBundle): void {
    void this.host.downloadText(
      functionBundleFilename(bundle.name),
      serializeFunctionBundle(bundle),
      "application/json",
    );
  }

  async importFunctionBundleFile(): Promise<FunctionBundle | null> {
    const file = await this.host.pickTextFile(".json,.intehr-function.json", "function");
    if (!file) return null;
    return parseFunctionBundle(file.text);
  }

  /** Fetch and parse an example-set catalog. Relative URIs resolve against the catalog URL. */
  async loadExampleSetCatalog(url?: string): Promise<ExampleSetCatalog> {
    const catalogUrl = url?.trim() || this.host.resolveAppUrl(BUNDLED_EXAMPLE_SETS_PATH);
    try {
      const file = await this.host.fetchTextUrl(catalogUrl);
      const catalog = parseExampleSetCatalog(file.text, catalogUrl);
      this.statusMessage = `Loaded example-set catalog (${catalog.sets.length} set${
        catalog.sets.length === 1 ? "" : "s"
      })`;
      this.notifyChange();
      return catalog;
    } catch (err) {
      this.statusMessage = `Example-set catalog failed: ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.notifyChange();
      throw err;
    }
  }

  /**
   * Replace the workspace with a catalog example set (source, target, optional mapping).
   *
   * Target, source schema, mapping, sheets and defaults load first behind the
   * task overlay. Example Instances load last, in the background, with their
   * own spinner in the examples pane, so the Mapping Editor is usable sooner.
   * `onInteractive` fires when the overlay is gone; the returned promise
   * settles once the examples are in (or the load was superseded by another
   * workspace replacement, in which case its examples are dropped).
   */
  async loadExampleSet(
    set: ExampleSet,
    options: { onInteractive?: () => void } = {},
  ): Promise<void> {
    const steps: Array<{ id: string; label: string }> = [];
    if (set.target) steps.push({ id: "target", label: "Load target" });
    if (set.source.schema) steps.push({ id: "schema", label: "Load source schema" });
    if (set.mapping) steps.push({ id: "mapping", label: "Load mapping" });
    if (set.sheets) steps.push({ id: "sheets", label: "Load sheets" });
    if (set.defaults) steps.push({ id: "defaults", label: "Load defaults map" });
    steps.push({ id: "generate", label: "Generate conversion script" });
    let generation = -1;
    this.exampleSetLoadDepth++;
    try {
      try {
        await this.withTask(`Load example set "${set.title}"`, steps, async () => {
          this.resetWorkspaceState();
          generation = this.workspaceGeneration;
          if (set.target) {
            await this.runTaskStep("target", () => this.openTemplateFromUrl(set.target!));
          }
          if (set.source.schema) {
            await this.runTaskStep("schema", () => this.loadSchemaFromUrl(set.source.schema!));
          }
          if (set.mapping) {
            await this.runTaskStep("mapping", async () => {
              const file = await this.host.fetchTextUrl(set.mapping!);
              this.loadBlocklyDefinition(file.name, file.text);
            });
          }
          if (set.sheets) {
            await this.runTaskStep("sheets", async () => {
              const file = await this.host.fetchTextUrl(set.sheets!);
              let parsed: unknown;
              try {
                parsed = JSON.parse(file.text);
              } catch (err) {
                throw new Error(
                  `Sheets JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
                );
              }
              this.replaceSheets(sheetsFromCatalogJson(parsed), { silent: true });
            });
          }
          if (set.defaults) {
            await this.runTaskStep("defaults", async () => {
              const file = await this.host.fetchTextUrl(set.defaults!);
              let parsed: unknown;
              try {
                parsed = JSON.parse(file.text);
              } catch (err) {
                throw new Error(
                  `Defaults JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
                );
              }
              const mapBlock = mapBlockFromDefaultsJson(parsed);
              if (!mapBlock) {
                throw new Error("Defaults JSON must be a default context map, maps_create_with block, or workspace");
              }
              this.pendingDefaultsMap = mapBlock;
            });
          }
          await this.runTaskStep("generate", () => {
            // `schedulePostLoadOutput` runs conversion script generation once mapping is on the canvas.
          });
        });
      } catch (err) {
        if (generation === this.workspaceGeneration) {
          this.statusMessage = `Example set "${set.title}" failed: ${
            err instanceof Error ? err.message : String(err)
          }`;
          this.notifyChange();
        }
        throw err;
      }
      if (generation !== this.workspaceGeneration) return;

      const total = set.source.instances.length;
      if (!total) {
        this.statusMessage = `Loaded example set "${set.title}"`;
        this.dirty = false;
        this.schedulePostLoadOutput();
        this.notifyChange();
        options.onInteractive?.();
        return;
      }
      this.exampleSetExamplesLoading = { setId: set.id, setTitle: set.title, total };
      this.statusMessage = `Loading ${total} example${total === 1 ? "" : "s"} for "${set.title}"`;
      this.schedulePostLoadOutput();
      this.notifyChange();
      options.onInteractive?.();
      await this.loadExampleSetInstances(set, generation);
    } finally {
      if (this.exampleSetLoadDepth > 0) this.exampleSetLoadDepth--;
    }
  }

  /**
   * Background phase of {@link loadExampleSet}: fetch every Example Instance in
   * parallel, then add them in one change (one re-render instead of one per file).
   * Results for a superseded workspace are dropped.
   */
  private async loadExampleSetInstances(set: ExampleSet, generation: number): Promise<void> {
    // Let the view paint the usable workspace before the fetches resolve.
    await this.yieldUi();
    if (generation !== this.workspaceGeneration) return;
    const results = await Promise.allSettled(
      set.source.instances.map((url) => this.host.fetchTextUrl(url)),
    );
    if (generation !== this.workspaceGeneration) return;
    this.exampleSetExamplesLoading = null;
    let firstError: unknown = null;
    for (const [i, result] of results.entries()) {
      if (result.status === "rejected") {
        firstError ??= result.reason;
        continue;
      }
      const url = set.source.instances[i]!;
      const id = this.applyExampleFile(result.value.name, result.value.text);
      this.exampleOriginUrls.set(id, url);
      this.rememberLoadUrl("example", url);
    }
    if (firstError !== null) {
      const detail = firstError instanceof Error ? firstError.message : String(firstError);
      this.statusMessage = `Example set "${set.title}" failed: Example load failed: ${detail}`;
      this.dirty = true;
      this.scheduleAutosave();
      this.schedulePostLoadOutput();
      this.notifyChange();
      throw firstError instanceof Error ? firstError : new Error(detail);
    }
    this.statusMessage = `Loaded example set "${set.title}"`;
    this.dirty = false;
    this.schedulePostLoadOutput();
    this.notifyChange();
  }

  async addExamplesFromLocalDirectory(): Promise<void> {
    const files = await this.host.pickTextFilesFromDirectory(".json,.xml", "example");
    if (!files?.length) return;
    for (const file of files) {
      this.applyExampleFile(file.name, file.text);
    }
    this.statusMessage = this.examplesLoadStatus(files.length);
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  async addExamplesFromGitHubDirectory(url: string): Promise<void> {
    try {
      const loaded = await loadGitHubExampleDirectory(url, { fetch: this.githubFetch });
      if (!loaded.files.length) {
        throw new Error("No JSON or XML example files found in that folder.");
      }
      for (const file of loaded.files) {
        this.applyExampleFile(file.name, file.text);
      }
      this.rememberLoadUrl("example", url);
      const warnNote = loaded.warnings.length ? ` (${loaded.warnings.length} warnings)` : "";
      this.statusMessage = `${this.examplesLoadStatus(loaded.files.length)}${warnNote}`;
      this.markDirty();
      if (this.settings.autoplay) this.scheduleTestRun();
    } catch (err) {
      this.statusMessage = `Example folder load failed: ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.notifyChange();
      throw err;
    }
  }

  /** Add an Example Instance from in-memory content — used by Workbench Test API and hosts. */
  addExampleContent(filename: string, content: string): void {
    this.applyExampleFile(filename, content);
    this.statusMessage = this.exampleLoadStatus(filename);
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  async addExamplesFromDrop(files: PickedTextFile[]): Promise<void> {
    const supported = files.filter((file) => /\.(json|xml)$/i.test(file.name));
    if (!supported.length) {
      this.statusMessage = "Example drop: JSON or XML files only";
      this.notifyChange();
      return;
    }
    for (const file of supported) {
      this.applyExampleFile(file.name, file.text);
    }
    this.statusMessage = supported.length === 1
      ? this.exampleLoadStatus(supported[0].name)
      : this.examplesLoadStatus(supported.length);
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  setActiveExample(id: string): void {
    this.examples.setActive(id);
    this.clearTreeHighlight();
    this.testResult = this.exampleTestResults.get(id) ?? null;
    this.markDirty();
    if (!this.testResult && this.settings.autoplay) this.scheduleTestRun();
  }

  removeExample(id: string): void {
    this.examples.removeExample(id);
    this.exampleTestResults.delete(id);
    this.outputValidations.delete(id);
    if (!this.examples.hasExamples()) {
      this.testResult = null;
    } else {
      const active = this.examples.getActive();
      this.testResult = active ? this.exampleTestResults.get(active.id) ?? null : null;
    }
    this.markDirty();
  }

  armSlot(slotId: string): void {
    this.listeningSlotId = slotId;
    this.listeningSourceBlockId = null;
    this.statusMessage = `Listening for source path → ${slotId}`;
    this.notifyChange();
  }

  armSourceQueryBlock(blockId: string): void {
    this.listeningSourceBlockId = blockId;
    this.listeningSlotId = null;
    this.statusMessage = "Listening for source path → source query";
    this.notifyChange();
  }

  clearListening(): void {
    this.listeningSlotId = null;
    this.listeningSourceBlockId = null;
    this.notifyChange();
  }

  setTreeHighlight(
    syncPath: string,
    origin: "schema" | "instance",
  ): void {
    this.treeHighlight = { syncPath, origin };
  }

  clearTreeHighlight(): void {
    this.treeHighlight = { syncPath: null, origin: null };
  }

  bindFromNode(path: string, format: SourceFormatId): void {
    if (!this.listeningSlotId) return;
    this.mapNodeToSlot(this.listeningSlotId, path, format);
  }

  /**
   * Bind a source tree path to a Target value slot (Click-to-Map after Listening Mode,
   * or drag-and-drop which skips Listening Mode).
   */
  mapNodeToSlot(
    slotId: string,
    path: string,
    format: SourceFormatId,
    review?: MappingSlotReview,
  ): void {
    const slot = collectValueSlots(this.skeleton).find((s) => s.slotId === slotId);
    if (!slot) return;
    let xpath = getSourceFormatHandler(format).pathToExpression(path);
    const repeating = nearestRepeatingContainer(findSkeletonTrail(this.skeleton, slotId));
    if (repeating) {
      const promoted = promoteIndexedSourcePath(xpath);
      if (promoted) {
        xpath = relativePathFromLoop(promoted.mappedPath, promoted.loopPath);
        this.model = upsertLoop(this.model, {
          attachSlotId: repeating.slotId,
          varName: promoted.varName,
          path: promoted.loopPath,
        });
      }
    }
    const expr = buildSourceQueryExpression(xpath, returnTypeForTarget(slot.rmType));
    this.model = applyExpressionEdit(this.model, slot.slotId, expr, {
      rmType: slot.rmType,
      returnType: returnTypeForTarget(slot.rmType),
      label: slot.label,
      mandatory: slot.mandatory,
    });
    if (review) this.model = withSlotReview(this.model, slot.slotId, review);
    this.listeningSlotId = null;
    this.listeningSourceBlockId = null;
    this.refreshDerived();
    this.statusMessage = `Mapped ${slot.label}`;
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  /**
   * JSON Schema / inferred type for a source path, when a Source Schema is loaded.
   * Used to pick a typed `source_query*` block on canvas drop.
   */
  lookupSourceSchemaType(path: string): string | null {
    if (!this.schemaTree) return null;
    const node = findNodeBySyncPath(this.schemaTree, canonicalSyncPath(path));
    return node?.type ?? null;
  }

  setStatusMessage(message: string): void {
    this.statusMessage = message;
    this.notifyChange();
  }

  getAiGuessworkLevel(): AiGuessworkLevel {
    return normalizeAiGuessworkLevel(this.settings.aiGuessworkLevel ?? DEFAULT_AI_GUESSWORK_LEVEL);
  }

  setAiGuessworkLevel(level: AiGuessworkLevel): AiGuessworkLevel {
    const normalized = normalizeAiGuessworkLevel(level);
    this.settings = { ...this.settings, aiGuessworkLevel: normalized };
    this.markDirty();
    return normalized;
  }

  getQuestions(): ProjectQuestion[] {
    return structuredClone(this.questions);
  }

  addQuestion(input: CreateQuestionInput): ProjectQuestion {
    const created = createProjectQuestion(input);
    this.questions = [...this.questions, created];
    this.markDirty();
    return structuredClone(created);
  }

  answerQuestion(
    id: string,
    answer: string,
    options?: { persistAsConvention?: boolean; status?: "answered" | "dismissed" },
  ): ProjectQuestion {
    const { questions, updated } = answerProjectQuestion(this.questions, id, answer, options);
    this.questions = questions;
    this.markDirty();
    return structuredClone(updated);
  }

  markSlotReviewedByHuman(slotId: string): void {
    const found = this.model.slots.find((s) => s.slotId === slotId);
    if (!found) return;
    const review = markReviewHumanAccepted(found.review);
    this.model = {
      ...this.model,
      slots: this.model.slots.map((s) => s.slotId === slotId ? { ...s, review } : s),
    };
    this.markDirty();
  }

  private async yieldUi(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  /**
   * Detail on the step that is already running. Does not notify: the view
   * paints the overlay, then yields, so the text is on screen before the
   * next blocking stretch.
   */
  setRunningTaskDetail(detail: string): void {
    this.noteTaskDetail(detail);
  }

  getTaskProgress(): TaskProgress | null {
    return this.taskProgress;
  }

  private canvasSettle: (() => void) | null = null;
  private canvasHeld = false;

  /**
   * Resolves on the next microtask unless the view calls `holdCanvasSettle`
   * synchronously from the notify that follows (it will `settleCanvas` after
   * the canvas paint). Headless callers have no view, so they do not hold.
   */
  beginCanvasSettle(): Promise<void> {
    this.canvasHeld = false;
    return new Promise((resolve) => {
      const finish = () => {
        if (this.canvasSettle !== finish) return;
        this.canvasSettle = null;
        this.canvasHeld = false;
        resolve();
      };
      this.canvasSettle = finish;
      queueMicrotask(() => {
        if (!this.canvasHeld) finish();
      });
    });
  }

  /** The view owns the settle promise and will resolve it after painting. */
  holdCanvasSettle(): void {
    if (this.canvasSettle) this.canvasHeld = true;
  }

  settleCanvas(): void {
    this.canvasSettle?.();
  }

  private async withTask<T>(
    title: string,
    steps: Array<{ id: string; label: string }>,
    run: () => Promise<T>,
  ): Promise<T> {
    const nested = this.taskDepth > 0;
    this.taskDepth += 1;
    if (!nested && steps.length) {
      this.taskProgress = {
        title,
        steps: steps.map((step) => ({ ...step, state: "waiting" as const })),
      };
      this.statusMessage = title;
      this.notifyChange();
      await this.yieldUi();
    }
    try {
      return await run();
    } catch (err) {
      if (!nested && this.taskProgress) {
        const running = this.taskProgress.steps.find((s) => s.state === "running") ??
          this.taskProgress.steps.find((s) => s.state === "waiting");
        if (running) {
          this.setTaskStep(
            running.id,
            "failed",
            err instanceof Error ? err.message : String(err),
          );
          this.notifyChange();
        }
      }
      throw err;
    } finally {
      this.taskDepth -= 1;
      if (!nested) {
        this.taskProgress = null;
        this.notifyChange();
      }
    }
  }

  private setTaskStep(id: string, state: TaskStepState, detail?: string): void {
    if (!this.taskProgress) return;
    const idx = this.taskProgress.steps.findIndex((s) => s.id === id);
    if (idx < 0) {
      if (state === "running" && detail) this.noteTaskDetail(detail);
      return;
    }
    this.taskProgress = {
      ...this.taskProgress,
      steps: this.taskProgress.steps.map((step, i) => {
        if (step.id === id) {
          return { ...step, state, ...(detail !== undefined ? { detail } : {}) };
        }
        if (
          state === "running" &&
          i < idx &&
          step.state !== "finished" &&
          step.state !== "failed"
        ) {
          return { ...step, state: "finished" as const };
        }
        if (state === "running" && i > idx && step.state === "running") {
          return { ...step, state: "waiting" as const };
        }
        return step;
      }),
    };
    const step = this.taskProgress.steps[idx];
    if (step && state === "running") {
      this.statusMessage = `${this.taskProgress.title}: ${step.label}`;
    }
  }

  private noteTaskDetail(detail: string): void {
    if (!this.taskProgress) return;
    const running = this.taskProgress.steps.find((s) => s.state === "running");
    if (!running) return;
    this.setTaskStep(running.id, "running", detail);
  }

  private async runTaskStep<T>(id: string, fn: () => Promise<T> | T): Promise<T> {
    this.setTaskStep(id, "running");
    this.notifyChange();
    await this.yieldUi();
    try {
      const result = await fn();
      this.setTaskStep(id, "finished");
      this.notifyChange();
      await this.yieldUi();
      return result;
    } catch (err) {
      this.setTaskStep(id, "failed", err instanceof Error ? err.message : String(err));
      this.notifyChange();
      throw err;
    }
  }

  /** Patch a Mapping Model slot expression (AI import / derived-index edits). */
  applySlotExpression(slotId: string, expression: string): void {
    const slot = collectValueSlots(this.skeleton).find((s) => s.slotId === slotId);
    this.model = applyExpressionEdit(this.model, slotId, expression, slot
      ? {
        rmType: slot.rmType,
        returnType: returnTypeForTarget(slot.rmType),
        label: slot.label,
        mandatory: slot.mandatory,
      }
      : undefined);
    this.refreshDerived();
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  /** Replace the derived Mapping Model from the canonical Blockly workspace JSON. */
  syncFromBlockly(
    blocklyState: unknown,
    slots: Array<{
      slotId: string;
      rmType: string;
      expression: string;
      hatch?: MappingSlotHatch;
      review?: MappingSlotReview;
      unitsExpression?: string;
      fieldExpressions?: Record<string, string>;
      shellFragments?: Record<string, RmShellFragment>;
    }>,
    loops: MappingLoop[] = [],
    optionalRm?: MappingModel["optionalRm"],
    options?: {
      notify?: boolean;
      targetSignature?: TargetSignatureNode[];
      unsupported?: MappingUnsupportedBlock[];
      sheetNames?: string[];
      instanceEncodings?: InstanceEncoding[];
      functions?: MappingFunction[];
      includes?: MappingModel["includes"];
      markDirty?: boolean;
    },
  ): void {
    const shouldMarkDirty = options?.markDirty !== false;
    if (!this.templateId) {
      this.blocklyState = blocklyState;
      if (options?.functions) {
        this.model = { ...this.model, functions: [...options.functions] };
      }
      if (shouldMarkDirty) {
        this.dirty = true;
        this.scheduleAutosave();
      }
      if (options?.notify !== false) this.notifyChange();
      if (this.settings.autoplay) this.scheduleTestRun();
      return;
    }
    let next = createEmptyModel(this.templateId);
    next.targetFormat = this.target?.format;
    next.optionalRm = optionalRm ? [...optionalRm] : [...this.model.optionalRm];
    // Canvas is source of truth: empty `loops` means the loops were undone, not "keep previous".
    next.loops = [...loops];
    next.includes = options?.includes ? [...options.includes] : [];
    next.targetSignature = options?.targetSignature ? [...options.targetSignature] : [];
    next.unsupported = options?.unsupported ? [...options.unsupported] : [];
    next.sheetNames = options?.sheetNames ? [...options.sheetNames] : [];
    next.instanceEncodings = options?.instanceEncodings ? [...options.instanceEncodings] : [];
    next.functions = options?.functions ? [...options.functions] : [];
    const skeleton = applyOptionalRmToSkeleton(
      this.target?.skeleton ?? this.skeleton,
      next.optionalRm,
    );
    const targetSlots = new Map(collectValueSlots(skeleton).map((slot) => [slot.slotId, slot]));
    for (const item of slots) {
      const targetSlot = targetSlots.get(item.slotId);
      next = applyExpressionEdit(next, item.slotId, item.expression, {
        rmType: targetSlot ? textSubtype(targetSlot, item.rmType) : item.rmType,
        returnType: targetSlot ? returnTypeForTarget(targetSlot.rmType) : "string",
        label: targetSlot?.label,
        mandatory: targetSlot?.mandatory,
      });
      if (item.hatch || item.unitsExpression || item.fieldExpressions || item.shellFragments) {
        next = {
          ...next,
          slots: next.slots.map((slot) =>
            slot.slotId === item.slotId
              ? {
                ...slot,
                ...(item.hatch ? { hatch: item.hatch } : {}),
                ...(item.unitsExpression ? { unitsExpression: item.unitsExpression } : {}),
                ...(item.fieldExpressions ? { fieldExpressions: item.fieldExpressions } : {}),
                ...(item.shellFragments ? { shellFragments: item.shellFragments } : {}),
              }
              : slot
          ),
        };
      }
      if (item.review) next = withSlotReview(next, item.slotId, item.review);
    }
    this.blocklyState = blocklyState;
    this.model = next;
    this.skeleton = skeleton;
    this.refreshDerived();
    if (shouldMarkDirty) {
      this.dirty = true;
      this.scheduleAutosave();
    }
    if (options?.notify !== false) this.notifyChange();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  /** Snapshot the current project (including live Blockly JSON) for undoable loads. */
  exportDocumentSnapshot(): ProjectBundle {
    return structuredClone(this.toBundle());
  }

  /** Restore a document snapshot without treating it as a user load (undo/redo). */
  restoreDocumentSnapshot(bundle: ProjectBundle): void {
    this.resetWorkspaceState();
    this.loadBundle(structuredClone(bundle));
    this.dirty = true;
    this.statusMessage = "Restored previous mapping";
    this.notifyChange();
  }

  /**
   * Put the project back after a UI-language reload.
   * Unlike a saved-project open, this keeps Output mode and Instance shape.
   */
  restoreAfterLocaleChange(bundle: ProjectBundle): void {
    this.resetWorkspaceState();
    this.loadBundle(structuredClone(bundle), { preserveRuntimeSettings: true });
    this.blocklyReloadToken += 1;
    this.dirty = true;
    this.statusMessage = "Project loaded";
    this.notifyChange();
  }

  /**
   * Auto-run is one switch for all test files: on by default, paused only by
   * the user (slow computers). Not taken from loaded Project Bundles.
   */
  toggleAutoplay(): void {
    this.settings.autoplay = !this.settings.autoplay;
    if (this.settings.autoplay) this.scheduleTestRun();
    this.markDirty();
  }

  runTestNow(): void {
    const active = this.examples.getActive();
    if (!active) {
      this.testResult = { ok: false, error: "No active example", warnings: [] };
      this.notifyChange();
      return;
    }
    this.testResult = this.executeTestForExample(active);
    this.storeExampleTestResult(active.id, this.testResult);
    this.notifyChange();
  }

  /** Run Conversion Test for every example (active first), updating per-tab validation marks. */
  runAllTests(): void {
    const examples = this.examples.list();
    if (!examples.length) {
      this.runTestNow();
      return;
    }
    const active = this.examples.getActive();
    const ordered = active
      ? [active, ...examples.filter((ex) => ex.id !== active.id)]
      : examples;
    for (const ex of ordered) {
      const result = this.executeTestForExample(ex);
      this.storeExampleTestResult(ex.id, result);
      if (ex.id === active?.id || (!active && ex === ordered[0])) {
        this.testResult = result;
      }
    }
    this.notifyChange();
  }

  exportTypeScript(): void {
    const mode = this.settings.exportTarget;
    if (isDesktopPluginLanguage(mode)) {
      const info = desktopPluginLanguage(mode);
      void this.host.downloadText(
        `conversion-${safeFilename(this.templateId)}.${info?.extension ?? "txt"}`,
        this.generatedCode,
        info?.mime ?? "text/plain",
      );
      return;
    }
    if (!isConversionScriptLanguage(mode)) return;
    const adapter = getExportTargetAdapter(mode);
    const code = generate(this.model, mode, {
      handlebarsTemplate: this.handlebarsTemplate,
      blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
      skeleton: this.skeleton,
      instanceShape: this.model.instanceEncodings?.length
        ? instanceShapeForEncoding(preferredInstanceEncoding(this.model))
        : this.settings.openEhrInstanceShape,
      webTemplateJson: this.target?.webTemplateJson,
    });
    void this.host.downloadText(
      `conversion-${safeFilename(this.templateId)}.${adapter.extension}`,
      code,
      adapter.mime,
    );
  }

  exportTestOutput(): void {
    const output = this.testResult?.output ?? this.testResult?.error;
    if (output === undefined) return;
    const active = this.examples.getActive();
    const base = (active?.filename ?? "test-run").replace(/\.[^.]+$/, "");
    const text = typeof output === "string" ? output : JSON.stringify(output, null, 2);
    const ext = typeof output === "string"
      ? (output.trimStart().startsWith("<") ? "xml" : "txt")
      : "json";
    void this.host.downloadText(
      `${safeFilename(base)}-converted.${ext}`,
      text,
      ext === "json" ? "application/json" : "text/plain",
    );
  }

  exportMappingSpec(): void {
    this.exportBlocklyDefinition();
  }

  /** Full Blockly workspace JSON (canonical mapping definition, includes x/y). */
  exportBlocklyDefinition(): void {
    const state = this.getBlocklyState?.() ?? this.blocklyState;
    const text = formatBlocklyState(state) || "{}";
    const base = safeFilename(this.templateId || this.projectId || "mapping");
    void this.host.downloadText(`${base}.blockly.json`, text, "application/json");
  }

  /** Load a previously downloaded Blockly workspace JSON onto the canvas. */
  async importBlocklyDefinition(): Promise<void> {
    const file = await this.host.pickTextFile(".json,.blockly.json", "mapping");
    if (!file) return;
    this.loadBlocklyDefinition(file.name, file.text);
  }

  loadBlocklyDefinition(filename: string, content: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch (err) {
      this.statusMessage =
        `Blockly JSON parse failed: ${err instanceof Error ? err.message : String(err)}`;
      this.notifyChange();
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      this.statusMessage = "Blockly JSON must be an object";
      this.notifyChange();
      return;
    }
    this.blocklyState = migrateForEachSourceState(parsed);
    this.blocklyReloadToken += 1;
    this.statusMessage = `Loaded Blockly mapping ${filename}`;
    this.markDirty();
    this.notifyChange();
  }

  async saveProjectAs(displayName: string): Promise<void> {
    const name = displayName.trim();
    if (!name) throw new Error("Project name is required");
    const bundle = this.toBundle();
    await this.host.saveManualSave(bundle, name);
    this.dirty = false;
    this.statusMessage = `Saved as "${name}"`;
    this.notifyChange();
  }

  newProject(): void {
    this.resetWorkspaceState();
    this.statusMessage = "New project";
    this.notifyChange();
  }

  hasWorkspaceContent(): boolean {
    return Boolean(
      this.templateId ||
        this.schemaTree ||
        this.examples.hasExamples() ||
        this.model.slots.some((slot) => slot.expression) ||
        this.model.optionalRm.length ||
        this.sheets.length,
    );
  }

  async listLoadableProjects() {
    return await this.host.listLoadableProjects();
  }

  async loadStoredProject(storageKey: string): Promise<void> {
    const record = await this.host.loadStoredProjectRecord(storageKey);
    if (!record) {
      this.statusMessage = "Project not found";
      this.notifyChange();
      return;
    }
    this.resetWorkspaceState();
    this.loadBundle(record.bundle);
    this.dirty = false;
    this.lastAutosaveAt = record.storageKey === AUTOSAVE_STORAGE_KEY ? record.savedAt : null;
    this.statusMessage = "Project loaded";
    this.notifyChange();
  }

  exportProject(): void {
    const bundle = this.toBundle();
    const bytes = exportBundle(bundle);
    const name = this.templateId || this.templateFilename || undefined;
    const filename = bundleFilename(this.projectId, { name });
    this.host.downloadBytes(filename, bytes, "application/zip");
    this.statusMessage = `Exported ${filename}`;
    this.notifyChange();
  }

  async importProject(): Promise<void> {
    const file = await this.host.pickBinaryFile(".intehrgrator,.zip", "project");
    if (!file) return;
    const bundle = importBundle(file.bytes);
    this.resetWorkspaceState();
    this.loadBundle(bundle);
    this.markDirty();
    this.statusMessage = "Project imported";
    this.notifyChange();
  }

  buildRefreshMergePrompt(): string {
    if (!this.lastRefreshReport) {
      return "No target or source refresh to merge yet.";
    }
    return buildRefreshMergePrompt(this.lastRefreshReport);
  }

  async copyAiPrompt(
    delivery: AiArtifactDelivery = "inline",
    scope: "full" | "slot" = "full",
    slotId?: string,
  ): Promise<void> {
    const prompt = this.buildAiPromptText(delivery, scope, slotId);
    await this.host.copyToClipboard(prompt);
    this.statusMessage = `AI prompt copied (${delivery})`;
    this.notifyChange();
  }

  buildAiPromptText(
    delivery: AiPromptDelivery = "inline",
    scope: "full" | "slot" = "full",
    slotId?: string,
  ): string {
    const resolvedSlotId = scope === "slot"
      ? (slotId ?? this.listeningSlotId ?? undefined)
      : slotId;
    return buildPrompt({
      aiGuessworkLevel: this.getAiGuessworkLevel(),
      scope,
      slotId: resolvedSlotId,
      targetId: this.templateId,
      targetFormat: this.target?.format ?? this.model.targetFormat ?? "openehr-template",
      targetFilename: this.templateFilename,
      sourceFormat: this.schemaTree ? this.schemaFormat : undefined,
      activeExampleFilename: this.examples.getActive()?.filename,
      skeleton: this.getAiSkeleton(),
      model: this.model,
      formatDocUrl: pinnedDocUrl("docs/AI_SUGGESTION_FORMAT.md"),
      extraLabels: this.getAiExtraLabels(),
      languages: { source: this.getSourceLanguages(), target: this.getTargetLanguages() },
      delivery,
      artifacts: this.collectAiArtifacts(),
      models: this.describeAiModels(),
      slotInfo: this.getSlotInfoIndex(),
      attachOriginalTarget: Boolean(this.settings.aiAttachOriginalTarget),
      ...(delivery === "api"
        ? {
          sourceOutline: sourceTreeOutline(
            this.getAiSourceTree() ?? this.buildExampleTree(),
            1500,
            this.schemaTree ? this.getAiSourceDescriptionLanguage() : undefined,
          ),
          sourceDescriptionLanguage: this.schemaTree ? this.getAiSourceDescriptionLanguage() : undefined,
          exampleManifest: this.examples.list().map((ex) => ({
            id: ex.id,
            filename: ex.filename,
            format: ex.format,
            chars: ex.content.length,
            ...(ex.id === this.examples.getActive()?.id ? { active: true } : {}),
          })),
        }
        : {}),
      sheets: this.sheets,
      productStack: productStackInspect(this.getBlocklyState?.() ?? this.blocklyState),
      optionalRm: this.collectOptionalRmCatalog(),
      constraintWarnings: constraintWarningsInspect({
        skeleton: this.getAiSkeleton(),
        model: this.model,
        sheets: this.sheets,
        blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
      }),
    });
  }

  async readClipboardText(): Promise<string> {
    try {
      return await this.host.readClipboard();
    } catch {
      return "";
    }
  }

  importAiSuggestions(text: string): ImportSuggestionsReport {
    const empty: ImportSuggestionsReport = {
      applied: 0,
      skipped: 0,
      errors: [],
      loopsAccepted: 0,
      schemaIssues: [],
    };
    if (!this.templateId) {
      const report = { ...empty, errors: ["Load a target template first"] };
      this.statusMessage = `Import failed: ${report.errors[0]}`;
      this.notifyChange();
      return report;
    }
    let schemaIssues: SchemaIssue[] = [];
    try {
      // `format` and `target` may be left out (the loaded target is used), so do
      // not report them as missing (AI_SUGGESTION_FORMAT.md).
      const envelope = extractSuggestionsJson(text);
      if (envelope && typeof envelope === "object" && !Array.isArray(envelope)) {
        const rec = envelope as Record<string, unknown>;
        rec.format ??= "intehrgrator-suggestions";
        rec.target ??= {
          targetId: this.templateId,
          format: this.target?.format ?? this.model.targetFormat ?? "openehr-template",
        };
      }
      schemaIssues = validateSuggestionEnvelope(envelope);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      schemaIssues = [{ path: "$", message }];
    }
    try {
      const payload = parseSuggestionsPayload(text, {
        fallbackTarget: {
          targetId: this.templateId,
          format: this.target?.format ?? this.model.targetFormat ?? "openehr-template",
        },
      });
      const valueSlots = collectValueSlots(this.skeleton);
      const known = new Set(collectAllSlotIds(this.skeleton));
      const slotMeta = new Map(
        valueSlots.map((s) => [s.slotId, {
          rmType: s.rmType,
          returnType: returnTypeForTarget(s.rmType),
          label: s.label,
          mandatory: s.mandatory,
        }]),
      );
      const { model, report } = importSuggestions(this.model, payload, known, slotMeta);
      report.schemaIssues = schemaIssues;
      this.model = model;
      this.refreshDerived();
      const schemaNote = schemaIssues.length ? `, ${schemaIssues.length} schema` : "";
      this.statusMessage =
        `Import: ${report.applied} applied, ${report.loopsAccepted} loops, ${report.skipped} skipped, ${report.errors.length} errors${schemaNote}`;
      this.markDirty();
      return report;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.statusMessage = `Import failed: ${message}`;
      this.notifyChange();
      return { ...empty, errors: [message], schemaIssues };
    }
  }

  /** The loaded target file as read (for `get_slot`'s raw constraint). */
  /** Descriptions, ranges, value texts … from the target definition, per slot (#277). Cached per target + skeleton. */
  getSlotInfoIndex(): SlotInfoIndex {
    const skeleton = this.getAiSkeleton();
    const cache = this.slotInfoCache;
    const lang = this.getAiLanguages()[0];
    if (cache && cache.target === this.target && cache.skeleton === skeleton && cache.lang === lang) return cache.index;
    const index = slotInfoForTarget(this.target && lang ? { ...this.target, language: lang } : this.target, skeleton);
    this.slotInfoCache = { target: this.target, skeleton, lang, index };
    return index;
  }

  /** Stable AI chat prefix for the system message (#277 §6). */
  buildAiSystemPrefix(mode: "api" | "copy" = "api"): string {
    return stablePromptPrefix(mode, pinnedDocUrl("docs/AI_SUGGESTION_FORMAT.md"));
  }

  getAiAttachOriginalTarget(): boolean {
    return Boolean(this.settings.aiAttachOriginalTarget);
  }

  /** Copy & paste prompts attach the raw target file only when this is on (#277 §6). */
  setAiAttachOriginalTarget(on: boolean): void {
    if (Boolean(this.settings.aiAttachOriginalTarget) === on) return;
    this.settings = { ...this.settings, aiAttachOriginalTarget: on };
    this.notifyChange();
  }

  /** `## Models`: the target and source schema, identifiers copied from the files (#277 §7). */
  private describeAiModels(): ModelDescription[] {
    const models: ModelDescription[] = [];
    const target = this.getTargetSource();
    if (target) {
      models.push(describeModels({
        role: "target",
        format: target.format,
        filename: target.filename,
        content: target.content,
        skeleton: this.skeleton,
        targetId: this.templateId,
      }));
    }
    if (this.schemaTree && this.schemaContent) {
      models.push(describeModels({ role: "source", format: this.schemaFormat, filename: this.schemaFilename, content: this.schemaContent }));
    }
    return models;
  }

  getTargetSource(): { format: string; filename: string; content: string } | null {
    if (!this.target || !this.templateContent) return null;
    return { format: this.target.format, filename: this.templateFilename || this.target.filename, content: this.templateContent };
  }

  private collectAiArtifacts(): AiPromptArtifact[] {
    const artifacts: AiPromptArtifact[] = [];
    if (this.target && this.templateContent) {
      artifacts.push({
        role: "target",
        filename: this.templateFilename || this.target.filename,
        format: this.target.format,
        content: this.templateContent,
        originUrl: this.targetOriginUrl ?? this.target.fileset?.sourceUrl,
      });
      const fileset = this.target.fileset;
      if (fileset?.files?.length) {
        for (const file of fileset.files) {
          const base = file.path.split("/").pop() || file.path;
          if (base === this.templateFilename) continue;
          artifacts.push({
            role: "target-fileset",
            filename: file.path,
            format: "openehr-template",
            content: file.content,
            originUrl: fileset.sourceUrl,
          });
        }
      }
    }
    if (this.schemaTree && this.schemaContent) {
      artifacts.push({
        role: "source-schema",
        filename: this.schemaFilename,
        format: this.schemaFormat,
        content: this.schemaContent,
        originUrl: this.schemaOriginUrl ?? undefined,
      });
    }
    for (const ex of this.examples.list()) {
      artifacts.push({
        role: "example",
        filename: ex.filename,
        format: ex.format,
        content: ex.content,
        originUrl: this.exampleOriginUrls.get(ex.id),
      });
    }
    return artifacts;
  }

  setExportTarget(target: string): void {
    if (
      target !== "preview" &&
      !isConversionScriptLanguage(target) &&
      !isDesktopPluginLanguage(target)
    ) {
      return;
    }
    this.settings.exportTarget = target as OutputMode;
    this.examples.clearCache();
    this.outputValidations.clear();
    this.exampleTestResults.clear();
    this.refreshDerived();
    if (target === "xquery") {
      void ensureXQueryRuntime()
        .then(() => {
          if (this.settings.exportTarget !== "xquery") return;
          if (this.examples.hasExamples()) this.runAllTests();
          else this.runTestNow();
        })
        .catch((err) => {
          const detail = err instanceof Error ? err.message : String(err);
          this.testResult = {
            ok: false,
            output:
              `// XQuery runtime failed to load: ${detail}\n` +
              `// See docs/agents/xquery-engine.md for the BaseX server-side path.\n`,
            error: detail,
            warnings: [],
          };
          this.notifyChange();
        });
      return;
    }
    if (this.examples.hasExamples()) {
      // Every test-file tab gets a fresh mark, not only the active one.
      this.runAllTests();
    } else if (isConversionScriptLanguage(target) && target !== "typescript") {
      this.runTestNow();
    } else {
      this.notifyChange();
    }
  }

  setOpenEhrInstanceShape(shape: OpenEhrInstanceShape): void {
    if (this.settings.openEhrInstanceShape === shape) return;
    this.settings.openEhrInstanceShape = shape;
    this.refreshDerived();
    if (this.examples.hasExamples()) this.runAllTests();
    else this.notifyChange();
  }

  setOpenEhrJsonDeserializeMode(mode: OpenEhrJsonDeserializeMode): void {
    if (this.settings.openEhrJsonDeserializeMode === mode) return;
    this.settings.openEhrJsonDeserializeMode = mode;
    if (this.examples.hasExamples()) {
      this.runAllTests();
    } else {
      this.notifyChange();
    }
  }

  setOpenEhrFlatDialect(dialect: OpenEhrFlatDialect): void {
    if (this.settings.openEhrFlatDialect === dialect) return;
    this.settings.openEhrFlatDialect = dialect;
    // Rebuild OPT/OPT2-derived Web Templates so FLAT path roots follow the dialect.
    // A loaded Web Template JSON keeps its own tree.id until the author reloads an OPT.
    const content = this.target?.content?.trim() ?? "";
    const fromOpt = this.target?.format === "openehr-template" && content !== "" &&
      !content.startsWith("{");
    if (fromOpt && this.target) {
      const filename = this.templateFilename || this.target.filename;
      this.loadTargetContent(
        filename,
        this.target.content,
        this.target.format,
        "refresh",
        this.scaffoldMode,
      );
      return;
    }
    if (this.examples.hasExamples()) this.runAllTests();
    else this.notifyChange();
  }

  setHandlebarsTemplate(template: string): void {
    this.handlebarsTemplate = "";
    this.blocklyState = seedHandlebarsProductOnCanvas(
      this.getBlocklyState?.() ?? this.blocklyState,
      template,
    );
    this.blocklyReloadToken += 1;
    this.refreshDerived();
    this.markDirty();
    if (this.settings.autoplay) this.scheduleTestRun();
  }

  getOptionalAttachments(parentSlotId: string) {
    const node = findSkeletonNode(this.skeleton, parentSlotId);
    if (!node) return [];
    const present = new Set(
      node.children
        .map((c) => c.rmAttribute)
        .filter((a): a is string => Boolean(a)),
    );
    for (const extra of this.model.optionalRm) {
      if (extra.attachmentSlotId === parentSlotId) {
        present.add(extra.attributeName);
      }
    }
    return getValidAttachments(node.rmType, {
      presentAttributes: present,
      templateConstrained: present,
      prohibitedAttributes: new Set(
        (node.attributeConstraints ?? [])
          .filter((row) => row.prohibited)
          .map((row) => row.name),
      ),
    });
  }

  collectOptionalRmCatalog(): Array<{
    parentSlotId: string;
    attachments: Array<{ rmType: string; attributeName: string; label?: string }>;
  }> {
    return collectAllSlotIds(this.skeleton).map((parentSlotId) => ({
      parentSlotId,
      attachments: this.getOptionalAttachments(parentSlotId).slice(0, 12).map((row) => ({
        rmType: row.rmType,
        attributeName: row.attributeName,
        ...(row.label ? { label: row.label } : {}),
      })),
    })).filter((row) => row.attachments.length).slice(0, 24);
  }

  /** Attachments for a Blockly block — skeleton slot when present, otherwise RM type. */
  getOptionalAttachmentsFor(
    rmType: string,
    slotId: string,
    presentFromBlock: string[] = [],
  ) {
    if (slotId && findSkeletonNode(this.skeleton, slotId)) {
      return this.getOptionalAttachments(slotId);
    }
    return getValidAttachments(rmType, {
      presentAttributes: new Set(presentFromBlock),
      templateConstrained: new Set(),
    });
  }

  addOptionalRm(parentSlotId: string, rmType: string, attributeName: string): void {
    this.model = {
      ...this.model,
      optionalRm: [
        ...this.model.optionalRm,
        { attachmentSlotId: parentSlotId, rmType, attributeName },
      ],
    };
    this.skeleton = applyOptionalRmToSkeleton(this.target?.skeleton ?? [], this.model.optionalRm);
    this.refreshDerived();
    this.markDirty();
  }

  removeOptionalRm(parentSlotId: string, attributeName: string): void {
    this.model = {
      ...this.model,
      optionalRm: this.model.optionalRm.filter((row) =>
        !(row.attachmentSlotId === parentSlotId && row.attributeName === attributeName)
      ),
    };
    this.skeleton = applyOptionalRmToSkeleton(this.target?.skeleton ?? [], this.model.optionalRm);
    this.refreshDerived();
    this.markDirty();
  }

  /**
   * The host saves the project itself (VS Code file projects): stop autosave and
   * show the host's unsaved state. Web, desktop and headless hosts never call this.
   */
  useHostSaveState(dirty = false): void {
    if (this.autosaveTimer !== null) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.hostSaveState = { dirty };
    this.notifyChange();
  }

  /** Unsaved state reported by a host that owns saving. */
  setHostDirty(dirty: boolean): void {
    if (!this.hostSaveState || this.hostSaveState.dirty === dirty) return;
    this.hostSaveState = { dirty };
    this.notifyChange();
  }

  usesHostSaveState(): boolean {
    return this.hostSaveState !== null;
  }

  getSaveStatus(): { dirty: boolean; label: string } {
    if (this.hostSaveState) {
      return this.hostSaveState.dirty
        ? { dirty: true, label: "unsaved changes" }
        : { dirty: false, label: "" };
    }
    if (this.dirty) return { dirty: true, label: "unsaved changes" };
    if (this.lastAutosaveAt) {
      return { dirty: false, label: `autosaved at ${formatSaveTime(this.lastAutosaveAt)}` };
    }
    return { dirty: false, label: "" };
  }

  /**
   * Web Template / OPT source trees are rebuilt from the stored document so
   * RM disclosure (#86) follows the template, including bundles saved before it.
   */
  private sourceTreeFromBundle(bundle: ProjectBundle): SchemaTreeNode | null {
    const stored = bundle.sourceSchema;
    if (!stored?.tree?.[0]) return null;
    const format = stored.format ?? detectSourceFormat(stored.filename, stored.content);
    if (
      stored.content &&
      (format === "openehr-web-template" || format === "openehr-operational-template")
    ) {
      try {
        return getSourceFormatHandler(format).loadSchema(
          stored.content,
          stored.filename.replace(/\.[^.]+$/, "") || "root",
        );
      } catch {
        return stored.tree[0];
      }
    }
    return stored.tree[0];
  }

  private buildExampleTree(): SchemaTreeNode | null {
    const active = this.examples.getActive();
    if (!active) return null;
    const cached = this.exampleTreeCache;
    if (
      cached && cached.content === active.content && cached.format === active.format &&
      cached.filename === active.filename
    ) {
      return cached.tree;
    }
    const rootName = active.filename.replace(/\.[^.]+$/, "");
    let tree: SchemaTreeNode | null;
    try {
      tree = getSourceFormatHandler(active.format).loadInstance(active.content, rootName);
    } catch {
      // A file-backed Example Instance can be invalid while being edited.
      // Test Run and source validation report its error; keep the Mapping Editor usable.
      tree = null;
    }
    this.exampleTreeCache = { content: active.content, format: active.format, filename: active.filename, tree };
    return tree;
  }

  /**
   * Validation is pure in (content, format, schema), and `getState` runs on
   * every render, so cache it per schema tree instead of re-walking each
   * Example Instance on every notify.
   */
  private validateExampleCached(content: string, format: SourceFormatId): InstanceValidationIssue[] {
    const tree = this.schemaTree;
    if (!tree) return [];
    let bySchema = this.exampleValidationCache.get(tree);
    if (!bySchema) {
      bySchema = new Map();
      this.exampleValidationCache.set(tree, bySchema);
    }
    const key = `${this.schemaContent.length}:${format}\u0000${content}`;
    let issues = bySchema.get(key);
    if (!issues) {
      issues = validateInstanceAgainstSchema(content, format, tree, this.schemaContent);
      if (bySchema.size > 64) bySchema.clear();
      bySchema.set(key, issues);
    }
    return issues;
  }

  private buildExampleValidations(): Record<string, InstanceValidationIssue[]> {
    if (!this.schemaTree) return {};
    const out: Record<string, InstanceValidationIssue[]> = {};
    for (const example of this.examples.list()) {
      out[example.id] = this.validateExampleCached(example.content, example.format);
    }
    return out;
  }

  private buildActiveExampleValidation(): InstanceValidationIssue[] {
    const active = this.examples.getActive();
    if (!active || !this.schemaTree) return [];
    return this.validateExampleCached(active.content, active.format);
  }

  private exampleLoadStatus(filename: string): string {
    const issues = this.buildActiveExampleValidation();
    if (!issues.length) return `Added example ${filename}`;
    const n = issues.length;
    return `Added example ${filename} with ${n} schema mismatch${n === 1 ? "" : "es"}`;
  }

  private examplesLoadStatus(count: number): string {
    const mismatchCount = Object.values(this.buildExampleValidations())
      .reduce((sum, issues) => sum + issues.length, 0);
    if (!mismatchCount) return `Added ${count} examples`;
    return `Added ${count} examples with ${mismatchCount} schema mismatch${
      mismatchCount === 1 ? "" : "es"
    }`;
  }

  private tryApplySchemaFile(
    filename: string,
    content: string,
    refresh = false,
  ): RefreshDiffReport | null {
    try {
      return this.applySchemaFile(filename, content, refresh);
    } catch (err) {
      this.schemaTree = null;
      const detail = err instanceof Error ? err.message : String(err);
      this.setSchemaError(`Could not load ${filename}: ${detail}`);
      return null;
    }
  }

  private setSchemaError(message: string): void {
    this.schemaError = message;
    this.statusMessage = message;
    console.error(message);
    this.notifyChange();
  }

  private applySchemaFile(
    filename: string,
    content: string,
    refresh = false,
  ): RefreshDiffReport | null {
    const previousTree = this.schemaTree;
    const previousFilename = this.schemaFilename;
    const previousContent = this.schemaContent;
    this.schemaError = null;
    this.schemaFilename = filename;
    this.schemaContent = content;
    this.schemaOriginUrl = null;
    const format = detectSourceFormat(filename, content);
    this.schemaFormat = format;
    this.schemaTree = getSourceFormatHandler(format).loadSchema(
      content,
      filename.replace(/\.[^.]+$/, ""),
    );
    this.relocalizeSource();
    // A new source can change `target.lang.1` (#279).
    this.followTargetLang1();
    if (refresh) {
      const mappedPaths = mappedSourcePathsFromExpressions(
        this.model.slots.map((slot) => slot.expression ?? ""),
      );
      const report = diffSourceRefresh({
        previousTree,
        nextTree: this.schemaTree,
        mappedPaths,
        previousFilename,
        nextFilename: filename,
        previousContent,
        nextContent: content,
      });
      this.lastRefreshReport = report;
      this.statusMessage = formatRefreshReport(report);
      this.markDirty();
      return report;
    }
    this.statusMessage = `Loaded schema ${filename}`;
    this.markDirty();
    return null;
  }

  private applyExampleFile(filename: string, content: string): string {
    const enableAutoplay = !this.examples.hasExamples();
    const format = detectSourceFormat(filename, content);
    const id = crypto.randomUUID();
    this.examples.addExample({ id, filename, format, content });
    if (enableAutoplay) {
      this.settings.autoplay = true;
    }
    return id;
  }

  /**
   * Keep `target.webTemplateJson` ids in the id language chosen on the
   * COMPOSITION root block (#289). The canvas is the source of truth, so
   * Blockly undo also undoes the choice.
   */
  private applyTargetIdLanguage(): void {
    const target = this.target;
    if (!target?.webTemplateJson || target.format !== "openehr-template") return;
    const choices = idLanguageChoices(target);
    const want = normalizeIdLanguage(
      idLanguageFromBlocklyState(this.getBlocklyState?.() ?? this.blocklyState),
      choices[0],
    );
    if (want === (target.idLanguage ?? PRIMARY_ID_LANGUAGE)) return;
    if (want !== PRIMARY_ID_LANGUAGE && !choices.includes(want)) return;
    const webTemplateJson = webTemplateWithIdLanguage(
      target,
      want,
      this.settings.openEhrFlatDialect,
    );
    if (!webTemplateJson) return;
    this.target = {
      ...target,
      webTemplateJson,
      idLanguage: want === PRIMARY_ID_LANGUAGE ? undefined : want,
    };
    this.outputValidations.clear();
  }

  private queuePluginScript(language: string): void {
    const request = ++this.pluginGen;
    const info = desktopPluginLanguage(language);
    this.generatedCode =
      `// Loading ${info?.label ?? language}…\n`;
    const gen = this.host.generateConversionScript;
    if (!gen) {
      this.generatedCode =
        `// ${info?.label ?? language} is a desktop conversion-script plugin.\n` +
        "// Open the project in the intEHRgrator desktop app with --language-plugin.\n";
      return;
    }
    const model = this.model;
    const options = {
      handlebarsTemplate: this.handlebarsTemplate,
      blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
      skeleton: this.skeleton,
      instanceShape: this.model.instanceEncodings?.length
        ? instanceShapeForEncoding(preferredInstanceEncoding(this.model))
        : this.settings.openEhrInstanceShape,
      webTemplateJson: this.target?.webTemplateJson,
    };
    void gen.call(this.host, language, { model, options }).then((generated) => {
      if (request !== this.pluginGen) return;
      if (this.settings.exportTarget !== language) return;
      this.generatedCode = generated.code;
      this.notifyChange();
    }).catch((err) => {
      if (request !== this.pluginGen) return;
      const detail = err instanceof Error ? err.message : String(err);
      this.generatedCode = `// ${info?.label ?? language} failed: ${detail}\n`;
      this.notifyChange();
    });
  }

  private refreshDerived(): void {
    this.generationError = null;
    this.applyTargetIdLanguage();
    // Spec view is widgets over the pretty Blockly JSON document.
    this.specText = formatBlocklyState(this.getBlocklyState?.() ?? this.blocklyState);
    const mode = this.settings.exportTarget;
    if (isDesktopPluginLanguage(mode)) {
      this.queuePluginScript(mode);
      return;
    }
    if (!isConversionScriptLanguage(mode)) {
      this.generatedCode = MAPPING_PREVIEW_SCRIPT_PLACEHOLDER;
      return;
    }
    try {
      this.generatedCode = mode === "go-template" || this.model.templateId || this.blocklyState
        ? generate(this.model, mode, {
          handlebarsTemplate: this.handlebarsTemplate,
          blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
          skeleton: this.skeleton,
          instanceShape: this.model.instanceEncodings?.length
            ? instanceShapeForEncoding(preferredInstanceEncoding(this.model))
            : this.settings.openEhrInstanceShape,
          webTemplateJson: this.target?.webTemplateJson,
        })
        : "";
    } catch (err) {
      // A construct the language cannot express (e.g. Go templates and a
      // statement-bodied Function) must show as an error, not escape a timer
      // and leave a stale script on screen.
      const detail = err instanceof Error ? err.message : String(err);
      this.generationError = detail;
      this.generatedCode = `// Conversion script generation failed: ${detail}\n`;
    }
  }

  private schedulePostLoadOutput(): void {
    if (this.postLoadTimer !== null) clearTimeout(this.postLoadTimer);
    this.postLoadTimer = setTimeout(() => {
      this.postLoadTimer = null;
      this.refreshDerived();
      if (this.examples.hasExamples()) this.runAllTests();
      else this.notifyChange();
    }, POST_LOAD_OUTPUT_MS) as unknown as number;
  }

  private scheduleAutosave(): void {
    if (this.hostSaveState) return;
    if (this.autosaveTimer !== null) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      void this.performAutosave();
    }, this.autosaveDebounceMs) as unknown as number;
  }

  /** Flush a pending autosave immediately — used by tests and page-unload hooks. */
  async flushAutosave(): Promise<void> {
    if (this.autosaveTimer !== null) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    await this.performAutosave();
  }

  private async performAutosave(): Promise<void> {
    if (!this.dirty || this.hostSaveState) return;
    try {
      const bundle = this.toBundle();
      await this.host.saveAutosave(bundle);
      this.clearDirtyAfterSave();
      this.notifyChange();
    } catch (err) {
      this.statusMessage = `Autosave failed: ${err instanceof Error ? err.message : String(err)}`;
      this.notifyChange();
    }
  }

  private clearDirtyAfterSave(): void {
    this.dirty = false;
    this.lastAutosaveAt = new Date().toISOString();
  }

  private resetWorkspaceState(): void {
    this.workspaceGeneration += 1;
    this.exampleSetExamplesLoading = null;
    this.projectId = crypto.randomUUID();
    this.templateFilename = "";
    this.templateContent = "";
    this.templateId = "";
    this.skeleton = [];
    this.schemaTree = null;
    this.schemaFilename = "";
    this.schemaContent = "";
    this.schemaFormat = "json";
    this.schemaError = null;
    this.schemaOriginUrl = null;
    this.targetOriginUrl = null;
    this.exampleOriginUrls = new Map();
    this.target = null;
    this.model = createEmptyModel("");
    this.settings = { ...DEFAULT_SETTINGS, autoplay: this.settings.autoplay };
    this.examples = new ExampleInstanceManager();
    this.specText = "";
    this.handlebarsTemplate = "";
    this.sheets = [];
    this.questions = [];
    this.viewState = null;
    this.generatedCode = "";
    this.testResult = null;
    this.outputValidations.clear();
    this.exampleTestResults.clear();
    this.listeningSlotId = null;
    this.listeningSourceBlockId = null;
    this.treeHighlight = { syncPath: null, origin: null };
    this.blocklyState = null;
    this.blocklyReloadToken += 1;
    this.pendingDefaultsMap = null;
    this.dirty = false;
    this.lastAutosaveAt = null;
    if (this.autosaveTimer !== null) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (this.postLoadTimer !== null) {
      clearTimeout(this.postLoadTimer);
      this.postLoadTimer = null;
    }
  }

  private autoRunGen = 0;
  private autoRunYieldTimer: number | null = null;

  setAutoRunScope(scope: "auto" | "active" | "all"): void {
    this.settings = { ...this.settings, autoRunScope: scope };
    this.notifyChange();
  }

  private countSkeletonLeaves(): number {
    let count = 0;
    const walk = (nodes: readonly SkeletonNode[]) => {
      for (const n of nodes) {
        if (!n.children.length) count++;
        else walk(n.children);
      }
    };
    walk(this.skeleton);
    return count;
  }

  /**
   * Auto-run evaluates the active example synchronously first so the UI stays
   * responsive; remaining examples stop when `autoRunScope === "active"` (or
   * `"auto"` on large >400-leaf templates), or yield one per macrotask.
   */
  runAutoTests(): void {
    const gen = ++this.autoRunGen;
    if (this.autoRunYieldTimer !== null) {
      clearTimeout(this.autoRunYieldTimer);
      this.autoRunYieldTimer = null;
    }
    const examples = this.examples.list();
    if (!examples.length) {
      this.runTestNow();
      return;
    }
    const active = this.examples.getActive();
    const first = active ?? examples[0]!;
    const firstResult = this.executeTestForExample(first);
    this.storeExampleTestResult(first.id, firstResult);
    this.testResult = firstResult;
    this.notifyChange();

    const scope = this.settings.autoRunScope ?? "auto";
    if (scope === "active") return;
    if (scope === "auto" && this.countSkeletonLeaves() > 400) return;

    const rest = examples.filter((ex) => ex.id !== first.id);
    if (!rest.length) return;
    let idx = 0;
    const step = () => {
      this.autoRunYieldTimer = null;
      if (gen !== this.autoRunGen) return;
      const ex = rest[idx++];
      if (!ex) {
        this.notifyChange();
        return;
      }
      const res = this.executeTestForExample(ex);
      this.storeExampleTestResult(ex.id, res);
      if (idx < rest.length) {
        this.autoRunYieldTimer = setTimeout(step, 0) as unknown as number;
      } else {
        this.notifyChange();
      }
    };
    this.autoRunYieldTimer = setTimeout(step, 0) as unknown as number;
  }

  private scheduleTestRun(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    // Auto-run needs a test file; without one there is nothing to mark.
    if (!this.examples.hasExamples()) {
      this.debounceTimer = null;
      return;
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.examples.hasExamples()) return;
      this.runAutoTests();
    }, 500) as unknown as number;
  }

  private executeTestForExample(
    example: { content: string; format: SourceFormatId },
  ): TestResult {
    const mode = this.settings.exportTarget;
    if (isDesktopPluginLanguage(mode)) {
      const label = desktopPluginLanguage(mode)?.label ?? mode;
      const message =
        `// ${label} generates a conversion script in the desktop app.\n` +
        "// Conversion Test Run for a plugin language stays on Mapping preview.\n";
      return { ok: false, output: message, error: message.trim(), warnings: [] };
    }
    if (this.generationError && isConversionScriptLanguage(mode)) {
      return { ok: false, output: this.generatedCode, error: this.generationError, warnings: [] };
    }
    if (isConversionScriptLanguage(mode) && mode !== "typescript" && mode !== "handlebars" && mode !== "go-template" && mode !== "xquery") {
      const message = unimplementedTestRunMessage(mode);
      return {
        ok: false,
        output: message,
        error: message.trim(),
        warnings: [],
      };
    }
    return runTest(this.model, example.content, example.format, {
      target: this.target,
      outputMode: mode,
      generatedCode: mode === "typescript" || mode === "xquery" || mode === "go-template"
        ? this.generatedCode
        : undefined,
      handlebarsTemplate: this.handlebarsTemplate,
      blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
      sheets: cloneSheets(this.sheets),
      openEhrJsonDeserializeMode: this.settings.openEhrJsonDeserializeMode,
      openEhrFlatDialect: this.settings.openEhrFlatDialect,
      instanceShape: this.model.instanceEncodings?.length
        ? instanceShapeForEncoding(preferredInstanceEncoding(this.model))
        : this.settings.openEhrInstanceShape,
    });
  }

  private storeExampleTestResult(id: string, result: TestResult): void {
    this.exampleTestResults.set(id, result);
    if (result.output !== undefined) {
      this.examples.setCachedResult(id, result.output);
    }
    if (result.outputValidation) {
      this.outputValidations.set(id, result.outputValidation);
    }
  }

  /** Per-file language settings of the target (#289): lang.1 (primary) first. */
  private targetLanguageSettings(target: TargetDefinition): FileLanguageSettings {
    const primary = targetOriginalLanguage(target);
    const langs = targetLanguagesOf(target);
    const languages = primary ? [primary, ...langs.filter((l) => l !== primary)] : langs;
    const label = this.settings.display?.targetLabelLang;
    return {
      languages,
      idLanguage: target.idLanguage ?? PRIMARY_ID_LANGUAGE,
      ...(label ? { labelLanguage: label } : {}),
    };
  }

  private sourceLanguageSettings(): FileLanguageSettings {
    const label = this.settings.display?.sourceLabelLang;
    return {
      languages: this.getSourceLanguages(),
      ...(label ? { labelLanguage: label } : {}),
    };
  }

  /** Per-file language settings (#289) win over the project-wide ones they replace. */
  private restoreFileLanguageSettings(bundle: ProjectBundle): void {
    const target = bundle.target?.languageSettings;
    const source = bundle.sourceSchema?.languageSettings;
    const display = { ...this.settings.display };
    if (target?.labelLanguage) display.targetLabelLang = target.labelLanguage;
    if (source?.labelLanguage) display.sourceLabelLang = source.labelLanguage;
    this.settings = { ...this.settings, display };
    // Auto-detected source languages stay automatic; a stored order that differs is restored.
    if (
      source?.languages?.length && !bundle.settings?.sourceLanguages?.length &&
      source.languages.join() !== this.detectedSourceLanguages().join()
    ) {
      this.settings = { ...this.settings, sourceLanguages: [...source.languages] };
    }
    if (this.target && target?.languages?.length) {
      const known = new Set(this.target.languages ?? target.languages);
      this.target = { ...this.target, languages: target.languages.filter((l) => known.has(l)) };
    }
  }

  private toBundle(): ProjectBundle {
    const now = new Date().toISOString();
    return {
      version: BUNDLE_VERSION,
      projectId: this.projectId,
      appVersion: APP_VERSION,
      createdAt: now,
      updatedAt: now,
      target: this.target
        ? {
          format: this.target.format,
          filename: this.target.filename,
          targetId: this.target.targetId,
          content: this.target.content,
          skeleton: this.target.skeleton,
          fileset: this.target.fileset,
          webTemplateJson: this.target.webTemplateJson,
          language: this.target.language,
          languages: this.target.languages,
          ...(this.target.idLanguage ? { idLanguage: this.target.idLanguage } : {}),
          languageSettings: this.targetLanguageSettings(this.target),
        }
        : null,
      sourceSchema: this.schemaTree
        ? {
          filename: this.schemaFilename,
          format: this.schemaFormat,
          content: this.schemaContent,
          tree: [this.schemaTree],
          languageSettings: this.sourceLanguageSettings(),
        }
        : null,
      examples: this.examples.list(),
      activeExampleId: this.examples.getActive()?.id ?? null,
      mapping: {
        blocklyState: this.getBlocklyState?.() ?? this.blocklyState,
        model: this.model,
        handlebarsTemplate: this.handlebarsTemplate,
        sheets: cloneSheets(this.sheets),
      },
      ...(this.questions.length ? { questions: structuredClone(this.questions) } : {}),
      ...(this.viewState ? { ui: structuredClone(this.viewState) } : {}),
      settings: pruneHintSettings(this.skeleton, this.model, this.settings),
      urlHistory: this.captureUrlHistory(),
    };
  }

  /** Update persisted per-project UI view state without forcing a full re-render. */
  setProjectViewState(partial: Partial<ProjectViewState>): void {
    this.viewState = { ...(this.viewState ?? {}), ...partial };
  }

  private loadBundle(
    bundle: ProjectBundle,
    options?: { preserveRuntimeSettings?: boolean },
  ): void {
    this.projectId = bundle.projectId;
    const autoplay = this.settings.autoplay;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...bundle.settings,
      // Auto-run is a user/session preference, not part of the project.
      autoplay,
      // #246: no "Validate as" picker — older bundles that stored another preset
      // normalize to the current default (canonical-strict).
      openEhrJsonDeserializeMode: DEFAULT_SETTINGS.openEhrJsonDeserializeMode,
      ...(options?.preserveRuntimeSettings
        ? {}
        : {
          exportTarget: "preview" as const,
          openEhrInstanceShape: DEFAULT_SETTINGS.openEhrInstanceShape,
        }),
    };
    this.model = { ...bundle.mapping.model };
    this.blocklyState = migrateForEachSourceState(bundle.mapping.blocklyState);
    this.handlebarsTemplate = "";
    this.sheets = normalizeSheets(bundle.mapping.sheets ?? []);
    this.questions = Array.isArray(bundle.questions) ? structuredClone(bundle.questions) : [];
    this.viewState = bundle.ui ? structuredClone(bundle.ui) : null;
    this.templateFilename = "";
    this.templateContent = "";
    this.templateId = "";
    this.skeleton = [];
    this.target = null;
    this.schemaTree = null;
    this.schemaFilename = "";
    this.schemaContent = "";
    this.schemaFormat = "json";
    this.schemaError = null;
    const storedTarget = bundle.target;
    if (storedTarget) {
      this.target = storedTarget;
      this.templateFilename = storedTarget.filename;
      this.templateContent = storedTarget.content;
      this.templateId = storedTarget.targetId;
      this.skeleton = applyOptionalRmToSkeleton(storedTarget.skeleton, this.model.optionalRm);
      this.model.targetFormat = storedTarget.format;
    }
    if (bundle.sourceSchema?.tree?.[0]) {
      this.schemaFilename = bundle.sourceSchema.filename;
      this.schemaContent = bundle.sourceSchema.content;
      this.schemaFormat = bundle.sourceSchema.format ??
        detectSourceFormat(bundle.sourceSchema.filename, bundle.sourceSchema.content);
      this.schemaTree = this.sourceTreeFromBundle(bundle) ?? bundle.sourceSchema.tree[0];
    }
    for (const ex of bundle.examples) this.examples.addExample(ex);
    this.restoreFileLanguageSettings(bundle);
    // Display languages (#279): older bundles kept the target's shown language in `modelLanguage`.
    if (!this.settings.display?.targetLabelLang && bundle.settings?.modelLanguage && !bundle.settings.display) {
      this.settings = { ...this.settings, display: { ...this.settings.display, targetLabelLang: bundle.settings.modelLanguage } };
    }
    if (storedTarget) {
      const preferred = this.wantedTargetLanguage(storedTarget);
      if (preferred && preferred !== storedTarget.language) {
        try {
          const reloaded = reloadTargetLanguage(storedTarget, preferred);
          this.target = reloaded;
          this.skeleton = applyOptionalRmToSkeleton(reloaded.skeleton, this.model.optionalRm);
          this.syncSlotLabelsFromSkeleton();
          this.settings = { ...this.settings, modelLanguage: reloaded.language };
        } catch {
          // Keep persisted skeleton when regenerate fails.
        }
      }
    }
    this.relocalizeSource();
    if (bundle.activeExampleId) this.examples.setActive(bundle.activeExampleId);
    if (this.urlStorage) restoreUrlHistory(bundle.urlHistory, this.urlStorage);
    this.outputValidations.clear();
    this.exampleTestResults.clear();
    this.refreshDerived();
    this.schedulePostLoadOutput();
  }

  private captureUrlHistory() {
    return this.urlStorage
      ? snapshotUrlHistory(this.urlStorage)
      : { schema: [] as string[], example: [] as string[], target: [] as string[] };
  }

  private rememberLoadUrl(kind: UrlHistoryKind, url: string): void {
    if (this.urlStorage) rememberUrl(kind, url, this.urlStorage);
  }

  private async loadGitHubModel(url: string): Promise<GitHubClinicalModelLoadResult> {
    return await loadGitHubClinicalModel(url, {
      fetch: this.githubFetch,
      language: this.settings.display?.targetLabelLang,
      onProgress: (event) => {
        if (event.phase === "complete") return;
        this.setTaskStep(event.phase, "running", event.message);
        this.notifyChange();
      },
    });
  }

  private applyGitHubTarget(loaded: GitHubClinicalModelLoadResult): void {
    this.target = {
      format: "openehr-template",
      filename: loaded.filename,
      targetId: loaded.templateId,
      content: loaded.optXml,
      skeleton: loaded.skeleton,
      fileset: loaded.fileset,
      webTemplateJson: loaded.webTemplateJson,
      language: loaded.language,
      languages: loaded.languages,
    };
    this.target = this.inDisplayLanguage(this.target);
    loaded = { ...loaded, skeleton: this.target.skeleton, language: this.target.language ?? loaded.language, languages: this.target.languages ?? loaded.languages };
    this.templateFilename = loaded.filename;
    this.templateContent = loaded.optXml;
    this.templateId = loaded.templateId;
    this.skeleton = loaded.skeleton;
    this.model = createEmptyModel(this.templateId);
    this.model.targetFormat = "openehr-template";
    if (loaded.language) {
      this.settings = { ...this.settings, modelLanguage: loaded.language };
    }
    this.blocklyState = null;
    this.blocklyReloadToken += 1;
    this.refreshDerived();
    const extra = loaded.warnings.length ? ` (${loaded.warnings.length} warnings)` : "";
    this.statusMessage =
      `Loaded GitHub template ${loaded.templateId} (${loaded.fetched} files)${extra}`;
    this.markDirty();
  }

  private applyGitHubSchema(loaded: GitHubClinicalModelLoadResult): void {
    const schemaName = loaded.filename.replace(/\.opt$/i, ".wt.json");
    this.applySchemaFile(schemaName, loaded.webTemplateJson);
    const extra = loaded.warnings.length ? ` (${loaded.warnings.length} warnings)` : "";
    this.statusMessage =
      `Loaded GitHub schema ${loaded.templateId} (${loaded.fetched} files)${extra}`;
  }
}

function findSkeletonNode(nodes: SkeletonNode[], slotId: string): SkeletonNode | null {
  for (const n of nodes) {
    if (n.slotId === slotId) return n;
    const child = findSkeletonNode(n.children, slotId);
    if (child) return child;
  }
  return null;
}

function collectAllSlotIds(nodes: SkeletonNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    out.push(n.slotId);
    out.push(...collectAllSlotIds(n.children));
  }
  return out;
}

function returnTypeForTarget(type: string): string {
  if (type.startsWith("DV_") || type === "CODE_PHRASE") return returnTypeForDv(type);
  if (["number", "integer", "decimal", "float", "double"].includes(type.toLowerCase())) {
    return "number";
  }
  if (type.toLowerCase() === "boolean") return "boolean";
  return "string";
}

function formatBlocklyState(state: unknown): string {
  return state == null ? "" : JSON.stringify(state, null, 2);
}

function safeFilename(value: string): string {
  return (value || "mapping").replace(/[^A-Za-z0-9._-]+/g, "-");
}
