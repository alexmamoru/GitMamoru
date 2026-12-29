/**
 * Icons of files by their name or extension: Material Icon Theme (MIT). Every
 * icon is a file of its own in the build and is read when it is first shown.
 */
import {
  fileExtensions,
  fileNames,
  light,
} from "material-icon-theme/dist/material-icons.json";

const FILES = import.meta.glob<string>(
  [
    "/node_modules/material-icon-theme/icons/*.svg",
    "!/node_modules/material-icon-theme/icons/folder*.svg",
  ],
  { eager: true, query: "?url&no-inline", import: "default" },
);

/** Extensions the set does not know, or takes for something rarer (`inc`). */
const MORE_EXTENSIONS: Record<string, string> = {
  engine: "php",
  inc: "php",
  install: "php",
  module: "php",
  phar: "php",
  test: "php",
  theme: "php",
  info: "settings",
  make: "settings",
  neon: "yaml",
  kml: "xml",
  map: "json",
};

const own = (table: Record<string, string>, key: string) =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/** Names are looked up in lower case; the set has some with capitals. */
const lowerCase = (table: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(table).map(([key, icon]) => [key.toLowerCase(), icon]),
  );

interface Tables {
  names: Record<string, string>;
  extensions: Record<string, string>;
}
const DARK: Tables = {
  names: lowerCase(fileNames),
  extensions: { ...lowerCase(fileExtensions), ...MORE_EXTENSIONS },
};
/** Only the icons that would be too pale on a light background. */
const LIGHT: Tables = {
  names: lowerCase(light.fileNames),
  extensions: lowerCase(light.fileExtensions),
};

/** The most exact match: a name (with its folder first), then the longest extension. */
function find({ names, extensions }: Tables, path: string): string | undefined {
  const parts = path.toLowerCase().split("/");
  const name = parts.at(-1) ?? "";
  const named = own(names, parts.slice(-2).join("/")) ?? own(names, name);
  if (named) return named;
  for (let dot = name.indexOf("."); dot !== -1; dot = name.indexOf(".", dot + 1)) {
    const icon = own(extensions, name.slice(dot + 1));
    if (icon) return icon;
  }
  return undefined;
}

/** Name of a file's icon; `file` when its kind is not known. */
export function fileIconName(path: string, onLight = false): string {
  // A repository inside this one is listed as a folder.
  if (path.endsWith("/")) return "git";
  const icon = find(DARK, path);
  if (!icon) return "file";
  return (onLight ? find(LIGHT, path) : undefined) ?? icon;
}

/** Address of an icon's picture. */
export function fileIconUrl(icon: string): string | undefined {
  const folder = "/node_modules/material-icon-theme/icons/";
  return FILES[`${folder}${icon}.svg`] ?? FILES[`${folder}${icon}.clone.svg`];
}
