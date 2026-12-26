---
title: Folio — Nativer Offline-Markdown-Reader
author: Per-Ankh
tags: Linux, KDE, Markdown, Tauri, Rust
---

<p align="center">
  <img src="assets/folio.svg" alt="Folio Logo" width="84" height="84" />
</p>

<h1 align="center">Folio</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>Deutsch</strong>
</p>

Ein ruhiger, schneller, nativer **Markdown-Reader** (für Linux / KDE Plasma, Windows & macOS) — inspiriert vom klaren Lesegefühl von Typora, komplett lokal und 100 % offline.

> [!TIP]
> Drücke `Strg+B` für die Gliederung/Dateien-Seitenleiste, `Strg+F` zum Suchen, `Strg+K` für die Schnellöffnung im Ordner und `F11` für den Vollbild-Lesemodus.

## Features auf einen Blick

- [x] **KDE-Breeze-Design** mit automatischem Hell-/Dunkel-Abgleich (plus *GitHub*, *Newsprint* & *Nord*)
- [x] **Gliederung (Outline)** mit aktivem Scroll-Tracking und klickbaren Sprungmarken
- [x] **Ordner-Dateibaum & Schnellöffnung (`Strg+K`)** für ganze Doku-Repositories
- [x] **Live Auto-Reload** mit erhaltener Scroll-Position bei Änderungen im Editor
- [x] **Tabs & Link-Verlauf** (`Alt+←` / `Alt+→`) für lokale `.md`-Querverweise
- [x] **Offline Mermaid-Diagramme, KaTeX-Mathematik & Syntax-Highlighting**

## Download & Installation

Fertige Pakete für **Linux** (`.AppImage` / `.deb` / `.rpm`), **Windows** (`.msi` / `.exe`) und **macOS** (Apple Silicon & Intel `.dmg`) gibt es auf der [GitHub-Releases-Seite](https://github.com/perankh27/folio/releases).

> **Hinweis beim ersten Start (macOS & Windows):** Community-Builds sind aktuell nicht kostenpflichtig code-signiert.
> - **macOS (Gatekeeper):** Nach dem Kopieren von `Folio.app` in `/Applications` einmalig `xattr -cr /Applications/Folio.app` ausführen (oder unter *Systemeinstellungen → Datenschutz & Sicherheit → Dennoch öffnen*).
> - **Windows (SmartScreen):** Auf **Weitere Informationen → Trotzdem ausführen** klicken.

## Architektur-Diagramm (Mermaid)

```mermaid
flowchart LR
    D["Dateimanager / CLI"] --> B["Folio (Rust + Tauri 2)"]
    B --> P["comrak GFM + ammonia"]
    B --> W["notify File Watcher"]
    P --> V["WebView Reader"]
    W -->|"Auto-Reload"| V
    V --> M["Mermaid · KaTeX · highlight.js"]
```

## Mathematik (KaTeX)

Inline-Formeln wie $E = mc^2$ oder $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ sowie abgesetzte Gleichungen:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

## Code & Tastenkürzel

```rust
fn main() {
    println!("Willkommen bei Folio!");
}
```

| Kürzel | Aktion |
| :--- | :--- |
| `Strg+O` | Markdown-Datei öffnen |
| `Strg+Umschalt+O` | Ordner öffnen |
| `Strg+K` | Schnellöffnung im Ordner |
| `Strg+F` | Im Dokument suchen |
| `Strg+B` | Seitenleiste ein-/ausblenden |
| `Alt+←` / `Alt+→` | Link-Verlauf zurück / vor |
| `Strg+P` | Drucken / als PDF speichern |
| `F11` | Vollbild-Lesemodus |

## Selbst bauen (Linux / Fedora)

```bash
git clone https://github.com/perankh27/folio.git
cd folio
pnpm install
pnpm tauri dev

# Lokale Benutzerinstallation unter Linux (~/.local/bin/folio + .desktop-MIME-Verknüpfung):
./install.sh --rebuild
```

> [!NOTE]
> Relative Bilder und lokale `.md`-Links werden direkt relativ zur geöffneten Datei aufgelöst. Externe Links öffnen sich in deinem Standardbrowser.

## Lizenz

[MIT License](LICENSE)
