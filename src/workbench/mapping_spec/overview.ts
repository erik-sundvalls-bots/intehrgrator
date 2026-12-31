import type { BlocklyJsonDocument } from "./project.ts";

export interface SpecWarningMarker {
  blockId: string;
  from: number;
  message: string;
}

export interface SpecOverviewTickGroup {
  topPx: number;
  count: number;
  markers: SpecWarningMarker[];
}

/** Merge overview ticks whose top positions are within `minGapPx` so stacked warnings stay clickable. */
export function groupSpecOverviewTicks(
  items: ReadonlyArray<{ marker: SpecWarningMarker; topPx: number }>,
  minGapPx = 10,
): SpecOverviewTickGroup[] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.topPx - b.topPx);
  const groups: SpecOverviewTickGroup[] = [];
  for (const item of sorted) {
    const prev = groups[groups.length - 1];
    if (prev && item.topPx - prev.topPx < minGapPx) {
      prev.count += 1;
      prev.markers.push(item.marker);
    } else {
      groups.push({ topPx: item.topPx, count: 1, markers: [item.marker] });
    }
  }
  return groups;
}

/** Tick top (px) on the overview track from document layout coordinates. */
export function specOverviewTickTopPx(
  lineTop: number,
  lineHeight: number,
  scrollHeight: number,
  trackHeight: number,
  tickHeight = 6,
): number {
  if (scrollHeight <= 0 || trackHeight <= 0) return 0;
  const center = ((lineTop + lineHeight / 2) / scrollHeight) * trackHeight;
  return Math.max(0, Math.min(trackHeight - tickHeight, center - tickHeight / 2));
}

/** Warning markers for the Mapping Spec right-hand overview ruler. */
export function specWarningMarkers(
  doc: BlocklyJsonDocument,
  warnings: Record<string, string>,
): SpecWarningMarker[] {
  const out: SpecWarningMarker[] = [];
  for (const widget of doc.widgets) {
    if (widget.line.kind === "header") continue;
    const ids = [widget.line.blockId, ...(widget.line.aliasIds ?? [])].filter(
      (id): id is string => Boolean(id),
    );
    for (const id of ids) {
      const message = warnings[id];
      if (!message) continue;
      out.push({ blockId: widget.line.blockId ?? id, from: widget.from, message });
      break;
    }
  }
  return out;
}
