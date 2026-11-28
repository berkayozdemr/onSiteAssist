import { defineConfig } from "tsup";

// One bundled file for the container. The shared package is TypeScript source, so it is bundled in.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  noExternal: ["@onsite/shared"],
});
