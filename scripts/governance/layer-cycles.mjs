// FF-ARCH-16 — Layer Cycle Detection (docs/implementation/ARCHITECTURE_GOVERNANCE.md).
//
// `no-circular` (.dependency-cruiser.cjs) already forbids a cycle among individual FILES. That is a
// different, weaker guarantee than an acyclic ARCHITECTURE: four files A, B, C, D can each import a
// different, unrelated file in the next area — A imports one file in Collector, a SEPARATE file in
// Collector imports one file in Execution Runtime, a separate file there imports one in Delivery
// Runtime, and a separate file there imports back into Browser SDK — with no single file ever
// appearing twice on any path, so no file-level strongly-connected component exists. The AREAS still
// form a closed loop (Browser SDK -> Collector -> Execution Runtime -> Delivery Runtime -> Browser
// SDK). `no-circular` is structurally blind to exactly this shape, because it only ever asks "does
// this file eventually import itself back", never "do these NAMED GROUPS of files import each other
// in a loop". This module answers the second question.
//
// Reuses dependency-cruiser rather than re-parsing source (no new checker): the module graph comes
// from `depcruise --output-type json`, run with the identical scope and config `pnpm arch` already
// uses. Because dependency-cruiser resolves every import — relative deep imports, barrel re-exports,
// `index.ts`, `export *`, workspace-alias imports (`@platform/tracking`), tsconfig paths — to a real
// file before it ever appears in this graph, a cycle hidden behind any of those stays fully visible
// here; there is nothing for this module to resolve itself.
//
// THE part that makes barrels/re-exports actually work: a chain routed through a package's root
// barrel (`packages/tracking/src/index.ts`) is not a single edge, it's several — fixture file ->
// `src/index.ts` -> `browser/index.ts` (the area barrel) -> `browser/sdk.ts`. The root barrel and area
// barrels are not themselves inside a NAMED layer's directory, so a naive "only look at direct
// layer-to-layer edges" collapse would drop the chain the moment it touches one of those intermediate
// files and never see the cycle close. Instead, every file that is NOT inside a named layer is kept in
// the graph as its own pass-through node (never merged with anything), while every file that IS inside
// a named layer is merged into that one layer node. Walking the resulting graph therefore follows a
// barrel-routed chain exactly as far as it actually goes, however many indirections it takes, and only
// ever "closes a loop" when it lands back on a layer node already on the current path — which is
// exactly a layer cycle, since a plain file can never be revisited (the underlying file graph is
// acyclic, enforced separately by `no-circular`; the only nodes this graph can ever revisit are the
// ones that stand for more than one file).
//
// Layers are the same named areas ARCHITECTURE_GOVERNANCE.md already defines for FF-ARCH-10..15 (the
// Universal Tracking Platform's layering). A path that matches none of them is not part of any named
// layer — it becomes a pass-through node (see above), never a reported layer.

import { execSync } from "node:child_process";
import { join } from "node:path";
import { REPO_ROOT, finding } from "./lib.mjs";

/** Named architectural layers, most specific first (first match wins). */
const NAMED_LAYERS = [
  { id: "Browser SDK", match: /^packages\/tracking\/src\/browser\// },
  { id: "Collector", match: /^packages\/tracking\/src\/collector\// },
  { id: "Execution Runtime", match: /^packages\/tracking\/src\/execution\// },
  { id: "Delivery Runtime", match: /^packages\/tracking\/src\/runtime\// },
  { id: "Delivery Adapters", match: /^packages\/tracking\/src\/delivery\// },
  { id: "Registry (Tracking Definitions)", match: /^packages\/tracking\/src\/definitions\// },
  { id: "Replay", match: /^packages\/tracking\/src\/replay\// },
  { id: "Customer Data Platform", match: /^packages\/cdp\// },
];

/** The named layer a repo-relative path belongs to, or `null` if it belongs to none of them. */
export function layerOf(path) {
  for (const { id, match } of NAMED_LAYERS) if (match.test(path)) return id;
  return null;
}

const isLayerNode = (nodeId) => NAMED_LAYERS.some((l) => l.id === nodeId);

/**
 * Runs the real `depcruise` CLI (via `pnpm exec`, exactly how `pnpm arch` and the FF-ARCH-10..15
 * regression suite invoke it) against the same scope `pnpm arch` uses, and returns the parsed module
 * graph. `depcruise` exits non-zero whenever ANY forbidden rule fires (e.g. an unrelated FF-ARCH-1x
 * violation elsewhere) — the JSON body is still written to stdout in that case, so the error path is
 * read the same way the regression suite already reads it, not treated as a hard failure.
 */
function runDepcruiseJson() {
  const command = "pnpm exec depcruise packages services --config .dependency-cruiser.cjs --output-type json";
  try {
    return JSON.parse(execSync(command, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
  } catch (error) {
    const stdout = typeof error.stdout === "string" ? error.stdout : "";
    if (stdout.trim().length > 0) return JSON.parse(stdout);
    throw error;
  }
}

/**
 * Builds the mixed layer/pass-through graph: `Map<nodeId, Map<nodeId, { fromFile, toFile }>>`. A
 * `nodeId` is a layer id (`layerOf(path)`) for a file inside a named layer, or the file's own repo-
 * relative path otherwise (a pass-through node, 1:1 with the file, present only so a chain routed
 * through it stays connected). Only dependencies that resolved to a real file inside
 * `packages/`/`services/` are considered (an external/npm dependency is never part of the
 * architecture). An edge whose only dependency types are `type-only` is skipped, matching the
 * tolerance `no-circular` already states in its own comment (erased at compile time, no runtime
 * cycle). A same-node edge (two files in the same layer, or a file "importing" itself) is dropped —
 * it can never be part of a cross-layer cycle. The first file pair found for a given node pair is kept
 * as that hop's evidence.
 */
export function buildMixedGraph(modules) {
  const graph = new Map();
  const nodeIdOf = (path) => layerOf(path) ?? path;
  for (const mod of modules ?? []) {
    const fromId = nodeIdOf(mod.source);
    for (const dep of mod.dependencies ?? []) {
      const resolved = dep.resolved;
      if (typeof resolved !== "string" || !/^(packages|services)\//.test(resolved)) continue;
      // `dependencyTypes` is a set of co-occurring flags on one edge (e.g. `["local","type-only",
      // "import","pre-compilation-only"]`), never a single classification — `.includes`, not `.every`.
      // Mirrors `no-circular`'s own `viaOnly: { dependencyTypesNot: ["type-only"] }`: an edge erased at
      // compile time (a barrel re-exporting a type that flows back to it) is not a runtime dependency.
      if ((dep.dependencyTypes ?? []).includes("type-only")) continue;
      const toId = nodeIdOf(resolved);
      if (toId === fromId) continue;
      if (!graph.has(fromId)) graph.set(fromId, new Map());
      const inner = graph.get(fromId);
      if (!inner.has(toId)) inner.set(toId, { fromFile: mod.source, toFile: resolved });
    }
  }
  return graph;
}

/**
 * Classic white/gray/black DFS cycle detection over the mixed graph. Returns the full node path as
 * traversed (first === last, closing the loop — may include pass-through nodes), or `null` if the
 * graph is acyclic. Deterministic: nodes are visited in `Map` insertion order (itself derived from
 * dependency-cruiser's own module order), so a given graph always reports the same cycle.
 */
export function findCycle(graph) {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map();
  const stack = [];
  let found = null;

  const allNodes = new Set(graph.keys());
  for (const inner of graph.values()) for (const node of inner.keys()) allNodes.add(node);

  function visit(node) {
    color.set(node, GRAY);
    stack.push(node);
    for (const next of graph.get(node)?.keys() ?? []) {
      if (found) return;
      const state = color.get(next) ?? WHITE;
      if (state === WHITE) {
        visit(next);
        if (found) return;
      } else if (state === GRAY) {
        const idx = stack.indexOf(next);
        found = [...stack.slice(idx), next];
        return;
      }
    }
    if (!found) {
      color.set(node, BLACK);
      stack.pop();
    }
  }

  for (const node of allNodes) {
    if (found) break;
    if ((color.get(node) ?? WHITE) === WHITE) visit(node);
  }
  return found;
}

/** FF-ARCH-16: the Universal Tracking Platform's named layers must remain acyclic. */
export function checkLayerCycles() {
  const { modules } = runDepcruiseJson();
  const graph = buildMixedGraph(modules);
  const cycle = findCycle(graph);
  if (cycle === null) return [];

  // The full raw path may pass through pass-through (non-layer) nodes — a barrel, an area index, a
  // shared helper. The reported diagram names only the LAYERS the cycle actually closes across; the
  // full hop-by-hop chain (including every pass-through file) is given underneath as evidence, so a
  // cycle "hidden behind a barrel" still shows the exact files that hide it.
  const layerPath = cycle.filter(isLayerNode);
  const diagram = layerPath.join("\n  ↓\n  ");

  const evidence = [];
  for (let i = 0; i < cycle.length - 1; i += 1) {
    const hop = graph.get(cycle[i])?.get(cycle[i + 1]);
    if (hop) evidence.push(`${hop.fromFile} imports ${hop.toFile}`);
  }

  const message =
    `FF-ARCH-16 FAIL\nArchitecture cycle detected\n\n  ${diagram}\n\n` +
    `Full import chain (${evidence.length} hop(s), including any barrel/re-export/index.ts files in between):\n` +
    evidence.map((line, i) => `  ${i + 1}. ${line}`).join("\n");

  return [finding("FF-ARCH-16", join(REPO_ROOT, ".dependency-cruiser.cjs"), 0, message)];
}
