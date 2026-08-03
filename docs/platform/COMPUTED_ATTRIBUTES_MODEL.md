# Computed Attributes Model — Computed Attributes Engine (Phase 6.4)

> **Status: IMPLEMENTED.** Part of the Customer 360 context (`services/customer-360`,
> `@platform/customer-360`) — same package as the Identity Engine (Phase 6.1), the Profile Engine
> (Phase 6.2), and the Session Stitching Engine (Phase 6.3), per
> [22-context-map.md](../architecture/22-context-map.md) row 35 and D-058: "later Phase 6.x work
> (Profile, Timeline, Segments, Audiences) extends this same context, not a new one." See
> [03-CUSTOMER_360_SPEC.md](03-CUSTOMER_360_SPEC.md) for the full context,
> [IDENTITY_MODEL.md](IDENTITY_MODEL.md) for the Identity Engine this reuses,
> [CUSTOMER_PROFILE_MODEL.md](CUSTOMER_PROFILE_MODEL.md) for the Profile Engine this reads facts
> from, and [SESSION_MODEL.md](SESSION_MODEL.md) for the Session Stitching Engine this reads journey
> state from.

## 1. What this is, and what it deliberately is not

The Computed Attributes Engine answers one question: **given everything already known about a
person, what derived facts (scores, tiers, flags, segments) follow from a rule set, and can we prove
why?** It does **not** implement its own condition language — every rule is a
`RuleSet<AttributeValue>` evaluated by `@platform/rules`/`@platform/expression` (ADR-0053), the
platform's one and only expression kernel — and it does **not** re-derive identity resolution,
profile field values, or session/journey state; it reads all three through the Identity/Profile/
Session Engines' own read APIs (`ResolveIdentity`, `GetCustomerProfile`, `GetJourneyState`), never a
second implementation of any of them.

## 2. The two ledgers plus one cache, plus one configuration table

| Store                                           | Table                                         | Written by                                                             | Never                                                                                               |
| ----------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Attribute history** (`AttributeHistoryStore`) | `customer_360.computed_attribute_snapshots`   | `UpdateComputedAttributeProjection`, `RebuildComputedAttributes`       | updated or deleted — one row per snapshot, forever                                                  |
| **Current cache** (`AttributeStore`)            | `customer_360.computed_attribute_cache`       | same two use cases                                                     | treated as durable — it is a disposable, rebuildable projection                                     |
| **Definitions** (`AttributeDefinitionRegistry`) | `customer_360.computed_attribute_definitions` | authored configuration (seed/migration, not a use case in this engine) | evaluated as if it were per-identifier state — it is shared configuration, read by every evaluation |

This mirrors the Profile Engine's own ledger/cache split (`CUSTOMER_PROFILE_MODEL.md` §2) exactly,
with one addition: a third table for `ComputedAttributeDefinition`s. A definition is authored
configuration — edited rarely, by an operator or an admin surface — not a per-identifier projection,
so it does not get its own append-only ledger the way a customer's own facts do; it is upserted
directly, the way any configuration table in this repo is.

## 3. The rule set contract — reusing the Engine Kernel, never forking it

Per ADR-0053, `@platform/expression` is the platform's only boolean expression language and
`@platform/rules` is the only rule/rule-set evaluator built on it. A `ComputedAttributeDefinition`
(`ports/computed-attribute-definition.ts`) is:

- `id` — the definition's single stable key: the map key in `ComputedAttribute.attributes`, the
  `attributes.<id>` reference path segment another definition's own rule set uses to read this one's
  value, and the entry a dependent definition names in its own `dependencies`.
- `version` — bumped only when the rule set itself changes; carried onto every value this definition
  produces.
- `ruleSet` — a `RuleSet<AttributeValue>`. No bespoke "how do I compute this score" logic exists
  anywhere in this engine; every decision is data, evaluated by the kernel's own
  `evaluateRuleSet`.
- `dependencies` — ids of other definitions this one's rule set reads via `attributes.<id>` — the
  edges the dependency graph (§5) is built from.

`AttributeValue` (`domain/attribute-value.ts`) is a **local** type
(`string | number | boolean | null`), not a reuse of `@platform/expression`'s `Scalar` — the two are
structurally identical today for the same reason `ProfileFieldConfidence` is not a reuse of
`@platform/tracking`'s `IdentityConfidence`: coincidence of shape, not of meaning. `domain/` may
depend only on the shared kernel (`@platform/types`/`@platform/utils`/`@platform/domain`) —
dependency-cruiser's `domain-stays-pure` rule forbids importing `@platform/rules`/
`@platform/expression` there, which is exactly why `ComputedAttributeDefinition` lives in `ports/`,
not `domain/`.

## 4. Building the evaluation context

`EvaluateComputedAttribute` builds one `EvaluationContext` per evaluation, from exactly three
namespaces:

- `profile.<field>` — the identifier's **merged** profile fields, reused from `GetCustomerProfile`
  (every linked identifier's own facts unified, the Profile Merge View) — never a raw single-identifier
  read.
- `journey.<name>` — visitor journey state (`sessionCount`, `identified`, `hasCurrentSession`), reused
  from `GetJourneyState`. Only consulted when the identifier being evaluated is itself a `visitor_id`;
  resolving journey state across a whole identity cluster for a non-`visitor_id` seed (the way
  `ResolveCurrentSession` resolves sessions cross-device) is real future-phase work, not attempted
  here.
- `attributes.<id>` — already-evaluated dependency attribute values, read live from `AttributeStore`.

Every fact consulted is flattened to a scalar and recorded on the evaluation result's `inputs` map,
alongside a `contributingSources` map naming each profile fact's own `source`/`updatedAt` provenance
— the durable record explainability (§7) reads from later, not a live replay.

## 5. Dependency graph — topological order, cycle detection, incremental evaluation

`domain/attribute-dependency.ts` is pure graph theory over attribute ids — no I/O, no rule
evaluation, mirroring `session-views.ts`'s own purity discipline for a structurally similar graph
read:

- **`topologicalOrder`** (Kahn's algorithm) orders attributes so every dependency evaluates before
  its dependents. Deterministic: identical inputs always yield an identical order. **On a cycle, it
  stops and returns the exact cycle path** (`AttributeCycleError.cycle`, e.g.
  `["a", "b", "c", "a"]`) rather than a partial or best-effort order — the Phase 6.4 brief's explicit
  requirement.
- **`dependentsOf`** returns every attribute transitively affected by a change to any seed attribute,
  **including** the seeds — the mechanism behind Incremental Evaluation: `RecalculateComputedAttributes`
  narrows a run to exactly this closure, filtered against the full graph's own topological order (a
  sub-sequence of a valid topological order is itself a valid topological order for the induced
  sub-graph — no second cycle check is ever needed for the narrowed subset).

`EvaluateAttributeGraph` validates and orders whatever `definitions` it is handed (the full registry,
or a scoped subset), then evaluates + persists each node in order so a later node sees its own
dependency's freshly computed value (`AttributeStore` is what carries that value forward across
nodes in the same run — not a second, in-memory value-passing mechanism).

`RecalculateComputedAttributes` is the incremental entry point: it loads the **full** registered
graph (validating it is acyclic and free of unregistered dependencies — a configuration error
anywhere in the registry is surfaced immediately, even outside a given run's own scope), computes the
affected closure when a caller names `changed` attribute ids, and delegates ordered evaluation to
`EvaluateAttributeGraph`. Deliberately simple over "maximally lazy": the closure is computed once, up
front, from the dependency _declarations_, not expanded incrementally as evaluations turn out to
actually change a value — a few more attributes may be re-evaluated than a perfectly lazy fixpoint
would touch, but never anything outside the true dependents closure, and `applyAttributeUpdate`'s
no-op guard (§6) makes the extra evaluation cheap rather than merely harmless.

## 6. Determinism and the no-op guard

`domain/computed-attribute.ts`'s `applyAttributeUpdate` mirrors `applyFieldUpdate`'s append-only
contract, with a **no-op guard** instead of a freshness guard: if the freshly evaluated value is
identical to what is already on file, produced by the same `definitionVersion`, the update is
rejected (`applied: false`, the attribute set returned unchanged). This is not cosmetic — it is the
mechanism Incremental Evaluation depends on: an attribute's dependents are only worth recomputing
when its own value actually moved, and `applied` is exactly that signal, propagated one hop at a
time by `UpdateComputedAttributeProjection`. Determinism (identical inputs always yield an identical
result) is inherited from `@platform/rules`'/`@platform/expression`'s own purity guarantee (ADR-0053
§3), never reimplemented here.

## 7. Explainability

Every `ComputedAttributeValue` (`domain/computed-attribute-value.ts`) carries, non-negotiably:

- `value` — the evaluated result.
- `definitionId` / `definitionVersion` — which rule set, which version.
- `matchedRuleIds` — which specific rule(s) fired, in evaluation order — `@platform/rules`'
  `evaluateRuleSet`'s own trace, surfaced onto the durable ledger, not re-derived.
- `inputs` — the exact scalar facts consulted at evaluation time.
- `evaluatedAt` — the timestamp.
- `version` — this attribute's own monotonic version.

Answering "why is this attribute what it is, what fed it, which rules fired, when, from where" never
requires a live rule-set replay — `GetComputedAttributes` returns the stored value directly, and
`AttributeEvaluationResult` (`ports/attribute-evaluation.ts`, the evaluation-time record
`UpdateComputedAttributeProjection` persists from) additionally carries the full
`RuleTraceEntry` list and per-input `contributingSources` provenance for a deeper audit than the
compact stored value alone provides.

## 8. Read path

`GetComputedAttributes` mirrors `GetCustomerProfile` exactly: resolves the identifier's identity
cluster (Identity Engine, reused), loads each member's own stored attribute set, and merges them
(`mergeComputedAttributes` — per attribute id, the highest version wins, tie-broken by the later
`evaluatedAt`, the same rule `mergeProfiles` already establishes).

## 9. Rebuild / recovery

`RebuildComputedAttributes` recomputes the cache from the **latest** history snapshot only — no rule
re-evaluation, mirroring `RebuildProfileProjection`/`RebuildSessions` exactly (each snapshot already
captures the full attribute set as of its version). Re-deriving values from scratch by re-running
rules is a different operation — calling `EvaluateAttributeGraph` fresh for an identifier — not what
"rebuild" means here. `ComputedAttributeProjectionWorker` batch-rebuilds every known identifier's
cache, isolating one identifier's failure from the rest.

## 10. Events

`customer360.attribute.created.v1` / `.updated.v1` / `.rebuilt.v1` — see
[20-events-catalog.md §1.1](../architecture/20-events-catalog.md). No attribute **value** on the wire
— the same ADR-0006 discipline the other three engines' own events already follow, heightened here: a
computed attribute is often itself a derived score/segment/flag _about_ a person, exactly the kind of
fact that must never leak onto an integration event. `AttributeUpdated` is raised only when
`applyAttributeUpdate` reports a real change (`applied: true`), never for a no-op re-evaluation — a
downstream consumer subscribing to trigger its own recompute sees exactly one event per real change.
Translated by the same `IdentityEventTranslator` the other three engines use (one translator per
context).

## 11. Explicitly deferred (later Phase 6.x, not built here)

- **Any specific upstream consumer** wiring `RecalculateComputedAttributes({ changed: [...] })`
  automatically off `ProfileUpdated`/`AttributeUpdated`/session events — this phase built the
  recompute API, not its callers, matching Phase 6.2/6.3's own "built the write API, not its callers"
  deferral.
- **A definition-authoring admin surface** — `AttributeDefinitionRegistry` is read-only by design;
  `PrismaAttributeDefinitionRegistry`'s `toDefinitionRow` helper serializes a definition for a
  seed/migration script to write, not a UI.
- **Journey-state enrichment across a whole identity cluster** for a non-`visitor_id` seed — only a
  `visitor_id` identifier's own journey state is consulted today (§4).
- **A lazily-expanding incremental fixpoint** — the current closure-then-filter approach (§5) may
  evaluate a few more attributes than the true minimum; a second, evaluation-order-dependent algorithm
  was not attempted this phase.
- **Segments, Audiences, ML scoring, Recommendations, Consent-aware evaluation** — explicitly out of
  scope per the Phase 6.4 brief; later phases.
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's own attribute history
  with Identity/Profile/Session Engines' own, plus everything else; not attempted here.
- **Production wiring** (Prisma stores registered in `apps/runtime`'s composition,
  `ComputedAttributeProjectionWorker` registered as an interval job) — deferred at the same maturity
  level the other three engines' own Prisma wiring already is.
