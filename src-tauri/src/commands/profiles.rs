//! Profiles (PROF-1..7): separate tabs, dashboards and accounts, each with an
//! optional commit identity and SSH key.

use std::path::Path;

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::{config, profile};
use gitmamoru_core::providers::accounts;
use gitmamoru_core::store::profiles::{Profile, ProfileFields, ProfileList};
use tauri::{Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::blocking;
use crate::state::AppState;

/// Checks what a profile gives to Git and the key file it names.
fn checked(mut fields: ProfileFields) -> Result<ProfileFields, AppError> {
    for value in [&fields.user_name, &fields.user_email].into_iter().flatten() {
        config::validate(value.trim())?;
    }
    fields.ssh_key = match fields.ssh_key.as_deref().map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Some(profile::check_ssh_key(key)?),
        None => None,
    };
    Ok(fields)
}

#[tauri::command]
pub async fn profiles_list(state: State<'_, AppState>) -> Result<ProfileList, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_profiles()?)).await
}

#[tauri::command]
pub async fn profile_create(state: State<'_, AppState>, fields: ProfileFields) -> Result<Profile, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let fields = checked(fields)?;
        Ok(state.store()?.create_profile(&fields)?)
    })
    .await
}

/// Changes a profile. New Git commands use the new identity and key at once;
/// open terminals keep the key's file name, whose contents follow.
#[tauri::command]
pub async fn profile_update(state: State<'_, AppState>, id: i64, fields: ProfileFields) -> Result<Profile, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let fields = checked(fields)?;
        let updated = state.store()?.update_profile(id, &fields)?;
        if state.profile_id() == id {
            state.use_profile(&updated)?;
        }
        Ok(updated)
    })
    .await
}

/// Switches to a profile. Running tasks keep the profile they started with.
#[tauri::command]
pub async fn profile_activate(state: State<'_, AppState>, id: i64) -> Result<Profile, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let found = state
            .store()?
            .profile(id)?
            .ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "There is no such profile."))?;
        // The files first: a profile whose settings cannot apply is not switched to.
        state.use_profile(&found)?;
        state.store()?.activate_profile(id)?;
        Ok(found)
    })
    .await
}

/// Deletes a profile that is not in use, and the tokens only it used.
#[tauri::command]
pub async fn profile_delete(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let store = state.store()?;
        store.delete_profile(id)?;
        profile::forget(id, &state.profiles_dir);
        Ok(accounts::remove_unused(&store, &state.secrets)?)
    })
    .await
}

/// Moves a repository from the profile in use to another one.
#[tauri::command]
pub async fn profile_move_repository(state: State<'_, AppState>, repository: i64, to: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.move_repository(repository, state.profile_id(), to)?)).await
}

/// Lets the user choose an SSH key, starting in `~/.ssh`. `None` when cancelled.
#[tauri::command]
pub async fn pick_ssh_key<R: Runtime>(window: WebviewWindow<R>, title: String) -> Result<Option<String>, AppError> {
    blocking(move || {
        let mut dialog = window.dialog().file().set_title(title).set_parent(&window);
        let directory = std::env::var_os("HOME").map(|home| Path::new(&home).join(".ssh"));
        if let Some(directory) = directory.filter(|d| d.is_dir()) {
            dialog = dialog.set_directory(directory);
        }
        let Some(picked) = dialog.blocking_pick_file() else { return Ok(None) };
        let path = picked
            .into_path()
            .map_err(|e| AppError::internal("The selected file is not usable.").with_detail(e.to_string()))?;
        Ok(Some(profile::check_ssh_key(&path.to_string_lossy())?))
    })
    .await
}
