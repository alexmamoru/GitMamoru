//! The branch highlighted in the graph (GRAPH-15): its commits, where it was
//! created from and where it was merged.
//!
//! Git keeps none of that, so it is read from the history. A branch is the
//! chain of first parents from its tip down to the first commit that is also
//! on such a chain of a main branch (`main`, `prod`, `develop`, ...): there it
//! was created. A merge into another branch is a commit off the chain with one
//! of the branch's commits as a further parent.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use ts_rs::TS;

use super::{GraphSession, MAX_LOCATE, ObjectId, RowKind, StoredRow};
use crate::git::GitError;
use crate::git::graph::EdgeKind;
use crate::git::refs::{RefInfo, RefKind};

/// Longest branch followed, e.g. when a main branch itself is highlighted.
const MAX_COMMITS: usize = 20_000;

/// Branches others are created from. When several hold the commit a branch
/// starts at, the first of them is named.
const MAIN_BRANCHES: &[&str] = &[
    "main",
    "master",
    "trunk",
    "prod",
    "production",
    "preprod",
    "pre-prod",
    "staging",
    "stage",
    "recette",
    "develop",
    "development",
    "dev",
    "test",
    "testing",
];

/// A part of a line of the graph: the lines of `color` from row `from` to row `to`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct TraceLine {
    pub color: u16,
    pub from: u32,
    pub to: u32,
}

/// A commit of another branch that the highlighted one is joined to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct TraceLink {
    pub index: u32,
    pub oid: String,
    /// The other branch, when it is known.
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct BranchTrace {
    /// `None` for a deleted branch whose merge does not name it.
    pub name: Option<String>,
    /// Rows of the branch's commits, newest first.
    pub commits: Vec<u32>,
    pub lines: Vec<TraceLine>,
    /// Where the branch was created; `None` when it goes down to a first commit.
    pub base: Option<TraceLink>,
    /// Merges of the branch into others, newest first.
    pub merges: Vec<TraceLink>,
}

/// A branch by the name users know it by: `x` for `refs/heads/x` and
/// `refs/remotes/origin/x`.
pub(super) struct Branch {
    full_name: String,
    short: String,
    oid: Option<ObjectId>,
}

pub(super) fn branches(refs: &[RefInfo]) -> Vec<Branch> {
    refs.iter()
        .filter(|info| info.kind != RefKind::Tag)
        .map(|info| {
            let prefix = info.remote.as_ref().map(|remote| format!("{remote}/"));
            let short = prefix.as_deref().and_then(|p| info.name.strip_prefix(p)).unwrap_or(&info.name);
            Branch { full_name: info.full_name.clone(), short: short.to_owned(), oid: ObjectId::parse(&info.oid) }
        })
        .collect()
}

fn main_rank(name: &str) -> Option<usize> {
    MAIN_BRANCHES
        .iter()
        .position(|main| *main == name)
        .or_else(|| (name.starts_with("release/") || name.starts_with("release-")).then_some(MAIN_BRANCHES.len()))
}

/// `b` in "Merge branch 'a' into 'b'", as Git and the hosting services write it.
fn merged_into(subject: &str) -> Option<&str> {
    let (_, target) = subject.strip_prefix("Merge ")?.rsplit_once(" into ")?;
    let target = target.trim().trim_matches(['\'', '"']);
    (!target.is_empty() && !target.contains(' ')).then_some(target)
}

/// `a` in "Merge branch 'a' into 'b'" or "Merge pull request #1 from user/a".
fn merged_branch(subject: &str) -> Option<&str> {
    let rest = subject.strip_prefix("Merge ")?;
    if let Some(rest) = rest.strip_prefix("pull request ") {
        let source = rest.split_once(" from ")?.1.split_whitespace().next()?;
        return Some(source.split_once('/').map_or(source, |(_, name)| name));
    }
    let remote = rest.starts_with("remote-tracking ");
    let name = rest.split_once("branch '")?.1.split_once('\'')?.0;
    Some(if remote { name.split_once('/').map_or(name, |(_, n)| n) } else { name })
}

fn index(i: usize) -> u32 {
    u32::try_from(i).unwrap_or(u32::MAX)
}

/// Colour of the line from a merge to its parent number `n`: each parent has
/// one outgoing edge, in order.
fn parent_color(row: &StoredRow, n: usize) -> u16 {
    row.edges.iter().filter(|e| e.kind == EdgeKind::Out).nth(n).map_or(row.color, |e| e.color)
}

/// A commit of the branch: its row, and the merges that take it, as rows with
/// the number of the parent it is.
struct Member {
    row: usize,
    merges: Vec<(usize, usize)>,
}

impl GraphSession {
    fn commit_at(&self, i: usize) -> Option<(&StoredRow, ObjectId)> {
        let row = self.rows.get(i).filter(|row| row.kind == RowKind::Commit)?;
        Some((row, row.oid?))
    }

    /// Whether the first parents of row `from` lead to row `to`, below it.
    fn leads_to(&self, from: usize, to: usize) -> bool {
        let mut next = self.commit_at(from).map(|(_, oid)| oid);
        for i in from..=to {
            let Some((row, oid)) = self.commit_at(i) else { continue };
            if next == Some(oid) {
                if i == to {
                    return true;
                }
                next = row.parents.first().copied();
            }
        }
        false
    }

    /// The topmost commit of the line drawn through row `from`.
    fn line_top(&self, from: usize) -> usize {
        let mut top = from;
        for i in (0..from).rev() {
            let (Some((row, _)), Some((below, oid))) = (self.commit_at(i), self.commit_at(top)) else { continue };
            if row.color == below.color && row.parents.first() == Some(&oid) {
                top = i;
            }
        }
        top
    }

    fn branch_of_line(&self, row: &StoredRow) -> Option<&Branch> {
        let name = self.ref_names.get(row.line_ref? as usize)?;
        self.branches.iter().find(|branch| &branch.full_name == name)
    }

    /// The branch commit `oid` belongs to: the one called `chosen` (a full
    /// name), else a branch at the commit, else the one whose line it is on.
    /// `None` when the commit is not in the graph.
    pub fn trace_branch(&mut self, oid: &str, chosen: Option<&str>) -> Result<Option<BranchTrace>, GitError> {
        if self.flat {
            return Ok(None);
        }
        let Some(clicked) = self.locate(oid)?.map(|i| i as usize) else { return Ok(None) };
        let Some((row, clicked_oid)) = self.commit_at(clicked) else { return Ok(None) };

        let named = self
            .branches
            .iter()
            .find(|b| b.oid == Some(clicked_oid) && Some(b.full_name.as_str()) == chosen)
            .or_else(|| {
                let best = self.ref_at.get(oid).and_then(|&i| self.ref_names.get(i as usize));
                let here = || self.branches.iter().filter(|b| b.oid == Some(clicked_oid));
                here().find(|b| Some(&b.full_name) == best).or_else(|| here().next())
            })
            .or_else(|| self.branch_of_line(row))
            .map(|b| b.short.clone());

        // A branch may be known at several places, e.g. here and on a remote
        // that is ahead: the newest one that still holds the commit counts.
        let tip = match &named {
            Some(name) => {
                let tips: HashSet<[u8; 32]> =
                    self.branches.iter().filter(|b| &b.short == name).filter_map(|b| Some(b.oid?.bytes)).collect();
                (0..clicked)
                    .filter(|&i| self.commit_at(i).is_some_and(|(_, oid)| tips.contains(&oid.bytes)))
                    .find(|&i| self.leads_to(i, clicked))
                    .unwrap_or(clicked)
            }
            None => self.line_top(clicked),
        };
        self.follow(tip, named).map(Some)
    }

    fn follow(&mut self, tip: usize, name: Option<String>) -> Result<BranchTrace, GitError> {
        let own_rank = name.as_deref().and_then(main_rank);
        // For each commit awaited by the chain of a main branch, the best of them.
        let mut mains: HashMap<[u8; 32], (usize, String)> = HashMap::new();
        let expect = |mains: &mut HashMap<[u8; 32], (usize, String)>, oid: ObjectId, main: (usize, String)| {
            let best = mains.entry(oid.bytes).or_insert_with(|| main.clone());
            if main < *best {
                *best = main;
            }
        };
        for branch in &self.branches {
            let (Some(rank), Some(oid)) = (main_rank(&branch.short), branch.oid) else { continue };
            // A main branch starts only at one that ranks before it.
            if Some(&branch.short) != name.as_ref() && own_rank.is_none_or(|own| rank < own) {
                expect(&mut mains, oid, (rank, branch.short.clone()));
            }
        }

        let mut members: Vec<Member> = Vec::new();
        let mut base: Option<(usize, Option<String>)> = None;
        // Merges seen so far by the commits they take.
        let mut merges: HashMap<[u8; 32], Vec<(usize, usize)>> = HashMap::new();
        let mut next: Option<ObjectId> = None;
        let mut i = 0;
        // Children come before their parents, so one pass from the top knows
        // of every commit whether a main branch or a merge leads to it.
        while i < MAX_LOCATE && members.len() < MAX_COMMITS {
            self.load_until(i + 1)?;
            if i >= self.rows.len() {
                break;
            }
            let Some((row, oid)) = self.commit_at(i) else {
                i += 1;
                continue;
            };
            let main = mains.remove(&oid.bytes);
            let taken = merges.remove(&oid.bytes).unwrap_or_default();
            let own = i == tip || next == Some(oid);
            if own && i != tip && main.is_some() {
                base = main.map(|(_, name)| (i, Some(name)));
                break;
            }
            for (n, parent) in row.parents.iter().enumerate().skip(1) {
                merges.entry(parent.bytes).or_default().push((i, n));
            }
            let parent = row.parents.first().copied();
            if own {
                members.push(Member { row: i, merges: taken });
                // Nothing was committed on the branch yet, or a main branch
                // was moved forward to it: it starts right here.
                if let (Some((_, name)), None) = (&main, own_rank) {
                    base = Some((i, Some(name.clone())));
                    break;
                }
                next = parent;
                if next.is_none() {
                    break;
                }
            } else if let (Some(main), Some(parent)) = (main, parent) {
                expect(&mut mains, parent, main);
            }
            i += 1;
        }

        // Without a main branch below, it starts where its line leaves another.
        if base.is_none() && own_rank.is_none() {
            let color = self.rows[tip].color;
            if let Some(k) = members.iter().position(|m| self.rows[m.row].color != color) {
                let at = members[k].row;
                base = Some((at, self.branch_of_line(&self.rows[at]).map(|b| b.short.clone())));
                members.truncate(k);
            }
        }
        Ok(self.describe(name, &members, base))
    }

    fn describe(&self, name: Option<String>, members: &[Member], base: Option<(usize, Option<String>)>) -> BranchTrace {
        let own: HashSet<usize> = members.iter().map(|m| m.row).collect();
        let link = |i: usize, name: Option<String>| TraceLink {
            index: index(i),
            oid: self.rows[i].oid.map(|oid| oid.hex()).unwrap_or_default(),
            name,
        };
        let mut lines = Vec::new();
        let ends = members.iter().skip(1).map(|m| m.row).chain(base.as_ref().map(|(i, _)| *i));
        for (member, to) in members.iter().zip(ends) {
            if to > member.row {
                lines.push(TraceLine { color: self.rows[member.row].color, from: index(member.row), to: index(to) });
            }
        }
        let mut taken: Vec<usize> = Vec::new();
        for member in members {
            for &(merge, n) in member.merges.iter().filter(|(merge, _)| !own.contains(merge)) {
                let color = parent_color(&self.rows[merge], n);
                lines.push(TraceLine { color, from: index(merge), to: index(member.row) });
                taken.push(merge);
            }
        }
        taken.sort_unstable();
        taken.dedup();
        let name = name.or_else(|| {
            let tip = members.first()?;
            let (merge, _) = tip.merges.first()?;
            merged_branch(&self.rows[*merge].subject).map(str::to_owned)
        });
        let merges = taken
            .into_iter()
            .map(|i| {
                let row = &self.rows[i];
                let into = merged_into(&row.subject).or_else(|| self.branch_of_line(row).map(|b| b.short.as_str()));
                link(i, into.map(str::to_owned))
            })
            .collect();
        BranchTrace {
            name,
            commits: members.iter().map(|m| index(m.row)).collect(),
            lines,
            base: base.map(|(i, name)| link(i, name)),
            merges,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_from_merge_messages() {
        assert_eq!(merged_into("Merge branch '12' into 'preprod'"), Some("preprod"));
        assert_eq!(merged_into("Merge branch 'a' into b"), Some("b"));
        assert_eq!(merged_into("Merge branch 'a' of example.org:x/y into a"), Some("a"));
        assert_eq!(merged_into("Merge branch 'a'"), None);
        assert_eq!(merged_into("Move files into place"), None);
        assert_eq!(merged_branch("Merge branch 'fix/a' into 'prod'"), Some("fix/a"));
        assert_eq!(merged_branch("Merge remote-tracking branch 'origin/fix/a' into b"), Some("fix/a"));
        assert_eq!(merged_branch("Merge pull request #7 from ann/fix/a"), Some("fix/a"));
        assert_eq!(merged_branch("merge"), None);
    }
}
