//! New versions of the application (SET-11): looking for one, downloading its
//! package and handing it to the system's package installer.

use std::path::PathBuf;

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::updates::{self, Feed, Package, UpdateError, UpdateInfo};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::blocking;

const EVENT_UPDATE_PROGRESS: &str = "update-progress";
/// Bytes between two progress events.
const PROGRESS_STEP: u64 = 256 * 1024;

/// The package checked last, which is the only one that can be installed.
/// Held during a download, so there is one at a time.
static READY: Mutex<Option<Package>> = Mutex::new(None);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    version: String,
    received: u64,
    total: u64,
}

fn feed() -> Feed {
    // Debug builds can be pointed at a stand-in (DEVELOPMENT.md, "Stand-in
    // servers").
    #[cfg(debug_assertions)]
    if let Ok(api) = std::env::var("GITMAMORU_UPDATES_API") {
        return Feed { downloads: format!("{api}/dl/"), api };
    }
    Feed::default()
}

/// The newest version, when it is newer than this one.
#[tauri::command]
pub async fn update_check() -> Result<Option<UpdateInfo>, AppError> {
    blocking(|| Ok(updates::check(&feed(), env!("CARGO_PKG_VERSION"))?)).await
}

/// Downloads the package of a version into the downloads folder and checks
/// it; gives its path.
#[tauri::command]
pub async fn update_download(app: AppHandle, version: String) -> Result<String, AppError> {
    let folder: PathBuf =
        app.path().download_dir().or_else(|_| app.path().home_dir()).map_err(|e| {
            AppError::new(ErrorCode::Io, "The downloads folder is not known.").with_detail(e.to_string())
        })?;
    blocking(move || {
        let Some(mut ready) = READY.try_lock() else {
            return Err(AppError::new(ErrorCode::InvalidInput, "A package is already being downloaded."));
        };
        *ready = None;
        let mut told = 0;
        let package = updates::download(&feed(), &version, &folder, |received, total| {
            if received - told >= PROGRESS_STEP || received == total {
                told = received;
                let _ = app.emit(EVENT_UPDATE_PROGRESS, Progress { version: version.clone(), received, total });
            }
        })?;
        let path = package.path.to_string_lossy().into_owned();
        *ready = Some(package);
        Ok(path)
    })
    .await
}

/// Opens the downloaded package in the system's package installer, which
/// asks before it changes anything. The file is checked once more first.
#[tauri::command]
pub async fn update_install() -> Result<(), AppError> {
    blocking(|| {
        let package = READY
            .try_lock()
            .and_then(|ready| ready.clone())
            .ok_or_else(|| AppError::new(ErrorCode::NotFound, "The package is not downloaded."))?;
        if updates::checksum(&package.path)? != package.checksum {
            return Err(UpdateError::Checksum.into());
        }
        let mut child = std::process::Command::new("xdg-open")
            .arg(&package.path)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| AppError::internal("Could not start xdg-open.").with_detail(e.to_string()))?;
        std::thread::spawn(move || child.wait());
        Ok(())
    })
    .await
}
