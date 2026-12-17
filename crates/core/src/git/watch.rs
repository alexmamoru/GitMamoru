//! Watching a repository for changes made outside the application (DEC-5).
//!
//! The Git directory and every directory of the working tree that is not
//! ignored are watched with inotify. Ignored directories such as `vendor/` or
//! `node_modules/` are skipped, which keeps large repositories within the
//! kernel's watch limit. Events are debounced into one callback.
//!
//! macOS watches whole trees at no cost per directory, while each directory
//! added one by one restarts its event stream. There the trees are watched as
//! a whole and events from the directories Linux would skip are left out.

use std::collections::HashSet;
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

/// Trees are watched as a whole, and events are filtered.
const WHOLE_TREES: bool = cfg!(target_os = "macos");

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
    /// Whether `path` lies in a directory that is watched on its own where
    /// trees are not watched as a whole.
    fn is_watched(&self, path: &Path, tree: &HashSet<PathBuf>) -> bool {
        let Some(parent) = path.parent() else { return false };
        // macOS also reports a directory itself when something in it changes.
        // Of the Git directory and of ignored ones that says nothing.
        if path == self.git_dir
            || path == self.common_dir
            || (tree.contains(parent) && path.is_dir() && is_ignored(path))
        {
            return false;
        }
        parent == self.git_dir
            || parent == self.common_dir
            || path.starts_with(self.common_dir.join("refs"))
            || tree.contains(parent)
    }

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

    let mut tree = Tree { watcher: Arc::downgrade(&watcher), budget: MAX_WATCHED_DIRS, directories: HashSet::new() };
    if WHOLE_TREES {
        let mut w = watcher.lock();
        let mut watched: Vec<&Path> = Vec::new();
        for dir in root.into_iter().chain([git_dir, common_dir]) {
            if !watched.iter().any(|outer| dir.starts_with(outer)) {
                w.watch(dir, RecursiveMode::Recursive)?;
                watched.push(dir);
            }
        }
    } else {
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
    let partial = root.is_some_and(|root| !tree.add(root));

    thread::Builder::new()
        .name("repo-watch".into())
        .spawn(move || debounce(&rx, &paths, &mut tree, &on_change))
        .map_err(|err| notify::Error::generic(&err.to_string()))?;
    Ok(RepoWatch { _watcher: watcher, partial })
}

/// The directories of the working tree that are not ignored.
struct Tree {
    watcher: Weak<Mutex<RecommendedWatcher>>,
    budget: usize,
    /// Filled only where events must be filtered (`WHOLE_TREES`).
    directories: HashSet<PathBuf>,
}

impl Tree {
    /// Adds `dir` and its non-ignored subdirectories. Returns `false` when
    /// some directories could not be watched.
    fn add(&mut self, dir: &Path) -> bool {
        let Some(watcher) = self.watcher.upgrade() else { return true };
        let walker = WalkBuilder::new(dir).hidden(false).filter_entry(|entry| entry.file_name() != ".git").build();
        let mut watcher = watcher.lock();
        for entry in walker.flatten() {
            if !entry.file_type().is_some_and(|t| t.is_dir()) {
                continue;
            }
            if WHOLE_TREES {
                self.directories.insert(entry.into_path());
                continue;
            }
            if self.budget == 0 || watcher.watch(entry.path(), RecursiveMode::NonRecursive).is_err() {
                return false;
            }
            self.budget -= 1;
        }
        true
    }
}

/// Whether the rules of its repository ignore `dir`. Walking from `dir` itself
/// would not tell: the start of a walk is never ignored.
fn is_ignored(dir: &Path) -> bool {
    let Some(parent) = dir.parent() else { return false };
    let mut siblings = WalkBuilder::new(parent).hidden(false).max_depth(Some(1)).build().flatten();
    !siblings.any(|entry| entry.path() == dir)
}

fn debounce(rx: &mpsc::Receiver<notify::Result<Event>>, paths: &Paths, tree: &mut Tree, on_change: &dyn Fn()) {
    let mut handle = |event: notify::Result<Event>| -> bool {
        let Ok(event) = event else { return false };
        // Before new directories are added: one that is ignored stays out, and
        // its own creation was reported in its parent.
        let relevant = event
            .paths
            .iter()
            .any(|path| paths.is_relevant(path) && (!WHOLE_TREES || paths.is_watched(path, &tree.directories)));
        if let (EventKind::Create(CreateKind::Folder | CreateKind::Any), Some(root)) = (event.kind, &paths.root) {
            // Watch directories created after the start, unless ignored. What
            // lies in an ignored one does not match its rule, but its parent
            // is not among the watched ones.
            for path in event.paths.iter().filter(|p| p.starts_with(root) && p.is_dir()) {
                let known = !WHOLE_TREES || path.parent().is_some_and(|parent| tree.directories.contains(parent));
                if known && !is_ignored(path) {
                    tree.add(path);
                }
            }
        }
        relevant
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
