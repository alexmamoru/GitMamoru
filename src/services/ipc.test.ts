import { describe, expect, it } from "vitest";

import type { RepositorySnapshot } from "../types/generated/RepositorySnapshot";
import { edgesOf, stamped, toAppError } from "./ipc";

describe("toAppError", () => {
  it("passes a backend error through", () => {
    const error = { code: "database", message: "nope", detail: "disk full" };
    expect(toAppError(error)).toEqual(error);
  });

  it("fills a missing detail with null", () => {
    expect(toAppError({ code: "io", message: "x" })).toEqual({ code: "io", message: "x", detail: null });
  });

  it("wraps a thrown Error as internal and keeps its text as detail", () => {
    expect(toAppError(new TypeError("no ipc"))).toEqual({
      code: "internal",
      message: "Unexpected error while calling the backend.",
      detail: "no ipc",
    });
  });

  it("does not trust objects with an unknown code", () => {
    expect(toAppError({ code: "made_up", message: "x" }).code).toBe("internal");
  });

  it("handles strings and nullish values", () => {
    expect(toAppError("boom").detail).toBe("boom");
    expect(toAppError(undefined).detail).toBeNull();
  });
});

describe("edgesOf", () => {
  it("reads the numbers of each edge", () => {
    expect(edgesOf([0, 0, 3, 0, 1, 0, 2, 6])).toEqual([
      { from: 0, to: 0, color: 3, kind: "through", dashed: false },
      { from: 1, to: 0, color: 2, kind: "out", dashed: true },
    ]);
  });

  it("takes the edges of an older application as they are", () => {
    const edge = { from: 0, to: 1, color: 2, kind: "in", dashed: true } as const;
    expect(edgesOf([edge])).toEqual([edge]);
    expect(edgesOf([])).toEqual([]);
  });
});

describe("stamped", () => {
  it("keeps a stamp and makes a new one when there is none", () => {
    const snapshot = (changes: object) =>
      stamped({ changes } as unknown as RepositorySnapshot).changes?.stamp;
    expect(snapshot({ stamp: "a" })).toBe("a");
    expect(snapshot({})).toBeDefined();
    expect(snapshot({})).not.toBe(snapshot({}));
  });
});
