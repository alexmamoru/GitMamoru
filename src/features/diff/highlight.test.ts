import { describe, expect, it } from "vitest";

import { highlightLine, highlightLines, languageFor } from "./highlight";

describe("syntax highlighting", () => {
  it("picks the language from the file name", () => {
    expect(languageFor("web/modules/custom/x/x.module")).toBe("php");
    expect(languageFor("templates/node.html.twig")).toBe("twig");
    expect(languageFor("src/App.tsx")).toBe("typescript");
    expect(languageFor("Dockerfile")).toBe("dockerfile");
    expect(languageFor("LICENSE")).toBeNull();
  });

  it("escapes text and adds only highlight.js spans", () => {
    const html = highlightLine('const x = "<b>";', "javascript");
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).toMatch(/<span class="hljs-keyword">const<\/span>/);
    expect(highlightLine("<script>", null)).toBe("&lt;script&gt;");
  });

  it("highlights a whole text with spans closed on each line", () => {
    const text = "<?php\n/**\n * Rows <b>\n */\nfunction a() {}";
    const lines = highlightLines(text, "php");
    expect(lines).toHaveLength(5);
    // The comment keeps its colour on every line it spans.
    for (const line of lines.slice(1, 4))
      expect(line).toMatch(/^<span class="hljs-comment">/);
    expect(lines[2]).toContain("&lt;b&gt;");
    for (const line of lines) {
      const opened = (line.match(/<span/g) ?? []).length;
      const closed = (line.match(/<\/span>/g) ?? []).length;
      expect(opened).toBe(closed);
    }
    expect(highlightLines("a\n<b>", null)).toEqual(["a", "&lt;b&gt;"]);
  });

  it("never turns file content into markup (SEC-17)", () => {
    const hostile = [
      "<?php echo '<img src=x onerror=alert(1)>'; ?>",
      "/* <script>alert(1)</script>",
      "*/ $a = \"</span><b onclick=x>\";",
    ].join("\n");
    for (const html of [
      ...highlightLines(hostile, "php"),
      ...highlightLines(hostile, null),
      ...hostile.split("\n").map((line) => highlightLine(line, "php")),
    ]) {
      // Only highlight.js spans: no other element can come from the text.
      expect(html.replace(/<span class="hljs-[\w-]+(?: [\w-]+)*">|<\/span>/g, "")).not.toMatch(/[<>]/);
    }
  });
});

