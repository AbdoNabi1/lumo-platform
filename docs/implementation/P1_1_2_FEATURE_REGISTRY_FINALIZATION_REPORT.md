# P1.1.2 — Feature Registry Finalization (Engineering Report)

_Final additive hardening + **permanent freeze** of the Feature Registry. Nothing from P1.1/P1.1.1 was redesigned,
renamed, or broken. After this sprint the Feature Registry is a frozen platform capability (ADR-0028)._

## 1. Rule 1 findings

Feature Registry already owned definitions/versions/groups/bundles/capability-graph/compatibility/AI+discovery
metadata (P1.1/P1.1.1) → **extended**, not rebuilt. The versioned-immutable spec, `CapabilityGraph`, and the outbox
event history were all reused. Governance runner + dependency-cruiser config already existed → **extended** with two
freeze gates rather than new tooling.

## 2. Existing implementation reused

`@platform/feature-registry` (aggregate/versioning/events/repos/composition/CapabilityGraph), `@platform/registry`,
`@platform/usage`, `@platform/domain`, `@platform/messaging`, `@platform/db`, the governance runner
(`scripts/governance/run.mjs`), and the architecture gate (`.dependency-cruiser.cjs`). No logic duplicated
(jscpd 2.41%).

## 3. New implementation

- **Lifecycle Policies (§1)** — `FeatureLifecyclePolicy` (experimental/beta/early_access/general_availability/legacy/
  deprecated/sunset/internal_only/hidden) on the versioned spec. Metadata only.
- **Constraints (§2)** — `FeatureConstraints` (canonical keys: maxInstances/Projects/Users/Seats/ApiKeys/Workflows/
  Storage/AiCredits/Tokens/Connections/Integrations/Requests; -1 = unlimited). Registry **defines**; Licensing
  **enforces**; Usage **measures** — no ownership duplicated.
- **Cost Profile (§3)** — `FeatureCostProfile` (estimatedCost/billingStrategy/resourceCategory + cpu/memory/storage/
  gpu/network/ai/execution weights). Metadata only.
- **Documentation (§4)** — `FeatureDocumentation` (documentationUrl/developerGuide/sdkReference/apiReference/examples/
  tutorials/changelog/migrationGuide/releaseNotes/faq). Metadata only.
- **Analytics Metadata (§8)** — `FeatureAnalyticsMetadata` (adoption/usage/popularity/stability/maturity/business
  value/technical-complexity). Metadata only.
- One additive aggregate method `setMetadata` + use case `SetFeatureMetadata` (emits `draft_updated`); `hydrateSpec`
  fills all new fields on older rows (backward-compatible).
- **Registry Validation (§7)** — `FeatureRegistryValidator` (pure, deterministic, sorted): duplicate ids, missing
  dependencies, invalid compatibility, circular dependencies/bundles, invalid constraints, invalid lifecycle,
  invalid cost profiles, missing documentation (errors fail validity; warnings do not) + `ValidateRegistry` use case.
- **Governance Rule (§5)** — new BLOCK check **FF-FR-01**: no service/app outside `services/feature-registry` may
  declare a Feature/Bundle/Group/CapabilityGraph class or publish a `feature_registry.*` event.
- **Architecture Gate (§6)** — new dependency-cruiser error rule **feature-definitions-only-via-registry**: no module
  outside `services/feature-registry` may import its `domain`/`application`/`infrastructure`; access only via the
  `@platform/feature-registry` public port or the Registry Engine.
- **Taxonomy Freeze (§9) + Permanent Freeze (§10)** — codified in **ADR-0028**.

## 4. Ownership verification

No ownership moved. Feature Registry owns all the above (definitions/metadata). Licensing still owns plans/
subscriptions/entitlements (and _enforces_ constraints). Usage owns resources (and _measures_ constraints). Feature
Flags own runtime flags. Constraints deliberately split define/enforce/measure across the three owners with no
duplication.

## 5. Architecture verification

Additive, multi-tenant, versioned (immutable spec history + optimistic lock), replay-safe, outbox-ready,
deterministic, analytics-compatible. Two permanent freeze gates now enforce the boundary. `pnpm arch`: 0 violations
(1158 modules) with the new rule active.

## 6. Runtime verification

`createPlatformRuntime().boot()` starts **37** modules (unchanged); feature-registry boot-verification unchanged
(12 canonical events, fail-closed). Runtime module test: 12 passing.

## 7. Typecheck

`pnpm typecheck` (turbo): **71/71 packages successful.**

## 8. Tests

`@platform/feature-registry` **28** (8 domain + 6 capability-graph + 6 validator + 8 e2e incl. metadata + validation).
Regression: runtime 12, licensing 10, registry 10, usage 10. All passing.

## 9. Governance

`node scripts/governance/run.mjs`: **0 blocking / 0 warnings**, including the new **FF-FR-01 feature registry
ownership (frozen)** check.

## 10. Architecture gates

`pnpm arch`: **0 violations** (1158 modules, 4602 dependencies), including **feature-definitions-only-via-registry**.

## 11. Duplication

`jscpd`: **2.41% tokens** / 2.62% lines (threshold < 3.2%).

## 12. Freeze verification

- ✅ **Ownership frozen** — governance FF-FR-01 blocks any feature/bundle/capability declared outside the Feature
  Registry (verified passing: only `services/feature-registry` declares them).
- ✅ **Access frozen** — dependency-cruiser blocks any import of Feature Registry internals from other contexts;
  access is only via the public port or the Registry Engine (verified: 0 violations).
- ✅ **Taxonomy frozen** — the 12-level hierarchy (Feature → … → Analytics Metadata) is fixed; new levels require a
  new ADR (ADR-0028).
- ✅ **Additive-only future** — new definitions/metadata/instances remain possible and are validated deterministically;
  structural change requires an ADR superseding ADR-0028.
- ✅ Public-API and event-contract governance ratchets (FF-API-01 / FF-EVT-01) guarantee no existing export or event
  is removed/renamed.

**The Feature Registry is permanently frozen and is the single source of truth for all future platform capabilities.**

## 13. Deferred work

Admin HTTP surface for metadata/validation/bundles/graph (controller methods exist; routes/OpenAPI pending); YAML/
registry-package import formats (JSON shipped; plug in via providers); external RegistryResolver adapters; live-
Postgres apply of prior additive migrations (integration gated).
