# ADR-0017: Migration Center — a new orchestrator context that owns no source data

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.2.5 — design only)
- **Affected documents:** 03 (bounded contexts), 22 (context map); growth/03 (integrations hub),
  platform/01 (workflow engine), arch 11 (integration & plugins), arch 18 (mapping precedent). Design
  detail in `docs/implementation/SPRINT_2_2_5_INTEGRATION_MIGRATION_DESIGN.md`.

## Context

Sprint 2.2.5 has two parts. **Part 1 (Integration Library)** — a centralized admin catalog of
built-in integrations (advertising/analytics/merchant-center/payments/shipping/CRM/messaging/ERP/
accounting/support/AI/dev), with cards, packs, feature levels, config wizard, and health. This is the
**existing Integration Hub** (growth/03, CONTRACT — connector model + the 12 standard attributes +
categories + versioning + health), presented as an admin library; **no new context** (additive Packs/
Levels/catalog only).

**Part 2 (Migration Center)** — migrate a merchant's store from Shopify/WooCommerce/Magento/BigCommerce/
OpenCart/Salla/Zid/… into Lumo: choose scope, auto-map fields, validate, import, optionally keep both
platforms in sync during a transition, then a launch checklist + rollback. Grounding shows **no
existing context owns this**: the Integration Hub owns ongoing _connectors/sync_, not inbound import
orchestration + mapping + validation + rollback + launch checklist; the Workflow engine (platform/01)
is a generic execution primitive, not the migration domain; Catalog/Identity/Orders own their data but
not cross-platform import. Migration is a substantial, distinct domain with a clear orchestrator shape.

## Decision

**We will add a new bounded context: `Migration`** (`@platform/migration`, schema `migration`) — an
**orchestrator that owns no source data**, mirroring the pattern of Workflow/Automation (platform/01)
and Customer 360 (platform/03).

1. **Owns (its own state only):** `MigrationJob` (source + scope + mode + status + report),
   `MappingProfile` (source→Lumo field mapping + manual overrides), `MigrationRun` (durable execution
   steps), `ContinuousSync` (transitional dual-run config), `ValidationReport`, `LaunchChecklist`.
2. **Reuses, never re-implements:**
   - **Source extraction** = **Integration Hub** connectors (growth/03) — Shopify/Woo/etc are
     connectors (OAuth, rate-limited, retry); Migration consumes them via a `SourceExtractorPort`.
   - **Durable execution** = the **Workflow engine** (platform/01, Temporal) — extract→validate→map→
     import runs as a resumable workflow.
   - **Mapping** = the Feed-engine mapping-rule kinds (arch 18), applied **inbound**.
3. **Writes imported data ONLY through existing contexts' public commands** — Catalog (`CreateProduct`/
   `Brand`/`Category`), Identity (`RegisterCustomer`), Pricing/Promotions (coupons/discounts), Content
   (pages/blogs/menus/redirects), Media (assets), Orders (historical). Migration **never** writes their
   tables/schemas directly (ADR-0001/D-002, arch 03 §2.2) — this is what keeps it purely additive and
   keeps every context the owner of its own data. Imports are **batch-tagged** so `DeleteImportedData`
   / rollback call the same contexts' delete commands.
4. **Validate-before-import + rollback-before-launch:** a dry-run `ValidationReport` (missing images,
   duplicate SKU, broken URLs, missing variants, invalid prices/currency, GTIN, slug conflicts) blocks
   or annotates the import; rollback is available until go-live.
5. **Events are `migration.*`** — tenant-aware, PII-free, outbox-driven; **`integration.*`** events
   stay owned by the Integration Hub (Part 1). AI (field-mapping/SEO/missing-data suggestions) is
   **ports/future — proposes only, merchant approves, never auto-applies.**

## Consequences

- **Positive:** a clean owner for a distinct, high-value capability; every source-context stays the
  owner of its data (import via public commands); the Integration Hub + Workflow engine are reused, not
  duplicated; validation/rollback make a risky operation safe and reversible; the transitional
  dual-run lets merchants de-risk the switch.
- **Negative / trade-offs:** a new context is real surface — bounded by keeping it an orchestrator
  (owns migration state, not products/customers). It depends on Integration-Hub source connectors +
  Temporal + the target contexts' write commands, none fully built yet (named dependencies). Continuous
  dual-run raises source-of-truth/conflict questions handled by an explicit cutover + conflict policy.
- **Follow-ups:** doc 22 gains `Migration` (this ADR is the gate) + an `Integrations` row (Part 1,
  sanctioned by growth/03 — no separate ADR); events land in doc 20 §1.1 with translators (not now);
  source-extractor adapters + OAuth (Integration Hub) and the AI migration assistant get their own
  build milestones/ADRs.

## Alternatives considered

- **Fold Migration into the Integration Hub** — rejected: the Integration Hub owns ongoing outbound/
  bidirectional _connectors/sync_; migration is a one-time inbound _import + transitional dual-run_ with
  its own mapping/validation/rollback/launch-checklist/report domain. Migration _uses_ Integration-Hub
  connectors for extraction but is a different bounded language.
- **Fold Migration into the Workflow engine** — rejected: Workflow is the generic durable-execution
  primitive Migration _runs on_, not the migration domain (scope/mapping/validation/launch).
- **Let Migration write context tables directly** (faster import) — rejected hard: violates
  no-cross-context-write (arch 03 §2.2, ADR-0001), would couple every context's schema to the importer,
  and breaks additive-only + rollback-via-owning-context.
- **`catalog.*`/bare `migration` events on other contexts** — rejected: migration lifecycle is
  `migration.*` (its own published language); `integration.*` stays the Integration Hub's.
