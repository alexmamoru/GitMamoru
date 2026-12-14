//! Manual performance check of the commit graph on a large repository:
//! `GM_PERF_REPO=/path cargo test --release -p gitmamoru-core --test graph_perf -- --ignored --nocapture`

use std::path::PathBuf;
use std::time::Instant;

use gitmamoru_core::git::Git;
use gitmamoru_core::git::detect::locate;
use gitmamoru_core::git::session::{GraphQuery, GraphSession};

#[test]
#[ignore = "needs GM_PERF_REPO pointing at a large repository"]
fn large_history() {
    let repo = PathBuf::from(std::env::var("GM_PERF_REPO").expect("GM_PERF_REPO"));
    let git = Git::new(locate(None).unwrap());

    let started = Instant::now();
    let (mut session, info) = GraphSession::start(&git, &repo, &GraphQuery::default()).unwrap();
    let opened = started.elapsed();
    let first = session.rows(0, 200).unwrap();
    let first_page = started.elapsed();
    let mut start = 0;
    let mut width = 0;
    loop {
        let page = session.rows(start, start + 2000).unwrap();
        width = width.max(page.width);
        start += page.rows.len();
        if page.done && start >= page.loaded as usize {
            break;
        }
    }
    let all = started.elapsed();
    // Peak memory of this process only (git log runs in its own process).
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let peak = status.lines().find(|l| l.starts_with("VmHWM")).unwrap_or("VmHWM: ?").to_owned();
    println!(
        "refs: {}, open: {opened:?}, first 200 rows: {first_page:?} ({} rows), all {start} rows: {all:?}, max width {width}, {peak}",
        info.refs.len(),
        first.rows.len()
    );
}
