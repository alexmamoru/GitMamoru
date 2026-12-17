/** The highlighted branch (GRAPH-15) as the graph view needs it. */
import type { BranchTrace } from "../../types/generated/BranchTrace";
import type { Edge } from "../../types/generated/Edge";
import type { GraphRow } from "../../types/generated/GraphRow";
import type { TraceLine } from "../../types/generated/TraceLine";
import type { TraceLink } from "../../types/generated/TraceLink";

/** What a row's badges say: the branch starts here, or was merged here. */
export interface TraceMark {
  base?: { name: string | null };
  merge?: { name: string | null };
}

export interface TraceView {
  commits: ReadonlySet<number>;
  /** Rows of other branches the branch is joined to. */
  marks: ReadonlyMap<number, TraceMark>;
  /** Parts of lines by their colour. */
  lines: ReadonlyMap<number, readonly TraceLine[]>;
}

export function traceView(trace: BranchTrace): TraceView {
  const marks = new Map<number, TraceMark>();
  if (trace.base) marks.set(trace.base.index, { base: trace.base });
  for (const merge of trace.merges)
    marks.set(merge.index, { ...marks.get(merge.index), merge });
  const lines = new Map<number, TraceLine[]>();
  for (const line of trace.lines)
    lines.set(line.color, [...(lines.get(line.color) ?? []), line]);
  return { commits: new Set(trace.commits), marks, lines };
}

/** Whether row `index` belongs to the branch or is joined to it. */
export function litRow(view: TraceView, index: number): boolean {
  return view.commits.has(index) || view.marks.has(index);
}

/** Whether an edge of row `index` is part of the branch's lines. */
export function litEdge(
  view: TraceView,
  index: number,
  row: GraphRow,
  edge: Edge,
): boolean {
  return (view.lines.get(edge.color) ?? []).some((line) => {
    if (index < line.from || index > line.to) return false;
    // At its ends a line only leaves the upper commit and enters the lower one.
    if (index === line.from) return edge.kind === "out" && edge.from === row.lane;
    if (index === line.to) return edge.kind === "in";
    return true;
  });
}

export interface MergeTarget {
  name: string | null;
  /** The merges into it, newest first. */
  links: TraceLink[];
}

/** The branches it was merged into, each once. */
export function mergeTargets(trace: BranchTrace): MergeTarget[] {
  const targets = new Map<string | null, TraceLink[]>();
  for (const link of trace.merges)
    targets.set(link.name, [...(targets.get(link.name) ?? []), link]);
  return [...targets].map(([name, links]) => ({ name, links }));
}

/** The merge to go to next: the one below the selected row, then the first again. */
export function nextLink(
  links: readonly TraceLink[],
  selected: number | null,
): TraceLink | undefined {
  return links.find((l) => selected !== null && l.index > selected) ?? links[0];
}
