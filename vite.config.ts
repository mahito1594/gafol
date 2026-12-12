import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

const webRoot = fileURLToPath(new URL("./src/web", import.meta.url));

export default defineConfig({
  root: webRoot,
  plugins: [solid()],
  build: {
    outDir: fileURLToPath(new URL("./dist/web", import.meta.url)),
    emptyOutDir: true,
    // Mermaid ships large, lazily loaded diagram chunks; they are served locally.
    chunkSizeWarningLimit: 2000,
  },
  server: {
    // During `pnpm dev`, forward API calls to a running `gafol serve --port <n>`.
    proxy: { "/api": process.env.GAFOL_API ?? "http://127.0.0.1:4173" },
  },
});
