import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Architecture fitness test (D-064 core principle): Analytics is **read-model only** and must NEVER
 * depend on a business context — it consumes their read models by string name/field, never by import.
 * This guards the boundary at build time: a stray `@platform/finance` (or any business context) import
 * would fail the suite.
 */
const BUSINESS_CONTEXTS = [
  "@platform/finance",
  "@platform/orders",
  "@platform/catalog",
  "@platform/inventory",
  "@platform/payments",
  "@platform/pricing",
  "@platform/identity",
  "@platform/cart",
  "@platform/checkout",
  "@platform/media",
];

describe("Analytics architecture boundary", () => {
  it("declares no dependency on any business context", () => {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const context of BUSINESS_CONTEXTS) {
      expect(deps, `Analytics must not depend on ${context}`).not.toContain(context);
    }
  });
});
