import { describe, expect, it } from "vitest";

import type { BranchTrace } from "../../types/generated/BranchTrace";
import type { Edge } from "../../types/generated/Edge";
import type { GraphRow } from "../../types/generated/GraphRow";
import { litEdge, litRow, mergeTargets, nextLink, traceView } from "./trace";

const link = (index: number, name: string | null) => ({
  index,
  oid: String(index),
  name,
});
const trace: BranchTrace = {
  name: "topic",
  commits: [3, 5],
  lines: [
    { color: 1, from: 3, to: 5 },
    { color: 1, from: 5, to: 8 },
    { color: 2, from: 0, to: 3 },
  ],
  base: link(8, "prod"),
  merges: [link(0, "preprod"), link(1, "test"), link(2, "preprod")],
};
const edge = (kind: Edge["kind"], color: number, from = 1, to = 1): Edge => ({
  kind,
  color,
  from,
  to,
  dashed: false,
});
const row = { lane: 1 } as GraphRow;

describe("highlighted branch", () => {
  const view = traceView(trace);

  it("lights its commits and the commits it is joined to", () => {
    expect([0, 3, 4, 8].map((i) => litRow(view, i))).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect(view.marks.get(8)?.base?.name).toBe("prod");
    expect(view.marks.get(2)?.merge?.name).toBe("preprod");
  });

  it("lights only its part of a line", () => {
    expect(litEdge(view, 4, row, edge("through", 1))).toBe(true);
    expect(litEdge(view, 4, row, edge("through", 7))).toBe(false);
    // Below the commit it starts from, the line is another branch's.
    expect(litEdge(view, 8, row, edge("in", 1))).toBe(true);
    expect(litEdge(view, 8, row, edge("out", 1))).toBe(false);
    expect(litEdge(view, 9, row, edge("through", 1))).toBe(false);
    // Above the merge, the line it joins belongs to someone else.
    expect(litEdge(view, 0, row, edge("through", 2, 2, 2))).toBe(false);
    expect(litEdge(view, 0, row, edge("out", 2, 1, 2))).toBe(true);
  });

  it("groups merges by branch and steps through them", () => {
    const [preprod, test] = mergeTargets(trace);
    expect(preprod?.links.map((l) => l.index)).toEqual([0, 2]);
    expect(test?.name).toBe("test");
    const links = preprod?.links ?? [];
    expect(nextLink(links, null)?.index).toBe(0);
    expect(nextLink(links, 0)?.index).toBe(2);
    expect(nextLink(links, 2)?.index).toBe(0);
  });
});
