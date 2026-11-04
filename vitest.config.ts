import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "tests/integration/**"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "lcov", "json-summary", "cobertura"],
      thresholds: {
        statements: 65,
        branches: 50,
        functions: 65,
        lines: 50,
        "src/policy/**": {
          statements: 65,
          branches: 50,
          functions: 65,
          lines: 50,
        },
        "src/session/**": {
          statements: 65,
          branches: 50,
          functions: 65,
          lines: 50,
        },
        "src/slurm/**": {
          statements: 65,
          branches: 50,
          functions: 65,
          lines: 50,
        },
        "src/transport/**": {
          statements: 65,
          branches: 50,
          functions: 65,
          lines: 50,
        },
      },
    },
  },
});
