# ADR-0059 — TypeScript is the Collector runtime

- **Status:** Accepted
- **Date:** 2026-07-20
- **Phase:** P5 — Universal Event & Tracking Platform (M6, task P0-2)
- **Deciders:** Platform architecture (approved on review of the M6 Collector implementation)
- **Supersedes:** the Go assumption for the tracking collector recorded in
  [01 — overview and technology](../01-overview-and-technology.md) §technology-per-workload,
  [09 — tracking and server-side tracking](../09-tracking-and-server-side-tracking.md) §topology,
  and [16 — tracking specification](../16-tracking-specification.md) §ingest-flow.
- **Relates to:** ADR-0032 (Universal Event & Tracking Platform), ADR-0004 (event envelope),
  ADR-0005 (consumer idempotency), ADR-0008 (tenancy).

## Context

Docs 01, 09 and 16 have been CONTRACT since 2026-06-28 and each names the tracking collector as a **Go**
service. Doc 01 groups it with the other high-throughput workloads on the reasoning that they are I/O-bound
at 50k+ rps and "goroutines beat the Node event loop".

That assumption was recorded before any of the tracking platform existed. By M6 the situation had changed in
a way the original decision could not have accounted for: `@platform/tracking` now owns the event envelope,
the consent model, the identity context, the click-ID vocabulary, the dedup-id derivation and the envelope
validator — roughly 330 exported symbols of contract, all in TypeScript, all covered by the same test suite
and the same governance ratchets as the rest of the platform.

The Collector's job is to parse a beacon, validate it, resolve cookies, click IDs, session, user agent and
client IP, and publish exactly one `tracking.event.captured.v1`. **Every one of those steps is an application
of a contract that already exists in `@platform/tracking`.** A Go collector could not import any of it. It
would have to re-declare the envelope, re-implement the validator, re-derive the dedup id, and re-encode the
click-ID list — and then stay in step with the TypeScript originals by discipline alone, forever.

That is not a hypothetical risk. The whole reason `event_id ≠ dedup_id` (D-077) and the "normalize before
hashing" ordering exist as written is that getting them subtly wrong produces silent, unrecoverable data
corruption: double-counted conversions, or match rates that quietly collapse. A second implementation of
those rules in another language, maintained by hand, is the most likely place for that divergence to appear
and the least likely place for it to be noticed.

The throughput premise also deserves re-examination rather than inheritance. The Collector performs no I/O
per request beyond a bus publish: no database read, no vendor call, no blocking work. The pipeline — which is
where the real cost lives — runs in the Tracking Runtime behind the bus, and is already isolated by
back-pressure. A Node collector that does parse/validate/publish is not the bottleneck the Go assumption was
protecting against, and if it ever becomes one, the fix is horizontal replicas or an edge deployment
(see _Follow-ups_), neither of which requires a different language.

## Decision

**We will implement and operate the Collector in TypeScript, and the Go assumption for the tracking collector
is superseded.**

Specifically:

1. The Collector's logic lives in `@platform/tracking` (`src/collector/`), not in the app that hosts it. It
   is a pure function of a parsed request: no I/O, no globals, no runtime-specific APIs.
2. `apps/collector` is a **transport host** — it terminates HTTP, hands the request to the shared Collector
   logic, and publishes the single resulting event. It contains no parsing, validation, or resolution rules
   of its own.
3. The Collector never executes the pipeline. It publishes `tracking.event.captured.v1` and stops. This is
   enforced structurally by **FF-ARCH-09** and by `receiveAndDeliver` being internal to the Tracking Runtime
   (M6 P0-2), not by convention.
4. **No duplicate Collector logic may exist**, in any language or any runtime.

### Why TypeScript fits this platform

- **Shared contracts.** The Collector emits the same `TrackingEnvelope` the pipeline consumes, from the same
  declaration. A field added to the envelope is a compile error in the Collector, not a runtime surprise.
- **Shared validation.** `validateEnvelope` is called at the edge and again at ingest. One implementation,
  two call sites — defense in depth without divergence. A Go collector would make these two implementations
  that merely _agree today_.
- **Shared event models.** The topic name, the event version and the payload shape are the same constants,
  not a copy in a `.proto` and a copy in TypeScript.
- **Shared testing.** The Collector is exercised by the same vitest suite, with the same doubles, as the
  runtime it feeds. A cross-language contract would need a separate integration harness to reach the same
  confidence, and that harness would itself be untested code.
- **Turborepo integration.** `typecheck`, `test`, `arch`, `governance` and `dup` cover it automatically. A Go
  module would sit outside every one of those gates, including FF-API-01 and the duplication ratchet — the
  two that would most directly catch a divergent second implementation.
- **Monorepo consistency.** One toolchain, one dependency freeze, one release process, one on-call runbook.

## Consequences

- **Positive.** The envelope, validator and dedup rules have exactly one implementation. Adding a field or
  tightening a rule is a single change that the compiler propagates. The Collector is inside every existing
  fitness function on the day it ships.
- **Negative / trade-offs.** We give up the goroutine concurrency model and Go's lower per-connection memory
  footprint. If the Collector ever becomes CPU-bound, Node is the weaker runtime and we will have to scale
  out rather than up. We accept this: the workload is parse-and-publish, and correctness of the contract
  outranks peak single-node throughput in the Constitution's priority order (Correctness 1 → Performance 3).
- **Negative.** Doc 01's "high-throughput services → Go" row is now partially inaccurate and must be
  amended for the collector specifically. The other workloads it lists (attribution, inventory reservation,
  feed-engine, search ingestion) are **not** in scope of this ADR and keep their recorded assumption.
- **Follow-ups.**
  - Amend docs 01 §technology-per-workload, 09 §topology and 16 §ingest-flow to say TypeScript, with a
    pointer to this ADR.
  - Record the decision in `docs/DECISIONS.md`.
  - Load/throughput validation for the Collector belongs with the `perf/` harness (FF-PERF-03), not with
    this decision.

## Edge collectors are transports, never a second implementation

Future edge deployments — Cloudflare Workers, Fastly Compute, Vercel Edge, an nginx/OpenResty shim — are
explicitly anticipated and explicitly constrained:

- An edge collector is a **transport implementation only**. Its job is to terminate the request at the edge
  and hand the parsed input to the same Collector logic in `@platform/tracking`.
- It **must reuse the same logic and the same contracts**. It may not re-implement parsing, validation,
  cookie/click-ID/session/user-agent/IP resolution, or envelope construction.
- It **must publish the same single event**, `tracking.event.captured.v1`, and must not call the pipeline.

This is why the Collector logic was written with no Node built-ins, no `URLSearchParams`, no `process`, and
no direct `fetch` — the same reason `extractClickIds` takes a `QueryLookup` function rather than a
`URLSearchParams`. The package is already runtime-agnostic; an edge host supplies the transport and the
publish port, and nothing else.

**A Cloudflare Worker that re-implements envelope construction is a violation of this ADR, not an
optimization.** If a runtime genuinely cannot execute the shared logic, that is a new ADR, not a workaround.

## Alternatives considered

- **Go collector, as originally specified.** Rejected: it forces a second implementation of the envelope,
  validator, dedup derivation and click-ID vocabulary, in a language that cannot import the originals and is
  outside every fitness function that would detect the drift. The throughput argument that motivated it does
  not apply to a parse-and-publish workload with no per-request I/O.
- **Go collector sharing contracts via generated code** (protobuf/JSON-schema → Go types). Rejected: it fixes
  the _shape_ drift and not the _behaviour_ drift, which is where the damage is. Normalization order, dedup
  derivation and consent evaluation are logic, not schema; codegen would give a false sense of a shared
  contract while the rules diverged underneath.
- **Rust/WASM collector embedding the TypeScript rules.** Rejected as over-engineering (Art. 5): there is no
  current requirement it satisfies that TypeScript does not, and it adds a toolchain to the freeze.
- **Collector logic inside `apps/collector` rather than the package.** Rejected: it would put the rules
  somewhere an edge host cannot import, guaranteeing the duplication this ADR exists to forbid.
