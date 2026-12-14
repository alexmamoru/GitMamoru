//! Watching a repository for changes made outside the application (DEC-5).
//!
//! The Git directory and every directory of the working tree that is not
//! ignored are watched with inotify. Ignored directories such as `vendor/` or
//! `node_modules/` are skipped, which keeps large repositories within the
//! kernel's watch limit. Events are debounced into one callback.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Weak};
use std::thread;
use std::time::{Duration, Instant};

use ignore::WalkBuilder;
use notify::event::{CreateKind, EventKind};
use notify::{Config, Event, EventKindMask, RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;

/// Upper bound on watched working-tree directories.
pub const MAX_WATCHED_DIRS: usize = 20_000;
/// The callback fires once events have stopped for this long...
const QUIET_PERIOD: Duration = Duration::from_millis(300);
/// ...or at the latest this long after the first event of a burst.
const MAX_DELAY: Duration = Duration::from_secs(2);

/// Watches until dropped.
pub struct RepoWatch {
    _watcher: Arc<Mutex<RecommendedWatcher>>,
    /// Some working-tree directories are not watched (limit reached or the
    /// kernel refused more watches). Changes there need a manual refresh.
    pub partial: bool,
}

struct Paths {
    root: Option<PathBuf>,
    git_dir: PathBuf,
    common_dir: PathBuf,
}

impl Paths {
    /// Whether a changed path can affect what the application shows.
    fn is_relevant(&self, path: &Path) -> bool {
        if path.extension().is_some_and(|ext| ext == "lock") {
            return false;
        }
        let in_git = |dir: &Path| path.starts_with(dir);
        let noise = ["objects", "logs", "lfs"];
        !noise.iter().any(|name| in_git(&self.common_dir.join(name)) || in_git(&self.git_dir.join(name)))
    }
}

/// Starts watching. `root` is `None` for bare repositories.
pub fn watch(
    root: Option<&Path>,
    git_dir: &Path,
    common_dir: &Path,
    on_change: impl Fn() + Send + 'static,
) -> notify::Result<RepoWatch> {
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let config = Config::default().with_event_kinds(EventKindMask::CORE);
    let watcher = Arc::new(Mutex::new(RecommendedWatcher::new(tx, config)?));
    let paths = Paths {
        root: root.map(Path::to_path_buf),
        git_dir: git_dir.to_path_buf(),
        common_dir: common_dir.to_path_buf(),
    };

    {
        let mut w = watcher.lock();
        // HEAD, index, MERGE_HEAD and other state files of this worktree.
        w.watch(git_dir, RecursiveMode::NonRecursive)?;
        // Branches and tags are shared by all worktrees of a repository.
        if common_dir != git_dir {
            w.watch(common_dir, RecursiveMode::NonRecursive)?;
        }
        let refs = common_dir.join("refs");
        if refs.is_dir() {
            w.watch(&refs, RecursiveMode::Recursive)?;
        }
    }
    let mut partial = false;
    if let Some(root) = root {
        let mut budget = MAX_WATCHED_DIRS;
        partial = !add_tree(&watcher, root, &mut budget);
    }

    let weak = Arc::downgrade(&watcher);
    thread::Builder::new()
        .name("repo-watch".into())
        .spawn(move || debounce(&rx, &paths, &weak, &on_change))
        .map_err(|err| notify::Error::generic(&err.to_string()))?;
    Ok(RepoWatch { _watcher: watcher, partial })
}

/// Watches `dir` and its non-ignored subdirectories. Returns `false` when
/// some directories could not be watched.
fn add_tree(watcher: &Mutex<RecommendedWatcher>, dir: &Path, budget: &mut usize) -> bool {
    let walker = WalkBuilder::new(dir).hidden(false).filter_entry(|entry| entry.file_name() != ".git").build();
    let mut watcher = watcher.lock();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_dir()) {
            continue;
        }
        if *budget == 0 || watcher.watch(entry.path(), RecursiveMode::NonRecursive).is_err() {
            return false;
        }
        *budget -= 1;
    }
    true
}

fn debounce(
    rx: &mpsc::Receiver<notify::Result<Event>>,
    paths: &Paths,
    watcher: &Weak<Mutex<RecommendedWatcher>>,
    on_change: &dyn Fn(),
) {
    let mut budget = MAX_WATCHED_DIRS;
    let mut handle = |event: notify::Result<Event>| -> bool {
        let Ok(event) = event else { return false };
        if let (EventKind::Create(CreateKind::Folder | CreateKind::Any), Some(root)) = (event.kind, &paths.root) {
            // Watch directories created after the start, unless ignored.
            if let Some(watcher) = watcher.upgrade() {
                for path in event.paths.iter().filter(|p| p.starts_with(root) && p.is_dir()) {
                    add_tree(&watcher, path, &mut budget);
                }
            }
        }
        event.paths.iter().any(|path| paths.is_relevant(path))
    };

    // Ends when the watcher is dropped, which closes the channel.
    while let Ok(first) = rx.recv() {
        let mut relevant = handle(first);
        let started = Instant::now();
        loop {
            let left = MAX_DELAY.saturating_sub(started.elapsed());
            if left.is_zero() {
                break;
            }
            match rx.recv_timeout(QUIET_PERIOD.min(left)) {
                Ok(event) => relevant |= handle(event),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        if relevant {
            on_change();
        }
    }
}
