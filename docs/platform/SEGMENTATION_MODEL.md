# Segmentation Model — Segmentation Engine (Phase 6.5)

> **Status: IMPLEMENTED.** Part of the Customer 360 context (`services/customer-360`,
> `@platform/customer-360`) — same package as the Identity Engine (Phase 6.1), the Profile Engine
> (Phase 6.2), the Session Stitching Engine (Phase 6.3), and the Computed Attributes Engine
> (Phase 6.4), per [22-context-map.md](../architecture/22-context-map.md) row 35 and D-058: "later
> Phase 6.x work (Timeline, Segments, Audiences) extends this same context, not a new one." See
> [03-CUSTOMER_360_SPEC.md](03-CUSTOMER_360_SPEC.md) for the full context and
> [COMPUTED_ATTRIBUTES_MODEL.md](COMPUTED_ATTRIBUTES_MODEL.md) for the Computed Attributes Engine
> this is the direct structural template of, and the primary fact source this reads from.

## 1. What this is, and what it deliberately is not

The Segmentation Engine answers one question: **given everything already known about a person, which
named, rule-defined groups do they currently belong to, and can we prove why, and when did they enter
or leave?** It does **not** implement its own condition language — every segment is a
`RuleSet<boolean>` evaluated by `@platform/rules`/`@platform/expression` (ADR-0053), the same and
only expression kernel Computed Attributes uses — and it does **not** re-derive identity resolution,
profile fields, journey/session state, or computed attributes; it reads all four through the upstream
engines' own read APIs (`ResolveIdentity`, `GetCustomerProfile`, `GetJourneyState`,
`GetComputedAttributes`), never a second implementation of any of them. It does not build a second
dependency-graph algorithm either — incremental recompute reuses `domain/attribute-dependency.ts`'s
`dependentsOf`/`AttributeDependency` verbatim (§5).

## 2. Two ledgers plus one cache, plus one read-write configuration table

| Store                                          | Table                             | Written by                                                      | Never                                                                                               |
| ---------------------------------------------- | --------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Membership history** (`SegmentHistoryStore`) | `customer_360.segment_history`    | `UpdateSegmentMembershipProjection`, `RebuildSegmentMembership` | updated or deleted — one row per snapshot, forever                                                  |
| **Current cache** (`SegmentStore`)             | `customer_360.segment_membership` | same two use cases                                              | treated as durable — a disposable, rebuildable projection                                           |
| **Definitions** (`SegmentDefinitionRegistry`)  | `customer_360.segment_definition` | `CreateSegment` / `UpdateSegment` / `DeleteSegment`             | evaluated as if it were per-identifier state — it is shared configuration, read by every evaluation |

This mirrors Computed Attributes' ledger/cache/configuration split (`COMPUTED_ATTRIBUTES_MODEL.md`
§2) with one deliberate structural change and one deliberate behavioral change:

- **Structural — the cache is keyed by `(identifier, segmentId)`, one row per membership, not one
  JSON blob per identifier.** `ComputedAttributeCache` stores an identifier's whole attribute map as
  one blob because nothing in that engine needs to query _across_ identifiers by attribute value.
  `GetSegmentMembers(segmentId)` is a first-class requirement here — "every identifier currently
  entered in segment X" — which needs `WHERE segment_id = X AND status = 'entered'`, only achievable
  with a per-membership row. This also gives finer-grained optimistic concurrency: writes to two
  different segments for the same customer never contend with each other, where they would under a
  single per-identifier version.
- **Behavioral — `SegmentDefinitionRegistry` is read-write, unlike the read-only
  `AttributeDefinitionRegistry`.** Computed Attribute definitions are seed-only configuration; segment
  definitions have a real authoring lifecycle (`CreateSegment`/`UpdateSegment`/`DeleteSegment`,
  `SegmentCreated`/`SegmentUpdated`/`SegmentDeleted` events), so the registry gets CAS `save`/`delete`
  methods using the identical ADR-0060/D-042 idiom every other store in this context already uses.
  `DeleteSegment` removes a definition from future evaluation only — it never cascade-deletes
  `SegmentMembership`/`SegmentHistory` rows, matching this context's append-only/never-delete
  discipline everywhere else (identity decisions, profile/session/attribute snapshots). A definition
  is the one genuinely deletable aggregate in this context; deleting it must not retroactively erase
  the audit trail of memberships it once produced.

## 3. The rule set contract — reusing the Engine Kernel, never forking it

A `SegmentDefinition` (`ports/segment-definition.ts`) is:

- `id` — the definition's stable key: the map key in a `CustomerSegment`'s `memberships`, and the
  identifier `GetSegmentMembers` takes.
- `name` / `description?` — authored metadata, never evaluated.
- `version` — bumped on every `UpdateSegment`; carried onto every `SegmentMembership` it produces.
- `ruleSet` — a **`RuleSet<boolean>`**, not `RuleSet<CustomerContext>`: `RuleSet<TOutcome>`
  (`packages/rules/src/rule.ts`) is generic over what a _matching rule produces_, not over the shape
  of the context it reads (the context is always the fixed `EvaluationContext` from
  `@platform/expression`). A segment rule matches and produces `then: true`; the set's `fallback` is
  `false` (or omitted — no match with no fallback also resolves to "not a member"). No bespoke
  membership-scoring logic exists anywhere in this engine; every decision is data, evaluated by the
  kernel's own `evaluateRuleSet`.
- `createdAt` / `updatedAt` — authoring timestamps.

`SegmentDefinition` lives in `ports/`, not `domain/`, for the identical reason
`ComputedAttributeDefinition` does: it embeds a `RuleSet`, and dependency-cruiser's `domain-stays-pure`
rule forbids `domain/` from importing `@platform/rules`/`@platform/expression`. There is no
`domain/segment-definition.ts` — exactly as there is no `domain/computed-attribute-definition.ts`.

## 4. Building the evaluation context

`EvaluateSegment` builds one `EvaluationContext` per evaluation, from exactly three namespaces — the
same three `EvaluateComputedAttribute` builds, and the pipeline the brief specifies: **ResolveIdentity
→ Profile → Journey → Computed Attributes → RuleSet Evaluation → Segment Membership**:

- `profile.<field>` — the identifier's merged profile fields, reused from `GetCustomerProfile`.
- `journey.<name>` — visitor journey state, reused from `GetJourneyState` (only consulted when the
  identifier is itself a `visitor_id`, matching Computed Attributes' own scoping). There is no
  separate `session.*` namespace — session facts are already folded into `journey.*` upstream, and
  Segmentation does not re-derive them a second way.
- `attributes.<id>` — **the full cluster-merged computed-attribute set**, reused from
  `GetComputedAttributes`, not a declared-dependency-filtered subset. Computed Attributes can filter
  its own `attributes.*` namespace to a definition's declared `dependencies` because that field
  exists; `SegmentDefinition` has no equivalent declared-dependency list (§5 explains why), so the
  only correct behavior is exposing everything a segment's rule set could reference.

Every fact consulted is flattened to a scalar and recorded on the evaluation result's `inputs` map,
alongside a `contributingSources` map — the durable record explainability (§7) reads from later, not
a live replay.

## 5. Dependency graph — reused as-is, fact→segment edges only, no new graph algorithm

Segmentation introduces **no second dependency-graph implementation**. `domain/attribute-dependency.ts`
(`AttributeDependency { attribute, dependsOn }`, `dependentsOf`, `topologicalOrder`) is reused
verbatim — there is no `domain/segment-dependency.ts`.

What differs from Computed Attributes is the graph's _shape_, not its _mechanism_: a segment's
`RuleSet<boolean>` only ever reads fact paths (`profile.ltv`, `attributes.vip_tier`,
`journey.sessionCount`) via `Expression`'s `ref`/`exists` nodes — nothing in the evaluation context
(§4) gives one segment visibility into another segment's own outcome. So the graph is a **bipartite
DAG with facts as leaves**: edges run `{attribute: segmentId, dependsOn: factPath}` (the
`attribute`/`dependsOn` field names are reused as-is; here `attribute` holds a segment id and
`dependsOn` holds a fact path, not another segment id — a deliberate field-name overload, not a
renaming, to avoid a parallel type). Because the graph structurally cannot cycle:

- `EvaluateAllSegments` evaluates whatever definitions it is given in **any order** — no
  `topologicalOrder` call, no cycle-detection error path. This is not "cycle detection that never
  fires," it is that there is no ordering step to perform at all: unlike Computed Attributes, no
  segment's evaluation can read another segment's freshly-persisted value within the same run.
- `RecalculateMemberships`'s `changed` input is **changed fact paths** — `"profile.ltv"`,
  `"attributes.vip_tier"`, `"journey.sessionCount"` — never segment ids. This is what unifies the
  brief's three incremental-update requirements ("when Profile changes," "when a Computed Attribute
  changes," "when Session changes, only affected segments recompute") into exactly **one** mechanism:
  all three resolve through the same `dependentsOf(changed, edges)` call reused from Phase 6.4,
  against the same fact→segment edge set (built once per run by
  `application/evaluate-all-segments.use-case.ts`'s `toSegmentDependencyEdges`, which itself calls
  `collectReferencedPaths` to walk each definition's `ruleSet` for every `ref`/`exists` path). No
  unregistered-dependency validation and no acyclicity check run here — both are meaningless for a
  graph whose non-leaf nodes (segments) can never appear as another node's `dependsOn`.

## 6. Determinism, the no-op guard, and the `applied`/`transition` split

`domain/segment-membership.ts`'s `applyMembershipUpdate` mirrors `applyAttributeUpdate`'s no-op-guard
contract, adapted for a transition-shaped rather than value-shaped result: the update is a no-op
(`applied: false`) only when both the freshly evaluated `status` **and** `definitionVersion` are
unchanged from what is on file. Unlike Computed Attributes, `applied: true` does not always mean "an
event should be published" — a definition-version bump that leaves a customer `entered` in both the
old and new evaluation is worth persisting (refreshed `inputs`/`matchedRuleIds`/`evaluatedAt` for
explainability) but is not a membership transition. `applyMembershipUpdate` therefore reports two
independent signals:

- `applied: boolean` — should this row be persisted at all (status changed, or definitionVersion
  changed with the same status)?
- `transition: "entered" | "exited" | "unchanged"` — which event, if any, to publish. Only `"entered"`
  or `"exited"` produce an integration event; `"unchanged"` persists (when `applied`) but publishes
  nothing.

`UpdateSegmentMembershipProjection` persists whenever `applied`, and publishes only when
`transition !== "unchanged"` — never both `CustomerEnteredSegment` and `CustomerExitedSegment` for one
call, never either for an unapplied or transition-free update. The history ledger, however, is
appended on every `applied` write regardless of `transition` — an applied-but-non-transitioning update
still needs a durable snapshot so `SegmentStore`'s cache stays rebuildable from history exactly as of
every applied write (`domain/segment-history.ts`'s `SegmentHistoryReason` has a fourth value,
`"refreshed"`, for exactly this case — distinct from `"entered"`/`"exited"`/`"rebuilt"`). Determinism
is inherited from `@platform/rules`'/`@platform/expression`'s own purity guarantee (ADR-0053 §3),
never reimplemented.

## 7. Explainability

Every `SegmentMembership` (`domain/segment-membership.ts`) carries, non-negotiably:

- `status` — `"entered"` or `"exited"`, `enteredAt`/`exitedAt` timestamps.
- `definitionId` / `definitionVersion` — which rule set, which version.
- `matchedRuleIds` — which specific rule(s) fired, in evaluation order — `@platform/rules`'
  `evaluateRuleSet`'s own trace, surfaced onto the durable ledger, not re-derived.
- `inputs` — the exact scalar facts consulted at evaluation time.
- `evaluatedAt` — the timestamp.
- `version` — this membership row's own monotonic version.

Segments are **deterministic — no probabilistic confidence score anywhere in this engine.**
`ports/segment-evaluation.ts`'s `explainSegmentEvaluation(result): SegmentExplanation` derives the
brief's five explanation parts from the same `inputs`/`contributingSources`/`ruleTrace` data already
captured, by namespace prefix — no additional state is persisted to answer "why":

- `matchedConditions` / `ruleTrace` — from `matchedRuleIds` and the full `RuleTraceEntry` list.
- `computedAttributesUsed` — `inputs` entries prefixed `attributes.`.
- `profileFieldsUsed` — `inputs` entries prefixed `profile.`.
- `sessionFieldsUsed` — `inputs` entries prefixed `journey.` (the brief's "session fields" map onto
  the `journey.*` namespace, per §4 — there is no separate `session.*` namespace to draw from).

## 8. Read path

`GetCustomerSegments` mirrors `GetComputedAttributes`: resolves the identifier's identity cluster
(reused), loads each member's own memberships via `SegmentStore.listForIdentifier`, and merges them
(`mergeCustomerSegments` — per segment id, highest version wins, tie-broken by later `evaluatedAt`).
Unlike `GetComputedAttributes`, the merged `CustomerSegment` view carries no top-level `version`/
`updatedAt` — it is an assembled read-side envelope over independently-versioned membership rows, not
itself a stored row (§2).

`GetSegmentMembers(segmentId)` is a new read shape none of the prior three engines needed: every
identifier currently `entered` in a given segment, via `SegmentStore.listMembers`. **Deferred:** no
cross-identifier dedup to "unique people" in v1 — a member list may include more than one identifier
from the same identity cluster; deduping would require resolving every member's cluster and is real
future work, not attempted here (§11).

## 9. Rebuild / recovery — two workers, not one

`RebuildSegmentMembership` recomputes one `(identifier, segmentId)` cache row from the **latest**
history snapshot only — no rule re-evaluation, mirroring `RebuildComputedAttributes` exactly, including
its rebuild-vs-update race guard (re-checking the cache version inside the same transaction before
overwriting). `SegmentProjectionWorker` batch-rebuilds every known row this way, isolating one row's
failure from the rest — pure recovery, identical in shape and purpose to
`ComputedAttributeProjectionWorker`.

A second worker exists because Computed Attributes' incremental model has an assumption that does not
hold for Segmentation: **nothing drifts without an upstream fact write.** That is false for
time-windowed segment conditions — `journey.daysSinceLastOrder > 90` can flip from `false` to `true`
purely from time passing, with no `ProfileUpdated`/`AttributeUpdated`/session event ever occurring to
trigger `RecalculateMemberships`. `SegmentMembershipWorker` is a periodic full re-evaluation sweep
(`EvaluateAllSegments` per known identifier) that exists specifically to catch this class of
time-based drift; it re-evaluates rather than rebuilds, and is genuinely new relative to the Phase 6.4
template, not a renamed copy of its worker.

## 10. Events

`customer360.segment.created.v1` / `.updated.v1` / `.deleted.v1` (definition lifecycle — payload
`{ segmentId, name, version }`, no `ruleSet` body on the wire) and
`customer360.segment_membership.entered.v1` / `.exited.v1` / `.rebuilt.v1` (membership lifecycle —
payload `{ identifierType, identifierValue, segmentId, definitionId, definitionVersion, version }`,
no evaluated fact values) — see [20-events-catalog.md §1.1](../architecture/20-events-catalog.md). No
segment-defining criteria, no evaluated fact, and no membership _reason_ beyond ids/versions ever
appears on the wire — the same ADR-0006 discipline the other four engines' events already follow,
applied here to both the segment's authored definition and its evaluated membership. `entered`/`exited`
are raised only on a real `transition` (§6), never for a no-op or a version-bump-only re-evaluation — a
downstream consumer sees exactly one event per real membership change. Translated by the same
`IdentityEventTranslator` every other phase in this context uses.

## 11. Explicitly deferred (later Phase 6.x, not built here)

- **Segment-of-segments / nested audiences** — the evaluation context (§4) gives a segment no
  visibility into another segment's outcome; supporting that would require a second graph shape
  (segment→segment, needing real topological ordering and cycle detection) genuinely different from
  the fact→segment graph (§5), not attempted here.
- **Cross-identifier dedup in `GetSegmentMembers`** — a returned member list is per-identifier, not
  per-person (§8).
- **Any specific upstream consumer** wiring `RecalculateMemberships({ changed: [...] })` automatically
  off `ProfileUpdated`/`AttributeUpdated`/session events — this phase built the recompute API, not its
  callers, matching every prior Phase 6.x phase's own deferral.
- **A segment-authoring admin surface** — `CreateSegment`/`UpdateSegment`/`DeleteSegment` are the
  write API; no UI is built here.
- **Static/manually-curated (non-rule-based) segments** — every segment in this phase is dynamic and
  rule-evaluated; a fixed manually-assembled member list is a different feature, not attempted here.
- **Audiences, ML scoring, Recommendations, Consent-aware evaluation** — explicitly out of scope per
  the Phase 6.4 brief and unchanged by this phase.
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's own membership
  history with Identity/Profile/Session/Computed-Attributes' own, plus everything else; not attempted
  here.
- **Production wiring** (Prisma stores registered in `apps/runtime`'s composition,
  `SegmentProjectionWorker`/`SegmentMembershipWorker` registered as interval jobs) — deferred at the
  same maturity level the other four engines' own Prisma wiring already is.
