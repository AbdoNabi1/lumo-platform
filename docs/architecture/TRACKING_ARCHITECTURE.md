# TRACKING_ARCHITECTURE.md — the Universal Event Engine

> **Status:** CANONICAL. This is the authoritative architecture document for the Tracking Platform.
> **Date:** 2026-07-20 · **Phase:** P5 M6 (Production Foundation)
> **Governing ADRs:** [ADR-0032](adr/0032-universal-event-and-tracking-platform.md) (the platform),
> [ADR-0053](adr/0053-engine-kernel-expression-and-rules.md) (expression/rules kernel),
> [ADR-0059](adr/0059-typescript-collector-runtime.md) (TypeScript collector).
> **Decisions:** D-077 … D-082.
> **Enforced by:** `FF-TRACK-01`, `FF-ARCH-09`, `FF-API-01` (see
> [governance/03](../governance/03-engineering-fitness-functions.md)).
>
> Where this document and any other document disagree about the Tracking Platform, **this one wins**.
> Docs 09, 16 and 17 remain the CONTRACT for the event _specification_; this document is the
> CONTRACT for its _architecture_.

---

## 1. The Single Source of Truth

**The Universal Event Engine is the single source of truth for every advertising event the platform
emits.** There is no second path, no exception for a campaign deadline, and no vendor snippet
anywhere in the repository.

### 1.1 The one path

```
Browser SDK
    ↓
Collector
    ↓
Kafka  (tracking.event.captured.v1)
    ↓
Tracking Runtime
    ↓
Pipeline
    ↓
Enrichment
    ↓
Identity Stitching
    ↓
Attribution
    ↓
Router
    ↓
Delivery
    ↓
Adapters
    ↓
Advertising Platforms
```

### 1.2 The architectural rule

> **There is exactly ONE path from a browser event to an advertising platform.**
> **Any additional path is an architectural violation.**

This is not a style preference. Every guarantee that makes forwarding trustworthy is applied _on
that path and only on that path_:

| Guarantee                                          | Applied at                                | What a bypass loses                    |
| -------------------------------------------------- | ----------------------------------------- | -------------------------------------- |
| Consent enforcement (fail-closed, per destination) | Router                                    | Forwards data the customer refused     |
| PII normalization → hashing, exactly once          | Pipeline                                  | Destroys match rates, or leaks raw PII |
| Identity stitching                                 | Pipeline                                  | Attribution collapses to anonymous     |
| Attribution                                        | Pipeline                                  | Revenue credited to the wrong channel  |
| Deduplication (`dedupId`)                          | Delivery                                  | Vendor double-counts the conversion    |
| Immutable `EventRecord`                            | Runtime, **before** the first vendor call | Event is unreplayable and invisible    |
| Retry / circuit breaker / rate limit               | Delivery                                  | Burns vendor quota, trips vendor bans  |

A direct `fbq("track", "Purchase")` in a product page skips **all seven**. Nothing errors. The
conversion simply arrives at Meta unconsented, unhashed, unattributed, unrecorded and counted twice —
and no dashboard shows it. That is why this is enforced by a fitness function rather than a review
convention.

---

## 2. Layer responsibilities

Each layer owns exactly what is listed. Anything not listed is another layer's job.

### 2.1 Browser SDK

**Status: NOT YET IMPLEMENTED — M7's first deliverable.** Its path
(`packages/tracking/src/browser/`) is already on the FF-TRACK-01 allowlist so M7 is not blocked on a
governance edit. Until it exists, no browser-originated events enter the platform.

| Responsibility       | Notes                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event capture        | The only in-page emitter. Page views, commerce events, custom events.                                                                                |
| Click IDs            | Reads `fbclid`, `gclid`, `ttclid`, `msclkid`, `twclid`, `epik`, `scclid`, `li_fat_id` and the rest of the vocabulary in `src/envelope/click-ids.ts`. |
| Cookies              | First-party cookie read/write for durable identifiers.                                                                                               |
| Session              | Session id and continuity across page loads.                                                                                                         |
| User data collection | Email, phone and profile fields **as the customer supplied them** — raw, unnormalized, unhashed.                                                     |
| Consent              | Captures the consent state and attaches it to the envelope.                                                                                          |

**The SDK does not hash.** Hashing before normalization destroys every match, and hashing twice is
unrecoverable. Raw values travel to the Collector over TLS and the pipeline normalizes _then_ hashes,
exactly once (`DoubleHashError` refuses a second pass).

### 2.2 Collector

**`packages/tracking/src/collector/` (logic) + `apps/collector/` (transport host).**
TypeScript per [ADR-0059](adr/0059-typescript-collector-runtime.md).

| Responsibility     | Notes                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| Validation         | Rejects a malformed envelope at the edge, using the _same_ `validateEnvelope` the runtime uses. |
| Resolve client IP  | From the trusted proxy header chain — the browser cannot state its own IP.                      |
| Resolve user agent | From the request header, not from the payload.                                                  |
| Resolve tenant     | From the write key. **Never** from the request body.                                            |
| Publish to Kafka   | Exactly one `tracking.event.captured.v1`, and stop.                                             |

**The Collector never executes the pipeline.** It resolves what only the server can know, publishes,
and returns. Enforced structurally by `FF-ARCH-09`: `apps/collector` may not name
`ingestTrackingEvent`, and `receiveAndDeliver` is internal to the runtime.

Why the split between package and app: the _logic_ is a pure function of a parsed request with no
I/O, no globals and no runtime-specific APIs, so a future Cloudflare Worker or Fastly Compute host
can reuse it verbatim. `apps/collector` only terminates HTTP and publishes.

### 2.3 Tracking Runtime

**`packages/tracking/src/runtime/`.**

| Responsibility   | Notes                                                                              |
| ---------------- | ---------------------------------------------------------------------------------- |
| Event processing | Consumes the bridge topic and drives the event through the pipeline into delivery. |

Two ordering rules live here and are load-bearing:

1. **The `EventRecord` is appended BEFORE the first vendor call.** Writing after would mean a crash
   between vendor-accept and write leaves a delivered event with no record — unreplayable _and_
   invisible. Writing first inverts that into a record stuck `pending`: a visible anomaly.
2. **`ingestTrackingEvent` is the only entrance.** `receiveAndDeliver` is module-internal; entry
   points are transport-only and cannot fork the pipeline.

### 2.4 Pipeline

**`packages/tracking/src/pipeline/`.** Stage order is exported as `PIPELINE_STAGES` data so it is
test-asserted rather than described in prose.

| Responsibility     | Notes                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validation         | Envelope invariants, tenancy (ADR-0008), snake_case names, clock skew, value/currency coherence. Returns **all** violations, not the first.                                                 |
| Normalization      | E.164 phone, lowercased email, name/city/country/postal/gender/birthdate. Unnormalizable fields are **omitted, never passed through dirty**.                                                |
| Enrichment         | Click IDs are **merged, never replaced**; enrichment fills gaps and never overrides an asserted value.                                                                                      |
| Identity stitching | Append-only graph; `firstSeenAt` never moves. Confidence bands are **disjoint** (`PROBABILISTIC_CEILING 0.7` < `DETERMINISTIC_FLOOR 0.9`) so no volume of weak evidence outranks one login. |
| Attribution        | 5 models; `data_driven` falls back to linear with the substitution **visible** on the snapshot. All models normalized to sum 1.                                                             |
| PII hashing        | SHA-256, **only after** normalize → stitch → consent. `DoubleHashError` refuses a re-hash. `externalId` is deliberately **not** hashed — platforms expect it opaque.                        |
| Routing            | Registry-driven rule evaluation. Zero hardcoded vendors, zero switch statements.                                                                                                            |

### 2.5 Router

**`packages/tracking/src/delivery/router.ts`.** Decides which destinations receive the event.

- **Consent is enforced per destination, not once globally.** Marketing forwards require _both_
  `ad_storage` and `ad_user_data`.
- Records `rule_not_matched` exclusions, so the inspector can answer _"why did this **not** go to
  Pinterest?"_ — a question that is unanswerable if exclusions are silent.

### 2.6 Delivery

**`packages/tracking/src/delivery/`.**

| Responsibility  | Notes                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Retry           | Backoff via `@platform/messaging` `RetryPolicy`. A **non-retryable** 4xx breaks the attempt loop immediately. |
| Circuit breaker | Per destination, clock-injected, pure state transition.                                                       |
| Rate limiter    | Token bucket, per destination.                                                                                |
| Deduplication   | `ProcessedEventStore.recordIfNew`, keyed **`destination:eventId`**.                                           |

Two subtleties worth restating, because both are easy to "simplify" into a defect:

- **Order is fixed: destination → rate limiter → circuit breaker → retry policy → transport.** The
  limiter runs _before_ the breaker, and a refused token leaves the breaker untouched. Probing a
  vendor we are already over quota with earns a 429 that trips the breaker — punishing the
  destination for our own pacing.
- **Idempotency is keyed on `eventId`, not `dedupId`.** `dedupId` is shared by the browser and
  server copies of one occurrence _by design_ (D-077); keying on it would suppress the authoritative
  server event whenever the browser copy landed first.

**Guarantee:** at-least-once delivery + idempotent processing = **exactly-once effect**. Exported as
`DELIVERY_GUARANTEES` so the claim lives in code and cannot drift from this document. The engine does
**not** claim exactly-once delivery, which is unachievable across a network.

**Known limitation:** the token bucket is **per-process**. Horizontally scaled delivery workers will
over-send by roughly a factor of N until a shared bucket exists. Recorded, not silently accepted.

### 2.7 Adapters

**`packages/tracking/src/delivery/adapters.ts` + `platform-profiles.ts`.**

**One `HttpJsonAdapter` serves all nine platforms.** Per-platform behaviour is _configuration_ — a
`DestinationDefinition` (endpoint, credential reference, retry, rate limit, breaker) plus a
`MappingProfile` (declarative field mapping) — not code. This is what makes "no platform-specific
code inside the engine" literally true rather than aspirational, and it is why onboarding a tenth
platform is a registry row, not a release.

| Platform   | Destination key  | Endpoint                 |
| ---------- | ---------------- | ------------------------ |
| Meta       | `meta.capi`      | Conversions API          |
| Google Ads | `google.ads`     | `uploadClickConversions` |
| GA4        | `ga4.mp`         | Measurement Protocol     |
| TikTok     | `tiktok.events`  | Events API               |
| Snapchat   | `snap.capi`      | Conversions API          |
| Pinterest  | `pinterest.capi` | Conversions API          |
| LinkedIn   | `linkedin.capi`  | Conversion Events        |
| Microsoft  | `microsoft.ads`  | Bing Ads conversions     |
| X          | `x.ads`          | Measurement conversions  |

Credentials appear **only as `vault://` references**, never as values. An unresolved credential is a
**non-retryable** failure, so nothing is ever transmitted unauthenticated.

Adapters send **HTTP server-side APIs, not vendor JavaScript SDKs.** That distinction is the whole
architecture: server-side APIs are auditable, consent-gated and replayable; a browser pixel is none
of those.

---

## 3. Replay

Replay is a **separate, narrower path** through the same delivery layer — not a second ingress.

```
stored EventRecord → destination routing → delivery → retry
```

`REPLAY_STAGES` and `REPLAY_FORBIDDEN_STAGES` are exported as data, and a test asserts every
`PIPELINE_STAGES` entry is classified, so a stage added later cannot silently become replay-eligible.

Replay **never** runs: normalization, validation, enrichment, identity stitching, consent resolution,
attribution, hashing, mapping, or any pipeline stage. Those snapshots are immutable. Targets come
from stored destination history (never re-evaluated rules), and payloads are the stored
`renderedPayload` re-sent verbatim (never re-mapped). Consent is re-checked against the **stored**
snapshot: a later grant never retroactively licenses an older event.

**Historical business payload, freshly generated transport envelope.** Auth headers, tokens,
signatures and nonces are transport and are regenerated per transmission; `event_time` is classified
as _business_, because regenerating it would land the conversion in the wrong attribution window.

---

## 4. Governance — how this is enforced, not merely documented

| Rule            | Enforces                                                                               |
| --------------- | -------------------------------------------------------------------------------------- |
| **FF-TRACK-01** | No direct vendor SDK call anywhere outside the approved layers.                        |
| **FF-ARCH-09**  | `receiveAndDeliver` is internal; the Collector never executes the pipeline.            |
| **FF-API-01**   | No public export of `@platform/tracking` is removed, renamed, or changed in signature. |

### 4.1 FF-TRACK-01 — forbidden everywhere

| Vendor             | Forbidden call shapes                            |
| ------------------ | ------------------------------------------------ |
| Meta               | `fbq(…)`, `window.fbq(…)`, `_fbq(…)`             |
| Google             | `gtag(…)`, `window.gtag(…)`                      |
| Google Tag Manager | `dataLayer.push(…)`                              |
| TikTok             | `ttq.track(…)`, `ttq.page(…)`, `ttq.identify(…)` |
| Snapchat           | `snaptr(…)`                                      |
| Pinterest          | `pintrk(…)`                                      |
| LinkedIn           | `lintrk(…)`                                      |
| Microsoft          | `uetq(…)`, `uetq.push(…)`, `window.uetq(…)`      |
| X / Twitter        | `twq(…)`                                         |

…and any other vendor-specific tracking SDK.

**Scanned roots:** `apps/`, `packages/`, `services/`, `scripts/`, `tooling/`, `edge/` — across
`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`. (`workers/` and `tools/` are named in the rule for
completeness but do not exist in this repository; `tooling/` is the real directory.)

**Permitted layers — the only code allowed to reach a vendor:**

- `packages/tracking/src/browser/` — Browser SDK _(reserved, M7)_
- `packages/tracking/src/collector/` — Collector
- `packages/tracking/src/runtime/` — Tracking Runtime
- `packages/tracking/src/delivery/` — Delivery Layer and Adapters
- `apps/collector/` — Collector transport host

Everything else fails the gate.

### 4.2 What a failure looks like

```
FAIL   FF-TRACK-01       no direct vendor tracking (single source of truth)  (1)
       apps/storefront/product/page.tsx:3  Direct Meta Pixel call detected (fbq().
       Use the Universal Event Engine instead (ADR-0032). A direct SDK call skips
       consent, PII hashing, identity stitching, attribution, dedup and the
       EventRecord, and double-counts the conversion at the vendor.
       Permitted layers only: packages/tracking/src/browser/, …
```

### 4.3 Detection is call-shaped, never name-shaped

The rule matches **invocations** (`fbq(`, `ttq.track(`), not vendor names. `@platform/tracking`
legitimately contains `gclid`, `fbclid`, `graph.facebook.com` and every vendor's name — that is
click-ID vocabulary and endpoint configuration. A rule matching names would fire on the very code
that upholds this guarantee, and the first engineer to hit it would disable the rule rather than the
code. Comments and string literals are stripped before matching, so a documentation example or a test
fixture is not a violation.

---

## 5. What this platform does **not** own

Ownership boundaries, so this document cannot be read as a land grab:

| Concern                                                  | Owner                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------ |
| Customer identity, consent records, auth                 | `services/identity` — read via `ConsentPort`, never re-implemented |
| Metrics, dashboards, semantic layer                      | `services/analytics`                                               |
| Queue, retry primitives, DLQ, outbox                     | `@platform/messaging`                                              |
| Registry definitions (destinations, mappings, rule sets) | Registry Engine — Tracking is the **execution** layer only         |
| Boolean expression evaluation                            | `@platform/expression` (ADR-0053)                                  |

`@platform/tracking` imports **no bounded context**. All collaborators are outbound ports bound at
the composition root.

---

## 6. Current state (2026-07-20)

| Layer               | Status                                                              |
| ------------------- | ------------------------------------------------------------------- |
| Browser SDK         | **Not implemented** — M7                                            |
| Collector           | Implemented (`packages/tracking/src/collector/`, `apps/collector/`) |
| Kafka bridge topic  | `tracking.event.captured.v1`                                        |
| Tracking Runtime    | Implemented, wired, activated                                       |
| Pipeline            | Implemented (all stages)                                            |
| Router              | Implemented, registry-driven                                        |
| Delivery            | Implemented (retry, breaker, limiter, dedup)                        |
| Adapters            | One `HttpJsonAdapter`, 9 platforms as configuration                 |
| Replay              | Implemented, determinism test-asserted                              |
| Registry hot reload | Implemented (pinned snapshot per event)                             |

**Open items:** the tracking Prisma migration has not yet been applied to a real database; the token
bucket is per-process; `apps/*` is not yet dependency-cruised (`FF-ARCH-RUNTIME`).
