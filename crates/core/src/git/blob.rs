//! Reading file contents at a version, for image diffs (DIFF-7).

use std::fs;
use std::path::Path;

use base64::Engine;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::staging::validate_path;
use super::{Git, GitError, RunOptions, is_object_id};

/// Images larger than this are not shown.
pub const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum FileVersion {
    Worktree,
    Index,
    Head,
    /// The file in a commit.
    Commit {
        oid: String,
    },
    /// The file in the first parent of a commit.
    Parent {
        oid: String,
    },
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ImageData {
    pub mime: String,
    /// The image as a data URL, ready for an `<img>`.
    pub url: String,
    #[ts(type = "number")]
    pub size: u64,
}

/// Image type by file extension; `None` for anything that is not shown as an image.
pub fn image_mime(path: &str) -> Option<&'static str> {
    let extension = Path::new(path).extension()?.to_str()?.to_ascii_lowercase();
    Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        // An SVG in an <img> cannot run scripts.
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

/// The image at `version`, or `None` when the file does not exist there.
pub fn image(git: &Git, root: &Path, path: &str, version: &FileVersion) -> Result<Option<ImageData>, GitError> {
    validate_path(path)?;
    let mime = image_mime(path).ok_or(GitError::InvalidInput("not an image"))?;
    let bytes = match version {
        FileVersion::Worktree => {
            let file = root.join(path);
            // Follow no link out of the working tree.
            match fs::canonicalize(&file) {
                Ok(real) if real.starts_with(root) => {
                    if fs::metadata(&real)?.len() > MAX_IMAGE_BYTES as u64 {
                        return Err(GitError::InvalidInput("the image is too large to show"));
                    }
                    fs::read(real)?
                }
                Ok(_) => return Err(GitError::InvalidInput("the file points outside the repository")),
                Err(_) => return Ok(None),
            }
        }
        other => {
            let spec = match other {
                FileVersion::Index => format!(":0:{path}"),
                FileVersion::Head => format!("HEAD:{path}"),
                FileVersion::Commit { oid } | FileVersion::Parent { oid } if !is_object_id(oid) => {
                    return Err(GitError::InvalidInput("invalid commit id"));
                }
                FileVersion::Commit { oid } => format!("{oid}:{path}"),
                FileVersion::Parent { oid } => format!("{oid}^:{path}"),
                FileVersion::Worktree => unreachable!(),
            };
            let exists = git.run_with(root, ["cat-file", "-e", &spec], RunOptions::read().ok_codes(&[0, 1, 128]))?;
            if exists.code != 0 {
                return Ok(None);
            }
            let size = git.run(root, ["cat-file", "-s", &spec])?;
            let size: usize = size.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("blob size"))?;
            if size > MAX_IMAGE_BYTES {
                return Err(GitError::InvalidInput("the image is too large to show"));
            }
            git.run(root, ["cat-file", "blob", &spec])?.stdout
        }
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(Some(ImageData {
        mime: mime.to_owned(),
        url: format!("data:{mime};base64,{encoded}"),
        size: bytes.len() as u64,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_types() {
        assert_eq!(image_mime("a/b.PNG"), Some("image/png"));
        assert_eq!(image_mime("x.svg"), Some("image/svg+xml"));
        assert_eq!(image_mime("x.txt"), None);
        assert_eq!(image_mime("noext"), None);
    }
}
