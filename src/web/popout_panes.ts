/**
 * Pop-out secondary window manager for dual-monitor workflows.
 *
 * Opens Conversion Test Run or Mapping Spec in a clean popup window synchronized
 * via BroadcastChannel (plus direct DOM fallback when the popup handle is live).
 */

export type PopoutPaneKind = "test-run" | "mapping-spec";

export interface PopoutPanePayload {
  kind: PopoutPaneKind;
  title: string;
  content: string;
  subtitle?: string;
}

const CHANNEL_NAME = "intehrgrator-popout";
const popoutWindows = new Map<PopoutPaneKind, Window>();
let channel: BroadcastChannel | null = null;

function ensureChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function writePayloadToPopup(win: Window, payload: PopoutPanePayload): void {
  try {
    const doc = win.document;
    const titleEl = doc.getElementById("popout-title");
    const subEl = doc.getElementById("popout-subtitle");
    const preEl = doc.getElementById("popout-content");
    if (titleEl && subEl && preEl) {
      doc.title = `${payload.title} — intEHRgrator`;
      titleEl.textContent = payload.title;
      subEl.textContent = payload.subtitle ?? "";
      preEl.textContent = payload.content;
    }
  } catch {
    // Popup navigated away or closed.
  }
}

function buildPopoutShell(payload: PopoutPanePayload): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(payload.title)} — intEHRgrator</title>
<style>
  :root { color-scheme: light; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  body { margin: 0; display: flex; flex-direction: column; height: 100vh; background: #f7f9fb; color: #162432; }
  header { display: flex; align-items: baseline; gap: 12px; padding: 10px 16px; background: #004e59; color: #fff; border-bottom: 1px solid #003840; }
  header h1 { margin: 0; font-size: 14px; font-weight: 600; }
  header span { font-size: 12px; opacity: 0.85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  main { flex: 1; overflow: auto; padding: 12px 16px; }
  pre { margin: 0; font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-word; background: #fff; border: 1px solid #d5dfe6; border-radius: 6px; padding: 12px; }
</style>
</head>
<body>
  <header>
    <h1 id="popout-title">${escapeHtml(payload.title)}</h1>
    <span id="popout-subtitle">${escapeHtml(payload.subtitle ?? "")}</span>
  </header>
  <main><pre id="popout-content">${escapeHtml(payload.content)}</pre></main>
  <script>
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(${JSON.stringify(CHANNEL_NAME)});
      ch.addEventListener("message", (ev) => {
        const msg = ev.data;
        if (!msg || msg.kind !== ${JSON.stringify(payload.kind)}) return;
        const t = document.getElementById("popout-title");
        const s = document.getElementById("popout-subtitle");
        const c = document.getElementById("popout-content");
        if (t) t.textContent = msg.title || "";
        if (s) s.textContent = msg.subtitle || "";
        if (c) c.textContent = msg.content || "";
        document.title = (msg.title || "Pop-out") + " — intEHRgrator";
      });
    }
  </script>
</body>
</html>`;
}

/** Open (or focus and update) a secondary pop-out window. Returns false if blocked. */
export function openPopoutPane(
  kind: PopoutPaneKind,
  initialTitle: string,
  initialContent: string,
  subtitle?: string,
): boolean {
  const existing = popoutWindows.get(kind);
  const payload: PopoutPanePayload = { kind, title: initialTitle, content: initialContent, subtitle };
  if (existing && !existing.closed) {
    writePayloadToPopup(existing, payload);
    existing.focus();
    ensureChannel()?.postMessage(payload);
    return true;
  }
  const win = globalThis.open?.("", `intehrgrator-popout-${kind}`, "popup,width=920,height=760");
  if (!win) return false;
  popoutWindows.set(kind, win);
  win.document.open();
  win.document.write(buildPopoutShell(payload));
  win.document.close();
  ensureChannel()?.postMessage(payload);
  return true;
}

/** Broadcast live updates to an open pop-out pane if present. */
export function updatePopoutPane(kind: PopoutPaneKind, payload: Omit<PopoutPanePayload, "kind">): void {
  const full: PopoutPanePayload = { kind, ...payload };
  const win = popoutWindows.get(kind);
  if (win && !win.closed) {
    writePayloadToPopup(win, full);
  } else if (win) {
    popoutWindows.delete(kind);
  }
  ensureChannel()?.postMessage(full);
}

/** Close all pop-out panes opened by this tab. */
export function closeAllPopoutPanes(): void {
  for (const [kind, win] of popoutWindows.entries()) {
    try {
      if (!win.closed) win.close();
    } catch {
      // Ignore cross-origin close errors.
    }
    popoutWindows.delete(kind);
  }
}
