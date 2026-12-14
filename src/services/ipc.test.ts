import { describe, expect, it } from "vitest";

import { toAppError } from "./ipc";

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
