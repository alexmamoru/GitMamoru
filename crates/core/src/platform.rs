//! Where the systems the application runs on differ (MAC-1). Everything else
//! is the same code on Linux and macOS.

use std::path::PathBuf;

/// Opens a file, a folder or an address with the program the desktop uses for it.
pub const OPEN: &str = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };

/// The user's private folder for sockets and state that end with the process.
/// macOS gives each user their own temporary folder.
pub fn runtime_dir() -> PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).unwrap_or_else(std::env::temp_dir)
}
