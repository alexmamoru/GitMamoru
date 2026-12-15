import { describe, expect, it } from "vitest";

import { dateProblem, toFilter } from "./GraphFilters";

describe("graph filter drafts", () => {
  it("applies only complete dates", () => {
    expect(dateProblem("")).toBe(false);
    expect(dateProblem("2026-01-31")).toBe(false);
    expect(dateProblem("2026-01")).toBe(true);
    expect(dateProblem("31.01.2026")).toBe(true);
  });

  it("turns empty fields into null and ignores incomplete dates", () => {
    expect(
      toFilter({
        author: " ann ",
        text: "",
        since: "2026-01",
        until: "2026-02-01",
        path: " src/ ",
        kind: "",
      }),
    ).toEqual({
      author: "ann",
      text: null,
      since: null,
      until: "2026-02-01",
      path: "src/",
      kind: null,
    });
  });
});
