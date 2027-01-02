/** Every icon is a file of its own in the build and is read when it is first shown. */
const FILES = import.meta.glob<string>(
  [
    "/node_modules/material-icon-theme/icons/*.svg",
    "!/node_modules/material-icon-theme/icons/folder*.svg",
  ],
  { eager: true, query: "?url&no-inline", import: "default" },
);

/** Address of the picture `<name>.svg` of the set. */
export const iconPicture = (name: string): string | undefined =>
  FILES[`/node_modules/material-icon-theme/icons/${name}.svg`];
