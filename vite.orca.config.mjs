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
          "side-panels.mjs",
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
    alias: {
      "@tauri-apps/api/core": at("src/orca/core.ts"),
      "@tauri-apps/api/event": at("src/orca/event.ts"),
    },
  },
  build: {
    target: "es2022",
    outDir: "dist-orca",
    rolldownOptions: { input: at("orca-plugin/tab.html") },
  },
});
