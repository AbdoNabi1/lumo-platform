# Sprint 2.1 — Tracking & Customer Data Platform (CDP) — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-058**.
>
> **No new bounded context.** The platform was **architected as a first-party CDP from the start** —
> every section of this sprint maps to an already-contracted context/spec. This design **consolidates**
> those pieces into one coherent CDP picture and fills tactical gaps **additively**:
> - **Tracking** (arch 03/09/16) — canonical event model, pipeline, validation, mapping, sessions,
>   server-side + offline ingestion, consent gating. *Primary owner.*
> - **Integrations Hub** (growth/03) — destination connectors (pixels/CAPI/ESP).
> - **Event Health Center** (growth/04) — health, debugger, replay/DLQ.
> - **Purchase Payload Manager** (growth/05) — canonical purchase → per-destination mapping profiles.
> - **Attribution** (arch 03/17) — attribution models + click IDs; **Analytics** (arch 03/10A) —
>   ClickHouse warehouse; **Customer 360** (platform/03) — identity resolution + CDP profile + audiences.
> - **Identity** — consent; **Catalog Intelligence** (ADR-0016) — §16 catalog sync health (already
>   designed); **Marketing** (arch 19) — segments.
>
> **Grounding:** arch 03/09/16/17/10/19/20, growth/03/04/05, platform/03, ADR-0016, Identity consent
> (Sprint 1.5). Nothing here contradicts those contracts — it assembles them.
>
> **Guardrails:** additive only; **CQRS read-model-first — owns no source data** (platform/03 §3,
> arch 03 §2.5); **PII hashed server-side, consent-gated, child-excluded, DSAR-ready** (growth/05 §6-7,
> platform/03 §13, ADR-0006, arch 14); tenant-aware events (ADR-0004/0008); Feature-Flags public API
> untouched (per-destination toggles via Experimentation); RouteDefinitions (D-047); no runtime/Docker/
> K8s/infra change.

---

## 1. Architecture

Collect once (canonical) → validate → map per destination → forward (client pixel + server CAPI) with
retry/DLQ → land in ClickHouse → assemble Attribution + Customer-360 + Analytics read models. One
canonical model; no platform-specific logic in the domain.

```mermaid
flowchart LR
  SRC[Browser / Server / Offline] --> CANON[CanonicalEvent - one universal model]
  CANON --> VAL{Validate + dedup + consent}
  VAL -- reject --> HC[(Event Health Center)]
  VAL -- ok --> MAP[MappingEngine per DestinationProfile]
  MAP --> Q[[Queue - retry / DLQ / replay]]
  Q --> ADPT[[DestinationAdapter ports - Integrations Hub]]
  ADPT --> DEST[GA4 / Meta / TikTok / Snap / Pinterest / MS / ESP / Webhook]
  Q --> HC
  CANON --> CH[(ClickHouse warehouse)]
  CH --> ATTR[Attribution] & C360[Customer 360 / CDP] & AN[Analytics] & AUD[Audiences]
  ADPT --> HC
```

## 2. Bounded-context placement (every section → existing owner)

| § | Feature | Owner |
|---|---|---|
| 1 | Canonical event model | **Tracking** (arch 16 taxonomy) |
| 2 | Event pipeline (validate→transform→map→queue→destination; RT/retry/replay/DLQ) | **Tracking** + messaging (ADR-0005) |
| 3 | Tracking Studio (admin) | surface over **Tracking + Integrations Hub + Event Health Center** |
| 4 | Destination Manager | **Integrations Hub** (growth/03 §3.1-3.2) |
| 5 | Mapping engine | **Tracking** / **Purchase Payload Manager** (growth/05) |
| 6 | Server-side tracking (CAPI) | **Tracking** (arch 09) + Integrations Hub |
| 7 | Event validation | **Tracking** (arch 16 schema) |
| 8 | Event replay (retry/DLQ/manual/scheduled) | **Event Health Center** (growth/04 §6) |
| 9 | Event Health Center | **growth/04** (exactly) |
| 10 | Debugger | **growth/04** (§6 per-event trace) |
| 11 | Session tracking | **Tracking** (arch 03 "sessions, identity edges") |
| 12 | Identity resolution | **Customer 360** (platform/03) + arch 17 stitching |
| 13 | Attribution | **Attribution** (arch 03/17) |
| 14 | Consent | **Identity** (ConsentRecord) + Tracking gate (arch 16 §5) |
| 15 | Purchase Payload Manager | **growth/05** (exactly) |
| 16 | Catalog sync health | **Catalog Intelligence** (ADR-0016) — already designed |
| 17 | Offline conversions | **Tracking** (offline ingestion) + Integrations Hub |
| 18 | Audience builder | **Marketing** segments (arch 19) + **Customer 360** |
| 19 | CDP (profile from events) | **Customer 360** (platform/03) |
| 20 | Analytics warehouse | **Analytics** (arch 10A, ClickHouse) |
| 21 | AI extensions | ports/future (proposes only) |
| 22 | Admin | Tracking Studio surfaces (net-new → UI approval) |

**Why no new context:** the Tracking/Attribution/Analytics/Customer-360 cluster + Integrations Hub +
Event Health Center + Purchase Payload Manager are all CONTRACT. Customer 360 (platform/03) is a
read-model-first intelligence context (same shape as Catalog Intelligence / ADR-0016) — sanctioned by
its own spec, so **no new ADR** (reuse per instruction).

## 3. Aggregates (additive, per owning context)

Read-model-first; roots carry `tenantId` (ADR-0008); refs are bare ids (ADR-0001).

| Aggregate / model | Context | Purpose |
|---|---|---|
| **CanonicalEvent** _(immutable, ingested once)_ | Tracking | the universal event (§1) — `type`, `payload`, `context`, `dedupId`, `consent`, `eventTime`, `actionSource` |
| **Session** | Tracking | §11 — `sessionId`, `visitorId`, landing/referrer/UTM/clickIds/geo/device |
| **DestinationProfile** _(versioned config)_ | Tracking / Integrations Hub | §4/§5 — per-destination mapping + consent gate + enablement |
| **MappingProfile** _(versioned)_ | Tracking / PurchasePayload | §5/§15 — canonical → destination fields + transforms + hashing |
| **DeliveryRecord** _(read model)_ | Event Health Center | §8/§9 — per-event×destination status (received/validated/mapped/sent/failed/retried/dropped) + latency |
| **CustomerProfile** _(event-sourced read model)_ | Customer 360 | §19 — timeline, sessions, purchases, engagement, lifetime metrics (CLV/RFM/churn) |
| **IdentityGraph** | Customer 360 | §12 — confidence-scored stitching (email/phone/customerId/social/anonymous), deterministic-first |
| **Audience** _(definition)_ | Marketing / Customer 360 | §18 — behavioral segment contracts |
| **AttributionJourney** _(read model)_ | Attribution | §13 — touchpoints + attributed conversions per model |
| **ConsentRecord** _(extend)_ | Identity | §14 — analytics/marketing/whatsapp/email/sms + GDPR/CCPA |

## 4. Value objects

`EventType` (page_view, search, category_view, product_view, variant_view, image_view, video_played,
wishlist, add_to_cart, remove_from_cart, begin_checkout, shipping_selected, payment_selected,
coupon_applied, purchase, refund, lead_captured, login, signup, whatsapp_click, phone_click,
recommendation_viewed, recommendation_clicked, upsell_accepted, upsell_rejected, **custom**) ·
`EventContext` (sessionId, visitorId, consent snapshot, action_source) · `ClickIds` (gclid, fbclid,
ttclid, msclkid, scclid, epik) · `DedupId` (shared client↔server, arch 16 §3) · `ConsentTier`
(analytics, marketing, whatsapp, email, sms; GDPR/CCPA regional) · `HashedIdentifier` (SHA-256
server-side) · `MappingRule` (rename/computed/default/format/hash — reuses the Feed-engine mapping
kinds) · `AttributionModel` (first_click, last_click, linear, position_based, time_decay,
data_driven-future) · `DeliveryStatus` (received, validated, mapped, sent, failed, retried, dropped) ·
`HealthScore` · `PurchasePayload` (canonical: items[], brand, category, variant, sku, qty, price,
discount, tax, shipping, coupon, payment_method, shipping_method, currency; margin/profit future —
growth/05 §3) · `LifetimeMetrics` (CLV, RFM, churn_risk).

## 5. Entities

`EventItem` (purchase line: item_id/group_id/name/brand/category/price/qty), `Touchpoint`
(attribution), `IdentityEdge` (stitch link + confidence), `TimelineEntry` (Customer 360),
`DestinationTestEvent` (growth/05 §8). Children of the above.

## 6. Repositories (ports)

`DestinationProfileRepository`, `MappingProfileRepository` (versioned, growth/05 §9),
`SessionRepository`, `DeliveryRecordQuery` (Event Health Center read), `CustomerProfileQuery`,
`IdentityGraphRepository`, `AudienceRepository`, `AttributionJourneyQuery`, `ConsentRepository`
(Identity). Raw events + timelines are **ClickHouse read stores** (query ports, not row repos). CQRS:
they consume events, own read models, write **no** source data (platform/03 §3).

## 7. Application services & ports

- **Pipeline (pure/contracts):** `EventValidator` (§7 — currency/ids/sku/qty/price/duplicate/missing/
  payload; block before send), `MappingEngine` (§5 — canonical→destination via profile), `ConsentGate`
  (§14 — arch 16 §5; ad-consent-denied → Consent Mode only), `DedupResolver` (arch 16 §3/4),
  `HashingService` (§6 — SHA-256 server-side, growth/05 §6).
- **Destination adapter ports (interfaces only — no OAuth/HTTP/SDK; Integration Hub realizes them):**
  `DestinationAdapter.forward(mappedEvent) → DeliveryResult` for GA4, Google Ads, GTM, Meta Pixel+CAPI,
  TikTok Pixel+Events API, Snap Pixel+CAPI, Pinterest, Microsoft Ads, LinkedIn, Reddit, X, Klaviyo,
  HubSpot, Mailchimp, Zapier, Webhook, + future.
- **Replay (§8):** `ReplayFailedEvents` / `RetryQueue` / `ScheduledReplay` (idempotent, dedup-safe —
  growth/04 §6; messaging DLQ, ADR-0005).
- **Commands (admin, Tracking Studio §3/§22):** manage destinations/mappings/consent, preview/download
  payload (growth/05 §8), test event, replay/retry, templates, enable/disable destination.
- **Offline (§17):** `IngestOfflineConversion` (CSV/API/POS/call-center/WhatsApp/manual → CanonicalEvent
  with `action_source=offline`) — reuses the same pipeline.
- **AI ports (§21, future):** `AiTrackingAdvisor` (suggest missing events/broken pixels/errors/
  duplicates/optimizations) — **proposes only, merchant approves, never auto-modifies tracking.**

## 8. Domain / integration events (config + ops) vs the tracking pipeline

**The canonical behavioral events ARE the tracking pipeline** (edge → ClickHouse), **not** the domain
outbox — modeling billions of `product_view`s as outbox rows would be wrong. Domain/ops events (outbox,
tenant-aware, PII-free):

| Event | Producer | Trigger |
|---|---|---|
| `tracking.destination.connected` / `.disconnected` | Tracking/Integrations Hub | destination enable/disable |
| `tracking.mapping_profile.published` / `.rolled_back` | Tracking | mapping/payload profile version (growth/05 §9) |
| `conversion.forwarded` (exists — doc 20/growth/04) | Tracking | per-destination forward result → Event Health Center |
| `tracking.forwarding.failed` | Tracking | forward failure → DLQ/alert |
| `identity.consent.changed` (exists) | Identity | consent update |
| `customer_360.profile.updated` | Customer 360 | profile recompute (audience/segment consumers) |

Behavioral + interaction events stay `snake_case` in the tracking pipeline (arch 16). Config mutations
also emit `audit.entry.recorded` (WORM); profile access is audited (platform/03 §8).

## 9. Read / write boundaries

- **Reads:** consumes **all** domain + tracking events (CQRS). Assembles read models (ClickHouse
  timeline/warehouse, serving store, feature store).
- **Writes:** only its own config (DestinationProfile/MappingProfile), DeliveryRecords, and read
  stores (profiles/timelines/attribution). **Owns no source data**; consent writes **delegate to
  Identity**; **never mutates** any source context (platform/03 §3, arch 03 §2.5). Raw PII never leaves
  the boundary un-hashed (growth/05 §6); child data excluded at projection (platform/03 §4).

## 10. Database additions (additive)

- **`tracking` schema (Postgres buffer + config):** `destinations`, `mapping_profiles` (+versions),
  `sessions`, `delivery_records` (or ClickHouse), consent snapshots (ref Identity).
- **ClickHouse:** raw `events` (wide, month-partitioned — arch 10A), Customer-360 timeline, Attribution
  journeys, Analytics materialized views (funnels/cohorts), CDP feature store.
- **Customer 360 serving store** (assembled profile) + feature store. **Identity (additive):** consent
  scopes. All tenant-scoped; **no cross-context FKs** (bare refs, D-002); raw events ~25mo retention
  (arch 10A §4); expand-only; DDL later, **not now**.

## 11. API surface

- **Ingestion (edge/server):** `POST /collect` (tenant-scoped, consent-checked, dedup) — the pipeline
  entry; rate-limited (D-047).
- **Admin (Tracking Studio, RouteDefinitions + AdminGuard, `tracking:manage`/`tracking:read`;
  step-up to publish + raw-PII, arch 07):** enable/disable destination, manage mappings/consent,
  replay/retry, preview/download payload, test event, health dashboard, debug events, templates (§22).
- **CDP read APIs (Customer 360):** read-only, **field-level scoped + audited** (platform/03 §7),
  DSAR (access/deletion/portability). Net-new surfaces → **UI approval** (growth/04/05, platform/03).

## 12. Risks

1. **Privacy / PII / consent** (the dominant risk). *Mitigation:* server-side SHA-256 hashing, consent
   gating (marketing tier; Consent Mode on denial), child-data exclusion, DSAR + cryptographic erasure,
   field-level perms + audited access (growth/05 §6-7, platform/03 §13, arch 14, ADR-0006).
2. **Identity mis-merge.** *Mitigation:* confidence-scored, deterministic-first stitching (arch 17).
3. **Duplicate events.** *Mitigation:* shared `dedup_id` client↔server (arch 16 §3/4).
4. **Destination fan-out reliability.** *Mitigation:* extended retry + DLQ + replay + Event Health
   Center reconciliation (growth/04, ADR-0005).
5. **First-party ownership.** *Mitigation:* ClickHouse is the system of record — **no Amplitude/Mixpanel
   as SoR** (arch 10A §4).
6. **Read-model / ClickHouse dependency (G-8).** *Mitigation:* domain + pipeline + mapping testable on
   fixtures; warehouse/CDP wiring deferred — never faked.
7. **Destination adapters need OAuth/HTTP.** *Mitigation:* ports only; Integration Hub owns execution.

## 13. ADR impact

**None new.** Every piece is contracted: arch 16/17/09/10 + growth/03/04/05 + platform/03 + ADR-0016
(catalog sync health) + Identity consent. Customer 360 is a read-model-first intelligence context
sanctioned by **platform/03** (same shape as Catalog Intelligence / ADR-0016) — so no new context/ADR
(reuse per instruction). Feature-Flags API untouched (per-destination toggles via Experimentation). If
the team wants a formal ADR mirroring ADR-0016 to pin the Tracking/CDP tactical model, it can be added,
but platform/03 + arch 16 already govern.

## 14. Decision-log updates

**New D-058** (recorded): the Tracking & CDP is realized by the existing **Tracking + Attribution +
Analytics + Customer-360** cluster (+ Integrations Hub, Event Health Center, Purchase Payload Manager,
Catalog Intelligence, Identity consent) — **no new context**; one **CanonicalEvent** model, **CQRS
read-model-first (owns no source data)**, PII hashed/consent-gated/child-excluded/DSAR-ready; behavioral
events flow the **tracking pipeline** (not the domain outbox); config/ops events are `tracking.*`;
destination adapters + ML + AI = **ports/future**; ClickHouse is the first-party system of record.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-058 (done). Then: **M1** Tracking domain (`CanonicalEvent`, `Session`,
`DestinationProfile`/`MappingProfile`, `EventValidator`/`MappingEngine`/`ConsentGate`/`DedupResolver`/
`HashingService`, destination ports, `DeliveryRecord`, config events) — pure/offline-testable; **M2**
pipeline + Event Health Center + replay/DLQ + Purchase Payload Manager + offline ingestion; **M3**
Attribution + Analytics warehouse (ClickHouse — **deferred**); **M4** Customer 360 CDP (identity graph,
profile timeline, audiences, feature store — ClickHouse/ML, **deferred**); **M5** admin (Tracking
Studio) + consent management; **deferred** — destination adapters + OAuth (Integration Hub), ML scores,
AI tracking advisor.

## 16. Future extensions

Data-driven attribution, real-time next-best-action, household-graph, consent-aware personalization API
(platform/03 §22); AI tracking advisor (proposes only); new destinations via new adapter + mapping
profile (no core change); server-side GTM; warehouse reverse-ETL to ad platforms (arch 10A).

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-058** (ledger); **no new ADR/context** (the CDP
is the existing Tracking/Attribution/Analytics/Customer-360 cluster, all contracted). **No code, no
migrations, no infrastructure.** On approval I will start at **M1 (Tracking domain)** — pure,
offline-testable, additive-only — reporting the ClickHouse/read-model (G-8), Integration-Hub adapter,
and ML/AI dependencies honestly. Privacy (consent, hashing, child exclusion, DSAR) is designed in from
the first batch, never bolted on.
