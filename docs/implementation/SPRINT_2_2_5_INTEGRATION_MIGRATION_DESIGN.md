# Sprint 2.2.5 — Integration Library & Migration Center — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind **D-060**;
> Part 2 introduces **[ADR-0017](../architecture/adr/0017-migration-center-context.md)**.
>
> - **Part 1 — Integration Library** = the **existing Integration Hub** (growth/03, CONTRACT — connector
>   model + the 12 standard attributes + categories + config + health + versioning) presented as an
>   admin library. **No new context** — additive Packs, feature Levels, and the catalog surface.
> - **Part 2 — Migration Center** = a **new `Migration` bounded context** (ADR-0017) — an orchestrator
>   that **owns no source data**, reuses Integration-Hub connectors (extraction) + the Workflow engine
>   (durable runs) + Feed-engine mapping (inbound), and writes imported data **only via existing
>   contexts' public commands**.
>
> **Grounding:** growth/03 (integrations hub), platform/01 (workflow engine), arch 11 (integration &
> plugins), arch 18 (mapping), arch 03/20/22, ADR-0001/0003/0008, platform/03 (Customer 360), Catalog
> Intelligence (ADR-0016). Nothing contradicted.
>
> **Guardrails:** additive only; **imported data written via owning contexts' public commands, never
> their tables** (ADR-0001/arch 03 §2.2); tenant-aware (ADR-0008); credentials in Vault (never stored/
> displayed — growth/03 §2.1, arch 14); tenant-aware + PII-free outbox events; Feature-Flags public API
> untouched (each integration/level flaggable via Experimentation); RouteDefinitions (D-047); no
> runtime/Docker/K8s/infra change.

---

## Part 1 — Integration Library (Integration Hub, growth/03)

### 1. Architecture

Every integration is a **connector** implementing one standard contract (growth/03 §2 manifest: id,
category, capabilities, auth, scopes, webhook, direction) behind a port/adapter (arch 11). The Library
is the admin catalog over connectors; Packs bundle them; Levels toggle a connector's capabilities.

```mermaid
flowchart LR
  LIB[Integration Library - admin catalog] --> CONN[(Connector aggregates)]
  PACK[(IntegrationPack)] -->|enable set| CONN
  CONN --> CAP[Capabilities / Levels - flaggable]
  CONN --> WIZ[Config wizard: auth->perms->store->mapping->validate->finish]
  CONN --> HEALTH[Connector health - 12 attributes, growth/03]
  CONN -.->|OAuth/HTTP - deferred| ADPT[[Provider adapters - Integration Hub / arch 11]]
  CONN --> OUTBOX[(integration.* events)]
```

### 2. Context placement

**Integration Hub** (`@platform/integration`, schema `integration`) — sanctioned by growth/03 + arch 11
(no new context). doc-22 gains an `Integrations` row. **Categories** (advertising/analytics/
merchant_center/payments/shipping/crm/messaging/erp/accounting/support/ai/developer/future) = the
growth/03 §3 catalog.

### 3–5. Aggregates / entities / value objects

- **Connector** (aggregate) — one integration: `manifest` (provider/category/`version`/stable|beta/
  authType/scopes/webhook/direction/`capabilities[]`), `status` (`ConnectorStatus`), `config`, `health`
  (`ConnectorHealth`), `credentialRef` (Vault — never stored here), `lastSync`, `lastError`. The
  **Integration Card** = this aggregate's projection.
- **IntegrationPack** (aggregate) — a named bundle (`Starter/Egypt/Saudi/UAE/Fashion/Electronics/
  Growth/Enterprise`) = a set of connector ids + default configs; enabling a pack enables its members.
- **Entities:** `WizardStep` (auth/permissions/store_selection/mapping/validation/finish), `SyncRun`,
  `ErrorLog` (child of Connector).
- **Value objects:** `Category`, `ConnectorStatus` (available, connected, disabled, error),
  `ConnectorHealth` (healthy, warning, disconnected, expired_token, permission_missing, rate_limited,
  sync_failed, config_error), `AuthType` (oauth2, client_credentials, api_key, signing_secret —
  growth/03 §3), `Capability` (the feature **Levels** — e.g. Meta: connected → catalog_sync → pixel →
  capi → audience_sync → dynamic_ads → full), `Version` (stable|beta), `Scope`.

### 6. Repositories
`ConnectorRepository`, `IntegrationPackRepository`. Sync/error history may be ClickHouse read models.

### 7. Application services & ports
Commands: `EnableConnector`/`Disable`, `Connect`/`Reconnect`/`Disconnect`, `ConfigureConnector`
(wizard), `EnablePack`, `EnableCapability`/`Disable` (levels), `TestConnection`. **Provider adapters
(OAuth/HTTP/SDK) are ports only — deferred** to the Integration Hub (arch 11); the 12-attribute
contract (growth/03 §2.1: auth/health/connection-test/logs/retry/sync-status/webhook/error/monitoring/
reconnect/versioning) is the connector interface.

### 8. Domain events (`integration.*` — matches request, correct ownership)
`integration.connected`, `integration.disconnected`, `integration.configuration_updated`,
`integration.sync_started`, `integration.sync_completed`, `integration.sync_failed`,
`integration.health_changed`. Tenant-aware, PII-free, outbox. Connect/disconnect/credential/config →
`audit.entry.recorded` (WORM, growth/03 §1); step-up to change credentials (arch 07).

---

## Part 2 — Migration Center (new `Migration` context, ADR-0017)

### 1. Architecture

A durable, resumable pipeline: connect source (Integration-Hub connector) → extract → **validate
before import** → map (inbound) → import **via each owning context's public command** → optionally
**continuous dual-run sync** → launch checklist / **rollback before go-live**.

```mermaid
flowchart LR
  SRC[Source: Shopify/Woo/Magento/... via Integration-Hub connector] --> EXTRACT[SourceExtractorPort]
  EXTRACT --> VAL{ValidationReport - block/annotate}
  VAL --> MAP[InboundMappingEngine + manual overrides]
  MAP --> IMPORT[Import via context public commands]
  IMPORT --> CTX[Catalog / Identity / Orders / Pricing / Content / Media]
  IMPORT -. batch-tagged .-> ROLL[RollbackPlanner -> context delete commands]
  SRC -. deltas .-> SYNC[ContinuousSync - transitional dual-run]
  IMPORT --> CHK[LaunchChecklist -> Go Live]
  MIGRUN[MigrationRun - Workflow/Temporal] --> IMPORT
  IMPORT --> OUTBOX[(migration.* events)]
```

### 2. Context placement

**New `Migration` context** (`@platform/migration`, schema `migration`) — orchestrator that owns no
source data (ADR-0017), like Workflow (platform/01) / Customer 360 (platform/03). Reuses Integration
Hub (extraction), Workflow/Temporal (runs), Feed-engine mapping kinds (inbound). doc-22 gains a
`Migration` row.

### 3. Aggregates

| Aggregate | Purpose |
|---|---|
| **MigrationJob** | one migration from a source: `sourcePlatform`, `scope` (`ImportScope`), `mode` (`MigrationMode`), `mappingProfileRef`, `sourceConnectorRef` (Integration Hub), `status`, `report`, `launchChecklist` |
| **MappingProfile** | source→Lumo field mapping (Vendor→Brand, Collection→Category, Body HTML→Description, Images→Media, Tags→Tags) + **manual overrides** |
| **MigrationRun** _(Temporal-backed)_ | a durable execution: extract→validate→map→import steps, per-entity progress, resumable + rollbackable |
| **ContinuousSync** | transitional dual-run config (products/inventory/orders/customers/prices/collections/media/SEO) until switch |

### 4. Entities

`ValidationReport` (pre-import issues), `LaunchChecklist` (+`ChecklistItem`), `ImportItem`
(batch-tagged unit), `SyncDelta`, `MigrationReport` (imported/skipped/warnings/errors/suggestions/
duration/performance/readiness). Children of the jobs/runs.

### 5. Value objects

`SourcePlatform` (shopify, woocommerce, magento, bigcommerce, opencart, salla, zid, ecwid, squarespace,
wix, custom_api, csv, json, database) · `ImportScope` (products, variants, categories, collections,
brands, inventory, customers, orders, reviews, blogs, pages, menus, coupons, discounts, gift_cards, seo,
redirects, media, theme_assets-future) · `MigrationMode` (import_once, continuous, manual, scheduled,
disabled) · `MigrationStatus` (draft, validating, importing, paused, completed, failed, rolled_back) ·
`MappingRule` (rename/computed/default/format — Feed-engine kinds, inbound) · `ValidationIssue`
(code/severity/entity/message/**suggested_fix** — missing_images, duplicate_sku, broken_url,
missing_variant, missing_category, invalid_price, invalid_currency, gtin_issue, slug_conflict) ·
`ReadinessScore` · `SyncEntity`.

### 6. Repositories
`MigrationJobRepository`, `MappingProfileRepository`, `MigrationRunRepository`, `ContinuousSyncRepository`.
Platform contract: optional `tx` (ADR-0003), same-tx outbox, version-checked.

### 7. Application services & ports

- **Domain services (pure):** `InboundMappingEngine` (source→Lumo), `MigrationValidator` (pre-import,
  §Validation), `ReadinessScorer`, `RollbackPlanner`, `ReportBuilder`.
- **Ports:** `SourceExtractorPort` (extract via Integration-Hub connector — deferred adapters);
  **`ImportSinkPort`s that call existing contexts' PUBLIC COMMANDS** — Catalog (`CreateProduct`/`Brand`/
  `Category`/`Bundle`/`ProductRelation`), Identity (`RegisterCustomer`/consent), Pricing/Promotions
  (coupons/discounts/gift cards), Content (pages/blogs/menus/redirects/SEO), Media (assets), Orders
  (historical import). **Never writes their tables** (ADR-0001/arch 03 §2.2); `WorkflowPort` runs the
  job as a durable Temporal workflow (platform/01).
- **Commands:** `StartMigration`, `ValidateMigration` (dry-run report), `RunImport`, `Pause`/`Resume`/
  `Cancel`/`Retry`/`Restart`, `RollbackMigration` (before launch), `DeleteImportedData` (batch-tagged →
  context delete commands), `PreviewChanges`, `ConfigureContinuousSync`, `RunSync`, `CompleteLaunch`
  (go-live), `DownloadReport`.
- **AI ports (future):** `AiMigrationAdvisor` (field mapping / SEO / missing data / broken products /
  optimization) — **proposes only, merchant approves, never auto-applies.**

### 8. Domain events (`migration.*`)
`migration.started`, `migration.validated`, `migration.import_completed`, `migration.failed`,
`migration.paused` / `.resumed`, `migration.rolled_back`, `migration.sync_started` / `.sync_completed` /
`.sync_failed`, `migration.launch.checklist_updated`, `migration.completed` (go-live). Tenant-aware,
PII-free (counts/status/ids; imported PII flows only through the target contexts' commands). Every
start/rollback/delete/go-live → `audit.entry.recorded` (WORM).

---

## 9. Read / write boundaries (both parts)

- **Reads:** source platforms (via Integration-Hub connectors — read-only extraction); Lumo **read
  models** for dedup/conflict detection (existing SKUs/slugs); connector health.
- **Writes:** Part 1 — `Connector`/`IntegrationPack` + outbox. Part 2 — `MigrationJob`/`MappingProfile`/
  `MigrationRun`/`ContinuousSync` + outbox; **imported business data written ONLY via owning contexts'
  public commands** (batch-tagged for rollback). **Neither part writes another context's tables**;
  credentials live in Vault, never in these schemas.

## 10. Database additions (additive)

- **`integration` schema:** `connectors`, `integration_packs`, `sync_runs`, `error_logs` (or ClickHouse
  for history). Credentials → Vault (ref only).
- **`migration` schema:** `migration_jobs`, `mapping_profiles`, `migration_runs`, `continuous_syncs`,
  `validation_reports`, `launch_checklists`, `import_items` (batch tags for rollback). All: `tenant_id`
  + tenant-led uniques + `version` + timestamps (ADR-0008); **no cross-context FKs** (bare refs, D-002);
  JSON for `manifest`/`config`/`mapping`/`report`; expand-only; DDL later, **not now**.

## 11. API surface (Admin — design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009). Net-new **Settings →
Integrations** and **Migration** surfaces → **UI approval** (growth/03 §5).

| Part | Capability | Permission |
|---|---|---|
| 1 | list / enable / disable / connect / reconnect / disconnect / configure connector; enable pack; enable level; view health / logs / sync | `integrations:manage` / `integrations:read` (step-up for credentials) |
| 2 | start / pause / resume / cancel / retry / restart / rollback / delete-imported / preview migration; configure scope/mapping/mode/sync; download report; launch checklist / go-live | `migration:manage` / `migration:read` |

## 12. Risks

1. **Import must not write other contexts' tables.** *Mitigation:* `ImportSinkPort`s call public
   commands only; arch fitness rule forbids importing/writing context schemas; batch-tagged for
   rollback via the same commands.
2. **Data integrity** (duplicate SKU / slug conflict / invalid currency). *Mitigation:* validate-before-
   import blocks/annotates; conflicts surfaced in the report; rollback until go-live.
3. **Continuous dual-run source-of-truth conflicts.** *Mitigation:* explicit cutover + conflict-
   resolution policy + idempotent sync deltas; the old platform stays authoritative until go-live.
4. **PII / consent on customer import.** *Mitigation:* imported marketing consent does **not** silently
   transfer — consent state is imported explicitly and gated (arch 14, Identity); no child data.
5. **Large-volume performance / source rate limits / OAuth.** *Mitigation:* durable resumable Temporal
   runs, chunked/paginated extraction, Integration-Hub retry/backoff/circuit-breaker.
6. **Rollback safety.** *Mitigation:* imports are batch-tagged; rollback/delete only before go-live via
   owning-context delete commands; go-live is an explicit, audited gate.
7. **Read-model / connector / Temporal dependencies (G-8).** *Mitigation:* domain + mapping + validator
   testable on fixtures; extractors/sync/runs deferred — never faked.

## 13. ADR impact

**Part 1: none new** — the Integration Hub is sanctioned by growth/03 + arch 11 (additive Packs/Levels/
catalog). **Part 2: new [ADR-0017](../architecture/adr/0017-migration-center-context.md)** — the
`Migration` orchestrator context (owns no source data; imports via public commands; reuses Integration
Hub + Workflow + Feed-engine mapping). Frozen ADRs 0001/0003/0008 respected; Feature-Flags API
untouched. AI = ports/future.

## 14. Decision-log updates

**New D-060** (paired with ADR-0017): Part 1 Integration Library = the existing Integration Hub
(growth/03) as an admin catalog (+ Packs, feature Levels, `integration.*` events); Part 2 Migration
Center = new `Migration` context (import + transitional dual-run) — orchestrator that **owns no source
data**, writes imported data **only via owning contexts' public commands** (batch-tagged, rollbackable),
reuses Integration-Hub connectors + Workflow/Temporal + Feed-engine mapping; `migration.*` events; AI
proposes-only.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0017 + D-060 (done). Then: **M1** Integration Library domain (`Connector`/
`IntegrationPack` + health + wizard + `integration.*` events — reuse Integration Hub) + Migration domain
(`MigrationJob`/`MappingProfile`/`MigrationRun`/`ContinuousSync`, `InboundMappingEngine`/`MigrationValidator`/
`ReadinessScorer`/`RollbackPlanner`, ports, `migration.*` events) — pure/offline-testable on fixtures;
**M2** application services (connector enable/configure; migration start/validate/import/rollback/sync/
launch) + `ImportSinkPort`s to existing contexts' commands + `SourceExtractorPort`/`WorkflowPort`
contracts; **M3** persistence (`integration`/`migration` schemas + migration + repos); **M4** admin
surfaces (Integration Library, Migration Center) + connector adapters (Integration Hub, **deferred**) +
Temporal migration runs (**deferred**); **deferred** — source extractors + OAuth, continuous sync
execution, AI migration assistant, theme-asset import.

## 16. Future extensions

More source platforms (additive `SourcePlatform` + extractor adapter — no core change), theme-asset
migration (with the Theme platform, doc 25), AI mapping/SEO assistant (proposes only), marketplace/
multi-store migration, migration templates per source, reverse migration/export, scheduled staged
cutover, and Integration Packs curated per vertical/region (Egypt/Saudi/UAE/Fashion/Electronics).

---

## Requirements → design index

| Requirement | Where | Requirement | Where |
|---|---|---|---|
| P1 Categories | §2 (growth/03 catalog) | P2 Sources | §5 SourcePlatform |
| P1 Integration Card | §3 Connector | P2 Import scope | §5 ImportScope |
| P1 Packs | §3 IntegrationPack | P2 Mapping engine | §7 InboundMappingEngine |
| P1 Levels | §5 Capability | P2 Validation | §5 ValidationIssue + §7 |
| P1 Config wizard | §5 WizardStep | P2 Modes / continuous sync | §5 MigrationMode / §3 ContinuousSync |
| P1 Health | §5 ConnectorHealth | P2 Launch wizard | §4 LaunchChecklist |
| P1 Events | §8 `integration.*` | P2 Report / rollback | §4 MigrationReport / §7 RollbackPlanner |
| P2 Admin / Analytics | §11 / §4 readiness | P2 AI | §7 AiMigrationAdvisor (future) |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0017** (Migration context) + **D-060** + doc-22
rows (`Integrations`, `Migration`). **No code, no migrations, no infrastructure.** On approval I will
start at **M1 (Integration Library + Migration domains)** — pure, offline-testable, additive-only —
reporting the connector-adapter (Integration Hub), Temporal, and read-model (G-8) dependencies honestly;
the "import only via public commands, batch-tagged, rollbackable" boundary is enforced from M1.
