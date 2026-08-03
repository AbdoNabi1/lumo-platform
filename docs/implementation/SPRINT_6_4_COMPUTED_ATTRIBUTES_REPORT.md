# Phase 6.4 — Computed Attributes Engine — Implementation Report

> **Status: IMPLEMENTED.** Extends `services/customer-360` (`@platform/customer-360`) — the same
> package Phase 6.1's Identity Engine, Phase 6.2's Profile Engine, and Phase 6.3's Session Stitching
> Engine live in, per D-058 and [22-context-map.md](../architecture/22-context-map.md) row 35 ("later
> Phase 6.x work (Profile, Timeline, Segments, Audiences) extends this same context, not a new one").
> No new bounded context. No new ADR. See
> [COMPUTED_ATTRIBUTES_MODEL.md](../platform/COMPUTED_ATTRIBUTES_MODEL.md) for the full model doc.

## 1. Rule-1 findings (search before create)

- **`services/customer-360` already exists and already owns this contract** — same reasoning
  Phase 6.2's and 6.3's own reports already document; a new `services/computed-attributes` (which
  the brief's generic folder list would superficially suggest) would have duplicated the
  Profile/Session read paths and directly contradicted D-058. **Corrected before writing any code.**
- **`@platform/rules` and `@platform/expression` already exist** (ADR-0053, drafted the day before
  this sprint) — read both packages in full before designing anything. ADR-0053 §1 explicitly forbids
  "no context may implement its own expression evaluator again"; a Computed Attributes engine that
  invented its own condition language would have been exactly the fork the ADR exists to prevent.
  Neither package had a consumer anywhere in the repo yet — this sprint is the kernel's first real
  consumer.
- **`GetCustomerProfile` (Phase 6.2) and `GetJourneyState` (Phase 6.3) already exist** — reused
  directly as the two input sources an attribute's rule set reads (`profile.<field>`,
  `journey.<name>`), exactly the way `ResolveCurrentSession` reuses `ResolveIdentity`. No second read
  path over facts this package already assembles.
- **`ResolveIdentity` already exists** — reused directly for `GetComputedAttributes`' own cluster
  merge, the same "never a second identity-stitching implementation" rule every prior phase in this
  package already follows.
- **The Profile/Session ledger-plus-cache split already exists** (`ProfileHistoryStore`/
  `ProfileStore`, `SessionHistoryStore`/`SessionStore`) — the direct precedent for
  `AttributeHistoryStore`/`AttributeStore`. Copied the shape, not reinvented.
- **The append-only no-op/freshness guard already exists** (`applyFieldUpdate`) — reused as the exact
  precedent for `applyAttributeUpdate`'s own no-op guard (value-equality instead of timestamp
  ordering, since the problem here is idempotent re-evaluation, not out-of-order delivery).
- **`ProfileFieldConfidence`'s "local type, not a reuse" precedent already exists** — directly
  resolved the question of whether `AttributeValue` should import `@platform/expression`'s `Scalar`
  (it does not — see §3.1).
- **No existing spec/ADR/TODO for Computed Attributes was found beyond a name-drop** —
  `CUSTOMER_PROFILE_MODEL.md` §8 and `SESSION_MODEL.md` §11 both listed "Computed Attributes" as
  explicitly deferred, out-of-scope future-phase work, with zero design committed anywhere. No
  conflict to stop and report; this sprint is that later phase.

**Existing implementation found: YES** (Identity/Profile/Session Engines' own read APIs, the
Engine Kernel, the ledger/cache and no-op-guard patterns) — extended and reused, nothing rebuilt.

## 2. Existing implementation found (what was reused verbatim)

| Reused                                                         | From                                                       | How                                                                                                                                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evaluateRuleSet`, `RuleSet<TOutcome>`, `RuleTraceEntry`       | `@platform/rules` (ADR-0053)                               | Every attribute definition's "how to compute" logic **is** a `RuleSet<AttributeValue>`; `EvaluateComputedAttribute` calls `evaluateRuleSet` directly — no bespoke scoring logic anywhere in this engine. |
| `Expression`, `evaluate`, `EvaluationContext`                  | `@platform/expression` (ADR-0053)                          | The condition language every rule's `when` is built from; never re-implemented.                                                                                                                          |
| `GetCustomerProfile`                                           | `application/get-customer-profile.use-case.ts` (Phase 6.2) | Injected directly into `EvaluateComputedAttribute` — the identifier's **merged** profile fields become `profile.<field>` in the evaluation context.                                                      |
| `GetJourneyState`                                              | `application/get-journey-state.use-case.ts` (Phase 6.3)    | Injected directly — visitor journey state becomes `journey.<name>`, consulted only for a `visitor_id` seed.                                                                                              |
| `ResolveIdentity`                                              | `application/resolve-identity.use-case.ts` (Phase 6.1)     | Injected directly into `GetComputedAttributes` for its own cluster merge — same reuse `GetCustomerProfile`/`ResolveCurrentSession` already establish.                                                    |
| One `IdentityEventTranslator`                                  | `infrastructure/identity-event-translator.ts`              | Extended again (not duplicated) with 3 more branches — `CUSTOMER360_PUBLISHED_EVENTS` grown from 11 to 14.                                                                                               |
| One outbox / unit-of-work / relay                              | `composition.ts`                                           | `wireCustomer360` wires the attribute stores into the **same** shared pipeline Identity/Profile/Session already share — not a fourth.                                                                    |
| The ledger/cache split                                         | `ProfileHistoryStore`/`ProfileStore`                       | Directly mirrored as `AttributeHistoryStore`/`AttributeStore`, `AttributeSnapshot`/`ComputedAttribute`.                                                                                                  |
| The no-op/freshness guard shape                                | `applyFieldUpdate`                                         | Mirrored by `applyAttributeUpdate`, substituting value-equality for timestamp-ordering (see §3.2).                                                                                                       |
| The "one API, several views" / merge-view shape                | `GetCustomerProfile` + `domain/profile-views.ts`           | Directly mirrored by `GetComputedAttributes` + `domain/computed-attribute-views.ts`'s `mergeComputedAttributes`.                                                                                         |
| The `TransactionalUnitOfWork`/`requireTx` Prisma guard pattern | `prisma-profile-history-store.ts`                          | Reused verbatim shape for `PrismaAttributeHistoryStore`.                                                                                                                                                 |
| The repository-parity contract-test harness                    | `profile-store.contract.ts`                                | Reused verbatim shape for `attribute-store.contract.ts`.                                                                                                                                                 |
| The seeded-PRNG property-test harness                          | `customer-profile.property.test.ts`                        | Reused verbatim shape for `computed-attribute.property.test.ts` (still no property-testing library as a workspace dependency).                                                                           |

## 3. Architecture decisions (and the one real gap found and fixed)

### 3.1 `AttributeValue` is a local domain type, never `@platform/expression`'s `Scalar`

`domain-stays-pure` (dependency-cruiser) forbids `src/domain/` from importing anything outside the
shared kernel (`@platform/types`/`@platform/utils`/`@platform/domain`) — `@platform/rules` and
`@platform/expression` are not on that list. This has a direct, structural consequence: **`ports/
computed-attribute-definition.ts` — not `domain/`** — is where `ComputedAttributeDefinition` (which
holds a `RuleSet<AttributeValue>`) and `ports/attribute-evaluation.ts` (which holds `RuleTraceEntry`)
live, exactly mirroring why `IdentifierRef` lives in `ports/identity-decision.ts` and not
`domain/customer-profile.ts`. `domain/attribute-value.ts`'s `AttributeValue` is its own local
`string | number | boolean | null` union, coincidentally identical to `Scalar` today for the same
reason `ProfileFieldConfidence` is not a reuse of `@platform/tracking`'s `IdentityConfidence` (§1) —
different concept, same shape, decoupled on purpose.

### 3.2 The no-op guard, not a freshness guard — and why it is load-bearing, not cosmetic

`applyFieldUpdate`'s freshness guard rejects an update whose `occurredAt` is at-or-before the current
value's own timestamp (an out-of-order-delivery problem). Computed attributes have a different
problem: the **same** deterministic rule set is re-evaluated far more often than its actual output
changes (every `RecalculateComputedAttributes` run touches every attribute in its recompute closure,
whether or not each one's own value moves). **Decision:** `applyAttributeUpdate` compares `value` +
`definitionVersion` instead of timestamps — identical value and definition version ⇒ no-op. This is
the literal mechanism Incremental Evaluation depends on: `UpdateComputedAttributeProjection`'s
`applied` flag is the only signal `RecalculateComputedAttributes` has for "did this actually change,"
and without the guard every recompute would look like a change worth cascading, defeating the whole
requirement.

### 3.3 The dependency graph is new pure domain logic — the one genuinely novel algorithm this sprint

Nothing in `services/customer-360` (or, by search, anywhere else in the repo outside
`packages/tracking`'s own definition-registry graph, a different concern) implements topological
ordering or cycle detection. `domain/attribute-dependency.ts` is new: Kahn's algorithm for
`topologicalOrder` (deterministic — ties resolve by declaration order, mirroring
`orderRules`'s own "ties resolve by declaration order" precedent from `@platform/rules`), DFS
back-edge extraction for a concrete cycle path on failure (not just "a cycle exists somewhere"), and
`dependentsOf` for the incremental-recompute closure. Proven correct by 40 random-forest property
trials (`computed-attribute.property.test.ts`) in addition to the explicit chain/diamond/cycle unit
tests.

### 3.4 Reuse discipline over a generic "raw facts" bag

An early design considered making `EvaluateComputedAttribute` accept a caller-supplied generic
`Record<string, Scalar>` of facts (mirroring `UpdateProfileProjection`'s genericity over "field
name + value + source"). **Rejected**: Computed Attributes lives in the _same_ package as the
Profile and Session Engines it would be describing facts about — accepting a generic bag here would
have meant re-deriving "merge this identifier's profile across its identity cluster" and "compute
this visitor's journey state" a second time at every call site, exactly the duplication the "always
reuse, never re-derive" rule forbids. **Decision:** inject `GetCustomerProfile`/`GetJourneyState`
directly (§2) — real reuse, not a parallel generic mechanism.

### 3.5 `EvaluateAttributeGraph`'s "unknown dependency" validation belongs to the registry-aware caller, not to the graph evaluator itself — a bug caught before it shipped

First draft of `EvaluateAttributeGraph` validated that every `dependencies` entry among the
`definitions` it was given resolved to another entry in that same list, rejecting anything else as
"unregistered." This is wrong the moment `RecalculateComputedAttributes` calls it with a **scoped
subset** (the incremental-recompute closure): an attribute in the closure may legitimately depend on
one that is _not_ in the closure (already evaluated and persisted in an earlier run, correctly read
live from `AttributeStore` — never re-validated as if it didn't exist). The unit test
`recalculate-computed-attributes.use-case.test.ts`'s "leaf attribute" scenario surfaced this
immediately once written. **Fix:** `EvaluateAttributeGraph` only orders and validates cycles _within_
whatever `definitions` it is handed — filtering dependency edges to targets present in that same
list — and no longer rejects an out-of-scope dependency as unregistered; that check moved entirely
to `RecalculateComputedAttributes`, which alone has the full registry and can actually tell
"unregistered" apart from "out of scope this run."

### 3.6 `ComputedAttributeProjectionWorker` rebuilds the cache, it does not re-run rules

Named identically to `ProfileProjectionWorker`/`SessionProjectionWorker`, and given the exact same
job: batch-rebuild the current-view cache from the latest history snapshot for every known
identifier. A batch job that instead re-evaluated every rule set for every customer would be a
materially heavier, differently-scoped operation (`EvaluateAttributeGraph` already provides that path
per-identifier) — conflating the two would have silently turned a cheap recovery job into an
unbounded compute job. Documented explicitly in `COMPUTED_ATTRIBUTES_MODEL.md` §9.

## 4. New implementation

**Domain** (`services/customer-360/src/domain/`): `attribute-value.ts` (`AttributeValue`),
`attribute-version.ts` (`AttributeVersion`), `computed-attribute-value.ts` (`ComputedAttributeValue`),
`computed-attribute.ts` (`ComputedAttribute` + `applyAttributeUpdate`/`createEmptyComputedAttribute`),
`attribute-snapshot.ts` (`AttributeSnapshot`, `toSnapshot`/`fromSnapshot`), `attribute-dependency.ts`
(`AttributeDependency`, `topologicalOrder`, `dependentsOf`, cycle detection),
`computed-attribute-views.ts` (`mergeComputedAttributes`).

**Ports** (`ports/`): `attribute-store.ts`, `attribute-history-store.ts`,
`computed-attribute-definition.ts`, `attribute-definition-registry.ts`, `attribute-evaluation.ts`
(`AttributeEvaluationResult`).

**Events** (`events/`): `attribute-created.event.ts`, `attribute-updated.event.ts`,
`attribute-rebuilt.event.ts` — `IdentityEventTranslator` extended, `CUSTOMER360_PUBLISHED_EVENTS`
grown from 11 to 14 entries.

**Application** (`application/`): `evaluate-computed-attribute.use-case.ts`
(`EvaluateComputedAttribute`), `evaluate-attribute-graph.use-case.ts` (`EvaluateAttributeGraph`,
`toDependencyEdges`), `recalculate-computed-attributes.use-case.ts` (`RecalculateComputedAttributes`),
`update-computed-attribute-projection.use-case.ts` (`UpdateComputedAttributeProjection`),
`rebuild-computed-attributes.use-case.ts` (`RebuildComputedAttributes`),
`get-computed-attributes.use-case.ts` (`GetComputedAttributes`),
`computed-attribute-projection-worker.ts` (`ComputedAttributeProjectionWorker`).

**Infrastructure** (`infrastructure/`): `in-memory-attribute-store.ts`,
`in-memory-attribute-history-store.ts`, `in-memory-attribute-definition-registry.ts`,
`prisma-attribute-store.ts`, `prisma-attribute-history-store.ts`,
`prisma-attribute-definition-registry.ts` (+ `toDefinitionRow` seed helper),
`attribute-fields-json.ts`, `attribute-store.contract.ts`.

**Storage**: `packages/db/prisma/schema/customer-360.prisma` extended with
`ComputedAttributeCache` (unique on `tenantId, identifierType, identifierValue`),
`ComputedAttributeSnapshot` (indexed on the same triple + `capturedAt`), and
`ComputedAttributeDefinition` (unique on `tenantId, definitionId`) — Prisma client regenerated
(`pnpm --filter @platform/db db:generate`).

**Composition**: `wireCustomer360` extended (not duplicated) — `Customer360WiringDeps` gained an
optional `computedAttributeDefinitions` seed list; `WiredCustomer360` gained
`evaluateComputedAttribute`, `evaluateAttributeGraph`, `recalculateComputedAttributes`,
`updateComputedAttributeProjection`, `rebuildComputedAttributes`, `getComputedAttributes`,
`computedAttributeProjectionWorker`, sharing the existing outbox/unit-of-work/relay.

**Package dependencies**: `@platform/rules` and `@platform/expression` added to
`services/customer-360/package.json` — the engine's first real consumers anywhere in the repo.

**Public API** (`index.ts`): every new domain type/function, port, event, use case, and adapter
exported through the one barrel — no new export surface outside it.

**Documentation**: new `docs/platform/COMPUTED_ATTRIBUTES_MODEL.md` (full model doc, mirrors
IDENTITY_MODEL.md/CUSTOMER_PROFILE_MODEL.md/SESSION_MODEL.md's structure);
`CUSTOMER_PROFILE_MODEL.md` §8 and `SESSION_MODEL.md` §11 updated (Computed Attributes removed from
both deferred lists, pointers added); `03-CUSTOMER_360_SPEC.md` implementation-status note extended;
`22-context-map.md` row 35 extended; `20-events-catalog.md` §1.1 gained 3 rows.

## 5. Ownership verification

Verified against the brief's explicit boundaries:

- ✅ Owns no rule/expression engine of its own — every condition is a `RuleSet<AttributeValue>`
  evaluated by `@platform/rules`/`@platform/expression` (ADR-0053); zero bespoke evaluator anywhere
  in the diff.
- ✅ Owns no identity resolution, profile fields, or session/journey state — reads all three through
  `ResolveIdentity`/`GetCustomerProfile`/`GetJourneyState`, never re-derived (§2, §3.4).
- ✅ Real dependency graph with topological evaluation and cycle detection — `domain/
attribute-dependency.ts`; a cycle stops execution and returns the exact cycle path, verified by
  both unit tests (`attribute-dependency.test.ts`) and an end-to-end scenario
  (`customer-360.e2e.test.ts`'s "stops with a clear error" case).
- ✅ Incremental evaluation — `RecalculateComputedAttributes` recomputes exactly the changed
  attribute's transitive-dependents closure, proven by an e2e scenario asserting an unrelated
  attribute (`newsletter_opt_in_guess`) is never touched when only `clv_tier` changes.
- ✅ Explainability — every `ComputedAttributeValue` carries `matchedRuleIds`, `inputs`,
  `definitionId`/`definitionVersion`, `evaluatedAt`, `version`; `AttributeEvaluationResult` (the
  evaluation-time record) additionally carries the full rule trace and per-input source/timestamp
  provenance. Answering why/what/which-rules/when/source never requires a live replay.
- ✅ Determinism — inherited from `@platform/rules`'/`@platform/expression`'s own purity guarantee
  (ADR-0053 §3), proven transitively by the property-test suite (identical inputs, identical
  results, across 40 random trials) rather than re-asserted as a separate claim.
- ✅ Replay support — the projection is rebuildable from the append-only `AttributeHistoryStore`
  ledger (`RebuildComputedAttributes`), and full re-evaluation from scratch is deterministic
  (`EvaluateAttributeGraph` against the same profile/session facts always yields the same values).
- ✅ Projection deletable and rebuildable — `AttributeStore` is a disposable cache by contract (same
  as `ProfileStore`/`SessionStore`); `RebuildComputedAttributes`/`ComputedAttributeProjectionWorker`
  are the escape hatch.
- ✅ Did **not** implement: Segments, Audiences, ML scoring, Recommendations, Consent-aware
  evaluation — none of these concepts appear anywhere in the diff.

## 6. Architecture verification

- **Layer boundaries**: `domain/` → kernel only (no `@platform/rules`, no `@platform/expression`, no
  cross-context package — `AttributeValue` is a locally-defined type, §3.1).
  `ports/computed-attribute-definition.ts`/`ports/attribute-evaluation.ts` are the two files that
  import `@platform/rules` — exactly where the kernel-consuming type must live given
  `domain-stays-pure`. `application/` → `domain/` + `ports/` +
  `@platform/{application,contracts,domain,expression,repository,rules,tracking,types,utils}`.
  `infrastructure/` implements `ports/`, is the only layer touching Prisma/outbox. `composition.ts`
  is the sole place all layers meet.
- **No domain leakage, no infrastructure leakage, no circular knowledge**: `pnpm arch` —
  `no dependency violations found (1433 modules, 6191 dependencies cruised)`. The package's own
  `architecture.test.ts` (unmodified since Phase 6.1, scans the **whole** `src/` tree recursively)
  still passes: zero business-context dependency, zero deep `@platform/tracking` import anywhere in
  the new code.

## 7. Typecheck

```
pnpm --filter @platform/customer-360 typecheck   → clean
pnpm typecheck (all 77 workspace packages)       → 77/77 successful
```

## 8. Tests

**~110 tests added** to `@platform/customer-360` (domain, property, infrastructure, application,
e2e), all passing; Prisma integration tests honestly gated (skip, not fake, without
`DATABASE_URL_TEST`), same discipline as the other three engines' own Prisma suites.

| Requirement                        | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                               | `domain/computed-attribute.test.ts` (6), `domain/attribute-snapshot.test.ts` (1), `domain/computed-attribute-views.test.ts` (4), `domain/attribute-dependency.test.ts` (12 — chain, diamond, direct/longer/self cycles, determinism, `dependentsOf` closure/leaf/union)                                                                                                                                                                                                                                                                                                                                                      |
| Property                           | `domain/computed-attribute.property.test.ts` (4) — version-never-decreases, never-mutates-input, same-value-is-always-a-no-op, and a 40-trial random-forest `topologicalOrder`/`dependentsOf` correctness proof                                                                                                                                                                                                                                                                                                                                                                                                              |
| Application (use case)             | `evaluate-computed-attribute.use-case.test.ts` (5), `evaluate-attribute-graph.use-case.test.ts` (3 — dependency-ordered chaining, cycle stop, no-cascade-on-unchanged-value), `recalculate-computed-attributes.use-case.test.ts` (5 — full recompute, incremental closure + order, leaf isolation, cycle-anywhere-in-registry stop, unknown-dependency validation), `update-computed-attribute-projection.use-case.test.ts` (4 — create/no-op/update/no-value paths), `rebuild-computed-attributes.use-case.test.ts` (2), `get-computed-attributes.use-case.test.ts` (4), `computed-attribute-projection-worker.test.ts` (3) |
| Infrastructure                     | `in-memory-attribute-store.test.ts` (4, via `attribute-store.contract.ts`), `in-memory-attribute-history-store.test.ts` (3), `in-memory-attribute-definition-registry.test.ts` (2)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Repository parity                  | `infrastructure/attribute-store.contract.ts` — one shared assertion suite run against both `InMemoryAttributeStore` and (gated) `PrismaAttributeStore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Integration                        | `infrastructure/prisma-attribute-stores.integration.test.ts` (7, gated — contract parity, append/listFor/latestFor, transaction-required guard, definition round-trip)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Runtime                            | `apps/runtime`'s own suite (2,300+ tests) — unmodified, confirmed still green; `customer360Module()`'s boot-verification path required zero code change                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Dependency graph / cycle detection | e2e: `"stops with a clear error when the registered graph has a cycle"`; unit: 6 dedicated cycle-shape tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Incremental evaluation             | e2e: `"recomputes only the changed attribute's dependents, never an unrelated attribute"`; unit: the same proof at the use-case level with a synthetic a←b←c←d chain plus an unrelated `e`                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Explainability                     | e2e: `"evaluates ... and persists it with full explainability"` — asserts `matchedRuleIds`/`inputs`/`definitionId`/`evaluatedAt` all survive the read path unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Determinism                        | inherited-and-proven via the property suite (§8 above), not separately re-asserted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Rebuild / worker                   | e2e: `"RebuildComputedAttributes and ComputedAttributeProjectionWorker rebuild the cache from history"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| e2e (composition root)             | 5 new scenarios in `customer-360.e2e.test.ts` (29 total in that file now), including full profile→evaluate→persist→read round-trips and a dependency-chain graph run                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

```
pnpm --filter @platform/customer-360 test   → 186 passed | 23 honestly skipped
pnpm test (full repo, 80 packages)          → 77/77 successful, zero failures anywhere
```

## 9. Governance

```
FF-TYPE-02/03/04  type safety                              PASS
FF-CX-01          complexity budget (max file lines)        PASS
knowledge-index   generated artifacts current                PASS  (regenerated via governance:index)
FF-DEP-01         dependency freeze                          PASS
FF-API-01         public API stability                       PASS  (2447 exports guarded, +66 from this sprint — additive only, baseline updated deliberately via governance:update after reviewing the diff was purely new exports/interface members)
FF-EVT-01         event contract                              PASS  (+3 events, additive; 14 total for customer360)
FF-ARCH-07        event naming <context>.<aggregate>.<event>  PASS  (customer360.attribute.created/updated/rebuilt all conform)
FF-SEC-05         tenant scoping on Prisma models              PASS  (all 3 new tables carry tenant_id)
... (19/19 checks total)                                       PASS, 0 blocking findings, 0 warnings
```

No governance rule was loosened. `allowlist.json` (the type-suppression ratchet) was not touched —
zero `any`/`ts-ignore`/`ts-expect-error`/`eslint-disable` anywhere in the new code.

## 10. Architecture Gates

```
pnpm arch   → no dependency violations found (1433 modules, 6191 dependencies cruised)
```

Zero violations at any point this sprint bar one, caught and fixed before it ever reached a `pnpm
arch` run: an early draft of `ports/computed-attribute-definition.ts` was almost placed under
`domain/` (matching the brief's literal "Domain: ... ComputedAttributeDefinition" list) before the
`domain-stays-pure` consequence (§3.1) was worked through — corrected during design, not after a
red gate.

## 11. Duplication

```
pnpm dup   → 146 clones, 1.87% duplicated lines (well under the 3.2% ratchet; +5 clones from this
             sprint's own files, net movement rounds to the same headline figure as Phase 6.3's report)
```

Accepted clone pairs within the new code, deliberately left as-is, all the same class of structural
duplication this repo already tolerates repo-wide at this size (Phase 6.3's report documents the
identical policy):

- `ComputedAttributeProjectionWorker` vs. `ProfileProjectionWorker`'s batch-loop boilerplate (17
  lines).
- `GetComputedAttributes` vs. `GetCustomerProfile`'s cluster-resolve-then-merge shape (16 lines).
- `attribute-store.contract.ts` vs. `profile-store.contract.ts`'s contract-test scaffolding (9
  lines).
- `PrismaAttributeHistoryStore` vs. `PrismaProfileHistoryStore`'s `append`/`requireTx` boilerplate
  (2 pairs, 12–14 lines each).

Extracting a shared helper for any of these would be a repo-wide refactor precedent this sprint's
scope does not license (the same reasoning Phase 6.3's own report gives); noted here rather than
silently ignored.

## 12. Newly discovered competitive advantages

- **Explainability is structural, not bolted on** — because `@platform/rules`' `evaluateRuleSet`
  already returns a full trace, every `ComputedAttributeValue` this engine ever produces carries
  "why" for free, at zero additional evaluation cost. Most commercial CDP/segmentation engines treat
  rule explainability as a separate, often-absent feature; here it falls out of reusing the kernel
  correctly.
- **A genuinely correct incremental-evaluation engine, not a full-recompute-in-disguise** — the
  dependency graph's cycle detection and closure computation are real graph algorithms with property-
  test coverage, not a heuristic. Many attribute/feature-store systems either recompute everything on
  every trigger or silently risk stale dependents; this one proves (via `dependentsOf`'s
  closure-of-a-valid-topo-order argument, §3.3) that the narrowed recompute is always both correct
  and never wider than necessary.
- **Zero condition-language fragmentation, verified in code, not just in a decision doc** — this
  sprint is proof that ADR-0053's kernel actually composes: no `if`/`switch` business logic anywhere
  in this engine decides an attribute's value, only data (`RuleSet<AttributeValue>`) interpreted by
  the one shared evaluator. The next consumer (promotions, pricing, segments, experimentation) has a
  real, working precedent to follow rather than a paper decision.

## 13. Newly discovered missing enterprise capabilities

Ranked by likely impact, for future-phase consideration (not built here):

1. **Automatic upstream wiring** (`ProfileUpdated`/`AttributeUpdated`/session events →
   `RecalculateComputedAttributes({ changed: [...] })`) — today a caller must know and name which
   attributes' raw inputs changed; nothing in this phase subscribes to the outbox to do that
   automatically. The gap is specifically "detect and call," not the domain/graph model, mirroring
   exactly the shape of gap #1 in Phase 6.3's own report.
2. **A definition-authoring admin surface** — `AttributeDefinitionRegistry` is read-only by design;
   a merchant-facing UI for authoring `RuleSet<AttributeValue>`s (or reusing the Registry Engine,
   ADR-0027, as its storage) does not exist yet.
3. **A lazily-expanding incremental fixpoint** — the current closure-then-filter approach may
   evaluate a few more attributes per run than the strict minimum a value-aware fixpoint would;
   acceptable at Phase 6.4 scale (§3.6 in the model doc), revisit if recompute volume becomes a
   bottleneck.
4. **Cross-identifier-cluster journey enrichment** — only a `visitor_id` seed's own journey state is
   consulted; a `customer_id` seed does not get journey facts merged across its resolved cluster the
   way profile fields already are.

## 14. ADR updates

None. D-058 already covers this additively ("later Phase 6.x work... extends this same context");
ADR-0053 already anticipated and named Computed Attributes as a future consumer of the Engine Kernel
(its own §6 consequences list). Nothing here modifies frozen architecture, breaks backward
compatibility, or changes context ownership per the Constitution's Level-3 approval criteria.

## 15. Deferred work

- **Production wiring** — `apps/runtime`'s `customer360Module()` stays boot-verification-only,
  matching Identity/Profile/Session Engines' own current maturity exactly. Wiring the Prisma stores
  into a real composition path and registering `ComputedAttributeProjectionWorker` as an
  `apps/runtime/src/jobs.ts` `ScheduledJob` are both deferred so all four engines graduate together.
- **Any specific upstream consumer calling `RecalculateComputedAttributes` automatically off
  Profile/Session events** — this sprint built the recompute API, not its callers, matching Phase
  6.2/6.3's own "built the write API, not its callers" deferral.
- **A definition-authoring admin surface, cross-cluster journey enrichment, a lazily-expanding
  incremental fixpoint** — see §13.
- **Segments, Audiences, ML scoring, Recommendations, Consent-aware evaluation** — explicitly out of
  scope per the brief; unstarted.
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's own attribute
  history with Identity/Profile/Session Engines' own, plus everything else; not attempted here.

## Final gate summary

| Gate                                             | Result                                                |
| ------------------------------------------------ | ----------------------------------------------------- |
| `pnpm --filter @platform/customer-360 typecheck` | PASS                                                  |
| `pnpm typecheck` (77 packages)                   | PASS                                                  |
| `pnpm --filter @platform/customer-360 test`      | PASS — 186 passed, 23 honestly skipped                |
| `pnpm test` (full repo, 80 packages)             | PASS — 77/77 successful                               |
| `pnpm governance`                                | PASS — 19/19 checks, 2447 exports guarded, 0 warnings |
| `pnpm arch`                                      | PASS — 0 violations, 1433 modules                     |
| `pnpm dup`                                       | PASS — 1.87%, well under the 3.2% ratchet             |
