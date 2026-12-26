import "katex/dist/katex.min.css";
import "./styles/app.css";
import "./styles/markdown.css";

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";

import { enhanceRenderedDocument, rerenderMermaidForTheme } from "./renderer";
import { DocumentSearch } from "./search";
import type {
  FlatFileItem,
  FolderSnapshot,
  OutlineItem,
  RenderedDocument,
  ResolvedLink,
  TabEntry,
  TreeNode,
} from "./types";

const RECENT_KEY = "folio-recent-files";
const MAX_RECENT = 8;

const appShell = document.getElementById("app") as HTMLElement;
const btnSidebar = document.getElementById("btn-sidebar") as HTMLButtonElement;
const btnBack = document.getElementById("btn-back") as HTMLButtonElement;
const btnForward = document.getElementById("btn-forward") as HTMLButtonElement;
const tabStrip = document.getElementById("tab-strip") as HTMLElement;

const btnOpenFile = document.getElementById("btn-open-file") as HTMLButtonElement;
const btnOpenFolder = document.getElementById("btn-open-folder") as HTMLButtonElement;
const btnQuickOpen = document.getElementById("btn-quick-open") as HTMLButtonElement;
const btnFind = document.getElementById("btn-find") as HTMLButtonElement;

const tabBtnOutline = document.getElementById("tab-btn-outline") as HTMLButtonElement;
const tabBtnFiles = document.getElementById("tab-btn-files") as HTMLButtonElement;
const panelOutline = document.getElementById("panel-outline") as HTMLElement;
const panelFiles = document.getElementById("panel-files") as HTMLElement;
const outlineList = document.getElementById("outline-list") as HTMLElement;
const folderNameEl = document.getElementById("folder-name") as HTMLElement;
const btnSidebarOpenFolder = document.getElementById("btn-sidebar-open-folder") as HTMLButtonElement;
const fileFilterInput = document.getElementById("file-filter-input") as HTMLInputElement;
const fileTreeEl = document.getElementById("file-tree") as HTMLElement;
const sidebarResizer = document.getElementById("sidebar-resizer") as HTMLElement;

const readerScroll = document.getElementById("reader-scroll") as HTMLElement;
const welcomeView = document.getElementById("welcome-view") as HTMLElement;
const btnWelcomeFile = document.getElementById("btn-welcome-file") as HTMLButtonElement;
const btnWelcomeFolder = document.getElementById("btn-welcome-folder") as HTMLButtonElement;
const recentFilesSection = document.getElementById("recent-files-section") as HTMLElement;
const recentFilesList = document.getElementById("recent-files-list") as HTMLUListElement;

const docWrapper = document.getElementById("doc-wrapper") as HTMLElement;
const frontmatterBar = document.getElementById("frontmatter-bar") as HTMLElement;
const docContent = document.getElementById("doc-content") as HTMLElement;
const dropOverlay = document.getElementById("drop-overlay") as HTMLElement;

const statusPath = document.getElementById("status-path") as HTMLElement;
const statusLive = document.getElementById("status-live") as HTMLElement;
const statusLiveText = document.getElementById("status-live-text") as HTMLElement;
const statusStats = document.getElementById("status-stats") as HTMLElement;
const statusZoom = document.getElementById("status-zoom") as HTMLButtonElement;

const findBar = document.getElementById("find-bar") as HTMLDialogElement;
const findInput = document.getElementById("find-input") as HTMLInputElement;
const findCount = document.getElementById("find-count") as HTMLElement;
const btnFindCase = document.getElementById("btn-find-case") as HTMLButtonElement;
const btnFindPrev = document.getElementById("btn-find-prev") as HTMLButtonElement;
const btnFindNext = document.getElementById("btn-find-next") as HTMLButtonElement;
const btnFindClose = document.getElementById("btn-find-close") as HTMLButtonElement;

const viewMenu = document.getElementById("view-menu") as HTMLElement;
const btnZoomOut = document.getElementById("btn-zoom-out") as HTMLButtonElement;
const btnZoomReset = document.getElementById("btn-zoom-reset") as HTMLButtonElement;
const btnZoomIn = document.getElementById("btn-zoom-in") as HTMLButtonElement;
const btnPrint = document.getElementById("btn-print") as HTMLButtonElement;
const btnShortcuts = document.getElementById("btn-shortcuts") as HTMLButtonElement;

const quickOpenDialog = document.getElementById("quick-open-dialog") as HTMLDialogElement;
const quickOpenInput = document.getElementById("quick-open-input") as HTMLInputElement;
const quickOpenList = document.getElementById("quick-open-list") as HTMLUListElement;
const shortcutsDialog = document.getElementById("shortcuts-dialog") as HTMLDialogElement;

const docSearch = new DocumentSearch(docContent);

let tabs: TabEntry[] = [];
let activeTabId: string | null = null;
let folderSnapshot: FolderSnapshot | null = null;
const collapsedDirs = new Set<string>();
let zoomPercent = Number(localStorage.getItem("folio-zoom") || "100");
let findCaseSensitive = false;
let quickOpenItems: FlatFileItem[] = [];
let quickOpenSelectedIdx = 0;
let scrollSpyObserver: IntersectionObserver | null = null;
let liveFlashTimeout: number | null = null;

function activeTab(): TabEntry | null {
  return tabs.find((t) => t.id === activeTabId) ?? null;
}

function applyZoom(percent: number): void {
  zoomPercent = Math.max(70, Math.min(180, percent));
  const basePx = document.documentElement.dataset.theme === "newsprint" ? 17.5 : 16.5;
  document.documentElement.style.setProperty(
    "--doc-font-size",
    `${((basePx * zoomPercent) / 100).toFixed(2)}px`,
  );
  statusZoom.textContent = `${zoomPercent}%`;
  btnZoomReset.textContent = `${zoomPercent}%`;
  localStorage.setItem("folio-zoom", String(zoomPercent));
}

function getStoredScheme(): "system" | "light" | "dark" {
  const val = localStorage.getItem("folio-color-scheme");
  if (val === "light" || val === "dark") return val;
  return "system";
}

async function applyColorScheme(choice: "system" | "light" | "dark"): Promise<void> {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (choice === "system") {
    localStorage.removeItem("folio-color-scheme");
    if (meta) meta.content = "light dark";
  } else {
    localStorage.setItem("folio-color-scheme", choice);
    if (meta) meta.content = choice;
  }
  syncViewMenuButtons();
  await rerenderMermaidForTheme(docContent);
}

function applyTheme(theme: string): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("folio-theme", theme);
  applyZoom(zoomPercent);
  syncViewMenuButtons();
}

function applyWidth(width: string): void {
  document.documentElement.dataset.width = width;
  localStorage.setItem("folio-width", width);
  syncViewMenuButtons();
}

function syncViewMenuButtons(): void {
  const scheme = getStoredScheme();
  for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-scheme]")) {
    btn.classList.toggle("is-active", btn.dataset.scheme === scheme);
  }
  const theme = document.documentElement.dataset.theme || "breeze";
  for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-theme-choice]")) {
    btn.classList.toggle("is-active", btn.dataset.themeChoice === theme);
  }
  const width = document.documentElement.dataset.width || "comfortable";
  for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-width-choice]")) {
    btn.classList.toggle("is-active", btn.dataset.widthChoice === width);
  }
}

function getRecentFiles(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function recordRecentFile(path: string): void {
  const updated = [path, ...getRecentFiles().filter((p) => p !== path)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  renderRecentFiles();
}

function renderRecentFiles(): void {
  const recent = getRecentFiles();
  recentFilesList.innerHTML = "";
  if (recent.length === 0) {
    recentFilesSection.hidden = true;
    return;
  }
  recentFilesSection.hidden = false;
  for (const path of recent) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-btn";
    const fileName = path.split("/").pop() || path;
    btn.innerHTML = `<span class="recent-name"></span><span class="recent-path"></span>`;
    (btn.querySelector(".recent-name") as HTMLElement).textContent = fileName;
    (btn.querySelector(".recent-path") as HTMLElement).textContent = path;
    btn.addEventListener("click", () => {
      void openFileInTab(path);
    });
    li.appendChild(btn);
    recentFilesList.appendChild(li);
  }
}

function renderTabs(): void {
  tabStrip.innerHTML = "";
  for (const tab of tabs) {
    const item = document.createElement("div");
    item.className = "tab-item";
    if (tab.id === activeTabId) item.classList.add("is-active");
    item.title = tab.path;
    item.addEventListener("click", () => {
      if (tab.id !== activeTabId) {
        void switchToTab(tab.id);
      }
    });

    const titleSpan = document.createElement("span");
    titleSpan.className = "tab-title";
    titleSpan.textContent = tab.doc.fileName;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tab-close";
    closeBtn.title = "Tab schließen (Strg+W)";
    closeBtn.setAttribute("aria-label", `${tab.doc.fileName} schließen`);
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void closeTab(tab.id);
    });

    item.append(titleSpan, closeBtn);
    tabStrip.appendChild(item);
  }
}

function updateNavButtons(): void {
  const tab = activeTab();
  btnBack.disabled = !tab || tab.historyIndex <= 0;
  btnForward.disabled = !tab || tab.historyIndex >= tab.history.length - 1;
}

function renderOutline(outline: OutlineItem[]): void {
  outlineList.innerHTML = "";
  if (outline.length === 0) {
    const empty = document.createElement("div");
    empty.className = "outline-empty";
    empty.textContent = "Keine Überschriften in diesem Dokument.";
    outlineList.appendChild(empty);
    return;
  }

  for (const item of outline) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "outline-item";
    btn.dataset.level = String(item.level);
    btn.dataset.targetId = item.id;
    btn.textContent = item.text;
    btn.title = item.text;
    btn.addEventListener("click", () => {
      scrollToAnchor(item.id);
    });
    outlineList.appendChild(btn);
  }
}

function setupScrollSpy(): void {
  if (scrollSpyObserver) {
    scrollSpyObserver.disconnect();
    scrollSpyObserver = null;
  }
  const headings = Array.from(
    docContent.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]"),
  );
  if (headings.length === 0) return;

  const setActiveHeading = (id: string) => {
    for (const btn of outlineList.querySelectorAll<HTMLButtonElement>(".outline-item")) {
      const isMatch = btn.dataset.targetId === id;
      btn.classList.toggle("is-active", isMatch);
      if (isMatch) {
        btn.scrollIntoView({ block: "nearest" });
      }
    }
  };

  scrollSpyObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length > 0 && visible[0].target.id) {
        setActiveHeading(visible[0].target.id);
      }
    },
    {
      root: readerScroll,
      rootMargin: "-10px 0px -75% 0px",
      threshold: 0,
    },
  );

  for (const h of headings) {
    scrollSpyObserver.observe(h);
  }
  if (headings[0]?.id) {
    setActiveHeading(headings[0].id);
  }
}

function scrollToAnchor(anchorId: string): void {
  const decoded = decodeURIComponent(anchorId).replace(/^#/, "");
  const target = document.getElementById(decoded);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderFrontmatter(doc: RenderedDocument): void {
  frontmatterBar.innerHTML = "";
  if (doc.frontmatter.length === 0) {
    frontmatterBar.hidden = true;
    return;
  }
  frontmatterBar.hidden = false;
  for (const entry of doc.frontmatter) {
    const item = document.createElement("span");
    item.className = "fm-item";
    const key = document.createElement("span");
    key.className = "fm-key";
    key.textContent = `${entry.key}:`;
    const val = document.createElement("span");
    val.textContent = entry.value;
    item.append(key, val);
    frontmatterBar.appendChild(item);
  }
}

async function renderActiveDocument(preserveScroll = false, anchor?: string): Promise<void> {
  const tab = activeTab();
  if (!tab) {
    welcomeView.hidden = false;
    docWrapper.hidden = true;
    outlineList.innerHTML = `<div class="outline-empty">Öffne eine Markdown-Datei, um die Gliederung zu sehen.</div>`;
    statusPath.textContent = "Bereit";
    statusStats.textContent = "";
    statusLive.hidden = true;
    await getCurrentWindow().setTitle("Folio");
    await invoke("set_watched_file", { path: null });
    renderTabs();
    updateNavButtons();
    renderFileTree();
    return;
  }

  const prevScrollTop = preserveScroll ? readerScroll.scrollTop : tab.scrollTop;

  welcomeView.hidden = true;
  docWrapper.hidden = false;
  docSearch.clear();

  renderFrontmatter(tab.doc);
  docContent.innerHTML = tab.doc.html;
  await enhanceRenderedDocument(docContent);

  renderOutline(tab.doc.outline);
  setupScrollSpy();
  renderTabs();
  updateNavButtons();
  renderFileTree();

  statusPath.textContent = tab.doc.path;
  statusStats.textContent = `${tab.doc.stats.words.toLocaleString("de-DE")} Wörter · ${tab.doc.stats.readingMinutes} Min. Lesezeit`;
  statusLive.hidden = false;
  await getCurrentWindow().setTitle(`${tab.doc.title} — Folio`);
  await invoke("set_watched_file", { path: tab.doc.path });

  // Restore scroll or jump to anchor
  if (anchor) {
    requestAnimationFrame(() => scrollToAnchor(anchor));
  } else {
    readerScroll.style.scrollBehavior = "auto";
    readerScroll.scrollTop = prevScrollTop;
    requestAnimationFrame(() => {
      readerScroll.style.scrollBehavior = "";
    });
  }

  // Re-run active search if find bar is open
  if (findBar.matches(":popover-open") && findInput.value.trim()) {
    runFind();
  }
}

async function loadFolder(dirPath: string): Promise<void> {
  try {
    folderSnapshot = await invoke<FolderSnapshot>("read_folder_tree", { path: dirPath });
    folderNameEl.textContent = folderSnapshot.rootName;
    folderNameEl.title = folderSnapshot.rootPath;
    renderFileTree();
  } catch (err) {
    console.error("Folder load failed:", err);
  }
}

function renderFileTree(): void {
  fileTreeEl.innerHTML = "";
  if (!folderSnapshot) {
    fileTreeEl.innerHTML = `<div class="tree-empty">Noch kein Ordner geladen. Öffne eine Datei oder einen Ordner.</div>`;
    return;
  }

  const filter = fileFilterInput.value.trim().toLowerCase();
  const activePath = activeTab()?.path ?? "";

  if (filter) {
    const matches = folderSnapshot.flatFiles.filter(
      (f) => f.name.toLowerCase().includes(filter) || f.relativePath.toLowerCase().includes(filter),
    );
    if (matches.length === 0) {
      fileTreeEl.innerHTML = `<div class="tree-empty">Keine Treffer für „${filter}“.</div>`;
      return;
    }
    for (const f of matches) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tree-row";
      if (f.path === activePath) btn.classList.add("is-active");
      btn.title = f.relativePath;
      btn.innerHTML = `<span class="tree-row-label"></span>`;
      (btn.querySelector(".tree-row-label") as HTMLElement).textContent = f.relativePath;
      btn.addEventListener("click", () => void openFileInTab(f.path));
      fileTreeEl.appendChild(btn);
    }
    return;
  }

  if (folderSnapshot.tree.length === 0) {
    fileTreeEl.innerHTML = `<div class="tree-empty">Keine Markdown-Dateien in diesem Ordner gefunden.</div>`;
    return;
  }

  const renderNodes = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tree-row";
      btn.style.paddingLeft = `${8 + depth * 14}px`;
      btn.title = node.path;

      if (node.isDir) {
        const isCollapsed = collapsedDirs.has(node.path);
        const chev = document.createElement("span");
        chev.className = "tree-chevron";
        chev.textContent = isCollapsed ? "▸" : "▾";
        const label = document.createElement("span");
        label.className = "tree-row-label";
        label.textContent = node.name;
        btn.append(chev, label);
        btn.addEventListener("click", () => {
          if (collapsedDirs.has(node.path)) collapsedDirs.delete(node.path);
          else collapsedDirs.add(node.path);
          renderFileTree();
        });
        fileTreeEl.appendChild(btn);
        if (!isCollapsed) {
          renderNodes(node.children, depth + 1);
        }
      } else {
        if (node.path === activePath) btn.classList.add("is-active");
        const spacer = document.createElement("span");
        spacer.className = "tree-chevron";
        spacer.textContent = "•";
        const label = document.createElement("span");
        label.className = "tree-row-label";
        label.textContent = node.name;
        btn.append(spacer, label);
        btn.addEventListener("click", () => void openFileInTab(node.path));
        fileTreeEl.appendChild(btn);
      }
    }
  };

  renderNodes(folderSnapshot.tree, 0);
}

async function openFileInTab(
  path: string,
  options: { navigateInCurrentTab?: boolean; anchor?: string } = {},
): Promise<void> {
  let doc: RenderedDocument;
  try {
    doc = await invoke<RenderedDocument>("open_markdown_file", { path });
  } catch (err) {
    statusPath.textContent = String(err);
    return;
  }

  recordRecentFile(doc.path);

  // Auto-load parent folder in Files sidebar if no folder is loaded yet
  if (!folderSnapshot) {
    void loadFolder(doc.parentDir);
  }

  const current = activeTab();
  if (current) {
    current.scrollTop = readerScroll.scrollTop;
  }

  if (options.navigateInCurrentTab && current) {
    current.path = doc.path;
    current.doc = doc;
    current.scrollTop = 0;
    current.history = current.history.slice(0, current.historyIndex + 1);
    current.history.push(doc.path);
    current.historyIndex = current.history.length - 1;
    await renderActiveDocument(false, options.anchor);
    return;
  }

  const existing = tabs.find((t) => t.path === doc.path);
  if (existing) {
    existing.doc = doc;
    activeTabId = existing.id;
    await renderActiveDocument(false, options.anchor);
    return;
  }

  const newTab: TabEntry = {
    id: crypto.randomUUID(),
    path: doc.path,
    doc,
    scrollTop: 0,
    history: [doc.path],
    historyIndex: 0,
  };
  tabs.push(newTab);
  activeTabId = newTab.id;
  await renderActiveDocument(false, options.anchor);
}

async function switchToTab(id: string): Promise<void> {
  const current = activeTab();
  if (current) {
    current.scrollTop = readerScroll.scrollTop;
  }
  activeTabId = id;
  await renderActiveDocument(false);
}

async function closeTab(id: string): Promise<void> {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  tabs.splice(idx, 1);
  if (activeTabId === id) {
    const next = tabs[idx] ?? tabs[idx - 1] ?? null;
    activeTabId = next ? next.id : null;
  }
  await renderActiveDocument(false);
}

async function navigateHistory(delta: -1 | 1): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const targetIdx = tab.historyIndex + delta;
  if (targetIdx < 0 || targetIdx >= tab.history.length) return;
  const targetPath = tab.history[targetIdx];
  try {
    const doc = await invoke<RenderedDocument>("open_markdown_file", { path: targetPath });
    tab.historyIndex = targetIdx;
    tab.path = doc.path;
    tab.doc = doc;
    tab.scrollTop = 0;
    await renderActiveDocument(false);
  } catch (err) {
    statusPath.textContent = String(err);
  }
}

async function openPathAuto(path: string): Promise<void> {
  const isDir = await invoke<boolean>("is_directory", { path });
  if (isDir) {
    await loadFolder(path);
    switchSidebarTab("files");
    if (appShell.classList.contains("sidebar-hidden")) {
      toggleSidebar();
    }
    if (!activeTab() && folderSnapshot && folderSnapshot.flatFiles.length > 0) {
      const readme =
        folderSnapshot.flatFiles.find((f) => f.name.toLowerCase() === "readme.md") ??
        folderSnapshot.flatFiles[0];
      await openFileInTab(readme.path);
    }
  } else {
    await openFileInTab(path);
  }
}

async function promptOpenFile(): Promise<void> {
  const selected = await openDialog({
    multiple: true,
    title: "Markdown-Datei öffnen",
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd", "mdx"] }],
  });
  if (!selected) return;
  const list = Array.isArray(selected) ? selected : [selected];
  for (const p of list) {
    await openFileInTab(p);
  }
}

async function promptOpenFolder(): Promise<void> {
  const selected = await openDialog({
    directory: true,
    multiple: false,
    title: "Ordner öffnen",
  });
  if (typeof selected === "string") {
    await openPathAuto(selected);
  }
}

function toggleSidebar(): void {
  const hidden = appShell.classList.toggle("sidebar-hidden");
  btnSidebar.setAttribute("aria-pressed", String(!hidden));
  localStorage.setItem("folio-sidebar-hidden", hidden ? "1" : "0");
}

function switchSidebarTab(tab: "outline" | "files"): void {
  const isOutline = tab === "outline";
  tabBtnOutline.classList.toggle("is-active", isOutline);
  tabBtnOutline.setAttribute("aria-selected", String(isOutline));
  panelOutline.hidden = !isOutline;

  tabBtnFiles.classList.toggle("is-active", !isOutline);
  tabBtnFiles.setAttribute("aria-selected", String(!isOutline));
  panelFiles.hidden = isOutline;
}

/* Find Bar */
function openFindBar(): void {
  if (!activeTab()) return;
  if (!findBar.matches(":popover-open")) {
    findBar.showPopover();
  }
  findInput.focus();
  findInput.select();
}

function closeFindBar(): void {
  docSearch.clear();
  findCount.textContent = "0 / 0";
  if (findBar.matches(":popover-open")) {
    findBar.hidePopover();
  }
  readerScroll.focus();
}

function runFind(): void {
  const res = docSearch.search(findInput.value, findCaseSensitive);
  findCount.textContent = `${res.current} / ${res.total}`;
}

/* Quick Open Modal */
function openQuickOpen(): void {
  if (!folderSnapshot || folderSnapshot.flatFiles.length === 0) {
    void promptOpenFolder();
    return;
  }
  quickOpenInput.value = "";
  renderQuickOpenResults("");
  quickOpenDialog.showModal();
  quickOpenInput.focus();
}

function renderQuickOpenResults(query: string): void {
  const q = query.trim().toLowerCase();
  const all = folderSnapshot?.flatFiles ?? [];
  quickOpenItems = q
    ? all.filter(
        (f) => f.name.toLowerCase().includes(q) || f.relativePath.toLowerCase().includes(q),
      )
    : all.slice(0, 60);
  quickOpenSelectedIdx = 0;

  quickOpenList.innerHTML = "";
  if (quickOpenItems.length === 0) {
    const li = document.createElement("li");
    li.className = "outline-empty";
    li.textContent = "Keine passende Datei gefunden.";
    quickOpenList.appendChild(li);
    return;
  }

  quickOpenItems.forEach((item, idx) => {
    const li = document.createElement("li");
    li.className = "quick-open-item";
    li.setAttribute("role", "option");
    if (idx === quickOpenSelectedIdx) li.classList.add("is-selected");
    const nameSpan = document.createElement("span");
    nameSpan.className = "quick-open-name";
    nameSpan.textContent = item.name;
    const relSpan = document.createElement("span");
    relSpan.className = "quick-open-rel";
    relSpan.textContent = item.relativePath;
    li.append(nameSpan, relSpan);
    li.addEventListener("click", () => {
      quickOpenDialog.close();
      void openFileInTab(item.path);
    });
    quickOpenList.appendChild(li);
  });
}

function updateQuickOpenSelection(): void {
  const rows = quickOpenList.querySelectorAll<HTMLLIElement>(".quick-open-item");
  rows.forEach((row, idx) => {
    const selected = idx === quickOpenSelectedIdx;
    row.classList.toggle("is-selected", selected);
    if (selected) row.scrollIntoView({ block: "nearest" });
  });
}

/* Document Link Interception */
docContent.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement | null;
  const anchor = target?.closest<HTMLAnchorElement>("a[href]");
  if (!anchor) return;
  const href = anchor.getAttribute("href");
  if (!href) return;

  e.preventDefault();
  const tab = activeTab();
  if (!tab) return;

  const resolved = await invoke<ResolvedLink>("resolve_markdown_link", {
    baseFile: tab.path,
    href,
  });

  if (resolved.kind === "anchor" && resolved.anchor) {
    scrollToAnchor(resolved.anchor);
  } else if (resolved.kind === "external" && resolved.path) {
    await openUrl(resolved.path);
  } else if (resolved.kind === "markdown" && resolved.path) {
    await openFileInTab(resolved.path, {
      navigateInCurrentTab: !e.ctrlKey && !e.metaKey,
      anchor: resolved.anchor ?? undefined,
    });
  } else if (resolved.kind === "file" && resolved.path) {
    await openPath(resolved.path);
  }
});

/* Sidebar Drag-Resize */
function setupSidebarResize(): void {
  const savedWidth = Number(localStorage.getItem("folio-sidebar-width") || "268");
  if (savedWidth >= 180 && savedWidth <= 480) {
    document.documentElement.style.setProperty("--sidebar-width", `${savedWidth}px`);
  }

  let dragging = false;
  sidebarResizer.addEventListener("pointerdown", (e) => {
    dragging = true;
    sidebarResizer.classList.add("is-dragging");
    sidebarResizer.setPointerCapture(e.pointerId);
  });

  sidebarResizer.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const width = Math.max(180, Math.min(480, Math.round(e.clientX)));
    document.documentElement.style.setProperty("--sidebar-width", `${width}px`);
  });

  sidebarResizer.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    sidebarResizer.classList.remove("is-dragging");
    const current = parseInt(
      getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"),
      10,
    );
    if (!Number.isNaN(current)) {
      localStorage.setItem("folio-sidebar-width", String(current));
    }
  });
}

/* Lightweight fallback for <dialog closedby="any"> when unsupported */
function setupDialogLightDismissFallback(): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

/* Wire UI Controls */
btnSidebar.addEventListener("click", toggleSidebar);
btnBack.addEventListener("click", () => void navigateHistory(-1));
btnForward.addEventListener("click", () => void navigateHistory(1));
btnOpenFile.addEventListener("click", () => void promptOpenFile());
btnOpenFolder.addEventListener("click", () => void promptOpenFolder());
btnWelcomeFile.addEventListener("click", () => void promptOpenFile());
btnWelcomeFolder.addEventListener("click", () => void promptOpenFolder());
btnSidebarOpenFolder.addEventListener("click", () => void promptOpenFolder());
btnQuickOpen.addEventListener("click", openQuickOpen);
btnFind.addEventListener("click", openFindBar);

tabBtnOutline.addEventListener("click", () => switchSidebarTab("outline"));
tabBtnFiles.addEventListener("click", () => switchSidebarTab("files"));
fileFilterInput.addEventListener("input", renderFileTree);

for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-scheme]")) {
  btn.addEventListener("click", () => {
    const scheme = btn.dataset.scheme as "system" | "light" | "dark";
    void applyColorScheme(scheme);
  });
}

for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-theme-choice]")) {
  btn.addEventListener("click", () => {
    applyTheme(btn.dataset.themeChoice || "breeze");
  });
}

for (const btn of viewMenu.querySelectorAll<HTMLButtonElement>("[data-width-choice]")) {
  btn.addEventListener("click", () => {
    applyWidth(btn.dataset.widthChoice || "comfortable");
  });
}

btnZoomOut.addEventListener("click", () => applyZoom(zoomPercent - 10));
btnZoomIn.addEventListener("click", () => applyZoom(zoomPercent + 10));
btnZoomReset.addEventListener("click", () => applyZoom(100));
statusZoom.addEventListener("click", () => applyZoom(100));

btnPrint.addEventListener("click", () => {
  viewMenu.hidePopover();
  window.print();
});

btnShortcuts.addEventListener("click", () => {
  viewMenu.hidePopover();
  shortcutsDialog.showModal();
});

findInput.addEventListener("input", runFind);
findInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    const res = docSearch.step(e.shiftKey ? -1 : 1);
    findCount.textContent = `${res.current} / ${res.total}`;
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeFindBar();
  }
});
btnFindCase.addEventListener("click", () => {
  findCaseSensitive = !findCaseSensitive;
  btnFindCase.setAttribute("aria-pressed", String(findCaseSensitive));
  runFind();
});
btnFindPrev.addEventListener("click", () => {
  const res = docSearch.step(-1);
  findCount.textContent = `${res.current} / ${res.total}`;
});
btnFindNext.addEventListener("click", () => {
  const res = docSearch.step(1);
  findCount.textContent = `${res.current} / ${res.total}`;
});
btnFindClose.addEventListener("click", closeFindBar);

quickOpenInput.addEventListener("input", () => renderQuickOpenResults(quickOpenInput.value));
quickOpenInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (quickOpenItems.length > 0) {
      quickOpenSelectedIdx = (quickOpenSelectedIdx + 1) % quickOpenItems.length;
      updateQuickOpenSelection();
    }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (quickOpenItems.length > 0) {
      quickOpenSelectedIdx =
        (quickOpenSelectedIdx - 1 + quickOpenItems.length) % quickOpenItems.length;
      updateQuickOpenSelection();
    }
  } else if (e.key === "Enter") {
    e.preventDefault();
    const chosen = quickOpenItems[quickOpenSelectedIdx];
    if (chosen) {
      quickOpenDialog.close();
      void openFileInTab(chosen.path);
    }
  }
});

/* Global Keyboard Shortcuts */
window.addEventListener("keydown", async (e) => {
  const mod = e.ctrlKey || e.metaKey;

  if (mod && !e.shiftKey && e.key.toLowerCase() === "o") {
    e.preventDefault();
    await promptOpenFile();
  } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
    e.preventDefault();
    await promptOpenFolder();
  } else if (mod && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openQuickOpen();
  } else if (mod && e.key.toLowerCase() === "f") {
    e.preventDefault();
    openFindBar();
  } else if (mod && (e.key.toLowerCase() === "b" || e.key === "\\")) {
    e.preventDefault();
    toggleSidebar();
  } else if (mod && e.key.toLowerCase() === "w") {
    e.preventDefault();
    if (activeTabId) await closeTab(activeTabId);
  } else if (mod && e.key === "Tab" && tabs.length > 1) {
    e.preventDefault();
    const idx = tabs.findIndex((t) => t.id === activeTabId);
    const nextIdx = (idx + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length;
    await switchToTab(tabs[nextIdx].id);
  } else if (e.altKey && e.key === "ArrowLeft") {
    e.preventDefault();
    await navigateHistory(-1);
  } else if (e.altKey && e.key === "ArrowRight") {
    e.preventDefault();
    await navigateHistory(1);
  } else if (mod && (e.key === "+" || e.key === "=")) {
    e.preventDefault();
    applyZoom(zoomPercent + 10);
  } else if (mod && e.key === "-") {
    e.preventDefault();
    applyZoom(zoomPercent - 10);
  } else if (mod && e.key === "0") {
    e.preventDefault();
    applyZoom(100);
  } else if (mod && e.key.toLowerCase() === "p") {
    e.preventDefault();
    window.print();
  } else if (e.key === "F11") {
    e.preventDefault();
    const win = getCurrentWindow();
    const full = await win.isFullscreen();
    await win.setFullscreen(!full);
  } else if (e.key === "Escape" && findBar.matches(":popover-open")) {
    e.preventDefault();
    closeFindBar();
  } else if (
    e.key === "?" &&
    !mod &&
    !(document.activeElement instanceof HTMLInputElement) &&
    !quickOpenDialog.open &&
    !shortcutsDialog.open
  ) {
    e.preventDefault();
    shortcutsDialog.showModal();
  }
});

/* System Color Scheme Live Sync (for Mermaid diagrams) */
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (getStoredScheme() === "system") {
    void rerenderMermaidForTheme(docContent);
  }
});

/* Bootstrap */
async function bootstrap(): Promise<void> {
  if (localStorage.getItem("folio-sidebar-hidden") === "1") {
    appShell.classList.add("sidebar-hidden");
    btnSidebar.setAttribute("aria-pressed", "false");
  }

  setupSidebarResize();
  setupDialogLightDismissFallback();
  applyZoom(zoomPercent);
  syncViewMenuButtons();
  renderRecentFiles();

  // Auto-Reload on external file changes
  await listen<string>("folio://file-changed", async (event) => {
    const changedPath = event.payload;
    const tab = activeTab();
    if (!tab || tab.path !== changedPath) return;

    try {
      const updated = await invoke<RenderedDocument>("open_markdown_file", { path: changedPath });
      tab.doc = updated;
      await renderActiveDocument(true);

      statusLive.classList.add("is-flashing");
      statusLiveText.textContent = "Aktualisiert";
      if (liveFlashTimeout) window.clearTimeout(liveFlashTimeout);
      liveFlashTimeout = window.setTimeout(() => {
        statusLive.classList.remove("is-flashing");
        statusLiveText.textContent = "Auto-Reload";
      }, 1800);
    } catch {
      // File may be mid-write; next event will succeed
    }
  });

  // Single-instance open-paths (when double-clicking another .md in Dolphin)
  await listen<string[]>("folio://open-paths", async (event) => {
    for (const p of event.payload) {
      await openPathAuto(p);
    }
  });

  // Native Tauri 2 Drag & Drop
  await getCurrentWebview().onDragDropEvent(async (event) => {
    if (event.payload.type === "enter" || event.payload.type === "over") {
      dropOverlay.hidden = false;
    } else if (event.payload.type === "leave") {
      dropOverlay.hidden = true;
    } else if (event.payload.type === "drop") {
      dropOverlay.hidden = true;
      for (const p of event.payload.paths) {
        await openPathAuto(p);
      }
    }
  });

  // Open CLI / Dolphin startup paths
  const initialPaths = await invoke<string[]>("get_initial_paths");
  if (initialPaths.length > 0) {
    for (const p of initialPaths) {
      await openPathAuto(p);
    }
  } else {
    await renderActiveDocument(false);
  }
}

void bootstrap();
