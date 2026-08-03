# ADR-0032 — Universal Event & Tracking Platform (Platform Foundation)

- **Status:** Accepted
- **Date:** 2026-07-19
- **Phase:** P5 — Data & Event Platform (sequencing amended; see D-077)
- **Supersedes/relates:** implements the CONTRACT docs [09 — tracking and server-side tracking](../09-tracking-and-server-side-tracking.md),
  [16 — tracking specification](../16-tracking-specification.md), [17 — attribution specification](../17-attribution-specification.md).
  Extends ADR-0027 (Registry Engine), ADR-0004 (event envelope), ADR-0005 (consumer idempotency),
  ADR-0006 (PII-minimized events), ADR-0002/0003 (ports/tx). Relates to ADR-0023 (security), ADR-0008 (tenancy).
  Distinct from the reserved ADR-0038 (Data Platform & CDC), which covers warehouse/CDC, not capture/forwarding.

## Context

Docs 09/16/17 have been CONTRACT since 2026-06-28 but were never implemented: `@platform/tracking` contained
77 lines of types and nothing else. Meanwhile every analytics, attribution, marketing and conversion signal the
platform will ever need — and every future domain that reasons over behaviour (AI, CDP, Growth, Revenue
Intelligence, Automation, Merchant Success) — depends on a capture substrate that does not exist.

A repository-wide search for vendor identifiers (`fbclid`, `gclid`, `ttclid`, `msclkid`, `gtag`,
`graph.facebook`, `pixel_id`) returns **zero matches in `.ts` sources**. No module bypasses a tracking layer
today, because there is no tracking layer. This is the one moment where "the Event Platform is the only
component permitted to emit tracking events" can be established as an invariant rather than retrofitted
against existing violations.

Two structural questions had to be settled before code:

1. **Is this a bounded context or platform foundation?** It stores immutable events and destination
   configuration, which looks like context-owned data. But it serves *every* domain and must not depend on
   any of them — Billing, Operations and Commerce all consume it, and none may be consumed by it.
2. **What is the shared key between the browser pixel and the server-side forward?** Doc 16 §3–4 specifies a
   unique-per-occurrence `event_id` plus a deterministic shared `dedup_id`; a competing proposal collapsed
   both into one shared `event_id`.

## Decision

1. **Platform Foundation, not a bounded context.** The Universal Event & Tracking Platform lives entirely
   under `@platform/tracking`. It sits in the platform layer beneath every context: imports flow downward
   only, and it **imports no bounded context, ever**. Every external collaborator (consent, customer
   identity, storage, transport) is an outbound **port**, bound to a concrete adapter at the composition
   root. Consequently it has **no dependency on Billing, Operations, or any Commerce domain**, and is
   reusable by every current and future app.

2. **Compute is stateless; state lives behind ports.** Consistent with the Architecture Freeze (engines =
   stateless compute, no engine stores business state), the pipeline stages, validators, normalizers,
   attribution models and destination mappers are pure functions over an envelope. Persistence
   (`EventStore`, `EventDefinitionStore`, `DestinationConfigStore`, `IdentityGraphStore`) is expressed as
   ports; the clickstream lands in ClickHouse and delivery rides the existing outbox.

3. **`event_id` and `dedup_id` are distinct (doc 16 upheld).** `event_id` is a UUIDv7, unique per
   occurrence, and is the **ingest idempotency key**. `dedup_id` is deterministic —
   `hash(event_name + natural_key + bucket)` — shared by the browser and server emitters of the same logical
   occurrence, and is what each destination mapper supplies as that vendor's dedupe field (Meta `event_id`,
   TikTok `event_id`, GA4 dedupe). Collapsing them would make a replayed browser event indistinguishable
   from the authoritative server event at ingest. Platforms still receive exactly one shared identifier, so
   cross-emitter deduplication is satisfied in substance.

4. **Consent is mandatory and fail-closed.** A consent snapshot travels on every envelope. The destination
   router refuses to forward to any marketing destination without `ad_storage` + `ad_user_data`
   (Consent Mode v2, doc 16 §5). Consent is **not** re-implemented: `services/identity` owns
   `ConsentRecord`/`ConsentScope` and emits `consent-changed`; the platform reads it through a
   `ConsentPort`. Absent or unreadable consent denies the forward.

5. **The pipeline is a fixed, ordered chain.** `build → enrich context → resolve identity → resolve
   attribution → validate → normalize → store → enqueue → route → deliver (browser | server) →
   settle (success | retry | DLQ)`. Stages are individually pure and independently testable. An event that
   fails validation is dead-lettered with its reason and **never delivered**.

6. **Destinations are configuration plus a thin adapter.** Field mapping, transformations, hashing rules,
   enable/disable, retry policy, rate limits and versioning are **data**, held in the Registry Engine
   (ADR-0027) and evaluated by the Mapping/Validation kernels — adding or re-mapping a destination requires
   no code change. Vendor **transport, authentication and error semantics** require an adapter implementing
   a single `DestinationAdapter` port; a generic HTTP/JSON adapter covers CAPI-shaped vendors with no new
   code. We explicitly do **not** claim literal zero-code onboarding for arbitrary future vendors, which
   would be a placeholder promise (Constitution Rule 12).

7. **Queueing, retry and DLQ are reused, not rebuilt.** `@platform/messaging` already provides outbox,
   `RetryPolicy`, `DeadLetterStore` and `ProcessedEventStore`. The tracking platform composes them. No
   second retry engine, no second DLQ.

8. **Monitoring metrics belong to Analytics.** Latency, queue depth, success/failure/retry rates,
   deduplication ratio and destination health are published as read models consumed by the
   `services/analytics` semantic layer (D-064). The Event Engine dashboard renders them; it does not define
   a competing metric stack.

9. **Events are immutable once stored.** `EventRecord` is append-only. "Delete" and "archive" in the admin
   surface are lifecycle state on the *definition* and retention/erasure operations on the record — never
   in-place mutation of a captured event. Erasure is honoured via cryptographic erase + downstream purge
   (doc 09 §5).

10. **The single-emitter rule is enforced structurally.** Only `@platform/tracking` may reference a vendor
    tracking endpoint or SDK. This is enforced by a dependency-cruiser rule plus a check in
    `scripts/governance/run.mjs` (both already exist — extended, not rebuilt), so a bypass fails CI rather
    than relying on review.

## Consequences

- Every future domain gets one governed, replayable, consented capture substrate, and the "no direct SDK
  calls anywhere else" invariant is machine-checked from day one rather than asserted in prose.
- Docs 09/16/17 stop being aspirational contracts and become executable ones; doc 16's envelope is the
  single schema validated at SDK **and** re-validated at ingest.
- Deferring the phase: P3 (Billing) and P4 (Operations) are sequenced after P5. Both consume tracking; neither
  is consumed by it, so the dependency spine is not violated. Recorded in D-077 and the roadmap.
- Cost: the platform layer now owns real persisted state (events, definitions, destination config, identity
  edges). Tenant scoping and retention are obligations, not conveniences.
- The identity graph (visitor ↔ client ↔ device ↔ email_hash ↔ phone_hash ↔ customer ↔ household, doc 17
  §2/§4) lands here as *tracking* identity stitching. When P7 introduces CDP/Audience, it consumes this graph
  and owns the marketing **profile** on top — this ADR does not grant P7's ownership to the platform layer.
- Not covered here and still open: warehouse/CDC (reserved ADR-0038), streaming subscriptions/webhooks
  (P9), and audience/segment ownership (P7).
