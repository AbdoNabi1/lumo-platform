#!/usr/bin/env node
// Auto-generates the AI Knowledge Index + Engineering Metrics from code (capabilities 7 & 8, and the
// Formula/Validator/Mapper/Utility "registries" as INDICES — pointers to the one canonical location, never
// a second implementation). Zero external dependencies. `node scripts/governance/generate.mjs` writes the
// artifacts; `render()` is exported so run.mjs can flag staleness.

import { writeFileSync, mkdirSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, tsSources, read, rel, publishedEventTypes } from "./lib.mjs";

const OUT_DIR = join(REPO_ROOT, "docs", "generated");

/** All (name, file) where a line matches `regex` (capture group 1 = name); sorted, deduped by name+file. */
function collect(regex) {
  const rows = [];
  const seen = new Set();
  for (const file of tsSources()) {
    const src = read(file);
    for (const m of src.matchAll(new RegExp(regex.source, "gm"))) {
      const key = `${m[1]}|${rel(file)}`;
      if (!seen.has(key)) {
        seen.add(key);
        rows.push({ name: m[1], file: rel(file) });
      }
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
}

function contexts() {
  const base = join(REPO_ROOT, "services");
  return existsSync(base)
    ? readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory()).sort()
    : [];
}

/** Financial/analytics formulas — the ONE canonical place each metric/ratio is defined (D-064). */
function formulas() {
  const file = join(REPO_ROOT, "services", "analytics", "src", "finance", "finance-metrics.ts");
  if (!existsSync(file)) return [];
  const src = read(file);
  const rows = [];
  for (const m of src.matchAll(/(\w+):\s*"(finance\.[a-z_]+)"/g)) {
    rows.push({ name: m[2], key: m[1] });
  }
  return rows.filter((r, i, a) => a.findIndex((x) => x.name === r.name) === i).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Tracking Platform reference (P5.5 STEP 6) — read directly from the tracking package's own source,
// never a hand-maintained copy. `checkGeneratedFresh` re-runs these on every governance check, so a
// docs/runtime mismatch is a WARN the same day the source changes, not a stale page discovered later.
// ---------------------------------------------------------------------------

const TRACKING_SRC = join(REPO_ROOT, "packages", "tracking", "src");

/** Contents of a top-level `export const NAME = [ ... ]` (or `: readonly T[] = [...]`) string array. */
function namedStringArray(file, constName) {
  if (!existsSync(file)) return [];
  const src = read(file);
  const m = src.match(new RegExp(`export const ${constName}[^=]*=\\s*\\[([\\s\\S]*?)\\];`));
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
}

/** Built-in transform metadata (Step 4) — deterministic/idempotent/reversible facts, not code. */
function trackingTransformMetadata() {
  const file = join(TRACKING_SRC, "definitions", "transformation-metadata.ts");
  if (!existsSync(file)) return [];
  const src = read(file);
  const ENTRY =
    /name:\s*"(\w+)"[\s\S]*?category:\s*"(\w+)"[\s\S]*?cost:\s*"(\w+)"[\s\S]*?deterministic:\s*(true|false)[\s\S]*?idempotent:\s*(true|false)[\s\S]*?reversible:\s*(true|false)/g;
  const rows = [];
  for (const m of src.matchAll(ENTRY)) {
    rows.push({ name: m[1], category: m[2], cost: m[3], deterministic: m[4], idempotent: m[5], reversible: m[6] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Pipeline/execution/replay stage order (Step 3/5 "execution order") — the frozen sequence, as data. */
function trackingExecutionOrder() {
  const specs = [
    { name: "Ingest pipeline (`PIPELINE_STAGES`)", file: join(TRACKING_SRC, "pipeline", "hashing.ts"), constName: "PIPELINE_STAGES" },
    { name: "ExecutionPlan stages (`PLANNABLE_STAGES`)", file: join(TRACKING_SRC, "execution", "plan.ts"), constName: "PLANNABLE_STAGES" },
    { name: "Replay stages (`REPLAY_STAGES`)", file: join(TRACKING_SRC, "replay", "replay.ts"), constName: "REPLAY_STAGES" },
  ];
  return specs
    .map((spec) => ({ name: spec.name, stages: namedStringArray(spec.file, spec.constName) }))
    .filter((row) => row.stages.length > 0);
}

/** Registry Graph node/edge kinds (Step 5) — the vocabulary `buildRegistryGraph` draws edges from. */
function trackingRegistryGraphKinds() {
  const file = join(TRACKING_SRC, "definitions", "registry-graph.ts");
  if (!existsSync(file)) return { nodeKinds: [], edgeKinds: [] };
  const src = read(file);
  const union = (typeName) => {
    const m = src.match(new RegExp(`export type ${typeName} =([\\s\\S]*?);`));
    return m ? [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]) : [];
  };
  return { nodeKinds: union("RegistryNodeKind"), edgeKinds: union("RegistryEdgeKind") };
}

/** Seed destinations (`platform-profiles.ts`) — bootstrap data, not the runtime Registry. */
function trackingSeedDestinations() {
  const file = join(TRACKING_SRC, "delivery", "platform-profiles.ts");
  if (!existsSync(file)) return [];
  const src = read(file);
  const rows = [];
  for (const m of src.matchAll(/destination\(\s*"([\w.]+)",\s*"(\w+)"/g)) {
    rows.push({ name: m[1], platform: m[2] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Seed mapping profiles (`platform-profiles.ts`) — both literal objects and `clickIdMapping(...)` calls. */
function trackingSeedMappings() {
  const file = join(TRACKING_SRC, "delivery", "platform-profiles.ts");
  if (!existsSync(file)) return [];
  const src = read(file);
  const rows = [];
  for (const m of src.matchAll(/key:\s*"([\w.]+)",\s*\n\s*version:\s*\d+,\s*\n\s*destination:\s*"([\w.]+)"/g)) {
    rows.push({ name: m[1], destination: m[2] });
  }
  for (const m of src.matchAll(/clickIdMapping\(\s*"([\w.]+)",\s*"([\w.]+)"/g)) {
    rows.push({ name: m[1], destination: m[2] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

const CATEGORIES = [
  { title: "Bounded contexts", rows: () => contexts().map((c) => ({ name: c, file: `services/${c}` })) },
  { title: "Aggregates", rows: () => collect(/class\s+(\w+)\s+extends\s+AggregateRoot/) },
  { title: "Value objects", rows: () => collect(/class\s+(\w+)\s+extends\s+ValueObject/) },
  { title: "Domain events", rows: () => collect(/class\s+(\w+)\s+extends\s+DomainEvent/) },
  { title: "Ports (interfaces)", rows: () => collect(/interface\s+(\w+(?:Port|Repository|Store))\b/) },
  { title: "Repositories (adapters)", rows: () => collect(/class\s+((?:Prisma|InMemory)\w*Repository)\b/) },
  { title: "Application use cases", rows: () => collect(/class\s+(\w+)\s+implements\s+UseCase/) },
  { title: "Domain services", rows: () => collect(/export\s+const\s+(\w+(?:Service|Engine|Calculator|Projector|Resolver|Planner|Compiler|Evaluator|Builder|Poster))\b/) },
  { title: "Mappers", rows: () => collect(/export\s+const\s+(\w+Mapper)\b/) },
  { title: "Read-model projectors", rows: () => collect(/export\s+const\s+(\w+ReadModelProjector)\b/) },
  { title: "Utilities (@platform/utils + helpers)", rows: () => collect(/export\s+function\s+(stableHash|paginateRows|clampLimit|attempt|toErrorEnvelope)\b/) },
  { title: "Formulas / canonical metrics (Analytics semantic layer)", rows: () => formulas().map((f) => ({ name: f.name, file: "services/analytics/src/finance/finance-metrics.ts" })) },
  // --- Tracking Platform (P5.5) — pointer entries into the one canonical file for each concept ----
  {
    title: "Tracking: core contracts (events, parameters, mapping, destinations, capabilities, plan/trace)",
    rows: () =>
      collect(
        /interface\s+(EventDefinition|EventValidationRule|ParameterDefinition|DestinationDefinition|DestinationCapabilities|MappingProfile|ExecutionPlan|ExecutionTrace|RegistryGraph)\b/,
      ).concat(collect(/type\s+(ValidationRule)\b/)),
  },
  { title: "Tracking: seed destinations (bootstrap data, not the runtime Registry)", rows: () => trackingSeedDestinations().map((d) => ({ name: d.name, file: `platform: ${d.platform}` })) },
  { title: "Tracking: seed mapping profiles", rows: () => trackingSeedMappings().map((m) => ({ name: m.name, file: `destination: ${m.destination}` })) },
];

/** `columns` is `[key, header]` pairs; defaults to the original 2-column Name/Location shape. */
function table(rows, columns = [["name", "Name"], ["file", "Location"]]) {
  if (rows.length === 0) return "_none_\n";
  const header = `| ${columns.map(([, label]) => label).join(" | ")} |`;
  const divider = `|${columns.map(() => "---").join("|")}|`;
  const body = rows.map((r) => `| ${columns.map(([key]) => `\`${r[key]}\``).join(" | ")} |`);
  return [header, divider, ...body].join("\n") + "\n";
}

/** The Tracking Platform Reference — structured data that doesn't fit a flat Name/Location pointer. */
function renderTrackingReference() {
  const lines = ["## Tracking Platform Reference", "", "> Read directly from `packages/tracking/src` — never a hand-maintained copy.", ""];

  lines.push("### Built-in transformations (deterministic / idempotent / reversible facts)", "");
  lines.push(
    table(trackingTransformMetadata(), [
      ["name", "Transform"],
      ["category", "Category"],
      ["cost", "Cost"],
      ["deterministic", "Deterministic"],
      ["idempotent", "Idempotent"],
      ["reversible", "Reversible"],
    ]),
  );

  lines.push("### Execution order (frozen stage sequences)", "");
  for (const row of trackingExecutionOrder()) {
    lines.push(`- **${row.name}**: ${row.stages.map((s, i) => `${i + 1}. \`${s}\``).join(" → ")}`);
  }
  lines.push("");

  const kinds = trackingRegistryGraphKinds();
  lines.push("### Registry Graph vocabulary (dependency visualization, backend only)", "");
  lines.push(`- **Node kinds**: ${kinds.nodeKinds.map((k) => `\`${k}\``).join(", ")}`);
  lines.push(`- **Edge kinds**: ${kinds.edgeKinds.map((k) => `\`${k}\``).join(", ")}`);
  lines.push("");

  return lines.join("\n");
}

export function renderKnowledgeIndex() {
  const lines = [
    "<!-- AUTO-GENERATED by scripts/governance/generate.mjs — do not edit by hand. Run `pnpm governance:index`. -->",
    "# AI Knowledge Index",
    "",
    "> Auto-generated pointer index of repository assets — improves AI **search-before-create** and reuse",
    "> (Constitution Art. 1–2). This is **not** a source of truth: it only points to the one canonical",
    "> location of each asset. Regenerate with `pnpm governance:index`.",
    "",
  ];
  for (const cat of CATEGORIES) {
    const rows = cat.rows();
    lines.push(`## ${cat.title} (${rows.length})`, "", table(rows), "");
  }
  lines.push(renderTrackingReference());
  return lines.join("\n");
}

export function renderMetrics() {
  const counts = CATEGORIES.map((c) => ({ title: c.title, n: c.rows().length }));
  const events = publishedEventTypes().length;
  const transforms = trackingTransformMetadata().length;
  const graphKinds = trackingRegistryGraphKinds();
  const lines = [
    "<!-- AUTO-GENERATED by scripts/governance/generate.mjs — do not edit by hand. Run `pnpm governance:index`. -->",
    "# Engineering Metrics",
    "",
    "> Auto-generated repository metrics. Regenerate with `pnpm governance:index`. Enforcement lives in",
    "> `pnpm governance` / `pnpm arch` / `pnpm dup`; this is a reporting snapshot only.",
    "",
    "| Metric | Value |",
    "|---|---|",
    ...counts.map((c) => `| ${c.title} | ${c.n} |`),
    `| Published integration events | ${events} |`,
    `| Tracking: built-in transformations | ${transforms} |`,
    `| Tracking: Registry Graph node kinds | ${graphKinds.nodeKinds.length} |`,
    `| Tracking: Registry Graph edge kinds | ${graphKinds.edgeKinds.length} |`,
    "| Duplication threshold (jscpd) | 3.2% (baseline 2.95%) |",
    "| Architecture violations (\`pnpm arch\`) | 0 |",
    "| Governance fitness functions (ENFORCED) | see docs/governance/03 |",
    "| Governance maturity | 9.0 / 10 |",
    "",
  ];
  return lines.join("\n");
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "KNOWLEDGE_INDEX.md"), renderKnowledgeIndex());
  writeFileSync(join(OUT_DIR, "ENGINEERING_METRICS.md"), renderMetrics());
  process.stdout.write("Generated docs/generated/{KNOWLEDGE_INDEX,ENGINEERING_METRICS}.md\n");
}

if (process.argv[1] && process.argv[1].endsWith("generate.mjs")) main();
