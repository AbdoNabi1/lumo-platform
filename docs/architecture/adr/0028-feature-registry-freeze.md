# ADR-0028 — Feature Registry Freeze (Permanent Platform Capability)

- **Status:** Accepted
- **Date:** 2026-07-14
- **Phase:** P1.1.2 — Feature Registry Finalization
- **Relates to:** ADR-0027 (Feature Registry + Registry Engine + EntitlementGuard), ADR-0018 (Licensing), ADR-0008
  (tenancy). Implements the freeze intent of `PLATFORM_ARCHITECTURE_FREEZE.md` for this context.

## Context

The Feature Registry (ADR-0027) plus its P1.1.1 hardening is now the single source of truth for every platform
capability: `FeatureDefinition`, `FeatureVersion`, `FeatureGroup`, `FeatureBundle`, `CapabilityGraph`, compatibility,
AI/discovery metadata. P1.1.2 completes it with lifecycle policies, constraints, cost profiles, documentation and
analytics metadata, plus deterministic registry validation. To prevent architectural drift — features/bundles/
capabilities being re-invented inside other contexts — the structure must be **frozen**.

## Decision

**The Feature Registry is FROZEN.** Its ownership, hierarchy, bundles, capability graph, and registry architecture
are permanent. Future work may only **add** definitions, metadata, and feature instances; it may **never** redesign
ownership, hierarchy, bundles, the capability graph, or the registry architecture. Any structural change requires a
new ADR that explicitly supersedes this one.

**Frozen taxonomy (no new hierarchy level without a new ADR):**
Feature → Feature Group → Feature Bundle → Capability Graph → Compatibility → Constraints → Cost Profile →
Documentation → AI Metadata → Discovery Metadata → Lifecycle → Analytics Metadata.

**Frozen ownership:** Feature Registry owns FeatureDefinition/Version/Group/Bundle/CapabilityGraph/Compatibility/
AI-Metadata/Discovery-Metadata/Constraints(definitions)/CostProfile/Documentation/Analytics-Metadata. Licensing owns
Plans/Subscriptions/Entitlements (and **enforces** constraints). Usage owns Usage Resources (and **measures** them).
Feature Flags own Runtime Flags. No ownership moves.

**Enforcement (two permanent gates):**

1. **Governance FF-FR-01** (`scripts/governance/run.mjs`): no service/app other than `services/feature-registry`
   may declare a `FeatureDefinition`/`FeatureBundle`/`FeatureGroup`/`CapabilityGraph` class or publish a
   `feature_registry.*` event. Blocking.
2. **Architecture rule `feature-definitions-only-via-registry`** (`.dependency-cruiser.cjs`): no module outside
   `services/feature-registry` may import its `domain`/`application`/`infrastructure` internals. Access is only via
   the `@platform/feature-registry` public port (barrel) or the Registry Engine (`@platform/registry`). Error.

## Consequences

- The Feature Registry can be relied upon as the stable spine for Licensing, Billing, Marketplace, AI, Platform
  Console, and every future phase — its shape will not change underneath them.
- New capability _metadata_ remains additive and cheap (validated by the deterministic `FeatureRegistryValidator`).
- Attempts to fork feature/bundle/capability concepts elsewhere fail the governance and architecture gates by
  construction.
- Any genuinely new structural need is a deliberate, ADR-gated event — not an incidental refactor.
