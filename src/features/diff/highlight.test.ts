import { describe, expect, it } from "vitest";

import { highlightLine, languageFor } from "./highlight";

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
});
