import hljs from "highlight.js";
import katex from "katex";

type MermaidModule = typeof import("mermaid").default;
let mermaidPromise: Promise<MermaidModule> | null = null;
let mermaidSeq = 0;

async function getMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((m) => m.default);
  }
  const m = await mermaidPromise;
  m.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: isDarkEffective() ? "dark" : "default",
    fontFamily: "Noto Sans, Inter, system-ui, sans-serif",
  });
  return m;
}

export function isDarkEffective(): boolean {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = meta?.content ?? "light dark";
  if (content === "dark") return true;
  if (content === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function renderMathNodes(container: HTMLElement): void {
  const mathNodes = container.querySelectorAll<HTMLElement>("[data-math-style]");
  for (const el of mathNodes) {
    const style = el.getAttribute("data-math-style");
    const displayMode = style === "display";
    const tex = el.textContent ?? "";
    const target = displayMode ? document.createElement("div") : document.createElement("span");
    if (displayMode) {
      target.className = "katex-display-wrap";
    }
    try {
      katex.render(tex, target, {
        displayMode,
        throwOnError: false,
        strict: false,
      });
      // If comrak wrapped display math inside <pre><code data-math-style="display">, replace the <pre>.
      if (displayMode && el.parentElement?.tagName === "PRE") {
        el.parentElement.replaceWith(target);
      } else {
        el.replaceWith(target);
      }
    } catch {
      // Keep raw TeX fallback
    }
  }
}

function extractLanguage(pre: HTMLPreElement, code: HTMLElement): string {
  const preLang = pre.getAttribute("lang")?.trim();
  if (preLang) return preLang.toLowerCase();
  for (const cls of code.classList) {
    if (cls.startsWith("language-")) {
      return cls.slice("language-".length).toLowerCase();
    }
  }
  return "";
}

async function renderMermaidBlocks(container: HTMLElement): Promise<void> {
  const pres = Array.from(container.querySelectorAll<HTMLPreElement>("pre"));
  const mermaidBlocks: Array<{ pre: HTMLPreElement; source: string }> = [];

  for (const pre of pres) {
    const code = pre.querySelector<HTMLElement>("code");
    if (!code) continue;
    const lang = extractLanguage(pre, code);
    if (lang === "mermaid") {
      mermaidBlocks.push({ pre, source: code.textContent ?? "" });
    }
  }

  if (mermaidBlocks.length === 0) return;

  const mermaid = await getMermaid();

  for (const { pre, source } of mermaidBlocks) {
    const wrapper = document.createElement("div");
    wrapper.className = "mermaid-block";
    wrapper.dataset.mermaidSource = source;
    try {
      const id = `folio-mermaid-${++mermaidSeq}`;
      const { svg } = await mermaid.render(id, source);
      wrapper.innerHTML = svg;
      pre.replaceWith(wrapper);
    } catch (err) {
      const msg = document.createElement("p");
      msg.className = "mermaid-error";
      msg.textContent = `Mermaid-Fehler: ${err instanceof Error ? err.message : String(err)}`;
      pre.after(msg);
    }
  }
}

export async function rerenderMermaidForTheme(container: HTMLElement): Promise<void> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>(".mermaid-block[data-mermaid-source]"));
  if (blocks.length === 0) return;

  const mermaid = await getMermaid();

  for (const block of blocks) {
    const source = block.dataset.mermaidSource ?? "";
    if (!source) continue;
    try {
      const id = `folio-mermaid-${++mermaidSeq}`;
      const { svg } = await mermaid.render(id, source);
      block.innerHTML = svg;
    } catch {
      // Keep existing render
    }
  }
}

function enhanceCodeBlocks(container: HTMLElement): void {
  const pres = Array.from(container.querySelectorAll<HTMLPreElement>("pre"));
  for (const pre of pres) {
    if (pre.closest(".code-block-wrap")) continue;
    const code = pre.querySelector<HTMLElement>("code");
    if (!code) continue;

    const lang = extractLanguage(pre, code);
    if (lang === "mermaid") continue;

    if (lang && hljs.getLanguage(lang)) {
      code.classList.add(`language-${lang}`);
      hljs.highlightElement(code);
    } else if (!lang) {
      code.classList.add("hljs");
    } else {
      hljs.highlightElement(code);
    }

    const wrap = document.createElement("div");
    wrap.className = "code-block-wrap";

    const header = document.createElement("div");
    header.className = "code-block-header";

    const badge = document.createElement("span");
    badge.className = "code-lang-badge";
    badge.textContent = lang || "text";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "code-copy-btn";
    copyBtn.textContent = "Kopieren";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code.textContent ?? "");
        copyBtn.textContent = "Kopiert";
        window.setTimeout(() => {
          copyBtn.textContent = "Kopieren";
        }, 1400);
      } catch {
        copyBtn.textContent = "Fehler";
      }
    });

    header.append(badge, copyBtn);
    pre.replaceWith(wrap);
    wrap.append(header, pre);
  }
}

function wrapTables(container: HTMLElement): void {
  const tables = Array.from(container.querySelectorAll<HTMLTableElement>("table"));
  for (const table of tables) {
    if (table.parentElement?.classList.contains("table-scroll")) continue;
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    table.replaceWith(wrapper);
    wrapper.appendChild(table);
  }
}

export async function enhanceRenderedDocument(container: HTMLElement): Promise<void> {
  renderMathNodes(container);
  await renderMermaidBlocks(container);
  enhanceCodeBlocks(container);
  wrapTables(container);
}
