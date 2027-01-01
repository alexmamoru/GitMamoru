//! A loaded commit graph: history streamed from one `git log` process, laid
//! out as it is read, and served to the UI in pages (GRAPH-11, PERF-2, PERF-9).

use std::collections::{HashMap, HashSet};
use std::ops::ControlFlow;
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::graph::{self, Edge, LaneLayout};
use super::log::{CommitFilter, LOG_FORMAT, LogCommit, read_commit, validate_ref};
use super::refs::{self, RefInfo, RefKind};
use super::repository::read_head;
use super::stash::{self, GraphStash};
use super::status::Head;
use super::{Git, GitError, GitStream};

pub mod trace;

/// Largest page served at once.
pub const MAX_PAGE: usize = 2000;
/// How far `locate` reads ahead looking for a commit.
pub const MAX_LOCATE: usize = 2_000_000;
/// Rows searched at once, a few hundredths of a second.
const LOCATE_PART: usize = 5_000;

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct GraphQuery {
    /// Full names of the branches and tags to show; `None` shows all of them and HEAD.
    pub refs: Option<Vec<String>>,
    /// Commits matching the filter are marked; with `flat` only they are listed.
    pub filter: CommitFilter,
    /// List matching commits without graph lines.
    pub flat: bool,
    /// Add a row for uncommitted changes above HEAD.
    pub working_tree: bool,
}

/// Layout ids of other worktrees' rows; never a commit id.
const WORKTREE_PREFIX: &str = "worktree:";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RowKind {
    Commit,
    /// Uncommitted changes, drawn above HEAD.
    WorkingTree,
    /// A stash, drawn above the commit it was made on with a dotted line to it.
    Stash,
    /// Uncommitted changes of another worktree, drawn above that worktree's
    /// HEAD with a dotted line, as in the reference. `subject` is its folder.
    Worktree,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GraphRow {
    pub kind: RowKind,
    /// Empty for the working-tree row.
    pub oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    #[ts(type = "number")]
    pub author_time: i64,
    pub committer_name: String,
    #[ts(type = "number")]
    pub committer_time: i64,
    pub subject: String,
    pub lane: u16,
    pub color: u16,
    /// Sent as four numbers per edge, see [`graph::compact`]: a row of a busy
    /// history has hundreds of them.
    #[serde(serialize_with = "graph::compact")]
    pub edges: Vec<Edge>,
    /// Whether the commit matches the filter; `None` without a filter.
    pub matched: Option<bool>,
    /// Full name of the branch or tag whose line the commit is on: the nearest
    /// labelled commit above it on the same line (first-parent chain).
    pub line_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct GraphPage {
    pub start: u32,
    pub rows: Vec<GraphRow>,
    /// Rows read so far.
    pub loaded: u32,
    /// The whole history has been read; `loaded` is the total.
    pub done: bool,
    /// Widest row so far, in lanes.
    pub width: u16,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GraphInfo {
    pub refs: Vec<RefInfo>,
    pub head: Head,
    /// Compare with `RepositorySnapshot.refsFingerprint` to know when to reload.
    pub fingerprint: String,
    /// Number of matching commits when a filter is set (graph mode only).
    pub match_count: Option<u32>,
}

/// A SHA-1 or SHA-256 object id stored as bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ObjectId {
    bytes: [u8; 32],
    len: u8,
}

impl ObjectId {
    fn parse(hex: &str) -> Option<Self> {
        let len = hex.len() / 2;
        if !hex.len().is_multiple_of(2) || len > 32 {
            return None;
        }
        let mut bytes = [0; 32];
        for (i, byte) in bytes.iter_mut().take(len).enumerate() {
            *byte = u8::from_str_radix(hex.get(i * 2..i * 2 + 2)?, 16).ok()?;
        }
        Some(Self { bytes, len: u8::try_from(len).ok()? })
    }

    fn hex(&self) -> String {
        self.bytes[..usize::from(self.len)].iter().map(|b| format!("{b:02x}")).collect()
    }
}

/// A row as kept in memory, much smaller than a `GraphRow`, which matters
/// for histories of a million commits and more.
struct StoredRow {
    kind: RowKind,
    oid: Option<ObjectId>,
    parents: Box<[ObjectId]>,
    author: u32,
    committer: u32,
    author_time: i64,
    committer_time: i64,
    subject: Box<str>,
    lane: u16,
    color: u16,
    edges: Box<[Edge]>,
    matched: Option<bool>,
    /// Index into `GraphSession::ref_names`.
    line_ref: Option<u32>,
}

/// Names and emails occur many times; each is stored once.
#[derive(Default)]
struct People {
    list: Vec<(Box<str>, Box<str>)>,
    index: HashMap<(Box<str>, Box<str>), u32>,
}

impl People {
    fn intern(&mut self, name: String, email: String) -> u32 {
        let key = (name.into_boxed_str(), email.into_boxed_str());
        if let Some(&id) = self.index.get(&key) {
            return id;
        }
        let id = u32::try_from(self.list.len()).unwrap_or(u32::MAX);
        self.list.push(key.clone());
        self.index.insert(key, id);
        id
    }

    fn get(&self, id: u32) -> (&str, &str) {
        self.list.get(id as usize).map_or(("", ""), |(n, e)| (n, e))
    }
}

pub struct GraphSession {
    stream: Option<GitStream>,
    layout: LaneLayout,
    rows: Vec<StoredRow>,
    people: People,
    matches: Option<HashSet<String>>,
    flat: bool,
    width: u16,
    ref_names: Vec<String>,
    branches: Vec<trace::Branch>,
    /// For each labelled commit, the index of its most prominent reference.
    ref_at: HashMap<String, u32>,
    /// Reference of the latest labelled commit seen on each line (by colour).
    line_refs: HashMap<u16, u32>,
    /// Stashes not placed yet, newest first; each goes above the first
    /// commit older than it, or above the commit it was made on.
    stashes: Vec<GraphStash>,
}

/// Order in which references name a line: the checked-out branch, local
/// branches, remote branches, then tags.
fn prominence(info: &RefInfo) -> u8 {
    match (info.is_head, info.kind) {
        (true, _) => 0,
        (false, RefKind::Local) => 1,
        (false, RefKind::Remote) => 2,
        (false, RefKind::Tag) => 3,
    }
}

fn index_refs(refs: &[RefInfo]) -> (Vec<String>, HashMap<String, u32>) {
    let names: Vec<String> = refs.iter().map(|r| r.full_name.clone()).collect();
    let mut best: HashMap<String, (u8, u32)> = HashMap::new();
    for (i, info) in refs.iter().enumerate() {
        let candidate = (prominence(info), u32::try_from(i).unwrap_or(u32::MAX));
        best.entry(info.oid.clone()).and_modify(|b| *b = (*b).min(candidate)).or_insert(candidate);
    }
    (names, best.into_iter().map(|(oid, (_, i))| (oid, i)).collect())
}

fn revisions(query: &GraphQuery, head: &Head) -> Result<Vec<String>, GitError> {
    match &query.refs {
        Some(refs) => refs.iter().map(|r| validate_ref(r).map(str::to_owned)).collect(),
        None => {
            let mut args: Vec<String> = ["--branches", "--remotes", "--tags"].map(str::to_owned).into();
            if !matches!(head, Head::Unborn { .. }) {
                args.push("HEAD".into());
            }
            Ok(args)
        }
    }
}

/// `git log` arguments: options, then `--end-of-options`, then the revisions.
fn log_args(extra: &[String], revisions: &[String], path: Option<&String>) -> Vec<String> {
    let (options, names): (Vec<&String>, Vec<&String>) = revisions.iter().partition(|r| r.starts_with("--"));
    let mut args = vec!["log".to_owned(), "--date-order".into(), "--no-show-signature".into()];
    args.extend(extra.iter().cloned());
    args.extend(options.into_iter().cloned());
    args.push("--end-of-options".into());
    args.extend(names.into_iter().cloned());
    args.push("--".into());
    args.extend(path.cloned());
    args
}

impl GraphSession {
    /// Starts reading the history of the repository at `root`.
    pub fn start(git: &Git, root: &Path, query: &GraphQuery) -> Result<(Self, GraphInfo), GitError> {
        let head = read_head(git, root)?;
        let refs = refs::list(git, root)?;
        let fingerprint = refs::fingerprint(git, root, &head)?;
        let revisions = revisions(query, &head)?;
        let filter_args = query.filter.args()?;
        let path = query.filter.pathspec()?;
        let filtering = !filter_args.is_empty() || path.is_some();

        let matches = if filtering && !query.flat {
            let args = log_args(
                &[["--format=%H"].map(str::to_owned).as_slice(), &filter_args].concat(),
                &revisions,
                path.as_ref(),
            );
            let output = git.run(root, args)?;
            Some(output.stdout_str()?.lines().map(str::to_owned).collect::<HashSet<_>>())
        } else {
            None
        };
        let mut extra = vec![LOG_FORMAT.to_owned()];
        if query.flat {
            extra.extend(filter_args);
        }
        // A flat list shows only matching commits, so the path limits the log itself.
        let stream_path = if query.flat { path.as_ref() } else { None };
        let stream = git.stream(root, log_args(&extra, &revisions, stream_path))?;

        let match_count = matches.as_ref().map(|m| u32::try_from(m.len()).unwrap_or(u32::MAX));
        let (ref_names, ref_at) = index_refs(&refs);
        let mut session = Self {
            stream: Some(stream),
            layout: LaneLayout::new(),
            rows: Vec::new(),
            people: People::default(),
            matches,
            flat: query.flat,
            width: 0,
            ref_names,
            branches: trace::branches(&refs),
            ref_at,
            line_refs: HashMap::new(),
            stashes: Vec::new(),
        };
        if query.working_tree && !query.flat && query.refs.is_none() {
            let parents: Vec<String> = match &head {
                Head::Branch { oid, .. } | Head::Detached { oid } => vec![oid.clone()],
                Head::Unborn { .. } => Vec::new(),
            };
            session.push_working_tree(parents);
        }
        // Stashes are shown in the full graph (all branches, as a graph),
        // whether or not there are uncommitted changes.
        if !query.flat && query.refs.is_none() {
            session.stashes = stash::for_graph(git, root).unwrap_or_default();
            // Other worktrees with uncommitted changes get a row of their own,
            // placed only by their HEAD (never by time).
            let mut worktrees = super::worktrees::without_changes(git, root).unwrap_or_default();
            worktrees.retain(|w| !w.current);
            let _ = super::worktrees::read_changes(git, &mut worktrees);
            for worktree in worktrees {
                let Some(head) = worktree.head else { continue };
                if worktree.prunable || worktree.changes.unwrap_or(0) == 0 {
                    continue;
                }
                session.stashes.push(GraphStash {
                    oid: format!("{WORKTREE_PREFIX}{}", worktree.path),
                    base: head,
                    time: i64::MIN,
                    message: worktree.path,
                });
            }
        }
        Ok((session, GraphInfo { refs, head, fingerprint, match_count }))
    }

    fn push_working_tree(&mut self, parents: Vec<String>) {
        let row = self.layout.push("", &parents);
        self.width = self.width.max(u16::try_from(self.layout.width()).unwrap_or(u16::MAX));
        let nobody = self.people.intern(String::new(), String::new());
        self.rows.push(StoredRow {
            kind: RowKind::WorkingTree,
            oid: None,
            parents: parents.iter().filter_map(|p| ObjectId::parse(p)).collect(),
            author: nobody,
            committer: nobody,
            author_time: 0,
            committer_time: 0,
            subject: "".into(),
            lane: row.lane,
            color: row.color,
            edges: row.edges.into(),
            matched: None,
            line_ref: None,
        });
    }

    /// Places the stashes (and other worktrees' changes) that belong above
    /// `before`, all of them when `None`: any waiting row whose commit this is,
    /// and stashes newer than it.
    fn place_stashes(&mut self, before: Option<(&str, i64)>) {
        loop {
            let due = self.stashes.iter().position(|stash| match before {
                // At the same second the commit is the newer one: an automatic
                // stash is made just before the merge or rebase commit.
                Some((oid, time)) => stash.base == oid || stash.time > time,
                None => true,
            });
            let Some(index) = due else { break };
            let stash = self.stashes.remove(index);
            let worktree = stash.oid.starts_with(WORKTREE_PREFIX);
            let row = self.layout.push_stash(&stash.oid, &stash.base);
            self.width = self.width.max(u16::try_from(self.layout.width()).unwrap_or(u16::MAX));
            let nobody = self.people.intern(String::new(), String::new());
            self.rows.push(StoredRow {
                kind: if worktree { RowKind::Worktree } else { RowKind::Stash },
                oid: ObjectId::parse(&stash.oid),
                parents: ObjectId::parse(&stash.base).into_iter().collect(),
                author: nobody,
                committer: nobody,
                author_time: if worktree { 0 } else { stash.time },
                committer_time: if worktree { 0 } else { stash.time },
                subject: stash.message.into_boxed_str(),
                lane: row.lane,
                color: row.color,
                edges: row.edges.into(),
                matched: None,
                line_ref: None,
            });
        }
    }

    fn push_commit(&mut self, commit: LogCommit) -> Result<(), GitError> {
        if !self.stashes.is_empty() {
            let oid = commit.oid.clone();
            self.place_stashes(Some((&oid, commit.committer_time)));
        }
        let (lane, color, edges) = if self.flat {
            (0, 0, Vec::new())
        } else {
            let row = self.layout.push(&commit.oid, &commit.parents);
            (row.lane, row.color, row.edges)
        };
        let width = edges.iter().map(|e| e.from.max(e.to) + 1).max().unwrap_or(1).max(lane + 1);
        self.width = self.width.max(width);
        let matched = self.matches.as_ref().map(|m| m.contains(&commit.oid));
        // A labelled commit names its line from here down; a tag does not
        // rename a line that already carries a branch.
        if let Some(&named) = self.ref_at.get(&commit.oid) {
            let is_tag = |i: u32| self.ref_names.get(i as usize).is_some_and(|n| n.starts_with("refs/tags/"));
            let keep = is_tag(named) && self.line_refs.get(&color).is_some_and(|&current| !is_tag(current));
            if !keep {
                self.line_refs.insert(color, named);
            }
        }
        let line_ref = if self.flat { None } else { self.line_refs.get(&color).copied() };
        let id = |hex: &str| ObjectId::parse(hex).ok_or(GitError::Unexpected("object id"));
        let parents = commit.parents.iter().map(|p| id(p)).collect::<Result<_, _>>()?;
        self.rows.push(StoredRow {
            kind: RowKind::Commit,
            oid: Some(id(&commit.oid)?),
            parents,
            author: self.people.intern(commit.author_name, commit.author_email),
            committer: self.people.intern(commit.committer_name, String::new()),
            author_time: commit.author_time,
            committer_time: commit.committer_time,
            subject: commit.subject.into_boxed_str(),
            lane,
            color,
            edges: edges.into(),
            matched,
            line_ref,
        });
        Ok(())
    }

    fn to_row(&self, row: &StoredRow) -> GraphRow {
        let (author_name, author_email) = self.people.get(row.author);
        GraphRow {
            kind: row.kind,
            oid: row.oid.map(|o| o.hex()).unwrap_or_default(),
            parents: row.parents.iter().map(ObjectId::hex).collect(),
            author_name: author_name.to_owned(),
            author_email: author_email.to_owned(),
            author_time: row.author_time,
            committer_name: self.people.get(row.committer).0.to_owned(),
            committer_time: row.committer_time,
            subject: row.subject.to_string(),
            lane: row.lane,
            color: row.color,
            edges: row.edges.to_vec(),
            matched: row.matched,
            line_ref: row.line_ref.and_then(|i| self.ref_names.get(i as usize).cloned()),
        }
    }

    /// Reads history until at least `count` rows exist or it ends.
    fn load_until(&mut self, count: usize) -> Result<(), GitError> {
        while self.rows.len() < count {
            let Some(stream) = self.stream.as_mut() else { return Ok(()) };
            match read_commit(stream.reader())? {
                Some(commit) => self.push_commit(commit)?,
                None => {
                    // Stashes whose commit is not in the graph go at the end.
                    self.place_stashes(None);
                    let mut stream = self.stream.take().ok_or(GitError::Unexpected("log stream"))?;
                    stream.finish()?;
                }
            }
        }
        Ok(())
    }

    pub fn is_done(&self) -> bool {
        self.stream.is_none()
    }

    /// Rows `start..end` (fewer at the end of history).
    pub fn rows(&mut self, start: usize, end: usize) -> Result<GraphPage, GitError> {
        let end = end.min(start.saturating_add(MAX_PAGE));
        self.load_until(end)?;
        let slice = self.rows.get(start..end.min(self.rows.len())).unwrap_or_default();
        Ok(GraphPage {
            start: u32::try_from(start).unwrap_or(u32::MAX),
            rows: slice.iter().map(|row| self.to_row(row)).collect(),
            loaded: u32::try_from(self.rows.len()).unwrap_or(u32::MAX),
            done: self.is_done(),
            width: self.width,
        })
    }

    /// Index of the next matching row after (or before) `from`.
    pub fn find_match(&mut self, from: Option<usize>, forward: bool) -> Result<Option<u32>, GitError> {
        let is_match = |row: &StoredRow| row.matched == Some(true);
        let found = if forward {
            let mut i = from.map_or(0, |f| f + 1);
            loop {
                self.load_until(i + 1)?;
                match self.rows.get(i) {
                    Some(row) if is_match(row) => break Some(i),
                    Some(_) => i += 1,
                    None => break None,
                }
            }
        } else {
            let end = from.unwrap_or(self.rows.len()).min(self.rows.len());
            self.rows[..end].iter().rposition(is_match)
        };
        Ok(found.map(|i| u32::try_from(i).unwrap_or(u32::MAX)))
    }

    /// Index of the row of commit `oid`, reading further history if needed.
    pub fn locate(&mut self, oid: &str) -> Result<Option<u32>, GitError> {
        let mut from = 0;
        loop {
            if let ControlFlow::Break(found) = self.locate_part(oid, &mut from)? {
                return Ok(found);
            }
        }
    }

    /// Looks for a commit in the next rows after `from` and moves it on, so
    /// that others can use the graph during a search through a long history.
    pub fn locate_part(&mut self, oid: &str, from: &mut usize) -> Result<ControlFlow<Option<u32>>, GitError> {
        let Some(wanted) = ObjectId::parse(oid) else { return Ok(ControlFlow::Break(None)) };
        let end = (*from + LOCATE_PART).min(MAX_LOCATE);
        self.load_until(end)?;
        let rows = self.rows.get(*from..end.min(self.rows.len())).unwrap_or_default();
        if let Some(at) = rows.iter().position(|row| row.oid == Some(wanted)) {
            return Ok(ControlFlow::Break(Some(u32::try_from(*from + at).unwrap_or(u32::MAX))));
        }
        *from = end;
        let ended = end > self.rows.len() || end == MAX_LOCATE;
        Ok(if ended { ControlFlow::Break(None) } else { ControlFlow::Continue(()) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_arguments_separate_options_from_revisions() {
        let args = log_args(&["--format=%H".into()], &["--branches".into(), "HEAD".into()], None);
        assert_eq!(
            args,
            [
                "log",
                "--date-order",
                "--no-show-signature",
                "--format=%H",
                "--branches",
                "--end-of-options",
                "HEAD",
                "--"
            ]
        );
    }

    #[test]
    fn object_ids_round_trip() {
        let sha1 = "0123456789abcdef0123456789abcdef01234567";
        assert_eq!(ObjectId::parse(sha1).unwrap().hex(), sha1);
        let sha256 = "ab".repeat(32);
        assert_eq!(ObjectId::parse(&sha256).unwrap().hex(), sha256);
        assert!(ObjectId::parse("abc").is_none());
        assert!(ObjectId::parse("zz").is_none());
        assert!(ObjectId::parse(&"ab".repeat(33)).is_none());
    }

    #[test]
    fn default_revisions_skip_head_without_commits() {
        let query = GraphQuery::default();
        let unborn = Head::Unborn { name: "main".into() };
        assert_eq!(revisions(&query, &unborn).unwrap(), ["--branches", "--remotes", "--tags"]);
        let refs = GraphQuery { refs: Some(vec!["--all".into()]), ..Default::default() };
        assert!(revisions(&refs, &unborn).is_err());
    }
}
