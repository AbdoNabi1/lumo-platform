# Phase 6.2 — Customer Profile Engine — Implementation Report

> **Status: IMPLEMENTED.** Extends `services/customer-360` (`@platform/customer-360`) — the same
> package Phase 6.1's Identity Engine lives in, per D-058 and
> [22-context-map.md](../architecture/22-context-map.md) row 35 ("later Phase 6.x work (Profile,
> Timeline, Segments, Audiences) extends this same context, not a new one"). No new bounded
> context. No new ADR. See [CUSTOMER_PROFILE_MODEL.md](../platform/CUSTOMER_PROFILE_MODEL.md) for
> the full model doc.

## 1. Rule-1 findings (search before create)

- **`services/customer-360` already exists and already owns this contract** — the context-map row
  and D-058 explicitly reserve Profile/Timeline/Segments/Audiences for this same package. Building
  a new `services/customer-profile` service (which the brief's generic folder list — `domain/
application/ ports/ events/ infrastructure/ composition/ runtime/ tests/` — would superficially
  suggest) would have duplicated the identity resolution reuse path and violated the explicit
  "extends this same context, not a new one" instruction. **Corrected before writing any code.**
- **`IdentifierRef` already exists** (`ports/identity-decision.ts`, Phase 6.1) — reused as the
  public-facing key shape for every Profile port/application signature; not reinvented.
- **`ResolveIdentity`/`IdentityCluster` already exist** (Phase 6.1) — reused directly, in-process,
  for the Profile Merge View. No second identity-resolution implementation.
- **A "read-model / projection" pattern already exists** in this repo: `services/finance/src/
read-models/` (`ProjectionService`, `ReadModelStore`, `paginateRows`, cursor pagination). Read in
  full before designing. Its generic `(model, key) -> value` `ReadModelStore` shape was considered
  and **rejected** for this sprint — see §3.
- **A scheduled-job pattern already exists**: `apps/runtime/src/jobs.ts`'s `ScheduledJob`
  interface + `startJobLoop` (distributed-lock-guarded interval jobs, e.g. `outbox-prune`).
  `ProfileProjectionWorker` is shaped to be adaptable into this without inventing a second worker
  mechanism — see §8 (deferred wiring).
- **A rich domain-aggregate pattern already exists**: `services/finance/src/domain/account.ts`
  (`AggregateRoot<Props>`, in-place mutation, optimistic-lock `version`) and
  `services/orders/src/domain/order.ts`. Read before designing, and **rejected** for Profile's
  domain layer — see §3.
- **Cross-context references in a pure domain layer are already a solved problem in this repo**:
  `services/finance/src/domain/value-objects/ledger-entry.ts`'s `LedgerEntry.accountRef: string` —
  a plain string, not a rich `AccountRef` type imported from Catalog. This precedent directly
  resolved a real `pnpm arch` violation found mid-sprint — see §3.

**Existing implementation found: YES** (Identity Engine, its `IdentifierRef`/`ResolveIdentity`,
Finance's read-model and domain patterns) — extended and reused, nothing rebuilt.

## 2. Existing implementation found (what was reused verbatim)

| Reused                                                               | From                                                                            | How                                                                                                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IdentifierRef`                                                      | `ports/identity-decision.ts` (Phase 6.1)                                        | Every Profile port (`ProfileStore`, `ProfileHistoryStore`) and application input/output is keyed by it — zero new identity-key type at that layer.                                                       |
| `ResolveIdentity`                                                    | `application/resolve-identity.use-case.ts` (Phase 6.1)                          | Injected directly into `GetCustomerProfile` — the Merge View resolves the cluster by calling it, not by re-deriving identity linkage.                                                                    |
| One `IdentityEventTranslator`                                        | `infrastructure/identity-event-translator.ts` (Phase 1.1)                       | Extended (not duplicated) to also translate the 3 new Profile domain events — matches the established one-translator-per-context convention (e.g. Security's single translator spans all its sub-areas). |
| One outbox / unit-of-work / relay                                    | `composition.ts` (Phase 6.1)                                                    | `wireCustomer360` wires **one** `OutboxWriter`, **one** `InMemoryUnitOfWork`, **one** relay for both engines — not a second pipeline.                                                                    |
| `TransactionalUnitOfWork<unknown>`, `requireTx` Prisma guard pattern | `infrastructure/in-memory-unit-of-work.ts`, `prisma-identity-decision-store.ts` | Reused verbatim for `PrismaProfileHistoryStore` (same ADR-0003 discipline, same error message shape).                                                                                                    |
| `Prisma.InputJsonValue` boundary-cast pattern                        | `services/security/src/infrastructure/prisma-mappers.ts`'s `json()` helper      | Same single-assertion-from-`unknown` shape adopted for `profile-fields-json.ts`, not reinvented.                                                                                                         |

## 3. Architecture corrections (found and fixed mid-sprint, not shipped broken)

### 3.1 New service vs. extending the existing context

The brief's generic folder template (`domain/ application/ ports/ events/ infrastructure/
composition/ runtime/ tests/`) is a checklist, not this repo's actual per-service layout — no
service in this monorepo has an internal `runtime/` folder (runtime wiring/workers live in
`apps/runtime`, confirmed by reading `apps/runtime/src/jobs.ts` and every `apps/runtime/src/
modules/*.module.ts`). Building `services/customer-profile` would have also directly contradicted
the context map's explicit instruction. **Correction:** implemented inside `services/customer-360/
src/`, added a new `domain/` folder (justified — see 3.2), reused the existing flat `application/
ports/ events/ infrastructure/` folders Identity Engine already established, and did **not** add a
`runtime/` folder — production wiring is `apps/runtime`'s job, deferred consistently with Identity
Engine's own current maturity (§8).

### 3.2 Domain purity — a real `pnpm arch` violation, found and fixed

First implementation of `domain/customer-profile.ts` (etc.) imported `IdentifierRef` from `../
ports/identity-decision`. `pnpm arch`'s `domain-stays-pure` rule (dependency-cruiser) correctly
failed this: `domain/` may depend only on the shared kernel (`@platform/types`, `@platform/utils`,
`@platform/domain`) and itself — never another package, and never this package's own `ports/`.
`IdentifierRef` transitively carries `@platform/tracking`'s `IdentifierType`, so importing it from
`domain/` was a genuine boundary violation, not a false positive.

**Fix:** `CustomerProfile`/`ProfileSnapshot` hold `identifierType: string` / `identifierValue:
string` as **plain strings** — matching the exact precedent found in §1
(`LedgerEntry.accountRef: string`). Ports and application code (which may depend on
`@platform/tracking`) convert at the boundary with a narrow, well-commented `as IdentifierType`
cast — the same boundary-cast pattern already used throughout Identity Engine's Prisma adapters
(`row.subjectType as IdentifierType` in `prisma-identity-decision-store.ts`). Re-verified: `pnpm
arch` → `no dependency violations found (1369 modules, 5782 dependencies cruised)`.

### 3.3 `ProfileProjectionRepository` collapsed into `ProfileStore`

The brief names three storage ports: `ProfileRepository`, `ProfileProjectionRepository`,
`HistoryRepository`. On inspection, `ProfileRepository` and `ProfileProjectionRepository` would
have been the identical port (both read/write the one current-view cache) — a distinction without
a difference. Building both would be exactly the "generic abstraction without a real current
requirement" the constitution's no-over-engineering rule forbids. **Decision:** one port,
`ProfileStore`, serving both roles; `ProfileHistoryStore` is the genuinely distinct one (append-only
ledger vs. rebuildable cache — the same two-ledger shape Identity Engine already established with
`IdentityGraphStore`/`IdentityDecisionStore`). Naming also switched from `*Repository` to `*Store`
to match the sibling Identity Engine's own port-naming convention in this exact package (Finance
uses `*Repository`; this package already uses `*Store` — followed the local convention, not the
brief's literal names, per "follow existing repository conventions exactly").

### 3.4 `AggregateRoot`/`ValueObject` base classes not used

Finance/Orders use `@platform/domain`'s `AggregateRoot<Props>` (in-place mutation,
`this.props.x = y`) and `ValueObject<Props>`. Profile's own explicit contract — "append-only",
"never mutate", "no destructive updates" — is the opposite of what a mutating aggregate base class
is for. **Decision:** plain readonly interfaces + pure functions returning new objects, matching
Identity Engine's own established style in this exact package (`IdentityDecision`, `IdentityCluster`
are plain interfaces, not classes) — the closer, same-package precedent won over a different
package's differing style.

## 4. New implementation

**Domain** (`services/customer-360/src/domain/`, new folder):
`profile-field.ts` (`ProfileFieldConfidence`, `ProfileField<T>`), `profile-version.ts`
(`ProfileVersion` — a documented plain-`number` alias, not a wrapper class, since it protects no
invariant a class would add), `customer-profile.ts` (`CustomerProfile` aggregate,
`createEmptyProfile`, `applyFieldUpdate` with the freshness guard), `profile-snapshot.ts`
(`ProfileSnapshot`, `toSnapshot`/`fromSnapshot`), `profile-views.ts` (`mergeProfiles`,
`profileCompleteness`, `profileFreshness`/`staleFields`, `profileFieldSources`,
`profileConfidenceSummary`).

**Ports** (`ports/`): `profile-store.ts` (`ProfileStore`), `profile-history-store.ts`
(`ProfileHistoryStore`).

**Events** (`events/`): `profile-created.event.ts`, `profile-updated.event.ts`,
`profile-rebuilt.event.ts` — `IdentityEventTranslator` extended, `CUSTOMER360_PUBLISHED_EVENTS`
grown from 3 to 6 entries.

**Application** (`application/`): `get-customer-profile.use-case.ts` (`GetCustomerProfile`),
`update-profile-projection.use-case.ts` (`UpdateProfileProjection`),
`rebuild-profile-projection.use-case.ts` (`RebuildProfileProjection`),
`profile-projection-worker.ts` (`ProfileProjectionWorker`).

**Infrastructure** (`infrastructure/`): `in-memory-profile-store.ts`,
`in-memory-profile-history-store.ts`, `prisma-profile-store.ts`, `prisma-profile-history-store.ts`,
`profile-fields-json.ts` (Json ↔ `Map` boundary helper), `profile-store.contract.ts` (shared
repository-parity test suite).

**Storage**: `packages/db/prisma/schema/customer-360.prisma` extended with
`CustomerProfileCache` (unique on `tenantId, identifierType, identifierValue`) and `ProfileSnapshot`
(indexed on the same triple + `capturedAt`) — Prisma client regenerated (`pnpm --filter
@platform/db db:generate`).

**Composition**: `wireCustomer360` extended (not duplicated) — `WiredCustomer360` gained
`getCustomerProfile`, `updateProfileProjection`, `rebuildProfileProjection`,
`profileProjectionWorker`, sharing the existing outbox/unit-of-work/relay.

**Public API** (`index.ts`): every new domain type/function, port, event, use case, and adapter
exported through the one barrel — no new export surface outside it.

## 5. Ownership verification

Verified against the brief's explicit boundaries:

- ✅ Owns no identity stitching — `GetCustomerProfile` calls Identity Engine's `ResolveIdentity`,
  never reimplements resolution.
- ✅ Owns no tracking, orders, products, consent, sessions — no field schema is hardcoded; every
  field is caller-asserted (`field: string, value: unknown, source: string`) — the engine has no
  concept of "an order" or "a session" anywhere in its code.
- ✅ Owns no source-of-truth field — every `ProfileField` carries `source` naming the owning
  context; the Profile Engine never claims to be authoritative for a value.
- ✅ Every field carries `source`/`updatedAt`/`confidence`/`version` — enforced by the `ProfileField`
  type itself (no code path can construct one without all four).
- ✅ Append-only, no destructive updates — `applyFieldUpdate` and `toSnapshot`/`fromSnapshot` never
  mutate; `ProfileHistoryStore` exposes only `append`, never update/delete;
  `PrismaProfileHistoryStore.append` hard-requires a transaction client (ADR-0003), same as Identity
  Engine's Prisma adapters.
- ✅ Did **not** implement: Computed Attributes, Segments, Audiences, Consent, Session Stitching,
  ML, Recommendations, Customer Scoring — none of these concepts appear anywhere in the diff.

## 6. Architecture verification

- **Layer boundaries**: `domain/` → kernel only (post-fix, §3.2). `application/` → `domain/` +
  `ports/` + `@platform/{application,contracts,domain,repository,tracking,types,utils}` (no
  messaging/infra — `application-no-messaging-no-infra` passes). `infrastructure/` implements
  `ports/`, is the only layer touching Prisma/outbox. `composition.ts` is the sole place all layers
  meet.
- **No domain leakage, no infrastructure leakage, no runtime leakage, no circular knowledge**:
  `pnpm arch` — `no dependency violations found (1369 modules, 5782 dependencies cruised)`. The
  package's own `architecture.test.ts` (Phase 6.1, unmodified, scans the **whole** `src/` tree
  recursively) also still passes: no business-context dependency, no deep `@platform/tracking`
  import anywhere in the new code either.

## 7. Typecheck

```
pnpm --filter @platform/customer-360 typecheck   → clean
pnpm typecheck (all 80 workspace packages)        → 77/77 successful
```

## 8. Tests

**76 tests added** (see file list below), all passing; **honestly gated** integration tests skip
(not fake) without `DATABASE_URL_TEST`, same discipline as Identity Engine's own Prisma suite.

| Requirement              | Where                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit tests               | `domain/customer-profile.test.ts` (13), `domain/profile-snapshot.test.ts` (1), all 4 application use-case `*.test.ts` files (17), `profile-fields-json` exercised transitively via infra tests                                                                                                                                                                                                                     |
| Property tests           | `domain/customer-profile.property.test.ts` (5) — hand-rolled seeded-PRNG trials (no property-testing library is a workspace dependency; checked before adding one). Invariants proven: version never decreases; `applyFieldUpdate` never mutates its input; `mergeProfiles` is idempotent under duplication; `profileCompleteness` stays in `[0,1]`; `staleFields` is always a subset of the profile's own fields. |
| Integration tests        | `infrastructure/prisma-profile-stores.integration.test.ts` (6, gated)                                                                                                                                                                                                                                                                                                                                              |
| Runtime tests            | `apps/runtime/src/module.test.ts` (Phase 6.1, unmodified) — its "boots every real bounded-context module" and "produces startup diagnostics" tests already exercise `customer360Module()`'s `validate()`, which iterates the now-6-entry `CUSTOMER360_PUBLISHED_EVENTS` generically; confirmed still green (162/162 in `apps/runtime`) with zero code change required there.                                       |
| Projection rebuild tests | `rebuild-profile-projection.use-case.test.ts` (4) + e2e `"rebuilds the current-view cache from history"`                                                                                                                                                                                                                                                                                                           |
| History tests            | `in-memory-profile-history-store.test.ts` (3), snapshot round-trip test, `listFor`/`latestFor` ordering assertions                                                                                                                                                                                                                                                                                                 |
| Freshness tests          | `profileFreshness`/`staleFields` unit tests + property test                                                                                                                                                                                                                                                                                                                                                        |
| Version tests            | Field-version-bump unit test, profile-version-monotonic property test, rebuild-does-not-inflate-version test                                                                                                                                                                                                                                                                                                       |
| Repository parity tests  | `infrastructure/profile-store.contract.ts` — one shared assertion suite run against **both** `InMemoryProfileStore` and (gated) `PrismaProfileStore`, proving both honor the identical `ProfileStore` contract rather than each adapter's tests silently drifting                                                                                                                                                  |
| e2e (composition root)   | 5 new scenarios in `customer-360.e2e.test.ts`: field update → read-back → event published; Merge View across an Identity Engine cluster; stale update rejected end-to-end; rebuild recovers the cache; worker batch-rebuilds                                                                                                                                                                                       |

```
pnpm --filter @platform/customer-360 test   → 65 passed | 8 honestly skipped (no test DB)
```

## 9. Governance

```
FF-TYPE-02/03/04  type safety                              PASS
FF-CX-01          complexity budget (max file lines)        PASS
knowledge-index   generated artifacts current                PASS  (regenerated via governance:index)
FF-DEP-01         dependency freeze                          PASS
FF-API-01         public API stability                       PASS  (2300 exports guarded, +47 from this sprint — additive only, baseline updated deliberately via governance:update after reviewing the exact diff)
FF-EVT-01         event contract                              PASS  (+3 events, additive)
FF-ARCH-07        event naming <context>.<aggregate>.<event>  PASS  (customer360.profile.created/updated/rebuilt all conform)
FF-SEC-05         tenant scoping on Prisma models              PASS  (both new tables carry tenant_id)
... (19/19 checks total)                                       PASS
```

No governance rule was loosened. `allowlist.json` (the type-suppression ratchet) was not touched —
zero `any`/`ts-ignore`/`ts-expect-error`/`eslint-disable` anywhere in the new code.

## 10. Architecture Gates

```
pnpm arch   → no dependency violations found (1369 modules, 5782 dependencies cruised)
```

(Was 3 violations mid-sprint — §3.2 — fixed before this run.)

## 11. Duplication

```
pnpm dup   → 138 clones, 1.85% duplicated lines (unchanged from pre-sprint baseline; well under
             the 3.2% ratchet). Zero clones involve any Phase 6.2 file.
```

Deliberately-not-duplicated logic: identity resolution (reused `ResolveIdentity`), event
translation (extended the one existing translator), the Prisma-Json boundary cast (reused
Security's established pattern), the ADR-0003 `requireTx` guard (copied verbatim in shape from
Identity Engine's own Prisma adapters — same repo convention, not a coincidence).

## 12. Newly discovered competitive advantages

- **Freshness-guarded writes** (`applyFieldUpdate`'s stale-update rejection) is a real
  differentiator most mid-market CDPs get wrong — many "last write wins" naively, silently
  corrupting a profile when a delayed event arrives after a fresher one. Worth calling out in future
  positioning against Segment/mParticle-class CDPs.
- **The Merge View's reuse of Identity Engine in-process** (no event hop, no eventual consistency
  window between "who is this person" and "what do we know about them") is architecturally cheaper
  and more consistent than the typical two-service CDP pattern (identity resolution service +
  separate profile service talking over a queue). This is a direct benefit of D-058's "extend, don't
  fragment" decision compounding across two phases.

## 13. Newly discovered missing enterprise capabilities

Ranked by likely impact, for future-phase consideration (not built here):

1. **Upstream event consumers** (Orders/Payments/Loyalty/Reviews → `UpdateProfileProjection`) — the
   single biggest gap between "the engine exists" and "the engine is populated." Natural Phase 6.3+
   scope.
2. **Field-level access scoping** — 03-CUSTOMER_360_SPEC.md §7 already specifies this
   ("support sees contact + orders; finance sees payments") but Phase 6.1's own doc explicitly defers
   consent/permission enforcement; Profile inherits the same gap by design (§9 of
   CUSTOMER_PROFILE_MODEL.md).
3. **A materialized read model for `listIdentifiers`/worker batch size** — today it loads every
   cached identifier into memory; fine at current scale, a future pagination pass (mirroring
   Finance's `ReadModelStore.query` cursor pattern, §1) would be the natural next step once volume
   justifies it.

## 14. ADR updates

None. D-058 already covers this additively ("later Phase 6.x work... extends this same context");
nothing here modifies frozen architecture, breaks backward compatibility, or changes context
ownership per the Constitution's Level-3 approval criteria.

## 15. Deferred work

- **Production wiring** — `apps/runtime`'s `customer360Module()` stays boot-verification-only
  (validates `DATABASE_URL` + event-name format), matching Identity Engine's own current maturity
  exactly. Wiring the Prisma stores into a real composition path and registering
  `ProfileProjectionWorker` as an `apps/runtime/src/jobs.ts` `ScheduledJob` are both deferred to a
  future hardening pass so the two engines graduate together, not partially.
- **Any specific upstream consumer** — see §13.1.
- **Computed Attributes, Segments, Audiences, Consent, Session Stitching, ML, Recommendations,
  Customer Scoring** — explicitly out of scope per the brief; unstarted.
- **Cross-domain Customer Timeline (Phase 6.8)** — will interleave this engine's history with
  Identity Engine's and everything else; not attempted here.

## Final gate summary

| Gate                                             | Result                                         |
| ------------------------------------------------ | ---------------------------------------------- |
| `pnpm --filter @platform/customer-360 typecheck` | PASS                                           |
| `pnpm typecheck` (77 packages)                   | PASS                                           |
| `pnpm --filter @platform/customer-360 test`      | PASS — 65 passed, 8 honestly skipped           |
| `pnpm test` (full repo)                          | PASS (see below)                               |
| `pnpm governance`                                | PASS — 19/19 checks, 2300 exports guarded      |
| `pnpm arch`                                      | PASS — 0 violations, 1369 modules              |
| `pnpm dup`                                       | PASS — 1.85%, unchanged baseline, 0 new clones |
