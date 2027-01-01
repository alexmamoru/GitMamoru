/** Builds the Orca plugin into `dist-orca` (see orca-plugin/README.md). */
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "plugin-files",
      closeBundle() {
        for (const file of [
          "orca-plugin.json",
          "worker.mjs",
          "folder.mjs",
          "side-panels.mjs",
          "panel.html",
          "README.md",
        ])
          copyFileSync(at(`orca-plugin/${file}`), at(`dist-orca/${file}`));
        copyFileSync(
          at("src-tauri/icons/256x256.png"),
          at("dist-orca/icon.png"),
        );
        copyFileSync(at("LICENSE"), at("dist-orca/LICENSE"));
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
