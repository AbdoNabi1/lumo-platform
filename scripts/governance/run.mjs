#!/usr/bin/env node
// Executable repository governance â€” enforces the fitness functions from docs/governance/03 that are NOT
// already covered by `pnpm arch` (dependency-cruiser: cross-context/layering/cycles/public-entry) or the
// per-package `tsc`/`vitest` gates. Zero external dependencies. Exit 1 on any BLOCK finding.
//
// Covered here: FF-TYPE-02/03/04 (no any / ts-ignore / ts-expect-error / eslint-disable),
// FF-ARCH-07 (integration event type = <context>.<aggregate>.<event>), barrel-export presence,
// ADR format, and governance-doc presence. Architecture/boundary/cycle checks are delegated to
// `pnpm arch` (reused, not duplicated).

import { existsSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  REPO_ROOT,
  tsSources,
  read,
  rel,
  stripCommentsAndStrings,
  findAll,
  loadAllowlist,
  finding,
  walk,
  readJson,
  externalDependencies,
  publishedEventTypes,
} from "./lib.mjs";
import { apiSurface, diffApiSurface } from "./api-surface.mjs";
import { renderKnowledgeIndex, renderMetrics } from "./generate.mjs";
import { checkLayerCycles } from "./layer-cycles.mjs";

const MAX_FILE_LINES = 600; // complexity budget (Governance Ratchet); raise only via reviewed decision

const BASELINE_DIR = join(REPO_ROOT, "scripts", "governance", "baseline");
const baselinePath = (name) => join(BASELINE_DIR, `${name}.json`);
const loadBaseline = (name) => (existsSync(baselinePath(name)) ? readJson(baselinePath(name)) : null);
const missingBaseline = (rule, name) =>
  finding(rule, baselinePath(name), 0, `baseline missing â€” run \`pnpm governance:update\` (a reviewed approval)`);

/** Regenerates the ratchet baselines (dependency freeze, public-API, event contract). The approval act. */
function updateBaselines() {
  mkdirSync(BASELINE_DIR, { recursive: true });
  writeFileSync(baselinePath("dependencies"), JSON.stringify(externalDependencies(), null, 2) + "\n");
  writeFileSync(baselinePath("public-api"), JSON.stringify(apiSurface(), null, 2) + "\n");
  writeFileSync(baselinePath("events"), JSON.stringify(publishedEventTypes(), null, 2) + "\n");
  process.stdout.write("Governance baselines updated (dependencies, public-api, events).\n");
}

const allow = loadAllowlist();
const ANY = /(?::\s*any\b|\bas\s+any\b|<\s*any\s*>|<\s*any\s*,|,\s*any\s*>|\bany\s*\[\])/;
const DIRECTIVES = [
  { rule: "ts-ignore", re: /@ts-ignore/, key: "ts-ignore" },
  { rule: "ts-expect-error", re: /@ts-expect-error/, key: "ts-expect-error" },
  { rule: "eslint-disable", re: /eslint-disable/, key: "eslint-disable" },
];
const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

function allowed(key, file) {
  const entry = allow[key];
  return entry !== undefined && Object.prototype.hasOwnProperty.call(entry, rel(file));
}

// FF-TYPE-02/03/04 â€” no `any`, no suppressions (comment/string-stripped for `any`; raw for directives).
function checkTypeSafety() {
  const findings = [];
  for (const file of tsSources()) {
    const raw = read(file);
    const code = stripCommentsAndStrings(raw);
    if (!allowed("explicit-any", file)) {
      for (const hit of findAll(code, ANY)) {
        findings.push(finding("explicit-any", file, hit.line, `\`any\` is forbidden (Art. 8): ${hit.match}`));
      }
    }
    for (const { rule, re, key } of DIRECTIVES) {
      if (allowed(key, file)) continue;
      for (const hit of findAll(raw, re)) {
        findings.push(finding(rule, file, hit.line, `${rule} is forbidden (Art. 8)`));
      }
    }
  }
  return findings;
}

// FF-ARCH-07 â€” integration event types published by translators must be `<context>.<aggregate>.<event>`.
function checkEventNaming() {
  const findings = [];
  const translators = tsSources().filter((f) => /event-translator|event_translator/i.test(f));
  const LITERAL = /(?:descriptor\(\s*|type:\s*)["']([^"']+)["']/g;
  for (const file of translators) {
    const code = read(file);
    let m;
    while ((m = LITERAL.exec(code)) !== null) {
      const type = m[1];
      if (!type.includes(".")) continue; // not an event type literal
      if (!EVENT_TYPE.test(type)) {
        const line = code.slice(0, m.index).split("\n").length;
        findings.push(finding("event-naming", file, line, `Event type "${type}" must be <context>.<aggregate>.<event> (FF-ARCH-07)`));
      }
    }
  }
  return findings;
}

// Barrel-export presence â€” a package that DECLARES a public entry (`exports["."]`/`types`/`main`) must
// actually have it (Repository Bible Â§4). Leaf apps/frontends that publish no entry (e.g. a Next.js app)
// are correctly skipped â€” they are compositions, not importable libraries.
function declaredEntry(pkgJson) {
  const dot = pkgJson.exports?.["."];
  const fromExports = typeof dot === "string" ? dot : (dot?.import ?? dot?.default ?? dot?.types);
  return fromExports ?? pkgJson.types ?? pkgJson.main ?? null;
}

function checkBarrels() {
  const findings = [];
  for (const area of ["packages", "services", "apps"]) {
    const base = join(REPO_ROOT, area);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const pkg = join(base, name);
      const pkgJsonPath = join(pkg, "package.json");
      if (!statSync(pkg).isDirectory() || !existsSync(pkgJsonPath)) continue;
      const entry = declaredEntry(JSON.parse(read(pkgJsonPath)));
      if (entry === null) continue; // no public entry declared â€” a leaf app/frontend
      const entryPath = join(pkg, entry);
      if (!existsSync(entryPath)) {
        findings.push(finding("barrel-export", entryPath, 0, `${area}/${name} declares entry "${entry}" but the file is missing`));
      }
    }
  }
  return findings;
}

// ADR format â€” every numbered ADR carries a Status (WARN: reports, does not block a pre-existing file).
function checkAdrs() {
  const findings = [];
  const adrDir = join(REPO_ROOT, "docs", "architecture", "adr");
  if (!existsSync(adrDir)) return findings;
  for (const f of readdirSync(adrDir)) {
    if (!/^\d{4}-.*\.md$/.test(f)) continue;
    const text = read(join(adrDir, f));
    if (!/\bStatus\b/i.test(text)) {
      findings.push(finding("adr-status", join(adrDir, f), 0, "ADR is missing a Status marker"));
    }
  }
  return findings;
}

// FF-SEC-05 â€” every business Prisma model is tenant-scoped (`tenant_id`, ADR-0008). Global/platform
// tables that are legitimately not tenant-scoped are exempted via the allowlist (`tenant-scope-exempt`).
function checkTenantScoping() {
  const findings = [];
  const schemaDir = join(REPO_ROOT, "packages", "db", "prisma", "schema");
  if (!existsSync(schemaDir)) return findings;
  const exempt = new Set(Object.keys(allow["tenant-scope-exempt"] ?? {}));
  for (const file of readdirSync(schemaDir).filter((f) => f.endsWith(".prisma"))) {
    const abs = join(schemaDir, file);
    const text = read(abs);
    const modelRe = /model\s+(\w+)\s*\{([\s\S]*?)\n\}/g;
    let m;
    while ((m = modelRe.exec(text)) !== null) {
      const [, name, body] = m;
      if (exempt.has(name)) continue;
      if (!/\btenant_?[iI]d\b/.test(body)) {
        const line = text.slice(0, m.index).split("\n").length;
        findings.push(finding("tenant-scoping", abs, line, `Prisma model "${name}" has no tenant_id (ADR-0008)`));
      }
    }
  }
  return findings;
}

// FF-FR-01 â€” Feature Registry ownership FREEZE (ADR-0028, P1.1.2). No service/app OTHER than
// `services/feature-registry` may DECLARE a Feature/Bundle/Group/CapabilityGraph aggregate or publish a
// `feature_registry.*` integration event. Features, bundles, capabilities, compatibility rules and registry
// definitions live only in the Feature Registry; everything else consumes them via ports/events. Deterministic.
function checkFeatureRegistryOwnership() {
  const findings = [];
  const OWNED_CLASS = /\bclass\s+(FeatureDefinition|FeatureBundle|FeatureGroup|CapabilityGraph)\b/;
  const OWNED_EVENT = /["']feature_registry\.[a-z0-9_.]+["']/;
  for (const file of tsSources()) {
    const path = rel(file).replace(/\\/g, "/");
    if (path.startsWith("services/feature-registry/")) continue; // the sole owner
    const code = stripCommentsAndStrings(read(file));
    for (const hit of findAll(code, OWNED_CLASS)) {
      findings.push(finding("feature-registry-ownership", file, hit.line, `Feature Registry is frozen (ADR-0028): "${hit.match.trim()}" must live in services/feature-registry, not here`));
    }
    // Only PUBLISHING is owned â€” scan translators (where integration events are emitted). Consuming/subscribing to
    // feature_registry.* elsewhere (e.g. an entitlement cache invalidator) is legitimate and not flagged.
    if (/event-translator|event_translator/i.test(path)) {
      const raw = read(file);
      for (const hit of findAll(raw, OWNED_EVENT)) {
        findings.push(finding("feature-registry-ownership", file, hit.line, `Only the Feature Registry may publish feature_registry.* events (ADR-0028): ${hit.match}`));
      }
    }
  }
  return findings;
}

// FF-ENT-01 â€” EntitlementGuard enforcement + evaluation FREEZE (ADR-0029/ADR-0030, P1.2/P1.2.1). The runtime
// enforcement layer AND the evaluation/explanation/trace/simulation model live only in `packages/entitlement`. No
// other package/service/app may DECLARE its own EntitlementGuard/-Explanation/-Trace/-Simulator class, nor
// re-declare the frozen read-model helpers `explainDecision`/`buildTrace`. Every consumer composes the one frozen
// guard and its `why()`/`trace()`/`simulate()`. Deterministic (entitlement-namespaced â€” no false positives on
// generic simulate/trace elsewhere).
function checkEntitlementEnforcementOwnership() {
  const findings = [];
  const OWNED_CLASS = /\bclass\s+Entitlement(Guard|Explanation|Trace|Simulator)\w*\b/;
  const OWNED_FN = /\b(?:function|const)\s+(explainDecision|buildTrace)\b/;
  for (const file of tsSources()) {
    const path = rel(file).replace(/\\/g, "/");
    if (path.startsWith("packages/entitlement/")) continue; // the sole owner
    const code = stripCommentsAndStrings(read(file));
    for (const hit of findAll(code, OWNED_CLASS)) {
      findings.push(finding("entitlement-enforcement", file, hit.line, `EntitlementGuard is frozen (ADR-0029): the enforcement layer lives only in packages/entitlement â€” compose it, do not re-declare it`));
    }
    for (const hit of findAll(code, OWNED_FN)) {
      findings.push(finding("entitlement-enforcement", file, hit.line, `Entitlement evaluation model is frozen (ADR-0030): why()/trace()/simulate() + their read-model helpers live only in packages/entitlement`));
    }
  }
  return findings;
}

// FF-ARCH-09 â€” tracking single ingress (ADR-0032, P5 M6 P0-2). `receiveAndDeliver` is the last gate before a
// vendor call. Every guarantee that makes forwarding trustworthy (record appended before the first transmission,
// per-destination consent, PII hashing, dedup) is enforced by `ingestTrackingEvent` on the way IN â€” so a caller
// that reaches `receiveAndDeliver` directly bypasses all of them while looking like correct use of the engine.
//
// The Tracking Runtime is `packages/tracking/src/runtime/`: `delivery-runtime.ts` declares it, `ingest-runtime.ts`
// is the sole caller, and that directory's unit tests may exercise it. ANY other file â€” in any package, service,
// app or test â€” naming the identifier is a second ingress and fails the build. Tests are scanned too, because a
// test calling it directly is exactly the alternate path that kept this guarantee conventional through M6.
//
// This also covers `packages/tracking/src/index.ts`: the barrel sits outside `src/runtime/`, so re-exporting the
// function fails here. That is the point â€” the rule cannot regress by someone simply adding the export back.
// The second clause covers the OTHER end of the chain: the Collector (`apps/collector`) is the public entrance
// and must publish `tracking.event.captured.v1` and stop. It may not execute any pipeline stage, so it may not
// name `ingestTrackingEvent` either â€” otherwise "the Collector never executes the pipeline" would be a comment
// rather than a fact, and a collector that ran the pipeline in-process would bypass the bus's back-pressure,
// at-least-once redelivery and inbox idempotency while looking like a performance win.
function checkTrackingSingleIngress() {
  const findings = [];
  const RUNTIME_OWNER = "packages/tracking/src/runtime/";
  const COLLECTOR = "apps/collector/";
  const INTERNAL = /\breceiveAndDeliver\b/;
  const PIPELINE_ENTRY = /\bingestTrackingEvent\b/;

  for (const file of tsSources({ includeTests: true })) {
    const path = rel(file).replace(/\\/g, "/");
    const code = stripCommentsAndStrings(read(file));

    // Clause 1 â€” `receiveAndDeliver` is internal to the Tracking Runtime (declaration, sole caller, unit tests).
    if (!path.startsWith(RUNTIME_OWNER)) {
      for (const hit of findAll(code, INTERNAL)) {
        findings.push(finding("tracking-single-ingress", file, hit.line, `receiveAndDeliver is internal to the Tracking Runtime (ADR-0032): reach the pipeline through ingestTrackingEvent â€” a direct call skips validation, consent, hashing and dedup`));
      }
    }

    // Clause 2 â€” the Collector publishes to the bridge topic and runs no pipeline stage.
    if (path.startsWith(COLLECTOR)) {
      for (const hit of findAll(code, PIPELINE_ENTRY)) {
        findings.push(finding("tracking-single-ingress", file, hit.line, `the Collector must not execute the pipeline (ADR-0032): publish tracking.event.captured.v1 and stop â€” running ingest in-process bypasses the bus's back-pressure, redelivery and inbox idempotency`));
      }
    }
  }
  return findings;
}

// Documentation â€” the six governance documents must exist (this suite's own source of truth).
function checkGovernanceDocs() {
  const findings = [];
  const dir = join(REPO_ROOT, "docs", "governance");
  const required = [
    "01-engineering-constitution.md",
    "02-ai-engineering-rules.md",
    "03-engineering-fitness-functions.md",
    "04-engineering-manifest.md",
    "05-repository-bible.md",
    "06-governance-index.md",
  ];
  for (const doc of required) {
    if (!existsSync(join(dir, doc))) {
      findings.push(finding("governance-docs", join(dir, doc), 0, `Missing governance document ${doc}`));
    }
  }
  return findings;
}

// FF-DEP-01 â€” dependency freeze: no external dependency outside the approved baseline (Governance Ratchet).
function checkDependencyFreeze() {
  const baseline = loadBaseline("dependencies");
  if (baseline === null) return [missingBaseline("dependency-freeze", "dependencies")];
  const approved = new Set(baseline);
  return externalDependencies()
    .filter((dep) => !approved.has(dep))
    .map((dep) =>
      finding("dependency-freeze", "package.json", 0, `Unapproved dependency "${dep}" â€” add it to scripts/governance/baseline/dependencies.json via \`pnpm governance:update\` (reviewed approval, L3)`),
    );
}

// FF-API-01 â€” public API stability: a baseline export may not be removed/renamed (breaking change, L3).
// The baseline is `{ "<area>/<pkg>": { "<export>": "<signature>" } }`, produced by the TypeScript
// compiler rather than a regex -- see `api-surface.mjs` for why the regex version protected far
// less than it appeared to. Three things are breaking and all three now fail: a removed export, a
// renamed export, and a changed signature. Additive-only is preserved: an export present now but
// absent from the baseline is a new API and passes.
function checkApiStability() {
  const baseline = loadBaseline("public-api");
  if (baseline === null) return [missingBaseline("api-stability", "public-api")];
  return diffApiSurface(baseline, apiSurface()).map((breach) => {
    if (breach.kind === "legacy_format") {
      // The pre-M6 baseline stored a bare array of names. Refusing it loudly beats silently
      // reinterpreting it as an empty object, which would disable the gate for that package.
      return finding("api-stability", baselinePath("public-api"), 0, `"${breach.pkg}" uses the legacy name-only baseline format; re-baseline via \`pnpm governance:update\` (reviewed approval)`);
    }
    if (breach.kind === "removed") {
      return finding("api-stability", breach.pkg, 0, `Public API removed/renamed export "${breach.name}" (breaking, L3). Additive-only; re-baseline via \`pnpm governance:update\``);
    }
    return finding("api-stability", breach.pkg, 0, `Public API signature changed for "${breach.name}" (breaking, L3).\n           was: ${breach.was}\n           now: ${breach.now}`);
  });
}

// FF-EVT-01 â€” event contract: a published integration-event type may not be removed/renamed (breaking, L3).
function checkEventContract() {
  const baseline = loadBaseline("events");
  if (baseline === null) return [missingBaseline("event-contract", "events")];
  const now = new Set(publishedEventTypes());
  return baseline
    .filter((type) => !now.has(type))
    .map((type) => finding("event-contract", "integration events", 0, `Published event "${type}" removed/renamed (breaking event contract, L3)`));
}

// FF-CX-01 â€” complexity budget: no source file exceeds the line budget (a proxy for module complexity;
// function-length/nesting/cyclomatic remain PLANNED, blocked by the native eslint crash).
function checkFileSize() {
  return tsSources()
    .map((file) => ({ file, lines: read(file).split("\n").length }))
    .filter(({ lines }) => lines > MAX_FILE_LINES)
    .map(({ file, lines }) => finding("complexity-budget", file, lines, `file has ${lines} lines (budget ${MAX_FILE_LINES}) â€” split it (FF-CX-01)`));
}

// Knowledge index / metrics freshness â€” the auto-generated artifacts must be current (WARN: regenerate).
function checkGeneratedFresh() {
  const findings = [];
  const pairs = [
    ["docs/generated/KNOWLEDGE_INDEX.md", renderKnowledgeIndex()],
    ["docs/generated/ENGINEERING_METRICS.md", renderMetrics()],
  ];
  for (const [relPath, expected] of pairs) {
    const abs = join(REPO_ROOT, relPath);
    const current = existsSync(abs) ? read(abs) : null;
    if (current !== expected) {
      findings.push(finding("knowledge-index", abs, 0, `${relPath} is stale â€” run \`pnpm governance:index\``));
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------
// FF-TRACK-01 - no direct vendor tracking (ADR-0032, ADR-0059, D-082)
// ---------------------------------------------------------------------------
//
// The Universal Event Engine is the single source of truth for advertising events. An `fbq` purchase
// call pasted into a product page does not merely duplicate an event - it opens a second,
// unaccountable path to a vendor that skips consent enforcement, PII hashing, identity stitching,
// attribution, deduplication and the EventRecord. The conversion is then unreplayable, invisible to
// the inspector, and counted twice by the vendor. None of that surfaces as an error.
//
// Enforced now, while the repository is clean, for the reason ADR-0032 gave: this invariant can be
// *established* today or *retrofitted* later against real business pressure. Retrofitting loses.
//
// Detection is deliberately CALL-SHAPED, never name-shaped. The tracking package legitimately
// contains `gclid`, `fbclid`, `graph.facebook.com` and every vendor name - that is click-ID
// vocabulary and endpoint configuration. A rule matching vendor *names* would fire on the very code
// that exists to uphold this guarantee, and would be switched off within a week.
const VENDOR_TRACKERS = [
  { vendor: "Meta Pixel", re: /\b_?fbq\s*\(/ },
  { vendor: "Google gtag.js", re: /\bgtag\s*\(/ },
  { vendor: "Google Tag Manager dataLayer", re: /\bdataLayer\s*\.\s*push\s*\(/ },
  { vendor: "TikTok Pixel", re: /\bttq\s*\.\s*(?:track|page|identify|instance)\s*\(/ },
  { vendor: "Snapchat Pixel", re: /\bsnaptr\s*\(/ },
  { vendor: "Pinterest Tag", re: /\bpintrk\s*\(/ },
  { vendor: "LinkedIn Insight Tag", re: /\blintrk\s*\(/ },
  { vendor: "Microsoft UET", re: /\buetq\s*(?:\.\s*push\s*)?\(/ },
  { vendor: "X/Twitter Pixel", re: /\btwq\s*\(/ },
];

// The only layers permitted to speak to an advertising vendor. Everything else routes through the
// engine. Ordered to match the documented flow in docs/architecture/TRACKING_ARCHITECTURE.md.
//
// `packages/tracking/src/browser/` is DELIBERATELY ABSENT (M7). It was placeholder-listed here
// during M6 as "reserved for M7, decided but not yet built" - a reasonable stance for a directory
// that did not exist yet and whose real scope was still speculative. M7 now exists, and its actual,
// confirmed architecture (TRACKING_ARCHITECTURE.md, this milestone's completion report) is that the
// Browser SDK is a Collector client and NOTHING else: `install.ts` posts to one HTTP endpoint and
// touches no vendor surface at all. It never needed the vendor-call permission it was reserved for.
// Keeping the blanket exemption after confirming that would leave the one client-side surface an
// attacker or a careless PR could most easily paste a pixel snippet into completely unscanned - the
// opposite of what this rule exists to catch. Removed rather than kept "just in case": an unused
// permission is not a safety margin, it is an unmonitored hole.
const TRACKING_LAYERS = [
  "packages/tracking/src/collector/",
  "packages/tracking/src/runtime/",
  "packages/tracking/src/delivery/",
  "apps/collector/",
];

// The rule's own definition and its regression suite must contain the patterns they detect.
// Exempted by EXACT path, never by a directory prefix, so the exemption cannot silently widen to
// cover a real violation added elsewhere under scripts/.
const FF_TRACK_01_SELF = [
  "scripts/governance/run.mjs",
  "scripts/governance/no-direct-vendor-tracking.test.mjs",
];

/**
 * Every source file across the roots FF-TRACK-01 is required to scan.
 *
 * Broader than `tsSources()` in three ways that matter here: it covers `.tsx`/`.jsx`/`.mjs`/`.cjs`
 * (the canonical violation is a Next.js page component), it does not require a `src/` path segment
 * (Next.js routes live under `app/`), and it reaches roots the other checks ignore.
 */
function vendorScanSources() {
  // `workers/` and `tools/` were named in the requirement but do not exist in this repository;
  // `tooling/` is the real directory and `edge/` is where a future edge collector would land, which
  // is the likeliest place for a vendor snippet to be pasted. Absent roots are skipped by `walk`, so
  // naming them keeps the requested scope visible rather than silently narrowed.
  const roots = ["apps", "packages", "services", "workers", "tools", "tooling", "scripts", "edge"];
  const files = [];
  for (const root of roots) {
    walk(join(REPO_ROOT, root), (p) => /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(p) && !p.endsWith(".d.ts"), files);
  }
  return files;
}

/** Exported for the regression suite: the scan, applied to one file's already-stripped code. */
function vendorTrackerHits(code) {
  const hits = [];
  for (const { vendor, re } of VENDOR_TRACKERS) {
    for (const hit of findAll(code, re)) hits.push({ vendor, line: hit.line, match: hit.match });
  }
  return hits;
}

/** True when `path` (repo-relative, POSIX) is one of the layers allowed to call a vendor. */
function isTrackingLayer(path) {
  return TRACKING_LAYERS.some((layer) => path.startsWith(layer));
}

function checkNoDirectVendorTracking() {
  const findings = [];

  for (const file of vendorScanSources()) {
    const path = rel(file).replace(/\\/g, "/");
    if (FF_TRACK_01_SELF.includes(path)) continue;
    if (isTrackingLayer(path)) continue;

    // Comments and string literals are blanked first: a JSDoc example, a documentation snippet or a
    // test fixture held as a string is not an invocation. Newlines are preserved, so the reported
    // line number points at the real line.
    const code = stripCommentsAndStrings(read(file));

    for (const { vendor, line, match } of vendorTrackerHits(code)) {
      findings.push(
        finding(
          "no-direct-vendor-tracking",
          file,
          line,
          `Direct ${vendor} call detected (${match}). Use the Universal Event Engine instead (ADR-0032). ` +
            `A direct SDK call skips consent, PII hashing, identity stitching, attribution, dedup and the ` +
            `EventRecord, and double-counts the conversion at the vendor. Permitted layers only: ` +
            TRACKING_LAYERS.join(", "),
        ),
      );
    }
  }

  return findings;
}

// ---------------------------------------------------------------------------
// FF-ARCH-14/15 (symbol-level half) — docs/implementation/ARCHITECTURE_GOVERNANCE.md
// ---------------------------------------------------------------------------
//
// The path-based half of these rules lives in `.dependency-cruiser.cjs` (a deep import straight into
// `packages/tracking/src/{browser,collector,runtime,execution}` is caught there, and by the
// pre-existing `no-deep-package-imports` rule too). What dependency-cruiser's file-level module graph
// cannot see: CDP importing the WHOLE `@platform/tracking` barrel and naming a specific export that
// happens to originate from one of the forbidden areas. The edge dependency-cruiser resolves is
// "cdp -> tracking's src/index.ts", not "cdp -> browser/sdk.ts" — from a pure file-graph perspective a
// forbidden name and a permitted one (say, a Registry Graph type) are indistinguishable, since both
// arrive via the same barrel file. This needs the kind of symbol-aware scan `checkTrackingSingleIngress`
// already does for `receiveAndDeliver` — the same reason that check could not be a dependency-cruiser
// rule either.
//
// The denylist is built by READING the current barrels at check time, never hand-maintained: a new
// export added to browser/collector/runtime/execution is picked up the next run, automatically.

/** Names inside every `export { a, b }` / `export type { a, b }` comma list in a snippet of source. */
function namedExportNames(source) {
  const names = [];
  for (const m of source.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const entry of m[1].split(",")) {
      const name = entry.trim().split(/\s+as\s+/)[0]?.trim();
      if (name) names.push(name);
    }
  }
  return names;
}

/**
 * Every export name that traces back to the given tracking-package areas (`browser`, `collector`,
 * `execution`, `runtime`). Some areas (browser, execution) have their own `index.ts` area barrel,
 * scanned directly; others (collector, runtime) are re-exported straight from the package's top-level
 * `src/index.ts` with an explicit `from "./collector/…"` / `"./runtime/…"` path, scraped from there
 * instead — whichever shape an area currently uses, this reads it fresh every run.
 */
function forbiddenCdpSymbolNames(areas) {
  const names = new Set();
  const topBarrelPath = join(REPO_ROOT, "packages", "tracking", "src", "index.ts");
  const topBarrelSrc = existsSync(topBarrelPath) ? read(topBarrelPath) : "";

  for (const area of areas) {
    const areaBarrelPath = join(REPO_ROOT, "packages", "tracking", "src", area, "index.ts");
    if (existsSync(areaBarrelPath)) {
      for (const name of namedExportNames(read(areaBarrelPath))) names.add(name);
      continue;
    }
    const fromArea = new RegExp(`export\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+["']\\./${area}/[^"']+["']`, "g");
    for (const m of topBarrelSrc.matchAll(fromArea)) {
      for (const entry of m[1].split(",")) {
        const name = entry.trim().split(/\s+as\s+/)[0]?.trim();
        if (name) names.add(name);
      }
    }
  }
  return names;
}

/**
 * Scans `packages/cdp/**` (matches zero files until the package exists) for a named import from
 * `@platform/tracking` that names one of `forbiddenNames`, plus a `import * as …` of the whole barrel
 * (unverifiable by name, so flagged for manual review rather than silently passed).
 */
function cdpBarrelBoundaryFindings(ruleId, areaLabel, areas) {
  const findings = [];
  const forbiddenNames = forbiddenCdpSymbolNames(areas);
  if (forbiddenNames.size === 0) return findings; // barrels not found — nothing to check against (yet)

  for (const file of tsSources()) {
    const path = rel(file).replace(/\\/g, "/");
    if (!path.startsWith("packages/cdp/")) continue;

    // Deliberately NOT `stripCommentsAndStrings` — that helper blanks string CONTENTS to spaces
    // (preserving only the quote characters), which is exactly right for a check that matches CODE
    // shapes (FF-TRACK-01's vendor calls) and exactly wrong here: the text this check needs to read,
    // `"@platform/tracking"`, IS a string literal, and stripping it would blank the one thing being
    // matched. A comment containing a fake `import {...} from "@platform/tracking"` is a false
    // positive this accepts as the trade-off — vanishingly rare, and obviously dismissable on sight.
    const code = read(file);

    for (const m of code.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']@platform\/tracking["']/g)) {
      for (const entry of m[1].split(",")) {
        const name = entry.trim().split(/\s+as\s+/)[0]?.trim();
        if (name === undefined || name === "" || !forbiddenNames.has(name)) continue;
        findings.push(
          finding(
            ruleId,
            file,
            0,
            `Forbidden dependency packages/cdp → packages/tracking/src/${areaLabel} (via the ` +
              `@platform/tracking barrel). Detected import: "${name}" from "@platform/tracking", which is ` +
              `exported by ${areaLabel}. Imported by: ${path}.`,
          ),
        );
      }
    }

    if (/import\s+\*\s+as\s+\w+\s+from\s+["']@platform\/tracking["']/.test(code)) {
      findings.push(
        finding(
          ruleId,
          file,
          0,
          `Imports the whole @platform/tracking barrel with \`import * as …\` in ${path} — cannot verify ` +
            `it excludes ${areaLabel} symbols by name. Prefer named imports so this rule can check them.`,
        ),
      );
    }
  }

  return findings;
}

/** FF-ARCH-14: CDP must never import the Browser SDK, Collector or Delivery Runtime — symbol-level half. */
function checkArch14CdpBarrelBoundary() {
  return cdpBarrelBoundaryFindings("FF-ARCH-14", "browser/collector/runtime", ["browser", "collector", "runtime"]);
}

/** FF-ARCH-15: CDP must also never import the Execution Runtime — the one extra edge FF-ARCH-14 does not name. */
function checkArch15CdpExecutionBoundary() {
  return cdpBarrelBoundaryFindings("FF-ARCH-15", "execution", ["execution"]);
}

// ---------------------------------------------------------------------------
// FF-ARCH-17 (specifier-level half) — docs/implementation/ARCHITECTURE_GOVERNANCE.md
// ---------------------------------------------------------------------------
//
// The path-based half lives in `.dependency-cruiser.cjs` (`ff-arch-17-friend-package-protection`): it
// catches every import that RESOLVES into another package's internal/private/implementation
// directory, however it got there (a deep relative import, an alias, a wildcard export subpath). What
// a resolved-path rule cannot see: the SPECIFIER TEXT `@platform/<pkg>/internal` compiles to nothing
// today (no package declares that export), but a future, unrelated `package.json#exports` wildcard
// (`"./*": "./src/*"`, added for a legitimate subpath elsewhere) would make it resolve silently — and
// only the string itself still says what was actually written. Same precedent as FF-ARCH-14/15's
// barrel-symbol halves: a scan of the specifier text closes a gap a resolved-path graph cannot express.
// Deep RELATIVE imports into another package (`../../execution/src/internal/x`) need no equivalent
// here — they are already caught by `.dependency-cruiser.cjs`'s pre-existing `no-deep-package-imports`
// rule regardless of the directory name, so this scan is scoped to the `@platform/*` alias form only.
// Two explicit depths (`@platform/x/internal`, `@platform/x/<area>/internal`), same shape as the
// `.dependency-cruiser.cjs` half and for the same reason — kept unbounded-quantifier-free on purpose.
const FRIEND_PACKAGE_SEGMENT =
  /^@platform\/([^/]+)\/(?:internal|private|implementation)(?:\/|$)|^@platform\/([^/]+)\/[^/]+\/(?:internal|private|implementation)(?:\/|$)/;
const IMPORT_SPECIFIER = /(?:import|export)[^;'"]*?\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

/** The workspace package a repo-relative path (`packages/<name>/...`) belongs to, or `null`. */
function packageOfPath(path) {
  const m = /^(?:packages|services|apps)\/([^/]+)\//.exec(path);
  return m ? m[1] : null;
}

// FF-ARCH-17 — no package may import another package's `internal`/`private`/`implementation` directory
// via the `@platform/<pkg>/...` alias form, even one that has not yet been made to resolve. Same-package
// self-references (a package importing its own alias, e.g. from a script or fixture) are exempt — the
// rule protects OTHER packages' encapsulation, not a package's access to its own internals.
function checkFriendPackageProtection() {
  const findings = [];
  for (const file of tsSources()) {
    const path = rel(file).replace(/\\/g, "/");
    const ownPackage = packageOfPath(path);
    const code = read(file);
    for (const m of code.matchAll(IMPORT_SPECIFIER)) {
      const specifier = m[1] ?? m[2];
      if (specifier === undefined) continue;
      const hit = FRIEND_PACKAGE_SEGMENT.exec(specifier);
      if (hit === null) continue;
      const targetPackage = hit[1] ?? hit[2];
      if (targetPackage === ownPackage) continue;
      const line = code.slice(0, m.index).split("\n").length;
      findings.push(
        finding(
          "FF-ARCH-17",
          file,
          line,
          `Forbidden import of another package's internal directory: "${specifier}". Only the public barrel is allowed — import "@platform/${targetPackage}", never a deep "internal"/"private"/"implementation" subpath.`,
        ),
      );
    }
  }
  return findings;
}

const CHECKS = [
  { id: "FF-TYPE-02/03/04  type safety (no any / suppressions)", run: checkTypeSafety, severity: "BLOCK" },
  { id: "FF-CX-01          complexity budget (max file lines)", run: checkFileSize, severity: "BLOCK" },
  { id: "knowledge-index   generated artifacts current", run: checkGeneratedFresh, severity: "WARN" },
  { id: "FF-DEP-01         dependency freeze (approved baseline)", run: checkDependencyFreeze, severity: "BLOCK" },
  { id: "FF-API-01         public API stability (no removed export or changed signature)", run: checkApiStability, severity: "BLOCK" },
  { id: "FF-EVT-01         event contract (no removed event types)", run: checkEventContract, severity: "BLOCK" },
  { id: "FF-ARCH-07        event naming <context>.<aggregate>.<event>", run: checkEventNaming, severity: "BLOCK" },
  { id: "FF-SEC-05         tenant scoping on Prisma models", run: checkTenantScoping, severity: "BLOCK" },
  { id: "FF-FR-01          feature registry ownership (frozen)", run: checkFeatureRegistryOwnership, severity: "BLOCK" },
  { id: "FF-ENT-01         entitlement enforcement (frozen)", run: checkEntitlementEnforcementOwnership, severity: "BLOCK" },
  { id: "FF-ARCH-09        tracking single ingress (internal delivery + collector)", run: checkTrackingSingleIngress, severity: "BLOCK" },
  { id: "FF-TRACK-01       no direct vendor tracking (single source of truth)", run: checkNoDirectVendorTracking, severity: "BLOCK" },
  { id: "FF-ARCH-14        CDP boundary (browser/collector/runtime, via barrel)", run: checkArch14CdpBarrelBoundary, severity: "BLOCK" },
  { id: "FF-ARCH-15        CDP boundary (execution runtime, via barrel)", run: checkArch15CdpExecutionBoundary, severity: "BLOCK" },
  { id: "FF-ARCH-16        layer cycle detection (architecture must remain acyclic)", run: checkLayerCycles, severity: "BLOCK" },
  { id: "FF-ARCH-17        friend package protection (internal/private/implementation)", run: checkFriendPackageProtection, severity: "BLOCK" },
  { id: "barrel-export     public entry src/index.ts", run: checkBarrels, severity: "BLOCK" },
  { id: "governance-docs   docs/governance present", run: checkGovernanceDocs, severity: "BLOCK" },
  { id: "adr-status        ADR carries a Status", run: checkAdrs, severity: "WARN" },
];

function main() {
  if (process.argv.includes("--update")) {
    updateBaselines();
    return;
  }
  let blocking = 0;
  let warnings = 0;
  const lines = ["", "Lumo governance â€” executable fitness functions", "=".repeat(60)];
  for (const check of CHECKS) {
    const findings = check.run();
    if (findings.length === 0) {
      lines.push(`  PASS   ${check.id}`);
      continue;
    }
    const tag = check.severity === "BLOCK" ? "FAIL " : "WARN ";
    lines.push(`  ${tag}  ${check.id}  (${findings.length})`);
    for (const f of findings.slice(0, 25)) {
      lines.push(`         ${f.file}${f.line ? `:${f.line}` : ""}  ${f.message}`);
    }
    if (findings.length > 25) lines.push(`         â€¦ and ${findings.length - 25} more`);
    if (check.severity === "BLOCK") blocking += findings.length;
    else warnings += findings.length;
  }
  lines.push("=".repeat(60));
  // Coverage is printed, not assumed. FF-API-01 spent months passing while protecting 9 of
  // packages/tracking's 333 exports; the failure was invisible precisely because a green gate over a
  // near-empty baseline looks exactly like a green gate over a complete one.
  const baseline = loadBaseline("public-api");
  if (baseline !== null && !Array.isArray(baseline)) {
    const guarded = Object.values(baseline).reduce(
      (total, exports) => total + (Array.isArray(exports) ? exports.length : Object.keys(exports).length),
      0,
    );
    lines.push(`  FF-API-01 guards ${guarded} public exports across ${Object.keys(baseline).length} packages.`);
  }
  lines.push(`  ${blocking} blocking finding(s), ${warnings} warning(s).`);
  lines.push("  Architecture/boundary/cycle checks run via `pnpm arch` (dependency-cruiser).");
  lines.push("");
  process.stdout.write(lines.join("\n") + "\n");
  if (blocking > 0) process.exit(1);
}

// Run the gate only when this file is the process entry point. The regression suites in this
// directory import it to reach the check functions, and that import must NOT execute them -
// otherwise loading the module runs every check and, on a finding, calls process.exit(1) from
// inside a test run.
const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) main();


export {
  checkTypeSafety,
  checkEventNaming,
  checkBarrels,
  checkAdrs,
  checkGovernanceDocs,
  checkTenantScoping,
  checkFeatureRegistryOwnership,
  checkEntitlementEnforcementOwnership,
  checkDependencyFreeze,
  checkApiStability,
  checkEventContract,
  checkNoDirectVendorTracking,
  vendorTrackerHits,
  isTrackingLayer,
  vendorScanSources,
  checkArch14CdpBarrelBoundary,
  checkArch15CdpExecutionBoundary,
  forbiddenCdpSymbolNames,
  checkLayerCycles,
  checkFriendPackageProtection,
  packageOfPath,
};
void walk;
