use std::path::Path;

/// WebKitGTK's DMABUF renderer makes the window freeze or stutter with the
/// proprietary NVIDIA driver, notably while scrolling the commit graph. Turn
/// it off there unless the user chose a value. `GITMAMORU_KEEP_DMABUF=1`
/// keeps the default renderer.
fn configure_webkit() {
    let nvidia = Path::new("/proc/driver/nvidia/version").exists();
    let chosen = std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_some();
    let keep = std::env::var_os("GITMAMORU_KEEP_DMABUF").is_some();
    if nvidia && !chosen && !keep {
        // SAFETY: called first thing in `main`, before any other thread exists,
        // so no other code can read the environment concurrently.
        #[allow(unsafe_code)]
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
}

/// Moves settings and data saved under an earlier application identifier,
/// before Tauri or WebKit open anything in those directories.
fn migrate_user_data() {
    use gitmamoru_core::identity::{Migration, migrate_dir, xdg_base_dirs};
    for base in xdg_base_dirs() {
        match migrate_dir(&base) {
            Ok(Migration::Moved { from, to }) => eprintln!("moved {} to {}", from.display(), to.display()),
            Ok(Migration::None) => {}
            Err(err) => eprintln!("could not move old data in {}: {err}", base.display()),
        }
    }
}

fn main() {
    // Started by Git or SSH as the askpass program: answer the prompt and exit.
    if std::env::var_os(gitmamoru_core::git::askpass::SOCKET_VAR).is_some() {
        let prompt = std::env::args().nth(1).unwrap_or_default();
        std::process::exit(gitmamoru_core::git::askpass::client(&prompt));
    }
    configure_webkit();
    migrate_user_data();
    gitmamoru_lib::run()
}
