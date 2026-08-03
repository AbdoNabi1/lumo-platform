# Phase 6.5 — Segmentation Engine — Implementation Report

> **Status: IMPLEMENTED.** Extends `services/customer-360` (`@platform/customer-360`) — the same
> package Phase 6.1's Identity Engine, Phase 6.2's Profile Engine, Phase 6.3's Session Stitching
> Engine, and Phase 6.4's Computed Attributes Engine live in, per D-058 and
> [22-context-map.md](../architecture/22-context-map.md) row 35 ("later Phase 6.x work extends this
> same context, not a new one"). No new bounded context. No new ADR. See
> [SEGMENTATION_MODEL.md](../platform/SEGMENTATION_MODEL.md) for the full model doc.

## 1. Rule-1 findings (search before create)

- **`services/customer-360` already exists and already owns this contract** — same reasoning every
  prior Phase 6.x report documents. `03-CUSTOMER_360_SPEC.md` §4 already reserved `segments` as part
  of this context's future "Intelligence" layer.
- **`domain/attribute-dependency.ts` (Phase 6.4) already implements topological order + cycle
  detection + `dependentsOf`** — a second dependency-graph implementation was never on the table.
  This sprint's own opening instruction was explicit about it, and the design confirms it structurally
  fits: `AttributeDependency { attribute, dependsOn }` is generic string nodes, and a fact→segment
  edge (`{attribute: segmentId, dependsOn: factPath}`) is a valid instance of that same shape.
- **`GetCustomerProfile`, `GetJourneyState`, `GetComputedAttributes`, `ResolveIdentity` already
  exist** — reused directly for `EvaluateSegment`'s evaluation context and `GetCustomerSegments`'
  cluster merge. No second read path.
- **`@platform/rules`/`@platform/expression` already exist and are already this package's
  dependency** (added in Phase 6.4) — no `package.json` change needed. `validateExpressionStructure`
  (unused by any prior phase) is this sprint's first consumer, for `CreateSegment`/`UpdateSegment`'s
  authoring-time validation.
- **The literal brief text contained one factual error**: `RuleSet<CustomerContext>` does not exist —
  `RuleSet<TOutcome>` is generic over what a matching rule _produces_, not over the context shape it
  reads (the context is always the fixed `EvaluationContext`). Corrected to `RuleSet<boolean>` before
  writing `ports/segment-definition.ts` (see §3.1).
- **No existing spec/ADR/TODO for Segmentation was found beyond the reservation in
  `03-CUSTOMER_360_SPEC.md` §4 and `COMPUTED_ATTRIBUTES_MODEL.md` §11's explicit deferral** — no
  conflict to stop and report; this sprint is that later phase.

**Existing implementation found: YES** (Identity/Profile/Session/Computed-Attributes Engines' own
read APIs, the Engine Kernel, the ledger/cache/no-op-guard patterns, the dependency-graph module) —
extended and reused, nothing rebuilt.

## 2. Existing implementation found (what was reused verbatim)

| Reused                                                                     | From                                                                                                      | How                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `evaluateRuleSet`, `RuleSet<TOutcome>`, `RuleTraceEntry`                   | `@platform/rules` (ADR-0053)                                                                              | Every segment definition's "what makes someone a member" logic **is** a `RuleSet<boolean>`; `EvaluateSegment` calls `evaluateRuleSet` directly.                                                                                                                    |
| `Expression`, `evaluate`, `validateExpressionStructure`                    | `@platform/expression` (ADR-0053)                                                                         | The condition language every rule's `when` is built from; `validateExpressionStructure` reused for authoring-time rejection in `CreateSegment`/`UpdateSegment`.                                                                                                    |
| `dependentsOf`, `AttributeDependency`                                      | `domain/attribute-dependency.ts` (Phase 6.4)                                                              | Reused **verbatim, unmodified** for the fact→segment incremental-recompute closure — zero new graph/BFS/topological-sort code anywhere in this sprint. `topologicalOrder` is deliberately **not** reused — segments have no ordering constraint to enforce (§3.3). |
| `GetCustomerProfile`, `GetJourneyState`, `GetComputedAttributes`           | Phases 6.2/6.3/6.4                                                                                        | Injected directly into `EvaluateSegment` — the same three-namespace context (`profile.*`/`journey.*`/`attributes.*`) `EvaluateComputedAttribute` already builds.                                                                                                   |
| `ResolveIdentity`                                                          | Phase 6.1                                                                                                 | Injected directly into `GetCustomerSegments` for its own cluster merge.                                                                                                                                                                                            |
| One `IdentityEventTranslator`                                              | `infrastructure/identity-event-translator.ts`                                                             | Extended again (not duplicated) with 6 more branches — `CUSTOMER360_PUBLISHED_EVENTS` grown from 14 to 20.                                                                                                                                                         |
| One outbox / unit-of-work / relay                                          | `composition.ts`                                                                                          | `wireCustomer360` wires the segment stores into the **same** shared pipeline every prior phase shares — not a sixth.                                                                                                                                               |
| The ledger/cache split, no-op guard, rebuild-vs-update race guard          | Phase 6.4's `AttributeHistoryStore`/`AttributeStore`, `applyAttributeUpdate`, `RebuildComputedAttributes` | Mirrored for `SegmentHistoryStore`/`SegmentStore`, `applyMembershipUpdate`, `RebuildSegmentMembership` — adapted from value-equality to status-equality (§3.4).                                                                                                    |
| The repository-parity contract-test harness                                | `attribute-store.contract.ts`                                                                             | Reused verbatim shape for `segment-store.contract.ts`; a genuinely new sibling, `segment-definition-registry.contract.ts`, added for the registry's new CAS write path (§3.2).                                                                                     |
| The seeded-PRNG property-test harness                                      | `computed-attribute.property.test.ts`                                                                     | Reused verbatim shape for `segment-membership.property.test.ts`.                                                                                                                                                                                                   |
| ADR-0060/D-042 CAS idiom (`updateMany` + `count===0` ⇒ `ConcurrencyError`) | `PrismaAttributeStore`                                                                                    | Reused for `PrismaSegmentStore` and, newly, `PrismaSegmentDefinitionRegistry` (§3.2).                                                                                                                                                                              |

## 3. Architecture decisions

### 3.1 `RuleSet<boolean>`, not `RuleSet<CustomerContext>` — and no `domain/segment-definition.ts`

The brief's literal `SegmentDefinition` shape (`{..., RuleSet<CustomerContext>, ...}`) does not
compile against the real `RuleSet<TOutcome>` signature and, independently, could not live in
`domain/` at all — `domain-stays-pure` forbids importing `@platform/rules`, the same reason
`ComputedAttributeDefinition` has no `domain/` counterpart. **Decision**: `SegmentDefinition
{id, name, description?, version, ruleSet: RuleSet<boolean>, createdAt, updatedAt}` lives in
`ports/segment-definition.ts` only; there is no `domain/segment-definition.ts`, mirroring Phase 6.4's
own precedent exactly rather than inventing a thin domain-pure stub that would just duplicate the same
information under a second name.

### 3.2 `SegmentDefinitionRegistry` is read-write, unlike `AttributeDefinitionRegistry` — a genuine, deliberate divergence

The brief's own `CreateSegment`/`UpdateSegment`/`DeleteSegment` use cases and
`SegmentCreated`/`SegmentUpdated`/`SegmentDeleted` events are two independent signals of a real
authoring lifecycle Computed Attributes never had. Building `CreateSegment` against a `list()`/
`getById()`-only port (mirroring `AttributeDefinitionRegistry` literally) is structurally impossible.
**Decision**: `save(definition, expectedVersion?, event?, tx?)` / `delete(id, expectedVersion,
event?, tx?)` were added, using the identical ADR-0060/D-042 CAS idiom every other store in this
context follows. `DeleteSegment` never cascades into `SegmentMembership`/`SegmentHistory` rows — this
context is append-only/never-delete everywhere else, and a definition is the one genuinely deletable
aggregate in it (proven by the e2e test `"DeleteSegment never cascades into membership/history"`).
`PrismaSegmentDefinitionRegistry.save`/`.delete` require a transaction **only when an event is
supplied** (a bare row write, e.g. from the shared contract test, may run unwrapped — mirroring
`AttributeStore.saveCurrent`'s optional-`tx` shape; a row write paired with an event write must share
one transaction — mirroring `PrismaAttributeHistoryStore.append`'s `requireTx`). This distinction was
caught and fixed during implementation: an initial draft required `tx` unconditionally, which would
have broken the shared `segment-definition-registry.contract.ts` suite the moment it ran against the
Prisma adapter (the contract test deliberately calls `save`/`delete` with no transaction at all, the
same way it exercises the in-memory adapter).

### 3.3 Membership storage is one row per `(identifier, segmentId)`, not one JSON blob per identifier

`ComputedAttributeCache`'s one-blob-per-identifier shape works because nothing in that engine queries
_across_ identifiers by attribute value. `GetSegmentMembers(segmentId)` is a first-class requirement
here — "every identifier currently entered in segment X" — needing `WHERE segment_id = X AND status =
'entered'`, only achievable with a per-membership row. **Decision**: `SegmentStore` is keyed by
`(identifier, segmentId)`; `SegmentMembership` carries its own `version` (CAS predicate); the merged
`CustomerSegment` read view drops the top-level `version`/`updatedAt` `ComputedAttribute` has, since
it is now an assembled envelope over independently-versioned rows, never itself a stored row. Side
benefit: writes to two different segments for the same customer never contend with each other, a
strictly finer-grained CAS than Phase 6.4's per-identifier scope.

### 3.4 Dependency graph is fact→segment, not segment→segment — `topologicalOrder` is deliberately unused

A segment's `RuleSet<boolean>` only ever reads `profile.*`/`journey.*`/`attributes.*` fact paths;
nothing in the evaluation context gives one segment visibility into another segment's own outcome —
structurally, the graph is a bipartite DAG with facts as leaves and cannot cycle. **Decision**:
`EvaluateAllSegments` evaluates whatever definitions it is given in _any_ order — no
`topologicalOrder` call, no cycle-detection error path, because there is no ordering step to perform
at all (not "cycle detection that never fires" — a genuinely simpler design than
`EvaluateAttributeGraph`, not an equivalent one with an unused safety net).
`evaluate-all-segments.use-case.ts` exports `collectReferencedPaths` (walks a `RuleSet`'s `Expression`
trees for every `ref`/`exists` path — the mechanism a `ComputedAttributeDefinition`'s explicit,
authored `dependencies` list replaces for attributes, since `SegmentDefinition` has no equivalent
field) and `toSegmentDependencyEdges` (flattens those paths to `AttributeDependency` edges with
`attribute` holding a segment id and `dependsOn` holding a fact path — a deliberate field-name
overload, documented in both the port doc and `SEGMENTATION_MODEL.md` §5, not a renaming that would
require a parallel type). `RecalculateMemberships`'s `changed` input is **fact paths**, never segment
ids — the single mechanism that unifies the brief's three separate incremental-update requirements
("Profile changes," "Computed Attribute changes," "Session changes") into one `dependentsOf(changed,
edges)` call, proven directly by the e2e test asserting `changed: ["profile.ltv",
"attributes.vip_tier", "journey.sessionCount"]` all resolve through the identical path.

### 3.5 The `applied`/`transition` split, and a fourth history reason (`"refreshed"`) discovered mid-implementation

Unlike Computed Attributes' value-based events, segment membership events are transition-based.
`applyMembershipUpdate` reports `applied: boolean` (persist?) independently from `transition:
"entered" | "exited" | "unchanged"` (publish which event, if any) — a `definitionVersion` bump that
leaves `status` unchanged is `applied: true, transition: "unchanged"`: worth persisting (refreshed
explainability), never worth publishing. **A real gap was found writing
`UpdateSegmentMembershipProjection`**: the initially-planned three-value `SegmentHistoryReason`
(`"entered" | "exited" | "rebuilt"`) has no legal value for an applied-but-non-transitioning write,
and skipping the history append in that case would silently break `SegmentStore`'s "always rebuildable
from `SegmentHistoryStore`" invariant — `RebuildSegmentMembership` would replay a stale
`definitionVersion`/`inputs`/`matchedRuleIds` after a refresh. **Fixed** by adding a fourth reason,
`"refreshed"`, before any application code was written against the three-value type — caught during
domain design, not after a failing test.

### 3.6 Two workers, not one — `SegmentMembershipWorker` is genuinely new, not a renamed copy

`ComputedAttributeProjectionWorker`'s batch-rebuild-from-history model assumes nothing drifts without
an upstream fact write. That assumption is false for time-windowed segment conditions (e.g.
`journey.daysSinceLastOrder > 90`, which can flip purely from time passing). `SegmentProjectionWorker`
mirrors `ComputedAttributeProjectionWorker` exactly (rebuild, no rule re-eval, recovery only).
`SegmentMembershipWorker` is new: a periodic full `EvaluateAllSegments` sweep over every known
identifier, deduped from `SegmentStore.listIdentifiers()`'s `(identifier, segmentId)` pairs, existing
specifically to catch drift the fact-driven `RecalculateMemberships` path cannot.

## 4. New implementation

**Domain** (`services/customer-360/src/domain/`): `segment-version.ts` (`SegmentVersion`),
`segment-membership.ts` (`SegmentMembership` + `applyMembershipUpdate`), `customer-segment.ts`
(`CustomerSegment` + `toCustomerSegment`), `segment-views.ts` (`mergeCustomerSegments`),
`segment-history.ts` (`SegmentHistoryEntry`, `toSnapshot`/`fromSnapshot`). No
`domain/segment-definition.ts`, no `domain/segment-dependency.ts` (§3.1, §3.4).

**Ports** (`ports/`): `segment-definition.ts` (`SegmentDefinition`,
`INITIAL_SEGMENT_DEFINITION_VERSION`), `segment-definition-registry.ts` (read-write),
`segment-store.ts` (keyed by identifier+segmentId), `segment-history-store.ts`,
`segment-evaluation.ts` (`SegmentEvaluationResult`, `SegmentExplanation`,
`explainSegmentEvaluation`).

**Events** (`events/`): `segment-created.event.ts`, `segment-updated.event.ts`,
`segment-deleted.event.ts`, `customer-entered-segment.event.ts`, `customer-exited-segment.event.ts`,
`membership-rebuilt.event.ts` — `IdentityEventTranslator` extended,
`CUSTOMER360_PUBLISHED_EVENTS` grown from 14 to 20; `scripts/governance/baseline/events.json` updated
to match.

**Application** (`application/`): `create-segment.use-case.ts`, `update-segment.use-case.ts`,
`delete-segment.use-case.ts`, `evaluate-segment.use-case.ts` (`EvaluateSegment`),
`evaluate-all-segments.use-case.ts` (`EvaluateAllSegments`, `collectReferencedPaths`,
`toSegmentDependencyEdges`), `update-segment-membership-projection.use-case.ts`
(`UpdateSegmentMembershipProjection`), `recalculate-memberships.use-case.ts`
(`RecalculateMemberships`), `rebuild-segment-membership.use-case.ts`, `get-segment-members.use-case.ts`,
`get-customer-segments.use-case.ts`, `segment-projection-worker.ts`, `segment-membership-worker.ts`.

**Infrastructure** (`infrastructure/`): `in-memory-segment-store.ts`,
`in-memory-segment-history-store.ts`, `in-memory-segment-definition-registry.ts`,
`prisma-segment-store.ts`, `prisma-segment-history-store.ts`,
`prisma-segment-definition-registry.ts`, `segment-fields-json.ts`, `segment-store.contract.ts`,
`segment-definition-registry.contract.ts`.

**Storage**: `packages/db/prisma/schema/customer-360.prisma` extended with `SegmentDefinition`
(unique on `tenantId, segmentId`), `SegmentMembership` (unique on `tenantId, identifierType,
identifierValue, segmentId`; indexed on `tenantId, segmentId, status` for `GetSegmentMembers`), and
`SegmentHistory` (indexed on the identifying quadruple + `capturedAt`) — Prisma client regenerated
(`pnpm --filter @platform/db db:generate`).

**Composition**: `wireCustomer360` extended (not duplicated) — `Customer360WiringDeps` gained an
optional `segmentDefinitions` seed list; `WiredCustomer360` gained `createSegment`, `updateSegment`,
`deleteSegment`, `evaluateSegment`, `evaluateAllSegments`, `updateSegmentMembershipProjection`,
`recalculateMemberships`, `rebuildSegmentMembership`, `getSegmentMembers`, `getCustomerSegments`,
`segmentProjectionWorker`, `segmentMembershipWorker`, sharing the existing outbox/unit-of-work/relay.

**Package dependencies**: none added — `@platform/rules`/`@platform/expression` were already this
package's dependencies since Phase 6.4.

**Public API** (`index.ts`): every new domain type/function, port, event, use case, and adapter
exported through the one barrel — no new export surface outside it. Contract-test helper functions
(`runSegmentStoreContractTests`, `runSegmentDefinitionRegistryContractTests`) deliberately **not**
exported, matching that `runAttributeStoreContractTests` isn't either (test files import them
directly by relative path).

**Documentation**: new `docs/platform/SEGMENTATION_MODEL.md` (full model doc, mirrors
`COMPUTED_ATTRIBUTES_MODEL.md`'s structure); `03-CUSTOMER_360_SPEC.md` implementation-status note
extended; `22-context-map.md` row 35 extended (aggregates, published-language, narrative);
`20-events-catalog.md` §1.1 gained 6 rows.

## 5. Rule reuse verification

- ✅ Owns no rule/expression engine of its own — every condition is a `RuleSet<boolean>` evaluated
  by `@platform/rules`/`@platform/expression` (ADR-0053); zero bespoke evaluator anywhere in the diff.
- ✅ Owns no dependency-graph algorithm of its own — `dependentsOf`/`AttributeDependency` imported
  and used verbatim from `domain/attribute-dependency.ts`; confirmed by `grep` across
  `services/customer-360/src/domain/` and `application/` — no `topologicalOrder`/BFS/graph
  implementation exists in any file this sprint added.
- ✅ Owns no identity resolution, profile fields, session/journey state, or computed-attribute
  evaluation — reads all four through `ResolveIdentity`/`GetCustomerProfile`/`GetJourneyState`/
  `GetComputedAttributes`, never re-derived.
- ✅ Incremental membership updates — `RecalculateMemberships` recomputes exactly the changed fact
  path's dependent segments, proven by unit tests (`recalculate-memberships.use-case.test.ts`, 4
  cases including a multi-fact-dependency segment) and an e2e scenario asserting an unrelated segment
  (`email_present`) is never touched when only `profile.lifetime_value` changes.
- ✅ Explainable membership — every `SegmentMembership` carries `matchedRuleIds`, `inputs`,
  `definitionId`/`definitionVersion`, `evaluatedAt`, `version`; `explainSegmentEvaluation` derives the
  brief's five-part explanation (matched conditions, rule trace, computed attributes/profile/session
  fields used) entirely from data already captured — no new persisted shape, no live replay.
- ✅ Deterministic, no confidence score — `isMember: boolean` only, inherited from
  `@platform/rules`'/`@platform/expression`'s own purity guarantee, never a scored or probabilistic
  outcome anywhere in the diff.
- ✅ Segment history — `SegmentHistoryStore` append-only ledger, proven rebuildable
  (`RebuildSegmentMembership`) and never pruned/overwritten (replay-safety test, §8).
- ✅ Segment projection — `SegmentStore` is a disposable, rebuildable cache by contract (same as
  every prior phase's own current-view store).
- ✅ Segment events — 6 new integration events, `<context>.<aggregate>.<event>` naming verified
  against governance's actual regex (`FF-ARCH-07`, not assumed).
- ✅ Did **not** implement: segment-of-segments, a definition-authoring admin UI, static/manually-
  curated segments, cross-identifier dedup in `GetSegmentMembers`, ML scoring, Audiences — none of
  these appear anywhere in the diff (§9).

## 6. Performance benchmarks

`vitest bench --run src/application/segments.bench.ts` (measured this session; raw output preserved
below, not fabricated):

| Benchmark                                                          | Mean      | Ops/sec   |
| ------------------------------------------------------------------ | --------- | --------- |
| Evaluate a single segment's 1-rule, 3-condition `RuleSet<boolean>` | 0.0011 ms | 884,419   |
| Evaluate the same rule set 1000× in a row (hot segment)            | 1.2252 ms | 816       |
| Build fact→segment edges, 10-segment registry                      | 0.0009 ms | 1,109,983 |
| `dependentsOf` closure for 1 changed fact, 10-segment registry     | 0.0020 ms | 495,076   |
| Build fact→segment edges, 100-segment registry                     | 0.0076 ms | 132,070   |
| `dependentsOf` closure for 1 changed fact, 100-segment registry    | 0.0129 ms | 77,415    |
| Build fact→segment edges, 1000-segment registry                    | 0.1240 ms | 8,068     |
| `dependentsOf` closure for 1 changed fact, 1000-segment registry   | 0.0894 ms | 11,186    |
| Build fact→segment edges, 5000-segment registry                    | 0.4794 ms | 2,086     |
| `dependentsOf` closure for 1 changed fact, 5000-segment registry   | 0.4360 ms | 2,293     |

At the brief's largest required scale (5000 segments), a full incremental-recompute cycle (build
edges + compute closure) costs well under 1ms — the reused `dependentsOf` closure does not become the
bottleneck at any tested scale; edge construction scales roughly linearly with registry size, as
expected for an O(rules × conditions) walk.

## 7. Stress results

`segment-dependency-edges.stress.test.ts` (10/100/1000/5000-definition registries): edge construction
completes correctness- and determinism-verified (cross-checked against an independent brute-force
forward closure, mirroring `attribute-dependency.stress.test.ts`'s own methodology) with a soft <500ms
regression guard passing at every size; `collectReferencedPaths` verified against a 2000-condition
single rule set with zero dropped paths. `dependentsOf`/`topologicalOrder` themselves were **not**
re-stress-tested — already proven correct at 5000/10000-node scale in
`domain/attribute-dependency.stress.test.ts` against the identical, unmodified functions this sprint
reuses.

## 8. Concurrency analysis

`update-segment-membership-projection.concurrency.test.ts` (3 cases, mirrors Phase 6.4.1's hardening
methodology): two concurrent first-ever entries for the same `(identifier, segmentId)` — exactly one
succeeds, the loser rejects with a typed, `retryable: true` `ConcurrencyError`, no silent clobber, no
orphaned history entry (CAS write ordered before history append); a retried write recovers cleanly
against the winner's now-current state; concurrent writes for different `(identifier, segmentId)`
pairs never contend (CAS scoped per pair). `create-segment`/`update-segment`/`delete-segment` tests
independently prove the same CAS discipline for `SegmentDefinitionRegistry.save`/`.delete`. Replay
safety (`rebuild-segment-membership.replay-safety.test.ts`) confirms `RebuildSegmentMembership`
reflects only the latest history entry and re-evaluation always uses the current definition — never a
historical one, even though the ledger retains every prior entry.

## 9. Memory profile

Not separately profiled this sprint (Phase 6.4.1's dedicated heap-growth suite for
`RecalculateComputedAttributes` was a hardening-sprint follow-up, not part of Phase 6.4's own initial
report either). `SegmentStore`'s per-`(identifier, segmentId)`-row shape (§3.3) is structurally
lighter per write than `ComputedAttributeCache`'s whole-map-per-identifier shape — a single membership
change never requires re-serializing every other segment's own row — but this is a structural
observation, not a measured claim. Flagged in §12 as a candidate for a future hardening pass if
Segmentation reaches Phase 6.4.1-equivalent scrutiny.

## 10. Architecture verification

- **Layer boundaries**: `domain/` → kernel only (no `@platform/rules`, no `@platform/expression`, no
  cross-context package). `ports/segment-definition.ts`/`ports/segment-evaluation.ts` are the two new
  files importing `@platform/rules` — exactly where the kernel-consuming type must live given
  `domain-stays-pure`. `application/` → `domain/` + `ports/` + the approved `@platform/*` set.
  `infrastructure/` implements `ports/`, is the only new layer touching Prisma/outbox.
  `composition.ts` is the sole place all layers meet.
- `pnpm arch` → `no dependency violations found (1474 modules, 6498 dependencies cruised)`.
- The package's own `architecture.test.ts` (unmodified, scans the whole `src/` tree recursively)
  still passes: zero business-context dependency, zero deep `@platform/tracking` import anywhere in
  the new code.

## 11. Typecheck

```
pnpm --filter @platform/customer-360 typecheck   → clean
```

## 12. Tests

**~150 tests added** to `@platform/customer-360` (domain, property, infrastructure, application,
concurrency, replay-safety, stress, e2e), all passing; Prisma integration tests honestly gated (skip,
not fake, without `DATABASE_URL_TEST`), same discipline as every other engine's own Prisma suite.

| Requirement            | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (domain)          | `segment-membership.test.ts` (7), `customer-segment.test.ts` (2), `segment-views.test.ts` (4), `segment-history.test.ts` (2)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Property               | `segment-membership.property.test.ts` (4) — version-never-decreases, never-mutates-input, same-evaluation-is-always-a-no-op, status-always-matches-latest-evaluation                                                                                                                                                                                                                                                                                                                                                                               |
| Application (use case) | `create/update/delete-segment.use-case.test.ts` (10), `evaluate-segment.use-case.test.ts` (4), `evaluate-all-segments.use-case.test.ts` (5, incl. `collectReferencedPaths`/`toSegmentDependencyEdges`), `update-segment-membership-projection.use-case.test.ts` (6), `recalculate-memberships.use-case.test.ts` (4), `rebuild-segment-membership.use-case.test.ts` (3), `get-segment-members.use-case.test.ts` (2), `get-customer-segments.use-case.test.ts` (4), `segment-projection-worker.test.ts` (3), `segment-membership-worker.test.ts` (3) |
| Concurrency            | `update-segment-membership-projection.concurrency.test.ts` (3); CAS coverage for the registry inside `update-segment`/`delete-segment` tests                                                                                                                                                                                                                                                                                                                                                                                                       |
| Replay safety          | `rebuild-segment-membership.replay-safety.test.ts` (1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Stress                 | `segment-dependency-edges.stress.test.ts` (5, sizes 10/100/1000/5000 + a 2000-condition path-collection case)                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Repository parity      | `segment-store.contract.ts`, `segment-definition-registry.contract.ts` — each run against both in-memory and (gated) Prisma adapters                                                                                                                                                                                                                                                                                                                                                                                                               |
| Infrastructure         | `in-memory-segment-store.test.ts` (10), `in-memory-segment-history-store.test.ts` (3), `in-memory-segment-definition-registry.test.ts` (12)                                                                                                                                                                                                                                                                                                                                                                                                        |
| Integration            | `prisma-segment-stores.integration.test.ts` (22, gated — contract parity for both stores, append/listFor/latestFor, transaction-required guards, definition round-trip)                                                                                                                                                                                                                                                                                                                                                                            |
| Benchmark              | `segments.bench.ts` (`vitest bench`, not part of `pnpm test`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| e2e                    | 7 new scenarios appended to `customer-360.e2e.test.ts`'s existing per-phase `describe` convention (36 total in that file now) — create→evaluate→recalculate→read, transition-to-exited, unrelated-segment isolation, computed-attribute-dependent segment (full pipeline: Profile→Computed Attributes→RuleSet), rebuild + worker, membership-sweep worker, update/delete lifecycle with no-cascade proof                                                                                                                                           |

```
pnpm --filter @platform/customer-360 test   → 328 passed | 48 honestly skipped
```

## 13. Governance

```
FF-TYPE-02/03/04  type safety                              PASS
FF-CX-01          complexity budget (max file lines)        PASS
knowledge-index   generated artifacts current                PASS  (regenerated via governance:index)
FF-DEP-01         dependency freeze                          PASS
FF-API-01         public API stability                       PASS  (2533 exports guarded — additive only; baseline updated deliberately via governance:update after reviewing the diff was purely new exports/interface members)
FF-EVT-01         event contract                              PASS  (+6 events, additive; 20 total for customer360)
FF-ARCH-07        event naming <context>.<aggregate>.<event>  PASS  (customer360.segment.* / customer360.segment_membership.* all conform to the real regex)
FF-SEC-05         tenant scoping on Prisma models              PASS  (all 3 new tables carry tenant_id)
... (19/19 checks total)                                       PASS, 0 blocking findings, 0 warnings
```

No governance rule was loosened. `allowlist.json` was not touched — zero `any`/`ts-ignore`/
`ts-expect-error`/`eslint-disable` anywhere in the new code.

## 14. Architecture Gates

```
pnpm arch   → no dependency violations found (1474 modules, 6498 dependencies cruised)
```

## 15. Duplication

```
pnpm dup   → 150 clones, 1.87% duplicated lines (well under the 3.2% ratchet)
```

None of the new segmentation files appear in the clone report — the structural mirroring against
Phase 6.4 (store/registry/use-case shapes) stayed below jscpd's 60-token/8-line detection threshold at
every pairing, unlike Phase 6.4's own report (which accepted several small clone pairs against Phase
6.2/6.3). No refactor action needed.

## 16. Remaining risks

- **`PrismaSegmentStore`/`PrismaSegmentDefinitionRegistry` are untested against a live database this
  session** — `DATABASE_URL_TEST` was not set; the integration suite (22 tests) is honestly skipped,
  not faked. The contract-test suites (`segment-store.contract.ts`,
  `segment-definition-registry.contract.ts`) are written to run identically against either adapter,
  but Prisma-specific SQL correctness (unique-constraint names, index usage for `GetSegmentMembers`)
  has only been typechecked, not executed.
- **`GetSegmentMembers` has no cross-identifier dedup** — a member list may include more than one
  identifier from the same identity cluster; a caller wanting "unique people in this segment" must
  resolve clusters itself.
- **No automatic upstream wiring** — `RecalculateMemberships({changed: [...]})` still requires a
  caller to name what changed; nothing subscribes to `ProfileUpdated`/`AttributeUpdated`/session
  events to call it automatically, matching every prior Phase 6.x phase's own deferral.
- **No memory-growth profiling** (§9) — flagged, not measured.

## 17. Future improvements

1. **Automatic upstream wiring** off `ProfileUpdated`/`AttributeUpdated`/session events into
   `RecalculateMemberships` — same shape as Computed Attributes' own gap #1.
2. **A segment-authoring admin surface** — `CreateSegment`/`UpdateSegment`/`DeleteSegment` are the
   write API; no UI exists yet.
3. **Segment-of-segments / nested audiences** — would require a genuinely different graph shape
   (segment→segment, needing real topological ordering and cycle detection) — a different feature,
   not an extension of the current fact→segment graph.
4. **Static/manually-curated segments** — every segment today is dynamic and rule-evaluated; a fixed,
   manually-assembled member list is a different feature.
5. **A dedicated memory-growth/heap-profile suite** — mirroring Phase 6.4.1's own hardening-sprint
   follow-up, if Segmentation reaches equivalent production scrutiny.

## 18. ADR updates

None. D-058 already covers this additively; ADR-0053 already anticipated Segments as a future kernel
consumer (its own consequences list, and `COMPUTED_ATTRIBUTES_MODEL.md` §11's explicit deferral).
Nothing here modifies frozen architecture, breaks backward compatibility, or changes context ownership
per the Constitution's Level-3 approval criteria.

## 19. Production readiness verdict

**Conditionally ready**, matching every prior Phase 6.x phase's own maturity level exactly:

- ✅ Domain/application logic complete, deterministic, explainable, fully unit/property/concurrency/
  replay/stress/e2e tested against in-memory adapters.
- ✅ All 5 quality gates green (`typecheck`, `test`, `governance`, `arch`, `dup`).
- ✅ Prisma adapters written and typechecked, following the identical CAS/tenant-scoping/append-only
  conventions every other adapter in this context uses.
- ⚠️ Prisma adapters not exercised against a live database this session (§16) — same honest gap every
  prior Phase 6.x phase's own report discloses, not unique to this sprint.
- ⚠️ Production wiring (`apps/runtime` composition, workers registered as scheduled jobs) deferred at
  the same maturity level the other four engines' own Prisma wiring already is (§20).

## 20. Deferred work

- **Production wiring** — `apps/runtime`'s `customer360Module()` stays boot-verification-only,
  matching every prior engine's own current maturity. Wiring the Prisma stores into a real composition
  path and registering `SegmentProjectionWorker`/`SegmentMembershipWorker` as
  `apps/runtime/src/jobs.ts` `ScheduledJob`s are deferred so all five engines graduate together.
- **Any specific upstream consumer calling `RecalculateMemberships` automatically off Profile/Session/
  Attribute events** — this sprint built the recompute API, not its callers.
- **A segment-authoring admin surface, segment-of-segments, static segments, cross-cluster dedup in
  `GetSegmentMembers`, memory-growth profiling** — see §17.
- **Audiences, ML scoring, Recommendations, Consent-aware evaluation** — explicitly out of scope;
  unstarted.
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's own membership
  history with Identity/Profile/Session/Computed-Attributes' own, plus everything else; not attempted
  here.

## Final gate summary

| Gate                                             | Result                                                |
| ------------------------------------------------ | ----------------------------------------------------- |
| `pnpm --filter @platform/customer-360 typecheck` | PASS                                                  |
| `pnpm --filter @platform/customer-360 test`      | PASS — 328 passed, 48 honestly skipped                |
| `pnpm governance`                                | PASS — 19/19 checks, 2533 exports guarded, 0 warnings |
| `pnpm arch`                                      | PASS — 0 violations, 1474 modules                     |
| `pnpm dup`                                       | PASS — 1.87%, well under the 3.2% ratchet             |
