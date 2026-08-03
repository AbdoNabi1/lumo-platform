# Sprint 1.6 — Catalog Distribution & Feed Engine — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.**
>
> **This is the same bounded context as Sprint M2.5** — the arch-03 **Feed engine** (a.k.a. Catalog
> Syndication), governed by **[ADR-0015](../architecture/adr/0015-catalog-syndication-feed-engine.md)**
> (amended for this sprint) and **D-053**. This document is the Sprint-1.6 view in the requested
> 15-part structure; it **enriches** the M2.5 model
> ([SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md](SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md)) with the
> canonical-model + adapter framing, feed definition / catalog filters, transformation rule engine,
> feed health, versioning/rollback, multi-market, and per-channel publish state. It cross-references
> M2.5 for the exhaustive field-mapping tables, serializers, folder structure, and package boundaries
> (unchanged).
>
> **Grounding (read for 1.6):** arch 03 (Feed engine context), arch 10B + arch 18 (feed engine/spec),
> growth/03 (integrations hub), platform/04 (search & recommendation), arch 22 (context map), arch 21
> + arch 25 (theme/experimentation), arch 16 (tracking); ADR-0001/0003/0008/0011/0014. **No contract
> is contradicted.**
>
> **Guardrails honored:** additive only; Catalog/Media/Pricing/Inventory read **only via CDC read-model
> projection ports** (arch 03 §2.3) — never imported, never mutated, Product never duplicated
> (ADR-0001); tenant-aware + PII-free outbox events (ADR-0003/0004/0006); tenancy + version columns
> (ADR-0008); Feature-Flags public API untouched; RouteDefinitions (D-047); no runtime/Docker/K8s/
> infra change. Metafields (ADR-0011) may be **read** as source fields, never created here.

---

## 1. Architecture

The Feed engine turns the canonical catalog (a CDC-fed read model) into per-channel export packages
via a pure transformation pipeline; publishing to real channel APIs is a deferred Integrations-Hub
concern.

```mermaid
flowchart LR
  subgraph RM[CDC read models — G-8, deferred wiring]
    C[(Catalog)]; I[(Inventory)]; P[(Pricing)]; M[(Media)]
  end
  C & I & P & M --> PROJ[Projection ports]
  EVT[[catalog/inventory/pricing events]] -. delta trigger .-> PIPE
  PROJ --> CANON[Canonical Feed Model\nCanonicalProduct / CanonicalFeedItem]
  CANON --> RULES[Transformation Rule Engine]
  RULES --> VAL[Feed Validation]
  VAL --> ADAPT[Channel Adapter\nMappingProfile + Serializer]
  ADAPT --> PKG[(CatalogFeed snapshot + Export package)]
  PKG -. diff .-> SYNC[[ChannelSyncPort — Integrations Hub adapter, deferred]]
  SYNC -.-> CH[Meta / Google / TikTok / Snap / Pinterest / Microsoft]
  PKG --> HEALTH[Feed Health read model]
  PKG --> OUTBOX[(feed.* events)]
```

**Pipeline (Feed §3):** `catalog event → canonical feed → rule engine → validation → channel adapter
→ export package`. Each stage is pure and independently testable; item failures isolate the item,
feed failures fail the run (doc 18 §12).

## 2. Bounded-context placement

**No new context.** This is the arch-03 **Feed engine** context (`@platform/feed-engine`, schema
`feed`), per ADR-0015. It is strictly **downstream and read-only** of Catalog/Inventory/Pricing/Media,
and delegates channel OAuth/HTTP push to the **Integrations Hub** (growth/03 §3.3, arch 11). See
context-map row added in doc 22.

## 3. Aggregates

Roots carry `tenantId` + `version` (ADR-0008); VOs return `Result`; cross-context refs are bare ids
(ADR-0001). New/confirmed for 1.6 (extends the M2.5 set of `CatalogChannel` / `CatalogFeed` /
`ProductExport`):

| Aggregate | Purpose | Key fields |
|---|---|---|
| **CatalogChannel** | one external destination's config | `channelType`, `status` (enablement, not OAuth), `mappingProfileId`, `schedule`, `settings`, `connectionRef?` (Integrations Hub, deferred) |
| **FeedDefinition** _(new §10)_ | product selection + market + rules for a channel | `channelId`, `selection` (`FeedSelection`), `market` (`MarketScope`), `ruleSetId`, `formats[]` |
| **CatalogFeed** | one generated, immutable **snapshot** (versioned) | `channelId`, `feedDefinitionId`, `version`, `format`, `status` (`SyncStatus`), `recordCount`, `packageKey`, `checksum`, `diagnostics` |
| **ProductExport** | per-product **change-detection** record (diff unit) | `productRef`, `channelId`, `exportedVersion`, `exportHash`, `exportStatus`, `lastExportedAt` |
| **ChannelListing** _(new §13)_ | per-(product, channel) **publish state** + health | `productRef`, `channelId`, `publishState` (`draft/published/hidden/archived`), `health` (`ChannelHealth`), `rejectionReasons[]` |

**Value objects:** `ChannelType` (meta, google, tiktok, snapchat, pinterest, microsoft, custom_xml,
custom_csv, custom_api; future amazon/ebay/shopify/woocommerce/magento/bigcommerce), `ChannelStatus`,
`SyncStatus` (pending/running/completed/failed/retrying/cancelled), `ExportStatus`, `ExportFormat`
(json/xml/csv/tsv/google_rss/meta_rss), `Schedule` (`ScheduleKind`: realtime/every_minute/hourly/
daily/weekly/manual + incremental|full mode), `FeedSelection` (all / collections[] / brands[] /
categories[] / products[] / tags[] / rule), `MarketScope` (country, language, `Currency`, priceListRef,
inventoryLocationRef), `RuleSet` / `TransformationRule` (§11), `ChannelHealth`
(healthy/pending/warning/error/rejected), `Availability`, `Condition`, `ProductHash`, `FeedVersion`,
`ImageSelection` (§12), `DiagnosticsSummary`/`ItemDiagnostics`. (M2.5 §2.4 lists the shared set.)

**Canonical Feed Model (§1):** `CanonicalProduct` (parent + attributes + refs) expands to
`CanonicalFeedItem[]` (one per sellable variant: `id`=SKU, `item_group_id`=parent). This is the **single
universal representation** assembled from the four projections — never an import of the Catalog
`Product` aggregate; every channel adapter maps **from** it (§5).

## 4. Repositories (ports)

`CatalogChannelRepository`, `FeedDefinitionRepository`, `CatalogFeedRepository` (+`latestCompleted`,
`findByVersion` for rollback), `ProductExportRepository` (+`findStale`), `ChannelListingRepository`
(+`findByChannel`, health rollups). All follow the platform contract: optional `tx` (ADR-0003),
same-tx outbox, `WHERE id+tenant_id+version` → `ConcurrencyError`.

## 5. Application services (use cases — commands)

- **Channel:** `CreateChannel`, `UpdateChannel`, `DeleteChannel`, `EnableChannel` / `DisableChannel`
  (§19; the Integrations-Hub connection is deferred).
- **Feed definition:** `CreateFeedDefinition`, `UpdateFeedDefinition` (selection/market/rules/formats).
- **Generation & publish:** `GenerateFeed` (projections → canonical → rules → validate → adapter →
  snapshot + ProductExport hashes + ChannelListing health, one tx + outbox), `PublishFeed`
  (hand the snapshot/diff to `ChannelSyncPort` — deferred adapter), `RetryFeed`, `CancelFeed`,
  **`RollbackFeed`** (re-publish a prior `CatalogFeed` version, §8).
- **Validation:** `ValidateFeed` (dry-run producing diagnostics without publishing, §6).
- **Channel-specific listing:** `SetChannelListingState` (§13 draft/published/hidden/archived).

**Domain services (pure):** `FieldMappingEngine`, `TransformationRuleEngine` (§11), `FeedValidator`
(§6), `FeedSerializer` (§3 formats), `AvailabilityMapper`/`PricingMapper`/`ImageMapper`/`VariantMapper`,
`DiffCalculator`, `FeedHealthCalculator` (§7). (M2.5 §2.5 details mapping/serialization.)

**Channel Adapter architecture (§2):** an *adapter* = a `MappingProfile` (declarative per-channel field
map, doc 18 §5/6) + a `FeedSerializer` output + (for push) a deferred `ChannelSyncPort` implementation.
`MetaFeedAdapter` / `GoogleMerchantAdapter` / `TikTokFeedAdapter` / `SnapchatFeedAdapter` /
`PinterestAdapter` / `MicrosoftMerchantAdapter` are **configuration + a thin adapter class**, added
without core change (doc 10B B3). Adapters **only transform** — they hold no Catalog write path.

## 6. Events

3-segment `<context>.<aggregate>.<event>`, tenant-aware (ADR-0004), **PII-free** (ids/counts/hashes/
status only), outbox-driven (ADR-0003). **Owned by the Feed engine → `feed.*`, never `catalog.*`**
(the requested `feed.generated`/`channel.publish.*` are namespaced under the context). Reserved here;
added to doc 20 §1.1 only with their translator (not this sprint).

| Requested | Designed | Trigger |
|---|---|---|
| `feed.generated` | `feed.feed.generated` | snapshot generated |
| `feed.published` | `feed.feed.published` | snapshot pushed to channel |
| `feed.failed` | `feed.feed.failed` | generation/publish failed |
| `channel.publish.started` | `feed.channel.publish_started` | publish run begins |
| `channel.publish.finished` | `feed.channel.publish_finished` | publish run ends |
| `feed.validation.failed` | `feed.feed.validation_failed` | pre-publish validation blocked the feed |
| (M2.5) | `feed.channel.connected` / `.disconnected`, `feed.export.completed` / `.failed` | channel enable/disable, per-product export |

Every channel/feed/definition mutation also emits `audit.entry.recorded` (WORM) via the AdminGuard path.

## 7. Read/write boundaries

- **Reads (inbound projection ports, read-only — arch 03 §2.3):** `CatalogProjectionPort` (product,
  variants, attributes, **SEO §14**, category, brand, tags/collections for filters),
  `InventoryProjectionPort` (§15 availability/location — never owns inventory), `PricingProjectionPort`
  (§16 base/sale/currency/price-list/country — never owns pricing), `MediaProjectionPort` (§17
  image/gallery/video/square/vertical — never owns assets). These read **CDC read models (G-8)** — the
  Feed engine imports no context package and reads no command side.
- **Writes:** only its own aggregates (`feed` schema) + the outbox, in one transaction. **Catalog is
  never mutated; Product is never duplicated** — `CanonicalProduct`/`ProductExport` are derived,
  transient/hash representations.

## 8. DB additions (additive `feed` schema — no existing schema touched)

`feed_channels`, `feed_definitions`, `catalog_feeds` (immutable versioned snapshots — enables
**rollback** by re-publishing a prior row), `product_exports` (diff hashes), `channel_listings`
(per-(product,channel) publish state + health). All: `tenant_id` + tenant-led uniques + `version` +
timestamps (ADR-0008); **no cross-context FKs** (bare `*_ref` columns, D-002); JSON columns for
`settings`/`mapping_profile`/`rule_set`/`diagnostics`. Export **packages** live in object storage
(arch 03 Feed-engine store), referenced by `package_key`. Expand-only migration; DDL lands with the
persistence milestone, **not now**.

## 9. API surface (Admin — commands + minimal reads; design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009). Permissions:
`feeds:manage` (channel/definition CRUD), `feeds:generate` (generate/publish/retry/rollback),
`feeds:read` (health/errors/download). §19 capabilities → routes:

| Admin capability | Method / path (v1) | Permission |
|---|---|---|
| Enable / Disable channel | `POST /feed-channels/:id/enable` · `/disable` | `feeds:manage` |
| Create/Update/Delete channel | `POST` · `PATCH` · `DELETE /feed-channels[/:id]` | `feeds:manage` |
| Feed definition (filters/market/rules) | `POST` · `PATCH /feed-definitions[/:id]` | `feeds:manage` |
| Manual publish | `POST /feed-channels/:id/publish` | `feeds:generate` |
| Retry | `POST /feeds/:id/retry` | `feeds:generate` |
| Rollback | `POST /feeds/:id/rollback` | `feeds:generate` |
| View health | `GET /feed-channels/:id/health` | `feeds:read` |
| View errors | `GET /feeds/:id/diagnostics` | `feeds:read` |
| Download feed | `GET /feeds/:id/package` | `feeds:read` |

Net-new operator surface → **UI approval required** (growth/03 §5); no UI built.

## 10. Risks

Same as M2.5 §17 plus: (a) **read-model dependency (G-8)** — ports are contracts, domain testable on
fixtures, wiring deferred; (b) **real publish needs the Integrations Hub** (`ChannelSyncPort`
deferred); (c) **rule-engine expressiveness vs safety** — feed rules are declarative + versioned (doc
18 §6), sandboxed, never mutate Catalog; (d) **taxonomy drift** (Google/Meta categories) — versioned
config, unmapped category blocks only affected items; (e) **multi-market fan-out** (channel × country
× language) can multiply feed volume — chunk + incremental diff; (f) **event ownership** kept `feed.*`
to avoid mis-attribution; (g) **infra reality** — object storage/Temporal/Prisma need the Docker host,
inherited by later milestones, reported honestly.

## 11. Milestones (implementation, later — for an approved build sprint)

M0 this design + ADR-0015 amendment (done). Then: **M1** Feed-engine domain (canonical model,
aggregates incl. FeedDefinition/ChannelListing, VOs, rule engine, validator, serializers, mappers,
events, ports); **M2** application services (channel/definition CRUD, generate/validate/publish/retry/
rollback) + event translator; **M3** persistence (`feed` schema + migration + mappers + Prisma repos +
object-storage `ExportPackageStore`); **M4** admin commands + composition; **deferred** — projection
read models (G-8), channel-sync adapters + OAuth (Integrations Hub), Temporal scheduling + realtime,
feed-health admin UI (approval), webhook disapproval reconciliation.

## 12. ADR impact

**No new ADR.** ADR-0015 governs and was **amended** (Sprint-1.6 section) to absorb the canonical-
model/adapter framing, FeedDefinition/ChannelListing, transformation rule engine, feed health,
versioning/rollback, multi-market, Microsoft Merchant Center, and the additional `feed.*` events.
Existing frozen ADRs (0001/0003/0008/0011/0014, and 10B/18/22 "requires ADR" clauses) are respected,
not changed.

## 13. Decision-log updates

**D-053 (Catalog Syndication placement) governs and is unchanged in substance** — this sprint operates
within it. The ADR-0015 amendment is the recorded delta; if you prefer an explicit ledger note I can
append a one-line D-053 addendum, but no new decision is warranted (no boundary/ownership change).

## 14. Sprint roadmap

`Sprint 1.6 = design (this doc) + ADR-0015 amendment` → **approval gate** → build sprints M1→M4 above,
sequenced after (or alongside) the read-model/CDC work (G-8) since generation depends on projections,
and before the Integrations-Hub publish adapters. Realtime scheduling + channel APIs are later phases
with their own ADRs.

## 15. Future extensions

- **Channels:** Amazon, eBay, Shopify, WooCommerce, Magento, BigCommerce = new `ChannelType` + seeded
  `MappingProfile` + adapter — no core change (doc 10B B3). Custom XML/CSV/API already first-class.
- **Transports (§20):** Merchant Center API, Meta Graph API, TikTok/Snap/Pinterest APIs, **FTP/SFTP/
  Webhook** = `ChannelSyncPort` adapters in the Integrations Hub (growth/03, arch 11), each behind the
  standard connector contract (OAuth/Vault) — later sprints + ADR.
- **Realtime** scheduling (`ScheduleKind.realtime` + event delta), multi-market fan-out expansion,
  channel-disapproval reconciliation (inbound webhooks → `ChannelListing.rejectionReasons`), and
  AI-assisted mapping suggestions.

---

## Requirements → design index (this sprint's §1–§20)

| Req | Where | Req | Where |
|---|---|---|---|
| §1 Canonical model | §3 Canonical Feed Model | §11 Transformation rules | §5 rule engine / ADR amend |
| §2 Channel adapters | §5 Adapter architecture | §12 Images | §7 MediaProjectionPort + `ImageSelection` |
| §3 Feed pipeline | §1 Architecture | §13 Product status | §3 `ChannelListing` |
| §4 Scheduling | §3 `Schedule` VO (+retry/DLQ M2.5) | §14 SEO | §7 read-only, reuse — never duplicated |
| §5 Per-channel mapping | §5 + M2.5 §6 tables | §15 Inventory | §7 read-only projection |
| §6 Validation | §5 `FeedValidator` | §16 Pricing | §7 read-only projection |
| §7 Feed health | §3 `ChannelHealth` + §5 calculator | §17 Media | §7 read-only projection |
| §8 Versioning/rollback | §5 `RollbackFeed` + §8 DB | §18 Events | §6 |
| §9 Multi-market | §3 `MarketScope` | §19 Admin | §9 |
| §10 Catalog filters | §3 `FeedDefinition`/`FeedSelection` | §20 Future integrations | §15 |

---

## STOP — awaiting approval

Design only. Deliverables: **ADR-0015 amended** (Sprint-1.6 section), this **Sprint-1.6 design doc**,
consolidating with the M2.5 model doc + **D-053**. **No code, no migrations, no infrastructure.** On
approval I will begin the build milestones (M1 Feed-engine domain) — pure, offline-testable, additive-
only — reporting the read-model (G-8), Integrations-Hub, and infra dependencies honestly.
