import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Written by scripts/write-version.mjs before every build.
const version = existsSync("public/version.txt") ? readFileSync("public/version.txt", "utf8").trim() : "";

export default defineConfig({
  plugins: [react()],
  define: { __VERSION__: JSON.stringify(version) },
  build: { chunkSizeWarningLimit: 800 },
});
