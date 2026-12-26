mod markdown;
mod tree;
mod watcher;

use markdown::{RenderedDocument, render_markdown_file};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{Response, StatusCode, header};
use tauri::{AppHandle, Emitter, Manager, State};
use tree::{FolderSnapshot, is_markdown_file, scan_folder};
use watcher::FileWatcherState;

struct AppState {
    initial_paths: Mutex<Vec<String>>,
    watcher: Mutex<FileWatcherState>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ResolvedLink {
    kind: String,
    path: Option<String>,
    anchor: Option<String>,
}

fn collect_cli_paths(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter_map(|raw| {
            let stripped = raw.strip_prefix("file://").unwrap_or(&raw);
            let decoded = urlencoding::decode(stripped)
                .map(|s| s.into_owned())
                .unwrap_or_else(|_| stripped.to_string());
            let p = PathBuf::from(&decoded);
            let abs = if p.is_absolute() { p } else { cwd.join(p) };
            let final_path = abs.canonicalize().unwrap_or(abs);
            if final_path.exists() {
                Some(final_path.to_string_lossy().into_owned())
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
fn get_initial_paths(state: State<'_, AppState>) -> Vec<String> {
    state
        .initial_paths
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn open_markdown_file(path: String) -> Result<RenderedDocument, String> {
    render_markdown_file(Path::new(&path))
}

#[tauri::command]
fn read_folder_tree(path: String) -> Result<FolderSnapshot, String> {
    scan_folder(Path::new(&path))
}

#[tauri::command]
fn is_directory(path: String) -> bool {
    Path::new(&path).is_dir()
}

#[tauri::command]
fn set_watched_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<(), String> {
    let mut guard = state
        .watcher
        .lock()
        .map_err(|_| "Watcher-Lock fehlgeschlagen".to_string())?;
    match path {
        Some(p) if !p.is_empty() => guard.watch(app, Path::new(&p)),
        _ => {
            guard.clear();
            Ok(())
        }
    }
}

#[tauri::command]
fn resolve_markdown_link(base_file: String, href: String) -> ResolvedLink {
    let trimmed = href.trim();
    if let Some(anchor) = trimmed.strip_prefix('#') {
        return ResolvedLink {
            kind: "anchor".to_string(),
            path: None,
            anchor: Some(anchor.to_string()),
        };
    }

    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("mailto:")
    {
        return ResolvedLink {
            kind: "external".to_string(),
            path: Some(trimmed.to_string()),
            anchor: None,
        };
    }

    let (path_part, anchor_part) = match trimmed.split_once('#') {
        Some((p, a)) => (p, Some(a.to_string())),
        None => (trimmed, None),
    };

    let decoded = urlencoding::decode(path_part)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| path_part.to_string());

    let base_dir = Path::new(&base_file)
        .parent()
        .unwrap_or_else(|| Path::new("/"));
    let candidate = if Path::new(&decoded).is_absolute() {
        PathBuf::from(&decoded)
    } else {
        base_dir.join(&decoded)
    };

    if let Ok(resolved) = candidate.canonicalize() {
        if resolved.is_file() && is_markdown_file(&resolved) {
            return ResolvedLink {
                kind: "markdown".to_string(),
                path: Some(resolved.to_string_lossy().into_owned()),
                anchor: anchor_part,
            };
        }
        return ResolvedLink {
            kind: "file".to_string(),
            path: Some(resolved.to_string_lossy().into_owned()),
            anchor: None,
        };
    }

    ResolvedLink {
        kind: "missing".to_string(),
        path: Some(candidate.to_string_lossy().into_owned()),
        anchor: anchor_part,
    }
}

fn is_allowed_media_extension(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "webp"
            | "svg"
            | "avif"
            | "bmp"
            | "ico"
            | "mp4"
            | "webm"
            | "ogg"
            | "mp3"
            | "wav"
            | "pdf"
    )
}

fn handle_local_asset_request(uri_path: &str) -> Response<Vec<u8>> {
    let stripped = uri_path.trim_start_matches('/');
    let decoded = match urlencoding::decode(stripped) {
        Ok(d) => d.into_owned(),
        Err(_) => {
            return Response::builder()
                .status(StatusCode::BAD_REQUEST)
                .body(Vec::new())
                .unwrap();
        }
    };

    let file_path = PathBuf::from(&decoded);
    let Ok(canonical) = file_path.canonicalize() else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap();
    };

    if !canonical.is_file() || !is_allowed_media_extension(&canonical) {
        return Response::builder()
            .status(StatusCode::FORBIDDEN)
            .body(Vec::new())
            .unwrap();
    }

    match std::fs::read(&canonical) {
        Ok(bytes) => {
            let mime = mime_guess::from_path(&canonical).first_or_octet_stream();
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime.as_ref())
                .header(header::CACHE_CONTROL, "no-cache")
                .body(bytes)
                .unwrap()
        }
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let initial_paths = collect_cli_paths(std::env::args(), &startup_cwd);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let paths = collect_cli_paths(argv, Path::new(&cwd));
            if !paths.is_empty() {
                let _ = app.emit("folio://open-paths", paths);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .register_uri_scheme_protocol("folio-local", |_ctx, request| {
            handle_local_asset_request(request.uri().path())
        })
        .manage(AppState {
            initial_paths: Mutex::new(initial_paths),
            watcher: Mutex::new(FileWatcherState::new()),
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_paths,
            open_markdown_file,
            read_folder_tree,
            is_directory,
            set_watched_file,
            resolve_markdown_link
        ])
        .run(tauri::generate_context!())
        .expect("error while running Folio");
}
