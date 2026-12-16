/**
 * Syntax highlighting of single diff lines (DIFF-2). Lines are highlighted
 * one at a time, so constructs spanning lines (block comments, multi-line
 * strings) are not always recognised.
 */
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import less from "highlight.js/lib/languages/less";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import twig from "highlight.js/lib/languages/twig";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const LANGUAGES = {
  bash,
  css,
  diff,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  less,
  makefile,
  markdown,
  php,
  python,
  ruby,
  rust,
  scss,
  sql,
  twig,
  typescript,
  xml,
  yaml,
};
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language);

const BY_EXTENSION: Record<string, keyof typeof LANGUAGES> = {
  sh: "bash",
  bash: "bash",
  css: "css",
  diff: "diff",
  patch: "diff",
  go: "go",
  ini: "ini",
  toml: "ini",
  env: "ini",
  java: "java",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  json: "json",
  less: "less",
  md: "markdown",
  php: "php",
  module: "php",
  inc: "php",
  install: "php",
  theme: "php",
  py: "python",
  rb: "ruby",
  rs: "rust",
  scss: "scss",
  sql: "sql",
  twig: "twig",
  ts: "typescript",
  tsx: "typescript",
  html: "xml",
  htm: "xml",
  xml: "xml",
  svg: "xml",
  vue: "xml",
  yml: "yaml",
  yaml: "yaml",
};

const BY_NAME: Record<string, keyof typeof LANGUAGES> = {
  Dockerfile: "dockerfile",
  Makefile: "makefile",
  "composer.lock": "json",
};

/** The highlighting language for a file, or `null` for plain text. */
export function languageFor(path: string): string | null {
  const name = path.split("/").pop() ?? path;
  if (name in BY_NAME) return BY_NAME[name] ?? null;
  const extension = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
  return BY_EXTENSION[extension] ?? null;
}

const cache = new Map<string, string>();
const CACHE_LIMIT = 20_000;
/** Very long lines (minified files) are shown without colours. */
const MAX_LENGTH = 2000;

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * HTML of a highlighted line. The result only contains the escaped text and
 * highlight.js' own `<span class="hljs-…">` elements.
 */
export function highlightLine(text: string, language: string | null): string {
  if (!language || text.length > MAX_LENGTH) return escape(text);
  const key = `${language}\n${text}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const html = hljs.highlight(text, { language, ignoreIllegals: true }).value;
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, html);
  return html;
}

export function escapeHtml(text: string): string {
  return escape(text);
}

/** Above this size a whole text is highlighted line by line (faster, less exact). */
const WHOLE_TEXT_LIMIT = 400_000;

/**
 * HTML of each line of a whole text, highlighted together so that
 * constructs spanning lines (block comments, strings) keep their colours.
 * Spans open at a line end are closed there and reopened on the next line.
 */
export function highlightLines(text: string, language: string | null): string[] {
  const lines = text.split("\n");
  if (!language) return lines.map(escape);
  if (text.length > WHOLE_TEXT_LIMIT) return lines.map((line) => highlightLine(line, language));
  const html = hljs.highlight(text, { language, ignoreIllegals: true }).value;
  const out: string[] = [];
  const open: string[] = [];
  let current = open.join("");
  const tag = /<span[^>]*>|<\/span>|\n/g;
  let last = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    current += html.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0] === "\n") {
      out.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else if (match[0] === "</span>") {
      open.pop();
      current += match[0];
    } else {
      open.push(match[0]);
      current += match[0];
    }
  }
  out.push(current + html.slice(last) + "</span>".repeat(open.length));
  return out;
}
