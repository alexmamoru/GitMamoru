import { describe, expect, it } from "vitest";

import { segments } from "./markers";
import { provenance, similarity, wordChanges } from "./provenance";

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
      { origin: "b" },
      { origin: "a" },
      { origin: "bModified", source: "  log('found');" },
      { origin: "new" },
      null,
      null,
    ]);
  });

  it("marks conflicts still in the output, and edits of the common text", () => {
    const output = merged.replace("function a() {", "function renamed() {");
    const origins = provenance(parts, output);
    expect(origins[0]).toEqual({ origin: "new" });
    expect(origins.slice(1, 8).every((o) => o?.origin === "unresolved")).toBe(
      true,
    );
    expect(origins[8]).toBeNull();
  });

  it("compares lines without their indentation", () => {
    expect(similarity("  return $a;", "return $a;")).toBe(1);
    expect(similarity("return $a;", "return $b;")).toBeGreaterThan(0.5);
    expect(similarity("return $a;", "while (true) {}")).toBeLessThan(0.5);
  });

  it("finds the changed words of a line", () => {
    const source = "  log('found');";
    const line = "  log('found', ['id' => $id]);";
    const { added, removed } = wordChanges(source, line);
    expect(added.map(([a, b]) => line.slice(a, b))).toEqual([", ['id' => $id]"]);
    expect(removed).toEqual([]);
    const swap = wordChanges("$a = load($id);", "$a = find($id);");
    expect(swap.added.map(([a, b]) => "$a = find($id);".slice(a, b))).toEqual(["find"]);
    expect(swap.removed.map(([a, b]) => "$a = load($id);".slice(a, b))).toEqual(["load"]);
  });

  it("matches a long text after an edit by its last lines", () => {
    const text = (mark: string) =>
      Array.from({ length: 7000 }, (_, i) =>
        i % 10 ? "  same();" : `line ${String(i)}`,
      )
        .join("\n")
        .replace("line 1000\n", `line 1000${mark}\n`)
        .replace("line 6000\n", `line 6000${mark}\n`) + "\n";
    const origins = provenance([{ kind: "text", text: text("") }], text(" x"));
    const edited = origins.flatMap((o, line) => (o ? [line] : []));
    expect(edited).toEqual([1000, 6000]);
  });
});
