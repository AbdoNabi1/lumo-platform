# ADR-0015: Catalog Syndication — realized by the existing Feed engine context

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint M2.5 — design only)
- **Affected documents:** 03 (bounded contexts), 10 Part B (feed engine), 18 (product feed spec),
  22 (context map), growth/03 (integrations hub); Prisma schemas (additive `feed`, later milestone).
  Design detail in `docs/implementation/SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md`.

## Context

Sprint M2.5 asks for a **Catalog Syndication** capability: one catalog automatically feeding external
commerce/advertising channels (Google Merchant Center, Meta, TikTok, Snapchat, Pinterest; future
Amazon/Noon/Shopify/Woo/Magento/BigCommerce/XML/CSV/API) with per-channel field mapping,
transformation, availability/pricing/image mapping, scheduling, and sync status — **without mutating
or duplicating Catalog**. The request proposes a **new bounded context** named "Catalog Syndication."

Grounding this in the frozen architecture is decisive (same discipline as ADR-0014):

- **arch 03 (CONTRACT) already defines a "Feed engine" context** — owns "feed definitions, feed
  snapshots, sync status; store = PostgreSQL + object storage." That is precisely catalog syndication.
- **doc 18 (CONTRACT) is a complete Feed Engine spec** — the exact channels + formats
  (XML/JSON/CSV/TSV), declarative per-channel mapping + rules, feed-per-`channel×country×language`,
  variant items (`id`=SKU + `item_group_id`=parent), snapshot+diff sync, validation/diagnostics,
  scheduling (Temporal cron + event delta), retry, and health.
- **doc 10 Part B (CONTRACT)** fixes the source of truth: the **catalog read model via CDC**, enriched
  by inventory/pricing read models — never a direct read of another context's command side (arch 03
  §2.3), never a Catalog mutation, never a Product duplicate.
- **growth/03 (CONTRACT) §3.3** places the channel **connectors** (OAuth2, Vault secrets, token
  refresh, webhook ingestion, HTTP push) in the **Integrations Hub** (arch 11 plugin/adapter model) —
  "feed channels managed by the Feed Engine," i.e. the Feed Engine owns feed *content*, the
  Integrations Hub owns the *connection*.

So the requested capability already has a home, and its OAuth/HTTP half is explicitly another
context's job — both of which the sprint puts out of scope ("No OAuth, No HTTP clients").

## Decision

**We will not create a new bounded context.** Catalog Syndication is the product name for the
**existing arch-03 Feed engine context**, which we stand up in code as `@platform/feed-engine`
(schema `feed`). This satisfies the sprint's real intent — a dedicated context **separate from
Catalog**, that **never mutates Catalog and never duplicates Product** — because the Feed engine is
already exactly that. Specifically:

1. **Domain model (tactical, this sprint) reconciled with doc 18:**
   - **`CatalogChannel`** (aggregate) — one external destination's *feed configuration*: `channelType`,
     `status` (configuration/enablement state — **not** an OAuth connection), mapping-profile ref,
     `schedule`, `settings` (format, country, language, currency, tax mode, include rules), and a bare
     `connectionRef` to an Integrations-Hub connector (deferred — the real credential/OAuth link).
   - **`CatalogFeed`** (aggregate) — one generated **snapshot** (doc 18 §13): `version`, `generatedAt`,
     `recordCount`, `status`, `format`, object-storage `packageKey`, diagnostics summary. Immutable
     once generated.
   - **`ProductExport`** (aggregate) — per-product **change-detection** record: `productRef`,
     `channelId`, `exportedVersion`, `exportHash`, `exportStatus`, `lastExportedAt`. **Not a Product
     copy** — a hash/version used to compute the diff to push (doc 18 §13).
2. **Source of truth = read models via CDC (arch 03 §2.3/§2.5, doc 10B).** The Feed engine reads
   **projection ports** (`CatalogProjectionPort`, `InventoryProjectionPort`, `PricingProjectionPort`,
   `MediaProjectionPort`) fed by the CDC read models — it **never** imports Catalog/Media/Pricing/
   Inventory packages or reads their command side, and **never** writes them. The Catalog stays the
   single source of truth; the read model is its CDC-derived projection.
3. **Event ownership = `feed.*`, not `catalog.*`.** Feed events belong to the Feed engine's published
   language, not Catalog's. The requested `catalog.feed.*` / `catalog.channel.*` names are
   **corrected** to `feed.channel.connected|disconnected`, `feed.feed.generated|failed`,
   `feed.export.completed|failed` (3-segment `<context>.<aggregate>.<event>`; tenant-aware, PII-free,
   outbox-driven — ADR-0003/0004/0006). Using `catalog.*` would mis-attribute ownership (ADR-0001 /
   D-002 / arch 22 §2).
4. **Connection/OAuth/HTTP push = Integrations Hub (deferred, out of scope).** `CatalogChannel.status`
   is enablement, not credentials; the actual channel API sync is a `ChannelSyncPort` implemented by an
   Integrations-Hub connector adapter (growth/03, arch 11) — designed as a port, **not built** here.
5. **In scope this sprint (design only):** the Feed engine domain (aggregates/VOs/events/invariants),
   the declarative **field-mapping engine** + **transformation pipeline** (validate → normalize → map
   → build → export package), per-format serializers (JSON/XML/CSV/TSV), variant/media/availability/
   pricing mapping, scheduling **policy**, sync-status state machine, repositories, use cases,
   projection/output **ports**, folder structure, and package boundaries.
   **Deferred (named, not built):** the read-model projections themselves (G-8), channel API adapters +
   OAuth (Integrations Hub), object-storage wiring, Temporal scheduling wiring, and any admin UI
   (net-new operator surface → UI approval, growth/03 §5).

## Consequences

- **Positive:** zero context duplication; the syndication capability lands additively in a context
  arch 03 + docs 10B/18 already sanction, with the doc-18 snapshot+diff + read-model-source + pluggable-
  adapter contract intact. Catalog is untouched (read-only projections). Clean seam to the Integrations
  Hub for the OAuth/HTTP half.
- **Negative / trade-offs:** the Feed engine cannot generate real feeds until the **catalog read model
  (G-8)** exists — this sprint delivers the domain + ports; data wiring is a named dependency. Real
  channel push waits on the Integrations Hub. The `feed.feed.*` event uses the aggregate-name
  doubling inherent to the 3-segment rule (accepted; `snapshot` is offered as an alternate token in the
  design doc).
- **Follow-ups:** doc 22 gains a "Feed engine" row (this ADR is the gate); events land in doc 20 §1.1
  only when their translator is implemented (not now); additive Prisma `feed` schema lands with the
  persistence milestone; a future ADR governs the channel-sync adapters + OAuth when the Integrations
  Hub is built; the Google/Meta/TikTok taxonomy mapping tables are config/seed data maintained per
  doc 18 §7.

## Amendment (Sprint 1.6 — Catalog Distribution enrichment, 2026-07-10)

Sprint 1.6 re-scopes the same Feed engine context with more depth; **no new context, no contradiction
of this ADR** — it enriches the design (detail in `docs/implementation/SPRINT_1_6_CATALOG_DISTRIBUTION_DESIGN.md`):

- **Canonical Feed Model + Channel Adapters made first-class:** one internal universal representation
  (`CanonicalProduct`/`CanonicalFeedItem`); each channel is an **adapter** = `MappingProfile` +
  `FeedSerializer` (+ a deferred `ChannelSyncPort` push adapter in the Integrations Hub). Adapters
  transform only, never mutate Catalog (doc 10B B3 pluggable adapters).
- **New aggregates:** `FeedDefinition` (product selection / catalog filters — entire / collection /
  brand / category / product / tag / rule) and `ChannelListing` (per-(product, channel) publish state:
  draft / published / hidden / archived — §13), both additive within the Feed engine.
- **Transformation Rule Engine** (doc 18 §6, feed-owned — not the platform Rule Engine): rule kinds
  extended to uppercase / append-suffix / replace-image / exclude-category / hide-product /
  rename-brand / round-price alongside rename / remove / computed / default / format. Versioned with
  the feed definition; **no Catalog mutation**.
- **Feed health, versioning + rollback, multi-market** (country / language / currency / price-list /
  inventory-location) formalized (doc 18 §10/13/14); `CatalogFeed` snapshots are immutable + versioned,
  rollback = re-publish a prior snapshot.
- **Microsoft Merchant Center** added to `ChannelType` (doc 18 §2 already lists it).
- **Additional events** (all `feed.*`, tenant-aware, PII-free, outbox): `feed.feed.published`,
  `feed.channel.publish_started`, `feed.channel.publish_finished`, `feed.feed.validation_failed` —
  in addition to the six above. Still **not** `catalog.*`.

## Alternatives considered

- **A new "Catalog Syndication" bounded context** (as literally requested) — rejected: it duplicates
  the arch-03 Feed engine context and docs 10B/18, would need an arch-03 change it cannot justify
  (the responsibility already has an owner), and would fragment feed ownership. "Catalog Syndication"
  is adopted as the *product/layer name* for the Feed engine context instead; renaming the arch-03
  context outright is offered as an option but not recommended (doc churn for no capability gain).
- **Putting syndication inside the Catalog context** — rejected: violates the sprint's own rule
  ("never mutate Catalog / never duplicate Product") and arch 03 (Catalog owns product truth, not
  channel feeds); the Feed engine is deliberately downstream, read-only.
- **`catalog.*` event names** (as requested) — rejected: mis-attributes ownership; feed events are
  `feed.*` (arch 22 §2, ADR-0004 translator-owns-the-wire-name rule).
- **Owning the channel OAuth/HTTP push here** — rejected: growth/03 + arch 11 assign connectors to the
  Integrations Hub; the Feed engine consumes a `ChannelSyncPort` adapter instead (and it's out of
  scope this sprint anyway).
