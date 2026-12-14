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

fn main() {
    configure_webkit();
    gitmamoru_lib::run()
}
