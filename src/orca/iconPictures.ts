/**
 * The plugin's `components/files/iconPictures`: all icons in one script, as
 * Orca's catalog holds back plugins of very many files.
 */
const SOURCES = import.meta.glob<string>(
  [
    "/node_modules/material-icon-theme/icons/*.svg",
    "!/node_modules/material-icon-theme/icons/folder*.svg",
  ],
  { eager: true, query: "?raw", import: "default" },
);

const addresses = new Map<string, string>();

/** Address of the picture `<name>.svg` of the set. */
export function iconPicture(name: string): string | undefined {
  const known = addresses.get(name);
  if (known) return known;
  const source = SOURCES[`/node_modules/material-icon-theme/icons/${name}.svg`];
  if (source === undefined) return undefined;
  const address = `data:image/svg+xml,${encodeURIComponent(source)}`;
  addresses.set(name, address);
  return address;
}
