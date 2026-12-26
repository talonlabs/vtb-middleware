import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/**/*.test.ts",
      "scripts/**/*.test.ts",
      "tools/**/*.test.ts",
      "evals/**/*.test.ts",
      "tests/e2e/**/*.test.ts",
      "examples/**/*.test.ts",
    ],
    environment: "node",
    reporters: ["default"],
  },
});
