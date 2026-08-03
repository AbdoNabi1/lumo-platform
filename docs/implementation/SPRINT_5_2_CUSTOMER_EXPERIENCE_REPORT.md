# Sprint 5.2 — Customer Experience Platform (Implementation Report)

**Date:** 2026-07-13 · **Contexts:** `services/{reviews,search,recommendations}` · **Status:** Delivered, gates green

## 1. Rule 1 findings — what already existed

Recon (glob + grep across `services`, `packages/db`, ADRs, events catalog) confirmed **none** of the three
contexts existed: no `services/reviews|search|recommendations`, no `Review`/`SearchIndex`/`RecommendationModel`
aggregate, no `reviews|search|recommendations` Prisma schema, no producer events for any of them.

Relevant existing architecture:

- **ADR-0020 (Status: Proposed) — Unified Index Engine.** Sanctions a **Search** context (`@platform/search`,
  schema `search`) owning "the OpenSearch index (read model)" + merchant config (synonyms/pins/boosts), and
  **Recommendations** owning "models over the shared index." OpenSearch + pgvector are named **deferred build
  milestones** ("the index is inert until the CDC read models + OpenSearch/pgvector are wired").
- **ADR-0014 (Status: Proposed).** Tentatively placed **reviews** (and wishlist) under a future `social`
  context ("contract only; deferred").

### Architecture-conflict evaluation (Stop Condition)

**No genuine blocking conflict.** Search and Recommendations were built to ADR-0020's exact ownership split
(**Search = the one index/config; Recommendations = models + relationship sets over it**). Consistent with
ADR-0020's "inert until wired" note, the production OpenSearch/pgvector backend is reached through an
**OpenSearch-agnostic `IndexProviderPort`** (in-memory adapter shipped; async indexing) — **no duplicate index
engine was built.** Reviews-vs-Proposed-`social` (ADR-0014) mirrors the Wishlist/5.1 resolution: the ADR is only
_Proposed_ and no `social` context exists, so a dedicated `reviews` context collides with no implemented
ownership. **Flagged, not worked around;** canonical 3-segment names used. All non-conflicting parts built in full.

## 2. What was added (all three, full stack)

| Context                                           | Aggregate + highlights                                                                                                                                                                                                                                                                                                                                                                                            | Events                                                  | Ownership honored                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Reviews** (`@platform/reviews`)                 | `Review` (pending→published→rejected/flagged→removed) + `Rating`/`ReviewMedia`/`ReviewResponse` VOs + `ReviewVote`/`ReviewModeration` entities. Ratings, verified-purchase flag (decided by **OrdersPort**), helpful/unhelpful votes (one-per-customer), abuse reports (auto-flag at threshold), merchant response, review media. **Replay-safe moderation** (deduped by `actionId` + `ProcessedModerationStore`) | 8 (`reviews.review.*`)                                  | Never modifies products (product/customer refs only); Orders determines verified purchases |
| **Search** (`@platform/search`)                   | `SearchIndex` (active→rebuilding→disabled) owning synonyms, facet/sortable fields, autocomplete suggestions + document count. `SearchDocument`/`Synonym`/`SearchSuggestion` VOs. **Async indexing** of product **snapshots** via the provider port (idempotent upsert/delete); merchant synonyms/suggestions; **query logging** (`search.query.logged` for analytics)                                             | 9 (`search.index/document/synonyms/suggestion/query.*`) | Owns indexing only; indexes snapshots; Catalog is the source of truth; never owns products |
| **Recommendations** (`@platform/recommendations`) | `RecommendationModel` (draft→training→active→retired) + `RecommendationStrategy` VO (related / frequently_bought_together / recently_viewed / personalized / trending / popular / similar) + `RecommendationSet` (anchor → scored product refs). **Event-driven** generation (`ProcessedInteractionStore` → replay-safe); regenerate is idempotent by anchor                                                      | 6 (`recommendations.model/set.*`)                       | Owns no products; stores **relationships only** (Catalog refs) over the shared index       |

Shared plumbing reused verbatim (no duplication): `@platform/domain` kernel, `@platform/messaging`
outbox/translator/event-bus, `@platform/repository` UoW seam, `@platform/db` Prisma outbox + `PrismaUnitOfWork`,
the in-memory/Prisma composition-root pattern, `present()` presenter, the admin `guarded()` facade + `AdminGuard`,
the runtime `RuntimeModule` boot-verification pattern. Every requirement met: multi-tenant, optimistic locking,
versioned aggregates, JSONB read-model rows, outbox-ready, analytics-compatible (canonical events), replay-safe
(moderation / interaction dedup), idempotent where required (create-by-key, upsert-by-anchor/term/productRef).

## 3. Ownership verification (mission rules) — enforced by `pnpm arch` (0 violations)

Catalog owns products ✔ (all three reference product refs only). Orders determine verified purchases ✔
(`OrdersPort.hasPurchased`). Reviews never modify products ✔ (no write port to Catalog). Search never owns
products ✔ (indexes snapshots via `IndexProviderPort`). Recommendations never own products ✔ (relationship sets
only). Analytics consumes events ✔ (canonical events; query-log events). No context duplicates Catalog ✔. No
context calculates pricing ✔. No context modifies orders ✔. Every context communicates only through ports
(`OrdersPort`/`IndexProviderPort`/`Processed*Store`) and events ✔.

Architecture rules honored: **search indexing is asynchronous** (provider port) ✔; **recommendations are
event-driven** (interaction-event consumption, replay-safe) ✔; **reviews moderation is replay-safe** ✔.

## 4. Verification (all green)

- **Typecheck:** reviews, search, recommendations, `apps/admin`, `apps/runtime` — **0 errors**.
- **Tests:** reviews **8**, search **7**, recommendations **7**; admin **19**, runtime **20** (21 modules; sorted-name + length assertions updated).
- **Architecture (`pnpm arch`):** **0 violations** (1060 modules).
- **Governance (`pnpm governance`):** **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass for all three); knowledge index regenerated.
- **Duplication (`jscpd`):** **2.81% tokens** (< 3.2% threshold).

## 5. Deferred work

- **ADR-0014/0020 reconciliation.** ADR-0014 (Proposed) placed reviews under a future `social` context; ADR-0020
  (Proposed) pins the Search/Recommendations index ownership. ADR updates to record the delivered ownership
  (dedicated `reviews`; Search=index/Recommendations=models) are deferred to the architecture track.
- **OpenSearch + pgvector backend.** Per ADR-0020 these are deferred build milestones; Search ships the domain +
  config + an in-memory `IndexProviderPort`. Wiring the CDC pipeline + hybrid backend is a later phase.
- **CDC projection into Search / interaction feed into Recommendations.** The snapshot-indexing and
  interaction-generation use cases are built and exposed; the CDC/worker subscriptions that drive them from
  source-context events are a runtime-worker wiring milestone.
- **Shared testing-adapters kit.** The per-context in-memory UoW/presenter/repository boilerplate now repeats
  across 21 contexts; a `@platform/testing-adapters` package would retire the recurring (still sub-threshold)
  jscpd pressure. Non-blocking.
