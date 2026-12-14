import { describe, expect, it } from "vitest";

import { dueRepositories } from "./autoFetch";

describe("dueRepositories", () => {
  const last = new Map([
    ["/a", 0],
    ["/b", 50_000],
  ]);
  it("returns repositories whose interval has passed", () => {
    expect(dueRepositories(["/a", "/b"], 1, 60_000, last)).toEqual(["/a"]);
    expect(dueRepositories(["/a", "/b"], 1, 110_000, last)).toEqual([
      "/a",
      "/b",
    ]);
  });
  it("does nothing when turned off", () => {
    expect(dueRepositories(["/a"], 0, 1e12, last)).toEqual([]);
  });
});
