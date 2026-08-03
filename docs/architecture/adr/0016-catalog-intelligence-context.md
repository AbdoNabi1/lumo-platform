# ADR-0016: Catalog Intelligence — a read-model-first advisory context over the Feed engine

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 1.7 — design only)
- **Affected documents:** 03 (bounded contexts), 10 (analytics/feed engine), 18 (product-feed spec),
  22 (context map), growth/04 (event health center); ADR-0015 (Feed engine). Design detail in
  `docs/implementation/SPRINT_1_7_CATALOG_INTELLIGENCE_DESIGN.md`.

## Context

Sprint 1.7 asks for a **Marketing Intelligence Layer** on top of the Feed engine: continuously score
catalog/product/channel health, classify ad-readiness, explain each issue (problem → reason → fix →
expected improvement), generate optimization suggestions, and show trends — to maximize product
approval rate across Meta/Google/TikTok/Snap/Pinterest/Microsoft. Explicit constraints: **never
duplicate Feed-engine rules, never modify Catalog, never own external validation logic; suggestions
are advisory only (no auto-apply).**

Grounding in the frozen architecture (same discipline as ADR-0014/0015):

- **Feed engine (doc 18 §12/§14, ADR-0015) already owns** raw feed **validation**, per-item
  **diagnostics** (code/field/message + *suggested fix*), and an operational **health dashboard**
  (approval status, coverage, item-state counts). This layer must **consume** that output, not re-run it.
- **Analytics (arch 03, doc 10A) owns** materialized aggregates/**trends** in ClickHouse, derived via
  CDC from the event log — the natural home for health/approval **trend** read models.
- **growth/04 (Event Health Center)** is the platform's precedent for a "health center": ClickHouse-
  derived, per-platform, diagnostics→remediation, redrive/replay — but it monitors **tracking-event
  delivery**, a different domain than catalog/product quality.
- **Marketing (arch 03)** owns campaigns/segments/automations — a different concern; this capability
  must **not** be folded into it (name collision + wrong language).

The gap: catalog-quality **scoring**, **readiness classification**, **optimization-suggestion
lifecycle**, and the **merchant advisory** surface have **no existing owner**. Unlike syndication
(ADR-0015) which already had the Feed engine, this capability genuinely lacks a home.

## Decision

**We will add a new, deliberately-thin bounded context: `Catalog Intelligence`** (the sprint's
"Marketing Intelligence Layer"; named to avoid collision with the arch-03 **Marketing** context).
Package `@platform/catalog-intelligence`, schema `catalog_intel`. It is **read-model-first + advisory**:

1. **Read side (the bulk) = CDC-fed read models** (arch 03 §2.5, growth/04 precedent). Health scores
   (product/channel/catalog), readiness, diagnostics rollups, and trends are **derived, recomputable**
   projections over Feed-engine diagnostic events + catalog/pricing/inventory/media projections —
   materialized in the Analytics/ClickHouse plane (trends) + a Postgres read store (current state).
   **Never authoritative write-side state.**
2. **Write side (minimal) = two aggregates only:**
   - **`HealthProfile`** — per-tenant/channel **scoring configuration**: dimension weights, required-
     attribute set per channel, readiness thresholds. This is **how to weight Feed-engine output**,
     **not** validation rules (those stay in the Feed engine — no duplication).
   - **`OptimizationSuggestion`** — advisory lifecycle: `generated → dismissed | resolved | expired`,
     carrying problem/reason/suggested-fix/expected-improvement. **Advisory only — never mutates
     Catalog; never auto-applies.**
3. **Consumes, never owns:** it reads Feed-engine diagnostics (`feed.*` events incl. additive
   `feed.issue.detected` / `feed.issue.resolved`) and the CDC projections read-only. It **does not**
   re-run feed validation, **does not** write Catalog/Feed-engine state, and **does not** own external
   channel approval logic (channel disapprovals arrive via the Feed engine / Integrations Hub; this
   context only aggregates/scores them).
4. **Events are context-owned (`catalog_intel.*`)** — tenant-aware, PII-free, outbox-driven. The
   requested `catalog.health.*` / `product.health.*` are **corrected** to `catalog_intel.*` (using
   `catalog.*` would mis-attribute to the Catalog context — ADR-0001/D-002/arch 22 §2).
   `feed.issue.detected` / `feed.issue.resolved` are **Feed-engine** events (additive to ADR-0015),
   consumed here.
5. **AI is extension points only** (§11): `AiSuggestionProvider` ports (title/description/category/
   GTIN/attribute/SEO/image analysis) — **interfaces, no implementation, no model, no inference**.
6. **No new admin UI** (net-new surface → approval, growth/04 §8); admin **commands + read APIs**
   only; "retry validation" **delegates** to the Feed engine's `ValidateFeed`.

## Consequences

- **Positive:** clear ownership of a capability no context had; the Feed engine keeps validation
  ownership (consumed via events — its ownership is untouched, per the sprint constraint); Catalog is
  never modified (read-only + advisory); trends reuse the existing Analytics/ClickHouse plane rather
  than a bespoke pipeline; AI slots in behind ports later without a redesign.
- **Negative / trade-offs:** a new context is real surface — mitigated by keeping it read-model-first
  (only two small write aggregates). Depends on **Feed-engine diagnostic events + CDC read models
  (G-8)** that are not built yet — scoring is inert until they exist (named dependency, never faked).
  Scoring **weights** are a merchant-tunable judgment surface (`HealthProfile`), versioned to stay
  auditable.
- **Follow-ups:** doc 22 gains a `Catalog Intelligence` row (this ADR is the gate); `feed.issue.*`
  added to ADR-0015's event set; events land in doc 20 §1.1 with their translators (not now); the
  ClickHouse trend read models + AI providers get their own build milestones/ADRs.

## Alternatives considered

- **Extend the Feed engine with scoring/suggestions** — rejected: the sprint forbids modifying Feed-
  engine ownership and mixing the export/validation domain with the advisory/scoring domain (different
  language, different change cadence); the Feed engine stays the *producer* of diagnostics, this
  context the *consumer*.
- **Fold into Analytics** (the growth/04 "extends Analytics" precedent) — partially adopted: the
  **trend read models do** live in the Analytics/ClickHouse plane. But Analytics is read-only and has
  no home for the advisory **write-side** (`HealthProfile`, `OptimizationSuggestion` lifecycle), so a
  thin owning context is still needed. (If you prefer zero new contexts, the fallback is: read models
  in Analytics + the two write aggregates as an additive Analytics module — offered but not
  recommended, as it blurs Analytics' read-only shape.)
- **Fold into the Marketing context** — rejected: Marketing owns campaigns/segments; catalog-quality
  scoring is a different bounded language and the name would collide.
- **`catalog.*` / bare `optimization.*` event names** (as requested) — rejected: mis-attributes
  ownership; corrected to `catalog_intel.*` (and `feed.issue.*` to the Feed engine).
