import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNotifications } from "./notifications";

const push = (kind: "info" | "error" | "success" | "warning", text: string) => {
  useNotifications.getState().push({ kind, text, detail: null });
};
const texts = () => useNotifications.getState().items.map((n) => n.text);

beforeEach(() => {
  vi.useFakeTimers();
  useNotifications.setState({ items: [] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("notifications", () => {
  it("information disappears after a while, errors stay", () => {
    push("info", "i");
    push("error", "e");
    vi.advanceTimersByTime(10_000);
    expect(texts()).toEqual(["e"]);
  });

  it("success and warnings go away on their own, warnings later", () => {
    push("success", "s");
    push("warning", "w");
    vi.advanceTimersByTime(5_000);
    expect(texts()).toEqual(["w"]);
    vi.advanceTimersByTime(5_000);
    expect(texts()).toEqual([]);
  });

  it("keeps only the newest information notices", () => {
    push("error", "e");
    ["1", "2", "3", "4", "5"].forEach((n) => {
      push("info", n);
    });
    expect(texts()).toEqual(["e", "3", "4", "5"]);
  });
});
