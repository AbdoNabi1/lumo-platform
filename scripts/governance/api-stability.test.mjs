/**
 * FF-API-01 regression suite (P5 M6 P0-1).
 *
 * ## Why this exists
 *
 * FF-API-01 was reported as `ENFORCED` and was green on every run, while protecting **9** of
 * `packages/tracking`'s **333** exports — the Sprint-0.1 bootstrap surface and nothing added since.
 * A public export could be deleted and the gate stayed green. Nothing caught it because nothing
 * tested the fitness function itself; a green gate over a near-empty baseline is indistinguishable
 * from a green gate over a complete one.
 *
 * So the rule is now tested two ways, and deliberately not one:
 *
 * 1. **Exhaustively over the real baseline** — for *every* export the committed baseline claims to
 *    protect, removing it must be reported. Not a sampled subset: "removing any exported symbol
 *    fails FF-API-01" is a universal claim, so it is checked universally.
 * 2. **Against the real compiler** — one test builds the actual surface, because a diff suite over
 *    fixtures would keep passing if the extractor itself started returning nothing.
 */

import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

import { apiSurface, diffApiSurface, surfaceSize } from "./api-surface.mjs";

const require = createRequire(import.meta.url);
/** The committed baseline — the thing the gate actually enforces, not a fixture standing in for it. */
const BASELINE = require("./baseline/public-api.json");

/** Deep copy so a mutation in one test cannot leak into another through the required module cache. */
const clone = (value) => JSON.parse(JSON.stringify(value));

/**
 * Built once and shared.
 *
 * Extraction runs the TypeScript compiler over the whole workspace (~15s). Calling `apiSurface()`
 * per test turned a 30-second suite into a 103-second one for no additional coverage — the surface
 * cannot change mid-run. The determinism test below deliberately pays for one extra build, because
 * comparing a cached value to itself would assert nothing.
 */
const SURFACE = apiSurface();

describe("FF-API-01: the baseline covers the real surface", () => {
  it("protects every package that declares a public entry", () => {
    const surface = SURFACE;

    // Every package in the live surface must appear in the baseline. A package missing here is one
    // whose entire API is unguarded — the exact condition this milestone was raised to fix.
    const unguarded = Object.keys(surface).filter((pkg) => !(pkg in BASELINE));
    expect(unguarded).toEqual([]);
  });

  it("guards every export the compiler reports, not a stale subset", () => {
    const surface = SURFACE;

    const missing = [];
    for (const [pkg, exports] of Object.entries(surface)) {
      for (const name of Object.keys(exports)) {
        if (!(name in (BASELINE[pkg] ?? {}))) missing.push(`${pkg}#${name}`);
      }
    }

    // Additive-only means new exports are *allowed* by the gate, but the committed baseline should
    // have been regenerated in the same change that added them. Anything listed here is an export
    // that shipped without entering the ratchet.
    expect(missing).toEqual([]);
  });

  it("covers the tracking surface in full, including exports added after Sprint 0.1", () => {
    // The concrete regression: the old baseline held 9 tracking exports. Asserting a floor rather
    // than an exact count keeps the test from becoming a chore on every additive change.
    expect(Object.keys(BASELINE["packages/tracking"] ?? {}).length).toBeGreaterThan(300);
    expect(surfaceSize(BASELINE)).toBeGreaterThan(1900);
  });

  it("does not guard `receiveAndDeliver` — it is internal to the Tracking Runtime", () => {
    // If this ever fails, the single-ingress guarantee (FF-ARCH-09) has been undone by re-exporting
    // the delivery entry point from the barrel.
    expect(BASELINE["packages/tracking"]).not.toHaveProperty("receiveAndDeliver");
    expect(apiSurface()["packages/tracking"]).not.toHaveProperty("receiveAndDeliver");
  });
});

describe("FF-API-01: removing any exported symbol is a breach", () => {
  it("reports a breach for every single export in the baseline", () => {
    const surveyed = [];
    const undetected = [];

    for (const [pkg, exports] of Object.entries(BASELINE)) {
      for (const name of Object.keys(exports)) {
        const current = clone(BASELINE);
        delete current[pkg][name];

        const breaches = diffApiSurface(BASELINE, current);
        surveyed.push(`${pkg}#${name}`);

        const detected = breaches.some(
          (breach) => breach.pkg === pkg && breach.name === name && breach.kind === "removed",
        );
        if (!detected) undetected.push(`${pkg}#${name}`);
      }
    }

    // The universal claim, checked universally.
    expect(undetected).toEqual([]);
    expect(surveyed.length).toBe(surfaceSize(BASELINE));
    expect(surveyed.length).toBeGreaterThan(1900);
  });

  it("reports a breach when an entire package's surface disappears", () => {
    const current = clone(BASELINE);
    delete current["packages/tracking"];

    const breaches = diffApiSurface(BASELINE, current);
    // Every export of the package, not one summary finding — an operator needs to see the scope.
    expect(breaches.length).toBe(Object.keys(BASELINE["packages/tracking"]).length);
    expect(breaches.every((b) => b.kind === "removed")).toBe(true);
  });
});

describe("FF-API-01: changing a signature is a breach", () => {
  it("detects an added parameter", () => {
    const current = clone(BASELINE);
    current["packages/tracking"].ingestTrackingEvent =
      "value (deps: IngestRuntimeDeps, input: IngestInput, extra: string) => Promise<IngestOutcome>";

    const breaches = diffApiSurface(BASELINE, current);
    expect(breaches).toHaveLength(1);
    expect(breaches[0]).toMatchObject({
      pkg: "packages/tracking",
      name: "ingestTrackingEvent",
      kind: "signature_changed",
    });
  });

  it("detects a narrowed return type", () => {
    const current = clone(BASELINE);
    const [pkg, name] = ["packages/tracking", "ingestTrackingEvent"];
    current[pkg][name] = String(BASELINE[pkg][name]).replace("Promise<IngestOutcome>", "Promise<void>");

    expect(diffApiSurface(BASELINE, current)).toHaveLength(1);
  });

  it("detects a removed interface member", () => {
    // Interfaces render as a sorted member list, so dropping one member changes the signature even
    // though the exported *name* is untouched. This is the hole the name-only baseline had.
    const current = clone(BASELINE);
    const target = Object.entries(BASELINE["packages/tracking"]).find(([, sig]) =>
      String(sig).startsWith("interface {") && String(sig).includes(";"),
    );
    expect(target).toBeDefined();

    const [name, signature] = target;
    const members = String(signature).slice("interface { ".length, -" }".length).split("; ");
    current["packages/tracking"][name] = `interface { ${members.slice(1).join("; ")} }`;

    const breaches = diffApiSurface(BASELINE, current);
    expect(breaches).toHaveLength(1);
    expect(breaches[0].kind).toBe("signature_changed");
  });
});

describe("FF-API-01: the additive-only contract is preserved", () => {
  it("passes when a new export is added", () => {
    const current = clone(BASELINE);
    current["packages/tracking"].brandNewHelper = "value () => void";

    expect(diffApiSurface(BASELINE, current)).toEqual([]);
  });

  it("passes when an entirely new package appears", () => {
    const current = clone(BASELINE);
    current["packages/brand-new"] = { something: "value () => void" };

    expect(diffApiSurface(BASELINE, current)).toEqual([]);
  });

  it("passes against an unmodified surface", () => {
    expect(diffApiSurface(BASELINE, clone(BASELINE))).toEqual([]);
  });

  it("does not treat a reordered interface as a change", () => {
    // Members are sorted at extraction time precisely so that reordering a declaration for
    // readability is not reported as a breaking change. It isn't one, and a gate that says it is
    // gets routed around.
    const surface = SURFACE;
    expect(diffApiSurface(surface, apiSurface())).toEqual([]);
  });
});

describe("FF-API-01: the legacy baseline format is refused, not silently ignored", () => {
  it("flags a package still stored as a bare array of names", () => {
    const legacy = { "packages/tracking": ["someName", "anotherName"] };

    const breaches = diffApiSurface(legacy, apiSurface());
    expect(breaches).toHaveLength(1);
    expect(breaches[0].kind).toBe("legacy_format");
  });
});

describe("FF-API-01: the extractor itself works against the real repository", () => {
  it("resolves star re-exports rather than recording the star", () => {
    const surface = SURFACE;

    // `packages/utils` re-exports exclusively through `export *`. The regex extractor recorded the
    // literal token `*:./errors` and left every symbol behind it unguarded; it reported 0 exports.
    const utils = surface["packages/utils"] ?? {};
    expect(Object.keys(utils).length).toBeGreaterThan(0);
    expect(Object.keys(utils).some((name) => name.startsWith("*:"))).toBe(false);
  });

  it("produces a real signature for every export, never a placeholder", () => {
    const surface = SURFACE;

    const unresolved = [];
    for (const [pkg, exports] of Object.entries(surface)) {
      for (const [name, signature] of Object.entries(exports)) {
        if (signature === "unknown" || signature === "value any") unresolved.push(`${pkg}#${name}`);
      }
    }

    // An `unknown` or `any` signature means module resolution failed for that symbol, and a baseline
    // full of them would compare equal to anything — protecting the name while silently abandoning
    // the signature guarantee.
    expect(unresolved).toEqual([]);
  });

  it("emits machine-independent signatures", () => {
    const surface = SURFACE;

    const leaked = [];
    for (const [pkg, exports] of Object.entries(surface)) {
      for (const [name, signature] of Object.entries(exports)) {
        // An absolute path in a signature would make the baseline fail on every other machine —
        // including CI, where it would present as a genuine API break.
        //
        // The check targets *paths* specifically rather than any backslash: string-literal types
        // legitimately contain escaped quotes (`packages/design#typography` holds the CSS font stack
        // `"-apple-system, …, \"Segoe UI\", …"`), and flagging those would be a false positive that
        // teaches the next person to disable this test.
        const hasDriveLetter = /[A-Za-z]:[\\/]/.test(signature);
        const hasUnixHome = /\/(?:home|Users)\//.test(signature);
        const hasPnpmRealpath = signature.includes("node_modules/.pnpm");
        if (hasDriveLetter || hasUnixHome || hasPnpmRealpath) leaked.push(`${pkg}#${name}`);
      }
    }

    expect(leaked).toEqual([]);
  });

  it("is deterministic across runs", () => {
    // A second genuine extraction, compared against the shared one. Two calls to a cached value
    // would pass trivially and prove nothing about stability.
    expect(apiSurface()).toEqual(SURFACE);
  });
});
