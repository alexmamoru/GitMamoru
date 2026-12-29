//! New versions of the application (SET-11): finding them among the
//! project's releases on GitHub, and downloading the package of this system.
//! Nothing is sent but the request itself; installing is left to the system's
//! package installer, which asks for the administrator's password.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use crate::providers::error::ProviderError;
use crate::providers::http;

/// Largest package accepted, in bytes.
const MAX_PACKAGE: u64 = 300 * 1024 * 1024;

/// Where releases are looked up and packages may come from.
pub struct Feed {
    /// The repository in GitHub's API.
    pub api: String,
    /// What the address of every package starts with.
    pub downloads: String,
    /// The package wanted of a release.
    pub kind: PackageKind,
}

impl Default for Feed {
    fn default() -> Self {
        Self {
            api: "https://api.github.com/repos/alexmamoru/GitMamoru".into(),
            downloads: "https://github.com/alexmamoru/GitMamoru/releases/download/".into(),
            kind: PackageKind::of_this_system(),
        }
    }
}

/// A released version newer than the running one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateInfo {
    pub version: String,
    pub published_at: Option<String>,
    /// The release's page, with what is new.
    pub page_url: String,
    /// Whether a package for this computer can be downloaded and checked.
    pub has_package: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum UpdateError {
    #[error(transparent)]
    Provider(#[from] ProviderError),
    #[error("{0}")]
    Io(#[from] std::io::Error),
    /// No package for this computer, or none whose checksum is published.
    #[error("the release has no package for this computer")]
    NoPackage,
    /// The file is not the one that was released; it was deleted.
    #[error("the checksum of the downloaded package is wrong")]
    Checksum,
}

#[derive(Debug, Deserialize)]
struct Asset {
    name: String,
    size: u64,
    browser_download_url: String,
    /// `sha256:<hex>`, computed by GitHub when the file was uploaded.
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<Asset>,
}

/// `v1.2.3` or `1.2.3`; nothing else is a version of the application.
fn version(text: &str) -> Option<(u64, u64, u64)> {
    let mut parts = text.strip_prefix('v').unwrap_or(text).split('.').map(|part| {
        let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        if digits { part.parse::<u64>().ok() } else { None }
    });
    let found = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(found)
}

/// The kinds of package a release has.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageKind {
    Deb,
    Rpm,
    /// A disk image for every Mac.
    Dmg,
}

impl PackageKind {
    /// The kind this system installs.
    pub fn of_this_system() -> Self {
        if cfg!(target_os = "macos") {
            return Self::Dmg;
        }
        let release = ["/etc/os-release", "/usr/lib/os-release"]
            .iter()
            .find_map(|path| std::fs::read_to_string(path).ok())
            .unwrap_or_default();
        Self::of_linux(&release)
    }

    /// By the text of `os-release`. Asked of the system rather than of the
    /// tools in it: Debian's and Fedora's can both be installed.
    fn of_linux(release: &str) -> Self {
        let rpm = release
            .lines()
            .filter_map(|line| line.strip_prefix("ID=").or_else(|| line.strip_prefix("ID_LIKE=")))
            .flat_map(|value| value.trim().trim_matches(['"', '\'']).split_whitespace())
            .any(|id| matches!(id, "fedora" | "rhel" | "centos" | "suse" | "opensuse"));
        if rpm { Self::Rpm } else { Self::Deb }
    }
}

/// The file a release has for this computer, named after its architecture as
/// the system does.
pub fn package_name(kind: PackageKind, version: &str) -> String {
    let architecture = std::env::consts::ARCH;
    match kind {
        PackageKind::Dmg => format!("GitMamoru_{version}_universal.dmg"),
        PackageKind::Rpm => format!("GitMamoru-{version}-1.{architecture}.rpm"),
        PackageKind::Deb => {
            let architecture = match architecture {
                "x86_64" => "amd64",
                "aarch64" => "arm64",
                other => other,
            };
            format!("GitMamoru_{version}_{architecture}.deb")
        }
    }
}

/// The version of the application bundle a program of it belongs to (macOS).
pub fn bundle_version(program: &Path) -> Option<String> {
    let info = program.parent()?.parent()?.join("Info.plist");
    let info = plist::Value::from_file(info).ok()?;
    Some(info.as_dictionary()?.get("CFBundleShortVersionString")?.as_string()?.to_owned())
}

impl Release {
    /// The package for this computer and its checksum.
    fn package(&self, feed: &Feed) -> Option<(&Asset, String)> {
        let version = self.tag_name.strip_prefix('v').unwrap_or(&self.tag_name);
        let name = package_name(feed.kind, version);
        let asset = self.assets.iter().find(|a| a.name == name)?;
        let digest = asset.digest.as_deref()?.strip_prefix("sha256:")?.to_ascii_lowercase();
        let usable = digest.len() == 64
            && digest.bytes().all(|b| b.is_ascii_hexdigit())
            && asset.size <= MAX_PACKAGE
            && asset.browser_download_url.starts_with(&feed.downloads);
        usable.then_some((asset, digest))
    }
}

/// The newest release, when it is newer than `current`.
pub fn check(feed: &Feed, current: &str) -> Result<Option<UpdateInfo>, UpdateError> {
    let releases: Vec<Release> = http::get_public(&format!("{}/releases?per_page=30", feed.api))?;
    let newest = releases
        .iter()
        .filter(|r| !r.draft && !r.prerelease)
        .filter_map(|r| Some((version(&r.tag_name)?, r)))
        .max_by_key(|(v, _)| *v);
    let Some((found, release)) = newest else { return Ok(None) };
    if version(current).is_some_and(|current| found <= current) {
        return Ok(None);
    }
    Ok(Some(UpdateInfo {
        version: format!("{}.{}.{}", found.0, found.1, found.2),
        published_at: release.published_at.clone(),
        page_url: release.html_url.clone(),
        has_package: release.package(feed).is_some(),
    }))
}

/// The SHA-256 of a file, in lower-case hexadecimal.
pub fn checksum(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

/// A package that was downloaded and is the released one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Package {
    pub path: PathBuf,
    pub checksum: String,
}

/// Downloads the package of `wanted` into `folder`, telling `progress` the bytes
/// received and their total. The file gets its name only after its checksum
/// is right; one already there is not downloaded again.
pub fn download(
    feed: &Feed,
    wanted: &str,
    folder: &Path,
    mut progress: impl FnMut(u64, u64),
) -> Result<Package, UpdateError> {
    version(wanted).ok_or(ProviderError::InvalidInput("invalid version"))?;
    // Asked again rather than taken from the window: the address and the
    // checksum come from GitHub only.
    let release: Release = http::get_public(&format!("{}/releases/tags/v{wanted}", feed.api))?;
    let (asset, expected) = release.package(feed).ok_or(UpdateError::NoPackage)?;
    let path = folder.join(&asset.name);
    if path.is_file() && checksum(&path)? == expected {
        return Ok(Package { path, checksum: expected });
    }
    std::fs::create_dir_all(folder)?;
    let mut part = tempfile::Builder::new().prefix(".gitmamoru-").suffix(".part").tempfile_in(folder)?;
    let mut body = http::download_public(&asset.browser_download_url, Duration::from_secs(15 * 60), MAX_PACKAGE)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    let mut received = 0;
    loop {
        let count = body.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        part.write_all(&buffer[..count])?;
        hash.update(&buffer[..count]);
        received += count as u64;
        progress(received, asset.size);
    }
    if format!("{:x}", hash.finalize()) != expected {
        return Err(UpdateError::Checksum);
    }
    // The package installer runs as another user and must be able to read it.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        part.as_file().set_permissions(std::fs::Permissions::from_mode(0o644))?;
    }
    part.as_file().sync_all()?;
    part.persist(&path).map_err(|e| e.error)?;
    Ok(Package { path, checksum: expected })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_of_an_application_bundle() {
        let dir = tempfile::tempdir().unwrap();
        let contents = dir.path().join("GitMamoru.app/Contents");
        std::fs::create_dir_all(contents.join("MacOS")).unwrap();
        let program = contents.join("MacOS/gitmamoru");
        assert_eq!(bundle_version(&program), None);
        let text =
            "<plist version=\"1.0\"><dict><key>CFBundleShortVersionString</key><string>1.3.1</string></dict></plist>";
        std::fs::write(contents.join("Info.plist"), text).unwrap();
        assert_eq!(bundle_version(&program).as_deref(), Some("1.3.1"));
    }

    #[test]
    fn the_package_follows_the_distribution() {
        for (release, kind) in [
            ("NAME=\"Fedora Linux\"\nID=fedora\nVERSION_ID=45\n", PackageKind::Rpm),
            ("ID=\"rocky\"\nID_LIKE=\"rhel centos fedora\"\n", PackageKind::Rpm),
            ("ID=\"opensuse-tumbleweed\"\nID_LIKE=\"opensuse suse\"\n", PackageKind::Rpm),
            ("ID=linuxmint\nID_LIKE=\"ubuntu debian\"\n", PackageKind::Deb),
            ("ID=debian\nVARIANT_ID=fedora\n", PackageKind::Deb),
            ("", PackageKind::Deb),
        ] {
            assert_eq!(PackageKind::of_linux(release), kind, "{release}");
        }
        assert!(package_name(PackageKind::Rpm, "1.4.0").starts_with("GitMamoru-1.4.0-1."));
        assert!(package_name(PackageKind::Deb, "1.4.0").starts_with("GitMamoru_1.4.0_"));
    }

    #[test]
    fn versions_are_compared_as_numbers() {
        assert!(version("v1.10.0") > version("1.9.9"));
        assert_eq!(version("1.1.2"), Some((1, 1, 2)));
        for bad in ["", "1.1", "1.1.2.3", "1.1.2-beta", "1..2", "+1.0.0", "v1.0.x", "../1.0.0"] {
            assert_eq!(version(bad), None, "{bad}");
        }
    }
}
