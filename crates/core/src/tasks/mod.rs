//! Background tasks and per-repository locking (EXEC-9, SEC-9, SEC-10).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use parking_lot::lock_api::{ArcRwLockReadGuard, ArcRwLockWriteGuard};
use parking_lot::{Mutex, RawRwLock, RwLock};
use serde::Serialize;
use ts_rs::TS;

use crate::error::{AppError, ErrorCode};
use crate::git::CancelToken;
use crate::git::progress::Progress;

/// Minimum time between two progress notifications of one task.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TaskKind {
    Clone,
    Fetch,
    Pull,
    Push,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TaskState {
    Running,
    Succeeded,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TaskSnapshot {
    pub id: u32,
    pub kind: TaskKind,
    /// What the task works on, e.g. the clone destination.
    pub target: String,
    pub state: TaskState,
    pub progress: Option<Progress>,
    pub error: Option<AppError>,
    /// Cancellation was requested and the task is stopping.
    pub cancelling: bool,
}

/// Handed to the work of a task.
pub struct TaskContext {
    pub cancel: CancelToken,
    id: u32,
    manager: Arc<TaskManager>,
    last_report: Mutex<Option<(Instant, Progress)>>,
}

impl TaskContext {
    pub fn progress(&self, progress: Progress) {
        let mut last = self.last_report.lock();
        let due = match &*last {
            None => true,
            Some((at, previous)) => previous.phase != progress.phase || at.elapsed() >= PROGRESS_INTERVAL,
        };
        if due && last.as_ref().is_none_or(|(_, previous)| *previous != progress) {
            *last = Some((Instant::now(), progress.clone()));
            self.manager.update(self.id, |task| task.progress = Some(progress));
        }
    }
}

type Publisher = Box<dyn Fn(&TaskSnapshot) + Send + Sync>;

pub struct TaskManager {
    tasks: Mutex<HashMap<u32, (TaskSnapshot, CancelToken)>>,
    next_id: AtomicU32,
    publish: Publisher,
}

impl TaskManager {
    /// `publish` receives every change of every task, from any thread.
    pub fn new(publish: impl Fn(&TaskSnapshot) + Send + Sync + 'static) -> Arc<Self> {
        Arc::new(Self { tasks: Mutex::new(HashMap::new()), next_id: AtomicU32::new(1), publish: Box::new(publish) })
    }

    /// Runs `work` on its own thread and returns the task id at once.
    pub fn start(
        self: &Arc<Self>,
        kind: TaskKind,
        target: String,
        work: impl FnOnce(&TaskContext) -> Result<(), AppError> + Send + 'static,
    ) -> u32 {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let cancel = CancelToken::new();
        let snapshot = TaskSnapshot {
            id,
            kind,
            target,
            state: TaskState::Running,
            progress: None,
            error: None,
            cancelling: false,
        };
        self.tasks.lock().insert(id, (snapshot.clone(), cancel.clone()));
        (self.publish)(&snapshot);

        let context = TaskContext { cancel, id, manager: Arc::clone(self), last_report: Mutex::new(None) };
        thread::spawn(move || {
            let result = work(&context);
            context.manager.finish(context.id, result);
        });
        id
    }

    /// Asks a running task to stop. Returns `false` for unknown tasks.
    pub fn cancel(&self, id: u32) -> bool {
        let token = self.tasks.lock().get(&id).map(|(_, token)| token.clone());
        let Some(token) = token else { return false };
        token.cancel();
        self.update(id, |task| task.cancelling = true);
        true
    }

    /// Tasks that are still running.
    pub fn running(&self) -> Vec<TaskSnapshot> {
        self.tasks.lock().values().map(|(task, _)| task.clone()).collect()
    }

    fn update(&self, id: u32, change: impl FnOnce(&mut TaskSnapshot)) {
        let snapshot = {
            let mut tasks = self.tasks.lock();
            let Some((task, _)) = tasks.get_mut(&id) else {
                return;
            };
            change(task);
            task.clone()
        };
        (self.publish)(&snapshot);
    }

    fn finish(&self, id: u32, result: Result<(), AppError>) {
        let Some((mut task, _)) = self.tasks.lock().remove(&id) else {
            return;
        };
        task.cancelling = false;
        match result {
            Ok(()) => task.state = TaskState::Succeeded,
            Err(error) if error.code == ErrorCode::Cancelled => task.state = TaskState::Cancelled,
            Err(error) => {
                task.state = TaskState::Failed;
                task.error = Some(error);
            }
        }
        (self.publish)(&task);
    }
}

pub type ReadGuard = ArcRwLockReadGuard<RawRwLock, ()>;
pub type WriteGuard = ArcRwLockWriteGuard<RawRwLock, ()>;

/// One read/write lock per repository: reads run in parallel, a write waits
/// for all other operations on the same repository and blocks new ones.
#[derive(Default)]
pub struct RepoLocks {
    locks: Mutex<HashMap<PathBuf, Arc<RwLock<()>>>>,
}

impl RepoLocks {
    fn lock_for(&self, key: &Path) -> Arc<RwLock<()>> {
        Arc::clone(self.locks.lock().entry(key.to_path_buf()).or_default())
    }

    pub fn read(&self, key: &Path) -> ReadGuard {
        self.lock_for(key).read_arc()
    }

    pub fn write(&self, key: &Path) -> WriteGuard {
        self.lock_for(key).write_arc()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;

    fn manager() -> (Arc<TaskManager>, mpsc::Receiver<TaskSnapshot>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        (TaskManager::new(move |snapshot| tx.lock().send(snapshot.clone()).unwrap()), rx)
    }

    fn until_done(rx: &mpsc::Receiver<TaskSnapshot>) -> Vec<TaskSnapshot> {
        let mut seen = Vec::new();
        loop {
            let snapshot = rx.recv_timeout(Duration::from_secs(5)).expect("task did not finish");
            let done = snapshot.state != TaskState::Running;
            seen.push(snapshot);
            if done {
                return seen;
            }
        }
    }

    #[test]
    fn reports_start_progress_and_success() {
        let (manager, rx) = manager();
        let id = manager.start(TaskKind::Clone, "/t".into(), |ctx| {
            ctx.progress(Progress { phase: "Receiving".into(), percent: Some(10) });
            ctx.progress(Progress { phase: "Receiving".into(), percent: Some(10) });
            Ok(())
        });
        let seen = until_done(&rx);
        assert!(seen.iter().all(|s| s.id == id));
        assert_eq!(seen.first().unwrap().state, TaskState::Running);
        assert_eq!(seen.iter().filter(|s| s.progress.is_some() && s.state == TaskState::Running).count(), 1);
        assert_eq!(seen.last().unwrap().state, TaskState::Succeeded);
        assert!(manager.running().is_empty());
    }

    #[test]
    fn cancellation_and_failure() {
        let (manager, rx) = manager();
        let id = manager.start(TaskKind::Clone, "/t".into(), |ctx| {
            while !ctx.cancel.is_cancelled() {
                thread::sleep(Duration::from_millis(5));
            }
            Err(AppError::new(ErrorCode::Cancelled, "cancelled"))
        });
        assert!(manager.cancel(id));
        assert!(!manager.cancel(9999));
        let seen = until_done(&rx);
        assert!(seen.iter().any(|s| s.cancelling));
        assert_eq!(seen.last().unwrap().state, TaskState::Cancelled);

        manager.start(TaskKind::Clone, "/t".into(), |_| Err(AppError::internal("boom")));
        let last = until_done(&rx).pop().unwrap();
        assert_eq!(last.state, TaskState::Failed);
        assert_eq!(last.error.unwrap().message, "boom");
    }

    #[test]
    fn write_lock_excludes_readers_of_the_same_repository_only() {
        let locks = Arc::new(RepoLocks::default());
        let writer = locks.write(Path::new("/a"));
        let _other = locks.read(Path::new("/b"));
        let (tx, rx) = mpsc::channel();
        let shared = Arc::clone(&locks);
        let reader = thread::spawn(move || {
            let _guard = shared.read(Path::new("/a"));
            tx.send(()).unwrap();
        });
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err(), "reader ran during a write");
        drop(writer);
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        reader.join().unwrap();
    }
}
