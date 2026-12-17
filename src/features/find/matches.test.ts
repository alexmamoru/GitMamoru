import { describe, expect, it } from "vitest";

import { highlightLine } from "../diff/highlight";
import { findMatches, markHtml, matchFrom } from "./matches";

const line = (row: number, text: string) => ({ row, column: "one", text });
const text = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

describe("findMatches", () => {
  it("takes the query literally, with or without case", () => {
    const lines = [line(0, "a.b A.B axb"), line(3, "x-y/z (a.b)")];
    expect(findMatches(lines, "a.b", false).map((m) => [m.row, m.start])).toEqual(
      [
        [0, 0],
        [0, 4],
        [3, 7],
      ],
    );
    expect(findMatches(lines, "A.B", true)).toHaveLength(1);
    expect(findMatches(lines, "x-y/z (", false)).toHaveLength(1);
    expect(findMatches(lines, "", false)).toEqual([]);
    for (const special of ["[", "\\", "{{", "$", "^", "|", "*", "?"])
      expect(findMatches([line(0, special)], special, false)).toHaveLength(1);
    expect(findMatches([line(0, "Привет")], "привет", false)).toHaveLength(1);
  });

  it("starts from what is on screen, else from the top", () => {
    const matches = findMatches([line(1, "a"), line(9, "a")], "a", false);
    expect(matchFrom(matches, 5)).toBe(1);
    expect(matchFrom(matches, 20)).toBe(0);
  });
});

describe("markHtml", () => {
  const mark = (source: string, query: string, language: string | null) => {
    const ranges = findMatches([line(0, source)], query, false).map(
      (m, index) => ({ ...m, current: index === 0 }),
    );
    return markHtml(highlightLine(source, language), ranges);
  };

  it("marks text over syntax colours without changing it", () => {
    const source = `const name = "<b>&'x'" + name;`;
    const html = mark(source, 'name = "<b>&', "javascript");
    expect(text(html)).toBe(source);
    const marked = [...html.matchAll(/<mark[^>]*>([^]*?)<\/mark>/g)];
    expect(text(marked.map((m) => m[1]).join(""))).toBe('name = "<b>&');
    // Every mark lies within one piece of text: no tag inside.
    for (const m of marked) expect(m[1]).not.toMatch(/</);
  });

  it("keeps neighbouring matches apart and shows the current one", () => {
    expect(mark("aaa", "a", null)).toBe(
      '<mark data-current="true">a</mark><mark>a</mark><mark>a</mark>',
    );
  });

  it("never turns the text into markup", () => {
    const html = mark("<img src=x onerror=1>", "img src", null);
    expect(html).toBe(
      '&lt;<mark data-current="true">img src</mark>=x onerror=1&gt;',
    );
  });
});
