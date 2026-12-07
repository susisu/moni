import { defineConfig } from "vitest/config";

export default defineConfig({
  base: process.env["MONI_BASE"] ?? "/",
  build: {
    target: "esnext",
  },
  test: {
    passWithNoTests: true,
  },
});
