use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock, mpsc};

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::Git;
use gitmamoru_core::git::askpass::AskpassEnv;
use gitmamoru_core::git::detect::{self, GitInfo};
use gitmamoru_core::git::profile::{self, ProfileEnv};
use gitmamoru_core::git::session::GraphSession;
use gitmamoru_core::git::watch::RepoWatch;
use gitmamoru_core::store::Store;
use gitmamoru_core::store::profiles::Profile;
use gitmamoru_core::tasks::{RepoLocks, TaskManager};
use parking_lot::{Mutex, MutexGuard, RwLock};

/// The Git executable in use, or why there is none.
struct GitSlot {
    git: Option<Arc<Git>>,
    status: Result<GitInfo, AppError>,
}

/// The profile in use and what it gives to Git, or why that failed: commits
/// must not go out under another identity than the one chosen.
struct ProfileSlot {
    id: i64,
    env: Result<Option<ProfileEnv>, AppError>,
}

/// State shared by all command handlers. Cloning is cheap: every field is shared.
#[derive(Clone)]
pub struct AppState {
    /// The application database, or the reason it could not be opened. The
    /// window still starts in that case so the failure is shown to the user.
    store: Arc<Result<Mutex<Store>, AppError>>,
    git: Arc<RwLock<GitSlot>>,
    profile: Arc<RwLock<ProfileSlot>>,
    /// Where the Git configuration of profiles is written.
    pub profiles_dir: Arc<PathBuf>,
    pub tasks: Arc<TaskManager>,
    pub locks: Arc<RepoLocks>,
    /// Held by what talks to a remote, for as long as the network takes:
    /// apart from `locks`, so the repository can be read and changed meanwhile.
    pub remote_locks: Arc<RepoLocks>,
    pub watches: Arc<Mutex<HashMap<String, RepoWatch>>>,
    pub graphs: Arc<Mutex<GraphSessions>>,
    /// Environment of remote commands; unset when the askpass socket could not be created.
    pub askpass: Arc<OnceLock<AskpassEnv>>,
    /// Prompts waiting for the user, by id.
    pub prompts: Arc<Mutex<HashMap<u32, mpsc::Sender<Option<String>>>>>,
    /// Embedded terminals, by id.
    pub terminals: Arc<Mutex<crate::commands::terminal::Terminals>>,
    /// Provider tokens: Secret Service items and session-only ones (GL-SEC).
    pub secrets: Arc<gitmamoru_core::security::secrets::Secrets>,
}

/// Open commit graphs, at most one per repository.
#[derive(Default)]
pub struct GraphSessions {
    next_id: u32,
    sessions: HashMap<u32, (String, Arc<Mutex<GraphSession>>)>,
}

impl GraphSessions {
    /// Registers a session for `path`, closing the previous one of that repository.
    pub fn insert(&mut self, path: String, session: GraphSession) -> u32 {
        self.sessions.retain(|_, (p, _)| *p != path);
        self.next_id = self.next_id.wrapping_add(1);
        self.sessions.insert(self.next_id, (path, Arc::new(Mutex::new(session))));
        self.next_id
    }

    pub fn get(&self, id: u32) -> Option<Arc<Mutex<GraphSession>>> {
        self.sessions.get(&id).map(|(_, session)| Arc::clone(session))
    }

    pub fn remove(&mut self, id: u32) {
        self.sessions.remove(&id);
    }
}

/// Finds and checks a Git executable: the configured one, or `git` from `PATH`.
pub fn detect_git(configured: Option<&Path>) -> Result<(Git, GitInfo), AppError> {
    let git = Git::new(detect::locate(configured)?);
    let info = detect::inspect(&git)?;
    Ok((git, info))
}

impl AppState {
    pub fn new(
        store: Result<Store, AppError>,
        git: Result<(Git, GitInfo), AppError>,
        tasks: Arc<TaskManager>,
        profiles_dir: PathBuf,
    ) -> Self {
        let slot = match git {
            Ok((git, info)) => GitSlot { git: Some(Arc::new(git)), status: Ok(info) },
            Err(error) => GitSlot { git: None, status: Err(error) },
        };
        let active = store.as_ref().ok().and_then(|store| store.active_profile().ok());
        let state = Self {
            store: Arc::new(store.map(Mutex::new)),
            git: Arc::new(RwLock::new(slot)),
            profile: Arc::new(RwLock::new(ProfileSlot { id: 0, env: Ok(None) })),
            profiles_dir: Arc::new(profiles_dir),
            tasks,
            locks: Arc::default(),
            remote_locks: Arc::default(),
            watches: Arc::default(),
            graphs: Arc::default(),
            askpass: Arc::default(),
            prompts: Arc::default(),
            terminals: Arc::default(),
            secrets: Arc::default(),
        };
        if let Some(active) = active {
            let env = state.profile_env_of(&active);
            *state.profile.write() = ProfileSlot { id: active.id, env: env.map(Some) };
        }
        state
    }

    fn profile_env_of(&self, profile: &Profile) -> Result<ProfileEnv, AppError> {
        profile::prepare(profile, &self.profiles_dir, &profile::user_config_files()).map_err(|err| {
            AppError::internal("The Git settings of the profile could not be written.").with_detail(err.to_string())
        })
    }

    /// Runs Git for `profile` from now on.
    pub fn use_profile(&self, profile: &Profile) -> Result<(), AppError> {
        let env = self.profile_env_of(profile)?;
        *self.profile.write() = ProfileSlot { id: profile.id, env: Ok(Some(env)) };
        Ok(())
    }

    pub fn profile_id(&self) -> i64 {
        self.profile.read().id
    }

    /// What the profile in use gives to Git commands, terminals and agents.
    pub fn profile_env(&self) -> Result<Option<ProfileEnv>, AppError> {
        self.profile.read().env.clone()
    }

    pub fn store(&self) -> Result<MutexGuard<'_, Store>, AppError> {
        match &*self.store {
            Ok(store) => Ok(store.lock()),
            Err(err) => Err(err.clone()),
        }
    }

    /// Git for the profile in use, or the error explaining why it is not usable.
    pub fn git(&self) -> Result<Arc<Git>, AppError> {
        let slot = self.git.read();
        match (&slot.git, &slot.status) {
            (Some(git), _) => Ok(Arc::new(Git::clone(git).with_profile(self.profile_env()?))),
            (None, Err(err)) => Err(err.clone()),
            (None, Ok(_)) => Err(AppError::internal("Git is not configured.")),
        }
    }

    pub fn git_status(&self) -> Result<GitInfo, AppError> {
        self.git.read().status.clone()
    }

    pub fn set_git(&self, git: Git, info: GitInfo) {
        *self.git.write() = GitSlot { git: Some(Arc::new(git)), status: Ok(info) };
    }
}
