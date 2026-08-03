/**
 * FF-ARCH-10..17 regression suite — Universal Tracking Platform layering
 * (docs/implementation/ARCHITECTURE_GOVERNANCE.md documents every rule).
 *
 * The path-based half of these rules lives in `.dependency-cruiser.cjs` and is exercised here by
 * doing exactly what the requirement asks: write a real, temporary file (or, for FF-ARCH-16, a real
 * temporary chain of files forming an actual cycle) containing a forbidden import, run the real
 * `depcruise` CLI against it (the same tool `pnpm arch` runs), assert it fails, delete the fixture(s),
 * assert it passes again. No parallel checker is built for this suite — it drives the one tool that
 * already owns layering enforcement.
 *
 * The symbol/graph-level halves (CDP reaching Browser SDK/Collector/Delivery Runtime/Execution
 * Runtime via the `@platform/tracking` barrel, a layer cycle, or a friend-package alias import — none
 * of which `depcruise`'s plain file-level `forbidden` rules can express on their own) are exercised
 * directly against `checkArch14CdpBarrelBoundary`/`checkArch15CdpExecutionBoundary`/
 * `checkLayerCycles`/`checkFriendPackageProtection` — no subprocess needed for the assertions
 * themselves, since those are plain functions in this same governance tool (though `checkLayerCycles`
 * shells out to `depcruise --output-type json` internally, as its own data source).
 */

import { execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { REPO_ROOT } from "./lib.mjs";
import { checkArch14CdpBarrelBoundary, checkArch15CdpExecutionBoundary, checkFriendPackageProtection } from "./run.mjs";
import { checkLayerCycles } from "./layer-cycles.mjs";

/**
 * Runs the real `depcruise` CLI (via `pnpm exec`, so it resolves identically to `pnpm arch` on every
 * platform) scoped to `scanPaths` only — keeping each test fast rather than re-cruising the whole
 * repository for every fixture.
 */
function runDepcruise(...scanPaths) {
  try {
    const output = execSync(`pnpm exec depcruise ${scanPaths.join(" ")} --config .dependency-cruiser.cjs`, {
      cwd: REPO_ROOT,
      stdio: "pipe",
      encoding: "utf8",
    });
    return { failed: false, output };
  } catch (error) {
    return { failed: true, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

const fixturesCreated = [];

function writeFixture(relativePath, content) {
  const absolute = join(REPO_ROOT, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  fixturesCreated.push(absolute);
  return absolute;
}

// Belt and braces: even if an assertion in a test throws, every fixture written during this suite is
// removed before the next test runs, and nothing is ever left behind in the working tree.
afterEach(() => {
  while (fixturesCreated.length > 0) {
    const path = fixturesCreated.pop();
    if (path !== undefined && existsSync(path)) rmSync(path);
  }
});

// `packages/cdp` does not exist yet (that is the whole point of FF-ARCH-14/15's forward-looking
// rules) — but `depcruise` refuses to scan a path that is not there at all, rather than reporting
// zero violations for it. A placeholder file, present for this file's entire run and removed at the
// very end, gives every CDP-scoped test a real directory to scan without making CDP "exist" in any
// way that would survive this suite.
const CDP_PLACEHOLDER = join(REPO_ROOT, "packages/cdp/src/__placeholder.ts");

beforeAll(() => {
  mkdirSync(dirname(CDP_PLACEHOLDER), { recursive: true });
  writeFileSync(CDP_PLACEHOLDER, "export const placeholder = true;\n");
});

afterAll(() => {
  if (existsSync(join(REPO_ROOT, "packages/cdp"))) rmSync(join(REPO_ROOT, "packages/cdp"), { recursive: true, force: true });
});

describe("FF-ARCH-10: Browser SDK must never import Runtime/Execution/Registry/Replay/Delivery", () => {
  it("fails when browser/ imports runtime/, and passes once removed", () => {
    const scan = "packages/tracking/src/browser packages/tracking/src/runtime";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/browser/__ff_arch_10_fixture.ts", 'import "../runtime/telemetry";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-10-browser-sdk-boundary");

    rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_10_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when browser/ imports definitions/ (Registry)", () => {
    const scan = "packages/tracking/src/browser packages/tracking/src/definitions";
    writeFixture("packages/tracking/src/browser/__ff_arch_10_fixture_registry.ts", 'import "../definitions/capability";\n');
    expect(runDepcruise(scan).output).toContain("ff-arch-10-browser-sdk-boundary");
  });
});

describe("FF-ARCH-11: Collector must never import Browser SDK", () => {
  it("fails when collector/ imports browser/, and passes once removed", () => {
    const scan = "packages/tracking/src/collector packages/tracking/src/browser";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/collector/__ff_arch_11_fixture.ts", 'import "../browser/sdk";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-11-collector-boundary");

    rmSync(join(REPO_ROOT, "packages/tracking/src/collector/__ff_arch_11_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });
});

describe("FF-ARCH-12: Execution Runtime must never import Browser SDK", () => {
  it("fails when execution/ imports browser/, and passes once removed", () => {
    const scan = "packages/tracking/src/execution packages/tracking/src/browser";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/execution/__ff_arch_12_fixture.ts", 'import "../browser/sdk";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-12-execution-runtime-boundary");

    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_12_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });
});

describe("FF-ARCH-13: Delivery Runtime must never import Collector or Browser SDK", () => {
  it("fails when runtime/ imports collector/, and passes once removed", () => {
    const scan = "packages/tracking/src/runtime packages/tracking/src/collector";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/runtime/__ff_arch_13_fixture.ts", 'import "../collector/collector";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-13-delivery-runtime-boundary");

    rmSync(join(REPO_ROOT, "packages/tracking/src/runtime/__ff_arch_13_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when runtime/ imports browser/", () => {
    const scan = "packages/tracking/src/runtime packages/tracking/src/browser";
    writeFixture("packages/tracking/src/runtime/__ff_arch_13_fixture_browser.ts", 'import "../browser/sdk";\n');
    expect(runDepcruise(scan).output).toContain("ff-arch-13-delivery-runtime-boundary");
  });

  it("still permits the one legitimate exception: runtime/ importing execution/", () => {
    // `runtime` is the orchestrator that calls the Execution Planner/Pipeline (`execute()`); this is
    // NOT a shortcut, and must keep passing — a false positive here would be as harmful as a missed
    // real violation, since it would pressure a future developer into disabling the rule entirely.
    const scan = "packages/tracking/src/runtime packages/tracking/src/execution";
    writeFixture("packages/tracking/src/runtime/__ff_arch_13_allowed_fixture.ts", 'import "../execution/executor";\n');
    const result = runDepcruise(scan);
    expect(result.output).not.toContain("ff-arch-13");
    expect(result.output).not.toContain("ff-arch-15-execution-runtime-shortcut");
  });
});

describe("FF-ARCH-14: CDP must never import Browser SDK, Collector or Delivery Runtime (deep-import half)", () => {
  it("fails when a file under packages/cdp/ deep-imports tracking's browser/, and passes once removed", () => {
    const scan = "packages/cdp packages/tracking/src/browser";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/cdp/src/__ff_arch_14_fixture.ts", 'import "../../tracking/src/browser/sdk";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-14-cdp-boundary");

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_14_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });
});

describe("FF-ARCH-14/15: CDP boundary via the @platform/tracking barrel (symbol-level half)", () => {
  it("passes with no CDP package present (nothing to check yet)", () => {
    expect(checkArch14CdpBarrelBoundary()).toEqual([]);
    expect(checkArch15CdpExecutionBoundary()).toEqual([]);
  });

  it("fails FF-ARCH-14 when CDP names a Browser-SDK-originating export from the barrel, and passes once removed", () => {
    expect(checkArch14CdpBarrelBoundary()).toEqual([]);

    writeFixture(
      "packages/cdp/src/__ff_arch_14_barrel_fixture.ts",
      'import { createTrackingClient } from "@platform/tracking";\nvoid createTrackingClient;\n',
    );
    const findings = checkArch14CdpBarrelBoundary();
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.message.includes("createTrackingClient"))).toBe(true);

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_14_barrel_fixture.ts"));
    expect(checkArch14CdpBarrelBoundary()).toEqual([]);
  });

  it("fails FF-ARCH-14 when CDP names a Collector-originating export (`collect`)", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_14_collector_fixture.ts",
      'import { collect } from "@platform/tracking";\nvoid collect;\n',
    );
    const findings = checkArch14CdpBarrelBoundary();
    expect(findings.some((f) => f.message.includes('"collect"'))).toBe(true);
  });

  it("fails FF-ARCH-14 when CDP names a Delivery-Runtime-originating export (`ingestTrackingEvent`)", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_14_runtime_fixture.ts",
      'import { ingestTrackingEvent } from "@platform/tracking";\nvoid ingestTrackingEvent;\n',
    );
    const findings = checkArch14CdpBarrelBoundary();
    expect(findings.some((f) => f.message.includes("ingestTrackingEvent"))).toBe(true);
  });

  it("does NOT fail FF-ARCH-14 for a name that does not originate from browser/collector/runtime", () => {
    // `buildRegistryGraph` (Registry Graph, definitions/) is a legitimate CDP dependency — this proves
    // the denylist is scoped to the forbidden areas, not "everything the barrel exports".
    writeFixture(
      "packages/cdp/src/__ff_arch_14_allowed_fixture.ts",
      'import { buildRegistryGraph } from "@platform/tracking";\nvoid buildRegistryGraph;\n',
    );
    expect(checkArch14CdpBarrelBoundary()).toEqual([]);
  });

  it("fails FF-ARCH-15 when CDP names an Execution-Runtime-originating export (`execute`)", () => {
    expect(checkArch15CdpExecutionBoundary()).toEqual([]);

    writeFixture(
      "packages/cdp/src/__ff_arch_15_execution_fixture.ts",
      'import { execute } from "@platform/tracking";\nvoid execute;\n',
    );
    const findings = checkArch15CdpExecutionBoundary();
    expect(findings.some((f) => f.message.includes('"execute"'))).toBe(true);

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_15_execution_fixture.ts"));
    expect(checkArch15CdpExecutionBoundary()).toEqual([]);
  });

  it("flags a namespace import of the whole barrel as unverifiable rather than silently passing it", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_14_namespace_fixture.ts",
      'import * as Tracking from "@platform/tracking";\nvoid Tracking;\n',
    );
    const findings = checkArch14CdpBarrelBoundary();
    expect(findings.some((f) => f.message.includes("import * as"))).toBe(true);
  });
});

describe("FF-ARCH-15: no package may bypass the Execution Runtime (shortcut closure)", () => {
  it("fails when browser/ imports collector/ directly", () => {
    const scan = "packages/tracking/src/browser packages/tracking/src/collector";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/browser/__ff_arch_15_fixture.ts", 'import "../collector/collector";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-15-browser-collector-shortcut");

    rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_15_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when collector/ imports execution/ or runtime/ directly (skipping nothing legitimate)", () => {
    const scan = "packages/tracking/src/collector packages/tracking/src/execution packages/tracking/src/runtime";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/collector/__ff_arch_15_execution_fixture.ts", 'import "../execution/executor";\n');
    const violatedExecution = runDepcruise(scan);
    expect(violatedExecution.output).toContain("ff-arch-15-collector-shortcut");
    rmSync(join(REPO_ROOT, "packages/tracking/src/collector/__ff_arch_15_execution_fixture.ts"));

    writeFixture("packages/tracking/src/collector/__ff_arch_15_runtime_fixture.ts", 'import "../runtime/telemetry";\n');
    const violatedRuntime = runDepcruise(scan);
    expect(violatedRuntime.output).toContain("ff-arch-15-collector-shortcut");
    rmSync(join(REPO_ROOT, "packages/tracking/src/collector/__ff_arch_15_runtime_fixture.ts"));

    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when execution/ imports collector/ or runtime/ directly (the reverse of the one allowed edge)", () => {
    const scan = "packages/tracking/src/execution packages/tracking/src/collector packages/tracking/src/runtime";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/tracking/src/execution/__ff_arch_15_collector_fixture.ts", 'import "../collector/collector";\n');
    expect(runDepcruise(scan).output).toContain("ff-arch-15-execution-runtime-shortcut");
    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_15_collector_fixture.ts"));

    writeFixture("packages/tracking/src/execution/__ff_arch_15_runtime_fixture.ts", 'import "../runtime/telemetry";\n');
    expect(runDepcruise(scan).output).toContain("ff-arch-15-execution-runtime-shortcut");
    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_15_runtime_fixture.ts"));

    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when packages/cdp/ deep-imports execution/, and passes once removed", () => {
    const scan = "packages/cdp packages/tracking/src/execution";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture("packages/cdp/src/__ff_arch_15_execution_deep_fixture.ts", 'import "../../tracking/src/execution/executor";\n');
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-15-cdp-execution-shortcut");

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_15_execution_deep_fixture.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("fails when anything in tracking/ imports packages/cdp/ (the terminal-consumer direction), and passes once removed", () => {
    // A real, resolvable target so the import itself is meaningful, not merely unresolvable.
    writeFixture("packages/cdp/src/__ff_arch_15_reverse_target.ts", "export const placeholder = true;\n");

    const scan = "packages/tracking/src/browser packages/cdp";
    expect(runDepcruise(scan).failed).toBe(false);

    writeFixture(
      "packages/tracking/src/browser/__ff_arch_15_reverse_fixture.ts",
      'import "../../../cdp/src/__ff_arch_15_reverse_target";\n',
    );
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-15-tracking-never-imports-cdp");

    rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_15_reverse_fixture.ts"));
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_15_reverse_target.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });
});

describe("FF-ARCH-16: Layer Cycle Detection", () => {
  it("reports no cycle in the clean repository", () => {
    expect(checkLayerCycles()).toEqual([]);
  }, 60_000);

  it(
    "detects a cycle distributed across four DIFFERENT files (no single file-level cycle exists), reports the full layer chain, and clears once removed",
    () => {
      // No two of these fixtures import each other, and no file is imported twice — the underlying
      // FILE graph is a simple acyclic path (a -> b -> c -> d -> e). `no-circular` sees nothing wrong
      // with it: it never revisits a file. The LAYERS these five files belong to still close a loop —
      // Browser SDK -> Collector -> Execution Runtime -> Delivery Runtime -> Browser SDK (`e` is back
      // in Browser SDK, just not the same file as `a`). That is exactly the shape FF-ARCH-16 exists to
      // catch and a file-level check structurally cannot.
      writeFixture(
        "packages/tracking/src/browser/__ff_arch_16_fixture_a.ts",
        'import "../collector/__ff_arch_16_fixture_b";\nexport const ffArch16A = true;\n',
      );
      writeFixture(
        "packages/tracking/src/collector/__ff_arch_16_fixture_b.ts",
        'import "../execution/__ff_arch_16_fixture_c";\nexport const ffArch16B = true;\n',
      );
      writeFixture(
        "packages/tracking/src/execution/__ff_arch_16_fixture_c.ts",
        'import "../runtime/__ff_arch_16_fixture_d";\nexport const ffArch16C = true;\n',
      );
      writeFixture(
        "packages/tracking/src/runtime/__ff_arch_16_fixture_d.ts",
        'import "../browser/__ff_arch_16_fixture_e";\nexport const ffArch16D = true;\n',
      );
      writeFixture("packages/tracking/src/browser/__ff_arch_16_fixture_e.ts", "export const ffArch16E = true;\n");

      const findings = checkLayerCycles();
      expect(findings.length).toBeGreaterThan(0);
      const message = findings[0].message;
      expect(message).toContain("Browser SDK");
      expect(message).toContain("Collector");
      expect(message).toContain("Execution Runtime");
      expect(message).toContain("Delivery Runtime");
      // The diagram must close the loop: Browser SDK appears, then appears again later in the message.
      expect(message.lastIndexOf("Browser SDK")).toBeGreaterThan(message.indexOf("Browser SDK"));

      rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_16_fixture_a.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/collector/__ff_arch_16_fixture_b.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_16_fixture_c.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/runtime/__ff_arch_16_fixture_d.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_16_fixture_e.ts"));
      expect(checkLayerCycles()).toEqual([]);
    },
    60_000,
  );

  it(
    "still detects the cycle when the closing hop is hidden behind the @platform/tracking barrel (alias import -> root index.ts -> `export * from \"./browser\"` -> the browser area barrel)",
    () => {
      writeFixture(
        "packages/tracking/src/browser/__ff_arch_16_hidden_a.ts",
        'import "../collector/__ff_arch_16_hidden_b";\nexport const ffArch16HiddenA = true;\n',
      );
      writeFixture(
        "packages/tracking/src/collector/__ff_arch_16_hidden_b.ts",
        'import "../execution/__ff_arch_16_hidden_c";\nexport const ffArch16HiddenB = true;\n',
      );
      writeFixture(
        "packages/tracking/src/execution/__ff_arch_16_hidden_c.ts",
        'import "../runtime/__ff_arch_16_hidden_d";\nexport const ffArch16HiddenC = true;\n',
      );
      // The closing hop never names a browser file: it goes through the workspace ALIAS
      // (`@platform/tracking`), which resolves to the package's root barrel (`src/index.ts`), which
      // only reaches the Browser SDK via its own `export * from "./browser"` into the area barrel
      // (`browser/index.ts`). Three layers of indirection between this file and the layer it actually
      // closes the loop on — exactly the "barrel/re-export/index.ts/export */alias" requirement.
      writeFixture(
        "packages/tracking/src/runtime/__ff_arch_16_hidden_d.ts",
        'import { installBrowserSdk } from "@platform/tracking";\nvoid installBrowserSdk;\n',
      );

      const findings = checkLayerCycles();
      expect(findings.length).toBeGreaterThan(0);
      expect(findings[0].message).toContain("Browser SDK");
      expect(findings[0].message).toContain("Delivery Runtime");
      expect(findings[0].message).toContain("index.ts"); // the barrel hop is named in the evidence

      rmSync(join(REPO_ROOT, "packages/tracking/src/browser/__ff_arch_16_hidden_a.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/collector/__ff_arch_16_hidden_b.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_16_hidden_c.ts"));
      rmSync(join(REPO_ROOT, "packages/tracking/src/runtime/__ff_arch_16_hidden_d.ts"));
      expect(checkLayerCycles()).toEqual([]);
    },
    60_000,
  );
});

describe("FF-ARCH-17: Friend Package Protection (path-level half, .dependency-cruiser.cjs)", () => {
  it("fails when a DIFFERENT package deep-imports another package's src/internal/ directory, and passes once removed", () => {
    const scan = "packages/tracking packages/cdp";
    writeFixture("packages/tracking/src/execution/internal/__ff_arch_17_secret.ts", "export const secret = true;\n");
    expect(runDepcruise(scan).failed).toBe(false); // an unimported internal file is not itself a violation

    writeFixture(
      "packages/cdp/src/__ff_arch_17_fixture.ts",
      'import "../../tracking/src/execution/internal/__ff_arch_17_secret";\n',
    );
    const violated = runDepcruise(scan);
    expect(violated.failed).toBe(true);
    expect(violated.output).toContain("ff-arch-17-friend-package-protection");

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_fixture.ts"));
    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/internal/__ff_arch_17_secret.ts"));
    expect(runDepcruise(scan).failed).toBe(false);
  });

  it("permits a package importing its OWN internal/ directory (same-package exemption)", () => {
    const scan = "packages/tracking/src/execution";
    writeFixture("packages/tracking/src/execution/internal/__ff_arch_17_own_secret.ts", "export const ownSecret = true;\n");
    writeFixture("packages/tracking/src/execution/__ff_arch_17_own_user.ts", 'import "./internal/__ff_arch_17_own_secret";\n');
    expect(runDepcruise(scan).failed).toBe(false);

    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/__ff_arch_17_own_user.ts"));
    rmSync(join(REPO_ROOT, "packages/tracking/src/execution/internal/__ff_arch_17_own_secret.ts"));
  });

  it("fails for `private/` and `implementation/` too, both directly under src/ and one directory deeper", () => {
    const scan = "packages/tracking packages/cdp";

    writeFixture("packages/tracking/src/private/__ff_arch_17_p.ts", "export const p = true;\n");
    writeFixture("packages/cdp/src/__ff_arch_17_private_fixture.ts", 'import "../../tracking/src/private/__ff_arch_17_p";\n');
    expect(runDepcruise(scan).output).toContain("ff-arch-17-friend-package-protection");
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_private_fixture.ts"));
    rmSync(join(REPO_ROOT, "packages/tracking/src/private/__ff_arch_17_p.ts"));

    writeFixture("packages/tracking/src/delivery/implementation/__ff_arch_17_i.ts", "export const i = true;\n");
    writeFixture(
      "packages/cdp/src/__ff_arch_17_impl_fixture.ts",
      'import "../../tracking/src/delivery/implementation/__ff_arch_17_i";\n',
    );
    expect(runDepcruise(scan).output).toContain("ff-arch-17-friend-package-protection");
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_impl_fixture.ts"));
    rmSync(join(REPO_ROOT, "packages/tracking/src/delivery/implementation/__ff_arch_17_i.ts"));

    expect(runDepcruise(scan).failed).toBe(false);
  });
});

describe("FF-ARCH-17 (specifier-level half): @platform/<pkg>/internal alias imports", () => {
  it("passes with no such import present", () => {
    expect(checkFriendPackageProtection()).toEqual([]);
  });

  it("fails when a file imports @platform/<pkg>/internal, and passes once removed", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_17_alias_fixture.ts",
      'import { secretHelper } from "@platform/execution/internal";\nvoid secretHelper;\n',
    );
    const findings = checkFriendPackageProtection();
    expect(findings.some((f) => f.message.includes("@platform/execution/internal"))).toBe(true);

    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_alias_fixture.ts"));
    expect(checkFriendPackageProtection()).toEqual([]);
  });

  it("fails for the two-level alias form (@platform/<pkg>/<area>/internal) and for a private/ subpath", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_17_alias_area_fixture.ts",
      'import { x } from "@platform/tracking/execution/internal";\nvoid x;\n',
    );
    expect(checkFriendPackageProtection().length).toBeGreaterThan(0);
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_alias_area_fixture.ts"));

    writeFixture(
      "packages/cdp/src/__ff_arch_17_alias_private_fixture.ts",
      'import { y } from "@platform/tracking/private";\nvoid y;\n',
    );
    expect(checkFriendPackageProtection().length).toBeGreaterThan(0);
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_alias_private_fixture.ts"));

    expect(checkFriendPackageProtection()).toEqual([]);
  });

  it("does NOT flag a package importing its OWN alias internal subpath (self-reference exemption)", () => {
    writeFixture(
      "packages/tracking/src/__ff_arch_17_self_fixture.ts",
      'import { z } from "@platform/tracking/internal";\nvoid z;\n',
    );
    expect(checkFriendPackageProtection()).toEqual([]);
    rmSync(join(REPO_ROOT, "packages/tracking/src/__ff_arch_17_self_fixture.ts"));
  });

  it("does NOT flag the legitimate public barrel import (no internal/private/implementation segment)", () => {
    writeFixture(
      "packages/cdp/src/__ff_arch_17_allowed_fixture.ts",
      'import { buildRegistryGraph } from "@platform/tracking";\nvoid buildRegistryGraph;\n',
    );
    expect(checkFriendPackageProtection()).toEqual([]);
    rmSync(join(REPO_ROOT, "packages/cdp/src/__ff_arch_17_allowed_fixture.ts"));
  });
});

describe("FF-ARCH-10..17: the repository is currently clean", () => {
  it(
    "the full architecture gate passes with no fixtures present",
    () => {
      expect(runDepcruise("packages services").failed).toBe(false);
    },
    60_000,
  );

  it(
    "FF-ARCH-16 and FF-ARCH-17's governance-level checks also report nothing with no fixtures present",
    () => {
      expect(checkLayerCycles()).toEqual([]);
      expect(checkFriendPackageProtection()).toEqual([]);
    },
    60_000,
  );
});
