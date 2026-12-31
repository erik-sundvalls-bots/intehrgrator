/**
 * Offline bundled Markdown tutorial viewer (`./tutorial.html?doc=...`).
 * Reads `./docs/TUTORIAL.md` and `./docs/tutorial/*.md` directly from the build
 * output so Help → User tutorial matches the running version and works offline.
 */

interface NavEntry {
  doc: string;
  title: string;
}

interface NavGroup {
  heading: string;
  items: NavEntry[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: "Start here",
    items: [
      { doc: "TUTORIAL.md", title: "Tutorial index" },
    ],
  },
  {
    heading: "Track D · AI-first",
    items: [
      { doc: "tutorial/ai-first-in-vscode-and-antigravity.md", title: "AI-first: VS Code & Antigravity" },
      { doc: "tutorial/desktop-and-local-ai.md", title: "Desktop & local IDE MCP" },
      { doc: "tutorial/parallel-agents.md", title: "Parallel IDE agents" },
    ],
  },
  {
    heading: "Track A · First mapping",
    items: [
      { doc: "tutorial/basic-mapping.md", title: "Basic mapping" },
      { doc: "tutorial/value-set-hints.md", title: "Value-set hints" },
      { doc: "tutorial/tests-and-export.md", title: "Tests & export" },
    ],
  },
  {
    heading: "Track B · Real templates",
    items: [
      { doc: "tutorial/default-context.md", title: "Default context" },
      { doc: "tutorial/optional-rm.md", title: "Optional RM fields" },
      { doc: "tutorial/loops.md", title: "Loops" },
      { doc: "tutorial/treemap.md", title: "Large templates: Treemap" },
      { doc: "tutorial/sheets-and-decision-tables.md", title: "Sheets & decision tables" },
      { doc: "tutorial/functions.md", title: "Functions" },
    ],
  },
  {
    heading: "Track C · Expert & automation",
    items: [
      { doc: "tutorial/expert-workflows.md", title: "Expert workflows & shortcuts" },
      { doc: "tutorial/ai-in-the-web-app.md", title: "AI in the web app" },
    ],
  },
];

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function normalizeDocPath(raw: string | null): string {
  const cleaned = (raw ?? "TUTORIAL.md").replaceAll("\\", "/").replace(/^\/+/, "");
  const parts: string[] = [];
  for (const part of cleaned.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const joined = parts.join("/");
  return joined.endsWith(".md") ? joined : "TUTORIAL.md";
}

function resolveDocRelative(currentDoc: string, href: string): string {
  const dirParts = currentDoc.split("/");
  dirParts.pop();
  const base = dirParts.join("/");
  return normalizeDocPath(base ? `${base}/${href}` : href);
}

function resolveAssetUrl(currentDoc: string, src: string): string {
  if (/^https?:\/\//i.test(src) || src.startsWith("data:")) return src;
  const dirParts = currentDoc.split("/");
  dirParts.pop();
  const parts = [...dirParts];
  for (const seg of src.replaceAll("\\", "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return `./docs/${parts.join("/")}`;
}

function appendInline(parent: HTMLElement, text: string, currentDoc: string): void {
  const tokenRe =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      parent.append(document.createTextNode(text.slice(last, match.index)));
    }
    if (match[1].startsWith("![")) {
      const img = document.createElement("img");
      img.alt = match[2];
      img.src = resolveAssetUrl(currentDoc, match[3].trim());
      img.loading = "lazy";
      parent.append(img);
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const label = match[4];
      const href = match[5].trim();
      const a = document.createElement("a");
      if (/^https?:\/\//i.test(href)) {
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      } else if (href.startsWith("#")) {
        a.href = href;
      } else {
        const [pathPart, hashPart] = href.split("#");
        if (pathPart.endsWith(".md")) {
          const targetDoc = resolveDocRelative(currentDoc, pathPart);
          a.href = `./tutorial.html?doc=${encodeURIComponent(targetDoc)}${
            hashPart ? `#${hashPart}` : ""
          }`;
          a.addEventListener("click", (ev) => {
            ev.preventDefault();
            const nextUrl = `./tutorial.html?doc=${encodeURIComponent(targetDoc)}${
              hashPart ? `#${hashPart}` : ""
            }`;
            history.pushState(null, "", nextUrl);
            void loadDoc(targetDoc, hashPart);
          });
        } else {
          a.href = resolveAssetUrl(currentDoc, href);
        }
      }
      appendInline(a, label, currentDoc);
      parent.append(a);
    } else if (match[6] !== undefined) {
      const code = document.createElement("code");
      code.textContent = match[6];
      parent.append(code);
    } else if (match[7] !== undefined) {
      const strong = document.createElement("strong");
      appendInline(strong, match[7], currentDoc);
      parent.append(strong);
    } else if (match[8] !== undefined) {
      const em = document.createElement("em");
      appendInline(em, match[8], currentDoc);
      parent.append(em);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parent.append(document.createTextNode(text.slice(last)));
  }
}

function renderMarkdown(container: HTMLElement, md: string, currentDoc: string): void {
  container.replaceChildren();
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trimStart().startsWith("```")) {
        buf.push(lines[i]!);
        i++;
      }
      i++;
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      if (lang) code.className = `language-${lang}`;
      code.textContent = buf.join("\n");
      pre.append(code);
      container.append(pre);
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const h = document.createElement(`h${level}`);
      h.id = slugify(heading[2]);
      appendInline(h, heading[2].trim(), currentDoc);
      container.append(h);
      i++;
      continue;
    }

    // Blockquote / GitHub alert
    if (line.trimStart().startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith(">")) {
        qLines.push(lines[i]!.trimStart().replace(/^>\s?/, ""));
        i++;
      }
      const bq = document.createElement("blockquote");
      if (/^\[!(NOTE|IMPORTANT|WARNING)\]/i.test(qLines[0] ?? "")) {
        bq.className = "callout-note";
        qLines[0] = qLines[0]!.replace(/^\[!(\w+)\]\s*/i, "**$1:** ");
      } else if (/^\[!TIP\]/i.test(qLines[0] ?? "")) {
        qLines[0] = qLines[0]!.replace(/^\[!TIP\]\s*/i, "**Tip:** ");
      }
      const inner = document.createElement("div");
      appendInline(inner, qLines.join(" ").trim(), currentDoc);
      bq.append(inner);
      container.append(bq);
      continue;
    }

    // Table
    if (line.includes("|") && i + 1 < lines.length && /^\s*\|?\s*[-:| ]+\|?\s*$/.test(lines[i + 1]!)) {
      const parseRow = (row: string) =>
        row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const table = document.createElement("table");
      const thead = document.createElement("thead");
      const htr = document.createElement("tr");
      for (const h of headers) {
        const th = document.createElement("th");
        appendInline(th, h, currentDoc);
        htr.append(th);
      }
      thead.append(htr);
      table.append(thead);
      const tbody = document.createElement("tbody");
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim()) {
        const tr = document.createElement("tr");
        for (const cell of parseRow(lines[i]!)) {
          const td = document.createElement("td");
          appendInline(td, cell, currentDoc);
          tr.append(td);
        }
        tbody.append(tr);
        i++;
      }
      table.append(tbody);
      container.append(table);
      continue;
    }

    // Lists
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const list = document.createElement(ordered ? "ol" : "ul");
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
        const li = document.createElement("li");
        const itemText = lines[i]!.replace(/^\s*([-*]|\d+\.)\s+/, "");
        appendInline(li, itemText, currentDoc);
        list.append(li);
        i++;
      }
      container.append(list);
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !lines[i]!.trimStart().startsWith("#") &&
      !lines[i]!.trimStart().startsWith("```") &&
      !lines[i]!.trimStart().startsWith(">") &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i]!)
    ) {
      pLines.push(lines[i]!.trim());
      i++;
    }
    const p = document.createElement("p");
    appendInline(p, pLines.join(" "), currentDoc);
    container.append(p);
  }
}

function renderSidebar(activeDoc: string): void {
  const sidebar = document.getElementById("tut-sidebar");
  if (!sidebar) return;
  sidebar.replaceChildren();
  for (const group of NAV_GROUPS) {
    const h = document.createElement("div");
    h.className = "tut-nav-group";
    h.textContent = group.heading;
    sidebar.append(h);
    for (const item of group.items) {
      const a = document.createElement("a");
      a.className = "tut-nav-link";
      a.href = `./tutorial.html?doc=${encodeURIComponent(item.doc)}`;
      a.textContent = item.title;
      if (item.doc === activeDoc) a.setAttribute("aria-current", "page");
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        history.pushState(null, "", a.href);
        void loadDoc(item.doc);
      });
      sidebar.append(a);
    }
  }
}

async function loadDoc(docPath: string, hash?: string): Promise<void> {
  const container = document.getElementById("tut-content");
  if (!container) return;
  const normalized = normalizeDocPath(docPath);
  renderSidebar(normalized);
  try {
    const res = await fetch(`./docs/${normalized}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const md = await res.text();
    renderMarkdown(container, md, normalized);
    const h1 = container.querySelector("h1")?.textContent?.trim();
    if (h1) document.title = `${h1} — intEHRgrator`;
    if (hash) {
      const target = document.getElementById(hash) ?? document.getElementById(slugify(hash));
      target?.scrollIntoView();
    } else {
      globalThis.scrollTo(0, 0);
    }
  } catch (err) {
    container.replaceChildren();
    const p = document.createElement("p");
    p.className = "tut-status";
    p.textContent = `Could not load bundled tutorial "${normalized}" (${
      err instanceof Error ? err.message : String(err)
    }).`;
    container.append(p);
  }
}

function init(): void {
  const params = new URLSearchParams(location.search);
  const doc = normalizeDocPath(params.get("doc"));
  const hash = location.hash ? location.hash.slice(1) : undefined;
  void loadDoc(doc, hash);
  globalThis.addEventListener("popstate", () => {
    const p = new URLSearchParams(location.search);
    void loadDoc(normalizeDocPath(p.get("doc")), location.hash ? location.hash.slice(1) : undefined);
  });
}

init();
