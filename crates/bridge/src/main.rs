//! `gitmamoru --bridge` as a small program of its own: the same commands
//! without the window and its libraries. The Orca plugin downloads it on a
//! computer without GitMamoru (orca-plugin/README.md).

fn main() {
    gitmamoru_lib::answer_git_prompt();
    gitmamoru_lib::migrate_user_data();
    gitmamoru_lib::run_bridge()
}
