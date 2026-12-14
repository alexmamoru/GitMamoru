import { describe, expect, it } from "vitest";

import en from "./locales/en.json";
import ru from "./locales/ru.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe("bundled locales", () => {
  const base = flatten(en);
  const translated = flatten(ru);

  it("ru has exactly the keys of en", () => {
    expect([...translated.keys()].sort()).toEqual([...base.keys()].sort());
  });

  it("ru keeps the interpolation placeholders of en", () => {
    for (const [key, text] of base) {
      expect(placeholders(translated.get(key) ?? ""), key).toEqual(placeholders(text));
    }
  });

  it("has no empty strings", () => {
    for (const [key, text] of [...base, ...translated]) expect(text.trim(), key).not.toBe("");
  });
});
