# ADR-0027 — Feature Registry, Registry Engine & EntitlementGuard (Enterprise Control Plane)

- **Status:** Accepted
- **Date:** 2026-07-14
- **Phase:** P1.1 — Enterprise Control Plane
- **Supersedes/relates:** extends ADR-0018 (Licensing & Plans — §Part-2 FeatureDefinition owner), ADR-0055 (Registry
  Engine, per the Architecture Freeze), ADR-0008 (tenancy), ADR-0002/0003 (ports/tx). Realises the P1 "Feature
  Registry + entitlement enforcement + usage registry" items of `ENTERPRISE_MASTER_ROADMAP_V1.md` and the
  Engine/Registry-kernel intent of `PLATFORM_ARCHITECTURE_FREEZE.md`.

## Context

Review v2 identified the platform's #1 ownership gap: **"feature" was fragmented across three owners** — developer
flags (`feature-flags`), merchant capabilities/overrides (`licensing`), and a never-built Feature Library. There was
**no single owner of a `FeatureDefinition`**, so nothing could authoritatively answer "what capabilities exist and
what does each require". In parallel, the designed `EntitlementGuard` (ADR-0018 addendum-2 §E) was **never wired**, so
create-paths were unenforced; and the canonical `UsageResource` set was a **bare enum**, not a governed registry.

Implementation exposed one genuine architectural decision the frozen architecture did not yet pin down: **where the
enforcement point (PEP) lives relative to the decision point (PDP), without a bounded context importing another.**

## Decision

1. **Registry Engine (`@platform/registry`, Platform Kernel).** A reusable, versioned, tagged, metadata-carrying
   registration primitive with a uniform lifecycle (`draft→active→deprecated→retired`) and discovery. Pure
   infrastructure — no business logic, depends on no bounded context. Every registry composes it (ADR-0055). The
   Usage Registry is the first concrete consumer.

2. **Feature Registry bounded context (`@platform/feature-registry`, schema `feature_registry`).** Owns the
   `FeatureDefinition` aggregate: versioned-immutable versions (same discipline as `licensing.PlanVersion`),
   category, visibility, dependencies, required plans/permissions/capabilities, deprecation, replacement, and soft
   removal. It **owns feature *definitions* only — never feature state, subscriptions, or developer flags.** Emits
   canonical `feature_registry.feature.*` events over the outbox.

3. **Usage Registry (`@platform/usage`).** The canonical registry of billable resources, built on the Registry
   Engine. Every billable capability resolves a `UsageResourceDefinition` (unit/category/billability) through it
   before metering, replacing the bare enum. Additive: `MEDIA` and `WORKFLOW` resources added; the wire `resource`
   field stays a string.

4. **EntitlementGuard (`@platform/entitlement`, Platform Kernel) — PEP/PDP split.** The guard is the **enforcement
   point**: it wraps command execution, denies fail-closed, and is deterministic, replay-safe and idempotent (holds
   no state, performs no writes). The **decision** stays in Licensing's `EntitlementResolver` (Platform Override →
   Merchant Capability → Subscription → Feature Flag → Developer Override). The guard depends only on an
   `EntitlementPort`; the concrete `CompositeEntitlementPort` (Feature Registry availability × Licensing decision) is
   assembled at the **composition root** with function-injected collaborators, so **no bounded context imports
   another** (D-002 preserved).

## Consequences

- One authoritative owner of "what a capability is and requires"; flags/capabilities/entitlements now compose rather
  than compete. Enterprise monetization (plan-gating, metered billing, marketplace app licensing, AI credits) has a
  single subject to reference.
- The Registry Engine makes every future registry (Provider, Prompt, Schema, …) configuration, not a subsystem.
- Enforcement is now a wireable seam; the composition root joins registry availability + licensing decision without
  violating context isolation.
- Deferred (see report): admin HTTP CRUD surface for Feature Registry; wiring the `CompositeEntitlementPort` into the
  live `apps/admin`/`apps/runtime` composition against the real Licensing controller; per-dependency compatibility
  resolution across the feature graph.
