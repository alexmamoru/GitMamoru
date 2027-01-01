//! Tauri shell. It wires the window to `gitmamoru-core` and holds no logic of
//! its own: command handlers convert arguments, call the core and return.

mod bridge;
mod commands;
mod state;

use std::path::{Path, PathBuf};

use std::time::Duration;

use gitmamoru_core::app::{
    DATABASE_FILE, EVENT_ASKPASS_CLOSED, EVENT_ASKPASS_REQUEST, EVENT_TASK_UPDATED, GIT_EXECUTABLE_SETTING,
};
use gitmamoru_core::error::AppError;
use gitmamoru_core::git::askpass;
use gitmamoru_core::store::Store;
use gitmamoru_core::tasks::TaskManager;
use tauri::ipc::Invoke;
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub use bridge::run as run_bridge;

use crate::state::{AppState, detect_git};

fn open_store(data_dir: &Path) -> Result<Store, AppError> {
    std::fs::create_dir_all(data_dir)?;
    Ok(Store::open(&data_dir.join(DATABASE_FILE))?)
}

/// The Git executable chosen in the settings, if any.
fn configured_git(store: &Result<Store, AppError>) -> Option<PathBuf> {
    let settings = store.as_ref().ok()?.load_settings().ok()?;
    let value: Option<String> = serde_json::from_str(settings.get(GIT_EXECUTABLE_SETTING)?).ok()?;
    value.map(PathBuf::from)
}

/// How long a Git prompt waits for the user before the command gives up.
const PROMPT_TIMEOUT: Duration = Duration::from_secs(300);

/// The answer a connected account gives to a Git credential prompt: the
/// user name Git needs for its token, or the token as the password. Only accounts
/// of the profile the command started in count (PROF-5).
fn account_answer(state: &AppState, prompt: &str, profile: i64) -> Option<String> {
    use gitmamoru_core::providers::accounts::{GitPrompt, account_for_prompt, git_username};
    let accounts = state.store().ok()?.list_accounts(profile).ok()?;
    let (account, kind) = account_for_prompt(prompt, &accounts)?;
    match kind {
        GitPrompt::Username => Some(git_username(account).to_owned()),
        GitPrompt::Password => {
            let token = state.secrets.get(&account.secret_ref, account.storage).ok()??;
            Some(token.expose().to_owned())
        }
    }
}

/// Serves Git and SSH prompts: each becomes an `askpass-request` event and
/// waits for `askpass_answer`. Without the socket, remote commands still run
/// with SSH keys and credential helpers; prompts then simply fail.
fn start_askpass<R: Runtime>(handle: &AppHandle<R>, state: &AppState) {
    let runtime = gitmamoru_core::platform::runtime_dir();
    let Ok(executable) = std::env::current_exe() else { return };
    let handle = handle.clone();
    let prompts = state.prompts.clone();
    let accounts = state.clone();
    let served = askpass::serve(&runtime, executable, move |request| {
        // Git over HTTPS to a server with a connected account uses
        // that account, as in the reference: no question is shown. The token
        // goes to the Git process only, never to the window.
        if let Some(answer) =
            account_answer(&accounts, &request.prompt, request.profile.unwrap_or_else(|| accounts.profile_id()))
        {
            return Some(answer);
        }
        if request.quiet {
            return None;
        }
        let (sender, receiver) = std::sync::mpsc::channel();
        let id = request.id;
        prompts.lock().insert(id, sender);
        let _ = handle.emit(EVENT_ASKPASS_REQUEST, request);
        let answer = receiver.recv_timeout(PROMPT_TIMEOUT).ok().flatten();
        prompts.lock().remove(&id);
        let _ = handle.emit(EVENT_ASKPASS_CLOSED, id);
        answer
    });
    match served {
        Ok(env) => {
            let _ = state.askpass.set(env);
        }
        Err(err) => eprintln!("askpass is unavailable: {err}"),
    }
}

/// Every command of the application, for its window and for the bridge.
fn commands<R: Runtime>() -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        commands::app::app_info,
        #[cfg(feature = "window")]
        commands::menu::menu_set,
        #[cfg(feature = "window")]
        commands::menu::window_theme,
        #[cfg(feature = "window")]
        commands::menu::window_zoom,
        commands::settings::settings_load,
        commands::settings::settings_set,
        commands::locales::locales_load_user,
        commands::git::git_info,
        commands::git::git_configure,
        commands::git::identity_get,
        commands::git::identity_set,
        commands::profiles::profiles_list,
        commands::profiles::profile_create,
        commands::profiles::profile_update,
        commands::profiles::profile_activate,
        commands::profiles::profile_delete,
        commands::profiles::profile_move_repository,
        #[cfg(feature = "window")]
        commands::dialogs::pick_ssh_key,
        commands::repositories::repos_list,
        commands::repositories::repos_forget,
        commands::repositories::repos_set_favorite,
        commands::repositories::repos_set_group,
        commands::repositories::repo_groups_list,
        commands::repositories::repo_group_create,
        commands::repositories::repo_group_rename,
        commands::repositories::repo_group_delete,
        commands::repositories::repo_open,
        commands::repositories::repo_snapshot,
        commands::repositories::repo_summary,
        commands::repositories::repos_clear_recent,
        commands::repositories::repo_remotes,
        commands::repositories::repo_config,
        commands::repositories::repo_init,
        commands::repositories::repo_clone,
        commands::repositories::task_cancel,
        commands::repositories::tasks_running,
        commands::repositories::tabs_save,
        commands::repositories::tabs_load,
        commands::repositories::watch_start,
        commands::repositories::watch_stop,
        #[cfg(feature = "window")]
        commands::dialogs::pick_directory,
        commands::system::open_url,
        commands::system::browsers_list,
        commands::locales::system_date_locale,
        commands::writer::agent_write,
        commands::graph::graph_open,
        commands::graph::graph_has_commit_graph,
        commands::graph::graph_write_commit_graph,
        commands::graph::graph_rows,
        commands::graph::graph_find,
        commands::graph::graph_locate,
        commands::graph::graph_trace_branch,
        commands::graph::graph_close,
        commands::graph::commit_details,
        commands::branches::branch_create,
        commands::branches::branch_checkout,
        commands::branches::branch_fast_forward,
        commands::branches::branch_checkout_remote,
        commands::branches::branch_checkout_detached,
        commands::branches::branch_rename,
        commands::branches::branch_delete,
        commands::branches::branch_set_upstream,
        commands::diff::diff_file,
        commands::diff::diff_apply,
        commands::diff::file_image,
        commands::staging::stage_paths,
        commands::staging::unstage_paths,
        commands::staging::stage_all,
        commands::staging::unstage_all,
        commands::staging::discard_paths,
        commands::staging::ignore_add,
        commands::staging::file_delete,
        commands::staging::file_open,
        commands::stash::stash_list,
        commands::stash::stash_push,
        commands::stash::stash_apply,
        commands::stash::stash_pop,
        commands::stash::stash_drop,
        commands::tags::tag_create,
        commands::tags::tag_delete,
        commands::tags::tag_details,
        commands::tags::tag_push,
        commands::tags::tag_delete_remote,
        commands::operations::op_merge,
        commands::operations::op_rebase,
        commands::operations::op_cherry_pick,
        commands::operations::op_cherry_pick_many,
        commands::operations::op_revert,
        commands::operations::op_reset,
        commands::operations::op_step,
        commands::operations::conflict_versions,
        commands::operations::conflict_take,
        commands::operations::conflict_save,
        #[cfg(feature = "window")]
        commands::dialogs::patch_save,
        #[cfg(feature = "window")]
        commands::dialogs::patch_files_save,
        commands::operations::op_message,
        commands::operations::op_is_published,
        commands::operations::op_reword,
        commands::operations::op_reword_impact,
        commands::operations::op_remove_orig,
        commands::operations::conflict_check,
        commands::operations::rebase_plan,
        commands::operations::rebase_interactive,
        commands::undo::undo_snapshot,
        commands::undo::undo_finish,
        commands::undo::undo_restore,
        commands::undo::undo_files_snapshot,
        commands::undo::undo_files_restore,
        commands::worktrees::worktree_list,
        commands::worktrees::worktree_add,
        commands::worktrees::worktree_remove,
        commands::worktrees::worktree_prune,
        commands::history::commits_present,
        commands::history::merge_preview,
        commands::history::file_history,
        commands::history::file_annotate,
        commands::history::file_blame,
        commands::history::file_version_open,
        commands::history::compare_refs,
        commands::history::file_read_text,
        commands::history::file_write_text,
        commands::terminal::terminal_open,
        commands::terminal::terminal_write,
        commands::terminal::terminal_resize,
        commands::terminal::terminal_close,
        commands::terminal::terminal_agent_status,
        commands::updates::update_check,
        commands::updates::update_download,
        commands::updates::update_install,
        commands::updates::update_installed,
        commands::updates::app_restart,
        commands::hosting::hosting_accounts,
        commands::hosting::hosting_keyring_available,
        commands::hosting::hosting_account_add,
        commands::hosting::hosting_account_status,
        commands::hosting::hosting_account_remove,
        commands::hosting::hosting_avatar,
        commands::hosting::hosting_author_avatar,
        commands::hosting::hosting_merge_requests,
        commands::hosting::hosting_merge_request,
        commands::hosting::hosting_mr_commits,
        commands::hosting::hosting_mr_files,
        commands::hosting::hosting_mr_head_files,
        commands::hosting::hosting_mr_create,
        commands::hosting::hosting_mr_update,
        commands::hosting::hosting_mr_set_open,
        commands::hosting::hosting_mr_approve,
        commands::hosting::hosting_mr_merge,
        commands::hosting::hosting_project_labels,
        commands::hosting::hosting_project_users,
        commands::hosting::hosting_issues,
        commands::hosting::hosting_issue,
        commands::hosting::hosting_issue_notes,
        commands::hosting::hosting_issue_note_add,
        commands::hosting::hosting_issue_create,
        commands::hosting::hosting_issue_update,
        commands::hosting::hosting_issue_set_open,
        commands::hosting::hosting_pipelines,
        commands::hosting::hosting_pipeline,
        commands::hosting::hosting_job_log,
        commands::hosting::hosting_pipeline_run,
        commands::hosting::hosting_pipeline_action,
        commands::hosting::hosting_job_action,
        commands::hosting::hosting_releases,
        commands::hosting::hosting_release,
        commands::hosting::hosting_release_create,
        commands::hosting::hosting_projects,
        commands::hosting::hosting_groups,
        commands::hosting::hosting_group_projects,
        commands::hosting::hosting_project,
        commands::hosting::hosting_repo,
        commands::staging::commit_create,
        commands::staging::commit_last_message,
        commands::sync::remote_fetch,
        commands::sync::remote_pull,
        commands::sync::remote_pull_branch,
        commands::sync::remote_push,
        commands::sync::remote_branch_delete,
        commands::sync::remote_add,
        commands::sync::remote_set_url,
        commands::sync::remote_rename,
        commands::sync::remote_remove,
        commands::sync::askpass_answer,
    ]
}

/// Opens the database, finds Git and starts what the commands need.
fn start_backend<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let data_dir = app.path().app_data_dir()?;
    let store = open_store(&data_dir);
    let git = detect_git(configured_git(&store).as_deref());
    let handle = app.clone();
    let tasks = TaskManager::new(move |snapshot| {
        // Only fails while the window is closing.
        let _ = handle.emit(EVENT_TASK_UPDATED, snapshot);
    });
    let state = AppState::new(store, git, tasks, data_dir.join("profiles"));
    start_askpass(app, &state);
    app.manage(state);
    Ok(())
}

/// Started by Git or SSH as the askpass program: answers the prompt and ends
/// the process. Returns otherwise. Called first in `main`.
pub fn answer_git_prompt() {
    if std::env::var_os(askpass::SOCKET_VAR).is_some() {
        let prompt = std::env::args().nth(1).unwrap_or_default();
        std::process::exit(askpass::client(&prompt));
    }
}

/// Moves settings and data saved under an earlier application identifier,
/// before Tauri or WebKit open anything in those directories.
pub fn migrate_user_data() {
    use gitmamoru_core::identity::{Migration, migrate_dir, xdg_base_dirs};
    for base in xdg_base_dirs() {
        match migrate_dir(&base) {
            Ok(Migration::Moved { from, to }) => eprintln!("moved {} to {}", from.display(), to.display()),
            Ok(Migration::None) => {}
            Err(err) => eprintln!("could not move old data in {}: {err}", base.display()),
        }
    }
}

#[cfg(feature = "window")]
pub fn run() {
    commands::updates::remember_executable();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .on_menu_event(|app, event| commands::menu::chosen(app, &event))
        .setup(|app| {
            start_backend(app.handle())?;
            Ok(())
        })
        .invoke_handler(commands())
        .run(tauri::generate_context!())
        .expect("failed to start GitMamoru");
}
