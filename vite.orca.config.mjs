/** Builds the Orca plugin into `dist-orca` (see orca-plugin/README.md). */
import { copyFileSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

let out;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "plugin-files",
      configResolved: ({ build }) => {
        out = resolve(build.outDir);
      },
      closeBundle() {
        for (const file of [
          "orca-plugin.json",
          "worker.mjs",
          "folder.mjs",
          "program.mjs",
          "program.json",
          "panel.html",
          "images/graph.png",
          "images/changes.png",
        ])
          cpSync(at(`orca-plugin/${file}`), join(out, file));
        // The page of the catalog, not the notes for developers.
        copyFileSync(at("orca-plugin/LISTING.md"), join(out, "README.md"));
        copyFileSync(at("src-tauri/icons/256x256.png"), join(out, "icon.png"));
        copyFileSync(at("LICENSE"), join(out, "LICENSE"));
      },
    },
  ],
  base: "./",
  resolve: {
    alias: [
      { find: "@tauri-apps/api/core", replacement: at("src/orca/core.ts") },
      { find: "@tauri-apps/api/event", replacement: at("src/orca/event.ts") },
      {
        find: /^\.\/iconPictures$/,
        replacement: at("src/orca/iconPictures.ts"),
      },
    ],
  },
  build: {
    target: "es2022",
    outDir: "dist-orca",
    rolldownOptions: {
      input: at("orca-plugin/tab.html"),
      output: {
        codeSplitting: {
          groups: [{ name: "icons", test: /material-icon-theme/ }],
        },
      },
    },
  },
});
