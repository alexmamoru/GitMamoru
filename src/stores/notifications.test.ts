import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notifySuccess, reportError, useNotifications } from "./notifications";
import { useSettings } from "./settings";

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
    // Default: 6 seconds, warnings half as long again (SET-10).
    push("success", "s");
    push("warning", "w");
    vi.advanceTimersByTime(7_000);
    expect(texts()).toEqual(["w"]);
    vi.advanceTimersByTime(3_000);
    expect(texts()).toEqual([]);
  });

  it("success notices can be turned off; errors cannot", () => {
    useSettings.setState({ notifySuccess: false });
    notifySuccess("done");
    reportError({ code: "internal", message: "", detail: null });
    expect(texts()).toHaveLength(1);
    useSettings.setState({ notifySuccess: true });
  });

  it("keeps only the newest information notices", () => {
    push("error", "e");
    ["1", "2", "3", "4", "5"].forEach((n) => {
      push("info", n);
    });
    expect(texts()).toEqual(["e", "3", "4", "5"]);
  });
});
