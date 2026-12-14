import { describe, expect, it } from "vitest";

import en from "./locales/en.json";
import ru from "./locales/ru.json";
import uk from "./locales/uk.json";

type Tree = { [key: string]: string | Tree };

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

/** Keys without plural suffixes: languages have different plural forms. */
const baseKeys = (strings: Map<string, string>) => [...new Set([...strings.keys()].map((k) => k.replace(PLURAL_SUFFIX, "")))].sort();

const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe.each([
  ["ru", ru],
  ["uk", uk],
] as const)("bundled locale %s", (code, locale) => {
  const base = flatten(en);
  const translated = flatten(locale);

  it(`${code} has the keys of en, up to plural forms`, () => {
    expect(baseKeys(translated)).toEqual(baseKeys(base));
  });

  it("plural keys always have an 'other' form", () => {
    for (const strings of [base, translated]) {
      for (const key of strings.keys()) {
        if (PLURAL_SUFFIX.test(key)) expect(strings.has(key.replace(PLURAL_SUFFIX, "_other")), key).toBe(true);
      }
    }
  });

  it(`${code} keeps the interpolation placeholders of en`, () => {
    for (const [key, text] of base) {
      const counterpart = translated.get(key) ?? translated.get(key.replace(PLURAL_SUFFIX, "_other")) ?? "";
      expect(placeholders(counterpart), key).toEqual(placeholders(text));
    }
  });

  it("has no empty strings", () => {
    for (const [key, text] of [...base, ...translated]) expect(text.trim(), key).not.toBe("");
  });
});
