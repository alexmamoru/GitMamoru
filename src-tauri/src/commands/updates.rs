//! New versions of the application (SET-11): looking for one, downloading its
//! package and handing it to the system's package installer.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::platform::OPEN;
use gitmamoru_core::updates::{self, Feed, Package, PackageKind, UpdateError, UpdateInfo};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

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
        return Feed { downloads: format!("{api}/dl/"), api, ..Feed::default() };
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
pub async fn update_download<R: Runtime>(app: AppHandle<R>, version: String) -> Result<String, AppError> {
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

/// Run as root with the package, its SHA-256 and the installer's command:
/// installs a copy nobody else can change, so that it is the checked file.
const INSTALL_AS_ROOT: &str = r#"
set -e
umask 077
folder=$(mktemp -d /var/tmp/gitmamoru-update.XXXXXXXX)
trap 'rm -rf "$folder"' EXIT
cp -- "$1" "$folder/gitmamoru.rpm"
echo "$2  $folder/gitmamoru.rpm" | sha256sum --check --status || { echo "The package was changed." >&2; exit 1; }
shift 2
"$@" "$folder/gitmamoru.rpm"
"#;

/// Installs an RPM with dnf, after the system asked for the administrator's
/// password; `None` when the system has no dnf to do it with. The graphical
/// installers of these systems do not replace an installed package reliably.
fn install_with_dnf(package: &Package) -> Option<Result<(), AppError>> {
    let has = |program: &str| Path::new("/usr/bin").join(program).exists();
    // An image-based system does not install packages with dnf.
    if !has("pkexec") || !has("dnf") || Path::new("/run/ostree-booted").exists() {
        return None;
    }
    let output = std::process::Command::new("/usr/bin/pkexec")
        .args(["/bin/sh", "-c", INSTALL_AS_ROOT, "gitmamoru-update"])
        .arg(&package.path)
        .arg(&package.checksum)
        .args(["/usr/bin/dnf", "install", "-y"])
        .stdin(std::process::Stdio::null())
        .output();
    Some(match output {
        Ok(output) if output.status.success() => Ok(()),
        // pkexec: the password window was closed.
        Ok(output) if output.status.code() == Some(126) => {
            Err(AppError::new(ErrorCode::Cancelled, "The operation was cancelled."))
        }
        Ok(output) => Err(AppError::internal("dnf could not install the package.")
            .with_detail(String::from_utf8_lossy(&output.stderr).trim().to_owned())),
        Err(e) => Err(AppError::internal("Could not start pkexec.").with_detail(e.to_string())),
    })
}

/// Installs the downloaded package: an RPM with dnf, which ends before this
/// does; another one is opened in the system's package installer, which asks
/// before it changes anything. The file is checked once more first.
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
        if PackageKind::of_this_system() == PackageKind::Rpm
            && let Some(done) = install_with_dnf(&package)
        {
            return done;
        }
        let mut child = std::process::Command::new(OPEN)
            .arg(&package.path)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| AppError::internal(format!("Could not start {OPEN}.")).with_detail(e.to_string()))?;
        std::thread::spawn(move || child.wait());
        Ok(())
    })
    .await
}

/// The program this process was started from. Read at the start: once a new
/// package replaced the file, the system names the deleted one.
static EXECUTABLE: OnceLock<PathBuf> = OnceLock::new();

#[cfg(feature = "window")]
pub fn remember_executable() {
    if let Ok(path) = std::env::current_exe() {
        let _ = EXECUTABLE.set(path);
    }
}

/// Whether `version` is installed by now. The system's installer is another
/// program, so its end is only seen in the package list; on macOS the user
/// replaces the application, and the new one tells its version.
#[tauri::command]
pub async fn update_installed(version: String) -> Result<bool, AppError> {
    blocking(move || {
        if cfg!(target_os = "macos") {
            let found = EXECUTABLE.get().and_then(|program| updates::bundle_version(program));
            return Ok(found.is_some_and(|found| found == version));
        }
        let (program, args) = match PackageKind::of_this_system() {
            PackageKind::Rpm => ("rpm", ["-q", "--qf", "installed %{VERSION}", "git-mamoru"]),
            _ => ("dpkg-query", ["-W", "-f", "${db:Status-Status} ${Version}", "git-mamoru"]),
        };
        let output = std::process::Command::new(program).args(args).stdin(std::process::Stdio::null()).output();
        // Without the tool there is nothing to tell; the user restarts by hand.
        Ok(output.is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == format!("installed {version}")))
    })
    .await
}

/// Starts the installed program and ends this one. When it cannot be started
/// this one stays.
#[tauri::command]
pub async fn app_restart<R: Runtime>(app: AppHandle<R>) -> Result<(), AppError> {
    let path = EXECUTABLE.get().ok_or_else(|| AppError::internal("The program file is not known."))?;
    std::process::Command::new(path)
        .stdin(std::process::Stdio::null())
        .spawn()
        .map_err(|e| AppError::internal("GitMamoru could not be started again.").with_detail(e.to_string()))?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn root_installs_the_checked_package_only() {
        let folder = tempfile::tempdir().unwrap();
        let package = folder.path().join("a package.rpm");
        std::fs::write(&package, "package").unwrap();
        let checksum = updates::checksum(&package).unwrap();
        let install = || {
            std::process::Command::new("/bin/sh")
                .args(["-c", INSTALL_AS_ROOT, "gitmamoru-update"])
                .arg(&package)
                .args([checksum.as_str(), "/bin/sh", "-c", r#"cat "$0"; echo " $0""#])
                .output()
                .unwrap()
        };
        let done = install();
        let text = String::from_utf8_lossy(&done.stdout).into_owned();
        let copy = text.trim().strip_prefix("package ").expect(&text);
        assert!(done.status.success() && Path::new(copy) != package);
        assert!(!Path::new(copy).exists(), "the copy is removed");
        std::fs::write(&package, "another").unwrap();
        let refused = install();
        assert!(!refused.status.success() && refused.stdout.is_empty());
    }
}
