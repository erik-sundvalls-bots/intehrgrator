export {
  buildBreadcrumbTrail,
  buildTreemapHierarchy,
  CASCADE_OFFSET,
  collectTreemapSearchHits,
  computeCascadedTreemapLayout,
  computeTreeDepth,
  computeTreemapLayout,
  filterTreemapTree,
  isControlFlowRmType,
  isGenericContainerLabel,
  isOpenEhrRmType,
  treemapTileDisplayLabel,
  type BuildTreemapOptions,
  type CascadedLayoutOptions,
  type CascadedLayoutResult,
  type ComputedTreemapTile,
  type TreemapDatum,
  type TreemapFilterOptions,
  type TreemapOuterLayout,
  type TreemapSearchHit,
  type TreemapSearchSort,
  type TreemapStatusFilter,
} from "./hierarchy.ts";
export {
  createTreemapRenderer,
  formatHoverStatus,
  type AiBulkTriageMeta,
  type TreemapRenderer,
  type TreemapRendererCallbacks,
  type TreemapRenderState,
} from "./renderer.ts";
export {
  createTreemapContextMenu,
  type TreemapContextMenuController,
  type TreemapContextMenuItem,
} from "./context_menu.ts";
export {
  createTreemapInlinePopover,
  type InlinePopoverCallbacks,
  type InlinePopoverController,
  type InlinePopoverLabels,
  type SourceFieldOption,
} from "./inline_popover.ts";
export {
  scoreLexicalCandidates,
  type CandidateSuggestion,
  type LexicalMatchQuery,
} from "./lexical_match.ts";
