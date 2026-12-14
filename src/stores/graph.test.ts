import { describe, expect, it } from "vitest";

import type { GraphRow } from "../types/generated/GraphRow";
import {
  MAX_PAGES,
  PAGE_SIZE,
  type GraphView,
  graphRow,
  withPage,
} from "./graph";

const rows = (page: number) => [{ subject: `p${String(page)}` } as GraphRow];

describe("graph page cache", () => {
  it("finds rows through their page", () => {
    const pages = withPage(new Map(), 2, [{ subject: "x" } as GraphRow]);
    const view = { pages } as unknown as GraphView;
    expect(graphRow(view, 2 * PAGE_SIZE)?.subject).toBe("x");
    expect(graphRow(view, 0)).toBeUndefined();
  });

  it("keeps at most MAX_PAGES, dropping the pages farthest from the new one", () => {
    let pages = new Map<number, readonly GraphRow[]>();
    for (let page = 0; page < MAX_PAGES; page++)
      pages = withPage(pages, page, rows(page));
    pages = withPage(pages, MAX_PAGES, rows(MAX_PAGES));
    expect(pages.size).toBe(MAX_PAGES);
    expect(pages.has(0)).toBe(false);
    expect(pages.has(MAX_PAGES)).toBe(true);
  });
});
