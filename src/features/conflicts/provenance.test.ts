import { describe, expect, it } from "vitest";

import { segments } from "./markers";
import { provenance, similarity } from "./provenance";

const merged = [
  "function a() {",
  "<<<<<<< HEAD",
  "  $x = load($id);",
  "  $x->save();",
  "=======",
  "  $x = find($id) ?? create();",
  "  log('found');",
  ">>>>>>> other",
  "}",
  "",
].join("\n");
const parts = segments(merged);

describe("origin of output lines", () => {
  it("tells taken, changed and new lines apart", () => {
    const output = [
      "function a() {",
      "  $x = find($id) ?? create();",
      "  $x->save();",
      "  log('found', ['id' => $id]);",
      "  cache_clear();",
      "}",
      "",
    ].join("\n");
    expect(provenance(parts, output)).toEqual([
      null,
      "b",
      "a",
      "bModified",
      "new",
      null,
      null,
    ]);
  });

  it("marks conflicts still in the output, and edits of the common text", () => {
    const output = merged.replace("function a() {", "function renamed() {");
    const origins = provenance(parts, output);
    expect(origins[0]).toBe("new");
    expect(origins.slice(1, 8).every((o) => o === "unresolved")).toBe(true);
    expect(origins[8]).toBeNull();
  });

  it("compares lines without their indentation", () => {
    expect(similarity("  return $a;", "return $a;")).toBe(1);
    expect(similarity("return $a;", "return $b;")).toBeGreaterThan(0.5);
    expect(similarity("return $a;", "while (true) {}")).toBeLessThan(0.5);
  });
});
