<p align="center">
  <img src="assets/folio.svg" alt="Folio Logo" width="84" height="84" />
</p>

<h1 align="center">Folio</h1>

<p align="center">
  <strong>Calm, Fast, Native Offline Markdown Reader</strong><br />
  <em>Inspired by Typora's clean reading experience — built with Rust &amp; Tauri 2, 100% local and offline.</em>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://github.com/perankh27/folio/actions/workflows/ci.yml"><img src="https://github.com/perankh27/folio/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/perankh27/folio/releases"><img src="https://img.shields.io/github/v/release/perankh27/folio?include_prereleases" alt="Latest Release" /></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.de.md">Deutsch</a>
</p>

---

## Features

- **Native & Lightweight:** Built with **Rust** (`comrak` GFM + `ammonia` HTML sanitizer + `notify` file watcher) and **Tauri 2** — instant startup, minimal memory footprint, 100% offline.
- **Calm Reading Themes:** Automatic light/dark adaptation with **Breeze (KDE)**, **GitHub**, **Newsprint**, and **Nord** themes.
- **Outline & Folder Tree:** Live table of contents with scroll tracking, plus a folder sidebar and **Quick Open (`Ctrl+K`)** for navigating entire documentation repositories.
- **Live Auto-Reload:** Watches the active file on disk and reloads seamlessly while preserving your scroll position as you edit externally.
- **Tabs & Local Link History:** Navigate relative `.md` cross-links across tabs with back/forward history (`Alt+←` / `Alt+→`); relative images and media resolve automatically.
- **Offline Rich Rendering:** Built-in **Mermaid** diagrams, **KaTeX** math formulas, **highlight.js** syntax highlighting, GitHub-style alerts (`[!NOTE]`, `[!TIP]`), task lists, and clean print/PDF export (`Ctrl+P`).

---

## Architecture

```mermaid
flowchart LR
    D["File Manager / CLI"] --> B["Folio (Rust + Tauri 2)"]
    B --> P["comrak GFM + ammonia"]
    B --> W["notify File Watcher"]
    P --> V["WebView Reader"]
    W -->|"Auto-Reload"| V
    V --> M["Mermaid · KaTeX · highlight.js"]
```

---

## Download & Install

1. Download the latest installer for **Linux** (`.AppImage` / `.deb` / `.rpm`), **Windows** (`.msi` / `.exe`), or **macOS** (Apple Silicon & Intel `.dmg`) from the [GitHub Releases](https://github.com/perankh27/folio/releases) page.
2. Open any `.md` file or folder via the app, drag & drop, or from your terminal (`folio README.md`).

> **First-launch note (macOS & Windows):** Community releases are currently unsigned.
> - **macOS (Gatekeeper):** After dragging `Folio.app` into `/Applications`, run `xattr -cr /Applications/Folio.app` once (or allow it in *System Settings → Privacy & Security → Open Anyway*).
> - **Windows (SmartScreen):** Click **More info → Run anyway** on the first launch.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+O` | Open Markdown file |
| `Ctrl+Shift+O` | Open folder |
| `Ctrl+K` | Quick Open file in folder |
| `Ctrl+F` | Find in document |
| `Ctrl+B` | Toggle outline / folder sidebar |
| `Alt+←` / `Alt+→` | Link navigation history back / forward |
| `Ctrl+P` | Print / Save as PDF |
| `F11` | Fullscreen reading mode |

---

## Build from Source

Prerequisites: **Rust** (`stable`), **Node.js 22**, and **pnpm** (on Linux additionally WebKitGTK 4.1 headers, e.g. Fedora: `sudo dnf install webkit2gtk4.1-devel librsvg2-devel libappindicator-gtk3-devel`).

```bash
git clone https://github.com/perankh27/folio.git
cd folio
pnpm install

# Run in development mode
pnpm tauri dev

# Build release bundles
pnpm tauri build

# Optional: local Linux user install (~/.local/bin/folio + .desktop MIME handler)
./install.sh --rebuild
```

---

## License

Folio is open-source software licensed under the **[MIT License](LICENSE)**.
