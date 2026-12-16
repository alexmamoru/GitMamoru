import { describe, expect, it } from "vitest";

import { highlightWithMarkers } from "./OutputEditor";

describe("highlighting an output with conflict markers", () => {
  it("does not let a PHP heredoc start at <<<<<<<", () => {
    const text = [
      "<?php",
      "<<<<<<< HEAD",
      "$a = 1;",
      "=======",
      "$a = 2;",
      ">>>>>>> topic",
      "function after() {}",
    ].join("\n");
    const html = highlightWithMarkers(text, "php");
    expect(html[1]).toBe("&lt;&lt;&lt;&lt;&lt;&lt;&lt; HEAD");
    // The code after the markers is still highlighted as code, not as a string.
    expect(html[6]).toContain('<span class="hljs-keyword">function</span>');
    expect(html[6]).not.toContain("hljs-string");
  });
});
