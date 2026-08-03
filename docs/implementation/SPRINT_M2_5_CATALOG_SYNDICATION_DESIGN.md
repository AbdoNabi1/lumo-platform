# Sprint M2.5 — Catalog Syndication Layer — Architecture & Technical Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Detailed model behind
> **[ADR-0015](../architecture/adr/0015-catalog-syndication-feed-engine.md)** / **D-053**.
>
> **Grounding (re-read for M2.5):** arch 03 (bounded contexts — "Feed engine"), arch 10 Part B (feed
> engine), arch 18 (product-feed spec), growth/03 (integrations hub), arch 11 (integration & plugins).
> **Decisive finding:** catalog syndication is the **existing arch-03 "Feed engine" context**, fully
> specified by docs 10B + 18. So **no new/duplicate bounded context is created** — "Catalog
> Syndication" is the product name for the Feed engine context, stood up as `@platform/feed-engine`
> (schema `feed`). This honors the sprint's intent (a context **separate from Catalog**, never
> mutating it, never duplicating Product) using the context that already exists for exactly this.
>
> **Guardrails:** additive only; Catalog untouched (read-only projections via CDC read models, arch
> 03 §2.3); no cross-context imports (ADR-0001/D-002); tenant-aware + PII-free outbox events
> (ADR-0003/0004/0006); tenancy columns + version (ADR-0008); AdminGuard permissions (ADR-0007/0009);
> RouteDefinitions (D-047); runtime composition (D-050); snapshot+diff + pluggable-adapter model
> preserved (docs 10B/18 "Requires ADR to change"). **Out of scope (named, not built):** UI, channel
> API adapters, OAuth, HTTP clients, external SDKs, infrastructure, the CDC read models themselves
> (G-8), Temporal scheduling wiring, object-storage wiring.

---

## 1. Context placement & boundaries

| Responsibility                                                                                                                      | Owner                                                                  | Note                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| Feed generation, channel mapping, export rules, field/availability/pricing/image transformation, scheduling **policy**, sync status | **Feed engine** (`@platform/feed-engine`, schema `feed`) — this sprint | arch 03 + docs 10B/18                                           |
| Product / variant / category / attribute truth                                                                                      | **Catalog**                                                            | Read-only projection source; never mutated                      |
| Availability                                                                                                                        | **Inventory**                                                          | Read model projection                                           |
| Price / sale price / tax                                                                                                            | **Pricing**                                                            | Read model projection                                           |
| Images / video / 360                                                                                                                | **Media**                                                              | Read model projection (CDN URLs)                                |
| Channel **connection**: OAuth2, Vault secrets, token refresh, webhook ingestion, HTTP push                                          | **Integrations Hub** (arch 11, growth/03 §3.3)                         | **Deferred / out of scope**; referenced by bare `connectionRef` |
| Recommendations                                                                                                                     | **Recommendations**                                                    | Not involved                                                    |

**Hard rule (arch 03 §2):** the Feed engine reads other contexts **only via projection ports fed by
CDC read models** — it imports no Catalog/Media/Pricing/Inventory package and writes none of them.
Catalog stays the single source of truth; a feed is a _derived, transformed representation_.

```mermaid
flowchart LR
  subgraph Sources[CDC read models — G-8, deferred wiring]
    CATP[(Catalog projection)]
    INVP[(Inventory projection)]
    PRCP[(Pricing projection)]
    MEDP[(Media projection)]
  end
  CATP & INVP & PRCP & MEDP --> PORTS[Projection ports]
  PORTS --> PIPE[Transformation pipeline]
  PIPE --> SNAP[(CatalogFeed snapshot + ProductExport hashes)]
  SNAP --> PKG[Export package -> object storage]
  SNAP -. diff .-> SYNC[[ChannelSyncPort — Integrations Hub adapter, deferred]]
  SYNC -.-> CH[GMC / Meta / TikTok / Snap / Pinterest]
  SNAP --> OUTBOX[(feed.* events -> outbox)]
```

## 2. Domain model

Aggregate roots carry `tenantId` + `version` (ADR-0008 optimistic locking). VOs return `Result` on
`create`, rehydrate via `from`/`reconstitute` (G-12). Invariants throw `BusinessRuleError`. All
cross-context references are bare ids (ADR-0001). **No implementation — this is the model.**

### 2.1 Aggregate `CatalogChannel` — one external destination's feed configuration

| Field                                 | Type (VO)          | Notes                                                                                                         |
| ------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `id`                                  | `ChannelId`        |                                                                                                               |
| `tenantId`                            | string             | ADR-0008                                                                                                      |
| `channelType`                         | `ChannelType`      | meta / google / tiktok / snapchat / pinterest / custom_xml / custom_csv / custom_api (immutable after create) |
| `status`                              | `ChannelStatus`    | draft / enabled / disabled / error — **configuration state, not OAuth**                                       |
| `mappingProfileId`                    | `MappingProfileId` | the field-mapping profile (§4)                                                                                |
| `schedule`                            | `Schedule`         | manual / hourly / daily / weekly (realtime future)                                                            |
| `settings`                            | `ChannelSettings`  | format, country, language, currency, taxMode, include/exclude rules                                           |
| `connectionRef?`                      | bare id            | → Integrations-Hub connector (deferred; real credentials/OAuth)                                               |
| `createdAt` / `updatedAt` / `version` |                    |                                                                                                               |

- **Invariants:** `channelType` immutable; `settings` valid for `channelType` (format allowed by
  channel, §9); a channel may not be `enabled` without a `mappingProfileId`; disabling is always
  allowed (kill switch).
- **Events:** `feed.channel.connected` (configured/enabled), `feed.channel.disconnected` (disabled).

### 2.2 Aggregate `CatalogFeed` — one generated feed snapshot (doc 18 §13)

| Field         | Type (VO)            | Notes                                                         |
| ------------- | -------------------- | ------------------------------------------------------------- |
| `id`          | `FeedId`             |                                                               |
| `channelId`   | `ChannelId`          | ref                                                           |
| `version`     | `FeedVersion`        | monotonic per channel                                         |
| `format`      | `ExportFormat`       | json / xml / csv / tsv                                        |
| `status`      | `SyncStatus`         | pending → running → completed / failed / retrying / cancelled |
| `generatedAt` | Date                 |                                                               |
| `recordCount` | int                  | items in the snapshot                                         |
| `packageKey?` | `StorageKey`         | object-storage ref to the export package (bare)               |
| `checksum?`   | `Checksum`           | package integrity                                             |
| `diagnostics` | `DiagnosticsSummary` | item error/warning counts by code (doc 18 §12)                |

- **Invariants:** immutable once `completed` (snapshot); status transitions follow the state machine
  (§12); `recordCount`/`packageKey` set only on `completed`.
- **Events:** `feed.feed.generated` (completed), `feed.feed.failed`.

### 2.3 Aggregate `ProductExport` — per-product change-detection record (doc 18 §13)

| Field             | Type (VO)         | Notes                                               |
| ----------------- | ----------------- | --------------------------------------------------- |
| `id`              | `ProductExportId` |                                                     |
| `productRef`      | bare id           | Catalog product/variant id — **not a Product copy** |
| `channelId`       | `ChannelId`       | ref                                                 |
| `exportedVersion` | `FeedVersion`     | the snapshot it last shipped in                     |
| `exportHash`      | `ProductHash`     | hash of the canonical projection at last export     |
| `exportStatus`    | `ExportStatus`    | pending / exported / skipped / failed               |
| `lastExportedAt`  | Date              |                                                     |
| `diagnostics?`    | `ItemDiagnostics` | per-item issues (blocks only this item, doc 18 §12) |

- **Purpose:** the diff unit — if `hash(currentProjection) ≠ exportHash`, the item is in the delta set
  to (re)export. Enables incremental sync without duplicating Product data.
- **Invariants:** `(tenantId, channelId, productRef)` unique; a `failed` export retains the prior
  successful `exportHash` (no silent overwrite).
- **Events:** `feed.export.completed`, `feed.export.failed`.

### 2.4 Value objects

`ChannelId`, `FeedId`, `ProductExportId`, `MappingProfileId` (ids) · `ChannelType` · `ChannelStatus` ·
`SyncStatus` · `ExportStatus` · `ExportFormat` · `Schedule` (`ScheduleKind` + cron/interval) ·
`ChannelSettings` (country, language, `Currency`, `TaxMode` inclusive|exclusive, include/exclude
rules) · `Availability` (available | out_of_stock | preorder | backorder) · `Condition` (new | refurbished
| used) · `ProductHash` (content hash) · `FeedVersion` (monotonic int) · `StorageKey` · `Checksum` ·
`DiagnosticsSummary` / `ItemDiagnostics`. Money reuses `@platform/domain` `Money` in the pricing
projection DTO (price originates in Pricing, projected read-only).

### 2.5 Domain services (pure — no IO, no clock)

- **`FieldMappingEngine`** — applies a `MappingProfile` (ordered `MappingRule`s) to a
  `CanonicalProduct` → `ChannelRecord` (§4).
- **`TransformationPipeline`** — orchestrates the stages (§5): validate → normalize → map → build.
- **`FeedSerializer`** — per-`ExportFormat` rendering of `ChannelRecord[]` → `ExportPackage` bytes
  (§9): JSON, XML (RSS 2.0 / ATOM), CSV, TSV.
- **`AvailabilityMapper`** / **`PricingMapper`** / **`ImageMapper`** / **`VariantMapper`** — pure
  projection→channel-field transforms (§7–§10, §6.2).
- **`DiffCalculator`** — compares current `ProductHash`es to `ProductExport` records → delta set.
- **`FeedValidator`** — required-field / enum / GTIN-checksum / image-rule / category-mapped checks
  (doc 18 §12); item-level failures isolate the item, feed-level failures block the run.

## 3. Ports & contracts

**Inbound projection ports (read-only; the arch-03 §2.3 seam — Catalog stays source of truth):**

- `CatalogProjectionPort.getProducts(tenantId, selection): CanonicalProduct[]`
- `InventoryProjectionPort.getAvailability(tenantId, refs): AvailabilityProjection[]`
- `PricingProjectionPort.getPrices(tenantId, refs, country): PriceProjection[]`
- `MediaProjectionPort.getMedia(tenantId, refs): MediaProjection[]`

> These are **contracts only**; their implementations read the CDC read models (G-8), which are
> **not built yet** — the named dependency. `CanonicalProduct` is the Feed engine's own normalized
> DTO (parent + variants + attributes + refs), assembled from the four projections — never an import
> of the Catalog `Product` aggregate.

**Outbound ports:**

- `ExportPackageStore.put(key, bytes): StorageKey` / `get(key): bytes` — object storage (arch 03 Feed
  engine store); wiring deferred.
- `ChannelSyncPort.push(channel, diff): SyncResult` — **Integrations-Hub adapter, deferred/out of
  scope** (OAuth/HTTP live there).
- `FeedScheduler.schedule(channel)` — schedule policy → trigger; **Temporal wiring deferred**.

**Repository ports:**

- `CatalogChannelRepository` — `save(channel, tx?)`, `findById`, `findByTenant`.
- `CatalogFeedRepository` — `save(feed, tx?)`, `findById`, `findByChannel`, `latestCompleted(channelId)`.
- `ProductExportRepository` — `save(export, tx?)`, `find(channelId, productRef)`, `findStale(channelId)`.

All repos follow the platform contract: optional `tx` scopes to the caller's transaction (ADR-0003);
same-transaction outbox write; `WHERE id + tenant_id + version` → `ConcurrencyError`.

## 4. Field mapping engine

A `MappingProfile` (per channel, config — **not code**, doc 18 §5/6) is an ordered list of
`MappingRule`s over the `CanonicalProduct`, producing a `ChannelRecord`:

| Rule kind  | Behavior                                                                                            |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `rename`   | canonical field → channel field name (`name → title`)                                               |
| `remove`   | drop a field for this channel                                                                       |
| `computed` | derive a value (e.g. `sale_price_effective_date` from promo window; `custom_label_0` = margin tier) |
| `default`  | value when the source is missing (`condition = new`)                                                |
| `format`   | currency/locale/number/date formatting, unit normalization, truncation to channel limits            |

Profiles are seeded per channel (Google/Meta/TikTok/Snap/Pinterest) and versioned with the channel
(replayable, doc 18 §6). Unmapped required fields raise an item diagnostic (block that item only).

## 5. Transformation pipeline

`CanonicalProduct` → **Validate** (`FeedValidator`) → **Normalize** (units, locale, HTML-strip,
canonical enums) → **Channel mapping** (`FieldMappingEngine` + profile) → **Feed builder**
(`ChannelRecord[]`, variant grouping §6) → **Export package** (`FeedSerializer` → bytes → `ExportPackageStore`).
Each stage is pure and independently testable; item-level failures isolate the item (recorded on
`ProductExport.diagnostics`), feed-level failures fail the `CatalogFeed` (`feed.feed.failed`).

## 6. Product mapping

### 6.1 Canonical → channel field map (baseline; per-channel profile overrides)

| Canonical                | Google (baseline)                          | Meta                                  | TikTok                           |
| ------------------------ | ------------------------------------------ | ------------------------------------- | -------------------------------- |
| variant id / parent id   | `id` / `item_group_id`                     | `id` / `item_group_id`                | `sku_id` / `spu_id`              |
| title                    | `title`                                    | `title`                               | `title`                          |
| description              | `description`                              | `description`                         | `description`                    |
| brand                    | `brand`                                    | `brand`                               | `brand`                          |
| gtin / mpn               | `gtin` / `mpn`                             | `gtin` / `mpn`                        | `gtin` / `mpn`                   |
| availability             | `availability`                             | `availability`                        | `availability`                   |
| condition                | `condition`                                | `condition`                           | `condition`                      |
| price / sale price       | `price` / `sale_price`                     | `price` / `sale_price`                | `price` / `sale_price`           |
| currency                 | (in price)                                 | `currency`                            | `currency`                       |
| product URL / mobile URL | `link` / `mobile_link`                     | `url`                                 | `landing_url`                    |
| main / additional images | `image_link` / `additional_image_link`     | `image_url` / `additional_image_urls` | `image_url` / `additional_image` |
| color / size / material  | `color` / `size` / `material`              | `color` / `size` / `material`         | `color` / `size` / `material`    |
| gender / age group       | `gender` / `age_group`                     | `gender` / `age_group`                | `gender` / `age_group`           |
| shipping weight          | `shipping_weight`                          | `shipping_weight`                     | `shipping_weight`                |
| custom labels 0..4       | `custom_label_0..4`                        | —                                     | —                                |
| taxonomy                 | `google_product_category` + `product_type` | `fb_product_category`                 | `category`                       |

Educational-toy attributes (age band months, learning outcomes, safety certs) map to `age_group` +
`custom_label_*` (doc 18 §5-7).

### 6.2 Variant handling (doc 18 §4)

`Parent product → variants → (color, size, …) → SKU`. Each **sellable variant** is one feed item with
`id` = variant SKU and `item_group_id` = parent product id; shared fields inherited from the parent,
variant-specific fields (color/size/material) per item. `VariantMapper` expands the parent projection
into per-variant `ChannelRecord`s.

## 7. Media mapping

`ImageMapper` (from `MediaProjection`, CDN URLs — Media owns the asset): main image → `image_link`;
gallery → `additional_image_link[]`; videos → channel video field where supported (else omitted);
360° images → treated as additional images / omitted per channel capability. Channel image rules
(min dimensions, no promo overlay for Google) validated; a missing/invalid primary image blocks that
item (diagnostic).

## 8. Inventory mapping

`AvailabilityMapper` (from `InventoryProjection`): stock/reservation state → `Availability` enum
(`available | out_of_stock | preorder | backorder`), then rendered to each channel's vocabulary via
the profile. Availability deltas are the highest-priority diff (doc 18 §8). No Inventory mutation.

## 9. Pricing mapping

`PricingMapper` (from `PriceProjection`): base price → `price`; active promotion → `sale_price` +
computed `sale_price_effective_date`; `Currency` per channel country; `TaxMode` (inclusive/exclusive)
rendered per channel/locale requirement. Price never originates here — projected read-only from
Pricing.

### Export formats

`FeedSerializer` renders `ChannelRecord[]` to **JSON**, **XML** (RSS 2.0 / ATOM per channel), **CSV**,
**TSV**; large feeds are chunked/paginated per channel limits (doc 18 §4). The bytes are the
`ExportPackage`, stored via `ExportPackageStore`.

## 10. Scheduling

`Schedule` VO: `manual | hourly | daily | weekly` (`realtime` reserved/future). `FeedScheduler` port
turns the policy into triggers — **Temporal cron wiring deferred** (doc 18 §13). Event-driven **delta**
(on `catalog.product.updated` / inventory / pricing events) is the near-real-time path; full rebuild
is the scheduled path. Only the policy + port are designed here.

## 11. Synchronization status

`SyncStatus` state machine on `CatalogFeed`:
`pending → running → completed | failed | cancelled`, with `failed → retrying → running` (bounded
retry, doc 18 §13). `ExportStatus` on `ProductExport`: `pending → exported | skipped | failed`.
Terminal `completed`/`cancelled` are immutable.

## 12. Events (corrected ownership: `feed.*`, not `catalog.*`)

3-segment `<context>.<aggregate>.<event>`, tenant-aware (ADR-0004), **PII-free** (ids, counts, hashes,
status only — never customer data; product titles are catalog content, excluded from event payloads),
outbox-driven (ADR-0003). **Reserved here; added to doc 20 §1.1 only when the translator is
implemented** (not this sprint).

| Requested                      | Designed (corrected)            | Trigger                                                        |
| ------------------------------ | ------------------------------- | -------------------------------------------------------------- |
| `catalog.channel.connected`    | **`feed.channel.connected`**    | channel configured/enabled                                     |
| `catalog.channel.disconnected` | **`feed.channel.disconnected`** | channel disabled                                               |
| `catalog.feed.generated`       | **`feed.feed.generated`**       | snapshot completed (`snapshot` offered as alt aggregate token) |
| `catalog.feed.failed`          | **`feed.feed.failed`**          | generation failed                                              |
| `catalog.export.completed`     | **`feed.export.completed`**     | product export succeeded                                       |
| `catalog.export.failed`        | **`feed.export.failed`**        | product export failed                                          |

> **Why not `catalog.*`:** the Catalog context owns `catalog.*` published language; feed events belong
> to the Feed engine (arch 22 §2, ADR-0004). Using `catalog.*` would mis-attribute ownership.
> Every channel/feed config change also emits `audit.entry.recorded` (WORM) via the AdminGuard path.

## 13. Use cases (application, commands)

`CreateChannel`, `UpdateChannel`, `DeleteChannel` (soft-delete/disable), `ConnectChannel` /
`DisconnectChannel` (enable/disable — the Integrations-Hub link is deferred), `GenerateFeed`
(runs the pipeline → writes `CatalogFeed` snapshot + updates `ProductExport` hashes + emits events,
all in one transaction with the outbox), `RetryFeed`, `CancelFeed`. Reads (`Download Feed`,
`Feed History`) are thin queries over `CatalogFeedRepository` + `ExportPackageStore` (§15).

## 14. Admin APIs (design only — commands + minimal reads)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` permissions (ADR-0007/0009). **No UI**
(net-new operator surface → approval, growth/03 §5). Permissions split `feeds:manage` (channel CRUD),
`feeds:generate`, `feeds:read`.

| Admin action   | Method / path (v1)              | Permission       |
| -------------- | ------------------------------- | ---------------- |
| Create Channel | `POST /feed-channels`           | `feeds:manage`   |
| Update Channel | `PATCH /feed-channels/:id`      | `feeds:manage`   |
| Delete Channel | `DELETE /feed-channels/:id`     | `feeds:manage`   |
| Generate Feed  | `POST /feed-channels/:id/feeds` | `feeds:generate` |
| Retry Feed     | `POST /feeds/:id/retry`         | `feeds:generate` |
| Download Feed  | `GET /feeds/:id/package`        | `feeds:read`     |
| Feed History   | `GET /feed-channels/:id/feeds`  | `feeds:read`     |

## 15. Folder structure & package boundaries

```
packages/feed-engine/                     @platform/feed-engine  (context: Feed engine / Catalog Syndication)
  src/
    domain/
      catalog-channel.ts  catalog-feed.ts  product-export.ts
      value-objects/       channel-type, channel-status, sync-status, export-status,
                           export-format, schedule, channel-settings, availability, condition,
                           mapping-profile, mapping-rule, product-hash, feed-version, storage-key
      services/            field-mapping-engine, transformation-pipeline, feed-serializer,
                           availability-mapper, pricing-mapper, image-mapper, variant-mapper,
                           diff-calculator, feed-validator
      events/              feed-channel-connected, feed-channel-disconnected,
                           feed-generated, feed-failed, export-completed, export-failed
      ports/               catalog-projection.port, inventory-projection.port,
                           pricing-projection.port, media-projection.port,
                           export-package-store.port, channel-sync.port (deferred),
                           feed-scheduler.port (deferred)
      catalog-channel-repository.ts  catalog-feed-repository.ts  product-export-repository.ts
    application/           create-channel, update-channel, delete-channel,
                           connect-channel, disconnect-channel,
                           generate-feed, retry-feed, cancel-feed  (use cases)
    infrastructure/        in-memory repos, feed-event-translator, serializer impls   (design; built later)
    interfaces/            channel.controller, feed.controller                        (design; built later)
    composition.ts  index.ts
```

**Dependencies (allowed):** `@platform/domain` (Money, ids, AggregateRoot), `@platform/contracts`
(Clock/IdGenerator + the projection/store/scheduler ports may live here if shared), `@platform/messaging`
(outbox), `@platform/repository`, `@platform/types`, `@platform/utils`.
**Forbidden (lint/arch-enforced, ADR-0001):** importing `@platform/catalog`, `@platform/media`,
`@platform/pricing`, `@platform/inventory`, or any other context — all cross-context data arrives via
the projection ports (read models). No app imports; transport lives in `apps/admin` + `apps/runtime`.

## 16. Future extension points

- **New channels** (Amazon, Noon, Shopify, Woo, Magento, BigCommerce) = a new `ChannelType` value + a
  seeded `MappingProfile` + (for push) an Integrations-Hub adapter behind `ChannelSyncPort` — **no core
  change** (doc 10B B3, doc 18 §2). Custom XML/CSV/API are already first-class channel types.
- **Realtime scheduling** = a new `ScheduleKind` + the event-driven delta path (already modeled).
- **Channel API sync + OAuth** = Integrations-Hub connector adapters (growth/03, arch 11) implementing
  `ChannelSyncPort` — a later sprint + its own ADR.
- **Taxonomy mapping** (Google/Meta/TikTok category tables) = versioned config/seed data (doc 18 §7).
- **Country×language feeds** = `ChannelSettings` already carries country/language; the granularity
  model (doc 18 §10) extends without a model change.
- **Diagnostics reconciliation** (channel disapprovals back onto `ProductExport.diagnostics`) = the
  inbound-webhook half, owned by the Integrations Hub, projected in later.

## 17. Risks & trade-offs

1. **Read-model dependency (G-8).** The projection ports need CDC read models that don't exist yet.
   _Mitigation:_ ports are contracts; the domain + pipeline are testable against fixture projections;
   data wiring is a named, deferred dependency — never faked.
2. **Real channel push needs the Integrations Hub** (OAuth/HTTP). _Mitigation:_ `ChannelSyncPort` is a
   port only; push + OAuth are explicitly out of scope.
3. **Event-ownership correction** (`catalog.*` → `feed.*`). _Mitigation:_ ADR-0015 pins it; prevents a
   published-language mis-attribution that would be expensive to unwind later.
4. **Feed size / channel limits** (chunking, item-level isolation). _Mitigation:_ pipeline isolates
   item failures; serializer chunks per channel limit (doc 18 §4).
5. **Taxonomy drift** (Google/Meta categories change). _Mitigation:_ versioned config; unmapped
   category blocks only affected items (doc 18 §7).
6. **No-Catalog-mutation guarantee.** _Mitigation:_ read-only projection ports; arch fitness rule
   forbids importing Catalog/Media/Pricing/Inventory from `@platform/feed-engine`.
7. **Infra reality:** object storage + Temporal + Prisma `feed` schema all need the Docker host
   (unavailable). Implementation milestones inherit those gates — reported honestly.

## 18. Implementation plan (milestones — for a later, approved sprint)

| #                | Milestone                                                                                                                                         | Depends on            | Notes                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------- |
| **M2.5a**        | **This design + ADR-0015 + D-053 + doc-22 row**                                                                                                   | —                     | **Governance gate. Approval required.** No code.           |
| **M2.5b**        | Feed engine **domain**: aggregates, VOs, services (mapping/pipeline/serializers/mappers/diff/validator), events, ports, repo ports                | approval              | Pure domain — offline-testable against fixture projections |
| **M2.5c**        | **Application** use cases (channel CRUD, generate/retry/cancel) + event translator                                                                | M2.5b                 | Offline-testable                                           |
| **M2.5d**        | **Persistence**: additive `feed` schema + migration + mappers + Prisma repos + `ExportPackageStore` (object storage)                              | M2.5c                 | Inherits Docker/Postgres/MinIO gate                        |
| **M2.5e**        | **Admin commands + composition** (RouteDefinitions + AdminGuard + `apps/admin` + `apps/runtime`)                                                  | M2.5d                 | No new UI (approval)                                       |
| **— deferred —** | Projection read models (G-8), channel-sync adapters + OAuth (Integrations Hub), Temporal scheduling, realtime, webhook diagnostics reconciliation | future sprints + ADRs | Named, not built                                           |

---

## STOP — awaiting approval

Design only. Deliverables produced: **ADR-0015** (proposed), **D-053** (ledger), **doc-22** context-map
row, and this design doc. **No aggregates, VOs, services, repositories, events, migrations, routes, or
infrastructure implemented.** On approval I will start at **M2.5b (Feed engine domain)** — pure domain,
offline-testable — additive-only, verifying gates per batch and reporting deferred/infra-blocked
dependencies (read models, Integrations Hub, object storage, Temporal) honestly.
