//! Lane allocation for the commit graph (GRAPH-7..10, RENDER-4).
//!
//! Commits arrive newest first, every commit before its parents (`git log
//! --date-order`). Each lane waits for one commit: the next first parent of
//! the line drawn in it. Placing a commit:
//!
//! 1. The commit takes the leftmost lane waiting for it; other lanes waiting
//!    for it end here and join it (a fork point seen from above). A commit no
//!    lane waits for is a branch tip and takes the leftmost free lane.
//! 2. Its lane then waits for its first parent. Every further parent (a
//!    merge, or an octopus merge) joins the lane already waiting for it, or
//!    opens a new lane to the right.
//!
//! Lanes never move sideways, freed lanes are reused, and the result depends
//! only on the commit order, so a reload of the same history draws the same
//! graph (GRAPH-10). The layout is pure data; drawing happens in the UI.

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum EdgeKind {
    /// A line passing the row in its lane, top to bottom.
    Through,
    /// From the top of the row in `from` into the commit node in `to`.
    In,
    /// From the commit node in `from` to the bottom of the row in `to`.
    Out,
}

/// One line segment within a row. Lanes are counted from the left.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Edge {
    pub from: u16,
    pub to: u16,
    /// Index into the lane palette; the UI wraps it around.
    pub color: u16,
    pub kind: EdgeKind,
    /// Part of a dotted line: from a stash to the commit it was made on.
    pub dashed: bool,
}

/// Writes edges as `from, to, color, kind` one after another; a dashed edge
/// has 4 added to its kind. `edgesOf` in `ipc.ts` reads them.
pub fn compact<S: serde::Serializer>(edges: &[Edge], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(edges.iter().flat_map(|e| {
        let kind = match e.kind {
            EdgeKind::Through => 0,
            EdgeKind::In => 1,
            EdgeKind::Out => 2,
        };
        [e.from, e.to, e.color, kind + if e.dashed { 4 } else { 0 }]
    }))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowLayout {
    pub lane: u16,
    pub color: u16,
    pub edges: Vec<Edge>,
}

#[derive(Debug, Clone)]
struct Lane {
    expects: String,
    color: u16,
    /// A stash's line: dotted, and never continued by the commit it ends at.
    dashed: bool,
}

#[derive(Debug, Default)]
pub struct LaneLayout {
    lanes: Vec<Option<Lane>>,
    next_color: u16,
}

fn index(i: usize) -> u16 {
    u16::try_from(i).unwrap_or(u16::MAX)
}

impl LaneLayout {
    pub fn new() -> Self {
        Self::default()
    }

    /// Number of lanes in use after the last row.
    pub fn width(&self) -> usize {
        self.lanes.len()
    }

    fn new_color(&mut self) -> u16 {
        let color = self.next_color;
        self.next_color = self.next_color.wrapping_add(1);
        color
    }

    /// Leftmost free lane, preferring lanes right of `after`.
    fn free_lane(&self, after: Option<usize>) -> usize {
        let free = |i: &usize| self.lanes[*i].is_none();
        after
            .and_then(|a| (a + 1..self.lanes.len()).find(free))
            .or_else(|| (0..self.lanes.len()).find(free))
            .unwrap_or(self.lanes.len())
    }

    fn put(&mut self, i: usize, lane: Lane) {
        if i == self.lanes.len() {
            self.lanes.push(Some(lane));
        } else {
            self.lanes[i] = Some(lane);
        }
    }

    /// Places the next commit and returns how to draw its row.
    pub fn push<P: AsRef<str>>(&mut self, oid: &str, parents: &[P]) -> RowLayout {
        self.place(oid, parents, false)
    }

    /// Places a stash: a row in its own lane whose dotted line runs down to
    /// the commit it was made on, and ends there.
    pub fn push_stash(&mut self, oid: &str, parent: &str) -> RowLayout {
        self.place(oid, &[parent], true)
    }

    fn place<P: AsRef<str>>(&mut self, oid: &str, parents: &[P], dashed: bool) -> RowLayout {
        let waiting: Vec<usize> = self
            .lanes
            .iter()
            .enumerate()
            .filter(|(_, lane)| lane.as_ref().is_some_and(|l| l.expects == oid))
            .map(|(i, _)| i)
            .collect();

        // The commit takes the leftmost lane waiting for it, a stash's dotted
        // lane included, as the reference does: the dotted line turns into the
        // commit's solid line in the same column.
        let (lane, color) = match waiting.first().copied() {
            Some(first) => (first, self.lanes[first].as_ref().map_or(0, |l| l.color)),
            None => (self.free_lane(None), self.new_color()),
        };

        // Upper half of the row: lines arriving from above.
        let mut edges = Vec::new();
        for (i, slot) in self.lanes.iter().enumerate() {
            let Some(l) = slot else { continue };
            let kind = if l.expects == oid { EdgeKind::In } else { EdgeKind::Through };
            let to = if kind == EdgeKind::In { lane } else { i };
            edges.push(Edge { from: index(i), to: index(to), color: l.color, kind, dashed: l.dashed });
        }
        for &i in &waiting {
            self.lanes[i] = None;
        }

        // Lower half: lines leaving towards the parents.
        if let Some((first, others)) = parents.split_first() {
            self.put(lane, Lane { expects: first.as_ref().to_owned(), color, dashed });
            edges.push(Edge { from: index(lane), to: index(lane), color, kind: EdgeKind::Out, dashed });
            for parent in others {
                let parent = parent.as_ref();
                // A merge whose other parent a stash's dotted line already
                // waits for joins that line, as the reference does: the line
                // is dotted down to the merge and solid from there on.
                let existing = self.lanes.iter().position(|l| l.as_ref().is_some_and(|l| l.expects == parent));
                let (target, target_color) = match existing {
                    Some(j) => {
                        let joined = self.lanes[j].as_mut().expect("lane found above");
                        joined.dashed = false;
                        (j, joined.color)
                    }
                    None => {
                        let j = self.free_lane(Some(lane));
                        let c = self.new_color();
                        self.put(j, Lane { expects: parent.to_owned(), color: c, dashed: false });
                        (j, c)
                    }
                };
                edges.push(Edge {
                    from: index(lane),
                    to: index(target),
                    color: target_color,
                    kind: EdgeKind::Out,
                    dashed: false,
                });
            }
        }
        while self.lanes.last().is_some_and(Option::is_none) {
            self.lanes.pop();
        }
        RowLayout { lane: index(lane), color, edges }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use EdgeKind::{In, Out, Through};

    fn e(from: u16, to: u16, color: u16, kind: EdgeKind) -> Edge {
        Edge { from, to, color, kind, dashed: false }
    }

    fn layout(history: &[(&str, &[&str])]) -> Vec<RowLayout> {
        let mut layout = LaneLayout::new();
        history.iter().map(|(oid, parents)| layout.push(oid, parents)).collect()
    }

    #[test]
    fn linear_history_stays_in_one_lane() {
        let rows = layout(&[("c", &["b"]), ("b", &["a"]), ("a", &[])]);
        assert_eq!(rows[0], RowLayout { lane: 0, color: 0, edges: vec![e(0, 0, 0, Out)] });
        assert_eq!(rows[1].edges, [e(0, 0, 0, In), e(0, 0, 0, Out)]);
        assert_eq!(rows[2].edges, [e(0, 0, 0, In)]);
    }

    #[test]
    fn branch_and_merge() {
        // m merges s2 into a2; both lines start from a1.
        let rows = layout(&[("m", &["a2", "s2"]), ("s2", &["s1"]), ("a2", &["a1"]), ("s1", &["a1"]), ("a1", &[])]);
        assert_eq!(rows[0].lane, 0);
        assert_eq!(rows[0].edges, [e(0, 0, 0, Out), e(0, 1, 1, Out)]);
        assert_eq!((rows[1].lane, rows[1].color), (1, 1));
        assert_eq!(rows[1].edges, [e(0, 0, 0, Through), e(1, 1, 1, In), e(1, 1, 1, Out)]);
        assert_eq!(rows[2].edges, [e(0, 0, 0, In), e(1, 1, 1, Through), e(0, 0, 0, Out)]);
        assert_eq!(rows[3].lane, 1);
        // The fork point joins both lines.
        assert_eq!(rows[4].lane, 0);
        assert_eq!(rows[4].edges, [e(0, 0, 0, In), e(1, 0, 1, In)]);
    }

    #[test]
    fn octopus_merge_opens_a_lane_per_parent() {
        let rows = layout(&[("o", &["a", "b", "c"]), ("c", &[]), ("b", &[]), ("a", &[])]);
        assert_eq!(rows[0].edges, [e(0, 0, 0, Out), e(0, 1, 1, Out), e(0, 2, 2, Out)]);
        assert_eq!((rows[1].lane, rows[1].color), (2, 2));
        assert_eq!((rows[2].lane, rows[2].color), (1, 1));
        assert_eq!((rows[3].lane, rows[3].color), (0, 0));
    }

    #[test]
    fn merge_parent_already_waited_for_joins_that_lane() {
        // t2 and t1 are tips; t1's line waits for p; the merge t2 also needs p.
        let rows = layout(&[("t1", &["p"]), ("t2", &["q", "p"]), ("q", &["p"]), ("p", &[])]);
        assert_eq!(rows[1].lane, 1);
        assert_eq!(rows[1].edges, [e(0, 0, 0, Through), e(1, 1, 1, Out), e(1, 0, 0, Out)]);
        let last = rows.last().unwrap();
        assert_eq!(last.lane, 0);
        assert_eq!(last.edges, [e(0, 0, 0, In), e(1, 0, 1, In)]);
    }

    #[test]
    fn a_merge_joins_a_stash_line_and_makes_it_solid() {
        // A stash on h, then m merges h into p: m's line to h joins the
        // stash's lane, which is solid from m down to h.
        let mut l = LaneLayout::new();
        let stash = l.push_stash("s", "h");
        assert_eq!(stash.lane, 0);
        let m = l.push("m", &["p", "h"]);
        let to_head = m.edges.iter().find(|e| e.kind == Out && e.from != e.to).unwrap();
        assert_eq!(to_head.to, 0, "into the stash's lane");
        assert!(!to_head.dashed);
        assert!(m.edges.iter().any(|e| e.kind == Through && e.from == 0 && e.dashed));
        let h = l.push("h", &["g"]);
        assert_eq!(h.lane, 0);
        assert!(h.edges.iter().filter(|e| e.kind == In).all(|e| !e.dashed));
    }

    #[test]
    fn free_lanes_are_reused_and_trailing_lanes_dropped() {
        let mut l = LaneLayout::new();
        l.push("a", &["x"]);
        l.push("b", &["y"]);
        assert_eq!(l.width(), 2);
        l.push("x", &[] as &[&str]);
        // Lane 0 is free again; a new tip takes it.
        assert_eq!(l.push("c", &["z"]).lane, 0);
        l.push("y", &[] as &[&str]);
        assert_eq!(l.width(), 1);
    }

    #[test]
    fn same_history_gives_the_same_layout() {
        let history: &[(&str, &[&str])] =
            &[("m", &["a", "b"]), ("b", &["c"]), ("a", &["c"]), ("d", &["c"]), ("c", &[])];
        assert_eq!(layout(history), layout(history));
    }

    #[test]
    fn many_parallel_lines() {
        let tips: Vec<String> = (0..50).map(|i| format!("t{i}")).collect();
        let mut l = LaneLayout::new();
        for tip in &tips {
            l.push(tip, &["root"]);
        }
        assert_eq!(l.width(), 50);
        let root = l.push("root", &[] as &[&str]);
        assert_eq!(root.lane, 0);
        assert_eq!(root.edges.iter().filter(|e| e.kind == In).count(), 50);
        assert_eq!(l.width(), 0);
    }

    #[test]
    fn a_stash_line_turns_into_its_commit_line() {
        let mut layout = LaneLayout::new();
        let stash = layout.push_stash("s", "a");
        assert!(stash.edges.iter().all(|e| e.dashed));
        // "a" takes the stash's lane: dotted above, solid from "a" down.
        let a = layout.push("a", &["b"]);
        assert_eq!(a.lane, stash.lane);
        let into = a.edges.iter().find(|e| e.kind == EdgeKind::In).unwrap();
        assert!(into.dashed);
        assert!(a.edges.iter().filter(|e| e.kind == EdgeKind::Out).all(|e| !e.dashed));
        // The stash lane is free again below.
        let b = layout.push::<&str>("b", &[]);
        assert!(b.edges.iter().all(|e| !e.dashed));
    }

    #[test]
    fn edges_are_sent_as_numbers() {
        #[derive(Serialize)]
        struct Row(#[serde(serialize_with = "compact")] Vec<Edge>);
        let dashed = Edge { dashed: true, ..e(1, 0, 2, Out) };
        assert_eq!(serde_json::to_string(&Row(vec![e(0, 0, 3, Through), dashed])).unwrap(), "[0,0,3,0,1,0,2,6]");
    }
}
