# ADR-0014: Product Experience & Growth layer — context placement (no new bounded context)

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 1.5 M1 — architecture only)
- **Affected documents:** 03 (bounded contexts), 21 (experimentation & CRO), 22 (context map), 25
  (theme & storefront); growth/01, growth/02, growth/06, growth/07; platform/04; Prisma schemas
  (additive, later milestone). Supersedes the context-mapping section of
  `docs/implementation/SPRINT_1_5_PRODUCT_EXPERIENCE_DESIGN.md` (revised in the same change).

## Context

Sprint 1.5 introduces a Product Experience & Growth (CRO) layer: configurable product-page
experience, cart/checkout experience, upsell/cross-sell, recommendation configuration, badges, trust
blocks, product layout + blocks, feature flags, and A/B testing. The request asked whether this
requires **new bounded contexts** (candidates floated: "Storefront Configuration", "Experimentation",
"Recommendations").

Grounding this in the current, frozen architecture is decisive:

- **arch 03 (CONTRACT) already enumerates the owning contexts.** Catalog already owns
  "bundles, upsell/cross-sell relations"; **Content (CMS)** owns "pages, sections, reusable sections,
  landing pages" (`cms` schema); **Experimentation** owns "experiments, variants, assignments,
  feature flags" (`experiment` schema); **Checkout** owns "checkout sessions, **flow definitions**";
  **Recommendations** owns "models, embeddings" (pgvector); **social** owns wishlist/reviews.
- **The Growth/Platform specs (CONTRACT) already assign these responsibilities:** growth/02 places the
  product layout builder (`layout_template`/`layout`/`section`/`block_instance`/`version`/`assignment`)
  in the **content** context; growth/01 + growth/06 place experiments + flags in **Experimentation**
  behind one deterministic assignment engine; growth/07 states each commerce module "is its own
  bounded context or a clean extension of one"; platform/04 places recommendation compute in
  **Recommendations**/**Search**.
- **`@platform/feature-flags`** already declares Experimentation as its future production source; its
  `FeatureFlags`/`EvaluationContext` ports are public and must not change.
- arch 03 rule: _adding/merging/splitting a bounded context requires an ADR._ The forcing question is
  therefore whether any responsibility here **lacks** a home — and none does.

## Decision

**We will add no new bounded context.** The Product Experience & Growth layer is realized entirely
within contexts already sanctioned by arch 03, plus additive extensions. Specifically:

1. **Placement (each responsibility → existing context):**

   | Responsibility (Sprint 1.5 §)                                                                                                             | Owning context (arch 03)                    | Additive?                                               |
   | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------- |
   | Product layout builder + product blocks (§11, §12)                                                                                        | **Content/CMS** (`cms`)                     | new aggregates in an existing context                   |
   | Store-wide storefront experience settings: cart behavior (§5), product-experience defaults (§4), badge/trust **display** config (§9, §10) | **Content/CMS** (theme/storefront settings) | new aggregate                                           |
   | A/B testing (§14) + feature flags (§15)                                                                                                   | **Experimentation** (`experiment`)          | new aggregates in an existing context                   |
   | Upsell/cross-sell **relations** (§6, §7) + **bundles** + **badge/safety-cert assignment** (§9)                                            | **Catalog** (`catalog`)                     | additive aggregates (already Catalog-owned per arch 03) |
   | Checkout experience: one-page/multi-step/guest/express/quick (§13)                                                                        | **Checkout** flow definitions               | additive                                                |
   | Recommendation providers (§8) incl. best-seller/FBT/similar/recently-viewed/also-bought/highest-rated/most-viewed/AI                      | **Recommendations** (+**Search**)           | **contracts/ports only**; compute deferred              |
   | Wishlist toggle (§4) — list data                                                                                                          | **social**                                  | contract only; deferred                                 |

2. **Configuration is data — flag-gated, versioned.** Every experience/module is either a page-builder
   block/section (Content) or a settings/rule record, sits behind a feature flag with an instant kill
   switch (growth/01 §6, growth/06 §6), and is versioned with rollback (growth/02 §7). Nothing here is
   a code deploy to launch/stop.

3. **Presentation and product truth stay separated (ADR-0001 / arch 03 §2).** Catalog owns
   product-intrinsic data (relations, bundles, safety certs); Content owns composition/presentation;
   Experimentation owns which variant a subject sees. Blocks reference catalog/pricing/inventory
   **by id** (bare `*_id`, resolved from read models later) — never embed or FK another context.

4. **Experimentation is the production source for the existing flag port.** A new adapter implements
   the unchanged `@platform/feature-flags` `FeatureFlags` port against the Experimentation
   `FeatureFlag` aggregate. The port and `EvaluationContext` are **not** modified (no public-contract
   change). Deterministic edge assignment (arch 21 §2) means **no `assignments` command table** — the
   hot path never reads Postgres; assignment/exposure are tracking events (arch 16 / doc 20).

5. **No new admin UI.** Operator controls bind to the existing **frozen** screens (A/B testing,
   Feature flags, Upsells, Cross-sells, Page builder — growth/01/02/06 frozen-UI notes). Any net-new
   editor/surface is a separate **UI-approval** dependency (`../ui/`), explicitly out of this layer.

6. **Commands only; read/render deferred.** This layer delivers the command side + contracts.
   Storefront rendering and CQRS read models (arch 03 §2.5, doc 25 §3) are out of scope; the config is
   inert (write-only) until the storefront/read-model phase consumes it. Statistical **compute**
   (sequential p-values, SRM, winner detection — arch 21 §7) and recommendation **compute** are
   likewise deferred — their rules/ports are defined now; no fabricated numbers or recs.

## Consequences

- **Positive:** zero context proliferation; every artifact lands additively in a context arch 03
  already sanctions, so nothing in doc 03 changes and extraction boundaries stay intact. Conforms to
  arch 21/25 and growth/01/02/06/07 + platform/04 without reinterpreting them. The feature-flag port
  is untouched. Catalog/Checkout gain only additive aggregates.
- **Negative / trade-offs:** the config layer produces **no visible value until the storefront +
  read models ship** (accepted — this is the command-side foundation). Content/CMS, Experimentation,
  and Recommendations are defined in arch 03 but **not yet implemented in code** (only the 9 Phase-1
  contexts exist), so this layer stands up three previously-unbuilt contexts — a real amount of new
  surface, sequenced across milestones (see the design doc §20).
- **Follow-ups:** doc 22 gains rows activating Content/CMS + Experimentation + Recommendations
  (this ADR is the gate); events land in doc 20 §1.1 **only** when their translators are implemented
  (not in M1); additive Prisma migrations land with each context's persistence milestone; a future
  ADR governs recommendation-compute and the statistical engine when their read models exist.

## Alternatives considered

- **A new "Storefront-Configuration" bounded context** (floated in the prior design draft) — rejected:
  arch 03 already assigns product-page composition/blocks to **Content/CMS**, checkout flow to
  **Checkout**, and relations/bundles to **Catalog**. A new context would duplicate ownership,
  contradict arch 03, and violate "no unnecessary contexts." Its only genuinely homeless piece —
  store-wide storefront _settings_ — is a natural Content/CMS (theme-settings) aggregate, not a
  context.
- **A single "Growth" mega-context** — rejected: growth spans Experimentation × Content × Catalog ×
  Recommendations with different change cadences and languages; growth/07 §4 explicitly requires each
  module to be its own context or a clean extension, communicating by events with no cross-context FK.
- **Metafields (ADR-0011) for custom badges / arbitrary block settings** — rejected for now: ADR-0011
  governs the metafield rollout on its own timeline; this layer uses **typed** models and does not
  pre-empt it. Custom blocks use the page-builder Custom-HTML/Custom-component path (growth/02),
  gated by the plugin system (arch 11).
- **Changing the `FeatureFlags` port to carry targeting** — rejected: the port stays frozen; future
  per-store/plan/tenant/user targeting is stored on the `FeatureFlag` aggregate and evaluated by the
  Experimentation adapter, which already buckets on `subjectId` — no public-contract change.
