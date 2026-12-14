import { describe, expect, it } from "vitest";

import { parseUserLocale } from "./userLocale";

describe("parseUserLocale", () => {
  it("accepts nested string tables", () => {
    const table = { a: "x", b: { c: "y", d: { e: "z" } } };
    expect(parseUserLocale(JSON.stringify(table))).toEqual(table);
  });

  it("accepts an empty table", () => {
    expect(parseUserLocale("{}")).toEqual({});
  });

  it.each([
    ["broken JSON", "{"],
    ["an array", "[]"],
    ["a string", '"text"'],
    ["null", "null"],
    ["a number leaf", '{"a":1}'],
    ["a null leaf", '{"a":null}'],
    ["an array leaf", '{"a":["x"]}'],
    ["a boolean deep inside", '{"a":{"b":{"c":true}}}'],
  ])("rejects %s", (_name, content) => {
    expect(parseUserLocale(content)).toBeNull();
  });

  it("rejects absurd nesting", () => {
    let content = '"x"';
    for (let i = 0; i < 20; i++) content = `{"k":${content}}`;
    expect(parseUserLocale(content)).toBeNull();
  });
});
