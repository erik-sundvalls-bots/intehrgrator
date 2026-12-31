import * as Blockly from "blockly/core";
import type { SchemaTreeNode } from "../src/types/mod.ts";
import type { SchemalessExampleKind } from "../src/core/output/canvas_example_seed.ts";
import { createHostAdapter } from "../src/host/create_host.ts";
import { VsCodeWebviewHostAdapter } from "../src/host/vscode_webview_adapter.ts";
import { connectFileProjectEditor } from "../src/workbench/file_project_editor.ts";
import { WorkbenchController } from "../src/workbench/controller.ts";
import { setIdLanguageChangeGuard, setIdLanguageChoices } from "../src/blockly/field_id_language.ts";
import { ID_LANGUAGE_FIELD, PRIMARY_ID_LANGUAGE } from "../src/core/target/id_language.ts";
import { mappedSourcePathsFromExpressions } from "../src/core/target/refresh_diff.ts";
import { TASK_PROGRESS_OVERLAY_ID, taskProgressInnerHtml } from "../src/workbench/task_progress.ts";
import { ensureGoTemplateWasm } from "../src/core/output/go_template_runtime.ts";
import {
  renderSchemaTree,
  renderInstanceTree,
  applyTreeHighlights,
  bindTreeKeyboardNavigation,
  parseSourceDragPayload,
  getActiveSourceDrag,
} from "../src/workbench/tree_views.ts";
import {
  findSkeletonNodeIn,
  findParentSkeletonNode,
  getActiveTargetDrag,
  parseTargetDragPayload,
  renderTargetSchemaTree,
  targetSchemaTreeFromSkeleton,
  type TargetSlotStatus,
} from "../src/workbench/target_schema_tree.ts";
import {
  collectNavigableSlots,
  formatMiddleEllipsis,
  resolveValidationPathToSlotId,
  stepNavigableSlot,
  type SlotNavigationFilter,
} from "../src/workbench/slot_navigation.ts";
import {
  createCommandPalette,
  type CommandPaletteController,
  type CommandPaletteItem,
} from "../src/ui/command_palette.ts";
import {
  mountSlotInspector,
  type SlotInspectorController,
  type SlotInspectorData,
} from "../src/ui/slot_inspector.ts";
import {
  mountQuestionsPanel,
  type QuestionsPanelController,
} from "../src/ui/questions_panel.ts";
import { computeAiReviewSummary } from "../src/core/ai/review_summary.ts";
import { countOpenQuestions, normalizeAiGuessworkLevel } from "../src/core/ai/questions.ts";
import { scoreLexicalCandidates } from "../src/treemap/lexical_match.ts";
import type { TreeHighlightState } from "../src/workbench/tree_views.ts";
import type { BlockSvg } from "blockly/core";
import { canonicalSyncPath } from "../src/core/source/schema_loader.ts";
import { getSourceFormatHandler } from "../src/core/source/mod.ts";
import {
  insertHandlebarsPathAtSelection,
  isHandlebarsInsertTarget,
} from "../src/workbench/handlebars_click_to_map.ts";
import {
  createReadonlyEditor,
  detectEditorLanguage,
  type EditorLanguage,
  languageForExportTarget,
  scrollEditorToLine,
  setEditorDoc,
} from "../src/workbench/codemirror_setup.ts";
import { formatOutputValidationMessage } from "../src/core/output/template_validation.ts";
import {
  renderTestOutputAsZipehr,
  ZIP_DEFAULT_VARIANT,
  ZIP_QUIET_CSS,
  type ZipehrStylesheetChoice,
  type ZipehrTestRunRender,
} from "../src/core/output/zipehr_test_run.ts";
import type { ZipehrVariant } from "ehrtslib/serialization/zipehr/mod.ts";
import {
  createMappingSpecEditor,
  mappingSpecDocumentText,
  setMappingSpecFromBlockly,
  scrollMappingSpecToBlock,
  specAnchorForBlocks,
  blocklyJsonDocument,
  blocklyJsonDocumentForRoot,
  deleteMarkedSpecBlocks,
  pruneCheckedBlockIds,
  specRowBlockIdsEligibleForBulkMark,
  type SpecChrome,
} from "../src/workbench/mapping_spec/mod.ts";
import {
  initBlocklyGenerators,
  loadSkeletonIntoWorkspace,
  placeSkeletonSubtreeOnWorkspace,
  lockWorkspaceRootsExpanded,
  applyModelExpressions,
  applyModelLoops,
  attachOptionalRmChild,
  attachOptionalSchemaChild,
  highlightListeningSlot,
  slotIdFromBlock,
  listeningTargetFromBlock,
  owningValueSlotId,
  blockConstraintMessages,
  createModestTheme,
  buildDemoToolbox,
  setOptionalRmMutatorChangeHandler,
  setSchemaFieldsMutatorChangeHandler,
  findSkeletonNode,
  skeletonToolboxSignature,
  registerSchemaBlocksFromSkeleton,
  openBlockMutator,
  composeOptionalRmExtras,
  workspaceToModelJson,
  migrateForEachSourceState,
  placeSourceQueryBlock,
  sourceReturnTypeFromSchemaType,
  applyEventRmType,
  applyItemStructureRmType,
  isEventFamilyType,
  isItemStructureFamilyType,
  workspacePositionFromClient,
  registerCompactThrasosRenderer,
  openWorkspaceSnapshotWindow,
  relabelBlocklyJsonFromSkeleton,
  relabelWorkspaceFromSkeleton,
  ensureDefaultsBlock,
  findDefaultsBlock,
  ensureConversionStartOnScaffold,
  enforceConversionStartUniqueness,
  CONVERSION_START_TYPE,
  hydrateDefaultsMapArgument,
  hydrateDefaultsMapInCanvasJson,
  separateContextMapFromProductTree,
  serializeDefaultsMapArgument,
  applyDefaultContextMap,
  setDefaultsMapPickHandler,
  setDefaultsMapInfoHandler,
  setDefaultsMapHardcodeHandler,
  setDefaultContextMapApplyHandler,
  appendContextMapEntry,
  scaffoldTargetFieldAtClientPoint,
  defaultContextMapAtClientPoint,
  contextMapValueInputAtClientPoint,
  hardcodeDefaultsMapKey,
  listDefaultsMapEntries,
  setSheetFocusHandler,
  setDecisionTableFocusHandler,
  setDecisionTableInfoHandler,
  setWorkspaceSheetsProvider,
  installDecisionTableSync,
  registerGridFlyoutButtons,
  setGridCreateHandler,
  installExtractToFunctionOnWorkspace,
  installFunctionLibraryMenus,
} from "../src/blockly/mod.ts";
import { renderHintBadges } from "../src/blockly/hint_badges.ts";
import { applyValueSetHint, type ApplyValueSetHintRequest } from "../src/blockly/hint_actions.ts";
import { setValueSetHintNoteSlots } from "../src/blockly/block_constraints.ts";
import { collectValueSetHints, countActiveHints } from "../src/core/hints/value_set_hint.ts";
import { mountHintsPanel } from "../src/ui/hints_panel.ts";
import { installCollapseChildrenMenu } from "../src/blockly/collapse_children_menu.ts";
import {
  ADD_TO_AI_CHAT_MENU_ID,
  decorateBlockMenuShortcuts,
  installBlockMenuShortcuts,
  registerBlockContextMenuItem,
} from "../src/blockly/block_menu_shortcuts.ts";
import { installAiReviewMarkers, refreshAiReviewMarkers } from "../src/blockly/ai_review.ts";
import { installCodedTextMenu } from "../src/blockly/coded_text_menu.ts";
import { allowsCodedText } from "../src/core/openehr/coded_text.ts";
import { APP_VERSION } from "../src/core/persistence/mod.ts";
import {
  blockOwnClientRect,
  blockOwnWorkspaceSize,
  isSourceDropSlotBlock,
  isUsableSourceDropPoint,
  pointInRect,
} from "../src/blockly/source_drop.ts";
import { registerServiceWorker } from "./pwa.ts";
import { mountMappingSpecChrome, installSpecLayoutMenu } from "../src/ui/mapping_spec_chrome.ts";
import { attachWorkspaceMinimap } from "../src/blockly/minimap.ts";
import { installBlocklyFloatingOverlays } from "../src/blockly/floating_overlays.ts";
import { installToolboxSearchInputFix } from "../src/blockly/toolbox_search.ts";
import { installAnchoredMenu } from "../src/ui/anchored_menu.ts";
import { runWithoutBlocklyEvents, withBlocklyUndoGroup, replaceCanvasUndoable, CANVAS_SWAP_EVENT_TYPE, setAfterCanvasSwapRun } from "../src/blockly/blockly_events.ts";
import { refreshWorkspaceConstraints } from "../src/blockly/block_constraints.ts";
import {
  DOCUMENT_SWAP_EVENT_TYPE,
  fireDocumentSwap,
  workspaceCanRedo,
  workspaceCanUndo,
  type DocumentSnapshot,
} from "../src/workbench/document_undo.ts";
import { SHEET_CHANGE_EVENT_TYPE } from "../src/workbench/sheet_undo.ts";
import { mountFunctionLibraryDialog } from "../src/ui/function_library_dialog.ts";
import { mountSheetsPanel } from "../src/ui/sheets_panel.ts";
import { sheetsChrome } from "../src/ui/sheets_i18n.ts";
import {
  diffSlotsAgainstReference,
  installDialogLightDismissFallback,
} from "../src/ui/answer_compare.ts";
import {
  classifyScreenWidth,
  normalizeUiSize,
  shouldAutoFoldLowerPane,
  type ScreenClass,
} from "../src/ui/screen_class.ts";
import {
  optionalRmInputName,
  presentAttributeNames,
  rmAttributeInputName,
  rmTypeOfBlock,
  setTextShellTypeSwitchHandler,
  switchTextShellRmType,
} from "../src/blockly/blocks/rm_blocks.ts";
import { schemaOptionalInputName } from "../src/blockly/blocks/schema_mutator.ts";
import { slotRmTypeForAttr } from "../src/blockly/rm_type_emoji.ts";
import {
  changeLocaleAndReload,
  detectLocale,
  isStashedProjectBundle,
  loadBlocklyLocale,
  markLocaleReloadAutosave,
  msg,
  stashLocaleReloadProject,
  SUPPORTED_LOCALES,
  takeLoadOnceBlocks,
  takeLoadOnceProject,
  takeLocaleReloadAutosave,
  type IntehrLocale,
} from "../src/blockly/i18n/locale.ts";
import { AUTOSAVE_STORAGE_KEY } from "../src/core/persistence/mod.ts";
import type { ProjectBundle } from "../src/types/mod.ts";
import {
  applyChrome,
  chrome,
  formatMessage,
  localizeStatus,
  localizeTaskProgress,
} from "../src/ui/chrome_i18n.ts";
import { wireEditorActionToolbar } from "../src/ui/editor_action_toolbar.ts";
import { createPaneFind, installTreePaneFind, type PaneFind } from "../src/ui/pane_find.ts";
import { canvasFindAdapter, type CanvasWorkspaceLike } from "../src/blockly/canvas_find.ts";
import { BUILD_ID, BUILD_TIMESTAMP } from "./build_info.ts";
import { initSplitPanes } from "../src/ui/split_pane.ts";
import "../src/ui/shoelace.ts";
import {
  OUTPUT_SLIDE_STORAGE,
  SOURCE_SLIDE_STORAGE,
  isOutputTabId,
  readStoredFlag,
  readStoredOutputTab,
  writeStoredFlag,
  writeStoredOutputTab,
  type OutputTabId,
} from "../src/ui/slide_away.ts";
import { installInfoTips, openInfoTipAt } from "../src/ui/info_tip.ts";
import { installUrlLoadUi } from "../src/ui/url_load.ts";
import { type HistoryPanelHandle, type HistoryPanelRow, installHistoryPanel } from "../src/ui/history_panel.ts";
import {
  type AiAuthorMark,
  changedSlots,
  installAiAuthorMarkers,
  readAiAuthor,
  slotFingerprints,
  writeAiAuthor,
} from "../src/blockly/ai_author.ts";
import { leaseColor, leaseTargetBlock, renderLeaseMarkers } from "../src/blockly/lease_markers.ts";
import type { SlotLease } from "../src/agent/leases.ts";
import type { HumanWinsNotice } from "../src/agent/types.ts";
import { changedTargetIds } from "../src/agent/lease_guard.ts";
import {
  formatCountdown,
  type LeaseHit,
  leaseHits,
  leaseKey,
  pruneAcknowledged,
  remainingByHit,
} from "../src/web/lease_warning.ts";
import { slotExpressionBlocks } from "../src/blockly/mapping_ir.ts";
import {
  commitsSettled,
  commitUiChange,
  installAgentBridge,
  isAgentBridgeSynced,
  isDesktopEnvironment,
  type UiCommitOrigin,
} from "../src/web/agent_bridge.ts";
import { openAgentObserver, updateAgentObserverActivity } from "../src/web/agent_observer.ts";
import { isSemanticBlocklyEvent, summarizeBlocklyEvent } from "../src/workbench/semantic_events.ts";
import { installImportAiDialog } from "../src/ui/import_ai.ts";
import {
  type AiChatPanelHandle,
  type AiChatTurnRequest,
  type AiChatTurnResult,
  installAiChatPanel,
} from "../src/ui/ai_chat_panel.ts";
import type { ContextChip, ContextChipKind } from "../src/core/ai/chat_context.ts";
import { LocalAgentClient } from "../src/agent/client.ts";
import { aiChatActor, USER_ACTOR } from "../src/agent/actor.ts";
import { WorkbenchService } from "../src/workbench/service.ts";
import { listSlotsInspect } from "../src/agent/inspect.ts";
import { looksLikeSuggestionsPayload } from "../src/core/ai/mod.ts";
import {
  hasAiCredentials,
  isToolsUnsupportedError,
  loadAiCredentials,
  saveAiCredentials,
} from "../src/core/ai/credentials.ts";
import { AI_PROVIDER_PRESETS, applyAiProviderPreset, findAiProviderPreset } from "../src/core/ai/providers.ts";
import { fetchModelList, ModelListError, modelAfterProviderChange } from "../src/core/ai/models.ts";
import { loadAiChatLimits, saveAiChatLimits } from "../src/core/ai/token_usage.ts";
import {
  type AiProviderConfig,
  type AiProviderConfigs,
  clearAllProviderConfigs,
  loadProviderConfigs,
  providerOptionLabel,
  forgetProviderKey,
  upsertProviderConfig,
} from "../src/core/ai/provider_configs.ts";
import {
  mappingNoticeFor,
  runMappingAgentOnClient,
  runSuggestionsChatTurn,
  SUGGESTIONS_FALLBACK_INSTRUCTION,
} from "../src/core/ai/mapping_agent.ts";
import { pinnedDocUrl } from "../src/core/ai/pinned_links.ts";
import { DEFAULT_GITHUB_TEMPLATE_URL } from "../src/core/clinical_model/github_template.ts";
import { DEFAULT_GITHUB_EXAMPLES_URL } from "../src/core/source/github_examples.ts";
import {
  EHRTSLIB_EXAMPLE_SETS_CATALOG_URL,
  type ExampleSet,
  type ExampleSetCatalog,
} from "../src/core/example_sets/mod.ts";
import { formatSaveTime } from "../src/core/persistence/mod.ts";
import { collectValueSlots, filterSkeletonMandatoryOnly, findSkeletonTrail } from "../src/core/skeleton/generate_skeleton.ts";
import {
  type BlocklyWorkspaceJson,
  computeAdaptiveSliceTarget,
  type DocumentIndex,
  extractSlice,
  graftSlice,
  indexDocument,
  SLICE_NODE_THRESHOLD,
  type SliceHandle,
  TREEMAP_AUTO_THRESHOLD,
} from "../src/core/slice_engine.ts";
import {
  buildBreadcrumbTrail,
  buildTreemapHierarchy,
  collectTreemapSearchHits,
  computeTreeDepth,
  createTreemapContextMenu,
  createTreemapInlinePopover,
  createTreemapRenderer,
  type InlinePopoverController,
  type SourceFieldOption,
  type TreemapContextMenuController,
  type TreemapContextMenuItem,
  type TreemapDatum,
  type TreemapOuterLayout,
  type TreemapRenderer,
  type TreemapSearchHit,
  type TreemapSearchSort,
  type TreemapStatusFilter,
} from "../src/treemap/mod.ts";
import {
  acceptAiSuggestion,
  clearMapping,
  deleteBlockInJson,
  duplicateBlockInJson,
  rejectAiSuggestion,
  setFieldInBlocklyJson,
  setSourceBinding,
  switchTextSlotRmTypeInJson,
} from "../src/core/json_patch_helpers.ts";
import {
  canonicalizeSourceFields,
  type EmbeddingProvider,
  getSharedSemanticIndex,
  HostEmbeddingGemmaProvider,
  type SemanticNodeInput,
  type SemanticSearchMode,
  setSharedSemanticProvider,
} from "../src/core/semantic/mod.ts";

// Allow Playwright UI tests (or custom local hosts) to inject a deterministic
// EmbeddingProvider without downloading 200 MB ONNX weights during CI runs.
(globalThis as unknown as {
  __intehrgratorSetSemanticProvider?: (provider: EmbeddingProvider) => void;
}).__intehrgratorSetSemanticProvider = setSharedSemanticProvider;
import {
  extractModelFromBlocklyJson,
  instantiateSparseSkeletonNodeInJson,
  registerRmBlocksFromJson,
  scaffoldBlocklyFromSkeleton,
  syncModelToBlocklyState,
} from "../src/workbench/blockly_sync.ts";
import { createIndexedDbDefaultsCatalog, factoryDefaultsMapBlockState, mapBlockFromDefaultsJson, classAttributeScaffoldTarget } from "../src/core/defaults/mod.ts";
import {
  createBetterFormBridge,
  type BetterFormBridge,
} from "../src/core/output/better_form_bridge.ts";
import {
  isTestMode,
  type IntehrgratorTestApi,
  type WorkbenchTestSnapshot,
} from "../src/ui_test/test_api.ts";
import { maybeShowRecommendedVersionPopup } from "../src/ui/recommended_version_popup.ts";
import { createLanguageWidget, type LanguageWidget } from "../src/ui/language_widget.ts";
import { isKnownLanguage, parseLanguageList } from "../src/core/languages.ts";

const host = createHostAdapter();
if (host.embedTexts) {
  setSharedSemanticProvider(new HostEmbeddingGemmaProvider(host));
}
const controller = new WorkbenchController(host, { urlStorage: localStorage });
const testMode = isTestMode();
let workbenchReadyResolve!: () => void;
const workbenchReady = new Promise<void>((resolve) => {
  workbenchReadyResolve = resolve;
});

applyChrome(document, detectLocale());

function uiChrome() {
  return chrome(detectLocale());
}

const schemaTreeEl = document.getElementById("schema-tree")!;
const targetSchemaTreeEl = document.getElementById("target-schema-tree")!;
const sourcePaneEl = document.getElementById("source-pane")!;
const outputPaneEl = document.getElementById("output-pane")!;
const mainPanesEl = document.querySelector("main.panes") as HTMLElement;
const exampleTabsEl = document.getElementById("example-tabs")!;
const exampleValidationEl = document.getElementById("example-validation")!;
const testOutputTabsEl = document.getElementById("test-output-tabs")!;
const testOutputValidationEl = document.getElementById("test-output-validation")!;
const exampleTreeEl = document.getElementById("example-tree")!;
// #218: find-in-pane for the three trees (the canvas one is added in bootBlockly).
const paneFinds: Record<string, PaneFind> = {
  "source-schema": installTreePaneFind(
    schemaTreeEl,
    "source-schema",
    "searchSchemaTreeTitle",
    detectLocale,
    (query, units, onProgress) => semanticTreeSearch("source-schema", query, units, onProgress),
  ),
  "source-example": installTreePaneFind(
    exampleTreeEl,
    "source-example",
    "searchExampleTreeTitle",
    detectLocale,
  ),
  "target-schema": installTreePaneFind(
    targetSchemaTreeEl,
    "target-schema",
    "searchTargetSchemaTreeTitle",
    detectLocale,
    (query, units, onProgress) => semanticTreeSearch("target-schema", query, units, onProgress),
  ),
};
const blocklyMount = document.getElementById("blockly-mount")!;
const statusMain = document.getElementById("status-main")!;
const statusHover = document.getElementById("status-hover");
const statusSave = document.getElementById("status-save")!;
const statusBuild = document.getElementById("status-build")!;

function setTreemapHoverStatus(text: string | null): void {
  if (!statusHover) return;
  if (text) {
    statusHover.textContent = text;
    statusHover.hidden = false;
    statusMain.hidden = true;
  } else {
    statusHover.hidden = true;
    statusHover.textContent = "";
    statusMain.hidden = false;
  }
}
const taskProgressOverlay = document.getElementById(TASK_PROGRESS_OVERLAY_ID)!;
const exportTargetSelect = document.getElementById("export-target") as HTMLSelectElement;
const mappingJsonTab = document.getElementById("tab-mapping-json") as HTMLButtonElement;
const sheetsTab = document.getElementById("tab-sheets") as HTMLButtonElement;
const hintsTab = document.getElementById("tab-hints") as HTMLButtonElement;
const hintsHost = document.getElementById("hints-host")!;
const slotInspectorTab = document.getElementById("tab-slot-inspector") as HTMLButtonElement | null;
const slotInspectorPanel = document.getElementById("slot-inspector-panel") as HTMLElement | null;
const questionsTab = document.getElementById("tab-questions") as HTMLButtonElement | null;
const questionsPanelEl = document.getElementById("questions-panel") as HTMLElement | null;
const sourceUnusedOnlyBtn = document.getElementById("btn-source-unused-only") as HTMLButtonElement | null;
const targetUnmappedOnlyBtn = document.getElementById("btn-target-unmapped-only") as HTMLButtonElement | null;
const ADVANCE_AFTER_MAP_KEY = "intehrgrator.advanceAfterMap.v1";
const IS_TEST_MODE_URL = new URLSearchParams(globalThis.location?.search ?? "").get("testMode") === "1";
let sourceUnusedOnly = false;
let targetUnmappedOnly = false;
let recentSourcePaths: string[] = [];
let copiedSlotMapping: { expression: string; sourcePath?: string; rmType: string } | null = null;
let mappingRunActive = false;
let reviewRunActive = false;
let mappingRunScope: "unmapped-mandatory" | "unmapped-all" = "unmapped-mandatory";
let activeTextView: "mapping-json" | "sheets" | "hints" | "inspector" | "questions" = "mapping-json";
let commandPalette: CommandPaletteController | null = null;
let slotInspector: SlotInspectorController | null = null;
let questionsPanel: QuestionsPanelController | null = null;
let lastInspectedSlotId: string | null = null;
let lastSchemaTreeKey = "";
let lastTargetTreeKey = "";
let lastInstanceTreeKey = "";
let currentUsedSourcePaths: Set<string> = new Set();
let currentTargetStatusBySlot: Map<string, TargetSlotStatus> = new Map();
let currentErrorSlotIds: Set<string> = new Set();
let currentHintSlotIds: Set<string> = new Set();
let currentActiveHintsCache: ReturnType<typeof collectValueSetHints> = [];
const scopedViewportByContainer = new Map<string, { scrollX: number; scrollY: number; scale: number }>();
let openAiChatForSlotFn: ((slotId: string, errorText?: string) => void) | null = null;
const uploadSpecBtn = document.getElementById("btn-upload-spec") as HTMLButtonElement;
const mappingJsonHost = document.getElementById("spec-editor")!;
const specEditorWrap = document.getElementById("spec-editor-wrap")!;
const sheetsHost = document.getElementById("sheets-host")!;
const specBulkBar = document.getElementById("mapping-spec-bulk-bar")!;
const sheetsActions = document.getElementById("sheets-actions");
const specMarkWarnedBtn = document.getElementById("btn-spec-mark-warned") as HTMLButtonElement;
const specDeleteMarkedBtn = document.getElementById("btn-spec-delete-marked") as HTMLButtonElement;

const dialogSaveAs = document.getElementById("dialog-save-as") as HTMLDialogElement;
const saveAsNameInput = document.getElementById("save-as-name") as HTMLInputElement;
const dialogLoadProject = document.getElementById("dialog-load-project") as HTMLDialogElement;
const loadProjectList = document.getElementById("load-project-list")!;
const dialogDefaultsMap = document.getElementById("dialog-defaults-map") as HTMLDialogElement;
const defaultsMapList = document.getElementById("defaults-map-list")!;
const dialogDefaultsSaveAs = document.getElementById("dialog-defaults-save-as") as HTMLDialogElement;
const defaultsSaveAsNameInput = document.getElementById("defaults-save-as-name") as HTMLInputElement;
const defaultsMapUrlInput = document.getElementById("defaults-map-url-input") as HTMLInputElement;
const dialogHardcodeDefaults = document.getElementById("dialog-hardcode-defaults") as HTMLDialogElement;
const hardcodeDefaultsList = document.getElementById("hardcode-defaults-list")!;
const defaultsCatalog = createIndexedDbDefaultsCatalog();

const copyAllToClipboard = (text: string) => host.copyToClipboard(text);

const specEditor = createMappingSpecEditor(mappingJsonHost, {
  onFieldEdit: (blockId, field, value) => {
    const block = workspace?.getBlockById(blockId);
    if (block) {
      block.setFieldValue(value, field);
      // Workspace change listener runs syncFromBlockly → Spec refresh.
      return;
    }
    if (canonicalBlocklyState) {
      applyCanonicalFieldEdit(blockId, field, value);
    }
  },
  onSelect: (blockId) => applyBlockSelection(blockId, "spec"),
  onCheckToggle: (blockId, checked) => toggleSpecBlockCheck(blockId, checked),
  copyAll: copyAllToClipboard,
});
let sheetsPanel: ReturnType<typeof mountSheetsPanel> | null = null;
let hintsPanel: ReturnType<typeof mountHintsPanel> | null = null;
let specChromeUi: ReturnType<typeof mountMappingSpecChrome> | null = null;
let functionLibraryUi: ReturnType<typeof mountFunctionLibraryDialog> | null = null;
let specCheckedBlockIds = new Set<string>();
let specShowFull = false;
const specScopeToggleBtn = document.getElementById("btn-spec-scope-toggle") as HTMLButtonElement | null;

specScopeToggleBtn?.addEventListener("click", () => {
  specShowFull = !specShowFull;
  refreshMappingSpecView();
});

function activeMappingSpecScopeId(): string | null {
  if (editorMode === "scoped-blockly") return activeSliceHandle?.targetBlockId ?? null;
  if (editorMode === "treemap") return treemapZoomRootId;
  return null;
}

function refreshMappingSpecView(blocklyState?: unknown): void {
  if (workspace && editorMode === "full-blockly") {
    specCheckedBlockIds = pruneCheckedBlockIds(workspace, specCheckedBlockIds);
  }
  const fullState = blocklyState ?? getCanonicalBlocklyState();
  const scopeId = activeMappingSpecScopeId();
  let projectedState: unknown = fullState;
  let scopedLabel: string | null = null;
  if (scopeId && fullState && typeof fullState === "object") {
    scopedLabel = canonicalDocIndex?.nodes.get(scopeId)?.label ?? scopeId;
    if (!specShowFull) {
      try {
        projectedState = extractSlice(fullState as BlocklyWorkspaceJson, scopeId).sliceJson;
      } catch {
        projectedState = fullState;
        scopedLabel = null;
      }
    }
  }
  if (specScopeToggleBtn) {
    if (scopedLabel) {
      specScopeToggleBtn.hidden = false;
      specScopeToggleBtn.textContent = formatMessage(
        specShowFull ? uiChrome().treemapSpecFull : uiChrome().treemapSpecScoped,
        { label: scopedLabel },
      );
      specScopeToggleBtn.title = specScopeToggleBtn.textContent;
      specScopeToggleBtn.setAttribute("aria-pressed", String(!specShowFull));
    } else {
      specScopeToggleBtn.hidden = true;
    }
  }
  const layout = specChromeUi?.getLayout() ?? "list";
  const rootId = (scopedLabel && !specShowFull)
    ? null
    : (layout === "tabs" ? specChromeUi?.getActiveRootId() ?? null : null);
  setMappingSpecFromBlockly(specEditor, projectedState, specChrome(), { rootId });
  updateSpecBulkButtons();
}

function toggleSpecBlockCheck(blockId: string, checked: boolean): void {
  if (checked) specCheckedBlockIds.add(blockId);
  else specCheckedBlockIds.delete(blockId);
  refreshMappingSpecView();
}

function markAllWarnedOptionalUnmapped(): void {
  if (!workspace || editorMode === "treemap") return;
  refreshWorkspaceConstraints(workspace);
  const warnings = collectConstraintWarnings();
  const state = Blockly.serialization.workspaces.save(workspace);
  const layout = specChromeUi?.getLayout() ?? "list";
  const rootId = layout === "tabs" ? specChromeUi?.getActiveRootId() ?? null : null;
  const doc = rootId
    ? blocklyJsonDocumentForRoot(state, rootId)
    : blocklyJsonDocument(state);
  specCheckedBlockIds = new Set(
    specRowBlockIdsEligibleForBulkMark(workspace, doc, warnings),
  );
  refreshMappingSpecView();
}

function deleteMarkedSpecBlocksFromCanvas(): void {
  if (!workspace || editorMode === "treemap") return;
  const deleted = deleteMarkedSpecBlocks(workspace, specCheckedBlockIds);
  if (!deleted.length) return;
  specCheckedBlockIds = new Set();
  if (selectedBlockId && deleted.includes(selectedBlockId)) {
    selectedBlockId = null;
    specSelectionAnchorId = null;
  }
  refreshWorkspaceConstraints(workspace);
  persistBlocklyCanvas({ summary: "Delete marked mapping spec nodes" });
  refreshMappingSpecView();
}

function updateSpecBulkButtons(): void {
  const inTreemap = editorMode === "treemap";
  specMarkWarnedBtn.disabled = inTreemap;
  specDeleteMarkedBtn.disabled = inTreemap || specCheckedBlockIds.size === 0;
  const chrome = uiChrome();
  specMarkWarnedBtn.title = inTreemap ? chrome.treemapBulkDisabledTitle : chrome.markWarnedTitle;
  specDeleteMarkedBtn.title = inTreemap ? chrome.treemapBulkDisabledTitle : chrome.deleteMarkedTitle;
}

function wireMappingSpecLayoutMenu(): void {
  const chevron = document.getElementById("tab-mapping-json-menu");
  const main = document.getElementById("tab-mapping-json");
  const menu = document.getElementById("menu-mapping-spec-layout");
  if (
    !(chevron instanceof HTMLButtonElement) ||
    !(main instanceof HTMLButtonElement) ||
    !menu
  ) {
    return;
  }
  installSpecLayoutMenu({
    chevron,
    main,
    menu,
    onLayout: (layout) => specChromeUi?.setLayout(layout),
  });
}
const exportEditor = createReadonlyEditor(
  document.getElementById("export-editor")!,
  "",
  "typescript",
  { copyAll: copyAllToClipboard },
);
const testOutputEditor = createReadonlyEditor(
  document.getElementById("test-output")!,
  "",
  "json",
  { copyAll: copyAllToClipboard },
);

const exportDownloadBtn = wireEditorActionToolbar({
  toolbar: document.getElementById("export-editor-toolbar")!,
  view: exportEditor,
  copyText: copyAllToClipboard,
  onDownload: () => controller.exportTypeScript(),
  locale: detectLocale,
  i18n: {
    searchTitle: "searchScriptTitle",
    searchAria: "searchScriptAria",
    copyTitle: "copyScriptTitle",
    copyAria: "copyScriptAria",
    downloadTitle: "downloadScriptTitle",
    downloadAria: "downloadScriptAria",
  },
}).downloadButton;

const testDownloadBtn = wireEditorActionToolbar({
  toolbar: document.getElementById("test-output-toolbar")!,
  view: testOutputEditor,
  copyText: copyAllToClipboard,
  onDownload: () => {
    if (testCodeFormat === "raw") {
      controller.exportTestOutput();
      return;
    }
    if (!lastZipehrRender?.applicable || !lastZipehrRender.available) return;
    const s = controller.getState();
    const baseName = (s.templateId || "composition").replace(/[^A-Za-z0-9_.-]+/g, "_");
    void host.downloadText(
      `${baseName}.${lastZipehrRender.extension}`,
      lastZipehrRender.code,
      lastZipehrRender.mime,
    );
  },
  locale: detectLocale,
  i18n: {
    searchTitle: "searchTestTitle",
    searchAria: "searchTestAria",
    copyTitle: "copyTestTitle",
    copyAria: "copyTestAria",
    downloadTitle: "downloadTestTitle",
    downloadAria: "downloadTestAria",
  },
}).downloadButton;

const testOutputEl = document.getElementById("test-output")!;
const testOutputViewSwitchEl = document.getElementById("test-output-view-switch");
const btnTestViewCode = document.getElementById("btn-test-view-code") as HTMLButtonElement | null;
const btnTestViewDocument = document.getElementById("btn-test-view-document") as HTMLButtonElement | null;
const testOutputFormatBarEl = document.getElementById("test-output-format-bar");
const testCodeFormatEl = document.getElementById("test-code-format") as HTMLSelectElement | null;
const testOutputZipehrEl = document.getElementById("test-output-zipehr");
const testZipehrVariantEl = document.getElementById("test-zipehr-variant") as HTMLSelectElement | null;
const testZipehrCssEl = document.getElementById("test-zipehr-css") as HTMLSelectElement | null;
const testZipehrStatsEl = document.getElementById("test-zipehr-stats");
const testZipehrDocEl = document.getElementById("test-zipehr-document") as HTMLIFrameElement | null;
const testZipehrEmptyEl = document.getElementById("test-zipehr-empty");

let testOutputView: "code" | "document" = "code";
let testCodeFormat: "raw" | ZipehrVariant = "raw";
let zipehrDocVariant: ZipehrVariant = ZIP_DEFAULT_VARIANT;
let zipehrCss: ZipehrStylesheetChoice = ZIP_QUIET_CSS;
let lastRawTestOutputText = "// Test Run output";
let lastZipehrRender: ZipehrTestRunRender | null = null;
let zipehrRenderSeq = 0;

function isMarkupZipehrVariant(variant: ZipehrVariant): boolean {
  return variant.startsWith("zipehr.html5.") || variant === "zipehr.xhtml";
}

function editorLanguageForZipehrVariant(variant: ZipehrVariant): EditorLanguage {
  if (variant.startsWith("zipehr.html5.")) return "html";
  if (variant === "zipehr.xhtml") return "xml";
  if (variant === "zipehr.json") return "json";
  return "none";
}

function syncTestOutputChrome(): void {
  const isDoc = testOutputView === "document";
  if (btnTestViewCode) {
    btnTestViewCode.classList.toggle("active", !isDoc);
    btnTestViewCode.setAttribute("aria-pressed", !isDoc ? "true" : "false");
  }
  if (btnTestViewDocument) {
    btnTestViewDocument.classList.toggle("active", isDoc);
    btnTestViewDocument.setAttribute("aria-pressed", isDoc ? "true" : "false");
  }
  if (testCodeFormatEl) {
    testCodeFormatEl.hidden = isDoc;
    testCodeFormatEl.value = testCodeFormat;
  }
  if (testZipehrVariantEl) {
    testZipehrVariantEl.hidden = !isDoc;
    testZipehrVariantEl.value = zipehrDocVariant;
  }
  if (testZipehrCssEl) {
    testZipehrCssEl.hidden = !isDoc;
    testZipehrCssEl.disabled = !isMarkupZipehrVariant(zipehrDocVariant);
  }
}

function showRawCodeInTestOutput(s: ReturnType<WorkbenchController["getState"]>): void {
  zipehrRenderSeq++;
  lastZipehrRender = null;
  if (testOutputZipehrEl) testOutputZipehrEl.hidden = true;
  if (testZipehrEmptyEl) testZipehrEmptyEl.hidden = true;
  if (testZipehrDocEl) {
    testZipehrDocEl.hidden = true;
    testZipehrDocEl.removeAttribute("srcdoc");
  }
  if (testZipehrStatsEl) testZipehrStatsEl.textContent = "";
  testOutputEl.hidden = false;
  setEditorDoc(
    testOutputEditor,
    lastRawTestOutputText,
    detectEditorLanguage(lastRawTestOutputText),
  );
  if (testDownloadBtn) {
    testDownloadBtn.disabled = s.testResult?.output === undefined && !s.testResult?.error;
  }
  testOutputEditor.requestMeasure();
}

function showZipehrEmpty(message: string, hideCodeEditor: boolean): void {
  if (hideCodeEditor) testOutputEl.hidden = true;
  if (testOutputZipehrEl) testOutputZipehrEl.hidden = false;
  if (testZipehrDocEl) {
    testZipehrDocEl.hidden = true;
    testZipehrDocEl.removeAttribute("srcdoc");
  }
  if (testZipehrEmptyEl) {
    testZipehrEmptyEl.hidden = false;
    testZipehrEmptyEl.textContent = message;
  }
  if (testZipehrStatsEl) testZipehrStatsEl.textContent = "";
}

function refreshTestOutputDisplay(
  s: ReturnType<WorkbenchController["getState"]>,
): void {
  syncTestOutputChrome();
  if (testOutputView === "code" && testCodeFormat === "raw") {
    showRawCodeInTestOutput(s);
    return;
  }
  void renderZipehrIntoTestOutput(s);
}

async function renderZipehrIntoTestOutput(
  s: ReturnType<WorkbenchController["getState"]>,
): Promise<void> {
  const isDoc = testOutputView === "document";
  const variant = isDoc ? zipehrDocVariant : testCodeFormat;
  if (variant === "raw") return;
  const seq = ++zipehrRenderSeq;
  if (isDoc) {
    testOutputEl.hidden = true;
    if (testOutputZipehrEl) testOutputZipehrEl.hidden = false;
  }
  const rendered = await renderTestOutputAsZipehr(s.testResult?.output, s.target, {
    variant,
    stylesheet: zipehrCss,
    flatDialect: s.settings.openEhrFlatDialect,
  });
  if (seq !== zipehrRenderSeq) return;
  lastZipehrRender = rendered;

  if (!rendered.applicable || !rendered.available) {
    const reason = rendered.applicable
      ? (rendered.reason || uiChrome().zipehrUnavailable)
      : uiChrome().zipehrUnavailable;
    showZipehrEmpty(reason, true);
    if (!isDoc && testDownloadBtn) testDownloadBtn.disabled = true;
    return;
  }

  if (testZipehrEmptyEl) testZipehrEmptyEl.hidden = true;
  if (testZipehrStatsEl) {
    const pct = Math.round((rendered.charCount / Math.max(1, rendered.rawCharCount)) * 100);
    testZipehrStatsEl.textContent = `${rendered.charCount.toLocaleString()} chars (${pct}%)`;
  }

  if (isDoc) {
    testOutputEl.hidden = true;
    if (testOutputZipehrEl) testOutputZipehrEl.hidden = false;
    if (testZipehrDocEl) {
      // Modern Web Guidance security: never combine allow-scripts + allow-same-origin.
      testZipehrDocEl.setAttribute("sandbox", rendered.usesQuietScript ? "allow-scripts" : "");
      testZipehrDocEl.srcdoc = rendered.previewHtml;
      testZipehrDocEl.hidden = false;
    }
    return;
  }

  if (testOutputZipehrEl) testOutputZipehrEl.hidden = true;
  if (testZipehrDocEl) {
    testZipehrDocEl.hidden = true;
    testZipehrDocEl.removeAttribute("srcdoc");
  }
  testOutputEl.hidden = false;
  setEditorDoc(
    testOutputEditor,
    rendered.code,
    editorLanguageForZipehrVariant(rendered.variant),
  );
  if (testDownloadBtn) testDownloadBtn.disabled = false;
  testOutputEditor.requestMeasure();
}

function setTestOutputView(view: "code" | "document"): void {
  testOutputView = view;
  refreshTestOutputDisplay(controller.getState());
}

btnTestViewCode?.addEventListener("click", () => setTestOutputView("code"));
btnTestViewDocument?.addEventListener("click", () => setTestOutputView("document"));
testCodeFormatEl?.addEventListener("change", () => {
  const next = testCodeFormatEl.value as "raw" | ZipehrVariant;
  testCodeFormat = next;
  if (next !== "raw" && isMarkupZipehrVariant(next)) {
    zipehrDocVariant = next;
  }
  refreshTestOutputDisplay(controller.getState());
});
testZipehrVariantEl?.addEventListener("change", () => {
  zipehrDocVariant = testZipehrVariantEl.value as ZipehrVariant;
  refreshTestOutputDisplay(controller.getState());
});
testZipehrCssEl?.addEventListener("change", () => {
  zipehrCss = testZipehrCssEl.value as ZipehrStylesheetChoice;
  refreshTestOutputDisplay(controller.getState());
});

wireEditorActionToolbar({
  toolbar: document.getElementById("spec-editor-toolbar")!,
  view: specEditor,
  copyText: copyAllToClipboard,
  onDownload: () => controller.exportBlocklyDefinition(),
  locale: detectLocale,
  i18n: {
    searchTitle: "searchSpecTitle",
    searchAria: "searchSpecAria",
    copyTitle: "copySpecTitle",
    copyAria: "copySpecAria",
    downloadTitle: "downloadSpecTitle",
    downloadAria: "downloadSpecAria",
  },
});

/** Set in boot() after locale + inject. */
let workspace!: Blockly.WorkspaceSvg;
let blocklyLocale = detectLocale();
let selectedBlockId: string | null = null;
let applyingSelection = false;
let blocklySkeletonKey = "";
let blocklyLabelLanguage = "";
let blocklySlotSignature = "";
let followActiveAgent = localStorage.getItem("intehr-follow-agent") === "1";
let lastSemanticEventSummary = "Edit mapping canvas";
let toolboxKey = "";
let ephemeralTreeHighlight: TreeHighlightState | null = null;
let lastActiveExampleId: string | null = null;
let suppressBlocklyModelSync = false;
let applyingDocumentUndo = false;
/** Desktop: fingerprint of the document last committed to / synced from the Agent API. */
let committedDocSignature = "";
/** Desktop: the document as last committed / synced, for the lease warning (what your edit changed, Cancel). */
let committedSnapshot: DocumentSnapshot | null = null;

/** The document as it is now is what the session has: no pending local change. */
function markCommitted(signature = documentCommitSignature()): void {
  committedDocSignature = signature;
  if (isDesktopEnvironment()) committedSnapshot = controller.exportDocumentSnapshot();
}
/** True while a bundle written by an agent is being applied (not a local change). */
let applyingAgentBundle = false;
/** Summary for the next commit of a controller-originated change. */
let pendingCommitSummary: string | null = null;
let pendingCommitKind: "undo" | "redo" | "revert" | null = null;
/**
 * Who made the change behind a Blockly undo group (ADR 0014): Undo rewinds
 * from the top whoever made the change, and the status line names them.
 * Ungrouped canvas events are the person's own edits.
 */
const undoGroupAuthors = new Map<string, string>();
/** Set once the start-up project is in place; earlier changes are not history. */
let historyReady = false;
let lastHistoryProjectId: string | null = null;
let projectReplaceDepth = 0;
let historyPanel: HistoryPanelHandle | null = null;
/** Desktop: author of the next pulled change when you started it from the history panel. */
let nextPullAuthor: string | null = null;
/** Slot fingerprints at the last commit / sync, to see which slots a change touched. */
let committedSlots = new Map<string, string>();
/** Slot id → AI author mark, until a person changes that slot. */
const aiAuthorMarks = new Map<string, AiAuthorMark>();

const aiAuthorTitle = (by: string) => formatMessage(uiChrome().aiAuthorTitle, { author: by });

/**
 * AI author marker (ADR 0014): slots an AI write (or a pulled MCP change)
 * changed get the mark on their expression block; slots a person changed
 * lose it. Undo, redo and revert only move existing marks with the blocks.
 */
function updateAiAuthorMarks(
  author: { by: string; origin: AiAuthorMark["origin"]; slots?: Set<string> } | "human" | "keep",
): void {
  const next = slotFingerprints(controller.getState().model.slots);
  const changed = changedSlots(committedSlots, next);
  committedSlots = next;
  if (!workspace) return;
  const blocks = slotExpressionBlocks(workspace);
  const at = new Date().toISOString();
  for (const slotId of changed) {
    if (author === "human") aiAuthorMarks.delete(slotId);
    else if (author !== "keep") {
      if (!author.slots) aiAuthorMarks.set(slotId, { by: author.by, origin: author.origin, at });
    }
    else {
      // Undo, redo, revert: the mark follows the blocks that came back.
      const block = blocks.get(slotId);
      const mark = block ? readAiAuthor(block) : undefined;
      if (mark) aiAuthorMarks.set(slotId, mark);
      else aiAuthorMarks.delete(slotId);
    }
  }
  // The chat's tool calls name their slots: mark those, not side effects of a re-render.
  if (typeof author === "object" && author.slots) {
    for (const slotId of author.slots) {
      if (aiAuthorMarks.get(slotId)?.by !== author.by) aiAuthorMarks.set(slotId, { by: author.by, origin: author.origin, at });
    }
  }
  applyAiAuthorMarks(blocks);
  if (editorMode === "treemap") renderTreemapAndModeBar();
}

/** Put the marks on the canvas again (a re-render rebuilds blocks from the model). */
function applyAiAuthorMarks(blocks = workspace ? slotExpressionBlocks(workspace) : new Map()): void {
  let touched = false;
  const marked = new Set<unknown>();
  for (const [slotId, block] of blocks) {
    const want = aiAuthorMarks.get(slotId);
    if (want) marked.add(block);
    const have = readAiAuthor(block);
    if (want?.by === have?.by && want?.at === have?.at) continue;
    writeAiAuthor(block, want, aiAuthorTitle);
    touched = true;
  }
  // A mark left on a block that no longer holds its slot's expression goes too.
  for (const block of workspace?.getAllBlocks(false) ?? []) {
    if (marked.has(block) || !block.data || !readAiAuthor(block)) continue;
    writeAiAuthor(block, undefined, aiAuthorTitle);
    touched = true;
  }
  if (!touched) return;
  // Keep the marks in the saved Blockly JSON (save and export carry them)
  // without making the mark itself a change in the history.
  persistBlocklyCanvas({ notify: false });
  markCommitted();
  chatServiceInstance?.acceptLiveState();
}

/** After a project load: take the marks saved in its blocks. */
function adoptAiAuthorMarks(): void {
  aiAuthorMarks.clear();
  if (!workspace) return;
  for (const [slotId, block] of slotExpressionBlocks(workspace)) {
    const mark = readAiAuthor(block);
    if (mark) aiAuthorMarks.set(slotId, mark);
  }
}

/** Slots the chat service recorded for one AI turn (its tool calls' targets). */
function turnSlots(origin: UiCommitOrigin): Set<string> | undefined {
  const turnId = origin.turnId;
  // A pasted answer is applied without the service: mark what changed.
  if (!turnId || !chatServiceInstance || origin.provider === "copy-paste") return undefined;
  const entries = chatServiceInstance.listHistory().filter((e) => e.actor.turnId === turnId);
  return new Set(entries.flatMap((e) => e.affectedSlotIds ?? []));
}

/** Start the one history once the start-up project is loaded (web app: in the browser). */
function startHistory(): void {
  markCommitted();
  committedSlots = slotFingerprints(controller.getState().model.slots);
  adoptAiAuthorMarks();
  lastHistoryProjectId = controller.getState().projectId;
  if (!isDesktopEnvironment()) chatService();
  historyReady = true;
}

/** Reset per-project canvas undo stack and attributed history on project switch (#375). */
function resetProjectUndoHistory(
  options: { syncDesktop?: boolean; summary?: string } = {},
): void {
  undoGroupAuthors.clear();
  workspace?.clearUndo();
  markCommitted();
  committedSlots = slotFingerprints(controller.getState().model.slots);
  adoptAiAuthorMarks();
  lastHistoryProjectId = controller.getState().projectId;
  if (!isDesktopEnvironment()) {
    chatServiceInstance?.resetHistoryForProject();
  } else if (options.syncDesktop !== false && isAgentBridgeSynced()) {
    void commitUiChange(
      controller.exportDocumentSnapshot(),
      options.summary ?? "Load project",
      { kind: "load_bundle", resetHistory: true },
    ).then(() => historyPanel?.refresh());
  }
  refreshUndoButtons();
  historyPanel?.refresh();
}

async function replaceProjectWithFreshHistory<T>(
  fn: () => T | Promise<T>,
  summary?: string,
): Promise<T> {
  const before = controller.getState();
  const beforeHadContent = controller.hasWorkspaceContent();
  projectReplaceDepth++;
  try {
    return await fn();
  } finally {
    projectReplaceDepth--;
    if (projectReplaceDepth === 0) {
      const after = controller.getState();
      const changed = after.projectId !== before.projectId ||
        after.blocklyReloadToken !== before.blocklyReloadToken ||
        beforeHadContent !== controller.hasWorkspaceContent();
      if (changed) {
        resetProjectUndoHistory({ summary });
      }
    }
  }
}

async function loadHistoryRows(): Promise<HistoryPanelRow[]> {
  if (!isDesktopEnvironment()) return chatService().listHistory();
  const res = await fetch("/api/v1/history");
  const json = await res.json() as { entries?: HistoryPanelRow[] } | HistoryPanelRow[];
  return Array.isArray(json) ? json : json.entries ?? [];
}

async function postAgentApi<T>(path: string, body: unknown): Promise<T> {
  await commitPendingUiChange();
  await commitsSettled();
  const res = await fetch(`/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(String((json as { error?: string }).error ?? res.status));
  return json as T;
}

/** History panel: Undo to here (take back every later change, whoever made it). */
async function historyUndoTo(row: HistoryPanelRow): Promise<void> {
  type Undone = { author?: string };
  let result: Undone | null;
  if (isDesktopEnvironment()) {
    nextPullAuthor = USER_ACTOR.displayName;
    result = await postAgentApi<Undone>("/undo", { toSeq: row.seq });
  } else {
    await commitPendingUiChange();
    const group = `history:${crypto.randomUUID()}`;
    undoGroupAuthors.set(group, USER_ACTOR.displayName);
    absorbTrailingRender();
    result = await withUndoableDocumentReplace(() => chatService().undoTo(row.seq, { actor: USER_ACTOR }), group);
    absorbTrailingRender();
    markCommitted();
    updateAiAuthorMarks("keep");
    render();
  }
  if (result?.author) controller.setStatusMessage(formatMessage(uiChrome().undoneBy, { author: result.author }));
}

/** History panel: Revert one change as a new change at the end; report skipped slots. */
async function historyRevert(row: HistoryPanelRow): Promise<void> {
  type Reverted = {
    ok: boolean;
    revertedSeq: number;
    author: string;
    reverted: string[];
    sheetsReverted: boolean;
    skipped: Array<{ slotId: string; label?: string }>;
    notReverted: string[];
  };
  let result: Reverted;
  if (isDesktopEnvironment()) {
    nextPullAuthor = USER_ACTOR.displayName;
    result = await postAgentApi<Reverted>("/revert", { seq: row.seq });
  } else {
    await commitPendingUiChange();
    const group = `history:${crypto.randomUUID()}`;
    undoGroupAuthors.set(group, USER_ACTOR.displayName);
    absorbTrailingRender();
    result = await withUndoableDocumentReplace(() => chatService().revert(row.seq, { actor: USER_ACTOR }), group);
    absorbTrailingRender();
    markCommitted();
    updateAiAuthorMarks("keep");
    render();
  }
  const m = uiChrome();
  const count = result.reverted.length + (result.sheetsReverted ? 1 : 0);
  const parts = [
    count
      ? formatMessage(m.historyRevertDone, { seq: result.revertedSeq, author: result.author, count })
      : formatMessage(m.historyRevertNothing, { seq: result.revertedSeq }),
  ];
  const skipped = result.skipped.filter((s) => s.slotId !== "sheets" || count);
  if (count && skipped.length) {
    const names = skipped.map((s) => s.slotId === "sheets" ? "Sheets" : describeSlotForNotes(s.slotId) ?? s.label ?? s.slotId);
    parts.push(formatMessage(m.historyRevertSkipped, { slots: names.join(", ") }));
  }
  if (result.notReverted.length) parts.push(formatMessage(m.historyRevertNotReverted, { parts: result.notReverted.join(", ") }));
  controller.setStatusMessage(parts.join(" "));
}

function undoAuthor(redo: boolean): string | null {
  const stack = redo ? workspace.getRedoStack() : workspace.getUndoStack();
  const top = stack.at(-1);
  if (!top) return null;
  return (top.group && undoGroupAuthors.get(top.group)) || USER_ACTOR.displayName;
}

/** Wrap Blockly's undo (button, Ctrl+Z, Ctrl+Shift+Z) to name the author in the status line. */
function installUndoAuthorStatus(ws: Blockly.WorkspaceSvg): void {
  const blocklyUndo = ws.undo.bind(ws);
  ws.undo = (redo: boolean) => {
    const author = undoAuthor(redo);
    if (!author) return blocklyUndo(redo);
    const message = formatMessage(redo ? uiChrome().redoneBy : uiChrome().undoneBy, { author });
    // Set before undoing: a document swap restores (and commits) synchronously.
    pendingCommitSummary = message;
    pendingCommitKind = redo ? "redo" : "undo";
    blocklyUndo(redo);
    controller.setStatusMessage(message);
  };
}
/** Set for the duration of an AI chat turn: commit origin, Blockly undo group, ✓ notices. */
let activeAiCommit: { origin: UiCommitOrigin; notices: string[] } | null = null;
/**
 * > 0 while the AI itself writes (a mutating tool, an applied suggestions
 * answer). Only those changes are attributed to the AI; a person editing the
 * canvas during a turn stays the person.
 */
let aiWriteDepth = 0;

/** The AI turn whose write is running right now, if any. */
function aiWriteInProgress(): { origin: UiCommitOrigin; notices: string[] } | null {
  return aiWriteDepth > 0 ? activeAiCommit : null;
}

/** Run a synchronous AI write (it renders, and so commits, before returning). */
function asAiWriteSync<T>(fn: () => T): T {
  aiWriteDepth++;
  try {
    return fn();
  } finally {
    aiWriteDepth--;
    absorbTrailingRender();
  }
}

/**
 * Web app: Blockly fires the change events of a re-render in the next task,
 * after the service recorded the write. Those only normalize the canvas, so
 * they belong to the recorded change, not to a new entry by you.
 */
let absorbingRender = false;
function absorbTrailingRender(): void {
  if (isDesktopEnvironment()) return;
  absorbingRender = true;
  globalThis.setTimeout(() => {
    absorbingRender = false;
  }, 0);
}

/**
 * Run an AI tool call. The chat tools write synchronously and only wait on
 * microtasks, so no person's event can land while the depth is raised.
 */
async function asAiWrite<T>(fn: () => Promise<T>): Promise<T> {
  aiWriteDepth++;
  try {
    return await fn();
  } finally {
    aiWriteDepth--;
    absorbTrailingRender();
  }
}
let documentReplaceDepth = 0;

function flashSheetsChrome(): void {
  const tab = sheetsTab;
  if (!(tab instanceof HTMLElement)) return;
  tab.classList.remove("sheets-flash");
  void tab.offsetWidth;
  tab.classList.add("sheets-flash");
  globalThis.setTimeout(() => tab.classList.remove("sheets-flash"), 4000);
}

function showTextView(view: "mapping-json" | "sheets" | "hints" | "inspector" | "questions"): void {
  activeTextView = view;
  const showSheets = view === "sheets";
  const showHints = view === "hints";
  const showInspector = view === "inspector";
  const showQuestions = view === "questions";
  mappingJsonHost.hidden = showSheets || showHints || showInspector || showQuestions;
  if (specEditorWrap) specEditorWrap.hidden = showSheets || showHints || showInspector || showQuestions;
  sheetsHost.hidden = !showSheets;
  if (hintsHost) hintsHost.hidden = !showHints;
  if (slotInspectorPanel) slotInspectorPanel.hidden = !showInspector;
  if (questionsPanelEl) questionsPanelEl.hidden = !showQuestions;
  specBulkBar.hidden = showSheets || showHints || showInspector || showQuestions;
  if (sheetsActions) sheetsActions.hidden = !showSheets;
  mappingJsonTab.classList.toggle("active", view === "mapping-json");
  sheetsTab?.classList.toggle("active", showSheets);
  hintsTab?.classList.toggle("active", showHints);
  slotInspectorTab?.classList.toggle("active", showInspector);
  questionsTab?.classList.toggle("active", showQuestions);
  if (uploadSpecBtn) uploadSpecBtn.hidden = showSheets || showHints || showInspector || showQuestions;
  if (showSheets) sheetsPanel?.refresh();
  if (showHints) hintsPanel?.refresh();
  if (showInspector) slotInspector?.refresh();
  if (showQuestions) questionsPanel?.refresh();
}

mappingJsonTab.addEventListener("click", () => showTextView("mapping-json"));
sheetsTab?.addEventListener("click", () => showTextView("sheets"));
hintsTab?.addEventListener("click", () => showTextView("hints"));
slotInspectorTab?.addEventListener("click", () => showTextView("inspector"));
questionsTab?.addEventListener("click", () => showTextView("questions"));

function blockForHintSlot(slotId: string): Blockly.Block | null {
  const matches = workspace.getAllBlocks(false).filter((block) => {
    try {
      return String(block.getFieldValue("SLOT_ID") ?? "") === slotId;
    } catch {
      return false;
    }
  });
  return matches.find((block) => block.type === "element") ?? matches[0] ?? null;
}

function focusHintSlot(slotId: string): void {
  const block = blockForHintSlot(slotId);
  if (!block) return;
  applyBlockSelection(block.id, "spec");
}

function applyHintFromUi(request: ApplyValueSetHintRequest) {
  const s = controller.getState();
  const before = controller.exportDocumentSnapshot();
  let result!: ReturnType<typeof applyValueSetHint>;
  // This is one document edit (canvas + grid + hint settings). In particular,
  // do not send half-built block events to the minimap while creating shells.
  runWithoutBlocklyEvents(() => {
    result = applyValueSetHint(workspace, s.skeleton, s.model, s.settings, s.sheets, request);
    controller.replaceSheets(result.sheets, { silent: true });
    controller.replaceSettings(result.settings);
    persistBlocklyCanvas({ summary: result.summary });
  });
  fireDocumentSwap(workspace, before, controller.exportDocumentSnapshot(), restoreDocumentFromUndo);
  refreshUndoButtons();
  if (result.grid) {
    const kind = result.grid.kind === "decision-table" ? "decision-table" : "sheet";
    sheetsPanel?.showSheet(result.grid.name, kind);
    showTextView("sheets");
  }
  return result;
}

let pendingHintPrompt: string | null = null;
function offerHintPrompt(prompt: string): void {
  pendingHintPrompt = prompt;
  const dialog = document.getElementById("dialog-hint-ai");
  if (dialog instanceof HTMLDialogElement) dialog.showModal();
}

document.getElementById("hint-ai-form")?.addEventListener("submit", (event) => {
  const submitter = (event as SubmitEvent).submitter;
  const choice = submitter instanceof HTMLButtonElement ? submitter.value : "decline";
  const prompt = pendingHintPrompt;
  pendingHintPrompt = null;
  if (choice === "insert" && prompt) aiChat?.prefill(prompt);
});
specMarkWarnedBtn.addEventListener("click", () => markAllWarnedOptionalUnmapped());
specDeleteMarkedBtn.addEventListener("click", () => deleteMarkedSpecBlocksFromCanvas());
uploadSpecBtn?.addEventListener("click", () =>
  void withUndoableDocumentReplace(() => controller.importBlocklyDefinition())
);
exportTargetSelect.addEventListener("change", () => {
  controller.setExportTarget(exportTargetSelect.value);
});

if (isDesktopEnvironment()) {
  void loadDesktopLanguagePlugins();
}

async function loadDesktopLanguagePlugins(): Promise<void> {
  const token = (globalThis as unknown as { __INTEHR_AGENT_TOKEN__?: string }).__INTEHR_AGENT_TOKEN__;
  try {
    const res = await fetch("/api/v1/language-plugins", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const body = await res.json() as {
      plugins?: Array<{ id: string; label: string; extension: string; mime: string; runnable: boolean }>;
    };
    const { registerDesktopPluginLanguage, setExternalLanguageGenerator } = await import(
      "../src/core/codegen/language_plugin.ts"
    );
    for (const plugin of body.plugins ?? []) {
      if (!plugin.id || plugin.id.startsWith("plugin-error-")) continue;
      registerDesktopPluginLanguage(plugin);
      if ([...exportTargetSelect.options].some((option) => option.value === plugin.id)) continue;
      const opt = document.createElement("option");
      opt.value = plugin.id;
      opt.textContent = plugin.label;
      exportTargetSelect.appendChild(opt);
    }
    if (host.generateConversionScript) {
      const generate = host.generateConversionScript.bind(host);
      setExternalLanguageGenerator(async (language, model, options) => {
        const generated = await generate(language, { model, options });
        return { ...generated, label: language };
      });
    }
  } catch {
    // Static GitHub Pages has no plugin endpoint.
  }
}

function setupUiLanguageMenu(locale: IntehrLocale): void {
  const labelEl = document.getElementById("ui-language-label");
  const select = document.getElementById("ui-language-dropdown") as HTMLSelectElement | null;
  if (!select) return;
  if (labelEl) labelEl.textContent = msg(locale).UI_LANGUAGE_LABEL;
  select.replaceChildren();
  for (const { code, name } of SUPPORTED_LOCALES) {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = name;
    if (code === locale) opt.selected = true;
    select.appendChild(opt);
  }
  select.addEventListener("change", () => {
    const next = select.value as IntehrLocale;
    const bundle = controller.exportDocumentSnapshot();
    if (stashLocaleReloadProject(bundle)) {
      changeLocaleAndReload(next);
      return;
    }
    if (controller.usesHostSaveState()) {
      // VS Code file project: the document buffer already holds the edits; no workspaceState copy.
      changeLocaleAndReload(next, Blockly.serialization.workspaces.save(workspace));
      return;
    }
    void host.saveAutosave(bundle).finally(() => {
      markLocaleReloadAutosave();
      changeLocaleAndReload(next, Blockly.serialization.workspaces.save(workspace));
    });
  });
}

let targetLangWidget: LanguageWidget | null = null;
let sourceLangWidget: LanguageWidget | null = null;

/** 💬 widgets on the target and source panes (#279). */
function setupLanguageWidgets(): void {
  const targetRoot = document.getElementById("target-lang-widget");
  if (targetRoot) {
    targetLangWidget = createLanguageWidget(targetRoot, {
      nameOf: displayLanguageName,
      isKnown: isKnownLanguage,
      onPick: (code) => code ? controller.setModelLanguage(code) : controller.clearTargetDisplayLanguage(),
      texts: () => ({
        aria: uiChrome().langWidgetTargetAria,
        title: uiChrome().langWidgetTitle,
        follow: uiChrome().langWidgetFollow,
        chosen: uiChrome().langWidgetChosen,
        unknown: uiChrome().langWidgetUnknown,
      }),
    });
  }
  const sourceRoot = document.getElementById("source-lang-widget");
  if (sourceRoot) {
    sourceLangWidget = createLanguageWidget(sourceRoot, {
      nameOf: displayLanguageName,
      isKnown: isKnownLanguage,
      onPick: (code) => controller.setSourceDisplayLanguage(code),
      texts: () => ({
        aria: uiChrome().langWidgetSourceAria,
        title: uiChrome().langWidgetTitle,
        follow: uiChrome().langWidgetFollow,
        chosen: uiChrome().langWidgetChosen,
        unknown: uiChrome().langWidgetUnknown,
      }),
    });
  }
}

let idLanguageChoicesKey = "";

/** Id-language dropdowns on COMPOSITION roots follow the target's languages (#289). */
function syncIdLanguageFields(s: ReturnType<WorkbenchController["getState"]>): void {
  const key = s.targetIdLanguages.join(",");
  if (key === idLanguageChoicesKey) return;
  idLanguageChoicesKey = key;
  setIdLanguageChoices(s.targetIdLanguages);
  const ws = Blockly.getMainWorkspace?.();
  for (const block of ws?.getBlocksByType("composition", false) ?? []) {
    const field = block.getField(ID_LANGUAGE_FIELD) as unknown as
      | { doValueUpdate_(v: string): void; getValue(): string; forceRerender(): void }
      | null;
    if (!field) continue;
    field.doValueUpdate_(field.getValue());
    field.forceRerender();
  }
}

/**
 * Changing the id language keeps every mapping (slot ids are archetype paths)
 * but changes the target's Simplified FLAT paths, so ask once mappings exist.
 */
function confirmIdLanguageChange(from: string, to: string): boolean {
  const s = controller.getState();
  // Template defaults (context map, fixed codes) are not mappings; source-bound slots are.
  if (!mappedSourcePathsFromExpressions(s.model.slots.map((slot) => slot.expression ?? "")).length) return true;
  const code = (v: string) => v === PRIMARY_ID_LANGUAGE ? (s.targetIdLanguages[0] ?? "lang.1") : v;
  return globalThis.confirm(formatMessage(msg(detectLocale()).ID_LANGUAGE_CONFIRM, { from: code(from), to: code(to) }));
}
setIdLanguageChangeGuard(confirmIdLanguageChange);

function syncLanguageWidgets(s: ReturnType<WorkbenchController["getState"]>): void {
  syncIdLanguageFields(s);
  targetLangWidget?.update({
    languages: s.modelLanguages.length > 1 ? s.targetLanguages : [],
    current: s.modelLanguage,
    chosen: s.targetDisplayChosen,
  });
  sourceLangWidget?.update({
    languages: s.sourceSchemaLanguages,
    current: s.sourceDisplayLanguage,
    chosen: Boolean(s.settings.display?.sourceLabelLang),
  });
}

let targetHoverCache: { key: string; byLang: Array<[string, Map<string, string>]> } | null = null;

/** Hover text on target tree rows: the label in the target's other languages (#279). */
function targetAltLabels(s: ReturnType<WorkbenchController["getState"]>): ((slotId: string) => string | undefined) | undefined {
  if (s.modelLanguages.length < 2) return undefined;
  const key = `${s.templateId}|${s.modelLanguage}|${s.targetLanguages.join(",")}`;
  if (targetHoverCache?.key !== key) return undefined;
  const byLang = targetHoverCache.byLang;
  if (!byLang.length) return undefined;
  return (slotId) => {
    const parts = byLang.map(([l, m]) => (m.get(slotId) ? `${l}: ${m.get(slotId)}` : "")).filter(Boolean);
    return parts.length ? parts.join("\n") : undefined;
  };
}

function scheduleTargetAltLabels(s: ReturnType<WorkbenchController["getState"]>): void {
  if (s.modelLanguages.length < 2) return;
  const key = `${s.templateId}|${s.modelLanguage}|${s.targetLanguages.join(",")}`;
  if (targetHoverCache?.key === key) return;
  const others = s.targetLanguages.filter((l) => l !== s.modelLanguage);
  targetHoverCache = { key, byLang: [] };
  // One full skeleton per language. Doing them all inside the load render
  // blocked MHV1 for ~10s (25 languages) before the canvas was placed.
  void fillTargetAltLabels(key, others);
}

let altLabelFill: Promise<void> = Promise.resolve();

/** Read other-language labels one at a time, painting the task detail between them. */
function fillTargetAltLabels(key: string, langs: string[]): Promise<void> {
  if (langs.length > 0 && targetHoverCache?.key === key) {
    controller.setRunningTaskDetail(`Reading labels · ${langs[0]}`);
    paintTaskOverlay();
  }
  const run = async () => {
    const byLang: Array<[string, Map<string, string>]> = [];
    for (const lang of langs) {
      if (targetHoverCache?.key !== key) return;
      controller.setRunningTaskDetail(`Reading labels · ${lang}`);
      paintTaskOverlay();
      await paintFrame();
      if (targetHoverCache?.key !== key) return;
      byLang.push([lang, controller.getTargetLabels(lang)]);
      targetHoverCache = { key, byLang: [...byLang] };
      applyTargetAltTitles(byLang);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  };
  altLabelFill = altLabelFill.then(run, run);
  return altLabelFill;
}

function applyTargetAltTitles(byLang: Array<[string, Map<string, string>]>): void {
  const labels = targetSchemaTreeEl.querySelectorAll<HTMLElement>(".tree-label");
  for (const label of labels) {
    const slotId = label.parentElement?.dataset.slotId;
    if (!slotId) continue;
    if (!label.dataset.baseTitle) label.dataset.baseTitle = label.title;
    const parts = byLang.map(([l, labelsBySlot]) => {
      const text = labelsBySlot.get(slotId);
      return text ? `${l}: ${text}` : "";
    }).filter(Boolean);
    label.title = [label.dataset.baseTitle, parts.join("\n")].filter(Boolean).join("\n");
  }
}

function paintTaskOverlay(): void {
  const progress = controller.getTaskProgress();
  if (!progress) return;
  taskProgressOverlay.innerHTML = taskProgressInnerHtml(
    localizeTaskProgress(detectLocale(), progress),
  );
  taskProgressOverlay.hidden = false;
}

/** Two frames so a detail written just above is actually on screen. */
function paintFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** AI menu → Languages…: `source.lang.N` and which target labels go to the AI (#279). */
function openAiLanguagesDialog(): void {
  const dialog = document.getElementById("dialog-ai-languages") as HTMLDialogElement | null;
  const input = document.getElementById("ai-source-languages") as HTMLInputElement | null;
  const hint = document.getElementById("ai-source-languages-hint");
  const preview = document.getElementById("ai-languages-preview");
  if (!dialog || !input) return;
  const current = controller.getLanguageSettings();
  input.value = current.sourceLanguages?.join(", ") ?? "";
  input.placeholder = current.detectedSourceLanguages.join(", ") || "sv, en";
  dialog.querySelectorAll<HTMLInputElement>("input[name=ai-context-languages]").forEach((r) => {
    r.checked = r.value === current.aiContextLanguages;
  });
  const refresh = () => {
    const t = uiChrome();
    const typed = parseLanguageList(input.value);
    const unknown = typed.filter((c) => !isKnownLanguage(c));
    const detected = current.detectedSourceLanguages;
    if (hint) {
      hint.textContent = unknown.length
        ? t.aiSourceLanguagesInvalid.replace("{codes}", unknown.join(", "))
        : detected.length
        ? t.aiSourceLanguagesDetected.replace("{langs}", detected.join(", "))
        : t.aiSourceLanguagesNone;
      hint.classList.toggle("is-error", unknown.length > 0);
    }
    const mode = (dialog.querySelector<HTMLInputElement>("input[name=ai-context-languages]:checked")?.value ??
      "matched") as "matched" | "lang1" | "all";
    const { target: order, ai } = controller.previewLanguages(typed.filter(isKnownLanguage), mode);
    if (preview) {
      preview.textContent = order.length
        ? t.aiLanguagesPreview.replace("{order}", order.join(", ")).replace("{ai}", ai.join(", "))
        : "";
    }
  };
  input.oninput = refresh;
  dialog.querySelectorAll<HTMLInputElement>("input[name=ai-context-languages]").forEach((r) => (r.onchange = refresh));
  refresh();
  const cancel = document.getElementById("ai-languages-cancel");
  if (cancel) cancel.onclick = () => dialog.close("cancel");
  dialog.returnValue = "cancel";
  dialog.onclose = () => {
    if (dialog.returnValue !== "confirm") return;
    const mode = (dialog.querySelector<HTMLInputElement>("input[name=ai-context-languages]:checked")?.value ??
      "matched") as "matched" | "lang1" | "all";
    controller.setLanguageSettings({
      sourceLanguages: parseLanguageList(input.value).filter(isKnownLanguage),
      aiContextLanguages: mode,
    });
  };
  dialog.showModal();
  input.focus();
}

function displayLanguageName(code: string): string {
  try {
    const display = new Intl.DisplayNames([blocklyLocale, "en"], { type: "language" });
    return display.of(code) ?? code;
  } catch {
    return code;
  }
}

async function projectForLocaleReload(): Promise<ProjectBundle | null> {
  const stashed = takeLoadOnceProject();
  if (isStashedProjectBundle(stashed)) return stashed as ProjectBundle;
  if (!takeLocaleReloadAutosave()) return null;
  const record = await host.loadStoredProjectRecord(AUTOSAVE_STORAGE_KEY);
  return record?.bundle ?? null;
}

async function bootBlockly(): Promise<void> {
  const locale = detectLocale();
  blocklyLocale = locale;
  controller.setUiLanguage(locale);
  await loadBlocklyLocale(locale);
  initBlocklyGenerators();
  setupUiLanguageMenu(locale);
  setupLanguageWidgets();

  workspace = Blockly.inject(blocklyMount, {
    media: "./vendor/blockly/media/",
    theme: createModestTheme(),
    toolbox: buildDemoToolbox(locale),
    collapse: true,
    grid: { spacing: 20, length: 2, colour: "#E8EAED" },
    zoom: {
      controls: true,
      wheel: true,
      startScale: 1,
      maxScale: 1.8,
      minScale: 0.6,
      scaleSpeed: 1.2,
      pinch: true,
    },
    move: { scrollbars: true, drag: true, wheel: true },
    trashcan: false,
    renderer: registerCompactThrasosRenderer(),
  });
  installExtractToFunctionOnWorkspace(workspace);
  installUndoAuthorStatus(workspace);
  installAiAuthorMarkers(workspace, aiAuthorTitle);
  installCollapseChildrenMenu(workspace, {
    expandChildren: () => uiChrome().expandChildren,
    collapseChildren: () => uiChrome().collapseChildren,
  });
  installAiReviewMarkers(workspace, {
    labels: {
      markReviewed: () => uiChrome().aiMarkReviewed,
      comment: () => uiChrome().aiReviewComment,
      confidence: () => uiChrome().aiReviewConfidence,
    },
    onChange: () => persistBlocklyCanvas({ summary: "Mark AI suggestion reviewed" }),
  });
  blocklyMount.addEventListener("pointerdown", (ev) => {
    lastBlocklyPointerAltKey = ev.altKey;
  }, true);
  const cmRegistry = Blockly.ContextMenuRegistry?.registry;
  if (cmRegistry && !cmRegistry.getItem("intehrgrator_remap_from_source")) {
    cmRegistry.register({
      id: "intehrgrator_remap_from_source",
      scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
      weight: 5,
      displayText: () => uiChrome().remapFromSource,
      preconditionFn: (scope: { block?: Blockly.Block }) => {
        if (!scope.block) return "hidden";
        // Only show on already-mapped value/source blocks (unmapped ones arm on plain click).
        if (listeningTargetFromBlock(scope.block)) return "hidden";
        return listeningTargetFromBlock(scope.block, { allowMapped: true }) ? "enabled" : "hidden";
      },
      callback: (scope: { block?: Blockly.Block }) => {
        if (!scope.block) return;
        const target = listeningTargetFromBlock(scope.block, { allowMapped: true });
        if (target?.kind === "slot") controller.armSlot(target.slotId);
        else if (target?.kind === "source_block") controller.armSourceQueryBlock(target.blockId);
      },
    } as unknown as Parameters<typeof cmRegistry.register>[0]);
  }
  installCodedTextMenu({
    labels: { useCodedText: () => uiChrome().useCodedText, usePlainText: () => uiChrome().usePlainText },
    isTextSlot: (slotId) => allowsCodedText(findSkeletonNodeIn(controller.getState().skeleton, slotId)),
    onChange: () => persistBlocklyCanvas({ summary: "Switch DV_TEXT / DV_CODED_TEXT" }),
  });
  setTextShellTypeSwitchHandler((shell, nextRmType) => {
    const ws = shell.workspace;
    if (!ws) return;
    replaceCanvasUndoable(ws, () =>
      runWithoutBlocklyEvents(() => {
        switchTextShellRmType(ws, shell, nextRmType);
        relabelWorkspaceFromSkeleton(ws, controller.getState().skeleton);
      }));
    persistBlocklyCanvas({ summary: `Switch to ${nextRmType}` });
  });
  installFunctionLibraryMenus(workspace, {
    save: (name) => functionLibraryUi?.saveNamed(name),
    contribute: (name) => functionLibraryUi?.contributeNamed(name),
  });
  installBlockMenuShortcuts(workspace, { isActive: () => editorMode !== "treemap" });
  installBlocklyFloatingOverlays();

  const localeProject = await projectForLocaleReload();
  const loadOnce = localeProject ? null : takeLoadOnceBlocks();
  if (loadOnce) {
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(loadOnce) as Record<string, unknown>,
      workspace,
    );
    lockWorkspaceRootsExpanded(workspace);
  }
  runWithoutBlocklyEvents(() => {
    ensureDefaultsBlock(workspace, blocklyLocale, undefined, { factory: false });
    ensureConversionStartOnScaffold(workspace);
  });

  specChromeUi = mountMappingSpecChrome(mappingJsonHost, {
    getBlocklyState: () => getCanonicalBlocklyState(),
    onLayoutChange: () => refreshMappingSpecView(),
  });
  wireMappingSpecLayoutMenu();
  initTreemapUi();

  setDefaultsMapPickHandler(() => {
    void openDefaultsMapDialog();
  });
  setDefaultsMapInfoHandler((anchor) => {
    const tip = document.getElementById("defaults-map-block-info");
    if (!(tip instanceof HTMLElement)) return;
    openInfoTipAt(tip, anchor ?? tip.querySelector(".info-tip-btn") ?? tip);
  });
  setDefaultsMapHardcodeHandler(() => {
    openHardcodeDefaultsDialog();
  });
  setDefaultContextMapApplyHandler(() => {
    applyDefaultContextMapFromCanvas();
  });
  setSheetFocusHandler((name, opts) => {
    if (!name.trim()) return;
    showTextView("sheets");
    sheetsPanel?.showSheet(name, "sheet", {
      highlight: opts?.highlight ?? true,
      create: false,
    });
    if (opts?.highlight ?? true) flashSheetsChrome();
  });
  setDecisionTableFocusHandler((name, opts) => {
    if (!name.trim()) return;
    showTextView("sheets");
    sheetsPanel?.showSheet(name, "decision-table", {
      highlight: opts?.highlight ?? true,
      create: false,
    });
    if (opts?.highlight ?? true) flashSheetsChrome();
  });
  setGridCreateHandler((kind) => {
    const name = sheetsPanel?.promptNewGrid(kind);
    if (!name) return;
    showTextView("sheets");
  });
  registerGridFlyoutButtons(workspace);
  setDecisionTableInfoHandler((anchor) => {
    const tip = document.getElementById("decision-table-block-info");
    if (!(tip instanceof HTMLElement)) return;
    openInfoTipAt(tip, anchor ?? tip.querySelector(".info-tip-btn") ?? tip);
  });
  setWorkspaceSheetsProvider(() => controller.getSheets());
  sheetsPanel = mountSheetsPanel(sheetsHost, {
    getSheets: () => controller.getSheets(),
    replaceSheets: (sheets, opts) => {
      controller.replaceSheets(sheets, opts);
      if (editorMode === "treemap") renderTreemapAndModeBar();
    },
    markDirty: () => controller.markDirty(),
  }, {
    getWorkspace: () => workspace,
    getLocale: () => blocklyLocale,
    actionsHost: sheetsActions,
  });
  installDecisionTableSync(
    workspace,
    () => controller.getSheets(),
    (sheets) => {
      controller.replaceSheets(sheets);
      if (editorMode === "treemap") renderTreemapAndModeBar();
    },
  );
  if (sheetsTab) sheetsTab.textContent = sheetsChrome(blocklyLocale).tab;
  hintsPanel = mountHintsPanel(
    hintsHost,
    () => collectValueSetHints(controller.getState().skeleton, controller.getState().model, controller.getState().settings),
    {
      apply: (request) => applyHintFromUi(request),
      onGrid: (prompt) => offerHintPrompt(prompt),
      onSelect: (slotId) => focusHintSlot(slotId),
    },
    () => {
      const messages = uiChrome();
      return {
        filter: messages.hintsFilter,
        filterAria: messages.hintsFilterAria,
        kindAll: messages.hintsKindAll,
        kindCoded: messages.hintsKindCoded,
        kindOrdinal: messages.hintsKindOrdinal,
        kindString: messages.hintsKindString,
        kindUnits: messages.hintsKindUnits,
        useConstant: messages.hintsUseConstant,
        decisionTable: messages.hintsDecisionTable,
        sheetLookup: messages.hintsSheetLookup,
        dismiss: messages.hintsDismiss,
        restore: messages.hintsRestore,
        empty: messages.hintsEmpty,
        dismissed: messages.hintsDismissed,
        assumed: messages.hintsAssumed,
        noAssumed: messages.hintsNoAssumed,
        blankSource: messages.hintsBlankSource,
      };
    },
  );

  attachWorkspaceMinimap(workspace, blocklyMount);
  installToolboxSearchInputFix(blocklyMount, () => workspace);
  installCanvasPaneFind();

  setAfterCanvasSwapRun(() => {
    persistBlocklyCanvas();
  });

  setOptionalRmMutatorChangeHandler((change) => {
    withBlocklyUndoGroup(() => {
      const slotId = change.parent.getFieldValue("SLOT_ID") || "";
      const rmType = rmTypeOfBlock(change.parent);
      for (const name of change.removed) {
        if (slotId) controller.removeOptionalRm(slotId, name);
      }
      for (const name of change.added) {
        const present = presentAttributeNames(change.parent).filter((attr) => attr !== name);
        const options = controller.getOptionalAttachmentsFor(rmType, slotId, present);
        const picked = options.find((option) => option.attributeName === name) ?? {
          attributeName: name,
          rmType: slotRmTypeForAttr(rmType, name) || name,
          label: name,
          cardinality: { min: 0, max: 1 },
        };
        if (slotId) controller.addOptionalRm(slotId, picked.rmType, name);
        const input = change.parent.getInput(optionalRmInputName(name)) ??
          change.parent.getInput(rmAttributeInputName(name));
        if (!input?.connection?.targetBlock()) {
          attachOptionalRmChild(workspace, change.parent, picked);
        }
      }
    });
  });

  setSchemaFieldsMutatorChangeHandler((change) => {
    withBlocklyUndoGroup(() => {
      const slotId = change.parent.getFieldValue("SLOT_ID") || "";
      for (const name of change.removed) {
        if (slotId) controller.removeOptionalRm(slotId, name);
      }
      for (const name of change.added) {
        const parentNode = slotId ? findSkeletonNode(slotId) : undefined;
        const childNode = parentNode?.children.find(
          (child) => (child.rmAttribute ?? child.label) === name,
        );
        const rmType = childNode?.rmType ?? name;
        if (slotId) controller.addOptionalRm(slotId, rmType, name);
        const input = change.parent.getInput(schemaOptionalInputName(name));
        if (!input?.connection?.targetBlock()) {
          attachOptionalSchemaChild(workspace, change.parent, name);
        }
      }
    });
  });

  workspace.configureContextMenu = (options) => {
    const selected = Blockly.getSelected?.() as { firePlusClick?: () => void } | null;
    if (selected?.firePlusClick) {
      options.push({
        text: uiChrome().optionalAttributes,
        enabled: true,
        callback: () => openBlockMutator(selected as Blockly.Block),
      });
    }
    options.push({
      text: uiChrome().openViewerMenu,
      enabled: workspace.getTopBlocks(false).length > 0,
      callback: () => openCanvasSnapshot(),
    });
  };

  initSplitPanes(document, () => Blockly.svgResize(workspace));
  controller.setBlocklyStateGetter(() => getCanonicalBlocklyState());
  initBlocklyCanvasDrop();
  initOutputTabs();
  initSlideAway();
  // Subscribe before the locale-reload notify. Restoring with no listener
  // leaves the boot defaults block on the canvas, and the next save replaces
  // the stashed project with that one block.
  controller.subscribe(render);
  controller.subscribe(() => aiChat?.refresh());
  if (localeProject) {
    controller.restoreAfterLocaleChange(localeProject);
  }

  workspace.addChangeListener((event) => {
    refreshUndoButtons();
    if (
      event.type === Blockly.Events.BLOCK_CREATE &&
      "blockId" in event &&
      typeof event.blockId === "string"
    ) {
      const created = workspace.getBlockById(event.blockId);
      if (created?.type === CONVERSION_START_TYPE) {
        enforceConversionStartUniqueness(workspace);
      }
    }
    if (event.type === DOCUMENT_SWAP_EVENT_TYPE) return;
    if (event.type === SHEET_CHANGE_EVENT_TYPE) {
      refreshUndoButtons();
      return;
    }
    if (event.type === CANVAS_SWAP_EVENT_TYPE) {
      refreshUndoButtons();
      refreshWorkspaceConstraints(workspace);
      return;
    }
    if (event.type === Blockly.Events.CLICK) {
      const blockId = "blockId" in event && typeof event.blockId === "string"
        ? event.blockId
        : null;
      applyBlockSelection(blockId, "blockly");
      return;
    }
    if (
      event.type === Blockly.Events.BLOCK_CHANGE &&
      "name" in event &&
      event.name === "RM_TYPE" &&
      "blockId" in event &&
      typeof event.blockId === "string"
    ) {
      const block = workspace.getBlockById(event.blockId);
      const next = String((event as { newValue?: unknown }).newValue ?? "");
      if (block && (isEventFamilyType(next) || next === "EVENT")) {
        withBlocklyUndoGroup(() => applyEventRmType(block, next));
      } else if (block && (isItemStructureFamilyType(next) || next === "ITEM_STRUCTURE")) {
        withBlocklyUndoGroup(() => applyItemStructureRmType(block, next));
      }
    }
    if (event.type !== Blockly.Events.FINISHED_LOADING && !event.isUiEvent) {
      refreshWorkspaceConstraints(workspace);
    }
    if (event.type === Blockly.Events.FINISHED_LOADING || event.isUiEvent) return;
    if (suppressBlocklyModelSync || applyingDocumentUndo) return;
    if (!isSemanticBlocklyEvent(event)) return;
    separateContextMapFromProductTree(workspace);
    lastSemanticEventSummary = summarizeBlocklyEvent(event);
    persistBlocklyCanvas({ summary: lastSemanticEventSummary });
  });

  installAgentBridge({
    controller,
    flushLocal: () => commitPendingUiChange(),
    applyRemote: applyAgentBundle,
    onBaseline: () => {
      markCommitted();
    },
    onLeases: (leases, humanWins) => {
      showLeases(leases);
      showHumanWins(humanWins);
    },
    onActivity: (activity) => {
      if (activity?.displayName) lastAgentAuthor = activity.displayName;
      if (!activity) return;
      updateAgentObserverActivity(activity);
      pulseAgentActivity(activity);
    },
  });

  installLeaseChip();
  installLeaseWarning();
  const followCheckbox = document.getElementById("chk-follow-agent") as HTMLInputElement | null;
  if (followCheckbox) {
    followCheckbox.checked = followActiveAgent;
    followCheckbox.addEventListener("change", () => {
      followActiveAgent = followCheckbox.checked;
      localStorage.setItem("intehr-follow-agent", followActiveAgent ? "1" : "0");
    });
  }
}

function activeTreeHighlight(s: ReturnType<WorkbenchController["getState"]>): TreeHighlightState {
  return ephemeralTreeHighlight ?? s.treeHighlight;
}

function handleTreeHighlight(
  syncPath: string | null,
  origin: "schema" | "instance",
  persist = false,
): void {
  if (syncPath === null) {
    if (ephemeralTreeHighlight?.origin !== origin) return;
    ephemeralTreeHighlight = null;
  } else if (persist) {
    ephemeralTreeHighlight = null;
    controller.setTreeHighlight(syncPath, origin);
  } else {
    ephemeralTreeHighlight = { syncPath, origin };
  }
  applyTreeHighlights(
    schemaTreeEl,
    exampleTreeEl,
    activeTreeHighlight(controller.getState()),
  );
}

function treeHighlightOptions() {
  const messages = uiChrome();
  return {
    onHighlight: (syncPath: string | null, origin: "schema" | "instance") => {
      handleTreeHighlight(syncPath, origin, false);
    },
    rmOptionalToggleLabel: (action: "show" | "hide", name: string) =>
      formatMessage(
        action === "show" ? messages.sourceRmShowOptional : messages.sourceRmHideOptional,
        { name },
      ),
  };
}

let lastBlocklyPointerAltKey = false;
let lastClickToMapBind: {
  at: number;
  path: string;
  mode: "full-blockly" | "scoped-blockly" | "treemap";
  beforeCanonical: BlocklyWorkspaceJson | null;
  prevUndoLen: number;
} | null = null;

function revertRecentClickToMapBind(): void {
  const rec = lastClickToMapBind;
  lastClickToMapBind = null;
  if (!rec) return;
  controller.clearListening();
  if (rec.mode === "treemap" && rec.beforeCanonical) {
    updateCanonicalStateAndSync(rec.beforeCanonical);
    enterTreemapMode(rec.beforeCanonical, { keepZoom: true });
    return;
  }
  const currentUndoLen = () => workspace.getUndoStack?.()?.length ?? 0;
  if (currentUndoLen() > rec.prevUndoLen) {
    workspace.undo(false);
    refreshUndoButtons();
    controller.clearListening();
    return;
  }
  const tryUndo = (attemptsLeft: number) => {
    if (currentUndoLen() > rec.prevUndoLen) {
      workspace.undo(false);
      refreshUndoButtons();
      controller.clearListening();
      return;
    }
    if (attemptsLeft > 0) {
      setTimeout(() => tryUndo(attemptsLeft - 1), 16);
    }
  };
  requestAnimationFrame(() => setTimeout(() => tryUndo(12), 0));
}
let treemapSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function focusPrimaryClinicalRootInViewport(ws: Blockly.WorkspaceSvg): void {
  if (!ws || typeof ws.getTopBlocks !== "function" || typeof ws.scroll !== "function") return;
  const primary = ws.getTopBlocks(false).find((b) =>
    b.type !== "default_context_map" &&
    b.type !== "conversion_start" &&
    b.type !== "maps_create_with"
  );
  if (!primary) return;
  const xy = primary.getRelativeToSurfaceXY?.();
  if (!xy) return;
  const metrics = ws.getMetrics?.();
  if (!metrics) return;
  const scale = ws.scale || 1;
  // Scroll gently so the primary clinical root (e.g. COMPOSITION) sits near top-left
  // rather than leaving the initial viewport parked on Default context map alone.
  const targetLeft = Math.max(0, xy.x * scale - 20);
  const targetTop = Math.max(0, xy.y * scale - 20);
  try {
    ws.scroll(-targetLeft, -targetTop);
  } catch {
    // Headless workspaces or mock metrics skip scrolling.
  }
}

function handleSourceSelection(
  path: string,
  format: string,
  event?: { shiftKey?: boolean; detail?: number; target?: EventTarget | null },
): void {
  if (
    lastClickToMapBind &&
    lastClickToMapBind.path === path &&
    ((event?.detail ?? 0) >= 2 || performance.now() - lastClickToMapBind.at < 500)
  ) {
    revertRecentClickToMapBind();
    const row = (event?.target as HTMLElement | null)?.closest<HTMLElement>(".tree-row") ??
      Array.from(
        document.querySelectorAll<HTMLElement>("#example-tree .tree-row, #schema-tree .tree-row"),
      ).find((el) => el.dataset.path === path) ??
      null;
    if (row) fillCenterSearchFromSourceRow(row);
    return;
  }
  if (editorMode === "treemap" && treemapPopover?.isOpen()) {
    const xpath = getSourceFormatHandler(format).pathToExpression(path);
    if (treemapPopover.applySourceFromClick(xpath)) {
      recordRecentSourcePath(xpath);
      return;
    }
  }
  const selected = selectedBlockId
    ? workspace.getBlockById(selectedBlockId)
    : (Blockly.getSelected?.() as ReturnType<typeof workspace.getBlockById>);
  if (selected && isHandlebarsInsertTarget(selected)) {
    const xpath = getSourceFormatHandler(format).pathToExpression(path);
    if (insertHandlebarsPathAtSelection(selected, xpath, Boolean(event?.shiftKey))) {
      recordRecentSourcePath(xpath);
      persistBlocklyCanvas({ summary: "Insert Handlebars path" });
      return;
    }
  }
  const state = controller.getState();
  if (state.listeningSourceBlockId) {
    const mode = editorMode;
    const beforeCanonical = mode === "treemap" && canonicalBlocklyState
      ? structuredClone(canonicalBlocklyState)
      : null;
    const prevUndoLen = workspace.getUndoStack?.()?.length ?? 0;
    fillListeningSourceQuery(state.listeningSourceBlockId, path, format);
    recordRecentSourcePath(getSourceFormatHandler(format).pathToExpression(path));
    lastClickToMapBind = {
      at: performance.now(),
      path,
      mode,
      beforeCanonical,
      prevUndoLen,
    };
    return;
  }
  const armedSlot = state.listeningSlotId;
  const mode = editorMode;
  const beforeCanonical = armedSlot && mode === "treemap" && canonicalBlocklyState
    ? structuredClone(canonicalBlocklyState)
    : null;
  const prevUndoLen = armedSlot ? (workspace.getUndoStack?.()?.length ?? 0) : 0;
  controller.bindFromNode(path, format);
  if (armedSlot) {
    const boundExpr = getSourceFormatHandler(format).pathToExpression(path);
    recordRecentSourcePath(boundExpr);
    const bindRec = {
      at: performance.now(),
      path,
      mode,
      beforeCanonical,
      prevUndoLen,
    };
    lastClickToMapBind = bindRec;
    if (mappingRunActive || getAdvanceAfterMapSetting()) {
      const boundSlotId = armedSlot;
      globalThis.setTimeout(() => {
        if (lastClickToMapBind !== bindRec) return;
        if (mappingRunActive || getAdvanceAfterMapSetting()) {
          stepToNextUnmappedAfterBind(boundSlotId);
        }
      }, 280);
    }
  }
}

function syncHandlebarsClickHint(): void {
  const hint = document.getElementById("handlebars-click-hint");
  if (!hint) return;
  const selected = selectedBlockId ? workspace.getBlockById(selectedBlockId) : null;
  hint.hidden = !isHandlebarsInsertTarget(selected);
}

type EditorMode = "full-blockly" | "treemap" | "scoped-blockly";
let editorMode: EditorMode = "full-blockly";
let canonicalBlocklyState: BlocklyWorkspaceJson | null = null;
let canonicalDocIndex: DocumentIndex | null = null;
let activeSliceHandle: SliceHandle | null = null;
let treemapRenderer: TreemapRenderer | null = null;
let treemapPopover: InlinePopoverController | null = null;
let treemapContextMenu: TreemapContextMenuController | null = null;
let treemapZoomRootId: string | null = null;
let treemapQuery = "";
let treemapSearchMode: SemanticSearchMode = "lexical";
let treemapSemanticScores: Map<string, number> | null = null;
let treemapSemanticReqToken = 0;
let treemapSemanticTimer: ReturnType<typeof setTimeout> | null = null;
let treemapSearchSort: TreemapSearchSort = "relevance";
let treemapSearchHits: TreemapSearchHit[] = [];
let treemapActiveHitIdx = 0;
let treemapStatusFilter: TreemapStatusFilter = "all";
let treemapOuterLayout: TreemapOuterLayout = "columns";
let treemapMaxDepth = Infinity;
let treemapSelectedBlockId: string | null = null;
let lastScopedTargetId: string | null = null;

/**
 * Pick the most suitable block id to open in Scoped Blockly from the top bar:
 * currently zoomed Treemap container → selected tile → active/last scoped slice →
 * first top-level child of the composition → composition root.
 */
function resolveScopedBlocklyTargetId(index: DocumentIndex | null = canonicalDocIndex): string | null {
  const rootId = index?.primaryRootId ?? index?.compositionId ?? null;
  if (!index || !rootId) return null;
  if (
    treemapZoomRootId &&
    treemapZoomRootId !== rootId &&
    index.nodes.has(treemapZoomRootId)
  ) {
    return treemapZoomRootId;
  }
  if (treemapSelectedBlockId && index.nodes.has(treemapSelectedBlockId)) {
    return treemapSelectedBlockId;
  }
  if (activeSliceHandle?.targetBlockId && index.nodes.has(activeSliceHandle.targetBlockId)) {
    return activeSliceHandle.targetBlockId;
  }
  if (lastScopedTargetId && index.nodes.has(lastScopedTargetId)) {
    return lastScopedTargetId;
  }
  const rootNode = index.nodes.get(rootId);
  if (rootNode && rootNode.children.length > 0) {
    return rootNode.children[0];
  }
  return rootId;
}

type SchemaTreeLike = {
  path?: string;
  name?: string;
  type?: string;
  description?: string;
  value?: unknown;
  sampleValue?: unknown;
  children?: unknown[];
};

function collectSourceFieldOptions(): SourceFieldOption[] {
  const s = controller.getState();
  const byExpr = new Map<string, SourceFieldOption>();
  const walk = (
    node: SchemaTreeLike | null | undefined,
    format: string | null,
    parents: string[],
  ) => {
    if (!node) return;
    const isRoot = !node.path || node.path === "$" || node.path === "/";
    if (!isRoot && node.path) {
      const expr = format ? getSourceFormatHandler(format).pathToExpression(node.path) : node.path;
      if (expr) {
        const rawSample = node.value ?? node.sampleValue;
        const sampleStr =
          rawSample !== undefined && rawSample !== null && typeof rawSample !== "object"
            ? String(rawSample).trim()
            : "";
        const existing = byExpr.get(expr);
        if (!existing) {
          byExpr.set(expr, {
            path: expr,
            label: node.name || expr,
            type: node.type,
            description: node.description,
            parentLabels: parents.length > 0 ? [...parents] : undefined,
            sampleValues: sampleStr ? [sampleStr] : undefined,
          });
        } else {
          if (!existing.description && node.description) existing.description = node.description;
          if (!existing.type && node.type) existing.type = node.type;
          if (sampleStr) {
            const list = existing.sampleValues ?? [];
            if (!list.includes(sampleStr) && list.length < 4) {
              existing.sampleValues = [...list, sampleStr];
            }
          }
        }
      }
    }
    const nextParents = !isRoot && node.name ? [...parents, node.name] : parents;
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        walk(child as SchemaTreeLike, format, nextParents);
      }
    }
  };
  walk(s.schemaTree as unknown as SchemaTreeLike, s.schemaFormat || null, []);
  walk(
    s.exampleTree as unknown as SchemaTreeLike,
    s.activeExample?.format || s.schemaFormat || null,
    [],
  );
  return canonicalizeSourceFields([...byExpr.values()]);
}

function workspaceLanguagePriority(): string[] {
  const s = controller.getState();
  const langs = [
    s.modelLanguage,
    s.settings.display?.targetLabelLang,
    s.settings.display?.sourceLabelLang,
    ...(s.settings.sourceLanguages ?? []),
    ...s.targetLanguages,
  ].filter((l): l is string => typeof l === "string" && l.trim().length > 0);
  return [...new Set(langs)];
}

interface SkeletonSemanticMeta {
  description?: string;
  primaryName?: string;
  alternateLabels?: string[];
  units?: string[];
}

function buildSkeletonSemanticMetaMap(): Map<string, SkeletonSemanticMeta> {
  const s = controller.getState();
  const skelBySlot = new Map<string, SkeletonSemanticMeta>();
  const collectUnits = (n: (typeof s.skeleton)[number]): string[] => {
    const out: string[] = [];
    const push = (u?: string) => {
      const cleaned = u?.trim();
      if (cleaned && !out.includes(cleaned)) out.push(cleaned);
    };
    push(n.fixedFields?.units);
    for (const u of n.allowedUnits ?? []) push(u);
    if (n.rmType === "ELEMENT" && n.children?.length) {
      for (const child of n.children) {
        if (child.rmAttribute === "value" || child.kind === "value") {
          push(child.fixedFields?.units);
          for (const u of child.allowedUnits ?? []) push(u);
        }
      }
    }
    return out;
  };
  const walkSkel = (nodes: typeof s.skeleton) => {
    for (const n of nodes) {
      if (n.slotId) {
        const units = collectUnits(n);
        const desc = n.archetypeDescription || n.documentation;
        skelBySlot.set(n.slotId.replace(/\/{2,}/g, "/"), {
          description: desc,
          primaryName: n.primaryName,
          alternateLabels: n.alternateLabels,
          units: units.length > 0 ? units : undefined,
        });
      }
      if (n.children?.length) walkSkel(n.children);
    }
  };
  walkSkel(s.skeleton);
  return skelBySlot;
}

/** Collect metadata-rich target nodes from the canonical index + skeleton for EmbeddingGemma indexing (#399). */
function collectSemanticTargetNodes(): SemanticNodeInput[] {
  if (!canonicalDocIndex) return [];
  const s = controller.getState();
  const skelBySlot = buildSkeletonSemanticMetaMap();

  const out: SemanticNodeInput[] = [];
  for (const node of canonicalDocIndex.nodes.values()) {
    if (node.id === canonicalDocIndex.primaryRootId) continue;
    const trail = buildBreadcrumbTrail(canonicalDocIndex, node.id)
      .slice(1, -1)
      .map((c) => c.label)
      .filter(Boolean);
    const meta = node.slotId ? skelBySlot.get(node.slotId.replace(/\/{2,}/g, "/")) : undefined;
    const localizedLabels: Record<string, string> = {};
    if (s.modelLanguage) localizedLabels[s.modelLanguage] = node.label;
    if (meta?.primaryName && meta.primaryName !== node.label) {
      localizedLabels["primary"] = meta.primaryName;
    }
    if (meta?.alternateLabels?.length) {
      meta.alternateLabels.forEach((alt, idx) => {
        if (alt && alt !== node.label && alt !== meta.primaryName) {
          localizedLabels[`alt_${idx}`] = alt;
        }
      });
    }
    out.push({
      id: node.id,
      path: node.slotId || node.archetypeNodeId || node.label,
      label: node.label,
      localizedLabels: Object.keys(localizedLabels).length > 0 ? localizedLabels : undefined,
      parentLabels: trail,
      containingAttribute: node.parentInput ? node.parentInput.replace(/^ATTR_/i, "") : undefined,
      rmType: node.valueRmType || node.rmType,
      units: meta?.units,
      description: meta?.description,
    });
  }
  return out;
}

function setTreemapSemanticStatus(text: string | null, isError = false): void {
  const el = document.getElementById("treemap-semantic-status");
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("tm-semantic-status--err");
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.title = text;
  el.classList.toggle("tm-semantic-status--err", isError);
}

function syncTreemapSearchNav(panToActive = false): string | null {
  const navEl = document.getElementById("treemap-search-nav");
  const countEl = document.getElementById("treemap-hit-count");
  const prevBtn = document.getElementById("treemap-hit-prev") as HTMLButtonElement | null;
  const nextBtn = document.getElementById("treemap-hit-next") as HTMLButtonElement | null;
  const sortBtn = document.getElementById("treemap-hit-sort") as HTMLButtonElement | null;
  const q = treemapQuery.trim();
  if (!q || !canonicalDocIndex) {
    treemapSearchHits = [];
    treemapActiveHitIdx = 0;
    if (navEl) navEl.hidden = true;
    return null;
  }
  const s = controller.getState();
  const sparseFullSkeleton = s.scaffoldMode === "sparse" ? s.skeleton : null;
  const filteredTree = buildTreemapHierarchy(canonicalDocIndex, {
    zoomRootId: treemapZoomRootId,
    sparseFullSkeleton,
    filter: {
      query: treemapQuery,
      statusFilter: treemapStatusFilter,
      searchMode: treemapSearchMode,
      semanticScores: treemapSemanticScores ?? undefined,
    },
  });
  treemapSearchHits = collectTreemapSearchHits(filteredTree, {
    query: treemapQuery,
    statusFilter: treemapStatusFilter,
    searchMode: treemapSearchMode,
    semanticScores: treemapSemanticScores ?? undefined,
    sort: treemapSearchSort,
  });
  if (treemapSearchHits.length === 0) {
    treemapActiveHitIdx = 0;
  } else {
    treemapActiveHitIdx = ((treemapActiveHitIdx % treemapSearchHits.length) + treemapSearchHits.length) %
      treemapSearchHits.length;
  }
  const activeHit = treemapSearchHits[treemapActiveHitIdx] ?? null;

  if (navEl) navEl.hidden = false;
  if (countEl) {
    countEl.textContent = treemapSearchHits.length > 0
      ? `${treemapActiveHitIdx + 1} / ${treemapSearchHits.length}`
      : "0 / 0";
  }
  const navDisabled = treemapSearchHits.length <= 1;
  if (prevBtn) prevBtn.disabled = navDisabled;
  if (nextBtn) nextBtn.disabled = navDisabled;
  if (sortBtn) {
    sortBtn.dataset.sort = treemapSearchSort;
    sortBtn.textContent = treemapSearchSort === "relevance" ? "★ Best" : "↕ Doc";
    sortBtn.title = treemapSearchSort === "relevance"
      ? "Hit order: Best match first — click for Document order"
      : "Hit order: Document order — click for Best match first";
  }
  if (panToActive && activeHit) {
    treemapRenderer?.focusTile(activeHit.id);
  }
  return activeHit?.id ?? null;
}

function stepTreemapSearchHit(delta: number): void {
  if (treemapSearchHits.length === 0) return;
  treemapActiveHitIdx =
    ((treemapActiveHitIdx + delta) % treemapSearchHits.length + treemapSearchHits.length) %
    treemapSearchHits.length;
  syncTreemapSearchNav(true);
}

/**
 * Fill the center search bar (Treemap search or Blockly find) from a
 * double-clicked Source Schema / Example Instance row.
 */
function fillCenterSearchFromSourceRow(row: HTMLElement): void {
  const nameText = (
    row.querySelector<HTMLElement>(".tree-name")?.textContent ??
      row.querySelector<HTMLElement>(".tree-label")?.textContent ??
      ""
  ).trim();
  const pathAttr = row.dataset.path ?? "";
  const humanize = (s: string) =>
    s
      .replace(/^\$\.?/, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const rawLeaf = nameText || pathAttr.split(/[/.]+/).at(-1) || "";
  let query = humanize(rawLeaf);
  if (!query) return;

  // If the clicked leaf is generic (e.g. `value`, `rate`, `code`, `text`, `id`),
  // include its nearest parent segment from the path so the search is meaningful.
  const genericSet = new Set(["value", "rate", "code", "text", "name", "id", "unit", "units", "type"]);
  if (genericSet.has(query.toLowerCase()) && pathAttr) {
    const segs = pathAttr
      .replace(/^\$\.?/, "")
      .replace(/\[[^\]]*\]/g, "")
      .split(/[/.]+/)
      .map(humanize)
      .filter(Boolean);
    if (segs.length >= 2) {
      query = `${segs[segs.length - 2]} ${segs[segs.length - 1]}`;
    }
  }

  if (editorMode === "treemap") {
    const searchInput = document.getElementById("treemap-search") as HTMLInputElement | null;
    if (!searchInput) return;
    searchInput.value = query;
    treemapQuery = query;
    treemapActiveHitIdx = 0;
    if (treemapSearchMode !== "lexical") {
      treemapSemanticScores = null;
      scheduleTreemapSemanticSearch(true);
    }
    renderTreemapAndModeBar();
    searchInput.focus();
    searchInput.select();
  } else {
    const find = paneFinds["mapping-canvas"];
    find?.open();
    const input = document.querySelector<HTMLInputElement>(
      '.pane-find-panel[data-pane-find="mapping-canvas"] .pane-find-input',
    );
    if (input) {
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      input.select();
    }
  }
}

function scheduleTreemapSemanticSearch(immediate = false): void {
  if (treemapSemanticTimer !== null) {
    clearTimeout(treemapSemanticTimer);
    treemapSemanticTimer = null;
  }
  const q = treemapQuery.trim();
  if (treemapSearchMode === "lexical" || !q) {
    treemapSemanticReqToken++;
    treemapSemanticScores = null;
    setTreemapSemanticStatus(null);
    return;
  }
  const myToken = ++treemapSemanticReqToken;
  const run = async () => {
    if (myToken !== treemapSemanticReqToken || treemapSearchMode === "lexical") return;
    const nodes = collectSemanticTargetNodes();
    if (nodes.length === 0) {
      treemapSemanticScores = null;
      setTreemapSemanticStatus(null);
      return;
    }
    const index = getSharedSemanticIndex();
    const langs = workspaceLanguagePriority();
    setTreemapSemanticStatus("⏳ Loading EmbeddingGemma…");
    try {
      await index.ensureIndexed("treemap-target", nodes, langs, (p) => {
        if (myToken !== treemapSemanticReqToken) return;
        if (!p.cached && p.phase !== "ready") {
          setTreemapSemanticStatus(p.message);
        }
      });
      if (myToken !== treemapSemanticReqToken) return;
      const hits = await index.search("treemap-target", q, {
        limit: 30,
        minScore: 0.25,
        onProgress: (p) => {
          if (myToken !== treemapSemanticReqToken) return;
          if (!p.cached && p.phase !== "ready") {
            setTreemapSemanticStatus(p.message);
          }
        },
      });
      if (myToken !== treemapSemanticReqToken) return;
      const scores = new Map<string, number>();
      for (const h of hits) scores.set(h.id, h.likelihoodPct);
      treemapSemanticScores = scores;
      treemapActiveHitIdx = 0;
      setTreemapSemanticStatus(null);
      renderTreemapAndModeBar();
      const firstHit = treemapSearchHits[0];
      if (firstHit) treemapRenderer?.focusTile(firstHit.id);
    } catch (err) {
      if (myToken !== treemapSemanticReqToken) return;
      treemapSemanticScores = null;
      setTreemapSemanticStatus(
        err instanceof Error ? err.message : "Semantic search error",
        true,
      );
    }
  };
  if (immediate) {
    void run();
  } else {
    treemapSemanticTimer = setTimeout(() => {
      treemapSemanticTimer = null;
      void run();
    }, 240);
  }
}

/** Local EmbeddingGemma semantic search over Source Schema or Target Schema tree rows (#399). */
async function semanticTreeSearch(
  paneKind: "source-schema" | "target-schema",
  query: string,
  units: readonly Text[],
  onProgress: (message: string) => void,
): Promise<Array<{ unitIndex: number; scorePct: number }>> {
  // Deduplicate by `.tree-row` so each schema node is embedded once, keeping its first Text unit index.
  const nodes: SemanticNodeInput[] = [];
  const unitByRowId = new Map<string, number>();
  const seenRows = new Set<Element>();

  const skelBySlot = paneKind === "target-schema" ? buildSkeletonSemanticMetaMap() : null;

  units.forEach((textNode, idx) => {
    const row = textNode.parentElement?.closest(".tree-row") as HTMLElement | null;
    if (!row || seenRows.has(row)) return;
    seenRows.add(row);
    const labelEl = row.querySelector<HTMLElement>(".tree-label");
    const nameEl = labelEl?.querySelector<HTMLElement>(".tree-name");
    const labelText = (nameEl?.textContent ?? labelEl?.textContent ?? textNode.nodeValue ?? "").trim();
    if (!labelText) return;
    const titleMeta = labelEl?.title?.trim() ?? "";
    const pathAttr = row.dataset.path || row.dataset.slotId || row.dataset.xpath || "";
    const rmTypeAttr = row.dataset.rmType || row.dataset.type || "";
    const rowId = pathAttr || `${paneKind}:${idx}`;
    unitByRowId.set(rowId, idx);

    const isSyntheticRm = row.classList.contains("tree-row-rm-mandatory") ||
      row.classList.contains("tree-row-rm-optional");
    // Skip low-level openEHR RM plumbing attributes so searching "Comment" or
    // "Pulse" jumps to the clinical node instead of `archetype_node_id`.
    if (
      /^(archetype_node_id|archetype_details|uid|links|feeder_audit|null_flavour|null_reason)$/i
        .test(labelText)
    ) {
      return;
    }

    // Collect ancestor labels from enclosing wrapper `<div>`s (`wrap > .tree-row`)
    // for real clinical/schema nodes (not synthetic RM metadata rows or bare RM `name`).
    const parentLabels: string[] = [];
    if (!isSyntheticRm && labelText.toLowerCase() !== "name") {
      let wrap: HTMLElement | null = row.parentElement;
      while (wrap && wrap.parentElement) {
        const parentWrap: HTMLElement | null = wrap.parentElement;
        if (!parentWrap || parentWrap.classList.contains("tree-root")) break;
        const parentRow = parentWrap.querySelector<HTMLElement>(":scope > .tree-row");
        if (parentRow && parentRow !== row) {
          const pName = parentRow.querySelector<HTMLElement>(".tree-name")?.textContent?.trim() ??
            parentRow.querySelector<HTMLElement>(".tree-label")?.textContent?.trim();
          if (pName && pName !== labelText) parentLabels.unshift(pName);
        }
        wrap = parentWrap;
      }
    }

    const skelMeta = skelBySlot && pathAttr
      ? skelBySlot.get(pathAttr.replace(/\/{2,}/g, "/"))
      : undefined;

    nodes.push({
      id: rowId,
      path: pathAttr || labelText,
      label: labelText,
      parentLabels: parentLabels.length > 0 ? parentLabels : undefined,
      rmType: rmTypeAttr || undefined,
      units: skelMeta?.units,
      description: skelMeta?.description || (titleMeta && titleMeta !== labelText ? titleMeta : undefined),
    });
  });

  if (nodes.length === 0) return [];
  const index = getSharedSemanticIndex();
  const langs = workspaceLanguagePriority();
  await index.ensureIndexed(`tree-${paneKind}`, nodes, langs, (p) => onProgress(p.message));
  const hits = await index.search(`tree-${paneKind}`, query, {
    limit: 20,
    minScore: 0.25,
    onProgress: (p) => onProgress(p.message),
  });
  const out: Array<{ unitIndex: number; scorePct: number }> = [];
  for (const h of hits) {
    const unitIndex = unitByRowId.get(h.id);
    if (unitIndex !== undefined) {
      out.push({ unitIndex, scorePct: h.likelihoodPct });
    }
  }
  return out;
}

/** Collect active output validation error paths so Treemap tiles highlight live validation failures. */
function currentValidationErrorIds(
  s: ReturnType<WorkbenchController["getState"]> = controller.getState(),
): ReadonlySet<string> | undefined {
  const validation = s.activeExample ? s.outputValidations[s.activeExample.id] : undefined;
  if (!validation?.applicable || validation.valid || !validation.messages.length) {
    return undefined;
  }
  const out = new Set<string>();
  for (const msg of validation.messages) {
    if (msg.severity === "warning" || msg.severity === "info") continue;
    if (msg.path && msg.path !== "/") out.add(msg.path);
  }
  return out.size > 0 ? out : undefined;
}

function getCanonicalBlocklyState(): Record<string, unknown> {
  if (editorMode === "scoped-blockly" && canonicalBlocklyState && activeSliceHandle && workspace) {
    const sliceJson = Blockly.serialization.workspaces.save(workspace) as BlocklyWorkspaceJson;
    if (sliceJson.blocks?.blocks?.length) {
      return graftSlice(canonicalBlocklyState, activeSliceHandle, sliceJson) as Record<string, unknown>;
    }
    return canonicalBlocklyState as Record<string, unknown>;
  }
  if (editorMode === "treemap" && canonicalBlocklyState) {
    return canonicalBlocklyState as Record<string, unknown>;
  }
  return workspace ? (Blockly.serialization.workspaces.save(workspace) as Record<string, unknown>) : {};
}

function updateCanonicalStateAndSync(
  nextCanonical: BlocklyWorkspaceJson,
  options?: { notify?: boolean; summary?: string },
): void {
  const s = controller.getState();
  canonicalBlocklyState = nextCanonical;
  canonicalDocIndex = indexDocument(canonicalBlocklyState, currentValidationErrorIds(s));
  const signatureBefore = blocklySlotSignature;
  const derived = extractModelFromBlocklyJson(canonicalBlocklyState, s.skeleton);
  controller.syncFromBlockly(
    canonicalBlocklyState,
    derived.slots,
    derived.loops,
    derived.optionalRm,
    {
      notify: false,
      targetSignature: derived.targetSignature,
      unsupported: derived.unsupported,
      sheetNames: derived.sheetNames,
      instanceEncodings: derived.instanceEncodings,
      functions: derived.functions,
      includes: derived.includes,
    },
  );
  const after = controller.getState();
  const signatureAfter = slotSignatureFrom(after.model.slots, after.model.loops ?? []);
  blocklySlotSignature = signatureAfter;
  refreshMappingSpecView(canonicalBlocklyState);
  if (editorMode === "treemap") renderTreemapAndModeBar();
  // Commit every Treemap / Scoped canonical edit (including AI draft Accept/Reject whose
  // slot expression string did not change) to the attributed undo history before refreshing buttons.
  const forceCommit = signatureBefore === signatureAfter && Boolean(options?.summary);
  if (signatureBefore !== signatureAfter || forceCommit) {
    void commitPendingUiChange(options?.summary ?? "Edit mapping", forceCommit ? { force: true } : undefined);
  }
  refreshUndoButtons();
  if (options?.notify !== false) controller.notifyChange();
}

function applyCanonicalFieldEdit(blockId: string, field: string, value: string): void {
  if (!canonicalBlocklyState) return;
  try {
    const next = setFieldInBlocklyJson(canonicalBlocklyState, blockId, field, value);
    updateCanonicalStateAndSync(next, { summary: "Edit mapping spec field" });
  } catch {
    // Block id not present in canonical state.
  }
}

let pulseCrumbId: string | null = null;
let switchingFullCanvas = false;

type AnimationSetting = "system" | "on" | "off";
const ANIMATIONS_STORAGE_KEY = "intehrgrator.animations";

function getAnimationSetting(): AnimationSetting {
  try {
    const raw = localStorage.getItem(ANIMATIONS_STORAGE_KEY);
    if (raw === "system" || raw === "on" || raw === "off") return raw;
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return "system";
}

function systemPrefersReducedMotion(): boolean {
  return typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function areAnimationsEnabled(): boolean {
  const mode = getAnimationSetting();
  if (mode === "on") return true;
  if (mode === "off") return false;
  return !systemPrefersReducedMotion();
}

function applyAnimationSetting(): void {
  const enabled = areAnimationsEnabled();
  document.documentElement.dataset.animations = enabled ? "on" : "off";
  const statusEl = document.getElementById("settings-reduce-motion-status");
  if (statusEl) {
    statusEl.textContent = systemPrefersReducedMotion()
      ? "System: reduce motion is ON"
      : "System: reduce motion is OFF";
  }
  const mode = getAnimationSetting();
  document.querySelectorAll<HTMLInputElement>('input[name="settings-animations"]').forEach((input) => {
    input.checked = input.value === mode;
  });
}

function animateCrumbFly(fromRect: DOMRect | null | undefined, toRect: DOMRect | null | undefined): void {
  if (!fromRect || !toRect) return;
  if (!areAnimationsEnabled()) return;
  const pill = document.createElement("div");
  pill.className = "tm-fly-pill";
  pill.style.left = `${fromRect.left}px`;
  pill.style.top = `${fromRect.top}px`;
  pill.style.width = `${Math.max(24, fromRect.width)}px`;
  pill.style.height = `${Math.max(16, Math.min(fromRect.height, 26))}px`;
  pill.style.opacity = "0.95";
  document.body.append(pill);
  // Trigger CSS transition on next frame.
  requestAnimationFrame(() => {
    pill.style.left = `${toRect.left}px`;
    pill.style.top = `${toRect.top}px`;
    pill.style.width = `${Math.max(24, toRect.width)}px`;
    pill.style.height = `${Math.max(16, toRect.height)}px`;
    pill.style.opacity = "0";
  });
  setTimeout(() => pill.remove(), 360);
}

function setBlocklyLoadOverlay(
  visible: boolean,
  pct = 0,
  laidOut = 0,
  total = 0,
  title?: string,
): void {
  const overlay = document.getElementById("blockly-load-overlay");
  if (!overlay) return;
  overlay.hidden = !visible;
  if (!visible) return;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const titleEl = document.getElementById("blockly-load-title");
  const pctEl = document.getElementById("blockly-load-pct");
  const barEl = document.getElementById("blockly-load-bar");
  const countsEl = document.getElementById("blockly-load-counts");
  if (titleEl && title) titleEl.textContent = title;
  if (pctEl) pctEl.textContent = `${clamped}%`;
  if (barEl) barEl.style.width = `${clamped}%`;
  if (countsEl) {
    countsEl.textContent = total > 0 ? `${laidOut} / ${total} blocks` : `${laidOut} blocks`;
  }
}

function renderTreemapAndModeBar(): void {
  const modeSwitch = document.getElementById("editor-mode-switch");
  const modeBar = document.getElementById("editor-mode-bar");
  const btnTreemap = document.getElementById("btn-mode-treemap");
  const btnScoped = document.getElementById("btn-mode-scoped");
  const btnFull = document.getElementById("btn-mode-full");
  const breadcrumbEl = document.getElementById("treemap-breadcrumb");
  const controlsEl = document.getElementById("treemap-controls");
  const treemapHost = document.getElementById("treemap-host");
  const blocklyEl = document.getElementById("blockly-mount");

  const hasContent = Boolean(
    canonicalDocIndex?.primaryRootId ||
      canonicalDocIndex?.compositionId ||
      controller.getState().templateId,
  );
  if (modeSwitch) modeSwitch.hidden = !hasContent;
  if (modeBar) modeBar.hidden = !hasContent || editorMode === "full-blockly";
  const hasMountedRoot = Boolean(
    canonicalDocIndex?.primaryRootId || canonicalDocIndex?.compositionId,
  );
  if (hasMountedRoot && editorMode === "treemap") {
    controller.setProjectViewState({
      treemapZoomRootId,
      treemapStatusFilter,
      treemapOuterLayout,
    });
  }

  const setActive = (el: HTMLElement | null, active: boolean) => {
    if (!el) return;
    el.classList.toggle("active", active);
    el.setAttribute("aria-selected", String(active));
  };
  setActive(btnTreemap, editorMode === "treemap");
  setActive(btnScoped, editorMode === "scoped-blockly");
  setActive(btnFull, editorMode === "full-blockly");
  if (btnScoped) {
    const scopedTargetId = resolveScopedBlocklyTargetId();
    const scopedAvailable = editorMode === "scoped-blockly" ||
      Boolean(scopedTargetId) ||
      (editorMode === "full-blockly" && hasContent);
    btnScoped.hidden = !scopedAvailable;
    const scopedNode = scopedTargetId ? canonicalDocIndex?.nodes.get(scopedTargetId) : null;
    btnScoped.title = scopedNode
      ? `Open "${scopedNode.label}" in Scoped Blockly`
      : "Open current scope in Scoped Blockly";
  }

  if (treemapHost) treemapHost.hidden = editorMode !== "treemap";
  const wasBlocklyHidden = Boolean(blocklyEl?.hidden);
  if (blocklyEl) blocklyEl.hidden = editorMode === "treemap";
  if (controlsEl) controlsEl.hidden = editorMode !== "treemap";
  if (editorMode !== "treemap") {
    setTreemapHoverStatus(null);
    if (workspace) {
      if (pendingToolboxState) {
        const nextToolboxState = pendingToolboxState;
        pendingToolboxState = null;
        syncToolbox(nextToolboxState);
      }
      const svgEl = workspace.getParentSvg?.() ??
        (blocklyEl?.querySelector(":scope > .injectionDiv > svg.blocklySvg") as SVGSVGElement | null);
      const rect = svgEl?.getBoundingClientRect();
      const svgCollapsed = !rect || rect.width < 2 || rect.height < 2;
      if (wasBlocklyHidden || svgCollapsed) {
        Blockly.svgResize(workspace);
        Blockly.renderManagement?.finishQueuedRenders?.();
        requestAnimationFrame(() => {
          if (editorMode !== "treemap" && workspace) {
            Blockly.svgResize(workspace);
            Blockly.renderManagement?.finishQueuedRenders?.();
          }
        });
      }
    }
  }

  const helpersEl = document.getElementById("treemap-helpers");
  if (helpersEl) {
    if (editorMode === "treemap" && canonicalDocIndex) {
      const fnHelpers = canonicalDocIndex.helpers.filter((h) => h.kind === "function");
      const defaultsHelper = canonicalDocIndex.helpers.find((h) => h.kind === "defaults");
      const sheets = controller.getSheets();
      const hasAnyHelper = fnHelpers.length > 0 || sheets.length > 0 || Boolean(defaultsHelper);
      helpersEl.hidden = !hasAnyHelper;
      if (hasAnyHelper) {
        helpersEl.replaceChildren();
        const labelEl = document.createElement("span");
        labelEl.className = "tm-helpers-label";
        labelEl.textContent = uiChrome().treemapHelpersLabel;
        helpersEl.append(labelEl);

        for (const fn of fnHelpers) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tm-helper-chip tm-helper-chip--fn";
          chip.dataset.helperKind = "function";
          chip.dataset.helperId = fn.id;
          const sig = fn.params && fn.params.length > 0
            ? `${fn.name}(${fn.params.slice(0, 2).join(", ")}${fn.params.length > 2 ? ", …" : ""})`
            : `${fn.name}()`;
          chip.textContent = `λ ${sig}`;
          chip.title = `Open Function ${fn.name}(${(fn.params ?? []).join(", ")}) in Scoped Blockly`;
          chip.addEventListener("click", () => {
            openNodeInScopedBlockly(fn.id, { exactBlock: true });
          });
          helpersEl.append(chip);
        }

        for (const grid of sheets) {
          const isDt = grid.kind === "decision-table";
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tm-helper-chip tm-helper-chip--table";
          chip.dataset.helperKind = isDt ? "decision-table" : "sheet";
          chip.dataset.helperName = grid.name;
          chip.textContent = `⊞ ${grid.name}`;
          chip.title = isDt
            ? `Open Decision table "${grid.name}" in Tables & Sheets`
            : `Open Sheet "${grid.name}" in Tables & Sheets`;
          chip.addEventListener("click", () => {
            showTextView("sheets");
            sheetsPanel?.showSheet(grid.name, isDt ? "decision-table" : "sheet", {
              highlight: true,
              create: false,
            });
            flashSheetsChrome();
          });
          helpersEl.append(chip);
        }

        if (defaultsHelper) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tm-helper-chip tm-helper-chip--def";
          chip.dataset.helperKind = "defaults";
          chip.dataset.helperId = defaultsHelper.id;
          chip.textContent = `⚙ ${uiChrome().treemapHelperDefaults}`;
          chip.title = "Open Default context map in Scoped Blockly";
          chip.addEventListener("click", () => {
            openNodeInScopedBlockly(defaultsHelper.id, { exactBlock: true });
          });
          helpersEl.append(chip);
        }

        const addFnBtn = document.createElement("button");
        addFnBtn.type = "button";
        addFnBtn.className = "tm-helper-chip tm-helper-chip--add";
        addFnBtn.dataset.helperAction = "add-function";
        addFnBtn.textContent = uiChrome().treemapHelperAddFn;
        addFnBtn.title = "Create a new Function and edit it in Scoped Blockly";
        addFnBtn.addEventListener("click", () => {
          createNewFunctionInScopedBlockly();
        });
        helpersEl.append(addFnBtn);
      }
    } else {
      helpersEl.hidden = true;
    }
  }

  if (breadcrumbEl) {
    if (canonicalDocIndex && (editorMode === "treemap" || editorMode === "scoped-blockly")) {
      const focusId = editorMode === "scoped-blockly"
        ? (activeSliceHandle?.targetBlockId ?? null)
        : treemapZoomRootId;
      const activeHelper = editorMode === "scoped-blockly" && focusId
        ? canonicalDocIndex.helpers.find((h) => h.id === focusId)
        : undefined;
      const trail = activeHelper ? [] : buildBreadcrumbTrail(canonicalDocIndex, focusId);
      breadcrumbEl.hidden = !activeHelper && trail.length === 0;
      breadcrumbEl.replaceChildren();
      if (editorMode === "scoped-blockly") {
        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "tm-back-btn";
        backBtn.textContent = uiChrome().treemapBack;
        backBtn.addEventListener("click", () => {
          const updated = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
          enterTreemapMode(updated, { keepZoom: true });
        });
        breadcrumbEl.append(backBtn);
      }
      if (activeHelper) {
        const sep = document.createElement("span");
        sep.className = "tm-crumb-sep";
        sep.textContent = "›";
        const tag = document.createElement("span");
        tag.className = "tm-crumb-btn tm-crumb-btn--helper";
        tag.textContent = activeHelper.kind === "function"
          ? `λ ${activeHelper.name}()`
          : `⚙ ${uiChrome().treemapHelperDefaults}`;
        breadcrumbEl.append(sep, tag);
      }
      trail.forEach((crumb, idx) => {
        if (idx > 0) {
          const sep = document.createElement("span");
          sep.className = "tm-crumb-sep";
          sep.textContent = "›";
          breadcrumbEl.append(sep);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tm-crumb-btn";
        btn.dataset.crumbId = crumb.id;
        if (pulseCrumbId && pulseCrumbId === crumb.id) {
          btn.classList.add("tm-crumb-btn--pulse");
        }
        btn.textContent = crumb.label;
        btn.title = `${crumb.label} (${crumb.rmType})`;
        btn.addEventListener("click", () => {
          const fromRect = btn.getBoundingClientRect();
          const updated = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
          const nextZoom = idx === 0 ? null : crumb.id;
          const changed = nextZoom !== treemapZoomRootId || editorMode !== "treemap";
          treemapZoomRootId = nextZoom;
          pulseCrumbId = crumb.id;
          enterTreemapMode(updated, { keepZoom: true });
          if (changed) {
            treemapRenderer?.animateZoom("out");
            const hostRect = document.getElementById("treemap-host")?.getBoundingClientRect();
            if (hostRect) {
              animateCrumbFly(
                fromRect,
                new DOMRect(hostRect.left + 12, hostRect.top + 12, Math.min(260, hostRect.width - 24), 26),
              );
            }
          }
        });
        breadcrumbEl.append(btn);
      });
      pulseCrumbId = null;
    } else {
      breadcrumbEl.hidden = true;
    }
  }

  if (editorMode === "treemap" && treemapRenderer && canonicalDocIndex) {
    const s = controller.getState();
    const sparseFullSkeleton = s.scaffoldMode === "sparse" ? s.skeleton : null;
    const countLogicNodes = (node: TreemapDatum | null): number => {
      if (!node) return 0;
      let total = node.isControlFlow || node.logicKind ? 1 : 0;
      for (const ch of node.children) total += countLogicNodes(ch);
      return total;
    };
    const isUnfiltered = treemapStatusFilter === "all" && !treemapQuery.trim();
    const baseTreeForCounts = buildTreemapHierarchy(canonicalDocIndex, {
      zoomRootId: treemapZoomRootId,
      sparseFullSkeleton,
    });
    const counts = baseTreeForCounts?.counts;
    if (counts) {
      const c = uiChrome();
      const errCount = counts.validationErrorLeaves ?? 0;
      if (treemapStatusFilter === "validation-error" && errCount === 0) {
        treemapStatusFilter = "all";
      }
      const chipMeta: Record<string, { label: string; count: number; hideWhenZero?: boolean }> = {
        all: { label: c.treemapFilterAll, count: counts.totalLeaves },
        "mandatory-missing": { label: c.treemapFilterMandatory, count: counts.mandatoryMissingLeaves },
        unmapped: { label: c.treemapFilterUnmapped, count: counts.unmappedLeaves },
        "ai-draft": { label: c.treemapFilterAiDraft, count: counts.aiDraftLeaves },
        mapped: { label: c.treemapFilterMapped, count: counts.mappedLeaves },
        logic: { label: c.treemapFilterLogic, count: counts.logicLeaves ?? countLogicNodes(baseTreeForCounts) },
        "validation-error": { label: c.treemapFilterErrors, count: errCount, hideWhenZero: true },
      };
      document.querySelectorAll<HTMLButtonElement>(".tm-filter-chip").forEach((chip) => {
        const key = chip.dataset.tmFilter ?? "all";
        const meta = chipMeta[key];
        if (!meta) return;
        chip.textContent = `${meta.label} (${meta.count})`;
        chip.classList.toggle("active", treemapStatusFilter === key);
        if (meta.hideWhenZero) chip.hidden = meta.count === 0;
      });
    }
    const depthWrap = document.getElementById("treemap-depth-wrap");
    const depthInput = document.getElementById("treemap-depth") as HTMLInputElement | null;
    const depthVal = document.getElementById("treemap-depth-val");
    if (depthWrap && depthInput && depthVal) {
      const baseTree = isUnfiltered ? baseTreeForCounts : null;
      const treeDepth = computeTreeDepth(baseTree);
      if (isUnfiltered && treeDepth > 3) {
        depthWrap.hidden = false;
        const allSentinel = treeDepth + 1;
        depthInput.min = "2";
        depthInput.max = String(allSentinel);
        depthInput.value = Number.isFinite(treemapMaxDepth)
          ? String(Math.min(Math.max(2, treemapMaxDepth), treeDepth))
          : String(allSentinel);
        depthVal.textContent = Number.isFinite(treemapMaxDepth)
          ? String(Math.min(Math.max(2, treemapMaxDepth), treeDepth))
          : uiChrome().treemapDepthAll;
      } else {
        depthWrap.hidden = true;
      }
    }
    const aiAuthorBySlot = aiAuthorMarks.size > 0
      ? new Map([...aiAuthorMarks.entries()].map(([slot, mark]) => [slot, mark.by]))
      : undefined;
    const focusedSearchHitId = syncTreemapSearchNav(false);
    treemapRenderer.render({
      index: canonicalDocIndex,
      zoomRootId: treemapZoomRootId,
      query: treemapQuery,
      searchMode: treemapSearchMode,
      semanticScores: treemapSemanticScores ?? undefined,
      statusFilter: treemapStatusFilter,
      selectedBlockId: treemapSelectedBlockId,
      focusedSearchHitId,
      sparseFullSkeleton,
      showAiBulkActions: true,
      outerLayout: treemapOuterLayout,
      maxDepth: isUnfiltered ? treemapMaxDepth : Infinity,
      aiAuthorBySlot,
      leases: currentLeases,
    });
  }
}

function createNewFunctionInScopedBlockly(): void {
  const current = structuredClone(getCanonicalBlocklyState()) as BlocklyWorkspaceJson;
  const topBlocks = current.blocks?.blocks ?? [];
  const existingNames = new Set(
    topBlocks
      .filter((b) => b.type === "procedures_defreturn" || b.type === "procedures_defnoreturn")
      .map((b) => String(b.fields?.NAME ?? "").trim()),
  );
  let name = "helper_fn";
  for (let i = 2; existingNames.has(name); i++) {
    name = `helper_fn_${i}`;
  }
  const fnId = `fn_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const nextDoc: BlocklyWorkspaceJson = {
    ...current,
    blocks: {
      languageVersion: current.blocks?.languageVersion ?? 0,
      blocks: [
        ...topBlocks,
        {
          type: "procedures_defreturn",
          id: fnId,
          x: 40,
          y: 40,
          fields: { NAME: name },
          extraState: { params: [] },
        },
      ],
    },
  };
  updateCanonicalStateAndSync(nextDoc, { summary: `Create Function ${name}` });
  openNodeInScopedBlockly(fnId, { exactBlock: true });
}

function enterTreemapMode(
  docJson: BlocklyWorkspaceJson,
  options?: { keepZoom?: boolean; preIndexed?: DocumentIndex; skipClone?: boolean },
): void {
  treemapPopover?.close();
  canonicalBlocklyState = options?.skipClone ? docJson : structuredClone(docJson);
  canonicalDocIndex = options?.preIndexed ??
    indexDocument(canonicalBlocklyState, currentValidationErrorIds());
  activeSliceHandle = null;
  editorMode = "treemap";
  if (!options?.keepZoom) {
    treemapZoomRootId = null;
    treemapMaxDepth = Infinity;
    treemapSemanticScores = null;
    setTreemapSemanticStatus(null);
  }
  renderTreemapAndModeBar();
  refreshMappingSpecView(canonicalBlocklyState);
  refreshUndoButtons();
}

function openNodeInScopedBlockly(
  nodeId: string,
  options?: { exactContainer?: boolean; exactBlock?: boolean },
): void {
  treemapPopover?.close();
  treemapContextMenu?.close();
  const currentCanonical = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
  canonicalBlocklyState = structuredClone(currentCanonical);
  canonicalDocIndex = indexDocument(canonicalBlocklyState, currentValidationErrorIds());
  const rootId = canonicalDocIndex.primaryRootId ?? canonicalDocIndex.compositionId;
  const requestedNode = canonicalDocIndex.nodes.get(nodeId);
  const keepExact = Boolean(
    options?.exactBlock ||
      (options?.exactContainer &&
        requestedNode &&
        requestedNode.children.length > 0 &&
        !(nodeId === rootId && requestedNode.subtreeBlockCount > TREEMAP_AUTO_THRESHOLD)),
  );
  const targetId = keepExact
    ? nodeId
    : computeAdaptiveSliceTarget(
      canonicalDocIndex,
      nodeId,
      SLICE_NODE_THRESHOLD,
    );
  if (editorMode === "scoped-blockly" && lastScopedTargetId && workspace) {
    scopedViewportByContainer.set(lastScopedTargetId, {
      scrollX: workspace.scrollX,
      scrollY: workspace.scrollY,
      scale: workspace.scale,
    });
  }
  const { sliceJson, handle } = extractSlice(canonicalBlocklyState, targetId, {
    collapseUnmappedOptionalClusters: true,
  });
  activeSliceHandle = handle;
  lastScopedTargetId = targetId;
  editorMode = "scoped-blockly";
  pulseCrumbId = targetId;
  renderTreemapAndModeBar();

  const s = controller.getState();
  registerRmBlocksFromJson(sliceJson);
  runWithoutBlocklyEvents(() => {
    if (s.skeleton.length) registerSchemaBlocksFromSkeleton(s.skeleton);
    workspace.clear();
    Blockly.serialization.workspaces.load(
      migrateForEachSourceState(sliceJson) as Record<string, unknown>,
      workspace,
    );
    refreshWorkspaceConstraints(workspace);
    relabelWorkspaceFromSkeleton(workspace, s.skeleton);
    // Ensure the clicked target block (e.g. an empty `state`/`protocol` container
    // collapsed by `collapseUnmappedOptionalClusters`) and its ancestors are visible.
    const panIdInit = nodeId.includes("::") ? nodeId.slice(0, nodeId.indexOf("::")) : nodeId;
    const initTarget = workspace.getBlockById(panIdInit) ?? workspace.getBlockById(targetId);
    for (let b = initTarget; b; b = b.getParent()) {
      if (b.isCollapsed()) b.setCollapsed(false);
    }
  });
  refreshAiReviewMarkers(workspace);
  Blockly.svgResize(workspace);
  const panId = nodeId.includes("::") ? nodeId.slice(0, nodeId.indexOf("::")) : nodeId;
  const savedVp = panId === targetId ? scopedViewportByContainer.get(targetId) : undefined;
  const targetBlock = workspace.getBlockById(panId) ?? workspace.getBlockById(targetId);
  if (targetBlock) {
    selectedBlockId = targetBlock.id;
    const common = (Blockly as unknown as {
      common?: { setSelected?: (b: unknown) => void };
    }).common;
    if (typeof common?.setSelected === "function") {
      common.setSelected(targetBlock);
    } else if (typeof (targetBlock as BlockSvg).select === "function") {
      (targetBlock as BlockSvg).select();
    }
    if (savedVp && typeof workspace.scroll === "function") {
      try {
        workspace.setScale(savedVp.scale);
        workspace.scroll(savedVp.scrollX, savedVp.scrollY);
      } catch {
        panToBlock(targetBlock as BlockSvg);
      }
    } else {
      panToBlock(targetBlock as BlockSvg);
    }
    const svgRoot = (targetBlock as BlockSvg).getSvgRoot?.();
    if (svgRoot) {
      svgRoot.classList.remove("intehrgrator-block-focus-flash");
      // Force reflow so rapid consecutive jumps re-trigger the pulse.
      void svgRoot.getBoundingClientRect();
      svgRoot.classList.add("intehrgrator-block-focus-flash");
      setTimeout(() => svgRoot.classList.remove("intehrgrator-block-focus-flash"), 1400);
    }
  }
  refreshMappingSpecView(canonicalBlocklyState);
  slotInspector?.refresh();
}

function splitCompositionContentChunks(
  state: BlocklyWorkspaceJson,
): {
  baseState: BlocklyWorkspaceJson;
  compositionId: string;
  chunks: Array<Record<string, unknown>>;
} | null {
  const clone = structuredClone(state);
  const topBlocks = clone.blocks?.blocks ?? [];
  let comp: Record<string, unknown> | null = null;
  for (const top of topBlocks) {
    let cur: Record<string, unknown> | undefined = top as Record<string, unknown>;
    while (cur) {
      if (cur.type === "composition") {
        comp = cur;
        break;
      }
      cur = (cur.next as { block?: Record<string, unknown> } | undefined)?.block;
    }
    if (comp) break;
  }
  if (!comp || typeof comp.id !== "string") return null;
  const inputs = comp.inputs as Record<string, { block?: Record<string, unknown> }> | undefined;
  const firstContent = inputs?.ATTR_content?.block;
  if (!firstContent) return null;

  const chunks: Array<Record<string, unknown>> = [];
  let cur: Record<string, unknown> | undefined = firstContent;
  while (cur) {
    const nextBlock = (cur.next as { block?: Record<string, unknown> } | undefined)?.block;
    const item = structuredClone(cur);
    delete item.next;
    chunks.push(item);
    cur = nextBlock;
  }
  if (chunks.length < 2) return null;

  delete inputs!.ATTR_content;
  return { baseState: clone, compositionId: comp.id, chunks };
}

async function switchToFullBlocklyCanvas(): Promise<void> {
  if (switchingFullCanvas) return;
  switchingFullCanvas = true;
  treemapPopover?.close();
  const fullState = migrateForEachSourceState(
    getCanonicalBlocklyState(),
  ) as BlocklyWorkspaceJson;
  canonicalBlocklyState = structuredClone(fullState);
  canonicalDocIndex = indexDocument(canonicalBlocklyState);
  const totalBlocks = canonicalDocIndex.totalBlocks;
  const showProgress = totalBlocks > 80;
  activeSliceHandle = null;
  editorMode = "full-blockly";
  renderTreemapAndModeBar();

  const blocklyMountEl = document.getElementById("blockly-mount");
  if (showProgress && blocklyMountEl) {
    blocklyMountEl.style.visibility = "hidden";
  }

  try {
    if (showProgress) {
      setBlocklyLoadOverlay(true, 0, 0, totalBlocks, "Mounting Blockly blocks…");
      await paintFrame();
    }

    const s = controller.getState();
    registerRmBlocksFromJson(fullState);
    const split = showProgress ? splitCompositionContentChunks(fullState) : null;
    const appendInternal = (
      Blockly.serialization.blocks as unknown as {
        appendInternal?: (
          state: Blockly.serialization.blocks.State,
          ws: Blockly.Workspace,
        ) => Blockly.Block;
      }
    ).appendInternal;
    const appendFn = appendInternal ?? Blockly.serialization.blocks.append;
    const flushRenders = async (): Promise<void> => {
      const rm = (Blockly as unknown as {
        renderManagement?: { finishQueuedRenders?: () => Promise<void> };
      }).renderManagement;
      if (typeof rm?.finishQueuedRenders === "function") {
        await rm.finishQueuedRenders();
      }
    };
    const yieldTick = () => new Promise<void>((r) => setTimeout(r, 0));

    if (split) {
      runWithoutBlocklyEvents(() => {
        if (s.skeleton.length) registerSchemaBlocksFromSkeleton(s.skeleton);
        workspace.clear();
        Blockly.serialization.workspaces.load(
          split.baseState as Record<string, unknown>,
          workspace,
        );
      });
      const mountedBase = workspace.getAllBlocks(false).length;
      setBlocklyLoadOverlay(
        true,
        (mountedBase / Math.max(1, totalBlocks)) * 65,
        mountedBase,
        totalBlocks,
        "Mounting Blockly blocks…",
      );
      await yieldTick();

      const appendedChunks: Blockly.Block[] = [];
      const batchSize = Math.max(1, Math.ceil(split.chunks.length / 5));
      for (let i = 0; i < split.chunks.length; i += batchSize) {
        const batch = split.chunks.slice(i, i + batchSize);
        runWithoutBlocklyEvents(() => {
          for (const chunk of batch) {
            const appended = appendFn(
              chunk as Blockly.serialization.blocks.State,
              workspace,
            );
            if (appended) appendedChunks.push(appended);
          }
        });
        const mounted = workspace.getAllBlocks(false).length;
        setBlocklyLoadOverlay(
          true,
          Math.min(65, (mounted / Math.max(1, totalBlocks)) * 65),
          mounted,
          totalBlocks,
          "Mounting Blockly blocks…",
        );
        await yieldTick();
      }

      const mountedAll = workspace.getAllBlocks(false).length;
      setBlocklyLoadOverlay(
        true,
        72,
        mountedAll,
        Math.max(totalBlocks, mountedAll),
        "Laying out Blockly canvas…",
      );
      await yieldTick();

      const compBlock = workspace.getBlockById(split.compositionId);
      const contentInput = compBlock?.getInput("ATTR_content");
      runWithoutBlocklyEvents(() => {
        let prevBlock: Blockly.Block | null = null;
        for (const appended of appendedChunks) {
          if (!prevBlock && contentInput?.connection && appended.previousConnection) {
            contentInput.connection.connect(appended.previousConnection);
          } else if (prevBlock?.nextConnection && appended.previousConnection) {
            prevBlock.nextConnection.connect(appended.previousConnection);
          }
          prevBlock = appended;
        }
      });
      await flushRenders();
    } else {
      runWithoutBlocklyEvents(() => {
        if (s.skeleton.length) registerSchemaBlocksFromSkeleton(s.skeleton);
        workspace.clear();
        Blockly.serialization.workspaces.load(
          fullState as Record<string, unknown>,
          workspace,
        );
      });
      if (showProgress) {
        const mounted = workspace.getAllBlocks(false).length;
        setBlocklyLoadOverlay(true, 72, mounted, totalBlocks, "Laying out Blockly canvas…");
        await yieldTick();
        await flushRenders();
      }
    }

    if (showProgress) {
      const mounted = workspace.getAllBlocks(false).length;
      setBlocklyLoadOverlay(
        true,
        84,
        mounted,
        Math.max(totalBlocks, mounted),
        "Applying labels & constraints…",
      );
      await yieldTick();
    }

    runWithoutBlocklyEvents(() => {
      refreshWorkspaceConstraints(workspace);
      relabelWorkspaceFromSkeleton(workspace, s.skeleton);
    });
    lockWorkspaceRootsExpanded(workspace);
    refreshAiReviewMarkers(workspace);
    separateContextMapFromProductTree(workspace);
    Blockly.svgResize(workspace);
    if (showProgress) {
      await flushRenders();
      const mounted = workspace.getAllBlocks(false).length;
      setBlocklyLoadOverlay(
        true,
        94,
        mounted,
        Math.max(totalBlocks, mounted),
        "Painting canvas…",
      );
      await yieldTick();
    }

    refreshMappingSpecView();

    if (showProgress) {
      // Reveal #blockly-mount while the overlay is still on top at 94% so the browser's
      // first full SVG rasterization completes BEFORE the counter hits 100%.
      if (blocklyMountEl) {
        blocklyMountEl.style.visibility = "";
      }
      await paintFrame();
      const finalCount = workspace.getAllBlocks(false).length;
      setBlocklyLoadOverlay(
        true,
        100,
        finalCount,
        Math.max(totalBlocks, finalCount),
        "Canvas ready",
      );
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
  } finally {
    if (blocklyMountEl) {
      blocklyMountEl.style.visibility = "";
    }
    setBlocklyLoadOverlay(false);
    switchingFullCanvas = false;
  }
}

function initTreemapUi(): void {
  const hostEl = document.getElementById("treemap-host");
  if (!hostEl) return;
  treemapContextMenu = createTreemapContextMenu();

  const sendDatumToAiChat = (
    datum: TreemapDatum,
    context?: { existingPath?: string; candidates?: Array<{ sourcePath: string; likelihoodPct: number }> },
  ) => {
    if (!aiChat) return;
    const s = controller.getState();
    const rmType = datum.valueRmType || datum.rmType;
    const trail = canonicalDocIndex
      ? buildBreadcrumbTrail(canonicalDocIndex, datum.id).slice(1, -1).map((n) => n.label)
      : [];
    const ctxPart = trail.length ? ` under ${trail.join(" › ")}` : "";
    const lines = [
      `Help me map target field "${datum.label}" (${rmType}${ctxPart}).`,
    ];
    const existingPath = context?.existingPath || (datum.mappingSummary ? datum.mappingSummary : undefined);
    if (existingPath) {
      lines.push(`Current mapping: ${existingPath}`);
    }
    if (context?.candidates && context.candidates.length > 0) {
      const top = context.candidates
        .slice(0, 3)
        .map((c) => `${c.sourcePath} (${c.likelihoodPct}%)`)
        .join(", ");
      lines.push(`Candidate source fields: ${top}`);
    }
    lines.push("Suggest the best source path or transformation and explain briefly.");
    aiChat.prefill(lines.join("\n") + "\n");
    aiChat.addChip({
      kind: "target",
      label: datum.label,
      filename: s.templateFilename || undefined,
      slotId: datum.slotId || datum.id,
      path: datum.slotId || datum.label,
      rmType,
    });
  };

  treemapRenderer = createTreemapRenderer(hostEl, {
    onZoomChange: (zoomRootId, originRect) => {
      treemapPopover?.close();
      treemapContextMenu?.close();
      treemapZoomRootId = zoomRootId;
      pulseCrumbId = zoomRootId;
      renderTreemapAndModeBar();
      refreshMappingSpecView(canonicalBlocklyState);
      treemapRenderer?.animateZoom("in");
      if (originRect && zoomRootId) {
        const crumbEl = document.querySelector<HTMLElement>(
          `#treemap-breadcrumb [data-crumb-id="${CSS.escape(zoomRootId)}"]`,
        );
        animateCrumbFly(originRect, crumbEl?.getBoundingClientRect());
      }
    },
    onOpenInBlockly: (nodeId) => {
      openNodeInScopedBlockly(nodeId, { exactContainer: true });
    },
    onLeafClick: (datum, anchorEl) => {
      treemapContextMenu?.close();
      treemapSelectedBlockId = datum.id;
      if (datum.slotId) {
        const s = controller.getState();
        const vm = collectValueSlots(s.skeleton).find(
          (vs) => vs.slotId === datum.slotId || vs.slotId.startsWith(`${datum.slotId}/value`),
        );
        lastInspectedSlotId = vm?.slotId ?? datum.slotId;
      }
      renderTreemapAndModeBar();
      scrollMappingSpecToBlock(specEditor, datum.id);
      treemapPopover?.open(datum, anchorEl);
    },
    onLeafDrop: (datum, payload) => {
      treemapContextMenu?.close();
      const doc = canonicalBlocklyState ?? (getCanonicalBlocklyState() as BlocklyWorkspaceJson | null);
      if (!doc) return;
      const xpath = getSourceFormatHandler(payload.format).pathToExpression(payload.path);
      const rmType = datum.valueRmType || datum.rmType || "DV_TEXT";
      const nextDoc = setSourceBinding(doc, datum.id, xpath, rmType);
      treemapSelectedBlockId = datum.id;
      recordRecentSourcePath(xpath);
      updateCanonicalStateAndSync(nextDoc, { summary: `Map ${datum.label} ← ${xpath}` });
      controller.setStatusMessage(`Mapped ${datum.label} ← ${xpath}`);
      renderTreemapAndModeBar();
    },
    onGhostClick: (datum) => {
      treemapContextMenu?.close();
      const s = controller.getState();
      if (!canonicalBlocklyState || !s.skeleton.length || !datum.slotId) {
        controller.setStatusMessage(
          `"${datum.label}" is not scaffolded (Sparse mode) — pull it from the Target schema tab to add it.`,
        );
        return;
      }
      const res = instantiateSparseSkeletonNodeInJson(
        canonicalBlocklyState,
        s.skeleton,
        datum.slotId,
        { targetFormat: targetFormatOf(s) },
      );
      if (!res.added) {
        controller.setStatusMessage(
          `"${datum.label}" is not scaffolded (Sparse mode) — pull it from the Target schema tab to add it.`,
        );
        return;
      }
      const addedLabel = res.addedLabel || datum.label;
      updateCanonicalStateAndSync(res.blocklyState as BlocklyWorkspaceJson, {
        summary: `Add optional ${addedLabel}`,
      });
      controller.setStatusMessage(
        formatMessage(uiChrome().treemapSparseAdded, { label: addedLabel }),
      );
    },
    onAiTriage: (nodeId, action, bulk, meta) => {
      if (!canonicalBlocklyState) return;
      if (bulk && action === "accept" && meta && meta.count > 0) {
        const confNote = meta.minConfidence !== undefined
          ? ` (lowest confidence: ${meta.minConfidence}%)`
          : "";
        const ok = globalThis.confirm?.(
          `Accept ${meta.count} visible AI draft${meta.count === 1 ? "" : "s"} in "${meta.label}"${confNote}?`,
        ) ?? true;
        if (!ok) return;
      }
      const next = action === "accept"
        ? acceptAiSuggestion(canonicalBlocklyState, nodeId, { recursive: bulk })
        : rejectAiSuggestion(canonicalBlocklyState, nodeId, { recursive: bulk });
      updateCanonicalStateAndSync(next, {
        summary: action === "accept" ? "Accept AI suggestions" : "Reject AI suggestions",
      });
    },
    onHoverStatus: setTreemapHoverStatus,
    onTileContextMenu: (datum, tileEl, coords, helpers) => {
      if (!treemapContextMenu || !canonicalBlocklyState) return;
      treemapPopover?.close();
      treemapSelectedBlockId = datum.id;
      const items: TreemapContextMenuItem[] = [];
      const isSynthetic = datum.id.includes("::");
      const rootId = canonicalDocIndex?.primaryRootId ?? canonicalDocIndex?.compositionId;
      const isRoot = datum.id === rootId || datum.rmType === "COMPOSITION";
      const isValueLeaf = datum.isLeaf && !datum.isEmptyContainer && !datum.isControlFlow;

      if (isValueLeaf) {
        items.push({
          id: "edit-mapping",
          label: "Edit mapping…",
          action: () => treemapPopover?.open(datum, tileEl),
        });
        if (datum.status === "mapped" || datum.status === "ai-draft" || Boolean(datum.mappingSummary)) {
          items.push({
            id: "remap-source",
            label: uiChrome().remapFromSource,
            action: () => {
              treemapPopover?.open(datum, tileEl);
              if (datum.slotId) controller.armSlot(datum.slotId);
            },
          });
        }
      }
      items.push({
        id: "open-scoped-blockly",
        label: "Open in Scoped Blockly ↗",
        action: () => openNodeInScopedBlockly(datum.id, { exactContainer: true }),
      });
      if (!datum.isLeaf && datum.children.length > 0) {
        items.push({
          id: "zoom-in",
          label: "Zoom into container",
          action: () => {
            treemapZoomRootId = datum.id;
            pulseCrumbId = datum.id;
            renderTreemapAndModeBar();
            refreshMappingSpecView(canonicalBlocklyState);
            treemapRenderer?.animateZoom("in");
          },
        });
        items.push({
          id: "toggle-collapse",
          label: helpers.isCollapsed ? "Expand container" : "Collapse container",
          action: () => helpers.toggleCollapse(),
        });
      }

      if (aiChat) {
        items.push({
          id: "ask-ai",
          label: uiChrome().treemapAskAi,
          separatorBefore: true,
          action: () => sendDatumToAiChat(datum),
        });
      }

      const valueUpper = (datum.valueRmType || "").toUpperCase();
      const templateUpper = (datum.templateValueRmType || "").toUpperCase();
      if (!isSynthetic && isValueLeaf && (templateUpper === "DV_TEXT" || valueUpper === "DV_TEXT")) {
        const nextRm = valueUpper === "DV_CODED_TEXT" ? "DV_TEXT" : "DV_CODED_TEXT";
        items.push({
          id: "switch-text-type",
          label: nextRm === "DV_CODED_TEXT"
            ? uiChrome().useCodedText
            : uiChrome().usePlainText,
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const next = switchTextSlotRmTypeInJson(doc, datum.id, nextRm);
            updateCanonicalStateAndSync(next, { summary: `Switch ${datum.label} to ${nextRm}` });
          },
        });
      }

      const hasAiTarget = datum.hasAiDraft || (!isValueLeaf && datum.counts.aiDraftLeaves > 0);
      if (hasAiTarget) {
        const bulk = !isValueLeaf;
        items.push({
          id: "accept-ai",
          label: bulk
            ? `✓ Accept ${datum.counts.aiDraftLeaves} AI draft(s)`
            : uiChrome().treemapAccept,
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const next = acceptAiSuggestion(doc, datum.id, { recursive: bulk });
            updateCanonicalStateAndSync(next, { summary: `Accept AI on ${datum.label}` });
          },
        });
        items.push({
          id: "reject-ai",
          label: bulk
            ? `✕ Reject ${datum.counts.aiDraftLeaves} AI draft(s)`
            : uiChrome().treemapReject,
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const next = rejectAiSuggestion(doc, datum.id, { recursive: bulk });
            updateCanonicalStateAndSync(next, { summary: `Reject AI on ${datum.label}` });
          },
        });
      }

      if (isValueLeaf && (datum.status === "mapped" || datum.status === "ai-draft" || Boolean(datum.mappingSummary))) {
        items.push({
          id: "clear-mapping",
          label: "Clear mapping",
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const next = clearMapping(doc, datum.id);
            updateCanonicalStateAndSync(next, { summary: `Clear mapping on ${datum.label}` });
          },
        });
      }

      if (!isRoot && !isSynthetic) {
        items.push({
          id: "duplicate-block",
          label: "Duplicate block",
          separatorBefore: true,
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const { doc: next, duplicatedId } = duplicateBlockInJson(doc, datum.id);
            treemapSelectedBlockId = duplicatedId;
            updateCanonicalStateAndSync(next, { summary: `Duplicate ${datum.label}` });
          },
        });
        items.push({
          id: "delete-block",
          label: "Delete block",
          shortcut: "Del",
          danger: true,
          action: () => {
            const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
            const next = deleteBlockInJson(doc, datum.id);
            if (treemapZoomRootId === datum.id) treemapZoomRootId = null;
            if (treemapSelectedBlockId === datum.id) treemapSelectedBlockId = null;
            updateCanonicalStateAndSync(next, { summary: `Delete ${datum.label}` });
          },
        });
      }

      treemapContextMenu.open(datum, coords, items);
    },
  });

  treemapPopover = createTreemapInlinePopover(hostEl, {
    getCanonicalState: () => getCanonicalBlocklyState() as BlocklyWorkspaceJson,
    getSourceFields: collectSourceFieldOptions,
    getRecentSourcePaths: () => recentSourcePaths,
    onAdvanceNext: (fromDatum) => {
      if (fromDatum.slotId) {
        stepToNextUnmappedAfterBind(fromDatum.slotId, { openPopover: true });
      }
    },
    getLabels: () => {
      const c = uiChrome();
      return {
        accept: c.treemapAccept,
        reject: c.treemapReject,
        lexicalSearch: c.treemapLexicalSearch,
        semanticSearch: c.treemapSemanticSearch,
        askAi: c.treemapAskAi,
        candidatesHeading: (n: number) => formatMessage(c.treemapCandidates, { n }),
        tabSource: c.treemapTabSource,
        tabConstant: c.treemapTabConstant,
        tabConstantCode: c.treemapTabConstantCode,
        tabNullFlavour: c.treemapTabNullFlavour,
        applySource: c.treemapApplySource,
        applyConstant: c.treemapApplyConstant,
        applyTerminology: c.treemapApplyTerminology,
        applyNullFlavour: c.treemapApplyNullFlavour,
        clear: c.treemapClear,
        editScoped: c.treemapEditScoped,
        applyAndNext: c.applyAndNext,
        acceptAndNext: c.acceptAndNext,
        recentSourcesHeading: c.recentSourcesHeading,
      };
    },
    onSemanticSearch: async (datum, fields, onProgress) => {
      if (fields.length === 0) return [];
      const s = controller.getState();
      const langs = workspaceLanguagePriority();
      const index = getSharedSemanticIndex();
      const nodes: SemanticNodeInput[] = fields.map((f) => ({
        id: f.path,
        path: f.path,
        label: f.label,
        parentLabels: f.parentLabels,
        rmType: f.type,
        description: f.description,
        sampleValues: f.sampleValues,
      }));
      await index.ensureIndexed("inline-source", nodes, langs, onProgress);
      const parentLabels = canonicalDocIndex
        ? buildBreadcrumbTrail(canonicalDocIndex, datum.id).slice(1, -1).map((n) => n.label).filter(Boolean)
        : [];
      const skelBySlot = buildSkeletonSemanticMetaMap();
      const normSlot = datum.slotId?.replace(/\/{2,}/g, "/");
      const meta = normSlot
        ? (skelBySlot.get(normSlot) ?? skelBySlot.get(`${normSlot}/value`))
        : undefined;
      const localizedLabels: Record<string, string> = {};
      if (s.modelLanguage) localizedLabels[s.modelLanguage] = datum.label;
      if (meta?.primaryName && meta.primaryName !== datum.label) {
        localizedLabels["primary"] = meta.primaryName;
      }
      if (meta?.alternateLabels?.length) {
        meta.alternateLabels.forEach((alt, idx) => {
          if (alt && alt !== datum.label && alt !== meta.primaryName) {
            localizedLabels[`alt_${idx}`] = alt;
          }
        });
      }
      return await index.searchHierarchical(
        "inline-source",
        {
          id: datum.id,
          path: datum.slotId || datum.id,
          label: datum.label,
          localizedLabels: Object.keys(localizedLabels).length > 0 ? localizedLabels : undefined,
          parentLabels,
          containingAttribute: datum.containingAttribute,
          rmType: datum.valueRmType || datum.rmType,
          units: meta?.units,
          description: meta?.description,
        },
        {
          languagePriority: langs,
          limit: 16,
          minScore: 0.14,
          onProgress,
        },
      );
    },
    getParentLabels: (datum) => {
      if (!canonicalDocIndex) return [];
      const trail = buildBreadcrumbTrail(canonicalDocIndex, datum.id);
      return trail.slice(1, -1).map((n) => n.label).filter(Boolean);
    },
    getValueSetHint: (slotId) => {
      const s = controller.getState();
      if (!s.skeleton.length || !slotId) return undefined;
      const norm = (p: string) => p.replace(/\/{2,}/g, "/");
      const target = norm(slotId);
      const valuePrefix = target.endsWith("/value") ? target : `${target}/value`;
      const hints = collectValueSetHints(
        s.skeleton,
        { ...s.model, slots: [] },
        s.settings,
      );
      return hints.find((h) => {
        const hs = norm(h.slotId);
        return hs === target ||
          hs === valuePrefix ||
          hs.startsWith(`${valuePrefix}/`);
      });
    },
    onAskAiChat: (datum, { existingPath, candidates }) => {
      sendDatumToAiChat(datum, { existingPath, candidates });
    },
    onApplyPatch: (nextDoc, summary) => {
      updateCanonicalStateAndSync(nextDoc, { summary });
    },
    onEscalateToBlockly: (nodeId) => {
      openNodeInScopedBlockly(nodeId);
    },
  });

  document.getElementById("btn-mode-treemap")?.addEventListener("click", () => {
    if (editorMode === "treemap") return;
    controller.setProjectViewState({ editorMode: "treemap" });
    const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
    enterTreemapMode(doc, { keepZoom: true });
  });
  document.getElementById("btn-mode-scoped")?.addEventListener("click", () => {
    if (!canonicalDocIndex) {
      const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
      canonicalBlocklyState = structuredClone(doc);
      canonicalDocIndex = indexDocument(canonicalBlocklyState);
    }
    const targetId = resolveScopedBlocklyTargetId();
    if (targetId) {
      controller.setProjectViewState({ editorMode: "scoped-blockly", scopedTargetBlockId: targetId });
      openNodeInScopedBlockly(targetId, { exactContainer: true });
    }
  });
  document.getElementById("btn-mode-full")?.addEventListener("click", () => {
    if (editorMode !== "full-blockly") {
      controller.setProjectViewState({ editorMode: "full-blockly" });
      void switchToFullBlocklyCanvas();
    }
  });

  const searchInput = document.getElementById("treemap-search") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    treemapQuery = searchInput.value;
    treemapActiveHitIdx = 0;
    if (treemapSearchMode !== "lexical") {
      treemapSemanticScores = null;
      scheduleTreemapSemanticSearch(false);
    }
    if (treemapSearchDebounceTimer) clearTimeout(treemapSearchDebounceTimer);
    treemapSearchDebounceTimer = setTimeout(() => {
      treemapSearchDebounceTimer = null;
      renderTreemapAndModeBar();
    }, 120);
  });
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && treemapSearchHits.length > 0) {
      e.preventDefault();
      if (treemapSearchDebounceTimer) {
        clearTimeout(treemapSearchDebounceTimer);
        treemapSearchDebounceTimer = null;
        renderTreemapAndModeBar();
      }
      stepTreemapSearchHit(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape" && searchInput.value) {
      e.preventDefault();
      if (treemapSearchDebounceTimer) {
        clearTimeout(treemapSearchDebounceTimer);
        treemapSearchDebounceTimer = null;
      }
      searchInput.value = "";
      treemapQuery = "";
      treemapActiveHitIdx = 0;
      treemapSemanticScores = null;
      setTreemapSemanticStatus(null);
      renderTreemapAndModeBar();
    }
  });

  document.getElementById("treemap-hit-prev")?.addEventListener("click", () => {
    stepTreemapSearchHit(-1);
  });
  document.getElementById("treemap-hit-next")?.addEventListener("click", () => {
    stepTreemapSearchHit(1);
  });
  document.getElementById("treemap-hit-sort")?.addEventListener("click", () => {
    treemapSearchSort = treemapSearchSort === "relevance" ? "document" : "relevance";
    treemapActiveHitIdx = 0;
    syncTreemapSearchNav(true);
  });

  // Double-clicking a node in the Source Schema or Example Instance tree fills
  // the center search bar (Treemap search or Blockly find) and runs the search.
  // If the first click of the dblclick accidentally triggered a Click-to-Map
  // bind, undo that bind immediately so single-click stays zero-latency.
  const bindSourceTreeDblClick = (container: HTMLElement) => {
    container.addEventListener("dblclick", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest("button, input, select")) return;
      const row = target.closest<HTMLElement>(".tree-row");
      if (!row) return;
      e.preventDefault();
      e.stopPropagation();
      const rowPath = row.dataset.path ?? "";
      if (
        lastClickToMapBind &&
        performance.now() - lastClickToMapBind.at < 1000 &&
        (!rowPath || lastClickToMapBind.path === rowPath)
      ) {
        revertRecentClickToMapBind();
      }
      fillCenterSearchFromSourceRow(row);
    });
  };
  bindSourceTreeDblClick(schemaTreeEl);
  bindSourceTreeDblClick(exampleTreeEl);

  document.querySelectorAll<HTMLButtonElement>(".tm-search-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.tmSearchMode;
      const next: SemanticSearchMode = raw === "semantic" || raw === "hybrid" ? raw : "lexical";
      if (next === treemapSearchMode) return;
      treemapSearchMode = next;
      treemapActiveHitIdx = 0;
      document.querySelectorAll<HTMLButtonElement>(".tm-search-mode-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      if (next === "lexical") {
        treemapSemanticReqToken++;
        treemapSemanticScores = null;
        setTreemapSemanticStatus(null);
      } else {
        scheduleTreemapSemanticSearch(true);
      }
      renderTreemapAndModeBar();
    });
  });

  const depthSlider = document.getElementById("treemap-depth") as HTMLInputElement | null;
  depthSlider?.addEventListener("input", () => {
    const val = Number(depthSlider.value);
    const maxVal = Number(depthSlider.max);
    treemapMaxDepth = !Number.isFinite(val) || val >= maxVal ? Infinity : Math.max(2, val);
    renderTreemapAndModeBar();
  });

  document.querySelectorAll<HTMLButtonElement>(".tm-filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const next = (chip.dataset.tmFilter ?? "all") as TreemapStatusFilter;
      treemapStatusFilter = next;
      document.querySelectorAll<HTMLButtonElement>(".tm-filter-chip").forEach((c) => {
        c.classList.toggle("active", c === chip);
      });
      renderTreemapAndModeBar();
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".tm-layout-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.tmLayout === "columns" ? "columns" : "pack") as TreemapOuterLayout;
      if (next === treemapOuterLayout) return;
      treemapOuterLayout = next;
      document.querySelectorAll<HTMLButtonElement>(".tm-layout-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderTreemapAndModeBar();
    });
  });
}

function persistBlocklyCanvas(options?: { notify?: boolean; summary?: string }): void {
  if (editorMode === "scoped-blockly" && canonicalBlocklyState && activeSliceHandle) {
    const sliceJson = Blockly.serialization.workspaces.save(workspace) as BlocklyWorkspaceJson;
    const grafted = graftSlice(canonicalBlocklyState, activeSliceHandle, sliceJson);
    updateCanonicalStateAndSync(grafted, options);
    return;
  }
  if (editorMode === "treemap" && canonicalBlocklyState) {
    // The workspace is not mounted in Treemap Overview; saving it would
    // overwrite the whole mapping with an empty canvas (#390).
    updateCanonicalStateAndSync(canonicalBlocklyState, options);
    return;
  }
  const signatureBefore = blocklySlotSignature;
  const saved = Blockly.serialization.workspaces.save(workspace) as BlocklyWorkspaceJson;
  canonicalBlocklyState = saved;
  canonicalDocIndex = indexDocument(saved);
  const derived = workspaceToModelJson(workspace);
  controller.syncFromBlockly(
    saved,
    derived.slots,
    derived.loops,
    derived.optionalRm,
    {
      notify: false,
      targetSignature: derived.targetSignature,
      unsupported: derived.unsupported,
      sheetNames: derived.sheetNames,
      instanceEncodings: derived.instanceEncodings,
      functions: derived.functions,
      includes: derived.includes,
    },
  );
  const s = controller.getState();
  const signatureAfter = slotSignatureFrom(s.model.slots, s.model.loops ?? []);
  blocklySlotSignature = signatureAfter;
  renderTreemapAndModeBar();
  refreshUndoButtons();
  if (signatureBefore !== signatureAfter) void commitPendingUiChange(options?.summary ?? "Edit mapping");
  if (options?.notify !== false) controller.notifyChange();
}

/**
 * Cheap fingerprint of what the shared history tracks (mapping model, sheets,
 * loaded files), without Blockly layout, so moving a block is not a commit.
 */
function documentCommitSignature(): string {
  const s = controller.getState();
  const payload = JSON.stringify([
    s.templateId,
    s.templateFilename,
    s.schemaFilename,
    s.examples.map((e) => e.id),
    s.model,
    s.sheets,
    s.handlebarsTemplate ?? "",
    s.settings.dismissedHints ?? [],
  ]);
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${payload.length}:${(hash >>> 0).toString(16)}`;
}

/**
 * Desktop: commit the current document to the shared Agent API history when
 * it changed since the last commit or sync (ADR 0014). Runs after every
 * render, so controller-originated changes (Click-to-Map, AI chat tools,
 * Import Suggestions) are committed too, not only Blockly edits. During an AI
 * chat turn the commit carries the `ai-chat` origin and the turn id; the
 * session folds a turn's commits into one history entry.
 */
function commitPendingUiChange(
  summary?: string,
  options: { ai?: { origin: UiCommitOrigin; notices: string[] }; force?: boolean } = {},
): Promise<void> {
  const desktop = isDesktopEnvironment();
  if (
    (desktop && !isAgentBridgeSynced()) || applyingAgentBundle || applyingDocumentUndo || !workspace ||
    !historyReady || projectReplaceDepth > 0
  ) {
    return Promise.resolve();
  }
  const currentProjectId = controller.getState().projectId;
  if (lastHistoryProjectId && currentProjectId !== lastHistoryProjectId) {
    resetProjectUndoHistory();
    return Promise.resolve();
  }
  const signature = documentCommitSignature();
  if (signature === committedDocSignature && !options.force) return Promise.resolve();
  // A lease warning is open: your change waits for Edit anyway / Cancel / the lease to end.
  if (leaseHold) return Promise.resolve();
  const absorbing = absorbingRender && !options.ai && !options.force && aiWriteDepth === 0;
  const ai = options.ai ?? aiWriteInProgress();
  if (desktop && !absorbing && !ai && committedSnapshot && currentLeases.length) {
    const hits = leaseWarningHits(committedSnapshot);
    if (hits.length) {
      openLeaseWarning(hits, committedSnapshot, summary);
      return Promise.resolve();
    }
  }
  markCommitted(signature);
  if (absorbing) {
    updateAiAuthorMarks("keep");
    chatServiceInstance?.acceptLiveState();
    return Promise.resolve();
  }
  const origin = ai?.origin;
  const text = ai
    ? `AI chat: ${ai.notices.slice(-6).join("; ") || "edit"}`
    : summary ?? pendingCommitSummary ?? controller.getState().statusMessage ?? "Edit mapping";
  const kind = ai ? undefined : pendingCommitKind ?? undefined;
  pendingCommitSummary = null;
  pendingCommitKind = null;
  const marks = () =>
    updateAiAuthorMarks(
      ai ? { by: aiChatActor(ai.origin).displayName, origin: "ai-chat", slots: turnSlots(ai.origin) } : kind ? "keep" : "human",
    );
  if (!desktop) {
    // Web app: the browser's own service keeps the one history (ADR 0014).
    const service = chatService();
    const actor = ai ? aiChatActor(ai.origin) : USER_ACTOR;
    if (!service.recordLiveChange(text.slice(0, 400), kind ?? "expression", actor) && ai?.origin.turnId) {
      service.history.updateTailSummary(ai.origin.turnId, text.slice(0, 400));
    }
    marks();
    historyPanel?.refresh();
    return Promise.resolve();
  }
  marks();
  queueMicrotask(() => historyPanel?.refresh());
  return commitUiChange(controller.exportDocumentSnapshot(), text.slice(0, 400), { origin, kind }).then((result) => {
    const hit = result?.overwritten[0];
    if (!hit) return;
    controller.setStatusMessage(
      formatMessage(uiChrome().agentChangeOverwritten, { agent: hit.actor, summary: hit.summary }),
    );
  });
}

/**
 * Desktop: apply a bundle an agent wrote as one undo step (ADR 0014), after
 * local changes were committed. Skipped when a local edit is still pending.
 */
/** Display name of the agent behind the latest pulled change (from `/api/v1/activity`). */
let lastAgentAuthor: string | null = null;

async function applyAgentBundle(bundle: DocumentSnapshot, initial: boolean): Promise<boolean> {
  if (!initial && documentCommitSignature() !== committedDocSignature) return false;
  applyingAgentBundle = true;
  try {
    if (initial) {
      controller.restoreDocumentSnapshot(bundle);
    } else {
      const group = `agent:${crypto.randomUUID()}`;
      const author = nextPullAuthor ?? lastAgentAuthor ?? uiChrome().anAgent;
      undoGroupAuthors.set(group, author);
      await withUndoableDocumentReplace(() => controller.restoreDocumentSnapshot(bundle), group);
      // A change you started from the history panel moves marks; an agent's change marks its slots.
      updateAiAuthorMarks(nextPullAuthor ? "keep" : { by: author, origin: "mcp" });
      nextPullAuthor = null;
      historyPanel?.refresh();
    }
  } finally {
    applyingAgentBundle = false;
  }
  markCommitted();
  if (initial) {
    committedSlots = slotFingerprints(controller.getState().model.slots);
    adoptAiAuthorMarks();
  }
  return true;
}

function slotSignatureFrom(
  slots: Array<{ slotId: string; expression: string }>,
  loops: Array<{ attachSlotId: string; varName: string; path: string }>,
): string {
  return [
    ...slots.map((slot) => `${slot.slotId}=${slot.expression}`),
    ...loops.map((loop) => `loop:${loop.attachSlotId}=${loop.varName}@${loop.path}`),
  ].join("|");
}

function treemapCanUndo(): boolean {
  if (isDesktopEnvironment()) return isAgentBridgeSynced();
  return chatService().canUndo();
}

function treemapCanRedo(): boolean {
  if (isDesktopEnvironment()) return isAgentBridgeSynced();
  return chatService().canRedo();
}

function refreshUndoButtons(): void {
  const undoBtn = document.getElementById("btn-undo") as HTMLButtonElement | null;
  const redoBtn = document.getElementById("btn-redo") as HTMLButtonElement | null;
  if (!workspace || !undoBtn || !redoBtn) return;
  // VS Code file projects: the buttons run VS Code's undo/redo, whose stack the webview cannot see.
  const hostUndo = controller.usesHostSaveState();
  if (editorMode === "treemap") {
    undoBtn.disabled = !hostUndo && !treemapCanUndo();
    redoBtn.disabled = !hostUndo && !treemapCanRedo();
  } else {
    undoBtn.disabled = !hostUndo && !workspaceCanUndo(workspace);
    redoBtn.disabled = !hostUndo && !workspaceCanRedo(workspace);
  }
  const messages = uiChrome();
  const hint = messages.undoHistoryHint;
  undoBtn.title = undoBtn.disabled ? hint : `${hint} ${messages.undoLastEdit}`;
  redoBtn.title = redoBtn.disabled ? hint : `${hint} ${messages.redoLastEdit}`;
}

async function performUndo(redo: boolean): Promise<void> {
  if (editorMode !== "treemap") {
    workspace.undo(redo);
    refreshUndoButtons();
    return;
  }
  treemapPopover?.close();
  if (isDesktopEnvironment()) {
    try {
      await commitPendingUiChange();
      const endpoint = redo ? "/api/v1/redo" : "/api/v1/undo";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ actor: USER_ACTOR }),
      });
      if (!res.ok) return;
      const bundleRes = await fetch("/api/v1/bundle");
      if (!bundleRes.ok) return;
      const bundle = await bundleRes.json() as DocumentSnapshot;
      applyingDocumentUndo = true;
      try {
        controller.restoreDocumentSnapshot(bundle);
        const restored = controller.getState().blocklyState as BlocklyWorkspaceJson | null;
        if (restored && typeof restored === "object") {
          enterTreemapMode(restored, { keepZoom: true });
        }
        markCommitted();
        historyPanel?.refresh();
      } finally {
        applyingDocumentUndo = false;
        refreshUndoButtons();
      }
    } catch {
      refreshUndoButtons();
    }
    return;
  }

  const service = chatService();
  applyingDocumentUndo = true;
  try {
    const ok = redo
      ? service.redo({ actor: USER_ACTOR })
      : Boolean(service.undo({ actor: USER_ACTOR }));
    if (!ok) return;
    const s = controller.getState();
    const restored = s.blocklyState as BlocklyWorkspaceJson | null;
    if (restored && typeof restored === "object") {
      canonicalBlocklyState = structuredClone(restored);
      canonicalDocIndex = indexDocument(canonicalBlocklyState, currentValidationErrorIds(s));
      blocklySlotSignature = slotSignatureFrom(s.model.slots, s.model.loops ?? []);
      refreshMappingSpecView(canonicalBlocklyState);
      renderTreemapAndModeBar();
    }
    markCommitted();
    historyPanel?.refresh();
  } finally {
    applyingDocumentUndo = false;
    refreshUndoButtons();
  }
}

let currentLeases: SlotLease[] = [];
let leaseChipIndex = 0;

function leaseTexts() {
  const m = uiChrome();
  return {
    label: (l: SlotLease) => (l.subtree ? `${l.displayName} · ${m.leaseSubtree}` : l.displayName),
    title: (l: SlotLease) =>
      formatMessage(m.leaseTitle, {
        agent: l.displayName,
        time: new Date(l.expiresAt).toLocaleTimeString(),
        what: l.subtree ? m.leaseWhatSubtree : m.leaseWhatSlot,
      }),
  };
}

/** Lease markers on the canvas and the per-agent chip in the Mapping Editors header (S-15). */
function showLeases(leases: SlotLease[]): void {
  currentLeases = leases;
  if (workspace) renderLeaseMarkers(workspace, leases, leaseTexts());
  if (editorMode === "treemap") renderTreemapAndModeBar();
  const chip = document.getElementById("lease-chip");
  if (!chip) return;
  chip.hidden = !leases.length;
  if (!leases.length) {
    chip.replaceChildren();
    return;
  }
  const byAgent = new Map<string, { name: string; color: string; n: number }>();
  for (const l of leases) {
    const row = byAgent.get(l.agentId) ?? { name: l.displayName, color: leaseColor(l), n: 0 };
    row.n++;
    byAgent.set(l.agentId, row);
  }
  const parts: Node[] = [document.createTextNode(`🔒 `)];
  for (const row of byAgent.values()) {
    const dot = document.createElement("span");
    dot.className = "lease-dot";
    dot.style.background = row.color;
    parts.push(dot, document.createTextNode(` ${row.name} ${row.n} `));
  }
  chip.replaceChildren(...parts);
  chip.title = `${uiChrome().leasesChipTitle}\n${leases.map((l) => `${l.displayName}: ${l.slotId.split("//").pop()}${l.subtree ? "/…" : ""}`).join("\n")}`;
}

/**
 * Lease warning (S-15, ADR 0014): before your change to something an MCP
 * agent leases reaches the shared project, ask. The change stays on screen
 * but is held. "Edit anyway" commits it and stops asking about that lease
 * until it ends; "Cancel" takes it back; when the lease ends meanwhile the
 * change is committed without asking. Asked when a change is committed (end
 * of a drag or field edit), never per keystroke.
 */
const acknowledgedLeases = new Set<string>();
let leaseHold: {
  hits: LeaseHit[];
  before: DocumentSnapshot;
  summary?: string;
  timer: number;
} | null = null;

function leaseWarningHits(before: DocumentSnapshot): LeaseHit[] {
  const now = Date.now();
  pruneAcknowledged(acknowledgedLeases, currentLeases, now);
  const changed = changedTargetIds(before, controller.exportDocumentSnapshot());
  return leaseHits(changed, currentLeases, acknowledgedLeases, now);
}

function leaseHitSlots(hit: LeaseHit): string {
  const names = hit.slotIds.map((id) => describeSlotForNotes(id) ?? id.split("/").filter(Boolean).slice(-4).join("/"));
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ` (+${names.length - 3})` : "");
}

function leaseAgents(hits: LeaseHit[]): string {
  return [...new Set(hits.map((h) => h.lease.displayName))].join(", ");
}

function openLeaseWarning(hits: LeaseHit[], before: DocumentSnapshot, summary?: string): void {
  const dialog = document.getElementById("dialog-lease-warning") as HTMLDialogElement | null;
  const list = document.getElementById("lease-warning-list");
  const intro = document.getElementById("lease-warning-intro");
  if (!dialog || !list || !intro) return;
  const m = uiChrome();
  intro.textContent = formatMessage(m.leaseWarningIntro, { agent: leaseAgents(hits) });
  list.replaceChildren(...hits.map((hit) => {
    const li = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "lease-dot";
    dot.style.background = leaseColor(hit.lease);
    const what = document.createElement("span");
    what.textContent = ` ${hit.lease.displayName}${hit.lease.subtree ? ` · ${m.leaseSubtree}` : ""}: ${leaseHitSlots(hit)} `;
    const left = document.createElement("span");
    left.className = "lease-countdown";
    li.append(dot, what, left);
    return li;
  }));
  const tick = () => {
    if (!leaseHold) return;
    const left = remainingByHit(leaseHold.hits, currentLeases, Date.now());
    list.querySelectorAll<HTMLElement>(".lease-countdown").forEach((el, i) => {
      el.textContent = left[i] > 0
        ? formatMessage(uiChrome().leaseWarningEndsIn, { time: formatCountdown(left[i]) })
        : uiChrome().leaseWarningEnded;
    });
    if (left.every((ms) => ms <= 0)) closeLeaseWarning("ended");
  };
  leaseHold = { hits, before, summary, timer: globalThis.setInterval(tick, 250) };
  tick();
  if (leaseHold && !dialog.open) dialog.showModal();
}

function closeLeaseWarning(choice: "edit" | "cancel" | "ended"): void {
  const hold = leaseHold;
  if (!hold) return;
  globalThis.clearInterval(hold.timer);
  leaseHold = null;
  const dialog = document.getElementById("dialog-lease-warning") as HTMLDialogElement | null;
  if (dialog?.open) dialog.close();
  const m = uiChrome();
  const agent = leaseAgents(hold.hits);
  const slots = hold.hits.map(leaseHitSlots).join("; ");
  if (choice === "cancel") {
    const group = `lease-cancel:${crypto.randomUUID()}`;
    undoGroupAuthors.set(group, USER_ACTOR.displayName);
    void withUndoableDocumentReplace(() => controller.restoreDocumentSnapshot(hold.before), group).then(() => {
      markCommitted();
      controller.setStatusMessage(formatMessage(m.leaseWarningCancelled, { agent, slots }));
    });
    return;
  }
  if (choice === "edit") for (const hit of hold.hits) acknowledgedLeases.add(leaseKey(hit.lease));
  void commitPendingUiChange(hold.summary).then(() => {
    controller.setStatusMessage(
      formatMessage(choice === "edit" ? m.leaseWarningEdited : m.leaseWarningExpired, { agent, slots }),
    );
  });
}

function installLeaseWarning(): void {
  const dialog = document.getElementById("dialog-lease-warning") as HTMLDialogElement | null;
  document.getElementById("lease-warning-edit")?.addEventListener("click", () => closeLeaseWarning("edit"));
  document.getElementById("lease-warning-cancel")?.addEventListener("click", () => closeLeaseWarning("cancel"));
  // Escape is Cancel.
  dialog?.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeLeaseWarning("cancel");
  });
}

/** Agent writes refused because you changed those slots during their lease: say so once each. */
let humanWinsSeen = -1;
function showHumanWins(notices: HumanWinsNotice[]): void {
  const newest = notices.at(-1)?.seq ?? 0;
  if (humanWinsSeen < 0) {
    humanWinsSeen = newest;
    return;
  }
  const fresh = notices.filter((n) => n.seq > humanWinsSeen);
  humanWinsSeen = Math.max(humanWinsSeen, newest);
  const last = fresh.at(-1);
  if (!last) return;
  const slots = last.slotIds.map((id) => describeSlotForNotes(id) ?? id).join(", ");
  controller.setStatusMessage(formatMessage(uiChrome().leaseHumanWins, { agent: last.agent, slots }));
}

function installLeaseChip(): void {
  const chip = document.getElementById("lease-chip");
  chip?.addEventListener("click", () => {
    if (!workspace || !currentLeases.length) return;
    const lease = currentLeases[leaseChipIndex++ % currentLeases.length]!;
    const block = leaseTargetBlock(workspace.getAllBlocks(false), lease.slotId) as Blockly.BlockSvg | undefined;
    if (!block) return;
    const scale = workspace.getScale();
    const view = workspace.getMetrics();
    if (block.height * scale < view.viewHeight * 0.8 && block.width * scale < view.viewWidth * 0.8) {
      workspace.centerOnBlock(block.id, true);
    } else {
      // A big subtree: show its top-left corner with the name tag.
      const xy = block.getRelativeToSurfaceXY();
      workspace.scroll(-(xy.x * scale - 40), -(xy.y * scale - 40));
    }
  });
  // Pulled bundles rebuild blocks: draw the markers again on the new blocks.
  workspace?.addChangeListener((event) => {
    if (event.type === Blockly.Events.FINISHED_LOADING && currentLeases.length) {
      queueMicrotask(() => renderLeaseMarkers(workspace, currentLeases, leaseTexts()));
    }
  });
}

function pulseAgentActivity(activity: {
  affectedSlotIds: string[];
  displayName: string;
  color: string;
}): void {
  for (const block of workspace.getAllBlocks(false)) {
    const slotId = slotIdFromBlock(block);
    if (slotId && activity.affectedSlotIds.includes(slotId)) {
      block.getSvgRoot()?.style.setProperty("outline", `2px solid ${activity.color}`);
      globalThis.setTimeout(() => block.getSvgRoot()?.style.removeProperty("outline"), 2500);
      if (followActiveAgent) {
        workspace.centerOnBlock(block.id);
      }
    }
  }
  statusMain.textContent = `${activity.displayName}: ${
    localizeStatus(detectLocale(), controller.getState().statusMessage)
  }`;
}

function restoreDocumentFromUndo(snapshot: DocumentSnapshot): void {
  applyingDocumentUndo = true;
  try {
    controller.restoreDocumentSnapshot(snapshot);
  } finally {
    applyingDocumentUndo = false;
    refreshUndoButtons();
  }
}

function withUndoableDocumentReplace<T>(fn: () => T | Promise<T>, group?: string): Promise<T> {
  const run = (): T | Promise<T> => fn();
  if (applyingDocumentUndo || !workspace) {
    try {
      return Promise.resolve(run() as T);
    } catch (err) {
      return Promise.reject(err);
    }
  }
  const nested = documentReplaceDepth > 0;
  documentReplaceDepth++;
  const before = nested ? null : controller.exportDocumentSnapshot();
  const finish = () => {
    documentReplaceDepth--;
    if (!nested && before) {
      fireDocumentSwap(
        workspace,
        before,
        controller.exportDocumentSnapshot(),
        restoreDocumentFromUndo,
        group,
      );
      refreshUndoButtons();
    }
  };
  try {
    const result = run();
    if (isThenable(result)) {
      return Promise.resolve(result).then(
        (value) => {
          finish();
          return value as T;
        },
        (err) => {
          finish();
          throw err;
        },
      );
    }
    finish();
    return Promise.resolve(result);
  } catch (err) {
    finish();
    return Promise.reject(err);
  }
}

function isThenable(value: unknown): value is Promise<unknown> {
  return Boolean(value) && typeof (value as { then?: unknown }).then === "function";
}

function collectConstraintWarnings(): Record<string, string> {
  const warnings: Record<string, string> = {};
  if (!workspace) return warnings;
  for (const block of workspace.getAllBlocks(false)) {
    const messages = blockConstraintMessages(block);
    if (messages.length) warnings[block.id] = messages.join("\n");
  }
  return warnings;
}

/** Spec row that stands for the selected block (itself or its nearest ancestor with a row). */
let specSelectionAnchorId: string | null = null;

function specChrome(): SpecChrome {
  return {
    warnings: collectConstraintWarnings(),
    selectedBlockId: specSelectionAnchorId ?? selectedBlockId,
    checkedBlockIds: specCheckedBlockIds,
  };
}

/** #218: Search overlay + docked find panel inside the Mapping canvas. */
function installCanvasPaneFind(): void {
  const toolboxWidth = () =>
    blocklyMount.querySelector<HTMLElement>(".blocklyToolboxDiv")?.offsetWidth ?? 0;
  let find: PaneFind | null = null;
  find = createPaneFind({
    host: blocklyMount,
    id: "mapping-canvas",
    titleKey: "searchMappingCanvasTitle",
    locale: detectLocale,
    panelLeft: toolboxWidth,
    adapter: canvasFindAdapter({
      workspace: () => workspace as unknown as CanvasWorkspaceLike,
      selectBlock: (blockId) => {
        const block = workspace.getBlockById(blockId);
        if (!block) return;
        const common = (Blockly as unknown as {
          common?: { setSelected?: (b: unknown) => void };
        }).common;
        common?.setSelected?.(block);
        applyBlockSelection(blockId, "blockly");
      },
      visibleRect: () => {
        const svg = (workspace as Blockly.WorkspaceSvg).getParentSvg?.();
        if (!svg) return null;
        const box = svg.getBoundingClientRect();
        const left = box.left + toolboxWidth();
        const top = box.top + (find?.isOpen() ? find.panel.offsetHeight : 0);
        return new DOMRect(left, top, Math.max(0, box.right - left), Math.max(0, box.bottom - top));
      },
    }),
  });
  paneFinds["mapping-canvas"] = find;
}

function panToBlock(block: BlockSvg): void {
  const ws = workspace as Blockly.WorkspaceSvg;
  if (typeof block.getRelativeToSurfaceXY !== "function" || typeof ws.scroll !== "function") {
    if (typeof ws.centerOnBlock === "function" && block.id) {
      // blockOnly=true → block.height/width (excludes `next` when those fields are correct)
      ws.centerOnBlock(block.id, true);
    }
    return;
  }
  const xy = block.getRelativeToSurfaceXY();
  const metrics = typeof ws.getMetrics === "function" ? ws.getMetrics() : null;
  if (!metrics) return;
  const scale = ws.scale ?? 1;
  // Prefer the rendered path size — block.height / getHeightWidth() can still
  // reflect the full statement stack for some ELEMENT trees.
  const pathBox = blockOwnPathClientRect(block);
  const hw = pathBox && pathBox.height > 0
    ? { width: pathBox.width / scale, height: pathBox.height / scale }
    : blockOwnWorkspaceSize(block);
  ws.scroll(
    -(xy.x + hw.width / 2) * scale + metrics.viewWidth / 2,
    -(xy.y + hw.height / 2) * scale + metrics.viewHeight / 2,
  );
}

function blockAndAncestorIds(block: Blockly.Block): string[] {
  const ids: string[] = [];
  for (let b: Blockly.Block | null = block; b; b = b.getParent()) ids.push(b.id);
  return ids;
}

function applyBlockSelection(blockId: string | null, origin: "blockly" | "spec"): void {
  if (applyingSelection) return;
  applyingSelection = true;
  try {
    selectedBlockId = blockId;
    specSelectionAnchorId = null;
    if (origin === "spec" && blockId && editorMode === "treemap" && canonicalDocIndex) {
      treemapSelectedBlockId = blockId;
      const node = canonicalDocIndex.nodes.get(blockId);
      if (node && node.parentId && node.type === "element") {
        // Zoom to owning ENTRY/CLUSTER so the selected leaf is visible in Treemap.
        treemapZoomRootId = computeAdaptiveSliceTarget(
          canonicalDocIndex,
          blockId,
          SLICE_NODE_THRESHOLD,
        );
      }
      renderTreemapAndModeBar();
      refreshMappingSpecView();
      return;
    }
    if (
      origin === "spec" &&
      blockId &&
      editorMode === "scoped-blockly" &&
      !workspace.getBlockById(blockId) &&
      canonicalDocIndex?.nodes.has(blockId)
    ) {
      applyingSelection = false;
      openNodeInScopedBlockly(blockId);
      return;
    }
    const block = blockId ? workspace.getBlockById(blockId) : null;
    syncHandlebarsClickHint();
    if (origin === "spec" && block) {
      // #246: go through Blockly's selection state, not BlockSvg.select() —
      // the latter only paints the outline, so the previous selection was
      // never cleared and a later canvas click left two blocks outlined.
      const common = (Blockly as unknown as {
        common?: { setSelected?: (b: unknown) => void };
      }).common;
      if (typeof common?.setSelected === "function") {
        common.setSelected(block);
      } else if (typeof (block as BlockSvg).select === "function") {
        (block as BlockSvg).select();
      }
      panToBlock(block as BlockSvg);
    }
    let specAnchorId: string | null = null;
    if (origin === "blockly" && block) {
      // #246: resolve the block (or its nearest ancestor) to a Spec row and,
      // in tabbed layout, show the tab of the canvas root that owns it.
      const anchorDoc = editorMode === "scoped-blockly" || !canonicalBlocklyState
        ? Blockly.serialization.workspaces.save(workspace)
        : canonicalBlocklyState;
      const anchor = specAnchorForBlocks(
        anchorDoc,
        blockAndAncestorIds(block),
      );
      specAnchorId = anchor?.blockId ?? null;
      specSelectionAnchorId = specAnchorId;
      if (anchor?.rootId) specChromeUi?.setActiveRootId(anchor.rootId);
    }
    refreshMappingSpecView();
    if (specAnchorId) scrollMappingSpecToBlock(specEditor, specAnchorId);
    if (block) {
      const allowMapped = lastBlocklyPointerAltKey;
      lastBlocklyPointerAltKey = false;
      const target = listeningTargetFromBlock(block, { allowMapped });
      if (target?.kind === "slot") controller.armSlot(target.slotId);
      else if (target?.kind === "source_block") {
        controller.armSourceQueryBlock(target.blockId);
      } else if (
        controller.getState().listeningSlotId ||
        controller.getState().listeningSourceBlockId
      ) {
        controller.clearListening();
      }
      const selSlotId = (block ? owningValueSlotId(block) : null) ?? block.getFieldValue?.("SLOT_ID");
      if (typeof selSlotId === "string" && selSlotId) {
        lastInspectedSlotId = selSlotId;
        highlightSourceXrefForSlot(selSlotId);
      } else {
        highlightSourceXrefForSlot(null);
      }
    } else if (
      controller.getState().listeningSlotId ||
      controller.getState().listeningSourceBlockId
    ) {
      controller.clearListening();
      highlightSourceXrefForSlot(null);
    } else {
      highlightSourceXrefForSlot(null);
    }
    if (activeTextView === "inspector") slotInspector?.refresh();
  } finally {
    applyingSelection = false;
  }
}

function fillListeningSourceQuery(blockId: string, path: string, format: string): void {
  const block = workspace.getBlockById(blockId);
  if (!block) {
    controller.clearListening();
    return;
  }
  const xpath = getSourceFormatHandler(format).pathToExpression(path);
  block.setFieldValue(xpath, "EXPRESSION");
  persistBlocklyCanvas();
  controller.clearListening();
  controller.setStatusMessage(`Mapped source query ${xpath}`);
}

function applyPendingDefaultsMap(): boolean {
  const pending = controller.consumePendingDefaultsMap();
  if (!pending) return false;
  if (editorMode === "treemap" && canonicalBlocklyState) {
    // Treemap Overview has no mounted workspace: hydrate the canonical JSON,
    // never the (empty) Blockly workspace, or the mapping is replaced (#390).
    const next = hydrateDefaultsMapInCanvasJson(
      canonicalBlocklyState,
      pending,
      blocklyLocale,
      targetFormatOf(controller.getState()),
    );
    updateCanonicalStateAndSync(next, { notify: false });
    return true;
  }
  runWithoutBlocklyEvents(() => {
    hydrateDefaultsMapArgument(workspace, pending, blocklyLocale, targetFormatOf(controller.getState()));
    separateContextMapFromProductTree(workspace);
  });
  persistBlocklyCanvas();
  return true;
}

let contextMapClearFrame = 0;

/** Re-measure after the browser has laid out the blocks. Headless workspaces report no size and stay put. */
function scheduleContextMapClearance(): void {
  if (typeof requestAnimationFrame !== "function") return;
  if (contextMapClearFrame) cancelAnimationFrame(contextMapClearFrame);
  contextMapClearFrame = requestAnimationFrame(() => {
    contextMapClearFrame = requestAnimationFrame(() => {
      contextMapClearFrame = 0;
      if (!workspace) return;
      if (separateContextMapFromProductTree(workspace)) {
        persistBlocklyCanvas({ notify: false });
      }
    });
  });
}

function applyDefaultContextMapFromCanvas(): void {
  const s = controller.getState();
  if (!s.skeleton.length) {
    controller.setStatusMessage("Load a target into Target schema first, then Apply default context map.");
    return;
  }
  const hasProduct = workspace.getTopBlocks(false).some((block) =>
    block.type !== "default_context_map" &&
    block.type !== "conversion_start" &&
    block.type !== "maps_create_with"
  );
  if (!hasProduct) {
    loadSkeletonIntoWorkspace(
      workspace,
      s.skeleton,
      s.model,
      null,
      blocklyLocale,
      targetFormatOf(s),
      { factory: false },
    );
  } else {
    applyDefaultContextMap(workspace, s.skeleton, (parent, insertion) =>
      attachOptionalRmChild(workspace, parent, insertion)
    );
  }
  persistBlocklyCanvas({ summary: "Apply default context map" });
  controller.setStatusMessage("Applied default context map");
  render();
}

/** Target refresh is a scaffold act: join new Default points, keep source-over-defaults. */
function applyDefaultContextMapAfterRefresh(): void {
  const s = controller.getState();
  if (!s.skeleton.length) return;
  const hasProduct = workspace.getTopBlocks(false).some((block) =>
    block.type !== "default_context_map" &&
    block.type !== "conversion_start" &&
    block.type !== "maps_create_with"
  );
  if (!hasProduct) return;
  applyDefaultContextMap(workspace, s.skeleton, (parent, insertion) =>
    attachOptionalRmChild(workspace, parent, insertion)
  );
  persistBlocklyCanvas({ summary: "Refresh target — apply default context map" });
}

let pendingToolboxState: ReturnType<WorkbenchController["getState"]> | null = null;

function syncToolbox(s: ReturnType<WorkbenchController["getState"]>): void {
  const sig = s.skeleton.length ? skeletonToolboxSignature(s.skeleton) : "";
  const key = `${s.target?.format ?? ""}|${s.templateId}|${sig}|${s.modelLanguage ?? ""}`;
  if (key === toolboxKey) return;
  if (s.skeleton.length) registerSchemaBlocksFromSkeleton(s.skeleton);
  const blocklyEl = document.getElementById("blockly-mount");
  if (editorMode === "treemap" || blocklyEl?.hidden) {
    // Updating Blockly's toolbox while #blockly-mount is display:none triggers
    // an internal Blockly.svgResize(workspace) that collapses <svg.blocklySvg> to 0x0.
    pendingToolboxState = s;
    return;
  }
  pendingToolboxState = null;
  toolboxKey = key;
  workspace.updateToolbox(buildDemoToolbox(blocklyLocale, {
    targetFormat: s.target?.format,
    skeleton: s.skeleton,
  }));
}

function targetFormatOf(s: ReturnType<WorkbenchController["getState"]>) {
  return s.target?.format ?? s.model.targetFormat;
}

function syncBlocklyWorkspace(s: ReturnType<WorkbenchController["getState"]>): void {
  if (!workspace) return;
  syncToolbox(s);
  if (!s.templateId && !s.blocklyState) {
    blocklySkeletonKey = "";
    blocklyLabelLanguage = "";
    blocklySlotSignature = "";
    runWithoutBlocklyEvents(() => {
      ensureDefaultsBlock(workspace, blocklyLocale, targetFormatOf(s), { factory: false });
      ensureConversionStartOnScaffold(workspace);
    });
    applyPendingDefaultsMap();
    return;
  }
  if (!s.templateId || !s.skeleton.length) {
    if (!(s.blocklyState && typeof s.blocklyState === "object" && (s.blocklyReloadToken || applyingDocumentUndo))) {
      blocklySkeletonKey = "";
      blocklyLabelLanguage = "";
      blocklySlotSignature = "";
      runWithoutBlocklyEvents(() => {
        ensureDefaultsBlock(workspace, blocklyLocale, targetFormatOf(s), { factory: false });
        ensureConversionStartOnScaffold(workspace);
      });
      applyPendingDefaultsMap();
      return;
    }
  }

  const skeletonKey = `${s.projectId}|${s.templateId}|${s.skeleton.length}|${s.blocklyReloadToken}`;
  const slotSignature = slotSignatureFrom(s.model.slots, s.model.loops ?? []);
  const labelLanguage = s.modelLanguage ?? "";

  if (skeletonKey !== blocklySkeletonKey || applyingDocumentUndo) {
    if (s.blocklyState && typeof s.blocklyState === "object") {
      const savedState = relabelBlocklyJsonFromSkeleton(
        migrateForEachSourceState(s.blocklyState) as BlocklyWorkspaceJson,
        s.skeleton,
      );
      const idx = indexDocument(savedState, currentValidationErrorIds(s));
      const stayInTreemap = applyingDocumentUndo && editorMode === "treemap";
      const hasRoot = Boolean(idx.primaryRootId ?? idx.compositionId);
      const savedView = s.viewState;
      const openTreemap = hasRoot && (
        stayInTreemap ||
        shouldAutoOpenTreemap(idx.totalBlocks, hasRoot, savedView?.editorMode)
      );
      if (openTreemap) {
        if (savedView?.treemapZoomRootId && idx.nodes.has(savedView.treemapZoomRootId)) {
          treemapZoomRootId = savedView.treemapZoomRootId;
        }
        if (savedView?.treemapOuterLayout === "columns" || savedView?.treemapOuterLayout === "pack") {
          treemapOuterLayout = savedView.treemapOuterLayout;
        }
        if (savedView?.treemapStatusFilter) {
          treemapStatusFilter = savedView.treemapStatusFilter as TreemapStatusFilter;
        }
        // Default/large template (or Treemap Undo): stay in Treemap Overview (zero WorkspaceSvg mount).
        runWithoutBlocklyEvents(() => {
          workspace.clear();
        });
        enterTreemapMode(savedState, { keepZoom: stayInTreemap || Boolean(savedView?.treemapZoomRootId) });
        blocklySkeletonKey = skeletonKey;
        blocklyLabelLanguage = labelLanguage;
        blocklySlotSignature = slotSignature;
        if (s.blocklyReloadToken > 0 && !applyingDocumentUndo) {
          const derived = extractModelFromBlocklyJson(savedState, s.skeleton);
          controller.syncFromBlockly(
            savedState,
            derived.slots,
            derived.loops,
            derived.optionalRm,
            {
              targetSignature: derived.targetSignature,
              unsupported: derived.unsupported,
              sheetNames: derived.sheetNames,
              instanceEncodings: derived.instanceEncodings,
              functions: derived.functions,
              includes: derived.includes,
              markDirty: false,
            },
          );
          blocklySlotSignature = slotSignatureFrom(derived.slots, derived.loops);
        }
        applyPendingDefaultsMap();
        return;
      }
      activeSliceHandle = null;
      editorMode = "full-blockly";
      canonicalBlocklyState = structuredClone(savedState);
      canonicalDocIndex = idx;
      // Unhide #blockly-mount before loading/laying out blocks so Blockly
      // measures the real container dimensions instead of 0x0.
      renderTreemapAndModeBar();
      runWithoutBlocklyEvents(() => {
        if (s.skeleton.length) registerSchemaBlocksFromSkeleton(s.skeleton);
        registerRmBlocksFromJson(savedState as Record<string, unknown>);
        workspace.clear();
        Blockly.serialization.workspaces.load(
          savedState as Record<string, unknown>,
          workspace,
        );
        if (!findDefaultsBlock(workspace)) {
          ensureDefaultsBlock(workspace, blocklyLocale, targetFormatOf(s), { factory: false });
        }
        ensureConversionStartOnScaffold(workspace);
        applyModelLoops(workspace, s.model);
        refreshWorkspaceConstraints(workspace);
        relabelWorkspaceFromSkeleton(workspace, s.skeleton);
      });
      lockWorkspaceRootsExpanded(workspace);
      refreshAiReviewMarkers(workspace);
      separateContextMapFromProductTree(workspace);
      blocklySkeletonKey = skeletonKey;
      blocklyLabelLanguage = labelLanguage;
      blocklySlotSignature = slotSignature;
      renderTreemapAndModeBar();
      Blockly.svgResize(workspace);
      Blockly.renderManagement?.finishQueuedRenders?.();
      const derived = workspaceToModelJson(workspace);
      if (s.blocklyReloadToken > 0) {
        controller.syncFromBlockly(
          Blockly.serialization.workspaces.save(workspace),
          derived.slots,
          derived.loops,
          derived.optionalRm,
          {
            targetSignature: derived.targetSignature,
            unsupported: derived.unsupported,
            sheetNames: derived.sheetNames,
            instanceEncodings: derived.instanceEncodings,
            functions: derived.functions,
            includes: derived.includes,
            markDirty: false,
          },
        );
      }
      applyPendingDefaultsMap();
      scheduleContextMapClearance();
      return;
    } else {
      const effectiveSkeleton = s.scaffoldMode === "sparse"
        ? filterSkeletonMandatoryOnly(s.skeleton)
        : s.skeleton;
      const countSkel = (nodes: typeof effectiveSkeleton): number =>
        nodes.reduce((sum, n) => sum + 1 + countSkel(n.children), 0);
      if (shouldAutoOpenTreemap(countSkel(effectiveSkeleton), effectiveSkeleton.length > 0)) {
        const pendingMap = controller.consumePendingDefaultsMap();
        const { blocklyState: headState, extract: derived } = scaffoldBlocklyFromSkeleton(
          effectiveSkeleton,
          s.model,
          {
            uiLanguage: blocklyLocale,
            targetFormat: targetFormatOf(s),
            defaultsMap: pendingMap ?? undefined,
          },
        );
        runWithoutBlocklyEvents(() => {
          workspace.clear();
        });
        enterTreemapMode(headState as BlocklyWorkspaceJson);
        blocklySkeletonKey = skeletonKey;
        blocklyLabelLanguage = labelLanguage;
        blocklySlotSignature = slotSignature;
        if (s.blocklyReloadToken > 0) {
          controller.syncFromBlockly(
            headState,
            derived.slots,
            derived.loops,
            derived.optionalRm,
            {
              targetSignature: derived.targetSignature,
              unsupported: derived.unsupported,
              sheetNames: derived.sheetNames,
              instanceEncodings: derived.instanceEncodings,
              functions: derived.functions,
              includes: derived.includes,
              markDirty: false,
            },
          );
          blocklySlotSignature = slotSignatureFrom(derived.slots, derived.loops);
        }
        return;
      }
      activeSliceHandle = null;
      editorMode = "full-blockly";
      renderTreemapAndModeBar();
      const hadPending = applyPendingDefaultsMap();
      loadSkeletonIntoWorkspace(
        workspace,
        effectiveSkeleton,
        s.model,
        s.listeningSlotId,
        blocklyLocale,
        targetFormatOf(s),
        { factory: !hadPending },
      );
      const savedFull = Blockly.serialization.workspaces.save(workspace) as BlocklyWorkspaceJson;
      canonicalBlocklyState = savedFull;
      canonicalDocIndex = indexDocument(savedFull);
      renderTreemapAndModeBar();
      Blockly.svgResize(workspace);
      Blockly.renderManagement?.finishQueuedRenders?.();
      const derived = workspaceToModelJson(workspace);
      if (s.blocklyReloadToken > 0) {
        controller.syncFromBlockly(
          savedFull,
          derived.slots,
          derived.loops,
          derived.optionalRm,
          {
            targetSignature: derived.targetSignature,
            unsupported: derived.unsupported,
            sheetNames: derived.sheetNames,
            instanceEncodings: derived.instanceEncodings,
            functions: derived.functions,
            includes: derived.includes,
            markDirty: false,
          },
        );
      }
    }
    blocklySkeletonKey = skeletonKey;
    blocklyLabelLanguage = labelLanguage;
    blocklySlotSignature = slotSignature;
    applyPendingDefaultsMap();
    separateContextMapFromProductTree(workspace);
    scheduleContextMapClearance();
    focusPrimaryClinicalRootInViewport(workspace);
    return;
  }

  if (labelLanguage !== blocklyLabelLanguage) {
    runWithoutBlocklyEvents(() => {
      relabelWorkspaceFromSkeleton(workspace, s.skeleton);
    });
    if (canonicalBlocklyState) {
      canonicalBlocklyState = relabelBlocklyJsonFromSkeleton(canonicalBlocklyState, s.skeleton);
      canonicalDocIndex = indexDocument(canonicalBlocklyState, currentValidationErrorIds(s));
      if (editorMode === "treemap") {
        renderTreemapAndModeBar();
        refreshMappingSpecView(canonicalBlocklyState);
      }
    }
    blocklyLabelLanguage = labelLanguage;
    toolboxKey = "";
    syncToolbox(s);
  }

  if (slotSignature !== blocklySlotSignature) {
    if (editorMode !== "full-blockly" && canonicalBlocklyState) {
      // Single write path (Phase B, #36): patch canonical Blockly JSON headlessly
      // when AI Chat, Import Suggestions, or controller mutations update s.model
      // while Treemap Overview or Scoped Blockly is active.
      const synced = syncModelToBlocklyState(
        canonicalBlocklyState,
        s.model,
        s.skeleton,
      ) as BlocklyWorkspaceJson;
      canonicalBlocklyState = synced;
      canonicalDocIndex = indexDocument(canonicalBlocklyState, currentValidationErrorIds(s));
      blocklySlotSignature = slotSignature;
      controller.syncCanvasSnapshot(canonicalBlocklyState);
      refreshMappingSpecView(canonicalBlocklyState);
      if (editorMode === "treemap") {
        renderTreemapAndModeBar();
      } else if (editorMode === "scoped-blockly" && activeSliceHandle) {
        try {
          const { sliceJson, handle } = extractSlice(
            canonicalBlocklyState,
            activeSliceHandle.targetBlockId,
            { collapseUnmappedOptionalClusters: true },
          );
          activeSliceHandle = handle;
          runWithoutBlocklyEvents(() => {
            workspace.clear();
            Blockly.serialization.workspaces.load(sliceJson as Record<string, unknown>, workspace);
          });
          refreshAiReviewMarkers(workspace);
        } catch {
          // Slice target no longer exists; keep canonical state updated.
        }
      }
      refreshUndoButtons();
    } else {
      const derived = workspaceToModelJson(workspace);
      const canvasSig = slotSignatureFrom(derived.slots, derived.loops);
      if (canvasSig !== slotSignature) {
        replaceCanvasUndoable(workspace, () => {
          applyModelExpressions(workspace, s.model);
        }, aiWriteInProgress()?.origin.turnId);
        refreshAiReviewMarkers(workspace);
      }
      blocklySlotSignature = slotSignature;
      controller.syncCanvasSnapshot(Blockly.serialization.workspaces.save(workspace));
      refreshUndoButtons();
    }
  }

  highlightListeningSlot(workspace, s.listeningSlotId, s.listeningSourceBlockId);
  applyPendingDefaultsMap();
}

function bind(id: string, handler: () => void | Promise<void>): void {
  document.getElementById(id)?.addEventListener("click", () => void handler());
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

installInfoTips();
installUrlLoadUi({
  dialog: requireEl<HTMLDialogElement>("dialog-load-url"),
  title: requireEl("load-url-title"),
  hint: requireEl("load-url-hint"),
  input: requireEl<HTMLInputElement>("load-url-input"),
  error: requireEl("load-url-error"),
  history: requireEl("load-url-history"),
  historyHeading: requireEl("load-url-history-heading"),
  cancel: requireEl<HTMLButtonElement>("load-url-cancel"),
  storage: localStorage,
  kinds: {
    schema: {
      main: requireEl<HTMLButtonElement>("btn-load-schema"),
      chevron: requireEl<HTMLButtonElement>("btn-load-schema-menu"),
      menu: requireEl("menu-load-schema"),
      fromFile: () => controller.loadSchema(),
      fromUrl: (url) => controller.loadSchemaFromUrl(url),
      refresh: {
        fromFile: () => void refreshSchemaFromFile(),
        fromUrl: (url) => refreshSchemaFromUrl(url),
      },
      title: uiChrome().loadSchemaFromUrl,
      hint: uiChrome().loadSchemaUrlHint,
      placeholder: "https://raw.githubusercontent.com/…/schema.json",
      historyHeading: uiChrome().recentSchemaUrls,
      github: {
        label: uiChrome().fromGithubTemplate,
        title: uiChrome().githubTemplateTitle,
        hint: uiChrome().githubTemplateHint,
        placeholder: DEFAULT_GITHUB_TEMPLATE_URL,
      },
    },
    example: {
      main: requireEl<HTMLButtonElement>("btn-add-example"),
      chevron: requireEl<HTMLButtonElement>("btn-add-example-menu"),
      menu: requireEl("menu-add-example"),
      fromFile: () => controller.addExample(),
      fromUrl: (url) => controller.addExampleFromUrl(url),
      fromGitHubDirectory: (url) => controller.addExamplesFromGitHubDirectory(url),
      title: uiChrome().addExampleFromUrl,
      hint: uiChrome().addExampleUrlHint,
      placeholder: "https://raw.githubusercontent.com/…/example.json",
      historyHeading: uiChrome().recentExampleUrls,
      bulkLocal: {
        label: uiChrome().fromLocalFolder,
        fromDirectory: () => controller.addExamplesFromLocalDirectory(),
      },
      bulkGitHubDir: {
        label: uiChrome().fromGithubFolder,
        title: uiChrome().githubFolderTitle,
        hint: uiChrome().githubFolderHint,
        placeholder: DEFAULT_GITHUB_EXAMPLES_URL,
      },
    },
    target: {
      main: requireEl<HTMLButtonElement>("btn-open-template"),
      chevron: requireEl<HTMLButtonElement>("btn-open-template-menu"),
      menu: requireEl("menu-open-template"),
      fromFile: () => openJointLoadDialog(),
      fromUrl: (url) => withUndoableDocumentReplace(() => controller.openTemplateFromUrl(url)),
      title: uiChrome().loadTargetFromUrl,
      hint: uiChrome().loadTargetUrlHint,
      placeholder: "https://github.com/Ehrlibs/openEHR-model-examples/blob/main/local/…",
      historyHeading: uiChrome().recentTargetUrls,
      refresh: {
        fromFile: () => void refreshTargetFromFile(),
        fromUrl: (url) => refreshTargetFromUrl(url),
      },
      github: {
        label: uiChrome().fromGithubTemplate,
        title: uiChrome().githubTemplateOpenTitle,
        hint: uiChrome().githubTemplateHint,
        placeholder: DEFAULT_GITHUB_TEMPLATE_URL,
      },
    },
  },
});

bind("btn-undo", () => performUndo(false));
bind("btn-redo", () => performUndo(true));

document.addEventListener("keydown", (ev) => {
  const target = ev.target as HTMLElement | null;
  const inEditable = Boolean(
    target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable ||
        Boolean(target.closest(".cm-editor"))),
  );

  // Ctrl+S / Cmd+S: flush autosave immediately (or open Save snapshot dialog if clean).
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "s") {
    ev.preventDefault();
    if (!controller.hasWorkspaceContent()) return;
    if (controller.getState().saveStatus.dirty) {
      void controller.flushAutosave().then(() => {
        controller.setStatusMessage("Saved snapshot to browser storage");
      });
    } else {
      openSaveAsDialog();
    }
    return;
  }

  // Escape cancels listening mode when no modal dialog, menu, find bar, or input consumes it.
  if (ev.key === "Escape" && !ev.defaultPrevented && !inEditable) {
    if (document.querySelector("dialog[open], .split-btn-menu:not([hidden]), .tm-context-menu:not([hidden]), .pane-find-bar:not([hidden])")) {
      return;
    }
    if (editorMode === "treemap" && treemapPopover?.isOpen()) {
      treemapPopover.close();
      return;
    }
    const ls = controller.getState();
    if (ls.listeningSlotId || ls.listeningSourceBlockId) {
      ev.preventDefault();
      controller.clearListening();
      controller.setStatusMessage("Cancelled listening");
      return;
    }
  }

  if (editorMode !== "treemap") return;
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
  if (inEditable) return;
  const key = ev.key.toLowerCase();
  if (key === "z" && !ev.shiftKey) {
    ev.preventDefault();
    void performUndo(false);
  } else if (key === "y" || (key === "z" && ev.shiftKey)) {
    ev.preventDefault();
    void performUndo(true);
  }
});
bind("btn-open-canvas", () => openCanvasSnapshot());

function openCanvasSnapshot(): void {
  const state = controller.getState();
  const filenameBase = (state.templateId || "mapping-canvas").replace(/[^A-Za-z0-9._-]+/g, "-");
  const title = state.templateId
    ? `intEHRgrator — ${state.templateId}`
    : "intEHRgrator — Mapping canvas";
  const popup = openAgentObserver(workspace, { title, filenameBase })
    ?? openWorkspaceSnapshotWindow(workspace, {
      title,
      filenameBase,
      onBlocked: (svgXml, base) => {
        if (svgXml) void host.downloadText(`${base}.svg`, svgXml, "image/svg+xml");
        statusMain.textContent = localizeStatus(
          detectLocale(),
          svgXml
            ? "Popup blocked — downloaded SVG instead."
            : "Popup blocked and the canvas is empty.",
        );
      },
    });
  if (popup) {
    statusMain.textContent = localizeStatus(detectLocale(), "Opened agent observer / canvas snapshot.");
  }
}
bind("btn-run-test", () => {
  // Run every test file so all tabs get a fresh warning / ok mark (#246).
  controller.runAllTests();
  const result = controller.getState().testResult;
  if (result?.ok && result.output !== undefined) {
    betterFormBridge?.pushComposition(result.output);
  }
});
/** Machine preference: users on slow computers pause auto-run once and it stays paused. */
const AUTO_RUN_PAUSED_KEY = "intehrgrator.autoRunPaused";
try {
  if (globalThis.localStorage?.getItem(AUTO_RUN_PAUSED_KEY) === "1" && controller.getState().settings.autoplay) {
    controller.toggleAutoplay();
  }
} catch {
  // Storage unavailable (private mode / sandbox): keep the default (on).
}
bind("btn-autoplay", () => {
  controller.toggleAutoplay();
  try {
    globalThis.localStorage?.setItem(
      AUTO_RUN_PAUSED_KEY,
      controller.getState().settings.autoplay ? "0" : "1",
    );
  } catch {
    // ignore
  }
});
bind("btn-better-form", () => {
  const opened = betterFormBridge?.openViewer() ?? null;
  if (!opened) {
    statusMain.textContent = localizeStatus(detectLocale(), chrome("en").betterPopupBlocked);
    return;
  }
  const result = controller.getState().testResult;
  if (result?.output !== undefined) betterFormBridge?.pushComposition(result.output);
});
bind("btn-new-project", () => void handleNewProject());
bind("btn-load-project", () => void openLoadProjectDialog());
bind("btn-save-project", () => openSaveAsDialog());
bind("btn-export-project", () => controller.exportProject());
document.getElementById("listening-chip-cancel")?.addEventListener("click", () => {
  controller.clearListening();
  controller.setStatusMessage("Cancelled listening");
});
document.getElementById("status-save")?.addEventListener("click", () => {
  void openLoadProjectDialog();
});
document.getElementById("test-run-summary-badge")?.addEventListener("click", () => {
  showOutputTab("test");
});
bind("btn-import-project", () =>
  void replaceProjectWithFreshHistory(() => controller.importProject(), "Import project")
);
const importAiDialog = installImportAiDialog({
  dialog: requireEl<HTMLDialogElement>("dialog-import-ai"),
  textarea: requireEl<HTMLTextAreaElement>("import-ai-text"),
  report: requireEl("import-ai-report"),
  cancel: requireEl<HTMLButtonElement>("import-ai-cancel"),
  clipboard: requireEl<HTMLButtonElement>("import-ai-clipboard"),
  copyErrors: requireEl<HTMLButtonElement>("import-ai-copy-errors"),
  openButton: requireEl<HTMLButtonElement>("btn-import-ai"),
  formatDocUrl: pinnedDocUrl("docs/AI_SUGGESTION_FORMAT.md"),
  readClipboard: () => controller.readClipboardText(),
  copyToClipboard: (text) => host.copyToClipboard(text),
  // A pasted AI answer is an AI change too (ADR 0014), with its own undo step.
  importText: (text) => {
    let report!: ReturnType<typeof controller.importAiSuggestions>;
    void withAiCommit({ provider: "copy-paste" }, () => {
      report = asAiWriteSync(() =>
        chatService().importSuggestions(text, undefined, { actor: aiChatActor({ provider: "copy-paste" }) })
      );
    });
    return report;
  },
  notes: requireEl("import-ai-notes"),
  describeSlot: (slotId) => describeSlotForNotes(slotId),
  onAnswer: (question, index, option) => aiChat?.answerQuestion(question, index, option),
});
let aiChat: AiChatPanelHandle | null = null;

/** "Device details › Name" for a slot id in AI Notes (falls back to the id tail). */
function describeSlotForNotes(slotId: string): string | undefined {
  const state = controller.getState();
  const norm = (id: string) => id.replace(/\/{2,}/g, "/");
  const row = listSlotsInspect(state.skeleton, state.model).find((r) => r.slotId === slotId || norm(r.slotId) === norm(slotId));
  const label = row?.pathLabel ? row.pathLabel.split(" › ").slice(-2).join(" › ") : row?.label;
  return label || undefined;
}

aiChat = installAiChatPanel({
  panel: requireEl("ai-chat-panel"),
  stack: requireEl("output-stack"),
  tabs: requireEl("output-tabs"),
  storage: localStorage,
  projectId: () => controller.getState().projectId,
  hasCredentials: () => hasAiCredentials(localStorage),
  openCredentials: () => openAiCredentialsDialog(),
  buildProjectContext: (delivery) => controller.buildAiPromptText(delivery ?? lastAiDelivery()),
  getDelivery: () => lastAiDelivery(),
  setDelivery: (delivery) => localStorage.setItem("intehrgrator.aiDelivery", delivery),
  getAttachOriginalTarget: () => controller.getAiAttachOriginalTarget(),
  setAttachOriginalTarget: (on) => controller.setAiAttachOriginalTarget(on),
  copyToClipboard: (text) => host.copyToClipboard(text),
  pickTextFile: () => host.pickTextFile(".md,.txt,.json,text/markdown,text/plain,application/json"),
  fetchText: async (url) => (await host.fetchTextUrl(url)).text,
  downloadText: (filename, text) => void host.downloadText(filename, text, "application/json"),
  openImportDialog: (text) => void importAiDialog.open(text),
  runTurn: (request) => runAiChatTurn(request),
  model: () => loadAiCredentials(localStorage)?.model ?? "",
  setStatus: (message) => controller.setStatusMessage(message),
  formatError: (err) => formatCallAiError(err),
  describeSlot: (slotId) => describeSlotForNotes(slotId),
  onLayout: () => {
    if (workspace) Blockly.svgResize(workspace);
  },
});
installAddToAiChatMenus();
installCopyAiMenu();
installLocalMcpDialog();
installExampleSetsMenu();
installFunctionLibraryUi();
installFileMenu();
installSettingsMenu();
installHelpMenu();

const HELP_TUTORIAL_URL =
  "https://github.com/regionstockholm/intehrgrator/blob/main/docs/TUTORIAL.md";
const HELP_ISSUES_URL =
  "https://github.com/regionstockholm/intehrgrator/issues/new/choose";
const HELP_README_URL =
  "https://github.com/regionstockholm/intehrgrator/blob/main/README.md";

function installRecommendedVersionPopup(): void {
  const dialog = document.getElementById("dialog-recommended-version") as HTMLDialogElement | null;
  const message = document.getElementById("recommended-version-message");
  const recommendedLink = document.getElementById("recommended-version-link") as HTMLAnchorElement | null;
  const bleedingEdgeLink = document.getElementById(
    "recommended-version-bleeding-edge-link",
  ) as HTMLAnchorElement | null;
  const tutorialLink = document.getElementById("recommended-version-tutorial-link") as HTMLAnchorElement | null;
  const readmeLink = document.getElementById("recommended-version-readme-link") as HTMLAnchorElement | null;
  const dismissButton = document.getElementById("recommended-version-dismiss") as HTMLButtonElement | null;
  const dontShowAgainCheckbox = document.getElementById(
    "recommended-version-dont-show-again",
  ) as HTMLInputElement | null;
  if (
    !dialog || !message || !recommendedLink || !bleedingEdgeLink || !tutorialLink || !readmeLink ||
    !dismissButton
  ) {
    return;
  }
  void maybeShowRecommendedVersionPopup(
    { dialog, message, recommendedLink, bleedingEdgeLink, tutorialLink, readmeLink, dismissButton, dontShowAgainCheckbox },
    { tutorialUrl: HELP_TUTORIAL_URL, readmeUrl: HELP_README_URL },
  );
}

function installFileMenu(): void {
  const trigger = document.getElementById("btn-menu-file");
  const menu = document.getElementById("menu-file");
  if (!(trigger instanceof HTMLButtonElement) || !menu) return;
  const handle = installAnchoredMenu({
    menu,
    trigger,
    roots: [trigger],
    referenceEls: [trigger],
  });
  menu.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => handle.close());
  });
}

function installSettingsMenu(): void {
  applyAnimationSetting();

  if (typeof globalThis.matchMedia === "function") {
    const mq = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", () => applyAnimationSetting());
    }
  }

  const trigger = document.getElementById("btn-menu-settings");
  const menu = document.getElementById("menu-settings");
  if (!(trigger instanceof HTMLButtonElement) || !menu) return;

  installAnchoredMenu({
    menu,
    trigger,
    roots: [trigger],
    referenceEls: [trigger],
    minWidth: 255,
  });

  menu.querySelectorAll<HTMLInputElement>('input[name="settings-animations"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      const val = radio.value;
      if (val === "system" || val === "on" || val === "off") {
        try {
          localStorage.setItem(ANIMATIONS_STORAGE_KEY, val);
        } catch {
          // Ignore storage errors.
        }
        applyAnimationSetting();
      }
    });
  });

  const resetBtn = document.getElementById("btn-settings-animations-reset");
  resetBtn?.addEventListener("click", () => {
    try {
      localStorage.setItem(ANIMATIONS_STORAGE_KEY, "system");
    } catch {
      // Ignore storage errors.
    }
    applyAnimationSetting();
  });
}

function installHelpMenu(): void {
  const main = document.getElementById("btn-help");
  const menu = document.getElementById("menu-help");
  if (!(main instanceof HTMLButtonElement) || !menu) {
    return;
  }

  const handle = installAnchoredMenu({
    menu,
    trigger: main,
    roots: [main],
    referenceEls: [main],
    minWidth: main,
  });

  menu.querySelectorAll<HTMLAnchorElement>("a.split-btn-menu-link").forEach((link) => {
    link.addEventListener("click", () => handle.close());
  });
}

function lastAiDelivery(): "inline" | "attach" | "uri" {
  const raw = localStorage.getItem("intehrgrator.aiDelivery");
  if (raw === "attach" || raw === "uri" || raw === "inline") return raw;
  return "inline";
}

let localModelLoadingPct: number | undefined;
let localModelLastError: string | null = null;

function syncLocalModelUi(): void {
  const status = getSharedSemanticIndex().getModelStatus();
  if (status === "loaded" || status === "loading") {
    localModelLastError = null;
  }
  const visualState = status === "unloaded" && localModelLastError ? "error" : status;
  const messages = uiChrome();

  const aiMenuBtn = document.getElementById("btn-copy-ai");
  if (aiMenuBtn instanceof HTMLButtonElement) {
    aiMenuBtn.dataset.localModelState = visualState;
    const baseTitle = hasAiCredentials(localStorage)
      ? messages.callAiTitle
      : messages.copyPromptTitle;
    if (visualState === "loaded") {
      aiMenuBtn.title = `${baseTitle} — EmbeddingGemma: ${messages.localSearchModelLoaded}`;
    } else if (visualState === "loading") {
      aiMenuBtn.title = `${baseTitle} — EmbeddingGemma: ${messages.localSearchModelLoading}`;
    } else if (visualState === "error") {
      aiMenuBtn.title =
        `${baseTitle} — EmbeddingGemma: ${messages.localSearchModelError} (${localModelLastError})`;
    } else {
      aiMenuBtn.title = baseTitle;
    }
  }

  const preloadLocalBtn = document.getElementById("btn-preload-local-model");
  if (preloadLocalBtn instanceof HTMLButtonElement) {
    preloadLocalBtn.disabled = status !== "unloaded";
  }

  const indicator = document.getElementById("ai-local-model-indicator");
  if (indicator instanceof HTMLElement) {
    indicator.dataset.modelState = visualState;
  }

  const spinner = document.getElementById("ai-local-model-spinner");
  if (spinner instanceof HTMLElement) {
    spinner.hidden = status !== "loading";
  }

  const statusText = document.getElementById("ai-local-model-status-text");
  if (statusText) {
    if (visualState === "loaded") {
      statusText.textContent = messages.localSearchModelLoaded;
    } else if (visualState === "loading") {
      statusText.textContent = localModelLoadingPct !== undefined
        ? `${messages.localSearchModelLoading} ${localModelLoadingPct}%`
        : messages.localSearchModelLoading;
    } else if (visualState === "error") {
      statusText.textContent = messages.localSearchModelError;
    } else {
      statusText.textContent = messages.localSearchModelNotLoaded;
    }
  }

  const errorEl = document.getElementById("ai-local-model-error");
  if (errorEl instanceof HTMLElement) {
    if (visualState === "error" && localModelLastError) {
      errorEl.textContent = localModelLastError;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
  }

  const unloadLocalBtn = document.getElementById("btn-unload-local-model");
  if (unloadLocalBtn instanceof HTMLButtonElement) {
    unloadLocalBtn.disabled = status !== "loaded";
  }
}

function installCopyAiMenu(): void {
  const main = document.getElementById("btn-copy-ai");
  const menu = document.getElementById("menu-copy-ai");
  if (!(main instanceof HTMLButtonElement) || !menu) return;

  const handle = installAnchoredMenu({
    menu,
    trigger: main,
    roots: [main],
    referenceEls: [main],
    minWidth: main,
  });

  const desktopSection = document.getElementById("ai-menu-desktop");
  if (desktopSection && isDesktopEnvironment()) desktopSection.hidden = false;

  syncLocalModelUi();
  getSharedSemanticIndex().onModelStatusChange(() => syncLocalModelUi());
  main.addEventListener("click", () => syncLocalModelUi());

  menu.querySelectorAll<HTMLButtonElement>("[data-ai-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.aiAction;
      handle.close();
      if (action === "credentials") {
        openAiCredentialsDialog();
      } else if (action === "local-mcp") {
        openLocalMcpDialog();
      } else if (action === "languages") {
        openAiLanguagesDialog();
      } else if (action === "preload-local-model") {
        void (async () => {
          localModelLastError = null;
          localModelLoadingPct = undefined;
          syncLocalModelUi();
          try {
            await getSharedSemanticIndex().preloadModel((p) => {
              if (typeof p.progressPct === "number") {
                localModelLoadingPct = p.progressPct;
              }
              if (p.message) {
                statusMain.hidden = false;
                statusMain.textContent = p.message;
              }
              syncLocalModelUi();
            });
            localModelLastError = null;
            localModelLoadingPct = undefined;
            statusMain.hidden = false;
            statusMain.textContent = uiChrome().localSearchModelLoadedStatus;
          } catch (err) {
            localModelLoadingPct = undefined;
            const msg = err instanceof Error ? err.message : String(err);
            localModelLastError = msg;
            statusMain.hidden = false;
            statusMain.textContent = formatMessage(uiChrome().localSearchModelLoadFailed, {
              error: msg,
            });
          } finally {
            syncLocalModelUi();
          }
        })();
      } else if (action === "unload-local-model") {
        void (async () => {
          localModelLastError = null;
          await getSharedSemanticIndex().unloadModel();
          treemapSemanticScores = null;
          setTreemapSemanticStatus(null);
          if (editorMode === "treemap") renderTreemapAndModeBar();
          statusMain.hidden = false;
          statusMain.textContent = uiChrome().localSearchModelUnloaded;
          syncLocalModelUi();
        })();
      }
    });
  });

  // #277: raw target file in copy & paste prompts only on request (saved per project).
  const attachTarget = document.getElementById("menu-ai-attach-target");
  if (attachTarget instanceof HTMLInputElement) {
    attachTarget.addEventListener("change", () => controller.setAiAttachOriginalTarget(attachTarget.checked));
    document.getElementById("btn-copy-ai")?.addEventListener("click", () => {
      attachTarget.checked = controller.getAiAttachOriginalTarget();
    });
  }

  menu.querySelectorAll<HTMLButtonElement>("[data-ai-delivery]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delivery = btn.dataset.aiDelivery;
      if (delivery !== "inline" && delivery !== "attach" && delivery !== "uri") return;
      localStorage.setItem("intehrgrator.aiDelivery", delivery);
      handle.close();
      void controller.copyAiPrompt(delivery);
    });
  });

  updateCopyAiButtonLabel();
}

function installFunctionLibraryUi(): void {
  const dialog = document.getElementById("dialog-functions");
  const clashDialog = document.getElementById("dialog-function-clash");
  const contributeDialog = document.getElementById("dialog-function-contribute");
  const button = document.getElementById("btn-functions");
  if (
    !(dialog instanceof HTMLDialogElement) ||
    !(clashDialog instanceof HTMLDialogElement) ||
    !(contributeDialog instanceof HTMLDialogElement) ||
    !(button instanceof HTMLButtonElement)
  ) {
    return;
  }
  functionLibraryUi = mountFunctionLibraryDialog({
    dialog,
    clashDialog,
    contributeDialog,
    getWorkspace: () => workspace,
    controller,
    persistCanvas: () => persistBlocklyCanvas(),
  });
  button.addEventListener("click", () => functionLibraryUi?.open());
}

function installExampleSetsMenu(): void {
  const main = document.getElementById("btn-example-sets");
  const menu = document.getElementById("menu-example-sets");
  if (!(main instanceof HTMLButtonElement) || !menu) {
    return;
  }

  let catalog: ExampleSetCatalog | null = null;
  let catalogUrl: string | null = null;
  let loading = false;
  let handle: ReturnType<typeof installAnchoredMenu> | null = null;

  const appendItem = (
    label: string,
    onClick: () => void,
    className = "split-btn-menu-item",
    disabled = false,
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    btn.role = "menuitem";
    btn.textContent = label;
    btn.disabled = disabled;
    if (!disabled) {
      btn.addEventListener("click", () => {
        handle?.close();
        onClick();
      });
    }
    menu.append(btn);
    return btn;
  };

  const confirmReplace = (): boolean => {
    if (!controller.hasWorkspaceContent()) return true;
    return confirm(uiChrome().confirmLoadExampleSet);
  };

  let filterQuery = "";

  const loadSet = (set: ExampleSet) => {
    if (!confirmReplace()) return;
    currentLoadedExampleSet = set;
    currentExampleCatalog = catalog;
    void (async () => {
      try {
        await replaceProjectWithFreshHistory(
          () => controller.loadExampleSet(set),
          `Load example set ${set.id}`,
        );
        updateOnboardingCardVisibility();
        updateCompareAnswerButton();
      } catch {
        // Status bar already has the error.
      }
    })();
  };

  const renderMenu = () => {
    const prevScroll = menu.scrollTop;
    menu.replaceChildren();
    if (loading) {
      appendItem(uiChrome().loadingCatalog, () => {}, "split-btn-menu-item", true);
      return;
    }
    if (catalog?.sets.length) {
      const filterInput = document.createElement("input");
      filterInput.type = "search";
      filterInput.className = "example-sets-filter-input";
      filterInput.placeholder = uiChrome().exampleSetsFilterPlaceholder;
      filterInput.value = filterQuery;
      filterInput.setAttribute("aria-label", uiChrome().exampleSetsFilterPlaceholder);
      filterInput.addEventListener("click", (ev) => ev.stopPropagation());
      filterInput.addEventListener("keydown", (ev) => {
        if (ev.key !== "Escape") ev.stopPropagation();
      });
      filterInput.addEventListener("input", () => {
        filterQuery = filterInput.value;
        renderMenu();
        const nextInput = menu.querySelector(".example-sets-filter-input") as HTMLInputElement | null;
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(filterQuery.length, filterQuery.length);
        }
      });
      menu.append(filterInput);

      const q = filterQuery.trim().toLowerCase();
      const matches = (set: ExampleSet) =>
        !q ||
        set.title.toLowerCase().includes(q) ||
        set.id.toLowerCase().includes(q) ||
        (set.lesson?.toLowerCase().includes(q) ?? false) ||
        (set.family?.toLowerCase().includes(q) ?? false);

      const learningSets = catalog.sets
        .filter((s) => s.level !== undefined && matches(s))
        .sort((a, b) => (a.level ?? 99) - (b.level ?? 99) || (a.mapping ? 1 : 0) - (b.mapping ? 1 : 0));
      const otherSets = catalog.sets.filter((s) => s.level === undefined && matches(s));

      const appendSetButton = (set: ExampleSet) => {
        const item = appendItem("", () => loadSet(set));
        item.dataset.exampleSetId = set.id;
        if (set.level !== undefined) {
          const badge = document.createElement("span");
          badge.className = "example-set-level-badge";
          badge.textContent = `L${set.level}`;
          item.append(badge);
        }
        item.append(document.createTextNode(set.title));
        const tipParts = [set.lesson, set.description].filter(Boolean);
        if (tipParts.length) item.title = tipParts.join(" — ");
      };

      if (learningSets.length) {
        const lpHeading = document.createElement("div");
        lpHeading.className = "split-btn-menu-heading";
        lpHeading.textContent = uiChrome().learningPathHeading;
        menu.append(lpHeading);
        for (const set of learningSets) appendSetButton(set);
      }
      if (otherSets.length) {
        const heading = document.createElement("div");
        heading.className = "split-btn-menu-heading";
        heading.textContent = uiChrome().exampleSetsHeading;
        menu.append(heading);
        for (const set of otherSets) appendSetButton(set);
      }
    } else {
      appendItem(uiChrome().noExampleSets, () => {}, "split-btn-menu-item", true);
    }
    const catalogHeading = document.createElement("div");
    catalogHeading.className = "split-btn-menu-heading";
    catalogHeading.textContent = uiChrome().catalog;
    menu.append(catalogHeading);
    appendItem(uiChrome().bundledCatalog, () => {
      void fetchCatalog();
    });
    appendItem(uiChrome().ehrtslibCatalog, () => {
      void fetchCatalog(EHRTSLIB_EXAMPLE_SETS_CATALOG_URL);
    });
    appendItem(uiChrome().loadCatalogFromUrl, () => {
      const next = prompt(
        uiChrome().catalogUrlPrompt,
        catalogUrl ?? EHRTSLIB_EXAMPLE_SETS_CATALOG_URL,
      );
      if (!next?.trim()) return;
      void fetchCatalog(next.trim());
    });
    menu.scrollTop = prevScroll;
    handle?.refresh();
  };

  const fetchCatalog = async (url?: string) => {
    loading = true;
    renderMenu();
    try {
      catalog = await controller.loadExampleSetCatalog(url);
      catalogUrl = catalog.catalogUrl;
      currentExampleCatalog = catalog;
    } catch {
      // Keep the previous catalog, if any; status bar already has the error.
    } finally {
      loading = false;
      if (handle?.isOpen()) renderMenu();
    }
  };

  handle = installAnchoredMenu({
    menu,
    trigger: main,
    roots: [main],
    referenceEls: [main],
    minWidth: main,
    onBeforeOpen: () => {
      renderMenu();
      if (!catalog && !loading) void fetchCatalog();
    },
  });

}

let betterFormBridge: BetterFormBridge | null = null;
{
  // The viewer shell is part of the app. Licensed renderer bytes are not:
  // the viewer asks the user to upload them into this browser.
  betterFormBridge = createBetterFormBridge(
    { resolveAppUrl: (path) => host.resolveAppUrl(path) },
    true,
  );
}

initFileDropTargets();

interface SlTabGroupElement extends HTMLElement {
  show: (name: string) => void;
}

function outputTabGroup(): SlTabGroupElement | null {
  return document.getElementById("output-tabs") as SlTabGroupElement | null;
}

function showOutputTab(tab: OutputTabId): void {
  const group = outputTabGroup();
  group?.show(tab);
  writeStoredOutputTab(tab);
}

function initOutputTabs(): void {
  const group = outputTabGroup();
  if (!group) return;
  const initial = readStoredOutputTab();
  const apply = () => {
    try {
      group.show(initial);
    } catch {
      // Custom element not upgraded yet.
    }
  };
  if (customElements.get("sl-tab-group")) apply();
  else void customElements.whenDefined("sl-tab-group").then(apply);
  group.addEventListener("sl-tab-show", (event) => {
    const name = (event as CustomEvent<{ name?: string }>).detail?.name;
    if (isOutputTabId(name)) writeStoredOutputTab(name);
    if (name === "script") exportEditor.requestMeasure();
    if (name === "test" && testOutputView === "code") testOutputEditor.requestMeasure();
  });
}

function resizeAfterSlide(): void {
  requestAnimationFrame(() => {
    if (typeof Blockly.svgResize === "function" && workspace) {
      Blockly.svgResize(workspace);
    }
  });
}

function setSourceSlidAway(slid: boolean): void {
  sourcePaneEl.classList.toggle("pane--slid-away", slid);
  mainPanesEl.classList.toggle("source-slid-away", slid);
  const rail = document.getElementById("rail-source");
  if (rail) (rail as HTMLElement).hidden = !slid;
  writeStoredFlag(SOURCE_SLIDE_STORAGE, slid);
  resizeAfterSlide();
}

function setOutputSlidAway(slid: boolean): void {
  outputPaneEl.classList.toggle("pane--slid-away", slid);
  mainPanesEl.classList.toggle("output-slid-away", slid);
  const rail = document.getElementById("rail-output");
  if (rail) rail.hidden = !slid;
  writeStoredFlag(OUTPUT_SLIDE_STORAGE, slid);
  resizeAfterSlide();
}

function initSlideAway(): void {
  document.getElementById("btn-slide-source")?.addEventListener("click", () => {
    setSourceSlidAway(true);
  });
  document.getElementById("rail-source")?.addEventListener("click", () => {
    setSourceSlidAway(false);
  });
  document.getElementById("btn-slide-output")?.addEventListener("click", () => {
    setOutputSlidAway(true);
  });
  document.getElementById("rail-output")?.addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement | null)?.closest("[data-output-tab]");
    const tab = btn?.getAttribute("data-output-tab");
    setOutputSlidAway(false);
    if (isOutputTabId(tab)) showOutputTab(tab);
  });
  setSourceSlidAway(readStoredFlag(SOURCE_SLIDE_STORAGE));
  setOutputSlidAway(readStoredFlag(OUTPUT_SLIDE_STORAGE));
}

/** Drop Source paths or Target schema nodes onto Blockly. */
function initBlocklyCanvasDrop(): void {
  let lastSourceAt = 0;
  let lastAppliedPath = "";
  let lastTargetAt = 0;
  let lastTargetSlot = "";
  let targetHandledThisDrag = false;
  let sourceHandledThisDrag = false;
  let lastOverX = 0;
  let lastOverY = 0;
  const applyPayloadAtPoint = (
    payload: { path: string; format: string; schemaType?: string },
    clientX: number,
    clientY: number,
  ): boolean => {
    // Prefer the mount's box over elementFromPoint: Blockly SVG / widget
    // layers can sit outside the hit target, and synthetic Playwright drops
    // have no real pointer.
    const mountRect = blocklyMount.getBoundingClientRect();
    const inMount = clientX >= mountRect.left && clientX <= mountRect.right &&
      clientY >= mountRect.top && clientY <= mountRect.bottom;
    if (!inMount) return false;
    const now = Date.now();
    if (payload.path === lastAppliedPath && now - lastSourceAt < 250) return true;
    lastAppliedPath = payload.path;
    lastSourceAt = now;
    try {
      const slotId = findSlotIdAtPoint(clientX, clientY);
      if (slotId) {
        controller.mapNodeToSlot(slotId, payload.path, payload.format);
        return true;
      }
      placeSourceBlockFromDrop(payload, clientX, clientY);
      return true;
    } catch (err) {
      statusMain.textContent = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      lastSourceAt = Date.now();
    }
  };

  const applyTargetAtPoint = (
    payload: { slotId: string },
    clientX: number,
    clientY: number,
  ): boolean => {
    const mountRect = blocklyMount.getBoundingClientRect();
    const inMount = clientX >= mountRect.left && clientX <= mountRect.right &&
      clientY >= mountRect.top && clientY <= mountRect.bottom;
    if (!inMount) return false;
    const now = Date.now();
    if (payload.slotId === lastTargetSlot && now - lastTargetAt < 250) return true;
    lastTargetSlot = payload.slotId;
    lastTargetAt = now;
    try {
      const skeleton = controller.getState().skeleton;
      const node = findSkeletonNodeIn(skeleton, payload.slotId) ??
        findSkeletonNode(payload.slotId);
      if (!node) {
        controller.setStatusMessage("That Target schema node is not in the loaded target.");
        return true;
      }
      const parent = findParentSkeletonNode(skeleton, payload.slotId);
      const leaf = !node.children.length || node.kind === "value";
      const chipPath = node.rmAttribute
        ? classAttributeScaffoldTarget(parent?.rmType || node.rmType, node.rmAttribute)
        : "";
      const chipField = scaffoldTargetFieldAtClientPoint(workspace, clientX, clientY);
      if (leaf && chipField && chipPath) {
        chipField.addTarget(chipPath);
        persistBlocklyCanvas({ summary: "Add scaffold target chip" });
        controller.setStatusMessage(`Scaffold target ${chipPath} (click the chip to toggle *.)`);
        return true;
      }
      const valueHit = contextMapValueInputAtClientPoint(workspace, clientX, clientY);
      if (valueHit) {
        const placed = placeSkeletonSubtreeOnWorkspace(workspace, node, {
          x: 40,
          y: 40,
          skeleton,
          targetFormat: controller.getState().target?.format,
        });
        const input = valueHit.block.getInput(`VAL${valueHit.index}`);
        if (placed?.outputConnection && input?.connection) {
          const existing = input.connection.targetBlock();
          if (existing && !existing.isShadow()) existing.dispose(false);
          input.connection.connect(placed.outputConnection);
        }
        persistBlocklyCanvas({ summary: "Drop Target schema onto default context map value" });
        controller.setStatusMessage(`Nested ${node.label || node.rmType} on the default context map`);
        return true;
      }
      const mapHit = defaultContextMapAtClientPoint(workspace, clientX, clientY);
      if (mapHit && leaf && chipPath) {
        const runtimeKey = chipPath.split(".").filter(Boolean).at(-1) ?? node.rmAttribute ?? "";
        const index = appendContextMapEntry(mapHit, runtimeKey, [chipPath]);
        persistBlocklyCanvas({ summary: "Add default context map entry from Target schema" });
        controller.setStatusMessage(`Added entry ${runtimeKey} (${chipPath}) at row ${index + 1}`);
        return true;
      }
      if (findSlotIdAtPoint(clientX, clientY)) {
        controller.setStatusMessage(
          "Drop a leaf onto scaffold-target chips, a subtree onto a value socket, or onto empty canvas.",
        );
        return true;
      }
      const { x, y } = workspacePositionFromClient(workspace, clientX, clientY);
      const placed = placeSkeletonSubtreeOnWorkspace(workspace, node, {
        x,
        y,
        skeleton,
        targetFormat: controller.getState().target?.format,
      });
      if (!placed) return false;
      persistBlocklyCanvas({ summary: "Pull Target schema subtree onto canvas" });
      controller.setStatusMessage(`Added ${node.label || node.rmType} from Target schema`);
      return true;
    } finally {
      lastTargetAt = Date.now();
    }
  };

  const rememberOver = (event: DragEvent) => {
    lastOverX = event.clientX;
    lastOverY = event.clientY;
  };
  const onDragOver = (event: DragEvent) => {
    if (
      !parseSourceDragPayload(event.dataTransfer) && !getActiveSourceDrag() &&
      !parseTargetDragPayload(event.dataTransfer) && !getActiveTargetDrag()
    ) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    rememberOver(event);
  };
  const onDrop = (event: DragEvent) => {
    const target = parseTargetDragPayload(event.dataTransfer);
    if (target) {
      event.preventDefault();
      if (applyTargetAtPoint(target, event.clientX, event.clientY)) {
        targetHandledThisDrag = true;
      }
      return;
    }
    const payload = parseSourceDragPayload(event.dataTransfer);
    if (!payload) return;
    event.preventDefault();
    if (applyPayloadAtPoint(payload, event.clientX, event.clientY)) {
      sourceHandledThisDrag = true;
    }
  };
  // Blockly's SVG does not reliably receive HTML5 drop. dragend still has
  // client coordinates, so finish the gesture from the pointer position.
  document.addEventListener("dragstart", () => {
    targetHandledThisDrag = false;
    sourceHandledThisDrag = false;
  }, true);
  document.addEventListener("dragover", (event) => {
    if (!getActiveSourceDrag() && !getActiveTargetDrag()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    rememberOver(event);
  }, true);
  document.addEventListener("dragend", (event) => {
    const target = getActiveTargetDrag();
    const payload = getActiveSourceDrag();
    const targetDone = targetHandledThisDrag;
    const sourceDone = sourceHandledThisDrag;
    targetHandledThisDrag = false;
    sourceHandledThisDrag = false;
    if (!target && !payload) return;
    const mountRect = blocklyMount.getBoundingClientRect();
    let x = event.clientX;
    let y = event.clientY;
    if (!isUsableSourceDropPoint(x, y, mountRect)) {
      x = lastOverX;
      y = lastOverY;
    }
    if (target) {
      if (!targetDone) applyTargetAtPoint(target, x, y);
    } else if (payload && !sourceDone) {
      applyPayloadAtPoint(payload, x, y);
    }
  }, true);

  const opts = { capture: true };
  blocklyMount.addEventListener("dragenter", onDragOver, opts);
  blocklyMount.addEventListener("dragover", onDragOver, opts);
  blocklyMount.addEventListener("drop", onDrop, opts);
}

function placeSourceBlockFromDrop(
  payload: { path: string; format: string; schemaType?: string },
  clientX: number,
  clientY: number,
): void {
  const xpath = getSourceFormatHandler(payload.format).pathToExpression(payload.path);
  const schemaType = controller.lookupSourceSchemaType(payload.path) ?? payload.schemaType;
  const returnType = sourceReturnTypeFromSchemaType(schemaType);
  const { x, y } = workspacePositionFromClient(workspace, clientX, clientY);
  placeSourceQueryBlock(workspace, xpath, returnType, x, y);
  controller.setStatusMessage(`Added source ${xpath}`);
}

function blockOwnPathClientRect(block: BlockSvg): DOMRect | null {
  // getSvgRoot() may be an outer stack group; the block's own chrome lives on
  // the `g.blocklyDraggable[data-id=…]` that carries this block's path.
  const byId = block.id
    ? document.querySelector(
      `g.blocklyDraggable[data-id="${CSS.escape(block.id)}"]`,
    ) as SVGGElement | null
    : null;
  const root = typeof block.getSvgRoot === "function" ? block.getSvgRoot() : null;
  const host = byId ?? root;
  if (!host) return null;
  const path = (
    host.querySelector(":scope > path.blocklyPath") ??
    host.querySelector("path.blocklyPath")
  ) as SVGPathElement | null;
  const box = path?.getBoundingClientRect?.();
  if (box && box.width > 0 && box.height > 0) return box;
  return null;
}

function findSlotIdAtPoint(clientX: number, clientY: number): string | null {
  let best: { slotId: string; area: number } | null = null;
  const scale = (workspace as Blockly.WorkspaceSvg).scale ?? 1;
  for (const block of workspace.getAllBlocks(false)) {
    if (!isSourceDropSlotBlock(block)) continue;
    const svg = block as BlockSvg;
    const root = typeof svg.getSvgRoot === "function" ? svg.getSvgRoot() : null;
    if (!root) continue;
    const pathBox = blockOwnPathClientRect(svg);
    const rect = pathBox
      ? {
        left: pathBox.left,
        top: pathBox.top,
        right: pathBox.right,
        bottom: pathBox.bottom,
        width: pathBox.width,
        height: pathBox.height,
      }
      : blockOwnClientRect(root.getBoundingClientRect(), blockOwnWorkspaceSize(svg), scale);
    if (!pointInRect(clientX, clientY, rect)) continue;
    let slotId = slotIdFromBlock(block);
    if (!slotId) slotId = owningValueSlotId(block);
    if (!slotId) continue;
    const area = rect.width * rect.height;
    if (!best || area < best.area) best = { slotId, area };
  }
  return best?.slotId ?? null;
}

function initFileDropTargets(): void {
  initFileDrop(schemaTreeEl, {
    accept: (file) => /\.(json|xml|xsd)$/i.test(file.name),
    multiple: false,
    onDrop: (files) => void (async () => {
      const loaded = await readDroppedTextFiles(files);
      if (loaded[0]) await controller.loadSchemaFromDrop(loaded[0]);
    })(),
    onReject: (names) => {
      controller.reportSchemaDropRejected(
        names.length
          ? `Unsupported schema file (${names.join(", ")}). Use JSON, XML, or XSD.`
          : "No file found in the drop.",
      );
    },
  });
  initFileDrop(exampleTreeEl, {
    accept: (file) => /\.(json|xml)$/i.test(file.name),
    multiple: true,
    onDrop: (files) => void (async () => {
      await controller.addExamplesFromDrop(await readDroppedTextFiles(files));
    })(),
  });
}

async function readDroppedTextFiles(files: File[]) {
  return await Promise.all(files.map(async (file) => ({
    name: file.name,
    text: await file.text(),
  })));
}

function initFileDrop(
  el: HTMLElement,
  options: {
    accept: (file: File) => boolean;
    multiple: boolean;
    onDrop: (files: File[]) => void;
    onReject?: (filenames: string[]) => void;
  },
): void {
  el.classList.add("tree-pane--drop-target");
  el.addEventListener("dragenter", (event) => {
    event.preventDefault();
  });
  el.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    el.classList.add("tree-pane--dragover");
  });
  el.addEventListener("dragleave", (event) => {
    if (event.relatedTarget instanceof Node && el.contains(event.relatedTarget)) return;
    el.classList.remove("tree-pane--dragover");
  });
  el.addEventListener("drop", (event) => {
    event.preventDefault();
    el.classList.remove("tree-pane--dragover");
    const dropped = [...event.dataTransfer?.files ?? []];
    const files = dropped.filter(options.accept);
    if (!files.length) {
      options.onReject?.(dropped.map((file) => file.name).filter(Boolean));
      return;
    }
    options.onDrop(options.multiple ? files : files.slice(0, 1));
  });
}

document.getElementById("save-as-cancel")?.addEventListener("click", () => dialogSaveAs.close());
dialogSaveAs.addEventListener("close", () => {
  if (dialogSaveAs.returnValue !== "confirm") return;
  void (async () => {
    try {
      await controller.saveProjectAs(saveAsNameInput.value);
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});

document.getElementById("load-project-cancel")?.addEventListener("click", () => dialogLoadProject.close());

function resetBlocklyView(): void {
  blocklySkeletonKey = "";
  blocklySlotSignature = "";
  runWithoutBlocklyEvents(() => {
    workspace.clear();
  });
}

async function openDefaultsMapDialog(): Promise<void> {
  defaultsMapList.innerHTML = "";
  if (defaultsMapUrlInput) defaultsMapUrlInput.value = "";
  let entries: Array<{ id: string; displayName: string; savedAt: string }> = [];
  try {
    entries = await defaultsCatalog.list();
  } catch (err) {
    const empty = document.createElement("p");
    empty.className = "load-project-empty";
    empty.textContent = formatMessage(uiChrome().defaultsUnavailable, {
      detail: err instanceof Error ? err.message : String(err),
    });
    defaultsMapList.appendChild(empty);
  }
  if (!entries.length && defaultsMapList.childElementCount === 0) {
    const empty = document.createElement("p");
    empty.className = "load-project-empty";
    empty.textContent = uiChrome().noSavedMaps;
    defaultsMapList.appendChild(empty);
  }
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "load-project-item";
    const kind = document.createElement("span");
    kind.className = "load-project-item-kind";
    kind.textContent = uiChrome().savedMap;
    const name = document.createElement("strong");
    name.textContent = entry.displayName;
    const when = document.createElement("span");
    when.textContent = formatSaveTime(entry.savedAt);
    button.append(kind, name, when);
    button.addEventListener("click", () => {
      dialogDefaultsMap.close();
      void (async () => {
        const mapBlock = await defaultsCatalog.load(entry.id);
        if (!mapBlock) return;
        hydrateDefaultsMapArgument(workspace, mapBlock, blocklyLocale, targetFormatOf(controller.getState()));
        persistBlocklyCanvas();
      })();
    });
    defaultsMapList.appendChild(button);
  }
  dialogDefaultsMap.showModal();
}

function openHardcodeDefaultsDialog(): void {
  if (!dialogHardcodeDefaults || !hardcodeDefaultsList || !workspace) return;
  hardcodeDefaultsList.innerHTML = "";
  const entries = listDefaultsMapEntries(workspace);
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "load-project-empty";
    empty.textContent = uiChrome().noHardcodeEntries;
    hardcodeDefaultsList.appendChild(empty);
  }
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "load-project-item";
    const kind = document.createElement("span");
    kind.className = "load-project-item-kind";
    kind.textContent = entry.key;
    const summary = document.createElement("strong");
    summary.textContent = entry.summary;
    button.append(kind, summary);
    button.addEventListener("click", () => {
      dialogHardcodeDefaults.close();
      const replaced = hardcodeDefaultsMapKey(workspace, entry.key);
      persistBlocklyCanvas();
      controller.setStatusMessage(
        replaced > 0
          ? `Hardcoded “${entry.key}” into ${replaced} lookup${replaced === 1 ? "" : "s"}`
          : `No maps_get("defaults", "${entry.key}") lookups found on the canvas`,
      );
      render();
    });
    hardcodeDefaultsList.appendChild(button);
  }
  dialogHardcodeDefaults.showModal();
}

function applyDefaultsMapJson(text: string): void {
  const parsed = JSON.parse(text) as unknown;
  const mapBlock = mapBlockFromDefaultsJson(parsed);
  if (!mapBlock) throw new Error("JSON must be a default context map, maps_create_with block, or workspace");
  hydrateDefaultsMapArgument(workspace, mapBlock, blocklyLocale, targetFormatOf(controller.getState()));
  persistBlocklyCanvas();
}

document.getElementById("defaults-map-cancel")?.addEventListener("click", () => dialogDefaultsMap.close());
document.getElementById("hardcode-defaults-cancel")?.addEventListener("click", () =>
  dialogHardcodeDefaults?.close()
);
document.getElementById("defaults-map-browse")?.addEventListener("click", () => {
  void (async () => {
    const file = await host.pickTextFile(".json", "defaults");
    if (!file) return;
    dialogDefaultsMap.close();
    try {
      applyDefaultsMapJson(file.text);
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});
document.getElementById("defaults-map-url-load")?.addEventListener("click", () => {
  void (async () => {
    const url = defaultsMapUrlInput?.value.trim() ?? "";
    if (!url) return;
    try {
      const file = await host.fetchTextUrl(url);
      applyDefaultsMapJson(file.text);
      dialogDefaultsMap.close();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});
document.getElementById("defaults-map-download")?.addEventListener("click", () => {
  try {
    const mapBlock = serializeDefaultsMapArgument(workspace);
    if (!mapBlock) throw new Error("No default context mapping to download");
    void host.downloadText(
      "defaults.map.json",
      JSON.stringify(mapBlock, null, 2),
      "application/json",
    );
  } catch (err) {
    alert(err instanceof Error ? err.message : String(err));
  }
});
document.getElementById("defaults-map-save-as")?.addEventListener("click", () => {
  defaultsSaveAsNameInput.value = "Defaults";
  dialogDefaultsSaveAs.returnValue = "cancel";
  dialogDefaultsSaveAs.showModal();
  defaultsSaveAsNameInput.focus();
  defaultsSaveAsNameInput.select();
});
document.getElementById("defaults-save-as-cancel")?.addEventListener("click", () =>
  dialogDefaultsSaveAs.close()
);
dialogDefaultsSaveAs.addEventListener("close", () => {
  if (dialogDefaultsSaveAs.returnValue !== "confirm") return;
  void (async () => {
    try {
      const mapBlock = serializeDefaultsMapArgument(workspace);
      if (!mapBlock) throw new Error("No default context mapping to save");
      await defaultsCatalog.save(defaultsSaveAsNameInput.value, mapBlock);
      dialogDefaultsMap.close();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});

let jointPendingTarget: { name: string; text: string } | null = null;
let jointPendingMapFile: unknown | null = null;

function emptyContextMapJson(): Record<string, unknown> {
  return { type: "default_context_map", extraState: { itemCount: 0, targets: [] }, fields: {} };
}

function selectedJointTargetKind(): "schema" | SchemalessExampleKind {
  const dialog = document.getElementById("dialog-joint-load");
  const checked = dialog?.querySelector<HTMLInputElement>('input[name="joint-target-kind"]:checked');
  const value = checked?.value;
  if (value === "json" || value === "xml" || value === "text") return value;
  return "schema";
}

function jointHasTarget(): boolean {
  if (selectedJointTargetKind() !== "schema") return true;
  return Boolean(jointPendingTarget || controller.getState().templateId);
}

function refreshJointTargetSummary(): void {
  const summary = document.getElementById("joint-target-summary");
  if (!summary) return;
  const kind = selectedJointTargetKind();
  if (kind === "json") {
    summary.textContent = uiChrome().schemalessJson;
    return;
  }
  if (kind === "xml") {
    summary.textContent = uiChrome().schemalessXml;
    return;
  }
  if (kind === "text") {
    summary.textContent = uiChrome().schemalessText;
    return;
  }
  if (jointPendingTarget) {
    summary.textContent = formatMessage(uiChrome().selectedFile, { name: jointPendingTarget.name });
    return;
  }
  const state = controller.getState();
  summary.textContent = state.templateId
    ? formatMessage(uiChrome().loadedColon, { name: state.templateFilename || state.templateId })
    : uiChrome().noTargetYet;
}

function syncJointConfirmButton(): void {
  const confirm = document.getElementById("joint-load-confirm") as HTMLButtonElement | null;
  if (!confirm) return;
  confirm.disabled = !jointHasTarget();
  confirm.textContent = selectedJointTargetKind() === "schema" && selectedJointMapChoice() === "new"
    ? uiChrome().loadIntoSchema
    : uiChrome().loadAndScaffold;
}

async function openJointLoadDialog(): Promise<void> {
  const dialog = document.getElementById("dialog-joint-load") as HTMLDialogElement | null;
  const summary = document.getElementById("joint-target-summary");
  const catalogEl = document.getElementById("joint-map-catalog");
  const useCurrent = document.getElementById("joint-target-current") as HTMLButtonElement | null;
  const urlInput = document.getElementById("joint-target-url") as HTMLInputElement | null;
  if (!dialog || !summary || !catalogEl) return;
  jointPendingTarget = null;
  jointPendingMapFile = null;
  if (urlInput) urlInput.value = "";
  const fileOption = document.getElementById("joint-map-file-option");
  if (fileOption) fileOption.hidden = true;
  const state = controller.getState();
  const schemaKind = dialog.querySelector<HTMLInputElement>(
    'input[name="joint-target-kind"][value="schema"]',
  );
  if (schemaKind) schemaKind.checked = true;
  refreshJointTargetSummary();
  if (useCurrent) useCurrent.hidden = !state.templateId;
  catalogEl.replaceChildren();
  try {
    const entries = await defaultsCatalog.list();
    for (const entry of entries) {
      const label = document.createElement("label");
      label.className = "joint-load-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "joint-map";
      input.value = `catalog:${entry.id}`;
      label.append(input, document.createTextNode(
        ` ${formatMessage(uiChrome().savedColon, { name: entry.displayName })}`,
      ));
      catalogEl.append(label);
    }
  } catch {
    // catalog optional
  }
  const factoryRadio = dialog.querySelector<HTMLInputElement>('input[name="joint-map"][value="factory"]');
  if (factoryRadio) factoryRadio.checked = true;
  syncJointConfirmButton();
  dialog.showModal();
}

function selectedJointMapChoice(): string {
  const dialog = document.getElementById("dialog-joint-load");
  const checked = dialog?.querySelector<HTMLInputElement>('input[name="joint-map"]:checked');
  return checked?.value ?? "factory";
}

function selectedJointScaffoldMode(): "full" | "sparse" {
  const dialog = document.getElementById("dialog-joint-load");
  const checked = dialog?.querySelector<HTMLInputElement>('input[name="joint-scaffold-mode"]:checked');
  return checked?.value === "sparse" ? "sparse" : "full";
}

async function confirmJointLoad(): Promise<void> {
  const dialog = document.getElementById("dialog-joint-load") as HTMLDialogElement | null;
  const targetKind = selectedJointTargetKind();
  if (targetKind === "schema" && !jointHasTarget()) {
    controller.setStatusMessage("Pick a target file or URL first.");
    return;
  }
  const choice = selectedJointMapChoice();
  const scaffoldMode = selectedJointScaffoldMode();
  const isNew = choice === "new";
  let mapBlock: unknown | null = null;
  if (choice === "factory") {
    mapBlock = factoryDefaultsMapBlockState(blocklyLocale);
  } else if (choice === "current") {
    mapBlock = serializeDefaultsMapArgument(workspace);
  } else if (choice === "new") {
    mapBlock = emptyContextMapJson();
  } else if (choice === "file") {
    mapBlock = jointPendingMapFile;
  } else if (choice.startsWith("catalog:")) {
    mapBlock = await defaultsCatalog.load(choice.slice("catalog:".length));
  }
  if (targetKind !== "schema") {
    controller.queuePendingDefaultsMap(mapBlock);
    await withUndoableDocumentReplace(() => {
      controller.startSchemalessTarget(targetKind);
    });
  } else if (jointPendingTarget) {
    controller.queuePendingDefaultsMap(mapBlock);
    if (isNew) {
      await withUndoableDocumentReplace(() => {
        controller.loadTargetForBrowse(jointPendingTarget!.name, jointPendingTarget!.text);
      });
    } else {
      await withUndoableDocumentReplace(() => {
        controller.loadTargetContent(
          jointPendingTarget!.name,
          jointPendingTarget!.text,
          undefined,
          "replace",
          scaffoldMode,
        );
      });
    }
  } else if (controller.getState().templateId) {
    controller.queuePendingDefaultsMap(mapBlock);
    if (isNew) {
      hydrateDefaultsMapArgument(
        workspace,
        mapBlock,
        blocklyLocale,
        targetFormatOf(controller.getState()),
      );
      persistBlocklyCanvas({ summary: "New default context map" });
      controller.setStatusMessage("Empty default context map ready — pull from Target schema, then Apply.");
    } else if (mapBlock) {
      hydrateDefaultsMapArgument(
        workspace,
        mapBlock,
        blocklyLocale,
        targetFormatOf(controller.getState()),
      );
      applyDefaultContextMapFromCanvas();
    }
  } else {
    controller.setStatusMessage("Pick a target file or URL first.");
    return;
  }
  dialog?.close();
  render();
}

document.getElementById("joint-target-file")?.addEventListener("click", () => {
  void (async () => {
    const file = await host.pickTextFile(
      ".opt,.opt2,.json,.xsd,.xml,.adl,.adls,.hbs,.handlebars,.txt,.md,.html,.csv",
      "target",
    );
    if (!file) return;
    jointPendingTarget = { name: file.name, text: file.text };
    refreshJointTargetSummary();
    syncJointConfirmButton();
  })();
});
document.getElementById("joint-target-current")?.addEventListener("click", () => {
  jointPendingTarget = null;
  const schemaKind = document.querySelector<HTMLInputElement>(
    '#dialog-joint-load input[name="joint-target-kind"][value="schema"]',
  );
  if (schemaKind) schemaKind.checked = true;
  refreshJointTargetSummary();
  const loaded = controller.getState();
  const summary = document.getElementById("joint-target-summary");
  if (summary && loaded.templateId) {
    summary.textContent = formatMessage(uiChrome().usingLoaded, {
      name: loaded.templateFilename || loaded.templateId,
    });
  }
  syncJointConfirmButton();
});
document.getElementById("joint-target-url-load")?.addEventListener("click", () => {
  void (async () => {
    const urlInput = document.getElementById("joint-target-url") as HTMLInputElement | null;
    const url = urlInput?.value.trim() ?? "";
    if (!url) {
      alert(uiChrome().pasteTargetUrl);
      return;
    }
    try {
      const file = await host.fetchTextUrl(url);
      jointPendingTarget = { name: file.name, text: file.text };
      refreshJointTargetSummary();
      syncJointConfirmButton();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});
document.getElementById("joint-map-browse")?.addEventListener("click", () => {
  void (async () => {
    const file = await host.pickTextFile(".json", "defaults");
    if (!file) return;
    try {
      jointPendingMapFile = mapBlockFromDefaultsJson(JSON.parse(file.text));
      const dialog = document.getElementById("dialog-joint-load");
      const fileOption = document.getElementById("joint-map-file-option");
      const fileRadio = dialog?.querySelector<HTMLInputElement>('input[name="joint-map"][value="file"]');
      const fileLabel = document.getElementById("joint-map-file-label");
      if (fileOption) fileOption.hidden = !jointPendingMapFile;
      if (fileLabel) fileLabel.textContent = formatMessage(uiChrome().browsedFileLabel, { name: file.name });
      if (jointPendingMapFile && fileRadio) fileRadio.checked = true;
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  })();
});
document.getElementById("joint-load-cancel")?.addEventListener("click", () => {
  (document.getElementById("dialog-joint-load") as HTMLDialogElement | null)?.close();
});
document.getElementById("dialog-joint-load")?.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.name === "joint-target-kind") {
    refreshJointTargetSummary();
    syncJointConfirmButton();
  } else if (target.name === "joint-map") {
    syncJointConfirmButton();
  }
});
document.getElementById("dialog-joint-load")?.querySelector("form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  void confirmJointLoad();
});

function showRefreshReport(): void {
  const dialog = document.getElementById("dialog-refresh-report") as HTMLDialogElement | null;
  const body = document.getElementById("refresh-report-body");
  const report = controller.getState().lastRefreshReport;
  if (!dialog || !body || !report) return;
  const messages = uiChrome();
  const kind = localizeStatus(detectLocale(), report.kind);
  const warningLine = report.warnings.length
    ? formatMessage(messages.refreshWarningCount, { n: report.warnings.length })
    : messages.noMappingConflicts;
  body.textContent = [
    formatMessage(messages.refreshReportLine, {
      kind,
      previous: report.previousFilename,
      next: report.nextFilename,
    }),
    warningLine,
    ...report.warnings.map((warning) => `• ${warning.message}`),
  ].join("\n");
  dialog.showModal();
}

async function refreshTargetFromFile(): Promise<void> {
  const file = await host.pickTextFile(
    ".opt,.opt2,.json,.xsd,.xml,.adl,.adls,.hbs,.handlebars,.txt,.md,.html,.csv",
    "target",
  );
  if (!file) return;
  controller.refreshTargetContent(file.name, file.text);
  applyDefaultContextMapAfterRefresh();
  showRefreshReport();
}

async function refreshTargetFromUrl(url: string): Promise<void> {
  const file = await host.fetchTextUrl(url);
  controller.refreshTargetContent(file.name, file.text);
  applyDefaultContextMapAfterRefresh();
  showRefreshReport();
}

async function refreshSchemaFromFile(): Promise<void> {
  const file = await host.pickTextFile(".json,.xml,.xsd,application/json,application/xml", "schema");
  if (!file) return;
  controller.refreshSchemaContent(file.name, file.text);
  showRefreshReport();
}

async function refreshSchemaFromUrl(url: string): Promise<void> {
  const file = await host.fetchTextUrl(url);
  controller.refreshSchemaContent(file.name, file.text);
  showRefreshReport();
}

document.getElementById("refresh-copy-prompt")?.addEventListener("click", () => {
  void host.copyToClipboard(controller.buildRefreshMergePrompt()).then(() => {
    controller.setStatusMessage("Refresh merge prompt copied");
  });
});
document.getElementById("refresh-call-ai")?.addEventListener("click", () => {
  (document.getElementById("dialog-refresh-report") as HTMLDialogElement | null)?.close();
  aiChat?.prefill(controller.buildRefreshMergePrompt());
});

interface LocalMcpStatusBody {
  enabled: boolean;
  agentUrl: string;
  token: string;
  mcpJson: unknown;
}

function localMcpAuthHeaders(): Record<string, string> {
  const token = (globalThis as unknown as { __INTEHR_AGENT_TOKEN__?: string }).__INTEHR_AGENT_TOKEN__;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

let localMcpEnabled = true;
let localMcpConfigText = "";

function applyLocalMcpStatus(body: LocalMcpStatusBody): void {
  const messages = uiChrome();
  localMcpEnabled = body.enabled;
  localMcpConfigText = JSON.stringify(body.mcpJson, null, 2);
  const statusEl = document.getElementById("local-mcp-status");
  const urlEl = document.getElementById("local-mcp-url");
  const tokenEl = document.getElementById("local-mcp-token");
  const configEl = document.getElementById("local-mcp-config");
  const toggle = document.getElementById("local-mcp-toggle");
  if (statusEl) statusEl.textContent = body.enabled ? messages.localMcpRunning : messages.localMcpStopped;
  if (urlEl) urlEl.textContent = body.agentUrl;
  if (tokenEl) tokenEl.textContent = body.token || messages.localMcpNoToken;
  if (configEl) configEl.textContent = localMcpConfigText;
  if (toggle instanceof HTMLButtonElement) {
    toggle.disabled = false;
    toggle.textContent = body.enabled ? messages.localMcpStop : messages.localMcpStart;
  }
}

async function refreshLocalMcpDialog(): Promise<void> {
  const statusEl = document.getElementById("local-mcp-status");
  const toggle = document.getElementById("local-mcp-toggle");
  try {
    const res = await fetch("/api/v1/local-mcp", { headers: localMcpAuthHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    applyLocalMcpStatus(await res.json() as LocalMcpStatusBody);
  } catch {
    if (statusEl) statusEl.textContent = uiChrome().localMcpUnavailable;
    if (toggle instanceof HTMLButtonElement) toggle.disabled = true;
  }
}

function openLocalMcpDialog(): void {
  const dialog = document.getElementById("dialog-local-mcp");
  if (!(dialog instanceof HTMLDialogElement)) return;
  if (!dialog.open) dialog.showModal();
  void refreshLocalMcpDialog();
}

function installLocalMcpDialog(): void {
  document.getElementById("local-mcp-toggle")?.addEventListener("click", () => {
    void (async () => {
      try {
        const res = await fetch("/api/v1/local-mcp", {
          method: "POST",
          headers: { ...localMcpAuthHeaders(), "content-type": "application/json" },
          body: JSON.stringify({ enabled: !localMcpEnabled }),
        });
        if (!res.ok) throw new Error(String(res.status));
        applyLocalMcpStatus(await res.json() as LocalMcpStatusBody);
      } catch {
        const statusEl = document.getElementById("local-mcp-status");
        if (statusEl) statusEl.textContent = uiChrome().localMcpUnavailable;
      }
    })();
  });
  document.getElementById("local-mcp-copy")?.addEventListener("click", () => {
    if (!localMcpConfigText) return;
    void host.copyToClipboard(localMcpConfigText).then(() => {
      controller.setStatusMessage(uiChrome().localMcpCopied);
    });
  });
}

function updateCopyAiButtonLabel(): void {
  const main = document.getElementById("btn-copy-ai") as HTMLButtonElement | null;
  if (!main) return;
  const messages = uiChrome();
  main.textContent = messages.menuAi;
  main.title = hasAiCredentials(localStorage) ? messages.callAiTitle : messages.copyPromptTitle;
  syncLocalModelUi();
  aiChat?.refresh();
}

async function desktopAiProxyUrl(): Promise<string | undefined> {
  try {
    const res = await fetch("/api/v1/health");
    if (!res.ok) return undefined;
    const body = await res.json() as { ok?: boolean };
    return body.ok ? "/api/v1/ai-chat-completions" : undefined;
  } catch {
    return undefined;
  }
}

function formatCallAiError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return `${message} ${uiChrome().corsCallAiHint}`;
  }
  return message;
}

function showAiProviderHelp(providerId: string): void {
  const help = document.getElementById("ai-provider-help");
  const keyLink = document.getElementById("ai-key-docs") as HTMLAnchorElement | null;
  const docsLink = document.getElementById("ai-provider-docs") as HTMLAnchorElement | null;
  const preset = findAiProviderPreset(providerId);
  if (help) {
    help.textContent = preset?.help ??
      "Paste any OpenAI-compatible chat completions URL, Bearer API key, and model id.";
  }
  if (keyLink) {
    keyLink.href = preset?.keyUrl ?? "https://platform.openai.com/api-keys";
    keyLink.textContent = preset
      ? `Get ${/^[aeiou]/i.test(preset.label) ? "an" : "a"} ${preset.label} key`
      : "Get an API key";
  }
  if (docsLink) {
    docsLink.href = preset?.docsUrl ?? "https://platform.openai.com/docs/api-reference/chat";
  }
}

// ── AI credentials dialog: per-provider configs + Connect & fetch models ────
/** This dialog session's per-provider values; written to storage only on Save. */
let aiCredDrafts: AiProviderConfigs = {};
let aiCredProvider = "";
const MODEL_OTHER = "__other__";

function aiCredEls() {
  return {
    select: document.getElementById("ai-provider") as HTMLSelectElement | null,
    endpoint: document.getElementById("ai-endpoint") as HTMLInputElement | null,
    apiKey: document.getElementById("ai-api-key") as HTMLInputElement | null,
    model: document.getElementById("ai-model") as HTMLInputElement | null,
    picker: document.getElementById("ai-model-picker") as HTMLSelectElement | null,
    fetchBtn: document.getElementById("ai-fetch-models") as HTMLButtonElement | null,
    status: document.getElementById("ai-models-status"),
  };
}

function aiCredFormConfig(prev?: AiProviderConfig): AiProviderConfig {
  const { endpoint, apiKey, model } = aiCredEls();
  return {
    ...prev,
    endpoint: endpoint?.value.trim() ?? "",
    apiKey: apiKey?.value ?? "",
    model: model?.value.trim() ?? "",
  };
}

function refreshProviderLabels(): void {
  const { select } = aiCredEls();
  if (!select) return;
  for (const option of Array.from(select.options)) {
    if (!option.value) continue;
    const base = option.dataset.baseLabel ?? option.textContent ?? option.value;
    option.dataset.baseLabel = base;
    option.textContent = providerOptionLabel(base, aiCredDrafts[option.value]);
  }
}

function setModelsStatus(kind: "none" | "loading" | "ok" | "error", text = ""): void {
  const { status } = aiCredEls();
  if (!status) return;
  status.hidden = kind === "none";
  status.textContent = text;
  status.className = `ai-models-status ai-models-status--${kind}`;
}

function showSavedTestStatus(config: AiProviderConfig | undefined): void {
  if (!config?.testedAt) return setModelsStatus("none");
  const when = new Date(config.testedAt).toLocaleString();
  setModelsStatus(config.testOk ? "ok" : "error", `${config.testMessage ?? ""} (${when})`.trim());
}

/** Dropdown with a "Select model" placeholder; disabled until a provider is chosen and models fetched. */
function renderModelPicker(models: readonly string[] | undefined): void {
  const { select, picker, model, fetchBtn } = aiCredEls();
  if (!picker) return;
  const messages = uiChrome();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = models?.length
    ? messages.aiModelPickerPlaceholder.replace("{count}", String(models.length))
    : messages.aiSelectModel;
  picker.replaceChildren(placeholder);
  for (const id of models ?? []) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = id;
    picker.append(option);
  }
  if (models?.length) {
    const other = document.createElement("option");
    other.value = MODEL_OTHER;
    other.textContent = messages.aiModelOther;
    picker.append(other);
  }
  const chosen = Boolean(select?.value);
  picker.disabled = !chosen || !models?.length;
  if (fetchBtn) fetchBtn.disabled = !chosen;
  picker.value = models?.includes(model?.value.trim() ?? "") ? model!.value.trim() : "";
}

function applyAiProviderToForm(id: string): void {
  const { endpoint, apiKey, model } = aiCredEls();
  if (aiCredProvider) aiCredDrafts[aiCredProvider] = aiCredFormConfig(aiCredDrafts[aiCredProvider]);
  const previousModel = model?.value ?? "";
  aiCredProvider = id;
  showAiProviderHelp(id || "custom");
  const saved = id ? aiCredDrafts[id] : undefined;
  if (saved) {
    if (endpoint) endpoint.value = saved.endpoint;
    if (apiKey) apiKey.value = saved.apiKey;
    if (model) model.value = saved.model;
    renderModelPicker(saved.models);
    showSavedTestStatus(saved);
    return;
  }
  if (id && id !== "custom") {
    const applied = applyAiProviderPreset(id);
    if (endpoint) endpoint.value = applied.endpoint;
    // Never carry one vendor's key over to another.
    if (apiKey) apiKey.value = applied.apiKey;
  }
  if (model) model.value = modelAfterProviderChange(previousModel, id, undefined);
  renderModelPicker(undefined);
  setModelsStatus("none");
}

function modelListErrorText(err: unknown, viaDesktop: boolean): string {
  const messages = uiChrome();
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof ModelListError) {
    if (err.kind === "network") return `${message}. ${viaDesktop ? messages.aiModelsDesktopHint : messages.aiModelsCorsHint}`;
    if (err.kind === "auth") return `${message}. ${messages.aiModelsAuthHint}`;
    if (err.kind === "http" && (err.status === 404 || err.status === 405)) return `${message}. ${messages.aiModelsNotListedHint}`;
  }
  return message;
}

async function fetchModelsForDialog(): Promise<void> {
  const { select, endpoint, apiKey, model, fetchBtn } = aiCredEls();
  const id = select?.value ?? "";
  if (!id || !fetchBtn) return;
  const messages = uiChrome();
  fetchBtn.disabled = true;
  fetchBtn.setAttribute("aria-busy", "true");
  fetchBtn.textContent = messages.aiFetchingModels;
  setModelsStatus("loading", messages.aiFetchingModels);
  const chatProxy = await desktopAiProxyUrl();
  const proxyUrl = chatProxy?.replace(/ai-chat-completions$/, "ai-models");
  const testedAt = new Date().toISOString();
  try {
    const listed = await fetchModelList(endpoint?.value ?? "", apiKey?.value ?? "", {
      proxyUrl,
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(30_000) : undefined,
    });
    const models = listed.ids;
    if (Object.keys(listed.rates).length) {
      const limits = loadAiChatLimits(localStorage);
      saveAiChatLimits(localStorage, {
        ...limits,
        modelRates: { ...limits.modelRates, ...listed.rates },
      });
    }
    const text = messages.aiModelsFound.replace("{count}", String(models.length));
    aiCredDrafts[id] = { ...aiCredFormConfig(aiCredDrafts[id]), testOk: true, testedAt, testMessage: text, models };
    renderModelPicker(models);
    if (model && !model.value.trim() && models.length === 1) model.value = models[0]!;
    setModelsStatus("ok", text);
  } catch (err) {
    const text = modelListErrorText(err, Boolean(proxyUrl));
    aiCredDrafts[id] = { ...aiCredFormConfig(aiCredDrafts[id]), testOk: false, testedAt, testMessage: text };
    renderModelPicker(aiCredDrafts[id]?.models);
    setModelsStatus("error", text);
  } finally {
    fetchBtn.textContent = messages.aiFetchModels;
    fetchBtn.removeAttribute("aria-busy");
    fetchBtn.disabled = !select?.value;
    refreshProviderLabels();
  }
}

function fillProviderSelect(): void {
  const select = document.getElementById("ai-provider") as HTMLSelectElement | null;
  if (!select || select.dataset.filled === "1") return;
  for (const preset of AI_PROVIDER_PRESETS) {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.label;
    select.append(option);
  }
  select.dataset.filled = "1";
  select.addEventListener("change", () => applyAiProviderToForm(select.value));
  const { picker, model, fetchBtn } = aiCredEls();
  picker?.addEventListener("change", () => {
    if (!model) return;
    if (picker.value === MODEL_OTHER) {
      picker.value = "";
      model.focus();
      model.select();
    } else if (picker.value) {
      model.value = picker.value;
    }
  });
  model?.addEventListener("input", () => {
    if (!picker) return;
    const v = model.value.trim();
    picker.value = Array.from(picker.options).some((o) => o.value === v && v !== MODEL_OTHER) ? v : "";
  });
  fetchBtn?.addEventListener("click", () => void fetchModelsForDialog());
}

function openAiCredentialsDialog(): void {
  const dialog = document.getElementById("dialog-ai-credentials") as HTMLDialogElement | null;
  if (!dialog) return;
  fillProviderSelect();
  aiCredDrafts = loadProviderConfigs(localStorage);
  const creds = loadAiCredentials(localStorage);
  const { select, endpoint, apiKey, model } = aiCredEls();
  const providerId = creds ? (creds.providerId && findAiProviderPreset(creds.providerId) ? creds.providerId : "custom") : "";
  if (select) select.value = providerId;
  aiCredProvider = providerId;
  showAiProviderHelp(providerId || "custom");
  if (endpoint) endpoint.value = creds?.endpoint ?? "";
  if (apiKey) apiKey.value = creds?.apiKey ?? "";
  if (model) model.value = creds?.model ?? "";
  renderModelPicker(aiCredDrafts[providerId]?.models);
  showSavedTestStatus(aiCredDrafts[providerId]);
  refreshProviderLabels();
  dialog.showModal();
}

/** Active Example excerpt for the suggestions fallback (no get_example tool there). */
const FALLBACK_EXAMPLE_CHARS = 6_000;

/**
 * Provider rejected function tools: ask once for suggestions JSON (same chat
 * history) and apply it directly, one Undo step like a tool turn. The import
 * approval modal is only for pasted answers (#252).
 */
async function runSuggestionsFallbackTurn(
  request: AiChatTurnRequest,
  creds: NonNullable<ReturnType<typeof loadAiCredentials>>,
  proxyUrl: string | undefined,
): Promise<AiChatTurnResult> {
  const active = controller.getState().activeExample;
  const excerpt = active
    ? `\n\n## Active Example excerpt (\`${active.filename}\`, first ${FALLBACK_EXAMPLE_CHARS} characters)\n\n\`\`\`\n${active.content.slice(0, FALLBACK_EXAMPLE_CHARS)}\n\`\`\``
    : "";
  const result = await runSuggestionsChatTurn({
    credentials: creds,
    prompt: `${request.prompt}\n\n${SUGGESTIONS_FALLBACK_INSTRUCTION}${excerpt}`,
    history: request.history,
    systemPrefix: controller.buildAiSystemPrefix("copy"),
    proxyUrl,
    signal: request.signal,
    onEvent: request.onEvent,
  });
  const notes: string[] = [uiChrome().aiChatToolsFallback];
  const mappings: string[] = [];
  if (result.truncated) {
    notes.push(uiChrome().aiChatTruncated);
  } else if (looksLikeSuggestionsPayload(result.text)) {
    const report = asAiWriteSync(() =>
      chatService().importSuggestions(result.text, undefined, {
        actor: aiChatActor({ provider: creds.providerId, model: creds.model, turnId: activeAiCommit?.origin.turnId }),
      })
    );
    const notice = mappingNoticeFor("import_suggestions", {}, { report });
    if (notice) {
      mappings.push(notice);
      request.onEvent({ type: "mapping", text: notice });
    }
    persistBlocklyCanvas({ summary: "AI chat" });
    render();
  }
  return {
    text: result.text,
    messages: result.messages,
    toolCalls: [],
    mappings,
    usage: result.usage,
    note: notes.join(" "),
  };
}

/**
 * Run `fn` as one AI change (ADR 0014): its canvas swaps share one Blockly undo
 * group and its desktop commits carry the `ai-chat` origin and one turn id.
 */
async function withAiCommit<T>(origin: Omit<UiCommitOrigin, "origin" | "turnId">, fn: () => T | Promise<T>): Promise<T> {
  const outer = activeAiCommit;
  const turn = { origin: { origin: "ai-chat" as const, ...origin, turnId: crypto.randomUUID() }, notices: [] as string[] };
  activeAiCommit = turn;
  undoGroupAuthors.set(turn.origin.turnId, aiChatActor(origin).displayName);
  try {
    return await fn();
  } finally {
    // The ✓ notices arrive after each write; the last commit carries them all
    // (the session folds it into the turn's entry).
    if (turn.notices.length) await commitPendingUiChange(undefined, { ai: turn, force: true });
    activeAiCommit = outer;
  }
}

function runAiChatTurn(request: AiChatTurnRequest): Promise<AiChatTurnResult> {
  const creds = loadAiCredentials(localStorage);
  if (!creds) return Promise.reject(new Error(uiChrome().saveAiOrCopy));
  return withAiCommit({ provider: creds.providerId, model: creds.model }, () =>
    runAiChatTurnInner({
      ...request,
      onEvent: (event) => {
        if (event.type === "mapping") activeAiCommit?.notices.push(event.text);
        request.onEvent?.(event);
      },
    }));
}

let chatServiceInstance: WorkbenchService | null = null;
let chatClientInstance: LocalAgentClient | null = null;

/** The chat's WorkbenchService on the live controller (ADR 0014: one write path). */
function chatService(): WorkbenchService {
  chatServiceInstance ??= new WorkbenchService({ controller });
  return chatServiceInstance;
}

function chatClient(): LocalAgentClient {
  chatClientInstance ??= new LocalAgentClient(chatService());
  return chatClientInstance;
}

async function runAiChatTurnInner(request: AiChatTurnRequest): Promise<AiChatTurnResult> {
  const creds = loadAiCredentials(localStorage);
  if (!creds) throw new Error(uiChrome().saveAiOrCopy);
  controller.setStatusMessage("Calling AI…");
  const proxyUrl = await desktopAiProxyUrl();
  try {
    // With credentials Send always streams the tool loop; Stop aborts `request.signal`.
    // The chat writes through the same tools and service as MCP (ADR 0014).
    const client = chatClient();
    client.setActor(aiChatActor({ provider: creds.providerId, model: creds.model, turnId: activeAiCommit?.origin.turnId }));
    const result = await runMappingAgentOnClient(client, {
      asAiWrite,
      credentials: creds,
      prompt: request.prompt,
      history: request.history,
      systemPrefix: controller.buildAiSystemPrefix("api"),
      aiGuessworkLevel: controller.getAiGuessworkLevel(),
      proxyUrl,
      signal: request.signal,
      onEvent: request.onEvent,
      tokenBudget: request.tokenBudget,
      costBudget: request.costBudget,
      modelRate: request.modelRate,
      onAfterMutation: () => {
        persistBlocklyCanvas({ summary: "AI chat" });
        render();
      },
    });
    persistBlocklyCanvas({ summary: "AI chat" });
    render();
    const applied = result.imported?.applied ?? 0;
    const mapped = result.toolNames.filter((name) => name === "map_slot").length;
    const errors = result.imported?.errors.length ?? 0;
    const summary =
      `AI chat: ${mapped} map_slot · ${applied} suggestions · ${result.toolNames.length} tools · ${errors} errors`;
    controller.setStatusMessage(result.stopped ? `${summary} (stopped)` : summary);
    const errorText = errors ? `\n\n${result.imported?.errors.slice(0, 8).join("\n")}` : "";
    return {
      text: `${result.text || (result.stopped ? "" : summary)}${errorText}`,
      messages: result.messages,
      toolCalls: result.toolNames,
      suggestionNotes: result.suggestionNotes,
      mappings: result.mappingNotices,
      ...(result.stopped ? { stopped: true } : {}),
      usage: result.usage,
      ...(result.budgetReached ? { budgetReached: true } : {}),
      note: result.truncated
        ? uiChrome().aiChatTruncated
        : result.stepLimitReached
        ? formatMessage(uiChrome().aiChatStepLimit, { steps: result.steps })
        : undefined,
    };
  } catch (err) {
    if (!isToolsUnsupportedError(err)) {
      controller.setStatusMessage(`AI chat failed: ${formatCallAiError(err)}`);
      throw err;
    }
    controller.setStatusMessage("Provider rejected mapping tools; asking for suggestions JSON…");
    return await runSuggestionsFallbackTurn(request, creds, proxyUrl);
  } finally {
    chatClient().setActor(null);
  }
}

function findTreeNode(node: SchemaTreeNode | null | undefined, path: string): SchemaTreeNode | null {
  if (!node) return null;
  if (node.path === path) return node;
  for (const child of node.children) {
    const hit = findTreeNode(child, path);
    if (hit) return hit;
  }
  return null;
}

function findExampleValue(node: SchemaTreeNode | null | undefined, syncPath: string): string | undefined {
  if (!node) return undefined;
  if (node.value !== undefined && canonicalSyncPath(node.path) === syncPath) {
    return typeof node.value === "string" ? node.value : JSON.stringify(node.value);
  }
  for (const child of node.children) {
    const hit = findExampleValue(child, syncPath);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function chipForTreeRow(kind: ContextChipKind, row: HTMLElement): ContextChip | null {
  const s = controller.getState();
  const path = row.dataset.path ?? "";
  if (!path) return null;
  if (kind === "target") {
    const slotId = row.dataset.slotId ?? path;
    const node = s.skeleton.find((entry) => entry.slotId === slotId);
    return {
      kind,
      label: node?.label || row.textContent?.trim().split(/\s{2,}/)[0] || slotId,
      filename: s.templateFilename || undefined,
      slotId,
      path,
      rmType: node?.rmType,
    };
  }
  const tree = kind === "source-schema" ? s.schemaTree : s.exampleTree;
  const node = findTreeNode(tree, path);
  const type = node ? [node.type, node.multiplicity ? `[${node.multiplicity}]` : ""].join(" ").trim() : undefined;
  const value = kind === "source-example" && node?.value !== undefined
    ? (typeof node.value === "string" ? node.value : JSON.stringify(node.value))
    : findExampleValue(s.exampleTree, canonicalSyncPath(path));
  return {
    kind,
    label: node?.name || path,
    filename: (kind === "source-schema" ? s.schemaFilename : s.activeExample?.filename) || undefined,
    path,
    type: type || undefined,
    exampleValue: value,
  };
}

function blockFieldValue(block: Blockly.Block, name: string): string {
  try {
    return String(block.getFieldValue(name) ?? "");
  } catch {
    return "";
  }
}

function chipForBlock(block: Blockly.Block): ContextChip {
  let boundSlot = "";
  for (let at: Blockly.Block | null = block; at && !boundSlot; at = at.getParent()) {
    boundSlot = blockFieldValue(at, "ELEMENT_SLOT_ID") || blockFieldValue(at, "SLOT_ID");
  }
  let boundSourcePath = blockFieldValue(block, "EXPRESSION");
  if (!boundSourcePath) {
    for (const child of block.getDescendants(true)) {
      boundSourcePath = blockFieldValue(child, "EXPRESSION");
      if (boundSourcePath) break;
    }
  }
  const text = block.toString(40).trim();
  return {
    kind: "block",
    label: text || block.type,
    type: block.type,
    blockId: block.id,
    boundSlot: boundSlot || undefined,
    boundSourcePath: boundSourcePath || undefined,
  };
}

function installAddToAiChatMenus(): void {
  registerBlockContextMenuItem({
    id: ADD_TO_AI_CHAT_MENU_ID,
    weight: 9,
    displayText: () => uiChrome().addToAiChat,
    preconditionFn: () => "enabled",
    callback: (scope: { block?: Blockly.BlockSvg }) => {
      if (scope.block) aiChat?.addChip(chipForBlock(scope.block));
    },
  });
  decorateBlockMenuShortcuts();

  const bindTouchLongPress = (container: HTMLElement | null, selector: string) => {
    if (!container) return;
    let timer = 0;
    let startX = 0;
    let startY = 0;
    let activeId: number | null = null;
    const cancel = () => {
      if (timer) {
        globalThis.clearTimeout(timer);
        timer = 0;
      }
      activeId = null;
    };
    container.addEventListener("pointerdown", (ev: PointerEvent) => {
      if (ev.pointerType === "mouse") return;
      const target = (ev.target as Element | null)?.closest?.(selector);
      if (!(target instanceof HTMLElement)) return;
      cancel();
      activeId = ev.pointerId;
      startX = ev.clientX;
      startY = ev.clientY;
      timer = globalThis.setTimeout(() => {
        timer = 0;
        activeId = null;
        target.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: startX,
          clientY: startY,
          button: 2,
        }));
      }, 500);
    });
    container.addEventListener("pointermove", (ev: PointerEvent) => {
      if (activeId !== ev.pointerId) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) cancel();
    });
    container.addEventListener("pointerup", (ev: PointerEvent) => {
      if (activeId === ev.pointerId) cancel();
    });
    container.addEventListener("pointercancel", (ev: PointerEvent) => {
      if (activeId === ev.pointerId) cancel();
    });
  };

  const menu = document.createElement("div");
  menu.id = "tree-ai-chat-menu";
  menu.className = "split-btn-menu tree-context-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  const item = document.createElement("button");
  item.type = "button";
  item.id = "tree-add-to-ai-chat";
  item.className = "split-btn-menu-item";
  item.setAttribute("role", "menuitem");
  menu.append(item);
  document.body.append(menu);
  let pending: ContextChip | null = null;
  const hide = () => {
    menu.hidden = true;
    pending = null;
  };
  item.addEventListener("click", () => {
    const chip = pending;
    hide();
    if (chip) aiChat?.addChip(chip);
  });
  document.addEventListener("pointerdown", (ev) => {
    if (!menu.hidden && !menu.contains(ev.target as Node)) hide();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") hide();
  });
  for (const [treeEl, kind] of [
    [schemaTreeEl, "source-schema"],
    [exampleTreeEl, "source-example"],
    [targetSchemaTreeEl, "target"],
  ] as const) {
    bindTouchLongPress(treeEl, ".tree-row");
    treeEl.addEventListener("contextmenu", (ev) => {
      const row = (ev.target as Element | null)?.closest?.(".tree-row");
      if (!(row instanceof HTMLElement)) return;
      const chip = chipForTreeRow(kind, row);
      if (!chip) return;
      ev.preventDefault();
      pending = chip;
      item.textContent = uiChrome().addToAiChat;
      menu.hidden = false;
      menu.style.left = `${Math.min(ev.clientX, globalThis.innerWidth - 200)}px`;
      menu.style.top = `${Math.min(ev.clientY, globalThis.innerHeight - 40)}px`;
    });
  }
}

document.getElementById("ai-credentials-cancel")?.addEventListener("click", () => {
  (document.getElementById("dialog-ai-credentials") as HTMLDialogElement | null)?.close();
});
document.getElementById("ai-credentials-clear")?.addEventListener("click", () => {
  const { select, apiKey } = aiCredEls();
  const id = select?.value || "custom";
  const label = findAiProviderPreset(id)?.label ?? uiChrome().customEndpoint;
  if (!confirm(uiChrome().aiForgetKeyConfirm.replace("{provider}", label))) return;
  // Credential storage only; chat history and stored prompts never hold the key.
  const forgotten = forgetProviderKey(localStorage, id, apiKey?.value ? [apiKey.value] : []);
  for (const [pid, draft] of Object.entries(aiCredDrafts)) {
    if (pid === id || forgotten.includes(draft.apiKey.trim())) {
      aiCredDrafts[pid] = { endpoint: draft.endpoint, apiKey: "", model: draft.model, ...(draft.models ? { models: draft.models } : {}) };
    }
  }
  if (apiKey) apiKey.value = "";
  setModelsStatus("none");
  refreshProviderLabels();
  updateCopyAiButtonLabel();
  controller.setStatusMessage(uiChrome().aiKeyForgotten.replace("{provider}", label));
});
document.getElementById("ai-credentials-clear-all")?.addEventListener("click", () => {
  if (!confirm(uiChrome().aiClearAllProvidersConfirm)) return;
  clearAllProviderConfigs(localStorage);
  aiCredDrafts = {};
  updateCopyAiButtonLabel();
  (document.getElementById("dialog-ai-credentials") as HTMLDialogElement | null)?.close();
  controller.setStatusMessage("AI credentials cleared");
});
document.getElementById("dialog-ai-credentials")?.querySelector("form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const endpoint = (document.getElementById("ai-endpoint") as HTMLInputElement | null)?.value ?? "";
  const apiKey = (document.getElementById("ai-api-key") as HTMLInputElement | null)?.value ?? "";
  const model = (document.getElementById("ai-model") as HTMLInputElement | null)?.value ?? "";
  // The provider selected on Save becomes the active one.
  const providerId = (document.getElementById("ai-provider") as HTMLSelectElement | null)?.value || "custom";
  try {
    saveAiCredentials(localStorage, {
      endpoint,
      apiKey,
      model,
      providerId,
    });
    upsertProviderConfig(localStorage, providerId, aiCredFormConfig(aiCredDrafts[providerId]));
    updateCopyAiButtonLabel();
    (document.getElementById("dialog-ai-credentials") as HTMLDialogElement | null)?.close();
    controller.setStatusMessage("AI credentials saved in this browser");
  } catch (err) {
    alert(err instanceof Error ? err.message : String(err));
  }
});

function handleNewProject(): void {
  const message = controller.hasWorkspaceContent()
    ? uiChrome().confirmNewProject
    : uiChrome().confirmNewEmpty;
  if (!confirm(message)) return;
  void replaceProjectWithFreshHistory(() => {
    controller.newProject();
    resetBlocklyView();
    ephemeralTreeHighlight = null;
    lastActiveExampleId = null;
  }, "New project");
}

function openSaveAsDialog(): void {
  saveAsNameInput.value = controller.getState().templateId || "";
  dialogSaveAs.returnValue = "cancel";
  dialogSaveAs.showModal();
  saveAsNameInput.focus();
  saveAsNameInput.select();
}

async function openLoadProjectDialog(): Promise<void> {
  const entries = await controller.listLoadableProjects();
  loadProjectList.innerHTML = "";
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "load-project-empty";
    empty.textContent = uiChrome().noSavedProjects;
    loadProjectList.appendChild(empty);
  } else {
    for (const entry of entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "load-project-item";
      const kind = document.createElement("span");
      kind.className = "load-project-item-kind";
      kind.textContent = entry.kind === "autosave" ? uiChrome().lastAutosave : uiChrome().savedProject;
      const name = document.createElement("strong");
      name.textContent = entry.displayName;
      const when = document.createElement("span");
      when.textContent = formatSaveTime(entry.savedAt);
      button.append(kind, name, when);
      button.addEventListener("click", () => {
        dialogLoadProject.close();
        void (async () => {
          if (
            controller.hasWorkspaceContent() &&
            !confirm(uiChrome().confirmLoadProject)
          ) {
            return;
          }
          await replaceProjectWithFreshHistory(
            () => controller.loadStoredProject(entry.storageKey),
            `Load project ${entry.displayName}`,
          );
          resetBlocklyView();
          ephemeralTreeHighlight = null;
        })();
      });
      loadProjectList.appendChild(button);
    }
  }
  dialogLoadProject.showModal();
}

function render(): void {
  const s = controller.getState();
  if (
    historyReady &&
    projectReplaceDepth === 0 &&
    lastHistoryProjectId &&
    s.projectId !== lastHistoryProjectId
  ) {
    resetProjectUndoHistory({ syncDesktop: false });
  }
  const activeExampleId = s.activeExample?.id ?? null;
  if (activeExampleId !== lastActiveExampleId) {
    ephemeralTreeHighlight = null;
    lastActiveExampleId = activeExampleId;
  }

  const messages = uiChrome();
  const locale = detectLocale();
  const activeHints = collectValueSetHints(s.skeleton, s.model, s.settings);
  currentActiveHintsCache = activeHints;
  currentHintSlotIds = new Set(activeHints.filter((h) => !h.dismissed).map((h) => h.slotId));
  currentUsedSourcePaths = computeUsedSourcePaths(s);
  currentErrorSlotIds = computeErrorSlotIds(s);
  currentTargetStatusBySlot = computeTargetStatusBySlot(s, currentErrorSlotIds);
  const hintCountForStatus = countActiveHints(activeHints);
  const scriptName = s.settings.exportTarget === "preview"
    ? messages.mappingPreview
    : s.settings.exportTarget.toUpperCase();
  const targetText = s.target
    ? formatMessage(messages.statusTarget, { id: s.target.targetId })
    : messages.statusNoTarget;
  const exampleText = s.activeExample
    ? formatMessage(messages.statusExample, { name: s.activeExample.filename })
    : messages.statusNoExample;
  const unmappedText = formatMessage(messages.statusUnmapped, { n: s.unmappedMandatory });
  const hintsText = formatMessage(messages.statusHints, { n: hintCountForStatus });
  const msgText = localizeStatus(locale, s.statusMessage);

  const mkSep = () => {
    const sep = document.createElement("span");
    sep.className = "status-sep";
    sep.textContent = " · ";
    return sep;
  };
  const mkSeg = (cls: string, text: string) => {
    const span = document.createElement("span");
    span.className = `status-seg ${cls}`;
    span.textContent = text;
    span.title = text;
    return span;
  };
  const unmappedBtn = document.createElement("button");
  unmappedBtn.type = "button";
  unmappedBtn.className = "status-chip" + (s.unmappedMandatory > 0 ? " status-chip--warn" : "");
  unmappedBtn.textContent = unmappedText;
  unmappedBtn.title = "Click to jump to the first unmapped mandatory slot";
  unmappedBtn.addEventListener("click", () => {
    const first = collectValueSlots(s.skeleton).find((slot) =>
      slot.mandatory && !s.model.slots.some((m) => m.slotId === slot.slotId && m.expression.trim())
    );
    if (!first) return;
    controller.armSlot(first.slotId);
    if (editorMode === "full-blockly" && workspace) {
      const targetBlock = workspace.getAllBlocks(false).find((b) =>
        b.getFieldValue?.("SLOT_ID") === first.slotId
      );
      if (targetBlock) applyBlockSelection(targetBlock.id, "spec");
    } else if (editorMode === "treemap" && canonicalDocIndex) {
      const node = [...canonicalDocIndex.nodes.values()].find((n) => n.slotId === first.slotId);
      if (node) {
        treemapSelectedBlockId = node.id;
        renderTreemapAndModeBar();
      }
    }
  });
  const hintsBtn = document.createElement("button");
  hintsBtn.type = "button";
  hintsBtn.className = "status-chip" + (hintCountForStatus > 0 ? " status-chip--info" : "");
  hintsBtn.textContent = hintsText;
  hintsBtn.title = "Open Hints tab";
  hintsBtn.addEventListener("click", () => {
    showTextView("hints");
  });

  statusMain.replaceChildren(
    mkSeg("status-seg--target", targetText),
    mkSep(),
    mkSeg("status-seg--script", formatMessage(messages.statusScript, { name: scriptName })),
    mkSep(),
    mkSeg("status-seg--example", exampleText),
    mkSep(),
    unmappedBtn,
    mkSep(),
    hintsBtn,
    mkSep(),
    mkSeg("status-seg--msg", msgText),
  );

  // Sync non-truncating listening chip above the Mapping Editors stage.
  const listeningChip = document.getElementById("listening-chip");
  const listeningChipText = document.getElementById("listening-chip-text");
  if (listeningChip && listeningChipText) {
    if (s.listeningSlotId) {
      const trail = findSkeletonTrail(s.skeleton, s.listeningSlotId)
        .map((n) => n.label || n.rmType)
        .filter(Boolean);
      const shortLabel = formatMiddleEllipsis(
        trail.length > 0 ? trail.slice(-2).join(" › ") : s.listeningSlotId,
        48,
      );
      listeningChipText.textContent = `${messages.listeningChipPrefix} ${shortLabel}`;
      listeningChip.title = s.listeningSlotId;
      listeningChip.hidden = false;
    } else if (s.listeningSourceBlockId) {
      listeningChipText.textContent = `${messages.listeningChipPrefix} source query`;
      listeningChip.title = s.listeningSourceBlockId;
      listeningChip.hidden = false;
    } else {
      listeningChip.hidden = true;
    }
  }
  refreshProgressStripAndRunBar(s, hintCountForStatus);

  // Sync compact Test Run summary badge in Target & Previews header.
  const testBadge = document.getElementById("test-run-summary-badge");
  if (testBadge) {
    if (!s.examples.length) {
      testBadge.hidden = true;
    } else {
      let passed = 0;
      let failed = 0;
      for (const ex of s.examples) {
        const val = s.outputValidations[ex.id];
        const hasErr = Boolean(s.exampleTestErrors[ex.id]) || Boolean(val?.applicable && !val.valid);
        if (hasErr) failed += 1;
        else if (val?.applicable && val.valid) passed += 1;
      }
      if (passed === 0 && failed === 0) {
        testBadge.hidden = true;
      } else {
        testBadge.hidden = false;
        testBadge.classList.toggle("has-errors", failed > 0);
        testBadge.textContent = failed > 0
          ? `⚠ ${failed}${passed > 0 ? ` · ✅ ${passed}` : ""}`
          : `✅ ${passed}`;
        testBadge.title = failed > 0
          ? `${failed} example(s) with errors, ${passed} passed — click to open Test Run`
          : `${passed} example(s) passed — click to open Test Run`;
      }
    }
  }

  // Disable Save snapshot when workspace is empty (leave VS Code file project button alone).
  const saveBtn = document.getElementById("btn-save-project") as HTMLButtonElement | null;
  if (saveBtn && !saveBtn.dataset.fileProjectManaged) {
    const empty = !controller.hasWorkspaceContent();
    saveBtn.disabled = empty;
    saveBtn.title = empty ? messages.saveDisabledNoTarget : "";
  }

  const saveStatus = s.saveStatus;
  statusSave.textContent = localizeStatus(detectLocale(), saveStatus.label);
  statusSave.className = "status-save" + (
    saveStatus.dirty ? " unsaved" : saveStatus.label ? " saved" : ""
  );

  statusBuild.textContent = `v${APP_VERSION} · ${BUILD_ID} · ${BUILD_TIMESTAMP}`;

  if (s.taskProgress) {
    taskProgressOverlay.innerHTML = taskProgressInnerHtml(
      localizeTaskProgress(detectLocale(), s.taskProgress),
    );
    taskProgressOverlay.hidden = false;
  } else {
    taskProgressOverlay.innerHTML = "";
    taskProgressOverlay.hidden = true;
  }

  syncLanguageWidgets(s);

  const schemaRefKey = s.schemaTree
    ? `${s.schemaFormat}|${sourceUnusedOnly ? 1 : 0}|${s.schemaError ?? ""}|${s.modelLanguage ?? ""}|${s.schemaTree.name}:${s.schemaTree.children?.length ?? 0}`
    : `empty|${s.schemaError ?? ""}`;
  const usedSig = sourceUnusedOnly ? [...currentUsedSourcePaths].sort().join("|") : "";
  const fullSchemaKey = `${schemaRefKey}|${usedSig}`;
  if (fullSchemaKey !== lastSchemaTreeKey || !schemaTreeEl.childNodes.length) {
    lastSchemaTreeKey = fullSchemaKey;
    if (s.schemaTree) {
      renderSchemaTree(
        schemaTreeEl,
        s.schemaTree,
        (path, event) => {
          handleTreeHighlight(canonicalSyncPath(path), "schema", true);
          handleSourceSelection(path, s.schemaFormat, event);
        },
        {
          ...treeHighlightOptions(),
          usedPaths: currentUsedSourcePaths,
          unusedOnly: sourceUnusedOnly,
        },
        s.schemaFormat,
      );
      bindTreeKeyboardNavigation(schemaTreeEl);
    } else if (s.schemaError) {
      schemaTreeEl.replaceChildren();
      const err = document.createElement("div");
      err.className = "tree-pane-error";
      err.textContent = s.schemaError;
      schemaTreeEl.append(err);
    } else {
      schemaTreeEl.textContent = uiChrome().loadSchemaEmpty;
    }
  }

  const targetStatusSig = [...currentTargetStatusBySlot.entries()]
    .map(([k, v]) => `${k}:${v}`)
    .sort()
    .join("|");
  const targetKey = `${s.projectId}|${s.templateId}|${s.skeleton.length}|${s.modelLanguage ?? ""}|${targetUnmappedOnly ? 1 : 0}|${targetStatusSig}`;
  if (targetKey !== lastTargetTreeKey || !targetSchemaTreeEl.childNodes.length) {
    lastTargetTreeKey = targetKey;
    renderTargetSchemaTree(
      targetSchemaTreeEl,
      s.skeleton.length ? targetSchemaTreeFromSkeleton(s.skeleton, targetAltLabels(s)) : [],
      (slotId) => navigateToSlot(slotId, { armIfUnmapped: true }),
      uiChrome().loadTargetEmpty,
      {
        discloseOptionalRm: (s.target?.format ?? s.model.targetFormat) === "openehr-template",
        rmOptionalToggleLabel: treeHighlightOptions().rmOptionalToggleLabel,
        statusBySlot: currentTargetStatusBySlot,
        unmappedOnly: targetUnmappedOnly,
        statusLabel: (status) => {
          const c = uiChrome();
          if (status === "mapped") return c.targetStatusMapped;
          if (status === "ai-unreviewed") return c.targetStatusAiUnreviewed;
          if (status === "mandatory-missing") return c.targetStatusMandatoryMissing;
          return c.targetStatusError;
        },
      },
    );
    bindTreeKeyboardNavigation(targetSchemaTreeEl);
  }

  renderExampleTabs(s);
  renderTestOutputTabs(s);
  renderTestOutputValidation(s);
  renderExampleValidation(s);

  if (s.exampleTree && s.activeExample) {
    const format = s.activeExample.format;
    const valSig = s.activeExampleValidation.map((i) => `${i.path}:${i.message}`).join("|");
    const instKey = `${s.activeExample.id}|${format}|${sourceUnusedOnly ? 1 : 0}|${usedSig}|${valSig}|${s.exampleTree.children?.length ?? 0}`;
    if (instKey !== lastInstanceTreeKey || !exampleTreeEl.childNodes.length) {
      lastInstanceTreeKey = instKey;
      renderInstanceTree(
        exampleTreeEl,
        s.exampleTree,
        (path, event) => {
          handleTreeHighlight(canonicalSyncPath(path), "instance", true);
          handleSourceSelection(path, format, event);
        },
        {
          ...treeHighlightOptions(),
          usedPaths: currentUsedSourcePaths,
          unusedOnly: sourceUnusedOnly,
          invalidByPath: Object.fromEntries(
            s.activeExampleValidation.map((issue) => [issue.path, issue.message]),
          ),
        },
        format,
      );
      bindTreeKeyboardNavigation(exampleTreeEl);
    }
    applyTreeHighlights(schemaTreeEl, exampleTreeEl, activeTreeHighlight(s), currentUsedSourcePaths);
  } else if (s.exampleSetExamplesLoading && !s.examples.length) {
    lastInstanceTreeKey = `loading|${s.exampleSetExamplesLoading.total}`;
    exampleTreeEl.replaceChildren(examplesLoadingIndicator(s.exampleSetExamplesLoading.total));
  } else {
    lastInstanceTreeKey = `empty|${s.examples.length}`;
    exampleTreeEl.textContent = s.examples.length
      ? uiChrome().selectExampleTab
      : uiChrome().addExamplesEmpty;
  }
  applyTreeHighlights(schemaTreeEl, exampleTreeEl, activeTreeHighlight(s), currentUsedSourcePaths);
  if (activeTextView === "inspector") slotInspector?.refresh();
  if (deferFreshSkeleton(s)) return;

  // Constraint warning-text events must not persist/re-render during this
  // pass — that used to stack a second canvas-swap on Click-to-Map.
  finishCanvas(s, activeHints);
}

/** Examples-pane spinner while an example set's Example Instances load in the background. */
function examplesLoadingIndicator(total: number): HTMLElement {
  const box = document.createElement("div");
  box.className = "examples-loading";
  box.dataset.examplesLoading = String(total);
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  const spinner = document.createElement("span");
  spinner.className = "examples-loading-spinner";
  spinner.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = formatMessage(uiChrome().examplesLoadingPane, { n: total });
  box.append(spinner, label);
  return box;
}

let renderingCanvas = false;
let scaffoldScheduledFor = -1;

/** A new template with no saved canvas is about to be built block by block. */
function deferFreshSkeleton(s: ReturnType<WorkbenchController["getState"]>): boolean {
  if (renderingCanvas) return false;
  if (!s.templateId || !s.skeleton.length) return false;
  if (s.blocklyState && typeof s.blocklyState === "object") return false;
  const skeletonKey = `${s.projectId}|${s.templateId}|${s.skeleton.length}|${s.blocklyReloadToken}`;
  if (skeletonKey === blocklySkeletonKey) return false;
  if (scaffoldScheduledFor === s.blocklyReloadToken) return true;
  scaffoldScheduledFor = s.blocklyReloadToken;
  controller.holdCanvasSettle();
  controller.setRunningTaskDetail(uiChrome().taskPlacingTemplate);
  paintTaskOverlay();
  const token = s.blocklyReloadToken;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    scaffoldScheduledFor = -1;
    const now = controller.getState();
    if (now.blocklyReloadToken === token && now.skeleton.length) finishCanvas(now);
    else controller.settleCanvas();
  }));
  return true;
}

function finishCanvas(
  s: ReturnType<WorkbenchController["getState"]>,
  precomputedHints?: ReturnType<typeof collectValueSetHints>,
): void {
  if (renderingCanvas) return;
  renderingCanvas = true;
  suppressBlocklyModelSync = true;
  try {
    syncBlocklyWorkspace(s);
    const hints = precomputedHints ?? collectValueSetHints(s.skeleton, s.model, s.settings);
    const hintCount = countActiveHints(hints);
    const hintCountEl = document.getElementById("hints-count");
    if (hintCountEl) hintCountEl.textContent = String(hintCount);
    hintsTab.setAttribute("aria-label", `${uiChrome().hints}: ${formatMessage(uiChrome().statusHints, { n: hintCount })}`);
    setValueSetHintNoteSlots(
      workspace,
      hints.filter((hint) => !hint.dismissed && !hint.mandatory).map((hint) => hint.slotId),
    );
    refreshWorkspaceConstraints(workspace);
    renderHintBadges(
      workspace,
      hints.filter((hint) => !hint.dismissed).map((hint) => ({ slotId: hint.slotId, label: hint.label })),
      (slotId) => {
        hintsPanel?.select(slotId);
        showTextView("hints");
        focusHintSlot(slotId);
      },
    );
    highlightListeningSlot(workspace, controller.getState().listeningSlotId, controller.getState().listeningSourceBlockId);
  } finally {
    suppressBlocklyModelSync = false;
    renderingCanvas = false;
    controller.settleCanvas();
  }
  void commitPendingUiChange();
  if (historyReady && !applyingAgentBundle) applyAiAuthorMarks();
  // Blockly apply may have refreshed generatedCode without a re-render.
  const afterCanvas = controller.getState();

  specChromeUi?.refresh();
  sheetsPanel?.refresh();
  hintsPanel?.refresh();
  const generated = afterCanvas.generatedCode || "// Generated Export";
  setEditorDoc(exportEditor, generated, languageForExportTarget(s.settings.exportTarget, generated));
  const testOutput = afterCanvas.testResult?.output;
  lastRawTestOutputText = testOutput !== undefined
    ? formatTestOutput(testOutput)
    : "// Test Run output";

  const isOpenEhrTarget = (afterCanvas.target?.format ?? afterCanvas.model.targetFormat) === "openehr-template";
  if (testOutputViewSwitchEl) testOutputViewSwitchEl.hidden = !isOpenEhrTarget;
  if (testOutputFormatBarEl) testOutputFormatBarEl.hidden = !isOpenEhrTarget;
  if (!isOpenEhrTarget) {
    testOutputView = "code";
    testCodeFormat = "raw";
  }
  refreshTestOutputDisplay(afterCanvas);

  exportTargetSelect.value = s.settings.exportTarget;
  const exportBtn = exportDownloadBtn;
  if (exportBtn) exportBtn.disabled = s.settings.exportTarget === "preview";
  if (testDownloadBtn && testCodeFormat === "raw") {
    testDownloadBtn.disabled = afterCanvas.testResult?.output === undefined &&
      !afterCanvas.testResult?.error;
  }
  const autoplayBtn = document.getElementById("btn-autoplay") as HTMLButtonElement;
  autoplayBtn.disabled = false;
  autoplayBtn.textContent = s.settings.autoplay ? uiChrome().pause : uiChrome().autoplay;
  autoplayBtn.title = s.settings.autoplay ? uiChrome().pauseAutoRunTitle : uiChrome().resumeAutoRunTitle;
  autoplayBtn.setAttribute("aria-pressed", s.settings.autoplay ? "false" : "true");
  refreshUndoButtons();
  scheduleTargetAltLabels(s);
}

function formatTestOutput(output: unknown): string {
  return typeof output === "string" ? output : JSON.stringify(output, null, 2);
}

function renderExampleTabs(s: ReturnType<WorkbenchController["getState"]>): void {
  exampleTabsEl.innerHTML = "";
  for (const ex of s.examples) {
    const hasIssues = (s.exampleValidations[ex.id]?.length ?? 0) > 0;
    const tab = document.createElement("div");
    tab.className = "example-tab example-tab--with-close" +
      (s.activeExample?.id === ex.id ? " active" : "") +
      (hasIssues ? " example-tab--error" : "");
    tab.setAttribute("role", "tab");

    const label = document.createElement("button");
    label.type = "button";
    label.className = "example-tab-label";
    label.textContent = ex.filename;
    label.addEventListener("click", () => controller.setActiveExample(ex.id));

    tab.append(label);
    if (hasIssues) {
      const warn = document.createElement("span");
      warn.className = "example-tab-warn";
      warn.textContent = "⚠";
      warn.title = "Instance does not match schema";
      tab.append(warn);
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "example-tab-close";
    close.setAttribute("aria-label", `Close ${ex.filename}`);
    close.textContent = "×";
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      controller.removeExample(ex.id);
    });

    tab.append(close);
    exampleTabsEl.appendChild(tab);
  }
}

function renderTestOutputTabs(s: ReturnType<WorkbenchController["getState"]>): void {
  testOutputTabsEl.innerHTML = "";
  for (const ex of s.examples) {
    const validation = s.outputValidations[ex.id];
    const hasIssues = Boolean(
      validation?.applicable && !validation.valid && validation.messages.length,
    );
    const testError = s.exampleTestErrors[ex.id];
    const testFailed = Boolean(testError);
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "example-tab" + (s.activeExample?.id === ex.id ? " active" : "") +
      (hasIssues || testFailed ? " example-tab--error" : "");
    if (validation?.applicable && validation.valid) {
      const mark = document.createElement("span");
      mark.className = "output-tab-mark";
      mark.textContent = "✅";
      mark.title = "Passes openEHR template validation";
      tab.append(mark);
    } else if (hasIssues || testFailed) {
      const warn = document.createElement("span");
      warn.className = "example-tab-warn";
      warn.textContent = "⚠";
      warn.title = hasIssues
        ? "Conversion output does not match target template"
        : `Conversion Test Run failed: ${testError}`;
      tab.append(warn);
    }
    tab.append(ex.filename);
    tab.addEventListener("click", () => controller.setActiveExample(ex.id));
    testOutputTabsEl.appendChild(tab);
  }
}

let lastTreemapValidationKey = "";

function renderTestOutputValidation(s: ReturnType<WorkbenchController["getState"]>): void {
  const errIds = currentValidationErrorIds(s);
  const validationKey = errIds ? [...errIds].sort().join("|") : "";
  if (validationKey !== lastTreemapValidationKey) {
    lastTreemapValidationKey = validationKey;
    if (editorMode === "treemap" && canonicalBlocklyState) {
      canonicalDocIndex = indexDocument(canonicalBlocklyState, errIds);
      renderTreemapAndModeBar();
    }
  }

  const entries: Array<{ text: string; line?: number; slotId?: string | null; rawMessage?: string }> = [];
  const result = s.testResult;
  const validation = s.activeExample
    ? s.outputValidations[s.activeExample.id]
    : undefined;

  if (validation?.applicable && !validation.valid) {
    for (const msg of validation.messages) {
      const slotId = resolveValidationPathToSlotId(msg.path, s.skeleton, canonicalDocIndex);
      entries.push({
        text: formatOutputValidationMessage(msg),
        line: msg.line,
        slotId,
        rawMessage: msg.message,
      });
    }
  } else if (result?.error) {
    const line = validation?.messages[0]?.line;
    entries.push({
      text: formatOutputValidationMessage({
        path: "/",
        message: result.error,
        severity: "error",
        line,
      }),
      line,
      rawMessage: result.error,
    });
  }
  for (const warning of result?.warnings ?? []) entries.push({ text: warning });
  for (const line of result?.logs ?? []) entries.push({ text: line });
  if (!entries.length) {
    testOutputValidationEl.hidden = true;
    testOutputValidationEl.replaceChildren();
    return;
  }
  testOutputValidationEl.hidden = false;
  testOutputValidationEl.replaceChildren();
  const chrome = uiChrome();

  // All-examples summary strip when multiple examples are loaded (§4.4)
  if (s.examples.length > 1) {
    let passed = 0;
    let totalErrs = 0;
    for (const ex of s.examples) {
      const val = s.outputValidations[ex.id];
      const errCount = val?.applicable && !val.valid
        ? val.messages.length
        : s.exampleTestErrors[ex.id]
        ? 1
        : 0;
      if (errCount > 0) totalErrs += errCount;
      else if (val?.applicable && val.valid) passed += 1;
    }
    const strip = document.createElement("div");
    strip.className = `example-validation-summary-strip${totalErrs > 0 ? " example-validation-summary-strip--err" : ""}`;
    strip.textContent = totalErrs === 0 && passed === s.examples.length
      ? formatMessage(chrome.allExamplesPass, { n: s.examples.length })
      : formatMessage(chrome.allExamplesSummary, {
        passed,
        total: s.examples.length,
        errors: totalErrs,
      });
    testOutputValidationEl.append(strip);
  }

  const title = document.createElement("strong");
  title.textContent = result?.error
    ? chrome.conversionFailed
    : (validation?.applicable && !validation.valid)
    ? chrome.templateValidation
    : chrome.conversionNotes;
  const list = document.createElement("ul");
  for (const entry of entries) {
    const item = document.createElement("li");
    const rowWrap = document.createElement("div");
    rowWrap.className = "example-validation-row";
    const textSpan = document.createElement("span");
    textSpan.textContent = entry.text;
    rowWrap.append(textSpan);
    if (entry.line) {
      item.classList.add("example-validation-item--clickable");
      item.dataset.line = String(entry.line);
      textSpan.addEventListener("click", () => {
        if (testOutputView !== "code" || testCodeFormat !== "raw") {
          testCodeFormat = "raw";
          setTestOutputView("code");
        }
        scrollEditorToLine(testOutputEditor, entry.line!);
      });
    }
    if (entry.slotId) {
      const targetSlotId = entry.slotId;
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "example-validation-action-btn";
      goBtn.dataset.action = "go-to-slot";
      goBtn.dataset.slotId = targetSlotId;
      goBtn.textContent = chrome.goToSlot;
      goBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        navigateToSlot(targetSlotId, { armIfUnmapped: true });
      });
      rowWrap.append(goBtn);

      const aiBtn = document.createElement("button");
      aiBtn.type = "button";
      aiBtn.className = "example-validation-action-btn example-validation-action-btn--ai";
      aiBtn.dataset.action = "ask-ai-fix";
      aiBtn.dataset.slotId = targetSlotId;
      aiBtn.textContent = chrome.askAiToFix;
      aiBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openAiChatForSlotFn?.(targetSlotId, entry.rawMessage ?? entry.text);
      });
      rowWrap.append(aiBtn);
    }
    item.append(rowWrap);
    list.appendChild(item);
  }
  testOutputValidationEl.append(title, list);
  if (s.unmappedMandatory > 0 && !result?.error) {
    const notice = document.createElement("div");
    notice.className = "example-validation-notice";
    notice.textContent = formatMessage(chrome.unmappedVsValidationNotice, { n: s.unmappedMandatory });
    testOutputValidationEl.append(notice);
  }
}

function renderExampleValidation(s: ReturnType<WorkbenchController["getState"]>): void {
  const issues = s.activeExampleValidation;
  if (!issues.length) {
    exampleValidationEl.hidden = true;
    exampleValidationEl.replaceChildren();
    return;
  }
  exampleValidationEl.hidden = false;
  exampleValidationEl.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = uiChrome().schemaMismatch;
  const list = document.createElement("ul");
  for (const issue of issues) {
    const item = document.createElement("li");
    const linePrefix = issue.line
      ? issue.sourceIsAncestor ? `near line ${issue.line}: ` : `line ${issue.line}: `
      : "";
    const hint = issue.expectedExample
      ? ` — e.g. ${issue.expectedExample.replace(/\s*\n\s*/g, " ")}`
      : "";
    item.textContent = `${linePrefix}${issue.path}: ${issue.message}${hint}`;
    list.appendChild(item);
  }
  exampleValidationEl.append(title, list);
}

/** Blockly path width in workspace units (excludes nested child stacks). */
function ownOutlineWidth(block: BlockSvg): number {
  const byId = block.id
    ? document.querySelector(
      `g.blocklyDraggable[data-id="${CSS.escape(block.id)}"]`,
    ) as SVGGElement | null
    : null;
  const root = typeof block.getSvgRoot === "function" ? block.getSvgRoot() : null;
  const host = byId ?? root;
  const path = (
    host?.querySelector?.(":scope > path.blocklyPath") ??
    host?.querySelector?.("path.blocklyPath")
  ) as SVGPathElement | null;
  try {
    const box = path?.getBBox?.();
    if (box && box.width > 0) return box.width;
  } catch {
    // path not in the live tree yet
  }
  return Number(block.width ?? 0);
}

function statementInputMetricsOf(
  block: Blockly.Block | null | undefined,
  inputName: string,
): {
  offsetX: number;
  offsetY: number;
  blockWidth: number;
  ownWidth: number;
  align: number;
  scale: number;
} | null {
  const input = block?.getInput(inputName);
  const conn = input?.connection as
    | { offsetInBlock?: { x: number; y: number }; x?: number; y?: number }
    | null
    | undefined;
  if (!block || !input || !conn) return null;
  const offset = conn.offsetInBlock ?? { x: Number(conn.x ?? 0), y: Number(conn.y ?? 0) };
  const svg = block as BlockSvg;
  const hw = typeof svg.getHeightWidth === "function"
    ? svg.getHeightWidth()
    : { width: Number((block as { width?: number }).width ?? 0) };
  const ownWidth = ownOutlineWidth(svg) || Number(svg.width ?? hw.width ?? 0);
  const scale = Number((block.workspace as Blockly.WorkspaceSvg | undefined)?.scale ?? 1);
  return {
    offsetX: Number(offset.x),
    offsetY: Number(offset.y),
    blockWidth: Number(hw.width ?? 0),
    ownWidth,
    align: Number(input.align ?? 0),
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
  };
}

function installWorkbenchTestApi(): void {
  const api: IntehrgratorTestApi = {
    ready: () => workbenchReady,
    loadTemplate(filename, content) {
      controller.loadTemplateContent(filename, content);
    },
    loadSchema(filename, content) {
      controller.loadSchemaContent(filename, content);
    },
    addExample(filename, content) {
      controller.addExampleContent(filename, content);
    },
    refreshTarget(filename, content) {
      controller.refreshTargetContent(filename, content);
      applyDefaultContextMapAfterRefresh();
    },
    refreshSchema(filename, content) {
      controller.refreshSchemaContent(filename, content);
    },
    armSlot(slotId) {
      controller.armSlot(slotId);
    },
    bindFromNode(path, format) {
      controller.bindFromNode(path, format);
    },
    mapNodeToSlot(slotId, path, format) {
      controller.mapNodeToSlot(slotId, path, format);
    },
    runTest() {
      controller.runTestNow();
    },
    setAutoplay(on) {
      const s = controller.getState();
      if (s.settings.autoplay !== on) controller.toggleAutoplay();
    },
    getSnapshot(): WorkbenchTestSnapshot {
      const s = controller.getState();
      const blocklyBlocks = workspace.getAllBlocks(false).map((block) => {
        const fields: Record<string, string> = {};
        for (const input of block.inputList) {
          for (const field of input.fieldRow) {
            const name = field.name;
            if (!name) continue;
            try {
              fields[name] = String(block.getFieldValue(name) ?? "");
            } catch {
              // skip non-serializable fields
            }
          }
        }
        const check = block.outputConnection?.getCheck?.() ?? null;
        const prev = block.previousConnection?.getCheck?.() ?? null;
        return {
          id: block.id,
          type: block.type,
          slotId: slotIdFromBlock(block),
          fields,
          outputCheck: check,
          hasNext: Boolean(block.nextConnection),
          previousCheck: prev,
        };
      });
      return {
        templateId: s.templateId,
        listeningSlotId: s.listeningSlotId,
        listeningSourceBlockId: s.listeningSourceBlockId,
        selectedBlockId,
        exampleCount: s.examples.length,
        activeExampleFilename: s.activeExample?.filename ?? null,
        model: s.model,
        testResult: s.testResult,
        generatedCode: s.generatedCode,
        statusMessage: s.statusMessage,
        taskProgress: s.taskProgress,
        examplesLoading: s.exampleSetExamplesLoading?.total ?? null,
        schemaError: s.schemaError,
        exampleIssueCount: s.activeExampleValidation.length,
        autoplay: s.settings.autoplay,
        unmappedMandatory: s.unmappedMandatory,
        blocklyBlocks,
        lastRefreshReport: s.lastRefreshReport
          ? {
            kind: s.lastRefreshReport.kind,
            previousFilename: s.lastRefreshReport.previousFilename,
            nextFilename: s.lastRefreshReport.nextFilename,
            warnings: s.lastRefreshReport.warnings.map((warning) => ({
              kind: warning.kind,
              path: warning.path,
              message: warning.message,
            })),
          }
          : null,
      };
    },
    findSlotIdBySuffix(suffix) {
      const slots = collectValueSlots(controller.getState().skeleton);
      return slots.find((slot) => slot.slotId.endsWith(suffix))?.slotId ?? null;
    },
    getMappingSpecDocument() {
      return mappingSpecDocumentText(specEditor);
    },
    getBlocklyStateJson() {
      return JSON.stringify(getCanonicalBlocklyState());
    },
    loadBlocklyJson(filename, content) {
      controller.loadBlocklyDefinition(filename, content);
    },
    getBlockClientRect(blockId) {
      const block = workspace.getBlockById(blockId) as BlockSvg | null;
      if (!block) return null;
      const pathBox = blockOwnPathClientRect(block);
      if (pathBox) {
        return { x: pathBox.left, y: pathBox.top, width: pathBox.width, height: pathBox.height };
      }
      const root = typeof block.getSvgRoot === "function" ? block.getSvgRoot() : null;
      if (!root) return null;
      const full = root.getBoundingClientRect();
      const scale = (workspace as Blockly.WorkspaceSvg).scale ?? 1;
      const rect = blockOwnClientRect(full, blockOwnWorkspaceSize(block), scale);
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    },
    getFieldClientRect(blockId, fieldName) {
      const block = workspace.getBlockById(blockId);
      const field = block?.getField(fieldName) as { getSvgRoot?: () => SVGElement | null } | null;
      const root = field?.getSvgRoot?.();
      if (!root) return null;
      const box = root.getBoundingClientRect();
      if (!box.width && !box.height) return null;
      return { x: box.left, y: box.top, width: box.width, height: box.height };
    },
    clickBlock(blockId) {
      applyBlockSelection(blockId, "blockly");
    },
    scrollBlockIntoView(blockId) {
      const block = workspace.getBlockById(blockId) as BlockSvg | null;
      if (block) panToBlock(block);
    },
    listBlockInputs(blockId) {
      const block = workspace.getBlockById(blockId);
      return block ? block.inputList.map((input) => input.name) : [];
    },
    listBlockFields(blockId) {
      const block = workspace.getBlockById(blockId);
      if (!block) return [];
      return block.inputList.map((input) => ({
        input: input.name,
        fields: input.fieldRow.map((field) => String(field.name ?? "")),
      }));
    },
    getStatementInputMetrics(blockId, inputName) {
      const block = workspace.getBlockById(blockId);
      return statementInputMetricsOf(block, inputName);
    },
    getMutatorStackMetrics(blockId) {
      const block = workspace.getBlockById(blockId) as BlockSvg | null;
      if (!block) return null;
      const MutatorIconType = Blockly.icons?.MutatorIcon?.TYPE;
      const icon = MutatorIconType ? block.getIcon?.(MutatorIconType) : null;
      const mini = icon && typeof (icon as { getWorkspace?: () => Blockly.Workspace | null }).getWorkspace === "function"
        ? (icon as { getWorkspace: () => Blockly.Workspace | null }).getWorkspace()
        : null;
      if (!mini) return null;
      const container = (mini.getTopBlocks?.(false) ?? []).find((candidate) => candidate.getInput("STACK")) ??
        null;
      return statementInputMetricsOf(container, "STACK");
    },
    newBlock(type) {
      const block = workspace.newBlock(type) as BlockSvg;
      block.initSvg?.();
      block.render?.();
      return block.id;
    },
    canConnectStatement(parentId, inputName, childId) {
      const parent = workspace.getBlockById(parentId);
      const child = workspace.getBlockById(childId);
      const a = parent?.getInput(inputName)?.connection;
      const b = child?.previousConnection;
      if (!a || !b) return false;
      return Boolean(workspace.connectionChecker?.canConnect(a, b, false));
    },
    connectStatement(parentId, inputName, childId) {
      const parent = workspace.getBlockById(parentId);
      const child = workspace.getBlockById(childId);
      const a = parent?.getInput(inputName)?.connection;
      const b = child?.previousConnection;
      if (!a || !b) return false;
      try {
        a.connect(b);
        return a.isConnected();
      } catch {
        return false;
      }
    },
    connectValue(parentId, inputName, childId) {
      const parent = workspace.getBlockById(parentId);
      const child = workspace.getBlockById(childId);
      const a = parent?.getInput(inputName)?.connection;
      const b = child?.outputConnection;
      if (!a || !b) return false;
      try {
        a.connect(b);
        return a.isConnected();
      } catch {
        return false;
      }
    },
    openMutator(blockId) {
      const block = workspace.getBlockById(blockId);
      if (block) openBlockMutator(block);
    },
    setOptionalRmExtras(blockId, names) {
      const block = workspace.getBlockById(blockId);
      if (block) composeOptionalRmExtras(block, names);
    },
    setBlockField(blockId, field, value) {
      const block = workspace.getBlockById(blockId);
      if (!block?.getField(field)) return false;
      block.setFieldValue(value, field);
      return true;
    },
    undo() {
      void performUndo(false);
    },
    redo() {
      void performUndo(true);
    },
    undoCount() {
      return editorMode === "treemap"
        ? (treemapCanUndo() ? 1 : 0)
        : (workspace.getUndoStack?.()?.length ?? 0);
    },
    redoCount() {
      return editorMode === "treemap"
        ? (treemapCanRedo() ? 1 : 0)
        : (workspace.getRedoStack?.()?.length ?? 0);
    },
    undoEventTypes() {
      return (workspace.getUndoStack?.() ?? []).map((event) => String(event.type ?? ""));
    },
    getEditorMode() {
      return editorMode;
    },
    getMountedBlockCount() {
      return workspace?.getAllBlocks(false).length ?? 0;
    },
    getCanonicalBlockCount() {
      return canonicalDocIndex?.totalBlocks ?? workspace?.getAllBlocks(false).length ?? 0;
    },
    loadBlocklyState(state: unknown) {
      const doc = migrateForEachSourceState(state) as BlocklyWorkspaceJson;
      const s = controller.getState();
      const idx = indexDocument(doc, currentValidationErrorIds(s));
      controller.syncCanvasSnapshot(doc);
      const hasRoot = Boolean(idx.primaryRootId ?? idx.compositionId);
      if (shouldAutoOpenTreemap(idx.totalBlocks, hasRoot, s.viewState?.editorMode)) {
        runWithoutBlocklyEvents(() => {
          workspace.clear();
        });
        enterTreemapMode(structuredClone(doc), { preIndexed: idx, skipClone: true });
      } else {
        activeSliceHandle = null;
        editorMode = "full-blockly";
        canonicalBlocklyState = structuredClone(doc);
        canonicalDocIndex = idx;
        runWithoutBlocklyEvents(() => {
          workspace.clear();
          Blockly.serialization.workspaces.load(doc as Record<string, unknown>, workspace);
        });
        renderTreemapAndModeBar();
        refreshMappingSpecView(doc);
      }
      markCommitted();
      chatServiceInstance?.resetHistoryForProject();
      chatServiceInstance?.acceptLiveState();
      refreshUndoButtons();
    },
  };
  // Some test helpers look for `globalThis.intehrgratorTestApi` rather than
  // `globalThis.window.intehrgratorTestApi`. Expose via both seams.
  (globalThis as unknown as { intehrgratorTestApi: IntehrgratorTestApi }).intehrgratorTestApi = api;
  globalThis.window.intehrgratorTestApi = api;
}

function getAdvanceAfterMapSetting(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(ADVANCE_AFTER_MAP_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignore storage access errors in sandboxed iframes.
  }
  return !IS_TEST_MODE_URL;
}

function setAdvanceAfterMapSetting(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(ADVANCE_AFTER_MAP_KEY, String(enabled));
  } catch {
    // Ignore storage access errors.
  }
}

function recordRecentSourcePath(expr: string): void {
  const clean = expr.trim();
  if (!clean) return;
  recentSourcePaths = [clean, ...recentSourcePaths.filter((p) => p !== clean)].slice(0, 10);
}

function computeUsedSourcePaths(s: ReturnType<WorkbenchController["getState"]>): Set<string> {
  const out = new Set<string>();
  const exprs = s.model.slots.map((slot) => slot.expression).filter(Boolean);
  for (const raw of mappedSourcePathsFromExpressions(exprs)) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    out.add(cleaned);
    out.add(canonicalSyncPath(cleaned));
    if (cleaned.startsWith("$.")) {
      out.add(canonicalSyncPath(cleaned.slice(1)));
    }
  }
  for (const expr of exprs) {
    const trimmed = expr.trim();
    if (trimmed.startsWith("/") || trimmed.startsWith("$.")) {
      out.add(trimmed);
      out.add(canonicalSyncPath(trimmed));
    }
  }
  return out;
}

function computeErrorSlotIds(s: ReturnType<WorkbenchController["getState"]>): Set<string> {
  const out = new Set<string>();
  const activeVal = s.activeExample ? s.outputValidations[s.activeExample.id] : undefined;
  if (activeVal?.applicable && !activeVal.valid) {
    for (const msg of activeVal.messages) {
      const resolved = resolveValidationPathToSlotId(msg.path, s.skeleton, canonicalDocIndex);
      if (resolved) out.add(resolved);
    }
  }
  for (const issue of s.validationIssues) {
    const resolved = resolveValidationPathToSlotId(issue.slotId, s.skeleton, canonicalDocIndex);
    if (resolved) out.add(resolved);
  }
  return out;
}

function computeTargetStatusBySlot(
  s: ReturnType<WorkbenchController["getState"]>,
  errorSlotIds: ReadonlySet<string>,
): Map<string, TargetSlotStatus> {
  const out = new Map<string, TargetSlotStatus>();
  const modelBySlot = new Map(s.model.slots.map((m) => [m.slotId, m]));
  for (const slot of collectValueSlots(s.skeleton)) {
    const ms = modelBySlot.get(slot.slotId);
    const mapped = Boolean(ms?.expression?.trim());
    const unreviewed = Boolean(ms?.review && !ms.review.outcome);
    if (errorSlotIds.has(slot.slotId)) out.set(slot.slotId, "error");
    else if (unreviewed) out.set(slot.slotId, "ai-unreviewed");
    else if (mapped) out.set(slot.slotId, "mapped");
    else if (slot.mandatory) out.set(slot.slotId, "mandatory-missing");
  }
  return out;
}

function highlightSourceXrefForSlot(slotId: string | null): void {
  for (const prev of document.querySelectorAll(".tree-row--xref-highlight")) {
    prev.classList.remove("tree-row--xref-highlight");
  }
  if (!slotId) return;
  const s = controller.getState();
  const ms = s.model.slots.find((m) => m.slotId === slotId);
  if (!ms?.expression?.trim()) return;
  const paths = mappedSourcePathsFromExpressions([ms.expression]);
  if (!paths.length) return;
  const syncTargets = new Set(paths.map((p) => canonicalSyncPath(p)));
  for (const raw of paths) syncTargets.add(raw.trim());
  let scrolled = false;
  for (const row of document.querySelectorAll<HTMLElement>("#schema-tree .tree-row, #example-tree .tree-row")) {
    const dp = row.dataset.path ?? "";
    const sp = row.dataset.syncPath ?? "";
    if (syncTargets.has(dp) || syncTargets.has(sp)) {
      row.classList.add("tree-row--xref-highlight");
      if (!scrolled) {
        scrolled = true;
        row.scrollIntoView({ block: "nearest" });
      }
    }
  }
}

function activeSlotIdForInspector(): string | null {
  const s = controller.getState();
  if (s.listeningSlotId) {
    lastInspectedSlotId = s.listeningSlotId;
    return s.listeningSlotId;
  }
  if (lastInspectedSlotId && findSkeletonNodeIn(s.skeleton, lastInspectedSlotId)) {
    return lastInspectedSlotId;
  }
  if (selectedBlockId && editorMode !== "treemap") {
    const b = workspace?.getBlockById?.(selectedBlockId);
    const sid = (b ? owningValueSlotId(b) : null) ?? b?.getFieldValue?.("SLOT_ID");
    if (typeof sid === "string" && sid) {
      lastInspectedSlotId = sid;
      return sid;
    }
  }
  if (treemapSelectedBlockId && canonicalDocIndex) {
    const node = canonicalDocIndex.nodes.get(treemapSelectedBlockId);
    if (node?.slotId) {
      const valueMatch = collectValueSlots(s.skeleton).find(
        (vs) => vs.slotId === node.slotId || vs.slotId.startsWith(`${node.slotId}/value`),
      );
      const resolved = valueMatch?.slotId ?? node.slotId;
      lastInspectedSlotId = resolved;
      return resolved;
    }
  }
  return null;
}

function navigateToSlot(
  slotId: string,
  opts?: { arm?: boolean; armIfUnmapped?: boolean; openPopover?: boolean },
): void {
  const s = controller.getState();
  lastInspectedSlotId = slotId;
  const ms = s.model.slots.find((m) => m.slotId === slotId);
  const mapped = Boolean(ms?.expression?.trim());
  if (opts?.arm || (opts?.armIfUnmapped && !mapped)) {
    controller.armSlot(slotId);
  }
  highlightSourceXrefForSlot(slotId);
  const matchNode = (n: { slotId?: string }) =>
    n.slotId === slotId || Boolean(n.slotId && slotId.startsWith(`${n.slotId}/`));
  const matchBlock = (b: Blockly.Block) =>
    owningValueSlotId(b) === slotId || b.getFieldValue?.("SLOT_ID") === slotId;
  if (editorMode === "treemap" && canonicalDocIndex) {
    const node = [...canonicalDocIndex.nodes.values()].find(matchNode);
    if (node) {
      treemapSelectedBlockId = node.id;
      if (node.parentId && node.type === "element") {
        treemapZoomRootId = computeAdaptiveSliceTarget(
          canonicalDocIndex,
          node.id,
          SLICE_NODE_THRESHOLD,
        );
      }
      renderTreemapAndModeBar();
      if (opts?.openPopover && treemapPopover) {
        requestAnimationFrame(() => {
          const tile = document.querySelector<HTMLElement>(
            `#treemap-host .tm-tile[data-block-id="${CSS.escape(node.id)}"]`,
          );
          if (tile && canonicalDocIndex) {
            const cur = canonicalDocIndex.nodes.get(node.id);
            if (cur) {
              const skelNode = findSkeletonNodeIn(s.skeleton, slotId);
              treemapPopover?.open({
                id: cur.id,
                slotId,
                label: skelNode?.label || cur.label || slotId,
                rmType: cur.rmType || skelNode?.rmType || "ELEMENT",
                valueRmType: cur.valueRmType || skelNode?.rmType || "DV_TEXT",
                mandatory: Boolean(skelNode?.mandatory),
                status: mapped ? "mapped" : skelNode?.mandatory ? "mandatory-missing" : "unmapped",
                mappingSummary: ms?.expression ?? "",
              } as unknown as TreemapDatum, tile);
            }
          }
        });
      }
    }
  } else if (editorMode === "scoped-blockly" && canonicalDocIndex) {
    const onSlice = workspace.getAllBlocks(false).find(matchBlock);
    if (onSlice) {
      applyBlockSelection(onSlice.id, "spec");
    } else {
      const node = [...canonicalDocIndex.nodes.values()].find(matchNode);
      if (node) openNodeInScopedBlockly(node.id);
    }
  } else if (workspace) {
    const targetBlock = workspace.getAllBlocks(false).find(matchBlock);
    if (targetBlock) applyBlockSelection(targetBlock.id, "spec");
  }
  if (activeTextView === "inspector") slotInspector?.refresh();
  refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
}

function stepNavFilter(
  filter: SlotNavigationFilter,
  delta: 1 | -1 = 1,
  opts?: { fromSlotId?: string | null; openPopover?: boolean },
): boolean {
  const s = controller.getState();
  const items = collectNavigableSlots({
    skeleton: s.skeleton,
    model: s.model,
    filter,
    errorSlotIds: currentErrorSlotIds,
    hintSlotIds: currentHintSlotIds,
  });
  if (!items.length) return false;
  const anchor = opts?.fromSlotId ?? activeSlotIdForInspector();
  const next = stepNavigableSlot(items, anchor, delta);
  if (!next) return false;
  navigateToSlot(next.slotId, { armIfUnmapped: true, openPopover: opts?.openPopover });
  return true;
}

function stepToNextUnmappedAfterBind(
  fromSlotId: string,
  opts?: { openPopover?: boolean },
): void {
  const preferred: SlotNavigationFilter = mappingRunActive
    ? mappingRunScope
    : "unmapped-mandatory";
  const moved = stepNavFilter(preferred, 1, { fromSlotId, openPopover: opts?.openPopover });
  if (!moved && !mappingRunActive && preferred === "unmapped-mandatory") {
    stepNavFilter("unmapped-all", 1, { fromSlotId, openPopover: opts?.openPopover });
  }
  if (!moved && mappingRunActive) {
    const lbl = document.getElementById("mapping-run-label");
    if (lbl) lbl.textContent = uiChrome().mappingRunDone;
    controller.clearListening();
  }
}

function refreshProgressStripAndRunBar(
  s: ReturnType<WorkbenchController["getState"]>,
  hintCount: number,
): void {
  const strip = document.getElementById("mapping-progress-strip");
  const fill = document.getElementById("mapping-progress-fill");
  const chipMand = document.getElementById("chip-jump-mandatory");
  const chipHints = document.getElementById("chip-jump-hints");
  const chipErrs = document.getElementById("chip-jump-errors");
  const runBar = document.getElementById("mapping-run-bar");
  const runBtn = document.getElementById("btn-mapping-run");
  const chrome = uiChrome();

  if (strip) {
    const hasTemplate = s.skeleton.length > 0;
    strip.hidden = !hasTemplate;
    if (hasTemplate) {
      const allSlots = collectValueSlots(s.skeleton);
      const mandSlots = allSlots.filter((sl) => sl.mandatory);
      const denom = mandSlots.length > 0 ? mandSlots.length : allSlots.length;
      const done = (mandSlots.length > 0 ? mandSlots : allSlots).filter((sl) =>
        s.model.slots.some((m) => m.slotId === sl.slotId && m.expression.trim())
      ).length;
      const pct = denom > 0 ? Math.round((done / denom) * 100) : 0;
      if (fill) fill.style.width = `${pct}%`;
      if (chipMand) {
        chipMand.hidden = s.unmappedMandatory === 0;
        chipMand.textContent = formatMessage(chrome.progressMandatoryChip, { n: s.unmappedMandatory });
      }
      if (chipHints) {
        chipHints.hidden = hintCount === 0;
        chipHints.textContent = formatMessage(chrome.progressHintsChip, { n: hintCount });
      }
      const errCount = currentErrorSlotIds.size;
      if (chipErrs) {
        chipErrs.hidden = errCount === 0;
        chipErrs.textContent = formatMessage(chrome.progressErrorsChip, { n: errCount });
      }
      const chipReview = document.getElementById("chip-review-run");
      if (chipReview) {
        const rev = computeAiReviewSummary(s.model.slots);
        chipReview.hidden = rev.totalAiMapped === 0;
        chipReview.classList.toggle("active", reviewRunActive);
        chipReview.textContent = formatMessage(chrome.reviewChip, {
          done: rev.humanReviewed,
          total: rev.totalAiMapped,
        });
      }
    }
  }
  const qCountEl = document.getElementById("questions-count");
  if (qCountEl) qCountEl.textContent = String(countOpenQuestions(s.questions));
  const guessworkSel = document.getElementById("ai-guesswork-level") as HTMLSelectElement | null;
  if (guessworkSel && guessworkSel.value !== s.aiGuessworkLevel) {
    guessworkSel.value = s.aiGuessworkLevel;
  }
  if (activeTextView === "questions") questionsPanel?.refresh();

  if (runBtn) {
    runBtn.hidden = s.skeleton.length === 0;
    runBtn.textContent = mappingRunActive ? chrome.mappingRunStop : chrome.mappingRunStart;
  }

  if (runBar) {
    runBar.hidden = !mappingRunActive || s.skeleton.length === 0;
    if (!runBar.hidden) {
      const remaining = collectNavigableSlots({
        skeleton: s.skeleton,
        model: s.model,
        filter: mappingRunScope,
        errorSlotIds: currentErrorSlotIds,
        hintSlotIds: currentHintSlotIds,
      });
      const allScope = collectValueSlots(s.skeleton).filter((sl) =>
        mappingRunScope === "unmapped-mandatory" ? sl.mandatory : true
      );
      const done = Math.max(0, allScope.length - remaining.length);
      const countEl = document.getElementById("mapping-run-count");
      if (countEl) {
        countEl.textContent = formatMessage(chrome.mappingRunProgress, {
          done,
          total: allScope.length,
        });
      }
      const labelEl = document.getElementById("mapping-run-label");
      if (labelEl) {
        if (!remaining.length) {
          labelEl.textContent = chrome.mappingRunDone;
        } else {
          const cur = remaining.find((r) => r.slotId === s.listeningSlotId) ?? remaining[0]!;
          labelEl.textContent = formatMiddleEllipsis(cur.label, 34);
          labelEl.title = cur.slotId;
        }
      }
    }
  }
}

function buildCommandPaletteItems(): CommandPaletteItem[] {
  const s = controller.getState();
  const c = uiChrome();
  const items: CommandPaletteItem[] = [
    {
      id: "cmd-mapping-run",
      category: "command",
      label: mappingRunActive ? "Stop mapping run" : "Start mapping run",
      subtitle: "Step through unmapped slots in output order",
      searchText: "mapping run start stop step wizard",
      boost: 5,
      onExecute: () => {
        if (mappingRunActive) {
          mappingRunActive = false;
        } else {
          mappingRunActive = true;
          stepNavFilter(mappingRunScope, 1);
        }
        refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
      },
    },
    {
      id: "cmd-toggle-source-unused",
      category: "command",
      label: sourceUnusedOnly ? "Show all source fields" : "Filter source: Unused only",
      subtitle: "Hide already-mapped fields in Schema & Examples",
      searchText: "source unused filter coverage",
      onExecute: () => sourceUnusedOnlyBtn?.click(),
    },
    {
      id: "cmd-toggle-target-unmapped",
      category: "command",
      label: targetUnmappedOnly ? "Show all target slots" : "Filter target: Unmapped only",
      subtitle: "Focus on remaining target slots",
      searchText: "target unmapped filter coverage",
      onExecute: () => targetUnmappedOnlyBtn?.click(),
    },
    {
      id: "cmd-open-inspector",
      category: "command",
      label: "Open Slot Inspector",
      subtitle: "Candidates, live values, copy/paste, map siblings",
      searchText: "slot inspector candidates reuse",
      onExecute: () => showTextView("inspector"),
    },
    {
      id: "cmd-open-hints",
      category: "command",
      label: "Open Hints tab",
      searchText: "hints value set codes",
      onExecute: () => showTextView("hints"),
    },
    {
      id: "cmd-run-test",
      category: "command",
      label: "Run conversion test",
      searchText: "run test execute preview validate",
      onExecute: () => document.getElementById("btn-run-test")?.click(),
    },
    {
      id: "cmd-shortcuts",
      category: "command",
      label: "Show keyboard shortcuts",
      subtitle: "?",
      searchText: "keyboard shortcuts help keys",
      onExecute: () => (document.getElementById("dialog-shortcuts") as HTMLDialogElement | null)?.showModal(),
    },
  ];
  if (s.skeleton.length) {
    items.push({
      id: "cmd-mode-treemap",
      category: "command",
      label: "Switch to Treemap Overview",
      searchText: "treemap overview mode",
      onExecute: () => document.getElementById("btn-mode-treemap")?.click(),
    });
    items.push({
      id: "cmd-mode-full",
      category: "command",
      label: "Switch to Total Blockly",
      searchText: "blockly full total canvas mode",
      onExecute: () => document.getElementById("btn-mode-full")?.click(),
    });
  }

  for (const slot of collectValueSlots(s.skeleton)) {
    const status = currentTargetStatusBySlot.get(slot.slotId);
    const badge = status === "error"
      ? c.targetStatusError
      : status === "mandatory-missing"
      ? c.targetStatusMandatoryMissing
      : status === "ai-unreviewed"
      ? c.targetStatusAiUnreviewed
      : status === "mapped"
      ? c.targetStatusMapped
      : undefined;
    items.push({
      id: `tgt:${slot.slotId}`,
      category: "target",
      label: slot.label || slot.rmType || slot.slotId,
      subtitle: slot.slotId,
      badge,
      searchText: `${slot.slotId} ${slot.rmType}`,
      boost: status === "error" ? 12 : status === "mandatory-missing" ? 8 : 0,
      onExecute: () => navigateToSlot(slot.slotId, { armIfUnmapped: true }),
    });
  }

  const recentSet = new Set(recentSourcePaths);
  for (const sf of collectSourceFieldOptions()) {
    items.push({
      id: `src:${sf.path}`,
      category: "source",
      label: sf.label || sf.path,
      subtitle: sf.sampleValues?.length ? `${sf.path} (= ${sf.sampleValues[0]})` : sf.path,
      badge: recentSet.has(sf.path) ? "Recent" : sf.type,
      searchText: `${sf.path} ${sf.type ?? ""} ${(sf.parentLabels ?? []).join(" ")}`,
      boost: recentSet.has(sf.path) ? 10 : 0,
      onExecute: () => {
        const armed = controller.getState().listeningSlotId;
        if (armed) {
          bindSourcePathToSlot(armed, sf.path);
          return;
        }
        const row = Array.from(
          document.querySelectorAll<HTMLElement>("#schema-tree .tree-row, #example-tree .tree-row"),
        ).find((el) => el.dataset.path === sf.path || el.dataset.syncPath === canonicalSyncPath(sf.path));
        if (row) {
          row.classList.add("tree-row--xref-highlight");
          row.scrollIntoView({ block: "center" });
        }
      },
    });
  }

  return items;
}

function bindSourcePathToSlot(slotId: string, sourcePath: string): void {
  const s = controller.getState();
  const fmt = s.activeExample?.format ?? s.schemaFormat ?? "json";
  lastInspectedSlotId = slotId;
  recordRecentSourcePath(sourcePath);
  controller.mapNodeToSlot(slotId, sourcePath, fmt);
  if (activeTextView === "inspector") slotInspector?.refresh();
}

function openMapSiblingsDialog(slotId: string): void {
  const dialog = document.getElementById("dialog-map-siblings") as HTMLDialogElement | null;
  const listEl = document.getElementById("map-siblings-list");
  const descEl = document.getElementById("map-siblings-desc");
  const form = document.getElementById("map-siblings-form") as HTMLFormElement | null;
  const cancelBtn = document.getElementById("btn-map-siblings-cancel");
  if (!dialog || !listEl || !descEl || !form) return;

  const s = controller.getState();
  const parent = findParentSkeletonNode(s.skeleton, slotId);
  const sourceModel = s.model.slots.find((m) => m.slotId === slotId);
  if (!parent || !sourceModel?.expression) return;
  const basePaths = mappedSourcePathsFromExpressions([sourceModel.expression]);
  const sourceFields = collectSourceFieldOptions();
  const baseParent = basePaths[0]?.replace(/[./][^./]+$/, "") ?? "";
  const siblingFields = baseParent
    ? sourceFields.filter((sf) => sf.path.startsWith(baseParent) && sf.path !== basePaths[0])
    : sourceFields;

  const candidates: Array<{ slotId: string; label: string; rmType: string; sourcePath: string }> = [];
  for (const child of parent.children) {
    if (child.slotId === slotId || child.children.length > 0) continue;
    const already = s.model.slots.some((m) => m.slotId === child.slotId && m.expression.trim());
    if (already) continue;
    const ranked = scoreLexicalCandidates(
      { label: child.label || child.rmType, contextLabels: [parent.label], rmType: child.rmType, slotId: child.slotId },
      siblingFields,
      3,
    );
    if (ranked[0]) {
      candidates.push({
        slotId: child.slotId,
        label: child.label || child.slotId,
        rmType: child.rmType || "DV_TEXT",
        sourcePath: ranked[0].sourcePath,
      });
    }
  }

  listEl.replaceChildren();
  descEl.textContent = candidates.length
    ? `Suggested sibling bindings under ${parent.label || parent.rmType} (applied as a single undo step):`
    : `No unmapped sibling slots under ${parent.label || parent.rmType} matched sibling source fields.`;
  candidates.forEach((cand) => {
    const row = document.createElement("label");
    row.className = "map-siblings-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = true;
    cb.dataset.slotId = cand.slotId;
    cb.dataset.sourcePath = cand.sourcePath;
    cb.dataset.rmType = cand.rmType;
    row.append(cb, document.createTextNode(`${cand.label} ← ${cand.sourcePath}`));
    listEl.append(row);
  });

  if (cancelBtn) {
    cancelBtn.onclick = () => dialog.close();
  }
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const checked = Array.from(listEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked'));
    if (!checked.length) {
      dialog.close();
      return;
    }
    let nextDoc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
    const idx = indexDocument(nextDoc);
    let applied = 0;
    for (const cb of checked) {
      const sid = cb.dataset.slotId;
      const sp = cb.dataset.sourcePath;
      const rt = cb.dataset.rmType || "DV_TEXT";
      if (!sid || !sp) continue;
      const node = [...idx.nodes.values()].find((n) => n.slotId === sid);
      if (!node) continue;
      nextDoc = setSourceBinding(nextDoc, node.id, sp, node.valueRmType || rt);
      recordRecentSourcePath(sp);
      applied += 1;
    }
    if (applied > 0) {
      updateCanonicalStateAndSync(nextDoc, { summary: `Map ${applied} sibling slot(s)` });
    }
    dialog.close();
  };
  dialog.showModal();
}

function initWave2Ui(): void {
  // Advance after map toggle in Settings
  const advChk = document.getElementById("chk-settings-advance-after-map") as HTMLInputElement | null;
  if (advChk) {
    advChk.checked = getAdvanceAfterMapSetting();
    advChk.addEventListener("change", () => setAdvanceAfterMapSetting(advChk.checked));
  }

  // Source Unused Only & Target Unmapped Only toggles
  sourceUnusedOnlyBtn?.addEventListener("click", () => {
    sourceUnusedOnly = !sourceUnusedOnly;
    sourceUnusedOnlyBtn.setAttribute("aria-pressed", String(sourceUnusedOnly));
    lastSchemaTreeKey = "";
    lastInstanceTreeKey = "";
    render();
  });
  targetUnmappedOnlyBtn?.addEventListener("click", () => {
    targetUnmappedOnly = !targetUnmappedOnly;
    targetUnmappedOnlyBtn.setAttribute("aria-pressed", String(targetUnmappedOnly));
    lastTargetTreeKey = "";
    render();
  });

  // Mapping Run controls
  document.getElementById("btn-mapping-run")?.addEventListener("click", () => {
    mappingRunActive = !mappingRunActive;
    if (mappingRunActive) stepNavFilter(mappingRunScope, 1);
    refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
  });
  document.getElementById("btn-mapping-run-stop")?.addEventListener("click", () => {
    mappingRunActive = false;
    refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
  });
  document.getElementById("btn-mapping-run-skip")?.addEventListener("click", () => {
    stepNavFilter(mappingRunScope, 1);
  });
  document.getElementById("btn-mapping-run-prev")?.addEventListener("click", () => {
    stepNavFilter(mappingRunScope, -1);
  });
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-run-scope]")) {
    btn.addEventListener("click", () => {
      const sc = btn.dataset.runScope === "unmapped-all" ? "unmapped-all" : "unmapped-mandatory";
      mappingRunScope = sc;
      for (const b of document.querySelectorAll<HTMLButtonElement>("[data-run-scope]")) {
        const active = b.dataset.runScope === sc;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      }
      refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
    });
  }

  // Progress strip jump chips
  document.getElementById("chip-jump-mandatory")?.addEventListener("click", () => stepNavFilter("unmapped-mandatory", 1));
  document.getElementById("chip-jump-hints")?.addEventListener("click", () => stepNavFilter("hints", 1));
  document.getElementById("chip-jump-errors")?.addEventListener("click", () => stepNavFilter("errors", 1));

  // Shortcuts dialog
  const shortcutsDialog = document.getElementById("dialog-shortcuts") as HTMLDialogElement | null;
  document.getElementById("btn-open-shortcuts")?.addEventListener("click", () => shortcutsDialog?.showModal());
  shortcutsDialog?.addEventListener("click", (ev) => {
    if (ev.target === shortcutsDialog) shortcutsDialog.close();
  });

  // Command palette (Ctrl+K / Cmd+K)
  const paletteDialog = document.getElementById("dialog-command-palette") as HTMLDialogElement | null;
  if (paletteDialog) {
    commandPalette = createCommandPalette({
      dialog: paletteDialog,
      getItems: buildCommandPaletteItems,
      placeholder: uiChrome().commandPalettePlaceholder,
      emptyText: uiChrome().commandPaletteEmpty,
    });
  }
  document.getElementById("btn-open-command-palette")?.addEventListener("click", () => commandPalette?.open());

  // AI chat helper for Error -> Ask AI to fix & Slot Inspector
  openAiChatForSlotFn = (slotId, errorText) => {
    if (!aiChat) return;
    const s = controller.getState();
    const skel = findSkeletonNodeIn(s.skeleton, slotId);
    const label = skel?.label || slotId;
    const prompt = errorText
      ? `Fix validation error on "${label}" (${slotId}): ${errorText}\nSuggest the corrected mapping expression.`
      : `Help me map target slot "${label}" (${slotId}, ${skel?.rmType || "DV_TEXT"}).`;
    aiChat.prefill(prompt + "\n");
    aiChat.addChip({
      kind: "target",
      label,
      filename: s.templateFilename || undefined,
      slotId,
      path: slotId,
      rmType: skel?.rmType || "DV_TEXT",
    });
    aiChat.open?.();
  };

  // Mount Slot Inspector
  if (slotInspectorPanel) {
    slotInspector = mountSlotInspector(slotInspectorPanel, {
      getData: (): SlotInspectorData | null => {
        const slotId = activeSlotIdForInspector();
        if (!slotId) return null;
        const s = controller.getState();
        const skel = findSkeletonNodeIn(s.skeleton, slotId);
        if (!skel) return null;
        const trail = findSkeletonTrail(s.skeleton, slotId).map((n) => n.label || n.rmType).filter(Boolean);
        const ms = s.model.slots.find((m) => m.slotId === slotId);
        const fields = collectSourceFieldOptions();
        const fieldByPath = new Map(fields.map((f) => [f.path, f]));
        const ranked = scoreLexicalCandidates(
          { label: skel.label || skel.rmType, contextLabels: trail.slice(0, -1), rmType: skel.rmType, slotId },
          fields,
          8,
        ).map((c) => ({
          ...c,
          sampleValue: fieldByPath.get(c.sourcePath)?.sampleValues?.[0],
        }));
        const matchedSources = ms?.expression ? mappedSourcePathsFromExpressions([ms.expression]) : [];
        const liveValue = matchedSources[0] ? fieldByPath.get(matchedSources[0])?.sampleValues?.[0] : undefined;
        const valMsgs: string[] = [];
        const activeVal = s.activeExample ? s.outputValidations[s.activeExample.id] : undefined;
        if (activeVal?.applicable && !activeVal.valid) {
          for (const msg of activeVal.messages) {
            if (resolveValidationPathToSlotId(msg.path, s.skeleton, canonicalDocIndex) === slotId) {
              valMsgs.push(msg.message);
            }
          }
        }
        const hint = currentActiveHintsCache.find((h) => !h.dismissed && h.slotId === slotId);
        const parent = findParentSkeletonNode(s.skeleton, slotId);
        return {
          slotId,
          label: skel.label || skel.rmType || slotId,
          breadcrumb: trail.join(" › ") || slotId,
          rmType: skel.rmType || "DV_TEXT",
          mandatory: Boolean(skel.mandatory),
          expression: ms?.expression ?? "",
          ...(liveValue !== undefined ? { liveValue } : {}),
          candidates: ranked,
          recentSources: recentSourcePaths.slice(0, 6).map((p) => ({
            path: p,
            sampleValue: fieldByPath.get(p)?.sampleValues?.[0],
          })),
          hintSummary: hint ? `${hint.label} (${hint.codes.length} values)` : undefined,
          validationMessages: valMsgs,
          hasCopiedMapping: Boolean(copiedSlotMapping),
          canMapSiblings: Boolean(ms?.expression && parent && parent.children.length > 1),
          ...(ms?.review ? { aiReview: ms.review } : {}),
        };
      },
      onBindSource: (slotId, sourcePath) => bindSourcePathToSlot(slotId, sourcePath),
      onArmSlot: (slotId) => controller.armSlot(slotId),
      onOpenHints: (slotId) => {
        hintsPanel?.select(slotId);
        showTextView("hints");
      },
      onCopyMapping: (slotId) => {
        const s = controller.getState();
        const ms = s.model.slots.find((m) => m.slotId === slotId);
        if (!ms?.expression) return;
        const skel = findSkeletonNodeIn(s.skeleton, slotId);
        copiedSlotMapping = {
          expression: ms.expression,
          sourcePath: mappedSourcePathsFromExpressions([ms.expression])[0],
          rmType: skel?.rmType || "DV_TEXT",
        };
        slotInspector?.refresh();
      },
      onPasteMapping: (slotId) => {
        if (!copiedSlotMapping?.sourcePath) return;
        bindSourcePathToSlot(slotId, copiedSlotMapping.sourcePath);
      },
      onMapSiblings: (slotId) => openMapSiblingsDialog(slotId),
      onAcceptAi: (slotId) => {
        const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
        const node = [...indexDocument(doc).nodes.values()].find((n) => n.slotId === slotId);
        if (!node) return;
        updateCanonicalStateAndSync(acceptAiSuggestion(doc, node.id), { summary: `Accept AI on ${slotId}` });
        slotInspector?.refresh();
      },
      onRejectAi: (slotId) => {
        const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
        const node = [...indexDocument(doc).nodes.values()].find((n) => n.slotId === slotId);
        if (!node) return;
        updateCanonicalStateAndSync(rejectAiSuggestion(doc, node.id), { summary: `Reject AI on ${slotId}` });
        slotInspector?.refresh();
      },
      onAskAi: (slotId) => openAiChatForSlotFn?.(slotId),
    });
  }

  // Wave 3: Questions (? N) panel
  if (questionsPanelEl) {
    questionsPanel = mountQuestionsPanel(questionsPanelEl, {
      getQuestions: () => controller.getQuestions(),
      onAnswer: (id, answer, opts) => {
        controller.answerQuestion(id, answer, opts);
        refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
      },
      onJumpToSlot: (slotId) => navigateToSlot(slotId, { armIfUnmapped: true }),
    });
  }

  // Wave 3: AI guesswork level selector (default: autonomous)
  const guessworkSel = document.getElementById("ai-guesswork-level") as HTMLSelectElement | null;
  if (guessworkSel) {
    guessworkSel.value = controller.getAiGuessworkLevel();
    guessworkSel.addEventListener("change", () => {
      controller.setAiGuessworkLevel(normalizeAiGuessworkLevel(guessworkSel.value));
    });
  }

  // Wave 3: Review run chip (failing -> mandatory -> lowest confidence)
  const stepReviewRun = (delta: 1 | -1 = 1) => {
    const s = controller.getState();
    const queue = collectNavigableSlots({
      skeleton: s.skeleton,
      model: s.model,
      filter: "ai-unreviewed",
      order: "confidence-asc",
      failingSlotIds: currentErrorSlotIds,
      errorSlotIds: currentErrorSlotIds,
      hintSlotIds: currentHintSlotIds,
    });
    if (!queue.length) {
      reviewRunActive = false;
      controller.setStatusMessage(uiChrome().reviewRunDone);
      refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
      return;
    }
    const next = stepNavigableSlot(queue, activeSlotIdForInspector(), delta);
    if (next) navigateToSlot(next.slotId);
  };
  document.getElementById("chip-review-run")?.addEventListener("click", () => {
    reviewRunActive = !reviewRunActive;
    if (reviewRunActive) stepReviewRun(1);
    refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
  });

  // Global Wave 2 / Wave 3 keyboard shortcuts
  document.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      if (commandPalette?.isOpen()) commandPalette.close();
      else commandPalette?.open();
      return;
    }
    const target = ev.target as HTMLElement | null;
    const isEditing = Boolean(
      target && (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable ||
        target.closest(".cm-editor") ||
        target.closest("dialog[open]")
      ),
    );
    if (isEditing || ev.ctrlKey || ev.metaKey || ev.altKey) return;

    if (reviewRunActive && (ev.key === "a" || ev.key === "A" || ev.key === "r" || ev.key === "R")) {
      const slotId = activeSlotIdForInspector();
      if (slotId) {
        ev.preventDefault();
        const doc = getCanonicalBlocklyState() as BlocklyWorkspaceJson;
        let bestNode: { id: string; slotId?: string } | undefined;
        for (const n of indexDocument(doc).nodes.values()) {
          if (n.slotId === slotId || Boolean(n.slotId && slotId.startsWith(`${n.slotId}/`))) {
            if (!bestNode || (n.slotId?.length ?? 0) > (bestNode.slotId?.length ?? 0)) {
              bestNode = n;
            }
          }
        }
        if (bestNode) {
          const isAccept = ev.key === "a" || ev.key === "A";
          const nextDoc = isAccept
            ? acceptAiSuggestion(doc, bestNode.id)
            : rejectAiSuggestion(doc, bestNode.id);
          if (isAccept) controller.markSlotReviewedByHuman(slotId);
          updateCanonicalStateAndSync(nextDoc, {
            summary: `${isAccept ? "Accept" : "Reject"} AI on ${slotId}`,
          });
          if (editorMode === "full-blockly" && workspace) {
            runWithoutBlocklyEvents(() => {
              workspace.clear();
              Blockly.serialization.workspaces.load(
                nextDoc as Record<string, unknown>,
                workspace,
              );
              refreshAiReviewMarkers(workspace);
            });
          }
          stepReviewRun(1);
          refreshProgressStripAndRunBar(
            controller.getState(),
            countActiveHints(currentActiveHintsCache),
          );
        }
        return;
      }
    }

    if (ev.key === "?") {
      ev.preventDefault();
      shortcutsDialog?.showModal();
    } else if (ev.key === "n" || ev.key === "N") {
      ev.preventDefault();
      const s = controller.getState();
      const filter: SlotNavigationFilter = s.unmappedMandatory > 0 ? "unmapped-mandatory" : "unmapped-all";
      stepNavFilter(filter, ev.shiftKey ? -1 : 1);
    } else if (ev.key === "e" || ev.key === "E") {
      ev.preventDefault();
      stepNavFilter("errors", ev.shiftKey ? -1 : 1);
    } else if (ev.key === "h" || ev.key === "H") {
      ev.preventDefault();
      stepNavFilter("hints", 1);
    } else if (ev.key === "Tab" && mappingRunActive && !treemapPopover?.isOpen()) {
      ev.preventDefault();
      stepNavFilter(mappingRunScope, ev.shiftKey ? -1 : 1);
    } else if (ev.key === "Escape" && (mappingRunActive || reviewRunActive) && !controller.getState().listeningSlotId && !treemapPopover?.isOpen()) {
      mappingRunActive = false;
      reviewRunActive = false;
      refreshProgressStripAndRunBar(controller.getState(), countActiveHints(currentActiveHintsCache));
    }
  });
}

const ONBOARDING_DISMISSED_KEY = "intehrgrator.onboardingDismissed.v1";
const SHOW_ONBOARDING_URL = new URLSearchParams(location.search).get("showOnboarding") === "1";
let currentLoadedExampleSet: ExampleSet | null = null;
let currentExampleCatalog: ExampleSetCatalog | null = null;

function isOnboardingDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(ONBOARDING_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function updateOnboardingCardVisibility(): void {
  const card = document.getElementById("onboarding-welcome-card");
  if (!card) return;
  const suppressedByTest = IS_TEST_MODE_URL && !SHOW_ONBOARDING_URL;
  const hasContent = controller.hasWorkspaceContent();
  card.hidden = suppressedByTest || isOnboardingDismissed() || hasContent;
}

function updateCompareAnswerButton(): void {
  const btn = document.getElementById("btn-compare-answer");
  if (!btn) return;
  const answerId = currentLoadedExampleSet?.answerSetId;
  const hasAnswer = Boolean(answerId && currentExampleCatalog?.sets.some((s) => s.id === answerId));
  btn.hidden = !hasAnswer;
}

async function openAnswerCompareDialog(): Promise<void> {
  const answerId = currentLoadedExampleSet?.answerSetId;
  const answerSet = answerId ? currentExampleCatalog?.sets.find((s) => s.id === answerId) : undefined;
  const dialog = document.getElementById("dialog-answer-compare") as HTMLDialogElement | null;
  const summaryEl = document.getElementById("answer-compare-summary");
  const listEl = document.getElementById("answer-compare-list");
  if (!answerSet?.mapping || !dialog || !summaryEl || !listEl) return;
  try {
    const file = await host.fetchTextUrl(answerSet.mapping);
    const refDoc = JSON.parse(file.text) as BlocklyWorkspaceJson;
    const s = controller.getState();
    const refDerived = extractModelFromBlocklyJson(refDoc, s.skeleton);
    const diff = diffSlotsAgainstReference(s.model.slots, refDerived.slots);
    summaryEl.textContent = formatMessage(uiChrome().answerCompareSummary, {
      matched: diff.matched,
      diff: diff.different,
      missing: diff.missing,
    });
    listEl.replaceChildren();
    for (const row of diff.rows) {
      const el = document.createElement("div");
      el.className = "answer-compare-row";
      const badge = document.createElement("span");
      badge.className = `answer-compare-badge answer-compare-badge--${row.kind}`;
      badge.textContent = row.kind === "matched" ? "✓" : row.kind === "different" ? "≠" : "○";
      const body = document.createElement("div");
      const label = document.createElement("div");
      label.textContent = row.slotId.split("/").slice(-2).join(" / ");
      label.title = row.slotId;
      body.append(label);
      const expr = document.createElement("div");
      expr.className = "answer-compare-expr";
      expr.textContent = row.kind === "matched"
        ? row.yours
        : row.kind === "different"
        ? `yours: ${row.yours} | ref: ${row.reference}`
        : `ref: ${row.reference}`;
      body.append(expr);
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "example-validation-action-btn";
      goBtn.textContent = "→";
      goBtn.title = row.slotId;
      goBtn.addEventListener("click", () => {
        dialog.close();
        navigateToSlot(row.slotId, { armIfUnmapped: true });
      });
      el.append(badge, body, goBtn);
      listEl.append(el);
    }
    dialog.showModal();
  } catch (err) {
    controller.setStatusMessage(
      `Compare with answer failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function initWave4Ui(): void {
  document.getElementById("btn-onboarding-example")?.addEventListener("click", () => {
    (document.getElementById("btn-example-sets") as HTMLButtonElement | null)?.click();
  });
  document.getElementById("btn-onboarding-load-own")?.addEventListener("click", () => {
    (document.getElementById("btn-load-schema") as HTMLButtonElement | null)?.click();
  });
  document.getElementById("btn-onboarding-dismiss")?.addEventListener("click", () => {
    try {
      globalThis.localStorage?.setItem(ONBOARDING_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage access errors.
    }
    updateOnboardingCardVisibility();
  });
  const compareDialog = document.getElementById("dialog-answer-compare") as HTMLDialogElement | null;
  if (compareDialog) installDialogLightDismissFallback(compareDialog);
  document.getElementById("btn-compare-answer")?.addEventListener("click", () => {
    void openAnswerCompareDialog();
  });
  controller.subscribe(() => {
    updateOnboardingCardVisibility();
    updateCompareAnswerButton();
  });
  updateOnboardingCardVisibility();
  updateCompareAnswerButton();
}

const UI_SIZE_KEY = "intehrgrator.uiSize";
const SPEC_BESIDE_KEY = "intehrgrator.specBesideCanvas";
const STACKED_SHEET_URL = new URLSearchParams(location.search).get("stackedSheet") === "1";

function collectSourceLeafItems(
  nodes: ReadonlyArray<{ name?: string; label?: string; path: string; children?: ReadonlyArray<unknown> }>,
  out: Array<{ label: string; path: string }> = [],
): Array<{ label: string; path: string }> {
  for (const n of nodes) {
    if (!n.children?.length && n.path) {
      out.push({ label: n.name || n.label || n.path, path: n.path });
    } else if (n.children?.length) {
      collectSourceLeafItems(
        n.children as ReadonlyArray<{ name?: string; label?: string; path: string; children?: ReadonlyArray<unknown> }>,
        out,
      );
    }
  }
  return out;
}

function initWave5Ui(): void {
  const outputTabs = document.getElementById("output-tabs") as
    | (HTMLElement & { show?: (name: string) => void; activeTab?: string })
    | null;
  const testPanel = outputTabs?.querySelector('sl-tab-panel[name="test"]') as HTMLElement | null;
  const mappingBottom = document.querySelector(".mapping-bottom") as HTMLElement | null;
  const sectionsContainer = document.querySelector(
    '.mapping-pane [data-split-storage="layout-mapping-sections-v2"]',
  ) as HTMLElement | null;
  const foldBtn = document.getElementById("btn-fold-bottom-pane") as HTMLButtonElement | null;
  const pinBtn = document.getElementById("btn-pin-bottom-pane") as HTMLButtonElement | null;
  const uiSizeSelect = document.getElementById("select-ui-size") as HTMLSelectElement | null;
  const specBesideCb = document.getElementById("chk-settings-spec-beside") as HTMLInputElement | null;
  const sheetEl = document.getElementById("stacked-source-sheet") as HTMLElement | null;
  const sheetFilter = document.getElementById("stacked-source-filter") as HTMLInputElement | null;
  const sheetList = document.getElementById("stacked-source-sheet-list") as HTMLElement | null;

  let lastWideTopTab: "target-schema" | "script" = "target-schema";
  let bottomPinned = false;
  let bottomFolded = shouldAutoFoldLowerPane(
    globalThis.innerWidth ?? 1280,
    globalThis.innerHeight ?? 800,
    IS_TEST_MODE_URL,
  );
  let lastArmedForSheet: string | null = null;

  const applyBottomFold = (folded: boolean) => {
    bottomFolded = folded;
    mappingBottom?.classList.toggle("mapping-bottom--folded", folded);
    sectionsContainer?.classList.toggle("mapping-pane-sections--bottom-folded", folded);
    if (foldBtn) {
      foldBtn.setAttribute("aria-expanded", String(!folded));
      foldBtn.textContent = folded ? "▴" : "▾";
    }
    if (workspace) {
      requestAnimationFrame(() => Blockly.svgResize(workspace));
    }
  };
  applyBottomFold(bottomFolded);

  foldBtn?.addEventListener("click", () => applyBottomFold(!bottomFolded));
  pinBtn?.addEventListener("click", () => {
    bottomPinned = !bottomPinned;
    pinBtn.setAttribute("aria-pressed", String(bottomPinned));
    if (bottomPinned && bottomFolded) applyBottomFold(false);
  });

  for (
    const tabId of [
      "tab-mapping-json",
      "tab-sheets",
      "tab-hints",
      "tab-slot-inspector",
      "tab-questions",
    ]
  ) {
    document.getElementById(tabId)?.addEventListener("click", () => {
      if (bottomFolded) applyBottomFold(false);
    });
  }

  // UI size density setting
  const applyUiSize = (raw: string) => {
    const size = normalizeUiSize(raw);
    document.documentElement.dataset.uiSize = size;
    if (uiSizeSelect && uiSizeSelect.value !== size) uiSizeSelect.value = size;
    try {
      globalThis.localStorage?.setItem(UI_SIZE_KEY, size);
    } catch {
      // ignore storage errors
    }
  };
  try {
    applyUiSize(globalThis.localStorage?.getItem(UI_SIZE_KEY) ?? "normal");
  } catch {
    applyUiSize("normal");
  }
  uiSizeSelect?.addEventListener("change", () => applyUiSize(uiSizeSelect.value));

  // Mapping Spec beside canvas toggle
  const applySpecBeside = (enabled: boolean) => {
    if (enabled) document.body.dataset.specBesideCanvas = "1";
    else delete document.body.dataset.specBesideCanvas;
    if (specBesideCb) specBesideCb.checked = enabled;
    try {
      globalThis.localStorage?.setItem(SPEC_BESIDE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    globalThis.dispatchEvent(new Event("resize"));
    if (workspace) {
      requestAnimationFrame(() => Blockly.svgResize(workspace));
    }
  };
  try {
    applySpecBeside(globalThis.localStorage?.getItem(SPEC_BESIDE_KEY) === "1");
  } catch {
    applySpecBeside(false);
  }
  specBesideCb?.addEventListener("change", () => applySpecBeside(specBesideCb.checked));

  // Screen-class sync (wide >= 1800 must-have: Test Run simultaneously visible below Target/Script)
  const syncScreenClassLayout = () => {
    const sc: ScreenClass = classifyScreenWidth(globalThis.innerWidth ?? 1280);
    document.body.dataset.screenClass = sc;
    if (testPanel) {
      if (sc === "wide") {
        testPanel.setAttribute("aria-hidden", "false");
        const activePanel = outputTabs?.querySelector("sl-tab-panel[active]")?.getAttribute("name");
        if (activePanel === "test") outputTabs?.show?.(lastWideTopTab);
      } else {
        testPanel.setAttribute("aria-hidden", testPanel.hasAttribute("active") ? "false" : "true");
      }
    }
  };

  outputTabs?.addEventListener("sl-tab-show", (ev) => {
    const name = (ev as CustomEvent<{ name?: string }>).detail?.name;
    if (name === "target-schema" || name === "script") {
      lastWideTopTab = name;
    } else if (name === "test" && document.body.dataset.screenClass === "wide") {
      outputTabs.show?.(lastWideTopTab);
    }
  });

  syncScreenClassLayout();
  globalThis.addEventListener("resize", syncScreenClassLayout);

  // Stacked (<= 1100 px) armed-slot Source quick-picker bottom sheet
  const renderSheetItems = () => {
    if (!sheetList) return;
    const s = controller.getState();
    const q = (sheetFilter?.value ?? "").trim().toLowerCase();
    const rootNodes = s.schemaTree ? [s.schemaTree] : [];
    const leaves = collectSourceLeafItems(rootNodes).filter((item) =>
      !q || item.label.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
    );
    sheetList.replaceChildren();
    for (const item of leaves.slice(0, 100)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "stacked-source-sheet-item";
      btn.dataset.sourcePath = item.path;
      btn.textContent = `${item.label} — ${item.path}`;
      btn.addEventListener("click", () => {
        const cur = controller.getState();
        const slotId = cur.listeningSlotId;
        if (slotId && cur.schemaFormat) {
          controller.mapNodeToSlot(slotId, item.path, cur.schemaFormat);
        }
        if (sheetEl) sheetEl.hidden = true;
      });
      sheetList.append(btn);
    }
  };

  const openStackedSheet = () => {
    if (!sheetEl) return;
    renderSheetItems();
    sheetEl.hidden = false;
    sheetFilter?.focus();
  };

  document.getElementById("btn-stacked-pick-source")?.addEventListener("click", openStackedSheet);
  document.getElementById("btn-stacked-sheet-close")?.addEventListener("click", () => {
    if (sheetEl) sheetEl.hidden = true;
  });
  sheetFilter?.addEventListener("input", renderSheetItems);

  controller.subscribe(() => {
    const armed = controller.getState().listeningSlotId ?? null;
    if (armed !== lastArmedForSheet) {
      lastArmedForSheet = armed;
      const sc = classifyScreenWidth(globalThis.innerWidth ?? 1280);
      if (armed && sc === "stacked" && (!IS_TEST_MODE_URL || STACKED_SHEET_URL)) {
        openStackedSheet();
      } else if (!armed && sheetEl) {
        sheetEl.hidden = true;
      }
    }
  });
}

const DEFAULT_EDITOR_VIEW_KEY = "intehrgrator.defaultEditorView";
type DefaultEditorViewPref = "treemap" | "auto" | "full-blockly";

function normalizeDefaultEditorViewPref(raw: string | null | undefined): DefaultEditorViewPref | null {
  if (raw === "treemap" || raw === "auto" || raw === "full-blockly") return raw;
  return null;
}

function getDefaultEditorViewPref(): DefaultEditorViewPref {
  try {
    const fromUrl = normalizeDefaultEditorViewPref(
      new URLSearchParams(location.search).get("defaultEditorView"),
    );
    if (fromUrl) return fromUrl;
    const saved = normalizeDefaultEditorViewPref(
      globalThis.localStorage?.getItem(DEFAULT_EDITOR_VIEW_KEY),
    );
    if (saved) return saved;
  } catch {
    // ignore storage / URL errors
  }
  return IS_TEST_MODE_URL ? "auto" : "treemap";
}

function shouldAutoOpenTreemap(
  totalBlocks: number,
  hasRoot: boolean,
  savedUiMode?: "treemap" | "scoped-blockly" | "full-blockly",
): boolean {
  if (!hasRoot) return false;
  if (savedUiMode === "treemap") return true;
  if (savedUiMode === "full-blockly") return false;
  const pref = getDefaultEditorViewPref();
  if (pref === "treemap") return true;
  if (pref === "full-blockly") return false;
  return totalBlocks > TREEMAP_AUTO_THRESHOLD;
}

function initWave6Ui(): void {
  const select = document.getElementById("select-default-editor-view") as HTMLSelectElement | null;
  if (!select) return;
  select.value = getDefaultEditorViewPref();
  select.addEventListener("change", () => {
    const next = normalizeDefaultEditorViewPref(select.value) ?? "treemap";
    try {
      globalThis.localStorage?.setItem(DEFAULT_EDITOR_VIEW_KEY, next);
    } catch {
      // ignore storage errors
    }
  });
}

async function main(): Promise<void> {
  // NOTE: `testMode` is intentionally *not* used for gating here.
  // The web app bundle is tree-shaken by esbuild in a way that can cause
  // the `?testMode=1` branch to be dropped, which breaks Playwright tests.
  // Installing this lightweight seam unconditionally keeps the E2E harness stable.
  installWorkbenchTestApi();
  registerServiceWorker();
  installRecommendedVersionPopup();
  const wasmReady = ensureGoTemplateWasm().catch((err) => {
    console.warn("Go template WASM not loaded:", err);
  });
  await bootBlockly();
  initWave2Ui();
  initWave4Ui();
  initWave5Ui();
  initWave6Ui();
  if (host instanceof VsCodeWebviewHostAdapter) connectFileProjectEditor(controller, host);
  await wasmReady;
  render();
  startHistory();
  historyPanel = installHistoryPanel({
    panel: requireEl("history-panel"),
    load: loadHistoryRows,
    // One undo history in VS Code file projects: VS Code's. Other hosts keep Undo to here / Revert.
    ...(controller.usesHostSaveState() ? {} : { undoTo: historyUndoTo, revert: historyRevert }),
  });
  const historyButton = document.getElementById("btn-history");
  historyButton?.addEventListener("click", () => {
    historyPanel?.toggle();
    historyButton.setAttribute("aria-expanded", String(historyPanel?.isOpen() ?? false));
  });
  workbenchReadyResolve();
}

void main();
