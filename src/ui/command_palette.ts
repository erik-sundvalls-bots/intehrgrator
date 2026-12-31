/**
 * Ctrl+K / Cmd+K Command Palette (§4.2) built with native `<dialog>` (`showModal`),
 * ARIA listbox `aria-activedescendant`, and Escape/backdrop dismissal.
 */
export type CommandPaletteCategory = "target" | "source" | "command";

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  label: string;
  subtitle?: string;
  badge?: string;
  searchText: string;
  /** Higher score boosts recent sources or mandatory unmapped targets. */
  boost?: number;
  onExecute: () => void;
}

export interface CommandPaletteController {
  open(initialQuery?: string): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

function scoreItem(item: CommandPaletteItem, query: string): number {
  const q = query.trim().toLowerCase();
  const boost = item.boost ?? 0;
  if (!q) {
    const catBase = item.category === "command" ? 20 : item.category === "target" ? 15 : 10;
    return catBase + boost;
  }
  const label = item.label.toLowerCase();
  const hay = `${label} ${item.searchText}`.toLowerCase();
  if (label === q) return 1000 + boost;
  if (label.startsWith(q)) return 600 + boost;
  const wordIdx = label.indexOf(` ${q}`);
  if (wordIdx >= 0) return 450 + boost;
  if (label.includes(q)) return 300 + boost;
  if (hay.includes(q)) return 150 + boost;

  // Lightweight token match across whitespace-separated query words.
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => hay.includes(t))) {
    return 120 + boost;
  }
  // Subsequence fallback for quick fuzzy typing.
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  if (qi === q.length) return 40 + boost;
  return -1;
}

const CATEGORY_LABEL: Record<CommandPaletteCategory, string> = {
  target: "Target",
  source: "Source",
  command: "Command",
};

export function createCommandPalette(options: {
  dialog: HTMLDialogElement;
  getItems: () => CommandPaletteItem[];
  placeholder?: string;
  emptyText?: string;
}): CommandPaletteController {
  const { dialog, getItems } = options;

  dialog.replaceChildren();
  const shell = document.createElement("div");
  shell.className = "cmd-palette-shell";

  const input = document.createElement("input");
  input.type = "search";
  input.id = "cmd-palette-input";
  input.className = "cmd-palette-input";
  input.placeholder = options.placeholder ?? "Go to target slot, source field, or command…";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", "cmd-palette-list");

  const list = document.createElement("div");
  list.id = "cmd-palette-list";
  list.className = "cmd-palette-list";
  list.setAttribute("role", "listbox");

  const footer = document.createElement("div");
  footer.className = "cmd-palette-footer";
  footer.textContent = "↑↓ Navigate · Enter Select · Esc Close";

  shell.append(input, list, footer);
  dialog.append(shell);

  let ranked: CommandPaletteItem[] = [];
  let activeIndex = 0;

  function updateActiveOption(): void {
    const rows = list.querySelectorAll<HTMLElement>(".cmd-palette-item");
    rows.forEach((row, idx) => {
      const selected = idx === activeIndex;
      row.classList.toggle("active", selected);
      row.setAttribute("aria-selected", String(selected));
      if (selected) {
        input.setAttribute("aria-activedescendant", row.id);
        row.scrollIntoView({ block: "nearest" });
      }
    });
    if (!rows.length) {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function renderList(): void {
    const query = input.value;
    const all = getItems();
    const scored: Array<{ item: CommandPaletteItem; score: number }> = [];
    for (const item of all) {
      const s = scoreItem(item, query);
      if (s >= 0) scored.push({ item, score: s });
    }
    scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    ranked = scored.slice(0, 60).map((entry) => entry.item);
    activeIndex = 0;

    list.replaceChildren();
    if (!ranked.length) {
      const empty = document.createElement("div");
      empty.className = "cmd-palette-empty";
      empty.textContent = options.emptyText ?? "No matching slots, source fields, or commands.";
      list.append(empty);
      input.removeAttribute("aria-activedescendant");
      return;
    }

    ranked.forEach((item, idx) => {
      const row = document.createElement("div");
      row.id = `cmd-palette-opt-${idx}`;
      row.className = `cmd-palette-item cmd-palette-item--${item.category}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(idx === 0));

      const cat = document.createElement("span");
      cat.className = "cmd-palette-cat";
      cat.textContent = CATEGORY_LABEL[item.category];

      const textWrap = document.createElement("span");
      textWrap.className = "cmd-palette-text";
      const title = document.createElement("span");
      title.className = "cmd-palette-label";
      title.textContent = item.label;
      textWrap.append(title);
      if (item.subtitle) {
        const sub = document.createElement("span");
        sub.className = "cmd-palette-sub";
        sub.textContent = item.subtitle;
        sub.title = item.subtitle;
        textWrap.append(sub);
      }

      row.append(cat, textWrap);
      if (item.badge) {
        const badge = document.createElement("span");
        badge.className = "cmd-palette-badge";
        badge.textContent = item.badge;
        row.append(badge);
      }

      row.addEventListener("mouseenter", () => {
        activeIndex = idx;
        updateActiveOption();
      });
      row.addEventListener("click", () => {
        close();
        item.onExecute();
      });
      list.append(row);
    });
    updateActiveOption();
  }

  function open(initialQuery = ""): void {
    input.value = initialQuery;
    renderList();
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  input.addEventListener("input", renderList);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (ranked.length) {
        activeIndex = (activeIndex + 1) % ranked.length;
        updateActiveOption();
      }
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (ranked.length) {
        activeIndex = (activeIndex - 1 + ranked.length) % ranked.length;
        updateActiveOption();
      }
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const chosen = ranked[activeIndex];
      if (chosen) {
        close();
        chosen.onExecute();
      }
    }
  });

  // Light-dismiss when clicking the dialog backdrop outside the inner shell.
  dialog.addEventListener("click", (ev) => {
    if (ev.target === dialog) close();
  });

  return {
    open,
    close,
    isOpen: () => dialog.open,
    destroy: () => {
      close();
      dialog.replaceChildren();
    },
  };
}
