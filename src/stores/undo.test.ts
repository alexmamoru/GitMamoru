import { beforeEach, describe, expect, it } from "vitest";

import { UNDO_LIMIT, type UndoEntry, useUndo } from "./undo";

const entry = (name: string): UndoEntry => ({
  kind: "checkout",
  values: { name },
  mode: "keep",
  step: {
    before: { head: "main", headOid: "a1", branches: [], busy: false },
    after: { head: name, headOid: "a1", branches: [], busy: false },
  },
});

const history = () => useUndo.getState().histories["/r"];

describe("undo history", () => {
  beforeEach(() => {
    useUndo.setState({ histories: {} });
  });

  it("moves entries between undo and redo", () => {
    const { record, moved } = useUndo.getState();
    record("/r", entry("a"));
    record("/r", entry("b"));
    moved("/r", "undo");
    expect(history()?.past.map((e) => e.values.name)).toEqual(["a"]);
    expect(history()?.future.map((e) => e.values.name)).toEqual(["b"]);
    moved("/r", "redo");
    expect(history()?.past.map((e) => e.values.name)).toEqual(["a", "b"]);
    expect(history()?.future).toEqual([]);
  });

  it("a new operation drops what could be redone", () => {
    const { record, moved } = useUndo.getState();
    record("/r", entry("a"));
    moved("/r", "undo");
    record("/r", entry("c"));
    expect(history()?.future).toEqual([]);
    expect(history()?.past.map((e) => e.values.name)).toEqual(["c"]);
  });

  it("keeps a bounded history per repository", () => {
    const { record } = useUndo.getState();
    for (let i = 0; i < UNDO_LIMIT + 5; i++) record("/r", entry(String(i)));
    record("/other", entry("x"));
    expect(history()?.past).toHaveLength(UNDO_LIMIT);
    expect(history()?.past[0]?.values.name).toBe("5");
    expect(useUndo.getState().histories["/other"]?.past).toHaveLength(1);
  });
});
