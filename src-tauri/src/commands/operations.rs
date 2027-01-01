use gitmamoru_core::error::AppError;
use gitmamoru_core::git::conflicts::{self, ConflictVersions, Side};
use gitmamoru_core::git::operations::{self, MergeMode, ResetMode, Step};
use tauri::{Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::staging::write;
use super::{absolute_path, blocking};
use crate::state::AppState;

#[tauri::command]
pub async fn op_merge(
    state: State<'_, AppState>,
    path: String,
    target: String,
    mode: MergeMode,
) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::merge(git, root, &target, mode)?)).await
}

#[tauri::command]
pub async fn op_rebase(state: State<'_, AppState>, path: String, onto: String) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::rebase(git, root, &onto)?)).await
}

#[tauri::command]
pub async fn op_cherry_pick(
    state: State<'_, AppState>,
    path: String,
    oid: String,
    merge_commit: bool,
    commit: bool,
) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::cherry_pick(git, root, &oid, merge_commit, commit)?)).await
}

/// Applies several commits, oldest first (COMMIT-5).
#[tauri::command]
pub async fn op_cherry_pick_many(
    state: State<'_, AppState>,
    path: String,
    oids: Vec<String>,
    commit: bool,
) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::cherry_pick_many(git, root, &oids, commit)?)).await
}

#[tauri::command]
pub async fn op_revert(
    state: State<'_, AppState>,
    path: String,
    oid: String,
    merge_commit: bool,
) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::revert(git, root, &oid, merge_commit)?)).await
}

/// Moves the current branch. A hard reset is confirmed in the UI first (COMMIT-9).
#[tauri::command]
pub async fn op_reset(state: State<'_, AppState>, path: String, oid: String, mode: ResetMode) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::reset(git, root, &oid, mode)?)).await
}

/// Continues, skips or aborts the operation in progress.
#[tauri::command]
pub async fn op_step(state: State<'_, AppState>, path: String, step: Step) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(operations::step(git, root, step)?)).await
}

#[tauri::command]
pub async fn conflict_versions(
    state: State<'_, AppState>,
    path: String,
    file: String,
) -> Result<ConflictVersions, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(conflicts::versions(&git, &root, &file)?)
    })
    .await
}

#[tauri::command]
pub async fn conflict_take(state: State<'_, AppState>, path: String, file: String, side: Side) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(conflicts::take(git, root, &file, side)?)).await
}

/// Saves the resolved text and marks the file resolved.
#[tauri::command]
pub async fn conflict_save(
    state: State<'_, AppState>,
    path: String,
    file: String,
    content: String,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(conflicts::save(git, root, &file, &content)?)).await
}

/// Asks where to save `patch` (named `file_name`) and writes it. Returns the
/// file written, or `None` when the user cancels.
fn save_patch<R: Runtime>(
    window: &WebviewWindow<R>,
    root: &std::path::Path,
    patch: &[u8],
    file_name: &str,
    title: String,
) -> Result<Option<String>, AppError> {
    let name = std::path::Path::new(file_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "changes.patch".into());
    let Some(target) = window
        .dialog()
        .file()
        .set_title(title)
        .set_parent(window)
        .set_directory(root)
        .set_file_name(name)
        .add_filter("Patch", &["patch", "diff"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let target = target
        .into_path()
        .map_err(|e| AppError::internal("The chosen file is not usable.").with_detail(e.to_string()))?;
    std::fs::write(&target, patch)
        .map_err(|e| AppError::internal("Could not write the patch.").with_detail(e.to_string()))?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

/// Saves the patch of a commit where the user chooses.
#[tauri::command]
pub async fn patch_save<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, AppState>,
    path: String,
    oid: String,
    file_name: String,
    title: String,
) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let patch = {
            let _guard = state.locks.read(&root);
            operations::format_patch(&git, &root, &oid)?
        };
        save_patch(&window, &root, &patch, &file_name, title)
    })
    .await
}

/// Saves a patch of uncommitted changes in some files where the user chooses.
#[tauri::command]
pub async fn patch_files_save<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
    staged: bool,
    file_name: String,
    title: String,
) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let patch = {
            let _guard = state.locks.read(&root);
            operations::files_patch(&git, &root, &files, staged)?
        };
        save_patch(&window, &root, &patch, &file_name, title)
    })
    .await
}

/// The message Git prepared for the operation in progress, if any.
#[tauri::command]
pub async fn op_message(state: State<'_, AppState>, path: String) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(operations::prepared_message(&git, &root)?)
    })
    .await
}

/// Whether a commit is on a remote branch already (rewording it needs a force push).
#[tauri::command]
pub async fn op_is_published(state: State<'_, AppState>, path: String, oid: String) -> Result<bool, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(operations::is_published(&git, &root, &oid)?)
    })
    .await
}

/// Changes the message of a commit.
#[tauri::command]
pub async fn op_reword(state: State<'_, AppState>, path: String, oid: String, message: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::reword(git, root, &oid, &message)?)).await
}

/// Deletes untracked `*.orig` files left by merge tools; returns them.
#[tauri::command]
pub async fn op_remove_orig(state: State<'_, AppState>, path: String) -> Result<Vec<String>, AppError> {
    write(&state, path, move |git, root| Ok(operations::remove_orig_files(git, root)?)).await
}

/// Would the current branch conflict with `target` (its default when `None`)?
/// `None` when there is no target or no commit yet.
#[tauri::command]
pub async fn conflict_check(
    state: State<'_, AppState>,
    path: String,
    target: Option<String>,
) -> Result<Option<gitmamoru_core::git::conflict_check::ConflictCheck>, AppError> {
    use gitmamoru_core::git::conflict_check;
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        let target = match target {
            Some(target) => target,
            None => match conflict_check::default_target(&git, &root)? {
                Some(target) => target,
                None => return Ok(None),
            },
        };
        Ok(conflict_check::check(&git, &root, &target)?)
    })
    .await
}

/// The commits an interactive rebase onto `base` would replay, oldest first (MERGE-3).
#[tauri::command]
pub async fn rebase_plan(
    state: State<'_, AppState>,
    path: String,
    base: String,
) -> Result<Vec<gitmamoru_core::git::interactive::PlanCommit>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(gitmamoru_core::git::interactive::plan(&git, &root, &base)?)
    })
    .await
}

/// Runs an interactive rebase with the plan from the UI, oldest first.
#[tauri::command]
pub async fn rebase_interactive(
    state: State<'_, AppState>,
    path: String,
    base: String,
    steps: Vec<gitmamoru_core::git::interactive::RebaseStep>,
) -> Result<bool, AppError> {
    write(&state, path, move |git, root| Ok(gitmamoru_core::git::interactive::run(git, root, &base, &steps)?)).await
}

/// What rewording a commit would rewrite, before the user confirms (COMMIT-11).
#[tauri::command]
pub async fn op_reword_impact(
    state: State<'_, AppState>,
    path: String,
    oid: String,
) -> Result<operations::RewordImpact, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(operations::reword_impact(&git, &root, &oid)?)
    })
    .await
}
