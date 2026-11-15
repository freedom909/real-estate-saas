//vitest.config.ts

import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    include: [
      "__test__/app/**/*.test.{ts,tsx}",
      "__test__/app/components/shared/**/*.test.{ts,tsx}",
    ],
    restoreMocks: true,
    clearMocks: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(process.cwd()),
    },
  },
});