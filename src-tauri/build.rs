use std::process::Command;

/// Embeds the commit the application is built from (`GITMAMORU_COMMIT`), shown
/// next to the version so a build can be traced to its source. Taken from the
/// environment when given (a build from an exported copy of the sources), else
/// from Git; empty when neither is available (e.g. a source tarball).
fn embed_commit() {
    println!("cargo:rerun-if-env-changed=GITMAMORU_COMMIT");
    if let Ok(given) = std::env::var("GITMAMORU_COMMIT")
        && !given.trim().is_empty()
    {
        println!("cargo:rustc-env=GITMAMORU_COMMIT={}", given.trim());
        return;
    }
    let commit = Command::new("git")
        .args(["rev-parse", "--short=7", "HEAD"])
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned())
        .unwrap_or_default();
    println!("cargo:rustc-env=GITMAMORU_COMMIT={commit}");
    // Rebuild when HEAD moves: a new commit or another branch.
    for path in ["../.git/HEAD", "../.git/refs/heads", "../.git/packed-refs"] {
        println!("cargo:rerun-if-changed={path}");
    }
}

fn main() {
    embed_commit();
    tauri_build::build()
}
