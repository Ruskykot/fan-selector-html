import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// Сборка — один автономный HTML: JS и CSS инлайнятся плагином viteSingleFile,
// справочники data/*.json попадают в бандл через import в src/core/data.ts.
export default defineConfig({
  base: "./",
  plugins: [react(), viteSingleFile()],
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
