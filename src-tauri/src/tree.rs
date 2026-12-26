use serde::Serialize;
use std::path::Path;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Vec<TreeNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlatFileItem {
    pub name: String,
    pub relative_path: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSnapshot {
    pub root_path: String,
    pub root_name: String,
    pub tree: Vec<TreeNode>,
    pub flat_files: Vec<FlatFileItem>,
}

const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".svelte-kit",
    ".cache",
];

pub fn is_markdown_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "md" | "markdown" | "mdown" | "mkd" | "mkdn" | "mdx"
    )
}

fn is_ignored_dir(name: &str) -> bool {
    name.starts_with('.') || IGNORED_DIRS.contains(&name)
}

fn build_children(dir: &Path, depth: usize, max_depth: usize) -> Vec<TreeNode> {
    if depth > max_depth {
        return Vec::new();
    }

    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();

        if path.is_dir() {
            if is_ignored_dir(&name) {
                continue;
            }
            let children = build_children(&path, depth + 1, max_depth);
            if !children.is_empty() {
                dirs.push(TreeNode {
                    name,
                    path: path.to_string_lossy().into_owned(),
                    is_dir: true,
                    children,
                });
            }
        } else if is_markdown_file(&path) {
            files.push(TreeNode {
                name,
                path: path.to_string_lossy().into_owned(),
                is_dir: false,
                children: Vec::new(),
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    dirs
}

pub fn scan_folder(dir: &Path) -> Result<FolderSnapshot, String> {
    let canonical = dir
        .canonicalize()
        .map_err(|e| format!("Ordner konnte nicht geöffnet werden: {e}"))?;

    if !canonical.is_dir() {
        return Err(format!("Kein gültiger Ordner: {}", canonical.display()));
    }

    let root_name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| canonical.to_string_lossy().into_owned());

    let tree = build_children(&canonical, 0, 6);

    let mut flat_files = Vec::new();
    for entry in WalkDir::new(&canonical)
        .max_depth(7)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            if e.file_type().is_dir() {
                !is_ignored_dir(&name)
            } else {
                true
            }
        })
        .flatten()
    {
        if entry.file_type().is_file() && is_markdown_file(entry.path()) {
            let rel = entry
                .path()
                .strip_prefix(&canonical)
                .unwrap_or(entry.path())
                .to_string_lossy()
                .into_owned();
            flat_files.push(FlatFileItem {
                name: entry.file_name().to_string_lossy().into_owned(),
                relative_path: rel,
                path: entry.path().to_string_lossy().into_owned(),
            });
        }
    }

    flat_files.sort_by(|a, b| a.relative_path.to_lowercase().cmp(&b.relative_path.to_lowercase()));

    Ok(FolderSnapshot {
        root_path: canonical.to_string_lossy().into_owned(),
        root_name,
        tree,
        flat_files,
    })
}
