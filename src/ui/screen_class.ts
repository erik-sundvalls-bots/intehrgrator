/**
 * Responsive screen-class helper for intEHRgrator (Wave 5, Q2 & Q4).
 *
 * - `wide` (`>= 1800 CSS px`): large desktop monitors — Test Run visible beside/below Target & Script.
 * - `laptop` (`1101–1799 CSS px`): includes Karolinska standard `1920×1200 @ 125%` (`1536×960 CSS px`).
 * - `stacked` (`<= 1100 CSS px`): narrow / iPad portrait stacked panes.
 */
export type ScreenClass = "wide" | "laptop" | "stacked";
export type UiSize = "compact" | "normal" | "large";

export const WIDE_MIN_WIDTH_PX = 1800;
export const STACKED_MAX_WIDTH_PX = 1100;
export const CRAMPED_LAPTOP_MAX_HEIGHT_PX = 760;

export function classifyScreenWidth(width: number): ScreenClass {
  if (!Number.isFinite(width) || width <= 0) return "laptop";
  if (width >= WIDE_MIN_WIDTH_PX) return "wide";
  if (width <= STACKED_MAX_WIDTH_PX) return "stacked";
  return "laptop";
}

/**
 * Only auto-fold the lower Mapping Editors pane on vertically cramped laptops
 * (`height <= 760`) outside `?testMode=1`. Normal Karolinska laptops (`1536×960`)
 * keep the lower pane open by default while still offering Fold / Pin.
 */
export function shouldAutoFoldLowerPane(
  width: number,
  height: number,
  isTestMode: boolean,
): boolean {
  if (isTestMode) return false;
  return classifyScreenWidth(width) === "laptop" && height <= CRAMPED_LAPTOP_MAX_HEIGHT_PX;
}

export function screenClassStorageKey(baseKey: string, screenClass: ScreenClass): string {
  return `${baseKey}:${screenClass}`;
}

export function normalizeUiSize(value: unknown): UiSize {
  if (value === "compact" || value === "large" || value === "normal") return value;
  return "normal";
}
