# ADR-0020: Unified Index Engine — one shared searchable projection, no duplicated indexing

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.8 — design only)
- **Affected documents:** 03 (bounded contexts — Search/Recommendations), 22 (context map);
  platform/04 (search & recommendation engine), platform/02 (rule engine), arch 10A (analytics), arch
  18/ADR-0015 (feed engine), ADR-0016 (intelligence pattern), D-055 (recommendations/merchandising),
  Sprint 2.5 (AI). Design detail in
  `docs/implementation/SPRINT_2_8_SEARCH_INVENTORY_FEED_V2_DESIGN.md`.

## Context

Sprint 2.8 designs Search & Discovery, Inventory Intelligence, and Feed Engine V2, with a **critical
architectural rule**: create **ONE shared Index Engine** — the single searchable projection powering
Search, Recommendations, Similar Products, AI Search, Merchandising, Dynamic Collections, Cross/Up-sell
and (for eligible reads) the Feed engine — with **no duplicated indexing engines and no duplicated
search storage.**

platform/04 (CONTRACT) already establishes: hybrid retrieval (**OpenSearch** lexical + **pgvector**
semantic) fused by a learned **ranker**; the **Search** context owns "the OpenSearch index (read
model)"; **Recommendations** owns "models, embeddings"; both consume catalog/inventory via CDC; no
cross-context FK; index rebuildable from source. The Sprint-2.8 rule sharpens this into an explicit
single-projection mandate that spans more consumers (adds AI Search, Merchandising, Dynamic Collections,
Feed) — so it deserves a pinned ADR.

## Decision

**We will build ONE Unified Index Engine — a single CDC-fed read-model projection — owned by the Search
context** (`@platform/search`, OpenSearch index + pgvector embeddings; config in schema `search`). **No
new context** (Search is arch-03-sanctioned); the ADR pins the shared-projection rule.

1. **Single projection, indexed once.** A change in a source context is projected into the index **once**
   via CDC (arch 03 §2.5). The index carries the Part-2 field set: products/variants/categories/
   collections/brands, availability + warehouse availability (Inventory), price + promotion (Pricing/
   Promotions), popularity/CTR/conversion/views/purchases/ratings (Analytics signals), media/SEO/GEO/
   entity metadata, embeddings + AI metadata, customer-segment affinities, markets/languages, search
   tokens. **No consumer builds its own index.**
2. **Consumers query the same projection:** Search (lexical + facets + typo/synonyms/pins/boosts),
   Recommendations (D-055 — ranking models/embeddings **over** the shared index; Recommendations owns
   the models, Search owns the index — platform/04 §3), Merchandising (Rule Engine, platform/02, over
   the index), AI Search/Copilot (Sprint 2.5), Dynamic Collections (rules over the index), and the Feed
   engine (ADR-0015) for the read-model fields it already consumes. **No duplicated indexing or storage.**
3. **Read-model only.** The index **never mutates a source context** (arch 03 §2.5); it is rebuildable
   from source by CDC replay; source contexts remain the owners.
4. **Hybrid + governed:** lexical (OpenSearch) + semantic (pgvector) + learned ranker (platform/04);
   merchandising rules via the shared Rule Engine (platform/02 §5, owned by the consuming context);
   personalization via Customer 360; experiments via Experimentation (ADR-0014); AI via the AI Platform
   (Sprint 2.5, **proposes-only**). Inventory-aware ranking (out-of-stock demotion) + graceful
   degradation (semantic/personalization failure → lexical/popularity) per platform/04.
5. **Merchant search config is the one Search-owned write side:** synonyms, redirects, pins, boosts,
   demotions, facet/sort config, zero-result rules — editable, versioned, audited.

## Consequences

- **Positive:** one indexing pipeline (no duplicated indexing/storage/drift — the exact rule), one
  consistent relevance layer across search/recs/merchandising/AI/feed, index rebuildable from source,
  and clean ownership (Search = index, Recommendations = models over it). Adding a consumer or a field
  is additive — no new pipeline.
- **Negative / trade-offs:** the index is inert until the CDC read models (G-8) + OpenSearch/pgvector
  are wired (named dependencies); index freshness = CDC lag (bounded, monitored); a single projection
  must serve many query shapes (mitigated by materialized sub-views + the hybrid retriever).
- **Follow-ups:** doc 22 gains a `Search` row (index owner) + notes the shared-projection rule; the CDC
  index pipeline + OpenSearch/pgvector wiring are deferred build milestones; changing the hybrid-
  retrieval/ranker model or the single-projection rule requires an ADR (platform/04 + this ADR).

## Alternatives considered

- **Separate index per consumer** (Search index, Rec index, Feed index, Merchandising index) — rejected:
  duplicated indexing + storage + relevance drift — precisely what the sprint forbids; also multiplies
  CDC pipelines and cost.
- **Each context builds its own projection from raw events** — rejected: N re-implementations of the
  same projection; the Search context owns the one index, others consume it.
- **Recommendations owns the index** — rejected: platform/04 assigns the index read model to Search and
  the models/embeddings to Recommendations; the split stands (Search = index, Rec = ranking over it).
- **A new "Index/Discovery" bounded context** — rejected: Search (arch 03/platform-04) already owns the
  index read model; a new context would duplicate that ownership.
