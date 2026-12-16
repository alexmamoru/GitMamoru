//! Git's commit-graph file (PERF-11): with it, `git log --date-order` shows the
//! first commits of a long history at once; without it Git walks the whole
//! history first. `git gc` and `git maintenance` write it; a fresh clone may
//! not have it yet, so the application can write it for a large history.

use std::path::Path;

use super::{Git, GitError, RunOptions};

/// Whether the repository (its common Git directory) has a commit-graph, as a
/// single file or as a chain of split files.
pub fn has_commit_graph(common_dir: &Path) -> bool {
    let info = common_dir.join("objects").join("info");
    info.join("commit-graph").is_file() || info.join("commit-graphs").join("commit-graph-chain").is_file()
}

/// Writes the commit-graph of every reachable commit, as `git gc` does. It is a
/// cache: the history and the working tree are not touched.
pub fn write_commit_graph(git: &Git, root: &Path) -> Result<(), GitError> {
    git.run_with(root, ["commit-graph", "write", "--reachable"], RunOptions::write())?;
    Ok(())
}
