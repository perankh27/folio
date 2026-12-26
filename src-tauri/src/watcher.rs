use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub struct FileWatcherState {
    watcher: Option<RecommendedWatcher>,
    watched_dir: Option<PathBuf>,
    target_file: Arc<Mutex<Option<PathBuf>>>,
}

impl FileWatcherState {
    pub fn new() -> Self {
        Self {
            watcher: None,
            watched_dir: None,
            target_file: Arc::new(Mutex::new(None)),
        }
    }

    pub fn watch(&mut self, app: AppHandle, file_path: &Path) -> Result<(), String> {
        let canonical = file_path
            .canonicalize()
            .unwrap_or_else(|_| file_path.to_path_buf());
        let parent = canonical
            .parent()
            .ok_or_else(|| "Kein Elternverzeichnis für File-Watcher gefunden".to_string())?
            .to_path_buf();

        if let Ok(mut guard) = self.target_file.lock() {
            *guard = Some(canonical.clone());
        }

        // If already watching this exact parent directory, reusing the watcher avoids churn.
        if self.watched_dir.as_ref() == Some(&parent) && self.watcher.is_some() {
            return Ok(());
        }

        self.watcher = None;
        self.watched_dir = None;

        let target_ref = Arc::clone(&self.target_file);
        let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(5)));

        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            let Ok(event) = res else {
                return;
            };
            let is_relevant_kind = matches!(
                event.kind,
                EventKind::Modify(_) | EventKind::Create(_) | EventKind::Any
            );
            if !is_relevant_kind {
                return;
            }

            let target = match target_ref.lock() {
                Ok(g) => g.clone(),
                Err(_) => None,
            };
            let Some(target_path) = target else {
                return;
            };

            let target_name = target_path.file_name();
            let matches_target = event.paths.iter().any(|p| {
                p == &target_path || (target_name.is_some() && p.file_name() == target_name)
            });

            if !matches_target {
                return;
            }

            if let Ok(mut last) = last_emit.lock() {
                if last.elapsed() < Duration::from_millis(140) {
                    return;
                }
                *last = Instant::now();
            }

            let _ = app.emit(
                "folio://file-changed",
                target_path.to_string_lossy().into_owned(),
            );
        })
        .map_err(|e| format!("File-Watcher konnte nicht initialisiert werden: {e}"))?;

        watcher
            .watch(&parent, RecursiveMode::NonRecursive)
            .map_err(|e| format!("Ordner konnte nicht überwacht werden: {e}"))?;

        self.watcher = Some(watcher);
        self.watched_dir = Some(parent);
        Ok(())
    }

    pub fn clear(&mut self) {
        if let Ok(mut guard) = self.target_file.lock() {
            *guard = None;
        }
        self.watcher = None;
        self.watched_dir = None;
    }
}
