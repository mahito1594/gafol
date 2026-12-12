import { defineConfig } from "tsdown";

// Bundles the CLI and the server into one executable file, dist/cli.js.
// Every npm dependency is inlined so the published package needs none at
// runtime; dist/web/ (built by Vite) must survive, hence no `clean`.
export default defineConfig({
  entry: { cli: "src/cli/main.ts" },
  format: "esm",
  platform: "node",
  outDir: "dist",
  fixedExtension: false,
  dts: false,
  clean: false,
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
});
